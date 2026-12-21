import {
  BadRequestException, Controller, Get, Header, Inject, Injectable, Module, Query, UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../common/db';
import { AuthGuard, CurrentUser, Roles, RolesGuard, type SessionUser } from '../common/http';
import { ClubsModule, ClubsService, clubView, courtView } from './clubs';

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DatabaseService) private readonly store: DatabaseService,
    @Inject(ClubsService) private readonly clubs: ClubsService,
  ) {}

  private range(from: string, to: string): { start: Date; end: Date } {
    const start = new Date(`${from}T00:00:00`);
    const end = new Date(`${to}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      throw new BadRequestException('Informe um período válido (de/até).');
    }
    end.setDate(end.getDate() + 1);
    return { start, end };
  }

  summary(owner: SessionUser, clubId: number, from: string, to: string) {
    this.clubs.ownClub(owner.id, clubId);
    const { start, end } = this.range(from, to);
    const courts = this.store.all(
      `SELECT c.id, c.name, c.open_hour, c.close_hour,
        (SELECT COUNT(*) FROM bookings b WHERE b.court_id=c.id AND b.status IN ('confirmed','checked_in')
          AND b.starts_at >= ? AND b.starts_at < ?) AS bookings,
        (SELECT COALESCE(SUM((julianday(b.ends_at)-julianday(b.starts_at))*24),0) FROM bookings b
          WHERE b.court_id=c.id AND b.status IN ('confirmed','checked_in')
          AND b.starts_at >= ? AND b.starts_at < ?) AS booked_hours
       FROM courts c WHERE c.club_id=? ORDER BY c.name`,
      start.toISOString(), end.toISOString(), start.toISOString(), end.toISOString(), clubId,
    );
    const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000));
    const perCourt = courts.map((row) => {
      const availableHours = (Number(row.close_hour) - Number(row.open_hour)) * days;
      const bookedHours = Number(row.booked_hours);
      return {
        courtId: Number(row.id), courtName: String(row.name),
        bookings: Number(row.bookings), bookedHours: Math.round(bookedHours * 10) / 10,
        availableHours,
        occupancyPercent: availableHours ? Math.round((bookedHours / availableHours) * 1000) / 10 : 0,
      };
    });
    const revenue = this.store.one(
      `SELECT COALESCE(SUM(amount_cents - refund_cents),0) AS total, COUNT(*) AS payments FROM payments
       WHERE club_id=? AND status='paid' AND paid_at >= ? AND paid_at < ?`,
      clubId, start.toISOString(), end.toISOString(),
    );
    const cancellations = this.store.one(
      `SELECT COUNT(*) AS total FROM bookings b JOIN courts c ON c.id=b.court_id
       WHERE c.club_id=? AND b.status='cancelled' AND b.starts_at >= ? AND b.starts_at < ?`,
      clubId, start.toISOString(), end.toISOString(),
    );
    const noShows = this.store.one(
      `SELECT COUNT(*) AS total FROM bookings b JOIN courts c ON c.id=b.court_id
       WHERE c.club_id=? AND b.status='no_show' AND b.starts_at >= ? AND b.starts_at < ?`,
      clubId, start.toISOString(), end.toISOString(),
    );
    const openBalanceRows = this.store.all(
      `SELECT b.id, (b.price_cents - b.discount_cents) AS total_cents,
        (SELECT COALESCE(SUM(p.amount_cents - p.refund_cents),0) FROM payments p WHERE p.booking_id=b.id AND p.status='paid') AS paid_cents
       FROM bookings b JOIN courts c ON c.id=b.court_id
       WHERE c.club_id=? AND b.status IN ('confirmed','checked_in') AND b.starts_at >= ? AND b.starts_at < ?`,
      clubId, start.toISOString(), end.toISOString(),
    );
    const openBalanceCents = openBalanceRows.reduce(
      (acc, r) => acc + Math.max(0, Number(r.total_cents) - Number(r.paid_cents)), 0,
    );
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date(todayStart.getTime() + 86_400_000);
    const blockedToday = Number(this.store.one(
      `SELECT COUNT(DISTINCT b.court_id) AS total FROM court_blocks b JOIN courts c ON c.id=b.court_id
       WHERE c.club_id=? AND b.starts_at < ? AND b.ends_at > ?`,
      clubId, todayEnd.toISOString(), todayStart.toISOString(),
    )?.total ?? 0);
    const members = this.store.one(
      `SELECT COUNT(*) AS total FROM subscriptions s JOIN plans p ON p.id=s.plan_id
       WHERE p.club_id=? AND s.status='active'`,
      clubId,
    );
    return {
      from, to, perCourt,
      revenueCents: Number(revenue?.total ?? 0),
      paidPayments: Number(revenue?.payments ?? 0),
      cancellations: Number(cancellations?.total ?? 0),
      noShows: Number(noShows?.total ?? 0),
      openBalanceCents,
      blockedToday,
      activeMembers: Number(members?.total ?? 0),
    };
  }

  csv(owner: SessionUser, clubId: number, from: string, to: string): string {
    const report = this.summary(owner, clubId, from, to);
    const lines = [
      'quadra;reservas;horas_reservadas;horas_disponiveis;ocupacao_percentual',
      ...report.perCourt.map((court) =>
        [court.courtName, court.bookings, court.bookedHours, court.availableHours, court.occupancyPercent].join(';')),
      `receita_centavos;${report.revenueCents}`,
      `saldo_aberto_centavos;${report.openBalanceCents}`,
      `pagamentos_pagos;${report.paidPayments}`,
      `cancelamentos;${report.cancellations}`,
      `no_shows;${report.noShows}`,
      `mensalistas_ativos;${report.activeMembers}`,
    ];
    return lines.join('\n') + '\n';
  }

  backup(owner: SessionUser, clubId: number) {
    const club = this.clubs.ownClub(owner.id, clubId);
    const courts = this.store.all('SELECT * FROM courts WHERE club_id=? ORDER BY id', clubId).map(courtView);
    const blocks = this.store.all(
      'SELECT b.* FROM court_blocks b JOIN courts c ON c.id=b.court_id WHERE c.club_id=? ORDER BY b.starts_at',
      clubId,
    );
    const plans = this.store.all('SELECT * FROM plans WHERE club_id=? ORDER BY id', clubId);
    const bookings = this.store.all(
      `SELECT b.id, b.court_id, b.starts_at, b.ends_at, b.status, b.price_cents, b.discount_cents,
        b.checkin_code, b.recurring_group, b.cancel_refund_percent, b.created_at, u.name AS player_name
       FROM bookings b JOIN courts c ON c.id=b.court_id JOIN users u ON u.id=b.user_id
       WHERE c.club_id=? ORDER BY b.starts_at DESC`,
      clubId,
    );
    const payments = this.store.all(
      `SELECT id, booking_id, subscription_id, provider, amount_cents, refund_cents,
        installments, status, receipt_number, created_at, paid_at
       FROM payments WHERE club_id=? ORDER BY id DESC`,
      clubId,
    );
    return {
      exportedAt: new Date().toISOString(),
      product: 'Ralbis',
      club: clubView(club),
      courts,
      blocks,
      plans,
      bookings,
      payments,
    };
  }
}

@ApiTags('relatórios')
@Controller('api/reports')
@UseGuards(AuthGuard, RolesGuard)
@Roles('owner')
export class ReportsController {
  constructor(@Inject(ReportsService) private readonly reports: ReportsService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Ocupação, receita e exceções do clube no período' })
  summary(
    @CurrentUser() user: SessionUser,
    @Query('clubId') clubId: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return { report: this.reports.summary(user, Number(clubId), from, to) };
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="ralbis-relatorio.csv"')
  @ApiOperation({ summary: 'Baixar relatório em CSV' })
  csv(
    @CurrentUser() user: SessionUser,
    @Query('clubId') clubId: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return this.reports.csv(user, Number(clubId), from, to);
  }

  @Get('backup.json')
  @Header('Content-Type', 'application/json; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="ralbis-backup.json"')
  @ApiOperation({ summary: 'Exportar backup JSON completo do clube' })
  backup(@CurrentUser() user: SessionUser, @Query('clubId') clubId: string) {
    return this.reports.backup(user, Number(clubId));
  }
}

@Module({
  imports: [ClubsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
