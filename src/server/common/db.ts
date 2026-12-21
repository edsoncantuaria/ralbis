import { Injectable } from '@nestjs/common';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './crypto';

export interface Row {
  [key: string]: string | number | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner','player')),
  phone TEXT NOT NULL DEFAULT '', avatar TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT
);
CREATE TABLE IF NOT EXISTS clubs (
  id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  photo TEXT, logo TEXT, cancel_full_refund_hours INTEGER NOT NULL DEFAULT 12,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS courts (
  id INTEGER PRIMARY KEY, club_id INTEGER NOT NULL REFERENCES clubs(id),
  name TEXT NOT NULL, sport TEXT NOT NULL, surface TEXT NOT NULL, covered INTEGER NOT NULL DEFAULT 0,
  price_hour_cents INTEGER NOT NULL, open_hour INTEGER NOT NULL DEFAULT 6,
  close_hour INTEGER NOT NULL DEFAULT 23, slot_minutes INTEGER NOT NULL DEFAULT 60,
  photo TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS court_blocks (
  id INTEGER PRIMARY KEY, court_id INTEGER NOT NULL REFERENCES courts(id),
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY, court_id INTEGER NOT NULL REFERENCES courts(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed','cancelled','checked_in','no_show')),
  price_cents INTEGER NOT NULL, discount_cents INTEGER NOT NULL DEFAULT 0,
  checkin_code TEXT NOT NULL, recurring_group TEXT, cancel_refund_percent INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_court_time ON bookings(court_id, starts_at, ends_at);
CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY, court_id INTEGER NOT NULL REFERENCES courts(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('waiting','promoted','left')) DEFAULT 'waiting',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY, club_id INTEGER NOT NULL REFERENCES clubs(id),
  name TEXT NOT NULL, price_month_cents INTEGER NOT NULL,
  discount_percent INTEGER NOT NULL DEFAULT 0, included_hours INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL REFERENCES plans(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('active','cancelled','past_due')) DEFAULT 'active',
  started_at TEXT NOT NULL, renews_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, booking_id INTEGER REFERENCES bookings(id),
  subscription_id INTEGER REFERENCES subscriptions(id),
  user_id INTEGER NOT NULL REFERENCES users(id), club_id INTEGER NOT NULL REFERENCES clubs(id),
  provider TEXT NOT NULL, amount_cents INTEGER NOT NULL, installments INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('pending','paid','failed','refunded')) DEFAULT 'pending',
  external_id TEXT, checkout_url TEXT, pix_payload TEXT, receipt_number TEXT,
  refund_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, paid_at TEXT
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, recipient TEXT NOT NULL,
  subject TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','sent','failed')) DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, sent_at TEXT
);
`;

@Injectable()
export class DatabaseService {
  readonly db: DatabaseSync;

  constructor() {
    const path = process.env.DATABASE_PATH ?? 'data/ralbis.db';
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
    this.migrate();
    if (process.env.SEED_DEMO === '1') this.seedDemo();
  }

  private migrate(): void {
    const userCols = this.all('PRAGMA table_info(users)').map((r) => String(r.name));
    if (!userCols.includes('avatar')) {
      this.db.exec('ALTER TABLE users ADD COLUMN avatar TEXT');
    }
    const payCols = this.all('PRAGMA table_info(payments)').map((r) => String(r.name));
    if (!payCols.includes('refund_cents')) {
      this.db.exec('ALTER TABLE payments ADD COLUMN refund_cents INTEGER NOT NULL DEFAULT 0');
    }
  }

  all(sql: string, ...params: Array<string | number | null>): Row[] {
    return this.db.prepare(sql).all(...params) as Row[];
  }

  one(sql: string, ...params: Array<string | number | null>): Row | undefined {
    return this.db.prepare(sql).get(...params) as Row | undefined;
  }

  run(sql: string, ...params: Array<string | number | null>): number {
    const result = this.db.prepare(sql).run(...params);
    return Number(result.lastInsertRowid);
  }

  /** Transação imediata: trava que impede duas reservas no mesmo horário. */
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const value = work();
      this.db.exec('COMMIT');
      return value;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private seedDemo(): void {
    if (this.one('SELECT id FROM users LIMIT 1')) return;
    const now = new Date().toISOString();
    const owner = this.run(
      'INSERT INTO users (name,email,password_hash,role,phone,created_at) VALUES (?,?,?,?,?,?)',
      'Marina Duarte', 'dono@ralbis.example', hashPassword('ralbis-dono-2026'), 'owner', '(21) 98888-1010', now,
    );
    const player = this.run(
      'INSERT INTO users (name,email,password_hash,role,phone,created_at) VALUES (?,?,?,?,?,?)',
      'Rafael Lima', 'jogador@ralbis.example', hashPassword('ralbis-jogador-2026'), 'player', '(21) 97777-2020', now,
    );
    const club = this.run(
      'INSERT INTO clubs (owner_id,name,city,address,photo,logo,cancel_full_refund_hours,created_at) VALUES (?,?,?,?,?,?,?,?)',
      owner, 'Arena Farol (dados fictícios)', 'Niterói', 'Rua das Palmeiras, 120 — Icaraí',
      '/photos/beach-brasil.jpg', null, 12, now,
    );
    const courts: Array<[string, string, string, number, number, string]> = [
      ['Quadra 1 — Areia', 'Beach Tennis', 'Areia', 0, 9000, '/photos/beach-brasil.jpg'],
      ['Quadra 2 — Aberta', 'Padel / Tênis', 'Piso rápido', 0, 12000, '/photos/court-outdoor.jpg'],
      ['Quadra 3 — Coberta', 'Tênis / Futsal', 'Sintético', 1, 15000, '/photos/court-indoor.jpg'],
    ];
    const courtIds = courts.map(([name, sport, surface, covered, price, photo]) =>
      this.run(
        'INSERT INTO courts (club_id,name,sport,surface,covered,price_hour_cents,open_hour,close_hour,slot_minutes,photo,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        club, name, sport, surface, covered, price, 6, 23, 60, photo, now,
      ),
    );
    const plan = this.run(
      'INSERT INTO plans (club_id,name,price_month_cents,discount_percent,included_hours,created_at) VALUES (?,?,?,?,?,?)',
      club, 'Mensalista Farol', 24900, 20, 8, now,
    );
    const renews = new Date(Date.now() + 30 * 86_400_000).toISOString();
    this.run(
      'INSERT INTO subscriptions (plan_id,user_id,status,started_at,renews_at,created_at) VALUES (?,?,?,?,?,?)',
      plan, player, 'active', now, renews, now,
    );
    // Reservas fictícias de hoje e amanhã para a grade nascer viva nas capturas (SEED_DEMO=1).
    const seedBookings: Array<[number, number, number, string | null]> = [
      [0, 0, 20, 'rec-farol-1'], [0, 1, 8, null], [0, 1, 19, 'rec-farol-1'],
      [1, 0, 21, null], [1, 1, 11, null], [1, 1, 18, null],
      [2, 0, 19, null], [2, 1, 14, null], [2, 1, 20, null],
    ];
    for (const [courtIndex, dayOffset, hour, recGroup] of seedBookings) {
      const start = new Date();
      start.setDate(start.getDate() + dayOffset);
      start.setHours(hour, 0, 0, 0);
      const end = new Date(start.getTime() + 3_600_000);
      const price = courts[courtIndex][4];
      const discount = Math.round(price * 0.2);
      const bookingId = this.run(
        'INSERT INTO bookings (court_id,user_id,starts_at,ends_at,status,price_cents,discount_cents,checkin_code,recurring_group,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        courtIds[courtIndex], player, start.toISOString(), end.toISOString(), 'confirmed',
        price, discount, `FAR${String(courtIndex + 1)}${String(hour).padStart(2, '0')}`, recGroup, now,
      );
      if (dayOffset === 1) {
        const net = price - discount;
        const paidAmount = courtIndex === 0 ? Math.round(net * 0.5) : net;
        this.run(
          `INSERT INTO payments (booking_id,user_id,club_id,provider,amount_cents,installments,status,receipt_number,created_at,paid_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
          bookingId, player, club, 'pix', paidAmount, 1, 'paid',
          `RAL-${String(bookingId).padStart(6, '0')}`, now, now,
        );
      }
    }
    const blockStart = new Date();
    blockStart.setDate(blockStart.getDate() + 1);
    blockStart.setHours(12, 0, 0, 0);
    this.run(
      'INSERT INTO court_blocks (court_id,starts_at,ends_at,reason,created_at) VALUES (?,?,?,?,?)',
      courtIds[1], blockStart.toISOString(), new Date(blockStart.getTime() + 7_200_000).toISOString(),
      'Troca da rede e nivelamento do piso', now,
    );
  }
}
