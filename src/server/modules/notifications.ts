import { Controller, Get, Inject, Injectable, Module, UseGuards } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../common/db';
import { AuthGuard, CurrentUser, Roles, RolesGuard, type SessionUser } from '../common/http';
import { MailService } from '../common/mail';

/**
 * Fila de notificações (outbox): quem produz grava na tabela; o worker do cron
 * entrega por SMTP com tentativas. Sem SMTP, a linha fica na fila e o painel mostra.
 */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(DatabaseService) private readonly store: DatabaseService,
    @Inject(MailService) private readonly mail: MailService,
  ) {}

  enqueue(recipient: string, subject: string, body: string, kind = 'email'): void {
    this.store.run(
      'INSERT INTO outbox (kind,recipient,subject,body,created_at) VALUES (?,?,?,?,?)',
      kind, recipient, subject, body, new Date().toISOString(),
    );
  }

  async processQueue(limit = 20): Promise<{ sent: number; failed: number; queued: number }> {
    const rows = this.store.all(
      "SELECT * FROM outbox WHERE status = 'queued' ORDER BY id LIMIT ?", limit,
    );
    let sent = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        await this.mail.send({ to: String(row.recipient), subject: String(row.subject), body: String(row.body) });
        this.store.run("UPDATE outbox SET status='sent', sent_at=?, attempts=attempts+1 WHERE id=?", new Date().toISOString(), Number(row.id));
        sent++;
      } catch {
        const attempts = Number(row.attempts) + 1;
        this.store.run(
          'UPDATE outbox SET attempts=?, status=? WHERE id=?',
          attempts, attempts >= 5 ? 'failed' : 'queued', Number(row.id),
        );
        failed++;
      }
    }
    const queued = Number(this.store.one("SELECT COUNT(*) AS total FROM outbox WHERE status='queued'")?.total ?? 0);
    return { sent, failed, queued };
  }

  /** Lembrete do jogo de amanhã e expiração de lista de espera velha. */
  dailyJobs(now = new Date()): { reminders: number } {
    const tomorrow = new Date(now.getTime() + 86_400_000);
    const rows = this.store.all(
      `SELECT b.id, b.starts_at, u.email, u.name, c.name AS court, cl.name AS club
       FROM bookings b JOIN users u ON u.id=b.user_id JOIN courts c ON c.id=b.court_id
       JOIN clubs cl ON cl.id=c.club_id
       WHERE b.status='confirmed' AND b.starts_at >= ? AND b.starts_at < ?`,
      now.toISOString(), tomorrow.toISOString(),
    );
    for (const row of rows) {
      const when = new Date(String(row.starts_at)).toLocaleString('pt-BR');
      this.enqueue(
        String(row.email),
        `Seu jogo é amanhã — ${String(row.court)}`,
        `Oi, ${String(row.name)}. Sua reserva na ${String(row.court)} (${String(row.club)}) é em ${when}. Chegue 10 minutos antes e faça o check-in na recepção.`,
        'reminder',
      );
    }
    this.store.run(
      "UPDATE waitlist SET status='left' WHERE status='waiting' AND starts_at < ?",
      now.toISOString(),
    );
    return { reminders: rows.length };
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    await this.processQueue();
  }

  @Cron(CronExpression.EVERY_DAY_AT_7AM)
  morning(): void {
    this.dailyJobs();
  }
}

@ApiTags('notificações')
@Controller('api/notifications')
@UseGuards(AuthGuard, RolesGuard)
export class NotificationsController {
  constructor(
    @Inject(DatabaseService) private readonly store: DatabaseService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  @Get('queue')
  @Roles('owner')
  @ApiOperation({ summary: 'Estado da fila de e-mails do meu clube' })
  queue(@CurrentUser() _user: SessionUser) {
    const rows = this.store.all(
      'SELECT status, COUNT(*) AS total FROM outbox GROUP BY status',
    );
    const recent = this.store.all(
      'SELECT id, kind, recipient, subject, status, attempts, created_at FROM outbox ORDER BY id DESC LIMIT 20',
    );
    return { totals: rows, recent, smtpConfigured: Boolean(process.env.SMTP_HOST) };
  }
}

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
