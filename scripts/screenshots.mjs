import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium } from '@playwright/test';

const port = 8797;
const dbPath = '/tmp/ralbis-shots.db';
for (const suffix of ['', '-wal', '-shm']) rmSync(`${dbPath}${suffix}`, { force: true });
const server = spawn('node', ['dist-server/main.js'], {
  env: {
    ...process.env, PORT: String(port), DATABASE_PATH: dbPath, SEED_DEMO: '1',
    PAYMENT_PROVIDER: 'pix', PIX_KEY: 'quadras@ralbis.example',
    PIX_RECEIVER_NAME: 'ARENA FAROL', PIX_RECEIVER_CITY: 'NITEROI',
  },
  stdio: 'ignore', detached: true,
});
const wait = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch { /* subindo */ }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error('servidor não subiu para as capturas');
};
await wait();
mkdirSync('capturas', { recursive: true });
mkdirSync('capturas-depois', { recursive: true });
mkdirSync('docs/assets', { recursive: true });
const browser = await chromium.launch();

async function shot(paths, width, height, setup) {
  const page = await browser.newPage({ viewport: { width, height } });
  await setup(page);
  await page.waitForTimeout(600);
  for (const out of paths) {
    await page.screenshot({ path: out });
  }
  await page.close();
}

async function login(page, email, password) {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.getByRole('button', { name: 'Entrar', exact: true }).first().click();
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.locator('.modal').getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForTimeout(700);
}

// Landing 1440 + OG 1200x630
await shot(['capturas/landing-1440.png', 'capturas-depois/landing-inicial-1440.png', 'docs/assets/landing-1440.png'], 1440, 900, async (page) => {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator('.slot-chip').first().waitFor();
});
await shot(['web/public/og-ralbis.png'], 1200, 630, async (page) => {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator('.hero-photo-frame img').waitFor();
});

// Landing 390
await shot(['capturas/landing-390.png', 'capturas-depois/landing-390.png'], 390, 844, async (page) => {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator('.slot-chip').first().waitFor();
});

// Grade 1440 (sistema-1440) e 390 (sistema-390)
await shot(['capturas/grade-1440.png', 'capturas-depois/sistema-1440.png', 'docs/assets/grade-1440.png'], 1440, 900, async (page) => {
  await login(page, 'jogador@ralbis.example', 'ralbis-jogador-2026');
  await page.getByRole('button', { name: 'Amanhã' }).click();
  await page.waitForTimeout(500);
});
await shot(['capturas/grade-390.png', 'capturas-depois/sistema-390.png'], 390, 844, async (page) => {
  await login(page, 'jogador@ralbis.example', 'ralbis-jogador-2026');
  await page.getByRole('button', { name: 'Amanhã' }).click();
  await page.waitForTimeout(500);
});

// Reservas + Recibo 1440
await shot(['capturas-depois/reservas-recibo-1440.png'], 1440, 900, async (page) => {
  await login(page, 'jogador@ralbis.example', 'ralbis-jogador-2026');
  await page.locator('.desk-tabs').getByRole('button', { name: 'Reservas', exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Ver recibo' }).first().click();
  await page.waitForTimeout(400);
});

// Clube / Quadras 1440 e 390
await shot(['capturas/clube-1440.png', 'capturas-depois/clube-1440.png', 'docs/assets/clube-1440.png'], 1440, 900, async (page) => {
  await login(page, 'dono@ralbis.example', 'ralbis-dono-2026');
  await page.getByRole('tab', { name: 'Quadras' }).click();
  await page.waitForTimeout(400);
});
await shot(['capturas/clube-390.png', 'capturas-depois/clube-390.png'], 390, 844, async (page) => {
  await login(page, 'dono@ralbis.example', 'ralbis-dono-2026');
  await page.getByRole('tab', { name: 'Quadras' }).click();
  await page.waitForTimeout(400);
});

// Relatórios 1440 e 390
await shot(['capturas/relatorios-1440.png', 'capturas-depois/relatorios-1440.png', 'docs/assets/relatorios-1440.png'], 1440, 900, async (page) => {
  await login(page, 'dono@ralbis.example', 'ralbis-dono-2026');
  await page.locator('.desk-tabs').getByRole('button', { name: 'Relatórios' }).click();
  await page.waitForTimeout(500);
});
await shot(['capturas/relatorios-390.png'], 390, 844, async (page) => {
  await login(page, 'dono@ralbis.example', 'ralbis-dono-2026');
  await page.locator('.mobile-bottom-nav').getByRole('button', { name: 'Relatórios' }).click();
  await page.waitForTimeout(500);
});

// Mensalistas 1440
await shot(['capturas-depois/mensalistas-1440.png'], 1440, 900, async (page) => {
  await login(page, 'jogador@ralbis.example', 'ralbis-jogador-2026');
  await page.locator('.desk-tabs').getByRole('button', { name: 'Mensalistas' }).click();
  await page.waitForTimeout(400);
});

await browser.close();
try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill(); }
process.stdout.write('capturas gravadas em capturas/, capturas-depois/, docs/assets/ e web/public/og-ralbis.png\n');
