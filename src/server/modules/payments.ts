import {
  BadRequestException, Body, Controller, Get, Headers, HttpCode, Inject, Injectable,
  Module, NotFoundException, Param, Post, Query, Req, ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseService, type Row } from '../common/db';
import { AuthGuard, CurrentUser, Roles, RolesGuard, type AuthedRequest, type SessionUser } from '../common/http';
import { money } from '../common/time';
import { pixPayload } from '../common/pix';
import { NotificationsModule, NotificationsService } from './notifications';

export class PaymentDto {
  @IsOptional() @IsInt() bookingId?: number;
  @IsOptional() @IsInt() subscriptionId?: number;
  @IsInt() @Min(1) @Max(100) percentNow!: number;
  @IsInt() @Min(1) @Max(12) installments!: number;
}

export class ManualPaymentDto {
  @IsInt() bookingId!: number;
  @IsInt() @Min(1) amountCents!: number;
  @IsIn(['pix', 'cash', 'card']) method!: 'pix' | 'cash' | 'card';
}

export function paymentView(row: Row) {
  return {
    id: Number(row.id),
    bookingId: row.booking_id === null ? null : Number(row.booking_id),
    subscriptionId: row.subscription_id === null ? null : Number(row.subscription_id),
    provider: String(row.provider), amountCents: Number(row.amount_cents),
    refundCents: Number(row.refund_cents ?? 0),
    installments: Number(row.installments), status: String(row.status),
    checkoutUrl: row.checkout_url ? String(row.checkout_url) : null,
    pixPayload: row.pix_payload ? String(row.pix_payload) : null,
    receiptNumber: row.receipt_number ? String(row.receipt_number) : null,
    createdAt: String(row.created_at), paidAt: row.paid_at ? String(row.paid_at) : null,
    payerName: row.payer_name ? String(row.payer_name) : undefined,
    courtName: row.court_name ? String(row.court_name) : undefined,
  };
}

