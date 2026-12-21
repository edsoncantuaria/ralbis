import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { createServer as createNetServer, type Server as NetServer } from 'node:net';
import { rmSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword, imageKind, validateImageDataUrl, verifyPassword } from '../src/server/common/crypto';
import { crc16, pixPayload } from '../src/server/common/pix';
import { overlaps, refundPercent } from '../src/server/common/time';

describe('regras puras', () => {
  it('senha com scrypt confere e rejeita errada', () => {
    const stored = hashPassword('segredo-longo');
    expect(verifyPassword('segredo-longo', stored)).toBe(true);
    expect(verifyPassword('outra-senha', stored)).toBe(false);
  });

  it('magic bytes mandam na foto, não o MIME declarado', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    expect(imageKind(png)).toBe('png');
    expect(imageKind(Buffer.from('não é imagem'))).toBeNull();
    const ok = `data:image/png;base64,${png.toString('base64')}`;
    expect(validateImageDataUrl(ok)).toBe(ok);
    expect(() => validateImageDataUrl(`data:image/jpeg;base64,${png.toString('base64')}`)).toThrow();
  });

  it('Pix copia e cola tem CRC válido e valor certo', () => {
    const payload = pixPayload({
      key: 'quadras@ralbis.example', receiverName: 'Arena Farol', receiverCity: 'Niterói',
      amountCents: 9000, txid: 'RALBIS7',
    });
    expect(payload).toContain('BR.GOV.BCB.PIX');
    expect(payload).toContain('540590.00');
    expect(payload.slice(-4)).toBe(crc16(payload.slice(0, -4)));
  });

  it('conflito de horário e reembolso por antecedência', () => {
    const a = new Date('2026-12-20T10:00:00Z');
    const b = new Date('2026-12-20T11:00:00Z');
    expect(overlaps(a, b, b, new Date('2026-12-20T12:00:00Z'))).toBe(false);
    expect(overlaps(a, b, new Date('2026-12-20T10:30:00Z'), b)).toBe(true);
    const now = new Date('2026-12-19T10:00:00Z');
    expect(refundPercent(new Date('2026-12-20T10:00:00Z'), now, 12)).toBe(100);
    expect(refundPercent(new Date('2026-12-19T18:00:00Z'), now, 12)).toBe(50);
    expect(refundPercent(new Date('2026-12-19T12:00:00Z'), now, 12)).toBe(0);
  });
});

const dbPath = '/tmp/ralbis-test.db';
let base = '';
let appClose: () => Promise<void> = async () => undefined;
let doubleServer: Server;
let smtpServer: NetServer;
const receivedMail: string[] = [];

function startPaymentDouble(): Promise<number> {
  doubleServer = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      if (!body && req.method === 'POST') { /* corpo vazio aceito no dublê */ }
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/checkout/preferences') {
        res.end(JSON.stringify({ id: 'pref-1', init_point: 'https://mp.example/checkout' }));
      } else if (req.url?.startsWith('/v1/payments/')) {
        res.end(JSON.stringify({ status: 'approved', external_reference: lastMpPaymentId }));
      } else if (req.url === '/v1/checkout/sessions') {
        res.end(JSON.stringify({ id: 'cs_1', url: 'https://stripe.example/checkout' }));
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
  });
  return new Promise((resolve) => {
    doubleServer.listen(0, '127.0.0.1', () => {
      const address = doubleServer.address();
      resolve(typeof address === 'object' && address ? address.port : 0);
    });
  });
}

let lastMpPaymentId = '';

