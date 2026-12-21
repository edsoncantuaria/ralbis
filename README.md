# Ralbis

Court and sports-space booking desk for clubs and arenas — live multi-court day grid (courts in columns × time slots in rows with SSE live updates and conflict locking), single or weekly recurring bookings (up to 26 weeks), rescheduling, waitlist auto-promotion, monthly memberships with automatic discounts, full or partial payments (1–12x via Mercado Pago, Stripe, Pix BR Code or manual desk confirmation) with numbered receipts, check-in by code, no-show tracking, maintenance blocks, occupancy/revenue reports with CSV export and JSON backup.

![Ralbis landing with real court photo, live today grid and interactive flow preview](docs/assets/landing-1440.png)
![Live multi-court day grid with free, booked, member and maintenance slots](docs/assets/grade-1440.png)
![Club management with court photos, maintenance blocks and desk controls](docs/assets/clube-1440.png)
![Occupancy and revenue report with CSV and JSON backup export](docs/assets/relatorios-1440.png)

Português: [README.pt-BR.md](README.pt-BR.md) · Español: [README.es.md](README.es.md)

## Capabilities and honest limits

- **Live multi-court grid (SSE)**: booking, rescheduling, cancelling or blocking a court publishes an SSE event and updates every open grid without reloading.
- **Conflict lock**: availability is verified inside an immediate SQLite transaction (`BEGIN IMMEDIATE`), preventing double bookings.
- **Recurring & rescheduling**: weekly recurring bookings up to 26 weeks (all-or-nothing) and conflict-checked rescheduling.
- **Waitlist**: full slots accept waitlist entries; a cancellation promotes the first waiting player and queues an email notification.
- **Payments & receipts**: real Mercado Pago, Stripe and Pix BR Code providers configured via environment variables, with signed idempotent webhooks. Without provider keys, external checkout fails visibly without faking settlement, while manual desk confirmation (direct Pix, cash or card terminal) continues issuing numbered receipts (`RAL-XXXXXX`) with paid and open balance tracking.
- **Cancellation policy**: per-club notice window — full refund within the window, 50% at half the window (preserving retained revenue accurately), 0% after that.
- **Check-in & no-show**: reception validates player check-in code or records no-show.
- **Memberships & reports**: monthly plans with automatic discount and included hours; occupancy/revenue report with actionable exception KPIs (open balance, no-shows, courts blocked today), CSV export and JSON backup.
- **Email (SMTP)**: real SMTP via environment variables. Without SMTP configured, password recovery fails visibly and notifications stay visible in the club queue.

## Stack

- **NestJS 11 + TypeScript**: auth, clubs, courts, bookings, payments, plans, reports and notifications modules, guards (session, roles, rate limit), validation pipes, exception filter, scheduled outbox/reminder jobs, SSE and OpenAPI at `/api/docs`.
- **Astro 5 + Preact + TypeScript**: self-hosted `Mona Sans Variable` + `Azeret Mono Variable`, `lucide-static` icons, `flag-icons` (pt-BR, EN, ES), 100% custom accessible UI controls (drawer, modal, select, calendar, checkbox, numeric stepper, tooltip, disclosure, file upload).
- **SQLite** via `node:sqlite` (WAL mode, immediate transactions).

## Run locally

```bash
npm ci
npm run build
npm start          # http://localhost:8787  (API /api, docs /api/docs)
```

First use in production starts with an empty database: register the club-owner account, create the club and courts, and players register and book directly against that base.

For local demo/screenshots only, `SEED_DEMO=1 npm start` seeds clearly labeled sample data (*Arena Farol*). It is never enabled by default.

Docker: `docker compose up --build` (SQLite volume in `./data`).

## Environment variables (`.env.example`)

| Variable | Purpose |
|---|---|
| `PORT`, `DATABASE_PATH`, `APP_URL`, `COOKIE_SECURE` | server port, SQLite path, public URL, secure session cookie (`1` behind HTTPS) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | real SMTP for password recovery and notifications |
| `PAYMENT_PROVIDER` | `pix`, `mercadopago` or `stripe` |
| `PIX_KEY`, `PIX_RECEIVER_NAME`, `PIX_RECEIVER_CITY`, `PIX_WEBHOOK_SECRET` | local Pix BR Code + HMAC-SHA256 webhook |
| `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET` | Mercado Pago Checkout + signed webhook |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe Checkout (1–12x installments) + signed webhook |

Webhooks: `POST /api/webhooks/pix`, `/api/webhooks/mercadopago`, `/api/webhooks/stripe`.

## Validation

```bash
npm run check      # TypeScript (server + web) + ESLint
npm test           # Vitest unit & HTTP integration (with payment/SMTP doubles)
npm run build      # Astro web + NestJS server
npm run test:e2e   # Playwright E2E + overflow checks at 390/768/1366/1440
npm run screenshots
```

## Ecosystem fit

Ralbis runs completely standalone. When used alongside other tools in the portfolio, paid bookings can connect to Pix billing (**Iltro**), player leads to CRM (**Ostiva**), signed webhooks through **Nuncia**, and multi-module overview inside **Gralo**.

## Photo credits

Real court photographs embedded locally (no CDN/hotlink), licensed under **CC BY-SA 4.0** via Wikimedia Commons:
- Indoor court: `Anlage Halle-innen-DSC 0025.jpg` by Postfach4499
- Beach tennis court: `Beach tennis brasil.jpg` by Kashtanskaya
- Outdoor court: `Alberca Olímpica Francisco Márquez - Canchas de tenis.jpg` by ProtoplasmaKid

## License

MIT — see [LICENSE](LICENSE).