function hmacHex(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(DatabaseService) private readonly store: DatabaseService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  provider(): string {
    return (process.env.PAYMENT_PROVIDER ?? 'pix').toLowerCase();
  }

  private chargeTarget(user: SessionUser, dto: PaymentDto): { total: number; clubId: number; label: string } {
    if (dto.bookingId) {
      const row = this.store.one(
        `SELECT b.*, c.club_id, c.name AS court_name FROM bookings b JOIN courts c ON c.id=b.court_id
         WHERE b.id=? AND b.user_id=?`,
        dto.bookingId, user.id,
      );
      if (!row) throw new NotFoundException('Reserva não encontrada nesta conta.');
      if (String(row.status) === 'cancelled') throw new BadRequestException('Essa reserva foi cancelada.');
      const paid = Number(this.store.one(
        "SELECT COALESCE(SUM(amount_cents - refund_cents),0) AS total FROM payments WHERE booking_id=? AND status='paid'",
        dto.bookingId,
      )?.total ?? 0);
      const total = Number(row.price_cents) - Number(row.discount_cents) - paid;
      if (total <= 0) throw new BadRequestException('Essa reserva já está quitada.');
      return { total, clubId: Number(row.club_id), label: `Reserva — ${String(row.court_name)}` };
    }
    if (dto.subscriptionId) {
      const row = this.store.one(
        `SELECT s.*, p.club_id, p.name AS plan_name, p.price_month_cents FROM subscriptions s
         JOIN plans p ON p.id=s.plan_id WHERE s.id=? AND s.user_id=?`,
        dto.subscriptionId, user.id,
      );
      if (!row) throw new NotFoundException('Assinatura não encontrada nesta conta.');
      return { total: Number(row.price_month_cents), clubId: Number(row.club_id), label: `Mensalidade — ${String(row.plan_name)}` };
    }
    throw new BadRequestException('Informe a reserva ou a mensalidade para cobrança.');
  }

  async create(user: SessionUser, dto: PaymentDto) {
    const target = this.chargeTarget(user, dto);
    const amount = Math.max(1, Math.round((target.total * dto.percentNow) / 100));
    const provider = this.provider();
    const id = this.store.run(
      `INSERT INTO payments (booking_id,subscription_id,user_id,club_id,provider,amount_cents,installments,created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      dto.bookingId ?? null, dto.subscriptionId ?? null, user.id, target.clubId,
      provider, amount, dto.installments, new Date().toISOString(),
    );
    try {
      if (provider === 'pix') this.fillPix(id, amount);
      else if (provider === 'mercadopago') await this.fillMercadoPago(id, amount, dto.installments, target.label, user);
      else if (provider === 'stripe') await this.fillStripe(id, amount, dto.installments, target.label, user);
      else throw new ServiceUnavailableException(`Provedor de pagamento desconhecido: ${provider}.`);
    } catch (error) {
      this.store.run("UPDATE payments SET status='failed' WHERE id=?", id);
      throw error;
    }
    return paymentView(this.store.one('SELECT * FROM payments WHERE id=?', id) as Row);
  }

  /** Lançamento manual na recepção (dinheiro, Pix direto ou maquininha do clube), parcial ou total. */
  recordManual(owner: SessionUser, dto: ManualPaymentDto) {
    const booking = this.store.one(
      `SELECT b.*, c.club_id FROM bookings b JOIN courts c ON c.id=b.court_id
       JOIN clubs cl ON cl.id=c.club_id WHERE b.id=? AND cl.owner_id=?`,
      dto.bookingId, owner.id,
    );
    if (!booking) throw new NotFoundException('Reserva não encontrada neste clube.');
    if (String(booking.status) === 'cancelled') throw new BadRequestException('Não é possível receber pagamento de reserva cancelada.');
    const paid = Number(this.store.one(
      "SELECT COALESCE(SUM(amount_cents - refund_cents),0) AS total FROM payments WHERE booking_id=? AND status='paid'",
      dto.bookingId,
    )?.total ?? 0);
    const remaining = Number(booking.price_cents) - Number(booking.discount_cents) - paid;
    if (remaining <= 0) throw new BadRequestException('Essa reserva já está quitada.');
    if (dto.amountCents > remaining) throw new BadRequestException('O valor informado excede o saldo em aberto da reserva.');
    const now = new Date().toISOString();
    const id = this.store.run(
      `INSERT INTO payments (booking_id,subscription_id,user_id,club_id,provider,amount_cents,installments,status,created_at)
       VALUES (?,NULL,?,?,?,?,?,'pending',?)`,
      dto.bookingId, Number(booking.user_id), Number(booking.club_id),
      `manual_${dto.method}`, dto.amountCents, 1, now,
    );
    this.settle(id);
    return paymentView(this.store.one('SELECT * FROM payments WHERE id=?', id) as Row);
  }

  private fillPix(paymentId: number, amountCents: number): void {
    const key = process.env.PIX_KEY;
    if (!key) throw new ServiceUnavailableException('Chave Pix do clube não configurada (PIX_KEY).');
    const payload = pixPayload({
      key,
      receiverName: process.env.PIX_RECEIVER_NAME ?? 'RALBIS',
      receiverCity: process.env.PIX_RECEIVER_CITY ?? 'BRASIL',
      amountCents,
      txid: `RALBIS${paymentId}`,
    });
    this.store.run('UPDATE payments SET pix_payload=? WHERE id=?', payload, paymentId);
  }

  private async fillMercadoPago(paymentId: number, amountCents: number, installments: number, label: string, user: SessionUser): Promise<void> {
    const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
    if (!token) throw new ServiceUnavailableException('Mercado Pago não configurado (MERCADOPAGO_ACCESS_TOKEN).');
    const base = process.env.MERCADOPAGO_API_BASE ?? 'https://api.mercadopago.com';
    const appUrl = process.env.APP_URL ?? 'http://localhost:8787';
    const response = await fetch(`${base}/checkout/preferences`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ title: label, quantity: 1, unit_price: amountCents / 100, currency_id: 'BRL' }],
        payer: { email: user.email },
        payment_methods: { installments },
        external_reference: String(paymentId),
        notification_url: `${appUrl}/api/webhooks/mercadopago`,
        back_urls: { success: `${appUrl}/#pagamento=ok`, failure: `${appUrl}/#pagamento=falhou` },
      }),
    });
    if (!response.ok) throw new ServiceUnavailableException('O Mercado Pago recusou a criação da cobrança.');
    const data = (await response.json()) as { id?: string; init_point?: string };
    this.store.run('UPDATE payments SET external_id=?, checkout_url=? WHERE id=?', data.id ?? null, data.init_point ?? null, paymentId);
  }

  private async fillStripe(paymentId: number, amountCents: number, installments: number, label: string, user: SessionUser): Promise<void> {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new ServiceUnavailableException('Stripe não configurada (STRIPE_SECRET_KEY).');
    const base = process.env.STRIPE_API_BASE ?? 'https://api.stripe.com';
    const appUrl = process.env.APP_URL ?? 'http://localhost:8787';
    const form = new URLSearchParams({
      mode: 'payment',
      success_url: `${appUrl}/#pagamento=ok`,
      cancel_url: `${appUrl}/#pagamento=falhou`,
      customer_email: user.email,
      client_reference_id: String(paymentId),
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'brl',
      'line_items[0][price_data][unit_amount]': String(amountCents),
      'line_items[0][price_data][product_data][name]': label,
    });
    if (installments > 1) {
      form.set('payment_method_types[0]', 'card');
      form.set('payment_method_options[card][installments][enabled]', 'true');
    }
    const response = await fetch(`${base}/v1/checkout/sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!response.ok) throw new ServiceUnavailableException('A Stripe recusou a criação da cobrança.');
    const data = (await response.json()) as { id?: string; url?: string };
    this.store.run('UPDATE payments SET external_id=?, checkout_url=? WHERE id=?', data.id ?? null, data.url ?? null, paymentId);
  }

  settle(paymentId: number): void {
    const row = this.store.one('SELECT * FROM payments WHERE id=?', paymentId);
    if (!row || String(row.status) === 'paid') return;
    const receipt = `RAL-${String(paymentId).padStart(6, '0')}`;
    this.store.run(
      "UPDATE payments SET status='paid', paid_at=?, receipt_number=? WHERE id=?",
      new Date().toISOString(), receipt, paymentId,
    );
    const user = this.store.one('SELECT email, name FROM users WHERE id=?', Number(row.user_id));
    if (user) {
      this.notifications.enqueue(
        String(user.email),
        `Recibo ${receipt} — ${money(Number(row.amount_cents))}`,
        `Olá, ${String(user.name)}. Pagamento de ${money(Number(row.amount_cents))} confirmado em ${Number(row.installments)}x via ${String(row.provider)}. Recibo ${receipt}.`,
        'receipt',
      );
    }
  }

  /** Confirmação manual do dono (Pix recebido na conta do clube, dinheiro na recepção). */
  confirmByOwner(owner: SessionUser, paymentId: number) {
    const row = this.store.one(
      `SELECT p.id FROM payments p JOIN clubs cl ON cl.id=p.club_id
       WHERE p.id=? AND cl.owner_id=?`,
      paymentId, owner.id,
    );
    if (!row) throw new NotFoundException('Pagamento não encontrado neste clube.');
    this.settle(paymentId);
    return paymentView(this.store.one('SELECT * FROM payments WHERE id=?', paymentId) as Row);
  }

  mine(user: SessionUser) {
    return this.store.all(
      `SELECT p.*, c.name AS court_name FROM payments p
       LEFT JOIN bookings b ON b.id=p.booking_id LEFT JOIN courts c ON c.id=b.court_id
       WHERE p.user_id=? ORDER BY p.id DESC LIMIT 100`,
      user.id,
    ).map(paymentView);
  }

  clubPayments(owner: SessionUser, clubId: number) {
    const club = this.store.one('SELECT id FROM clubs WHERE id=? AND owner_id=?', clubId, owner.id);
    if (!club) throw new NotFoundException('Clube não encontrado nesta conta.');
    return this.store.all(
      `SELECT p.*, u.name AS payer_name, c.name AS court_name
       FROM payments p JOIN users u ON u.id=p.user_id
       LEFT JOIN bookings b ON b.id=p.booking_id LEFT JOIN courts c ON c.id=b.court_id
       WHERE p.club_id=? ORDER BY p.id DESC LIMIT 100`,
      clubId,
    ).map(paymentView);
  }

  receipt(user: SessionUser, paymentId: number) {
    const row = this.store.one(
      `SELECT p.*, cl.name AS club_name, cl.city AS club_city, cl.address AS club_address,
        u.name AS payer_name, u.email AS payer_email,
        b.starts_at AS booking_starts_at, b.ends_at AS booking_ends_at,
        b.price_cents AS booking_price_cents, b.discount_cents AS booking_discount_cents,
        b.status AS booking_status, c.name AS court_name
       FROM payments p
       JOIN clubs cl ON cl.id=p.club_id JOIN users u ON u.id=p.user_id
       LEFT JOIN bookings b ON b.id=p.booking_id LEFT JOIN courts c ON c.id=b.court_id
       WHERE p.id=? AND (p.user_id=? OR cl.owner_id=?)`,
      paymentId, user.id, user.id,
    );
    if (!row) throw new NotFoundException('Recibo não encontrado.');
    let bookingTotalCents: number | null = null;
    let bookingPaidCents: number | null = null;
    let bookingRemainingCents: number | null = null;
    if (row.booking_id !== null) {
      bookingTotalCents = Number(row.booking_price_cents) - Number(row.booking_discount_cents);
      bookingPaidCents = Number(this.store.one(
        "SELECT COALESCE(SUM(amount_cents - refund_cents),0) AS total FROM payments WHERE booking_id=? AND status='paid'",
        Number(row.booking_id),
      )?.total ?? 0);
      bookingRemainingCents = Math.max(0, bookingTotalCents - bookingPaidCents);
    }
    return {
      ...paymentView(row),
      clubName: String(row.club_name),
      clubCity: String(row.club_city ?? ''),
      clubAddress: String(row.club_address ?? ''),
      payerName: String(row.payer_name),
      payerEmail: String(row.payer_email),
      courtName: row.court_name ? String(row.court_name) : null,
      bookingStartsAt: row.booking_starts_at ? String(row.booking_starts_at) : null,
      bookingEndsAt: row.booking_ends_at ? String(row.booking_ends_at) : null,
      bookingStatus: row.booking_status ? String(row.booking_status) : null,
      bookingTotalCents,
      bookingPaidCents,
      bookingRemainingCents,
      amountLabel: money(Number(row.amount_cents)),
      remainingLabel: bookingRemainingCents !== null ? money(bookingRemainingCents) : null,
    };
  }

  /** Webhook Pix do PSP: HMAC-SHA256 do corpo cru com PIX_WEBHOOK_SECRET. */
  pixWebhook(raw: Buffer, signature: string | undefined): { ok: boolean } {
    const secret = process.env.PIX_WEBHOOK_SECRET;
    if (!secret || !signature || !safeEqual(hmacHex(secret, raw.toString('utf8')), signature)) {
      throw new BadRequestException('Assinatura do webhook não confere.');
    }
    const data = JSON.parse(raw.toString('utf8')) as { txid?: string; paymentId?: number };
    const paymentId = data.paymentId ?? Number(String(data.txid ?? '').replace(/^(RALBIS|SETVIA)/, ''));
    if (paymentId) this.settle(paymentId);
    return { ok: true };
  }

  stripeWebhook(raw: Buffer, signature: string | undefined): { ok: boolean } {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret || !signature) throw new BadRequestException('Assinatura do webhook não confere.');
    const parts = Object.fromEntries(signature.split(',').map((part) => part.split('=')));
    const expected = hmacHex(secret, `${parts.t}.${raw.toString('utf8')}`);
    if (!parts.v1 || !safeEqual(expected, parts.v1)) throw new BadRequestException('Assinatura do webhook não confere.');
    const event = JSON.parse(raw.toString('utf8')) as {
      type?: string;
      data?: { object?: { client_reference_id?: string } };
    };
    if (event.type === 'checkout.session.completed' && event.data?.object?.client_reference_id) {
      this.settle(Number(event.data.object.client_reference_id));
    }
    return { ok: true };
  }

  async mercadoPagoWebhook(raw: Buffer, signature: string | undefined, requestId: string | undefined): Promise<{ ok: boolean }> {
    const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET;
    const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
    if (!secret || !signature) throw new BadRequestException('Assinatura do webhook não confere.');
    const data = JSON.parse(raw.toString('utf8')) as { type?: string; data?: { id?: string } };
    const parts = Object.fromEntries(signature.split(',').map((part) => part.trim().split('=')));
    const manifest = `id:${data.data?.id ?? ''};request-id:${requestId ?? ''};ts:${parts.ts ?? ''};`;
    if (!parts.v1 || !safeEqual(hmacHex(secret, manifest), parts.v1)) {
      throw new BadRequestException('Assinatura do webhook não confere.');
    }
    if (data.type === 'payment' && data.data?.id && token) {
      const base = process.env.MERCADOPAGO_API_BASE ?? 'https://api.mercadopago.com';
      const response = await fetch(`${base}/v1/payments/${data.data.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const payment = (await response.json()) as { status?: string; external_reference?: string };
        if (payment.status === 'approved' && payment.external_reference) {
          this.settle(Number(payment.external_reference));
        }
      }
    }
    return { ok: true };
  }
}

