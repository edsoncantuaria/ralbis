import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable,
  Module, NotFoundException, Param, Post, Query, Sse, UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { filter, map, type Observable } from 'rxjs';
import { DatabaseService, type Row } from '../common/db';
import { checkinCode, newToken } from '../common/crypto';
import { AvailabilityHub } from '../common/events';
import { AuthGuard, CurrentUser, Roles, RolesGuard, type SessionUser } from '../common/http';
import { addDays, money, refundPercent } from '../common/time';
import { NotificationsModule, NotificationsService } from './notifications';

export class BookingDto {
  @IsInt() courtId!: number;
  @IsString() startsAt!: string;
  @IsString() endsAt!: string;
  @IsOptional() @IsInt() @Min(1) @Max(26) repeatWeeks?: number;
}

export class WaitlistDto {
  @IsInt() courtId!: number;
  @IsString() startsAt!: string;
  @IsString() endsAt!: string;
}

export class CheckinDto {
  @IsString() code!: string;
}

export function bookingView(row: Row) {
  return {
    id: Number(row.id), courtId: Number(row.court_id), userId: Number(row.user_id),
    courtName: row.court_name ? String(row.court_name) : undefined,
    clubName: row.club_name ? String(row.club_name) : undefined,
    playerName: row.player_name ? String(row.player_name) : undefined,
    startsAt: String(row.starts_at), endsAt: String(row.ends_at),
    status: String(row.status), priceCents: Number(row.price_cents),
    discountCents: Number(row.discount_cents),
    totalCents: Number(row.price_cents) - Number(row.discount_cents),
    checkinCode: String(row.checkin_code),
    cancelRefundPercent: row.cancel_refund_percent === null ? null : Number(row.cancel_refund_percent),
  };
}

const BOOKING_SELECT = `
  SELECT b.*, c.name AS court_name, cl.name AS club_name, u.name AS player_name
  FROM bookings b JOIN courts c ON c.id=b.court_id JOIN clubs cl ON cl.id=c.club_id
  JOIN users u ON u.id=b.user_id`;