function startSmtpDouble(): Promise<number> {
  smtpServer = createNetServer((socket) => {
    socket.write('220 double ESMTP\r\n');
    let inData = false;
    socket.on('data', (chunk) => {
      const text = chunk.toString();
      if (inData) {
        receivedMail.push(text);
        if (text.includes('\r\n.\r\n')) {
          inData = false;
          socket.write('250 OK\r\n');
        }
        return;
      }
      for (const line of text.split('\r\n').filter(Boolean)) {
        if (/^(EHLO|HELO)/i.test(line)) socket.write('250-double\r\n250 OK\r\n');
        else if (/^MAIL/i.test(line)) socket.write('250 OK\r\n');
        else if (/^RCPT/i.test(line)) socket.write('250 OK\r\n');
        else if (/^DATA/i.test(line)) { inData = true; socket.write('354 End with .\r\n'); }
        else if (/^QUIT/i.test(line)) socket.write('221 Bye\r\n');
        else socket.write('250 OK\r\n');
      }
    });
  });
  return new Promise((resolve) => {
    smtpServer.listen(0, '127.0.0.1', () => {
      const address = smtpServer.address();
      resolve(typeof address === 'object' && address ? address.port : 0);
    });
  });
}

interface Client {
  cookie: string;
  call: (path: string, init?: RequestInit) => Promise<{ status: number; data: Record<string, unknown>; text: string }>;
}

