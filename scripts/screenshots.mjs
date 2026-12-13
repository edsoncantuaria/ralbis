import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium } from '@playwright/test';

const port = 8797;
const dbPath = '/tmp/setvia-shots.db';
for (const suffix of ['', '-wal', '-shm']) rmSync(`${dbPath}${suffix}`, { force: true });
const server = spawn('node', ['dist-server/main.js'], {
  env: {
    ...process.env, PORT: String(port), DATABASE_PATH: dbPath, SEED_DEMO: '1',
    PAYMENT_PROVIDER: 'pix', PIX_KEY: 'quadras@setvia.example',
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
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('servidor não subiu para as capturas');
};
await wait();
mkdirSync('capturas', { recursive: true });
mkdirSync('docs/assets', { recursive: true });
const browser = await chromium.launch();

async function shot(name, width, setup) {
  const page = await browser.newPage({ viewport: { width, height: width > 800 ? 900 : 844 } });
  await setup(page);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `capturas/${name}-${width}.png` });
  if (width === 1440 || name === 'landing') {
    await page.screenshot({ path: `docs/assets/${name}-${width}.png` });
  }
  await page.close();
}

async function login(page, email, password) {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.getByRole('button', { name: 'Entrar', exact: true }).first().click();
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.locator('.modal').getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForTimeout(800);
}

for (const width of [1440, 390]) {
  await shot('landing', width, async (page) => {
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.locator('.slot-chip').first().waitFor();
  });
  await shot('grade', width, async (page) => {
    await login(page, 'jogador@setvia.example', 'setvia-jogador-2026');
    await page.getByRole('button', { name: 'Amanhã' }).click();
    await page.waitForTimeout(500);
  });
  await shot('clube', width, async (page) => {
    await login(page, 'dono@setvia.example', 'setvia-dono-2026');
    await page.getByRole('tab', { name: 'Quadras' }).click();
  });
  await shot('relatorios', width, async (page) => {
    await login(page, 'dono@setvia.example', 'setvia-dono-2026');
    await page.getByRole('button', { name: 'Relatórios' }).click();
    await page.waitForTimeout(500);
  });
}
await browser.close();
try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill(); }
process.stdout.write('capturas gravadas em capturas/ e docs/assets/\n');
