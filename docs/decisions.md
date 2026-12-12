# Decisions

## NestJS + Astro

The product exists to show a real NestJS architecture — modules per domain,
guards, pipes, scheduled jobs, SSE — without dragging a heavy SPA. Astro with
a Preact island ships a small front end; the API and the static site are served
by the same process, which keeps deploy to one container.

## SQLite via node:sqlite instead of Prisma/TypeORM

One club workload is small and write contention is exactly the booking
conflict, which an immediate transaction solves cleanly. `node:sqlite` avoids
native builds and migration tooling; the schema lives in code behind a Nest
service, so swapping the store later touches one class. PostgreSQL would be
the move if many clubs shared one deployment with heavy concurrency.

## SSE instead of WebSockets

Availability is one-way (server to grid). SSE reconnects on its own, passes
through proxies and needs no extra protocol or library on the client.

## Pix BR Code generated locally

The copia-e-cola payload is deterministic (EMV + CRC16), so generating it from
the club key removes a PSP dependency for creating the charge. Settlement
still arrives through the PSP signed webhook, and the owner can confirm
receipt manually.

## Photos as validated data URLs

Club and court photos are small; storing the validated data URL in SQLite
keeps backup to a single file. Magic bytes and size are checked on the server,
never trusting the declared MIME type.

## Email outbox

Notifications are written to a table in the same flow that creates them and
delivered by a scheduled worker with retries. Without SMTP configured the
queue stays visible in the club panel instead of failing silently.