function client(): Client {
  const state = { cookie: '' };
  return {
    get cookie() { return state.cookie; },
    set cookie(value: string) { state.cookie = value; },
    async call(path, init = {}) {
      const response = await fetch(`${base}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(state.cookie ? { Cookie: state.cookie } : {}),
          ...(init.headers ?? {}),
        },
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) state.cookie = setCookie.split(';')[0];
      const text = await response.text();
      let data: Record<string, unknown> = {};
      try { data = JSON.parse(text) as Record<string, unknown>; } catch { data = {}; }
      return { status: response.status, data, text };
    },
  };
}

const owner = client();
const player = client();
const rival = client();
let courtId = 0;
let clubId = 0;
let bookingId = 0;
let checkinCode = '';

const VALID_PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]).toString('base64')}`;

function tomorrowAt(hour: number, plusDays = 1): { startsAt: string; endsAt: string } {
  const start = new Date();
  start.setDate(start.getDate() + plusDays);
  start.setHours(hour, 0, 0, 0);
  return { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3_600_000).toISOString() };
}

beforeAll(async () => {
  rmSync(dbPath, { force: true });
  rmSync(`${dbPath}-wal`, { force: true });
  rmSync(`${dbPath}-shm`, { force: true });
  const doublePort = await startPaymentDouble();
  const smtpPort = await startSmtpDouble();
  process.env.DATABASE_PATH = dbPath;
  process.env.SEED_DEMO = '1';
  process.env.PAYMENT_PROVIDER = 'pix';
  process.env.PIX_KEY = 'quadras@ralbis.example';
  process.env.PIX_RECEIVER_NAME = 'ARENA FAROL';
  process.env.PIX_RECEIVER_CITY = 'NITEROI';
  process.env.PIX_WEBHOOK_SECRET = 'pix-secret';
  process.env.STRIPE_SECRET_KEY = 'sk_test_double';
  process.env.STRIPE_API_BASE = `http://127.0.0.1:${doublePort}`;
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_double';
  process.env.MERCADOPAGO_ACCESS_TOKEN = 'mp-double';
  process.env.MERCADOPAGO_API_BASE = `http://127.0.0.1:${doublePort}`;
  process.env.MERCADOPAGO_WEBHOOK_SECRET = 'mp-secret';
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(smtpPort);
  process.env.SMTP_FROM = 'Ralbis <oi@ralbis.example>';
  process.env.APP_URL = 'http://127.0.0.1';
  const { createApp } = await import('../src/server/main');
  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  appClose = () => app.close();
});

afterAll(async () => {
  await appClose();
  doubleServer.close();
  smtpServer.close();
});

describe('fluxo completo do clube e do jogador', () => {
  it('dono e jogador entram; papel errado é barrado', async () => {
    const login = await owner.call('/api/auth/login', {
      method: 'POST', body: JSON.stringify({ email: 'dono@ralbis.example', password: 'ralbis-dono-2026' }),
    });
    expect(login.status).toBe(200);
    expect(owner.cookie).toContain('setvia_session=');
    const playerLogin = await player.call('/api/auth/login', {
      method: 'POST', body: JSON.stringify({ email: 'jogador@ralbis.example', password: 'ralbis-jogador-2026' }),
    });
    expect(playerLogin.status).toBe(200);
    const forbidden = await player.call('/api/clubs/mine');
    expect(forbidden.status).toBe(403);
    const clubs = await player.call('/api/clubs');
    const list = clubs.data.clubs as Array<{ id: number }>;
    clubId = list[0].id;
    const courts = await player.call(`/api/courts?clubId=${clubId}`);
    courtId = (courts.data.courts as Array<{ id: number }>)[0].id;
    expect(courtId).toBeGreaterThan(0);
  });

  it('grade por quadra e grade multi-quadra do dia mostram livre, reservado e manutenção', async () => {
    const local = new Date();
    local.setDate(local.getDate() + 1);
    const localDate = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
    const grade = await player.call(`/api/availability?courtId=${courtId}&date=${localDate}`);
    const slots = grade.data.slots as Array<{ status: string }>;
    expect(slots.some((slot) => slot.status === 'free')).toBe(true);
    expect(slots.some((slot) => slot.status === 'booked')).toBe(true);

    const dayGrid = await owner.call(`/api/availability/day?clubId=${clubId}&date=${localDate}`);
    expect(dayGrid.status).toBe(200);
    expect((dayGrid.data.courts as unknown[]).length).toBe(3);
    expect((dayGrid.data.hours as unknown[]).length).toBeGreaterThan(10);
  });

  it('reserva com desconto de mensalista, trava de conflito e remarcação', async () => {
    const slot = tomorrowAt(19, 2);
    const created = await player.call('/api/bookings', {
      method: 'POST', body: JSON.stringify({ courtId, ...slot }),
    });
    expect(created.status).toBe(201);
    const booking = (created.data.bookings as Array<Record<string, number | string>>)[0];
    bookingId = Number(booking.id);
    checkinCode = String(booking.checkinCode);
    expect(Number(booking.discountCents)).toBeGreaterThan(0);

    const rivalRegister = await rival.call('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Bia Rival', email: 'bia@exemplo.com', password: 'bia-senha-2026', role: 'player', avatar: VALID_PNG,
      }),
    });
    expect(rivalRegister.status).toBe(201);
    expect((rivalRegister.data.user as { avatar: string }).avatar).toBe(VALID_PNG);

    const conflict = await rival.call('/api/bookings', {
      method: 'POST', body: JSON.stringify({ courtId, ...slot }),
    });
    expect(conflict.status).toBe(400);

    // Remarcação move a reserva e libera o horário antigo
    const newSlot = tomorrowAt(17, 2);
    const rescheduled = await player.call(`/api/bookings/${bookingId}/reschedule`, {
      method: 'POST', body: JSON.stringify({ courtId, ...newSlot }),
    });
    expect(rescheduled.status).toBe(200);
    expect((rescheduled.data.booking as { startsAt: string }).startsAt).toBe(newSlot.startsAt);

    // Volta para o horário original para testar waitlist + cancelamento
    const back = await player.call(`/api/bookings/${bookingId}/reschedule`, {
      method: 'POST', body: JSON.stringify({ courtId, ...slot }),
    });
    expect(back.status).toBe(200);

    const wait = await rival.call('/api/waitlist', {
      method: 'POST', body: JSON.stringify({ courtId, ...slot }),
    });
    expect(wait.status).toBe(201);
    expect(wait.data.position).toBe(1);
  });

  it('pagamento Pix parcial, webhook assinado, recibo com saldo e isolamento', async () => {
    const payment = await player.call('/api/payments', {
      method: 'POST', body: JSON.stringify({ bookingId, percentNow: 50, installments: 3 }),
    });
    expect(payment.status).toBe(201);
    expect(String(payment.data.pixPayload)).toContain('BR.GOV.BCB.PIX');
    const paymentId = Number(payment.data.id);
    const body = JSON.stringify({ paymentId });
    const bad = await player.call('/api/webhooks/pix', {
      method: 'POST', body, headers: { 'x-signature': 'errada' },
    });
    expect(bad.status).toBe(400);
    const signature = createHmac('sha256', 'pix-secret').update(body).digest('hex');
    const ok = await player.call('/api/webhooks/pix', {
      method: 'POST', body, headers: { 'x-signature': signature },
    });
    expect(ok.status).toBe(200);

    const receipt = await player.call(`/api/payments/${paymentId}/receipt`);
    const receiptData = receipt.data.receipt as Record<string, unknown>;
    expect(receiptData.status).toBe('paid');
    expect(String(receiptData.receiptNumber)).toMatch(/^RAL-/);
    expect(Number(receiptData.bookingRemainingCents)).toBeGreaterThan(0);

    // Isolamento: outro jogador não acessa recibo alheio
    const leak = await rival.call(`/api/payments/${paymentId}/receipt`);
    expect(leak.status).toBe(404);
  });

  it('provedor sem chave falha visível e recebimento manual na recepção continua', async () => {
    const savedPixKey = process.env.PIX_KEY;
    delete process.env.PIX_KEY;
    const failPay = await player.call('/api/payments', {
      method: 'POST', body: JSON.stringify({ bookingId, percentNow: 50, installments: 1 }),
    });
    expect(failPay.status).toBe(503);
    process.env.PIX_KEY = savedPixKey;

    const manual = await owner.call('/api/payments/manual', {
      method: 'POST', body: JSON.stringify({ bookingId, amountCents: 1000, method: 'cash' }),
    });
    expect(manual.status).toBe(201);
    expect((manual.data.payment as { status: string }).status).toBe('paid');
  });

  it('Stripe e Mercado Pago criam checkout e webhook baixa', async () => {
    process.env.PAYMENT_PROVIDER = 'stripe';
    const stripe = await player.call('/api/payments', {
      method: 'POST', body: JSON.stringify({ bookingId, percentNow: 50, installments: 12 }),
    });
    expect(stripe.status).toBe(201);
    expect(String(stripe.data.checkoutUrl)).toContain('stripe.example');
    const event = JSON.stringify({
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: String(stripe.data.id) } },
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', 'whsec_double').update(`${ts}.${event}`).digest('hex');
    const hooked = await player.call('/api/webhooks/stripe', {
      method: 'POST', body: event, headers: { 'stripe-signature': `t=${ts},v1=${signature}` },
    });
    expect(hooked.status).toBe(200);

    process.env.PAYMENT_PROVIDER = 'mercadopago';
    const slot = tomorrowAt(20, 3);
    const created = await player.call('/api/bookings', {
      method: 'POST', body: JSON.stringify({ courtId, ...slot }),
    });
    const otherBooking = Number((created.data.bookings as Array<{ id: number }>)[0].id);
    const mp = await player.call('/api/payments', {
      method: 'POST', body: JSON.stringify({ bookingId: otherBooking, percentNow: 100, installments: 6 }),
    });
    expect(mp.status).toBe(201);
    expect(String(mp.data.checkoutUrl)).toContain('mp.example');
    lastMpPaymentId = String(mp.data.id);
    const mpBody = JSON.stringify({ type: 'payment', data: { id: 'pay-9' } });
    const mpTs = String(Date.now());
    const manifest = `id:pay-9;request-id:req-1;ts:${mpTs};`;
    const mpSignature = createHmac('sha256', 'mp-secret').update(manifest).digest('hex');
    const mpHook = await player.call('/api/webhooks/mercadopago', {
      method: 'POST', body: mpBody,
      headers: { 'x-signature': `ts=${mpTs},v1=${mpSignature}`, 'x-request-id': 'req-1' },
    });
    expect(mpHook.status).toBe(200);
    const receipt = await player.call(`/api/payments/${mp.data.id}/receipt`);
    expect((receipt.data.receipt as Record<string, unknown>).status).toBe('paid');
    process.env.PAYMENT_PROVIDER = 'pix';
  });

  it('recorrente cria as semanas e cancelamento promove a lista de espera', async () => {
    const slot = tomorrowAt(7, 4);
    const recurring = await player.call('/api/bookings', {
      method: 'POST', body: JSON.stringify({ courtId, ...slot, repeatWeeks: 4 }),
    });
    expect(recurring.status).toBe(201);
    expect((recurring.data.bookings as unknown[]).length).toBe(4);

    const cancel = await player.call(`/api/bookings/${bookingId}/cancel`, { method: 'POST' });
    expect(cancel.status).toBe(200);
    expect(cancel.data.refundPercent).toBe(100);
    expect(Number(cancel.data.promotedBookingId)).toBeGreaterThan(0);
    const rivalMine = await rival.call('/api/bookings/mine');
    const promoted = (rivalMine.data.bookings as Array<Record<string, unknown>>)
      .find((booking) => booking.id === cancel.data.promotedBookingId);
    expect(promoted?.status).toBe('confirmed');
  });

  it('check-in pelo código, no-show, bloqueio de manutenção e foto inválida', async () => {
    const slot = tomorrowAt(21, 2);
    const created = await player.call('/api/bookings', {
      method: 'POST', body: JSON.stringify({ courtId, ...slot }),
    });
    const booking = (created.data.bookings as Array<Record<string, unknown>>)[0];
    const wrong = await owner.call(`/api/bookings/${booking.id}/checkin`, {
      method: 'POST', body: JSON.stringify({ code: 'XXXXXX' }),
    });
    expect(wrong.status).toBe(400);
    const right = await owner.call(`/api/bookings/${booking.id}/checkin`, {
      method: 'POST', body: JSON.stringify({ code: String(booking.checkinCode) }),
    });
    expect(right.status).toBe(200);
    expect(checkinCode).toBeTruthy();

    // No-show em outra reserva
    const nsSlot = tomorrowAt(15, 3);
    const nsCreated = await player.call('/api/bookings', {
      method: 'POST', body: JSON.stringify({ courtId, ...nsSlot }),
    });
    const nsId = Number((nsCreated.data.bookings as Array<{ id: number }>)[0].id);
    const nsRes = await owner.call(`/api/bookings/${nsId}/no-show`, { method: 'POST' });
    expect(nsRes.status).toBe(200);
    expect((nsRes.data.booking as { status: string }).status).toBe('no_show');

    const block = await owner.call(`/api/courts/${courtId}/blocks`, {
      method: 'POST',
      body: JSON.stringify({ ...tomorrowAt(6, 5), reason: 'Pintura das linhas' }),
    });
    expect(block.status).toBe(201);
    const blockedBooking = await player.call('/api/bookings', {
      method: 'POST', body: JSON.stringify({ courtId, ...tomorrowAt(6, 5) }),
    });
    expect(blockedBooking.status).toBe(400);

    const fakePhoto = await owner.call('/api/courts', {
      method: 'POST',
      body: JSON.stringify({
        clubId, name: 'Quadra falsa', sport: 'tênis', surface: 'saibro', covered: false,
        priceHourCents: 10000, openHour: 6, closeHour: 23, slotMinutes: 60,
        photo: `data:image/png;base64,${Buffer.from('texto puro').toString('base64')}`,
      }),
    });
    expect(fakePhoto.status).toBe(400);
  });

  it('plano, assinatura, relatório, CSV e backup JSON isolado', async () => {
    const plan = await owner.call('/api/plans', {
      method: 'POST',
      body: JSON.stringify({ clubId, name: 'Mensalista Ouro', priceMonthCents: 34900, discountPercent: 30, includedHours: 12 }),
    });
    expect(plan.status).toBe(201);
    const planId = Number((plan.data.plan as Record<string, unknown>).id);
    const subscribe = await rival.call(`/api/plans/${planId}/subscribe`, { method: 'POST' });
    expect(subscribe.status).toBe(201);
    const members = await owner.call(`/api/plans/members?clubId=${clubId}`);
    expect((members.data.members as unknown[]).length).toBeGreaterThanOrEqual(2);

    const from = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    const to = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    const report = await owner.call(`/api/reports/summary?clubId=${clubId}&from=${from}&to=${to}`);
    const data = report.data.report as Record<string, unknown>;
    expect(Number(data.revenueCents)).toBeGreaterThan(0);
    expect(Number(data.noShows)).toBeGreaterThanOrEqual(1);
    expect((data.perCourt as unknown[]).length).toBe(3);

    const csv = await owner.call(`/api/reports/export.csv?clubId=${clubId}&from=${from}&to=${to}`);
    expect(csv.text).toContain('ocupacao_percentual');
    expect(csv.text).toContain('no_shows');

    const backup = await owner.call(`/api/reports/backup.json?clubId=${clubId}`);
    expect(backup.status).toBe(200);
    expect(backup.data.product).toBe('Ralbis');
    expect((backup.data.courts as unknown[]).length).toBe(3);
  });

  it('jornada sistêmica em dado criado do zero com isolamento entre clubes', async () => {
    const clubOwner2 = client();
    const reg2 = await clubOwner2.call('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Carla Clube', email: 'carla@clube2.example', password: 'clube2-senha-2026', role: 'owner' }),
    });
    expect(reg2.status).toBe(201);
    const newClub = await clubOwner2.call('/api/clubs', {
      method: 'POST',
      body: JSON.stringify({ name: 'Clube Brisa', city: 'Santos', address: 'Av. Praia, 50', photo: VALID_PNG }),
    });
    expect(newClub.status).toBe(201);
    const club2Id = Number((newClub.data.club as { id: number }).id);
    const newCourt = await clubOwner2.call('/api/courts', {
      method: 'POST',
      body: JSON.stringify({
        clubId: club2Id, name: 'Quadra Brisa 1', sport: 'Beach Tennis', surface: 'Areia',
        covered: false, priceHourCents: 11000, openHour: 7, closeHour: 22, slotMinutes: 60, photo: VALID_PNG,
      }),
    });
    expect(newCourt.status).toBe(201);

    // Dono 1 não acessa relatório nem backup do Clube 2
    const leakBackup = await owner.call(`/api/reports/backup.json?clubId=${club2Id}`);
    expect(leakBackup.status).toBe(404);
  });

  it('recuperação envia e-mail pelo SMTP e a fila entrega', async () => {
    const recover = await player.call('/api/auth/recover', {
      method: 'POST', body: JSON.stringify({ email: 'jogador@ralbis.example' }),
    });
    expect(recover.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(receivedMail.join('')).toContain('Recupera');
    const queue = await owner.call('/api/notifications/queue');
    expect(queue.status).toBe(200);
    expect(queue.data.smtpConfigured).toBe(true);
  });

  it('SSE de disponibilidade abre e Swagger responde', async () => {
    const controller = new AbortController();
    const response = await fetch(`${base}/api/events/availability?clubId=${clubId}`, {
      signal: controller.signal, headers: { Accept: 'text/event-stream' },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    controller.abort();
    const docs = await fetch(`${base}/api/docs`);
    expect(docs.status).toBe(200);
    const openapi = await fetch(`${base}/api/docs-json`);
    const spec = (await openapi.json()) as { paths: Record<string, unknown> };
    expect(Object.keys(spec.paths).length).toBeGreaterThan(20);
  });
});