@ApiTags('pagamentos')
@Controller('api')
export class PaymentsController {
  constructor(@Inject(PaymentsService) private readonly payments: PaymentsService) {}

  @Post('payments')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Pagar reserva ou mensalidade, parcial ou em até 12x' })
  create(@CurrentUser() user: SessionUser, @Body() dto: PaymentDto) {
    return this.payments.create(user, dto);
  }

  @Post('payments/manual')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Registrar recebimento manual parcial ou total na recepção' })
  manual(@CurrentUser() user: SessionUser, @Body() dto: ManualPaymentDto) {
    return { payment: this.payments.recordManual(user, dto) };
  }

  @Get('payments/mine')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Pagamentos e recibos da conta' })
  mine(@CurrentUser() user: SessionUser) {
    return { payments: this.payments.mine(user), provider: this.payments.provider() };
  }

  @Get('payments/club')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Pagamentos recebidos e pendentes do clube' })
  clubPayments(@CurrentUser() user: SessionUser, @Query('clubId') clubId: string) {
    return { payments: this.payments.clubPayments(user, Number(clubId)), provider: this.payments.provider() };
  }

  @Get('payments/:id/receipt')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Abrir recibo detalhado com valor pago e saldo' })
  receipt(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return { receipt: this.payments.receipt(user, Number(id)) };
  }

