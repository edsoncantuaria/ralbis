import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, Injectable,
  Module, NotFoundException, Param, Post, Query, Req, Sse, UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { Request } from 'express';
import { filter, map, type Observable } from 'rxjs';
import { DatabaseService, type Row } from '../common/db';
import { checkinCode, newToken } from '../common/crypto';
import { AvailabilityHub } from '../common/events';
import {
  AuthGuard, CurrentUser, Roles, RolesGuard, resolveSessionUser, type SessionUser,
} from '../common/http';
import { addDays, money, refundPercent } from '../common/time';
import { courtView } from './clubs';
import { NotificationsModule, NotificationsService } from './notifications';

export class BookingDto {
  @IsInt() courtId!: number;
  @IsString() startsAt!: string;
  @IsString() endsAt!: string;
  @IsOptional() @IsInt() @Min(1) @Max(26) repeatWeeks?: number;
}

export class RescheduleDto {
  @IsOptional() @IsInt() courtId?: number;
  @IsString() startsAt!: string;
  @IsString() endsAt!: string;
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
  const totalCents = Number(row.price_cents) - Number(row.discount_cents);
  const paidCents = Number(row.paid_cents ?? 0);
  const refundCents = Number(row.refund_cents ?? 0);
  const netPaid = Math.max(0, paidCents - refundCents);
  return {
    id: Number(row.id), courtId: Number(row.court_id), userId: Number(row.user_id),
    clubId: row.club_id !== undefined ? Number(row.club_id) : undefined,
    courtName: row.court_name ? String(row.court_name) : undefined,
    clubName: row.club_name ? String(row.club_name) : undefined,
    playerName: row.player_name ? String(row.player_name) : undefined,
    playerAvatar: row.player_avatar ? String(row.player_avatar) : null,
    startsAt: String(row.starts_at), endsAt: String(row.ends_at),
    status: String(row.status), priceCents: Number(row.price_cents),
    discountCents: Number(row.discount_cents),
    totalCents,
    paidCents: netPaid,
    refundCents,
    remainingCents: Math.max(0, totalCents - netPaid),
    checkinCode: String(row.checkin_code),
    recurringGroup: row.recurring_group ? String(row.recurring_group) : null,
    cancelRefundPercent: row.cancel_refund_percent === null ? null : Number(row.cancel_refund_percent),
  };
}