@Injectable()
export class BookingsService {
  constructor(
    @Inject(DatabaseService) private readonly store: DatabaseService,
    @Inject(AvailabilityHub) private readonly hub: AvailabilityHub,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  private court(courtId: number): Row {
    const row = this.store.one(
      'SELECT c.*, cl.name AS club_name, cl.cancel_full_refund_hours FROM courts c JOIN clubs cl ON cl.id=c.club_id WHERE c.id=? AND c.active=1',
      courtId,
    );
    if (!row) throw new NotFoundException('Não encontrei essa quadra.');
    return row;
  }

  /** Grade de horários de um dia: livre, reservado, bloqueado ou já passou. */
  availability(courtId: number, date: string) {
    const court = this.court(courtId);
    const day = new Date(`${date}T00:00:00`);
    if (Number.isNaN(day.getTime())) throw new BadRequestException('Informe a data como AAAA-MM-DD.');
    const slotMinutes = Number(court.slot_minutes);
    const bookings = this.store.all(
      "SELECT starts_at, ends_at FROM bookings WHERE court_id=? AND status IN ('confirmed','checked_in') AND starts_at < ? AND ends_at > ?",
      courtId, addDays(day, 1).toISOString(), day.toISOString(),
    );
    const blocks = this.store.all(
      'SELECT starts_at, ends_at, reason FROM court_blocks WHERE court_id=? AND starts_at < ? AND ends_at > ?',
      courtId, addDays(day, 1).toISOString(), day.toISOString(),
    );
    const slots = [];
    const now = new Date();
    for (let hour = Number(court.open_hour); hour < Number(court.close_hour); hour++) {
      for (let minute = 0; minute < 60; minute += slotMinutes) {
        const start = new Date(day);
        start.setHours(hour, minute, 0, 0);
        const end = new Date(start.getTime() + slotMinutes * 60_000);
        if (end.getHours() > Number(court.close_hour) && end.getMinutes() > 0) continue;
        const taken = bookings.some((b) => new Date(String(b.starts_at)) < end && start < new Date(String(b.ends_at)));
        const block = blocks.find((b) => new Date(String(b.starts_at)) < end && start < new Date(String(b.ends_at)));
        slots.push({
          startsAt: start.toISOString(), endsAt: end.toISOString(),
          label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
          status: end <= now ? 'past' : block ? 'blocked' : taken ? 'booked' : 'free',
          reason: block ? String(block.reason) : undefined,
          priceCents: Math.round((Number(court.price_hour_cents) * slotMinutes) / 60),
        });
      }
    }
    return { courtId, date, slots };
  }

  private discountFor(userId: number, clubId: number, priceCents: number): number {
    const row = this.store.one(
      `SELECT p.discount_percent FROM subscriptions s JOIN plans p ON p.id=s.plan_id
       WHERE s.user_id=? AND p.club_id=? AND s.status='active' AND s.renews_at > ?
       ORDER BY p.discount_percent DESC LIMIT 1`,
      userId, clubId, new Date().toISOString(),
    );
    if (!row) return 0;
    return Math.round((priceCents * Number(row.discount_percent)) / 100);
  }

  private assertFree(courtId: number, start: Date, end: Date): void {
    const booking = this.store.one(
      `SELECT id FROM bookings WHERE court_id=? AND status IN ('confirmed','checked_in')
       AND starts_at < ? AND ends_at > ?`,
      courtId, end.toISOString(), start.toISOString(),
    );
    if (booking) throw new BadRequestException('Esse horário acabou de ser reservado. Escolha outro na grade.');
    const block = this.store.one(
      'SELECT reason FROM court_blocks WHERE court_id=? AND starts_at < ? AND ends_at > ?',
      courtId, end.toISOString(), start.toISOString(),
    );
    if (block) throw new BadRequestException(`A quadra está bloqueada nesse período: ${String(block.reason) || 'manutenção'}.`);
  }

  create(user: SessionUser, dto: BookingDto) {
    const court = this.court(dto.courtId);
    const start = new Date(dto.startsAt);
    const end = new Date(dto.endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      throw new BadRequestException('Informe início e fim válidos da reserva.');
    }
    if (start < new Date()) throw new BadRequestException('Esse horário já passou.');
    const hours = (end.getTime() - start.getTime()) / 3_600_000;
    if (hours > 6) throw new BadRequestException('Uma reserva pode ter no máximo 6 horas seguidas.');
    const weeks = dto.repeatWeeks ?? 1;
    const group = weeks > 1 ? newToken().slice(0, 12) : null;
    const price = Math.round(Number(court.price_hour_cents) * hours);
    const discount = this.discountFor(user.id, Number(court.club_id), price);
    const created = this.store.transaction(() => {
      const ids: number[] = [];
      for (let week = 0; week < weeks; week++) {
        const slotStart = addDays(start, week * 7);
        const slotEnd = addDays(end, week * 7);
        this.assertFree(dto.courtId, slotStart, slotEnd);
        ids.push(this.store.run(
          `INSERT INTO bookings (court_id,user_id,starts_at,ends_at,status,price_cents,discount_cents,checkin_code,recurring_group,created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
          dto.courtId, user.id, slotStart.toISOString(), slotEnd.toISOString(), 'confirmed',
          price, discount, checkinCode(), group, new Date().toISOString(),
        ));
      }
      return ids;
    });
    this.hub.publish({ clubId: Number(court.club_id), courtId: dto.courtId, kind: 'booked' });
    const first = this.store.one(`${BOOKING_SELECT} WHERE b.id=?`, created[0]) as Row;
    this.notifications.enqueue(
      user.email,
      `Reserva confirmada — ${String(court.name)}`,
      `Oi, ${user.name}. Sua reserva na ${String(court.name)} (${String(court.club_name)}) começa em ${start.toLocaleString('pt-BR')}. Total: ${money(price - discount)}. Seu código de check-in é ${String(first.checkin_code)}.`,
      'booking',
    );
    return { bookings: created.map((id) => bookingView(this.store.one(`${BOOKING_SELECT} WHERE b.id=?`, id) as Row)) };
  }

  cancel(user: SessionUser, bookingId: number) {
    const row = this.store.one(`${BOOKING_SELECT} WHERE b.id=?`, bookingId);
    if (!row) throw new NotFoundException('Não encontrei essa reserva.');
    const court = this.court(Number(row.court_id));
    const isOwner = Number(this.store.one('SELECT owner_id FROM clubs WHERE id=?', Number(court.club_id))?.owner_id) === user.id;
    if (Number(row.user_id) !== user.id && !isOwner) throw new NotFoundException('Não encontrei essa reserva.');
    if (String(row.status) !== 'confirmed') throw new BadRequestException('Só consigo cancelar uma reserva confirmada.');
    const percent = refundPercent(new Date(String(row.starts_at)), new Date(), Number(court.cancel_full_refund_hours));
    const promoted = this.store.transaction(() => {
      this.store.run(
        "UPDATE bookings SET status='cancelled', cancel_refund_percent=? WHERE id=?", percent, bookingId,
      );
      if (percent > 0) {
        this.store.run(
          "UPDATE payments SET status='refunded' WHERE booking_id=? AND status='paid'", bookingId,
        );
      }
      return this.promoteWaitlist(Number(row.court_id), String(row.starts_at), String(row.ends_at), court);
    });
    this.hub.publish({ clubId: Number(court.club_id), courtId: Number(row.court_id), kind: 'cancelled' });
    return { ok: true, refundPercent: percent, promotedBookingId: promoted };
  }

  /** Quem esperava entra: a vaga vira reserva confirmada e a pessoa é avisada por e-mail. */
  private promoteWaitlist(courtId: number, startsAt: string, endsAt: string, court: Row): number | null {
    const next = this.store.one(
      `SELECT w.*, u.email, u.name FROM waitlist w JOIN users u ON u.id=w.user_id
       WHERE w.court_id=? AND w.status='waiting' AND w.starts_at < ? AND w.ends_at > ?
       ORDER BY w.id LIMIT 1`,
      courtId, endsAt, startsAt,
    );
    if (!next) return null;
    const hours = (new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 3_600_000;
    const price = Math.round(Number(court.price_hour_cents) * hours);
    const discount = this.discountFor(Number(next.user_id), Number(court.club_id), price);
    const bookingId = this.store.run(
      `INSERT INTO bookings (court_id,user_id,starts_at,ends_at,status,price_cents,discount_cents,checkin_code,created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      courtId, Number(next.user_id), startsAt, endsAt, 'confirmed', price, discount,
      checkinCode(), new Date().toISOString(),
    );
    this.store.run("UPDATE waitlist SET status='promoted' WHERE id=?", Number(next.id));
    this.notifications.enqueue(
      String(next.email),
      `A vaga abriu e é sua — ${String(court.name)}`,
      `Oi, ${String(next.name)}. O horário que você esperava na ${String(court.name)} vagou e já virou reserva sua para ${new Date(startsAt).toLocaleString('pt-BR')}. Pague pelo app para garantir.`,
      'waitlist',
    );
    this.hub.publish({ clubId: Number(court.club_id), courtId, kind: 'waitlist-promoted' });
    return bookingId;
  }

  joinWaitlist(user: SessionUser, dto: WaitlistDto) {
    this.court(dto.courtId);
    const start = new Date(dto.startsAt);
    const end = new Date(dto.endsAt);
    if (Number.isNaN(start.getTime()) || end <= start) throw new BadRequestException('Informe o período que você quer esperar.');
    const existing = this.store.one(
      "SELECT id FROM waitlist WHERE court_id=? AND user_id=? AND status='waiting' AND starts_at=?",
      dto.courtId, user.id, start.toISOString(),
    );
    if (existing) throw new BadRequestException('Você já está na lista de espera desse horário.');
    const id = this.store.run(
      'INSERT INTO waitlist (court_id,user_id,starts_at,ends_at,created_at) VALUES (?,?,?,?,?)',
      dto.courtId, user.id, start.toISOString(), end.toISOString(), new Date().toISOString(),
    );
    const position = Number(this.store.one(
      "SELECT COUNT(*) AS total FROM waitlist WHERE court_id=? AND status='waiting' AND starts_at=? AND id<=?",
      dto.courtId, start.toISOString(), id,
    )?.total ?? 1);
    return { id, position };
  }

  myWaitlist(user: SessionUser) {
    return this.store.all(
      `SELECT w.*, c.name AS court_name FROM waitlist w JOIN courts c ON c.id=w.court_id
       WHERE w.user_id=? AND w.status='waiting' ORDER BY w.starts_at`,
      user.id,
    ).map((row) => ({
      id: Number(row.id), courtId: Number(row.court_id), courtName: String(row.court_name),
      startsAt: String(row.starts_at), endsAt: String(row.ends_at),
    }));
  }

  leaveWaitlist(user: SessionUser, id: number) {
    this.store.run("UPDATE waitlist SET status='left' WHERE id=? AND user_id=?", id, user.id);
    return { ok: true };
  }

  checkin(owner: SessionUser, bookingId: number, code: string) {
    const row = this.store.one(
      `${BOOKING_SELECT} JOIN clubs cl2 ON cl2.id=c.club_id WHERE b.id=? AND cl2.owner_id=?`,
      bookingId, owner.id,
    );
    if (!row) throw new NotFoundException('Não encontrei essa reserva no seu clube.');
    if (String(row.checkin_code).toUpperCase() !== code.trim().toUpperCase()) {
      throw new BadRequestException('O código de check-in não confere.');
    }
    if (String(row.status) !== 'confirmed') throw new BadRequestException('Essa reserva não está aguardando check-in.');
    this.store.run("UPDATE bookings SET status='checked_in' WHERE id=?", bookingId);
    return { ok: true, playerName: String(row.player_name) };
  }

  mine(user: SessionUser) {
    return this.store.all(`${BOOKING_SELECT} WHERE b.user_id=? ORDER BY b.starts_at DESC LIMIT 100`, user.id).map(bookingView);
  }

  clubBookings(owner: SessionUser, clubId: number, date: string) {
    const day = new Date(`${date}T00:00:00`);
    if (Number.isNaN(day.getTime())) throw new BadRequestException('Informe a data como AAAA-MM-DD.');
    return this.store.all(
      `${BOOKING_SELECT} WHERE c.club_id=? AND cl.owner_id=? AND b.starts_at >= ? AND b.starts_at < ? ORDER BY b.starts_at`,
      clubId, owner.id, day.toISOString(), addDays(day, 1).toISOString(),
    ).map(bookingView);
  }
}

@ApiTags('reservas')
@Controller('api')
export class BookingsController {
  constructor(
    @Inject(BookingsService) private readonly bookings: BookingsService,
    @Inject(AvailabilityHub) private readonly hub: AvailabilityHub,
  ) {}

  @Get('availability')
  @ApiOperation({ summary: 'Vejo a grade de horários de uma quadra num dia' })
  availability(@Query('courtId') courtId: string, @Query('date') date: string) {
    return this.bookings.availability(Number(courtId), date);
  }

  @Sse('events/availability')
  @ApiOperation({ summary: 'Acompanho a grade mudando em tempo real (SSE)' })
  events(@Query('clubId') clubId: string): Observable<MessageEvent> {
    const wanted = Number(clubId);
    return this.hub.stream.pipe(
      filter((event) => !wanted || event.clubId === wanted),
      map((event) => ({ data: event }) as MessageEvent),
    );
  }

  @Post('bookings')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Reservo um horário, uma vez ou toda semana' })
  create(@CurrentUser() user: SessionUser, @Body() dto: BookingDto) {
    return this.bookings.create(user, dto);
  }

  @Get('bookings/mine')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Vejo minhas reservas' })
  mine(@CurrentUser() user: SessionUser) {
    return { bookings: this.bookings.mine(user) };
  }

  @Get('bookings/club')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Vejo as reservas do dia no meu clube' })
  clubBookings(@CurrentUser() user: SessionUser, @Query('clubId') clubId: string, @Query('date') date: string) {
    return { bookings: this.bookings.clubBookings(user, Number(clubId), date) };
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Cancelo minha reserva pela regra do clube' })
  cancel(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.bookings.cancel(user, Number(id));
  }

  @Post('bookings/:id/checkin')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Faço o check-in do jogador pelo código' })
  checkin(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() dto: CheckinDto) {
    return this.bookings.checkin(user, Number(id), dto.code);
  }

  @Post('waitlist')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Entro na lista de espera de um horário cheio' })
  joinWaitlist(@CurrentUser() user: SessionUser, @Body() dto: WaitlistDto) {
    return this.bookings.joinWaitlist(user, dto);
  }

  @Get('waitlist/mine')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Vejo onde estou esperando vaga' })
  myWaitlist(@CurrentUser() user: SessionUser) {
    return { waitlist: this.bookings.myWaitlist(user) };
  }

  @Post('waitlist/:id/leave')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Saio da lista de espera' })
  leaveWaitlist(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.bookings.leaveWaitlist(user, Number(id));
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [BookingsController],
  providers: [BookingsService],
  exports: [BookingsService],
})
export class BookingsModule {}