  @Post('payments/:id/confirm')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('owner')
  @ApiOperation({ summary: 'Confirmar recebimento pendente no clube' })
  confirm(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return { payment: this.payments.confirmByOwner(user, Number(id)) };
  }

  @Post('webhooks/pix')
  @HttpCode(200)
  @ApiOperation({ summary: 'Webhook assinado do PSP Pix' })
  pixWebhook(@Req() req: AuthedRequest, @Headers('x-signature') signature?: string) {
    return this.payments.pixWebhook(req.rawBody ?? Buffer.alloc(0), signature);
  }

  @Post('webhooks/stripe')
  @HttpCode(200)
  @ApiOperation({ summary: 'Webhook assinado da Stripe' })
  stripeWebhook(@Req() req: AuthedRequest, @Headers('stripe-signature') signature?: string) {
    return this.payments.stripeWebhook(req.rawBody ?? Buffer.alloc(0), signature);
  }

  @Post('webhooks/mercadopago')
  @HttpCode(200)
  @ApiOperation({ summary: 'Webhook assinado do Mercado Pago' })
  mercadoPagoWebhook(
    @Req() req: AuthedRequest,
    @Headers('x-signature') signature?: string,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.payments.mercadoPagoWebhook(req.rawBody ?? Buffer.alloc(0), signature, requestId);
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