const BOOKING_SELECT = `
  SELECT b.*, c.club_id, c.name AS court_name, cl.name AS club_name,
    u.name AS player_name, u.avatar AS player_avatar,
    (SELECT COALESCE(SUM(p.amount_cents),0) FROM payments p WHERE p.booking_id=b.id AND p.status IN ('paid','refunded')) AS paid_cents,
    (SELECT COALESCE(SUM(p.refund_cents),0) FROM payments p WHERE p.booking_id=b.id AND p.status IN ('paid','refunded')) AS refund_cents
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
      'SELECT c.*, cl.name AS club_name, cl.owner_id, cl.cancel_full_refund_hours FROM courts c JOIN clubs cl ON cl.id=c.club_id WHERE c.id=? AND c.active=1',
      courtId,
    );
    if (!row) throw new NotFoundException('Quadra não encontrada.');
    return row;
  }

  /** Grade de horários de uma quadra num dia: livre, reservado, bloqueado ou já passou. */
  availability(courtId: number, date: string, viewer: SessionUser | null = null) {
    const court = this.court(courtId);
    const day = new Date(`${date}T00:00:00`);
    if (Number.isNaN(day.getTime())) throw new BadRequestException('Informe a data como AAAA-MM-DD.');
    const slotMinutes = Number(court.slot_minutes);
    const isClubOwner = viewer !== null && Number(court.owner_id) === viewer.id;
    const bookings = this.store.all(
      `${BOOKING_SELECT} WHERE b.court_id=? AND b.status IN ('confirmed','checked_in') AND b.starts_at < ? AND b.ends_at > ?`,
      courtId, addDays(day, 1).toISOString(), day.toISOString(),
    );
    const blocks = this.store.all(
      'SELECT starts_at, ends_at, reason FROM court_blocks WHERE court_id=? AND starts_at < ? AND ends_at > ?',
      courtId, addDays(day, 1).toISOString(), day.toISOString(),
    );
    const waits = this.store.all(
      "SELECT starts_at, ends_at FROM waitlist WHERE court_id=? AND status='waiting' AND starts_at < ? AND ends_at > ?",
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
        const match = bookings.find((b) => new Date(String(b.starts_at)) < end && start < new Date(String(b.ends_at)));
        const block = blocks.find((b) => new Date(String(b.starts_at)) < end && start < new Date(String(b.ends_at)));
        const waitCount = waits.filter((w) => new Date(String(w.starts_at)) < end && start < new Date(String(w.ends_at))).length;
        const canSeeDetail = match && (isClubOwner || (viewer && Number(match.user_id) === viewer.id));
        slots.push({
          startsAt: start.toISOString(), endsAt: end.toISOString(),
          label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
          status: end <= now ? 'past' : block ? 'blocked' : match ? 'booked' : 'free',
          reason: block ? String(block.reason) : undefined,
          priceCents: Math.round((Number(court.price_hour_cents) * slotMinutes) / 60),
          isRecurring: Boolean(match?.recurring_group),
          isMember: Boolean(match && Number(match.discount_cents) > 0),
          waitlistCount: waitCount,
          booking: canSeeDetail ? bookingView(match) : undefined,
        });
      }
    }
    return { courtId, date, slots };
  }

  /** Grade do dia com todas as quadras do clube em colunas. */
  dayGrid(clubId: number, date: string, viewer: SessionUser | null = null) {
    const club = this.store.one('SELECT * FROM clubs WHERE id=?', clubId);
    if (!club) throw new NotFoundException('Clube não encontrado.');
    const courts = this.store.all('SELECT * FROM courts WHERE club_id=? AND active=1 ORDER BY name', clubId);
    const grid: Record<number, ReturnType<BookingsService['availability']>['slots']> = {};
    const hourSet = new Set<string>();
    for (const c of courts) {
      const av = this.availability(Number(c.id), date, viewer);
      grid[Number(c.id)] = av.slots;
      for (const s of av.slots) hourSet.add(s.label);
    }
    const hours = Array.from(hourSet).sort();
    return { clubId, date, courts: courts.map(courtView), hours, grid };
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

  private assertFree(courtId: number, start: Date, end: Date, excludeBookingId?: number): void {
    const booking = excludeBookingId
      ? this.store.one(
          `SELECT id FROM bookings WHERE court_id=? AND id<>? AND status IN ('confirmed','checked_in')
           AND starts_at < ? AND ends_at > ?`,
          courtId, excludeBookingId, end.toISOString(), start.toISOString(),
        )
      : this.store.one(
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
      `Olá, ${user.name}. Reserva na ${String(court.name)} (${String(court.club_name)}) confirmada para ${start.toLocaleString('pt-BR')}. Total: ${money(price - discount)}. Código de check-in: ${String(first.checkin_code)}.`,
      'booking',
    );
    return { bookings: created.map((id) => bookingView(this.store.one(`${BOOKING_SELECT} WHERE b.id=?`, id) as Row)) };
  }

  /** Remarcar uma reserva confirmada com trava de conflito em transação imediata. */
  reschedule(user: SessionUser, bookingId: number, dto: RescheduleDto) {
    const row = this.store.one(`${BOOKING_SELECT} WHERE b.id=?`, bookingId);
    if (!row) throw new NotFoundException('Reserva não encontrada.');
    const oldCourt = this.court(Number(row.court_id));
    const isOwner = Number(oldCourt.owner_id) === user.id;
    if (Number(row.user_id) !== user.id && !isOwner) throw new NotFoundException('Reserva não encontrada.');
    if (String(row.status) !== 'confirmed') throw new BadRequestException('Só é possível remarcar uma reserva confirmada.');
    const targetCourtId = dto.courtId ?? Number(row.court_id);
    const targetCourt = this.court(targetCourtId);
    if (Number(targetCourt.club_id) !== Number(oldCourt.club_id)) {
      throw new BadRequestException('A remarcação deve ser feita para uma quadra do mesmo clube.');
    }
    const start = new Date(dto.startsAt);
    const end = new Date(dto.endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      throw new BadRequestException('Informe início e fim válidos para remarcar.');
    }
    if (start < new Date()) throw new BadRequestException('O novo horário já passou.');
    const hours = (end.getTime() - start.getTime()) / 3_600_000;
    if (hours > 6) throw new BadRequestException('Uma reserva pode ter no máximo 6 horas seguidas.');
    const price = Math.round(Number(targetCourt.price_hour_cents) * hours);
    const discount = this.discountFor(Number(row.user_id), Number(targetCourt.club_id), price);
    this.store.transaction(() => {
      this.assertFree(targetCourtId, start, end, bookingId);
      this.store.run(
        'UPDATE bookings SET court_id=?, starts_at=?, ends_at=?, price_cents=?, discount_cents=? WHERE id=?',
        targetCourtId, start.toISOString(), end.toISOString(), price, discount, bookingId,
      );
    });
    this.hub.publish({ clubId: Number(targetCourt.club_id), courtId: targetCourtId, kind: 'rescheduled' });
    return { booking: bookingView(this.store.one(`${BOOKING_SELECT} WHERE b.id=?`, bookingId) as Row) };
  }

  cancel(user: SessionUser, bookingId: number) {
    const row = this.store.one(`${BOOKING_SELECT} WHERE b.id=?`, bookingId);
    if (!row) throw new NotFoundException('Reserva não encontrada.');
    const court = this.court(Number(row.court_id));
    const isOwner = Number(court.owner_id) === user.id;
    if (Number(row.user_id) !== user.id && !isOwner) throw new NotFoundException('Reserva não encontrada.');
    if (String(row.status) !== 'confirmed') throw new BadRequestException('Só é possível cancelar uma reserva confirmada.');
    const percent = refundPercent(new Date(String(row.starts_at)), new Date(), Number(court.cancel_full_refund_hours));
    let refundCents = 0;
    let retainedCents = 0;
    const promoted = this.store.transaction(() => {
      this.store.run(
        "UPDATE bookings SET status='cancelled', cancel_refund_percent=? WHERE id=?", percent, bookingId,
      );
      const paidRows = this.store.all(
        "SELECT id, amount_cents FROM payments WHERE booking_id=? AND status='paid'", bookingId,
      );
      for (const p of paidRows) {
        const amt = Number(p.amount_cents);
        if (percent === 100) {
          this.store.run("UPDATE payments SET status='refunded', refund_cents=? WHERE id=?", amt, Number(p.id));
          refundCents += amt;
        } else if (percent > 0) {
          const ref = Math.round((amt * percent) / 100);
          this.store.run('UPDATE payments SET refund_cents=? WHERE id=?', ref, Number(p.id));
          refundCents += ref;
          retainedCents += amt - ref;
        } else {
          retainedCents += amt;
        }
      }
      return this.promoteWaitlist(Number(row.court_id), String(row.starts_at), String(row.ends_at), court);
    });
    this.hub.publish({ clubId: Number(court.club_id), courtId: Number(row.court_id), kind: 'cancelled' });
    return { ok: true, refundPercent: percent, refundCents, retainedCents, promotedBookingId: promoted };
  }

  /** Quem esperava entra: a vaga vira reserva confirmada e o jogador recebe aviso por e-mail. */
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
      `Vaga liberada e confirmada — ${String(court.name)}`,
      `Olá, ${String(next.name)}. O horário aguardado na ${String(court.name)} vagou e foi reservado para ${new Date(startsAt).toLocaleString('pt-BR')}. Acesse o painel para efetuar o pagamento.`,
      'waitlist',
    );
    this.hub.publish({ clubId: Number(court.club_id), courtId, kind: 'waitlist-promoted' });
    return bookingId;
  }

  joinWaitlist(user: SessionUser, dto: WaitlistDto) {
    this.court(dto.courtId);
    const start = new Date(dto.startsAt);
    const end = new Date(dto.endsAt);
    if (Number.isNaN(start.getTime()) || end <= start) throw new BadRequestException('Informe o período desejado para espera.');
    const existing = this.store.one(
      "SELECT id FROM waitlist WHERE court_id=? AND user_id=? AND status='waiting' AND starts_at=?",
      dto.courtId, user.id, start.toISOString(),
    );
    if (existing) throw new BadRequestException('Já existe entrada ativa na lista de espera desse horário.');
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
      `${BOOKING_SELECT} WHERE b.id=? AND cl.owner_id=?`,
      bookingId, owner.id,
    );
    if (!row) throw new NotFoundException('Reserva não encontrada neste clube.');
    if (String(row.checkin_code).toUpperCase() !== code.trim().toUpperCase()) {
      throw new BadRequestException('O código de check-in não confere.');
    }
    if (String(row.status) !== 'confirmed') throw new BadRequestException('Essa reserva não está aguardando check-in.');
    this.store.run("UPDATE bookings SET status='checked_in' WHERE id=?", bookingId);
    this.hub.publish({ clubId: Number(row.club_id), courtId: Number(row.court_id), kind: 'checked-in' });
    return { ok: true, playerName: String(row.player_name) };
  }

  markNoShow(owner: SessionUser, bookingId: number) {
    const row = this.store.one(
      `${BOOKING_SELECT} WHERE b.id=? AND cl.owner_id=?`,
      bookingId, owner.id,
    );
    if (!row) throw new NotFoundException('Reserva não encontrada neste clube.');
    if (String(row.status) !== 'confirmed') throw new BadRequestException('Só é possível registrar falta em reservas confirmadas.');
    this.store.run("UPDATE bookings SET status='no_show' WHERE id=?", bookingId);
    this.hub.publish({ clubId: Number(row.club_id), courtId: Number(row.court_id), kind: 'no-show' });
    return { ok: true, booking: bookingView(this.store.one(`${BOOKING_SELECT} WHERE b.id=?`, bookingId) as Row) };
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
    @Inject(DatabaseService) private readonly store: DatabaseService,
  ) {}

  @Get('availability')
  @ApiOperation({ summary: 'Grade de horários de uma quadra num dia' })
  availability(@Req() req: Request, @Query('courtId') courtId: string, @Query('date') date: string) {
    return this.bookings.availability(Number(courtId), date, resolveSessionUser(this.store, req));
  }

  @Get('availability/day')
  @ApiOperation({ summary: 'Grade completa do dia com todas as quadras do clube em colunas' })
  dayGrid(@Req() req: Request, @Query('clubId') clubId: string, @Query('date') date: string) {
    return this.bookings.dayGrid(Number(clubId), date, resolveSessionUser(this.store, req));
  }

  @Sse('events/availability')
  @ApiOperation({ summary: 'Grade atualizada em tempo real (SSE)' })
  events(@Query('clubId') clubId: string): Observable<MessageEvent> {
    const wanted = Number(clubId);
    return this.hub.stream.pipe(
      filter((event) => !wanted || event.clubId === wanted),
      map((event) => ({ data: event }) as MessageEvent),
    );
  }

  @Post('bookings')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Reservar um horário, uma vez ou toda semana' })
  create(@CurrentUser() user: SessionUser, @Body() dto: BookingDto) {
    return this.bookings.create(user, dto);
  }

  @Post('bookings/:id/reschedule')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Remarcar uma reserva confirmada' })
  reschedule(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() dto: RescheduleDto) {
    return this.bookings.reschedule(user, Number(id), dto);
  }

  @Get('bookings/mine')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Reservas da conta' })
  mine(@CurrentUser() user: SessionUser) {
    return { bookings: this.bookings.mine(user) };
  }

  @Get('bookings/club')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Reservas do dia no clube' })
  clubBookings(@CurrentUser() user: SessionUser, @Query('clubId') clubId: string, @Query('date') date: string) {
    return { bookings: this.bookings.clubBookings(user, Number(clubId), date) };
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Cancelar reserva pela regra do clube' })
  cancel(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.bookings.cancel(user, Number(id));
  }

  @Post('bookings/:id/checkin')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Check-in do jogador pelo código' })
  checkin(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() dto: CheckinDto) {
    return this.bookings.checkin(user, Number(id), dto.code);
  }

  @Post('bookings/:id/no-show')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Registrar não comparecimento (no-show)' })
  noShow(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.bookings.markNoShow(user, Number(id));
  }

  @Post('waitlist')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Entrar na lista de espera de um horário cheio' })
  joinWaitlist(@CurrentUser() user: SessionUser, @Body() dto: WaitlistDto) {
    return this.bookings.joinWaitlist(user, dto);
  }

  @Get('waitlist/mine')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Lista de espera da conta' })
  myWaitlist(@CurrentUser() user: SessionUser) {
    return { waitlist: this.bookings.myWaitlist(user) };
  }

  @Post('waitlist/:id/leave')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Sair da lista de espera' })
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
