import { expect, test, type Page } from '@playwright/test';

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

async function login(page: Page, email: string, password: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Entrar', exact: true }).first().click();
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.locator('.modal').getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForTimeout(700);
}

test('landing mostra a quadra desenhada com a grade ao vivo', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Veja a grade/ })).toBeVisible();
  await expect(page.getByText('Grade ao vivo de hoje')).toBeVisible();
  await expect(page.locator('.slot-chip').first()).toBeVisible();
  await noOverflow(page);
  // tocar num horario da landing abre a grade com ele pre-selecionado, sem legenda permanente
  await page.locator('.slot-chip:not([disabled])').first().click();
  await expect(page.locator('.slot.selected')).toBeVisible();
  await expect(page.locator('.legend')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('jogador reserva, paga no Pix e vê nas reservas', async ({ page }) => {
  await login(page, 'jogador@setvia.example', 'setvia-jogador-2026');
  await expect(page.getByRole('heading', { name: /Grade/ })).toBeVisible();
  await page.getByRole('button', { name: 'Amanhã' }).click();
  await page.waitForTimeout(500);
  await expect(page.locator('.chip-filter.active')).toBeVisible();
  await expect(page.locator('.slot.free').first()).not.toContainText('R$');
  await page.locator('.slot.free').first().click();
  await expect(page.getByText(/reembolso total/)).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar reserva' }).click();
  await expect(page.getByText(/Código de check-in:/)).toBeVisible();
  await page.getByRole('button', { name: 'Pagar agora' }).click();
  await page.getByRole('button', { name: /Metade agora/ }).click();
  await page.locator('.modal').last().getByRole('button', { name: 'Pagar agora' }).click();
  await expect(page.locator('.pix-box')).toContainText('BR.GOV.BCB.PIX');
  await page.locator('.modal').last().getByText('Fechar', { exact: true }).click();
  await page.getByRole('button', { name: 'Reservas', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'Reservas', exact: true })).toBeVisible();
  await expect(page.locator('.code-chip').first()).toBeVisible();
  await noOverflow(page);
});

test('dono vê clube, quadras com foto e relatórios', async ({ page }) => {
  await login(page, 'dono@setvia.example', 'setvia-dono-2026');
  await expect(page.getByRole('heading', { name: 'Atualizar clube' })).toBeVisible();
  // fila de notificacoes virou badge de SMTP no topo, sem secao propria
  await expect(page.getByText(/SMTP não configurado/)).toBeVisible();
  await expect(page.getByText('Fila de e-mails')).toHaveCount(0);
  // admin em abas: quadras, reservas e mensalista
  await page.getByRole('tab', { name: 'Quadras' }).click();
  await expect(page.locator('.court-card img').first()).toBeVisible();
  // bloqueio novo abre em modal, a secao mostra so a lista
  await page.getByRole('button', { name: /^Ações / }).first().click();
  await page.getByRole('menuitem', { name: 'Bloqueios de manutenção' }).click();
  await expect(page.getByRole('heading', { name: /Bloqueios de manutenção/ })).toBeVisible();
  await page.getByRole('button', { name: 'Bloquear período' }).click();
  await expect(page.getByRole('dialog', { name: 'Bloquear período' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Bloquear período' }).getByRole('button', { name: 'Voltar' }).click();
  await page.getByRole('tab', { name: 'Reservas' }).click();
  await expect(page.getByRole('heading', { name: /Reservas do dia/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Mensalista' }).click();
  await expect(page.getByRole('heading', { name: 'Mensalista', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Relatórios' }).click();
  await expect(page.getByRole('heading', { name: 'Ocupação e receita' })).toBeVisible();
  await expect(page.getByText('Baixar CSV')).toBeVisible();
  await noOverflow(page);
});

test('mensalista e troca de idioma', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Idioma: Português' }).click();
  await page.getByRole('option', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: /See the grid/ })).toBeVisible();
  await page.getByRole('button', { name: 'Language: English' }).click();
  await page.getByRole('option', { name: 'Português' }).click();
  await page.getByRole('button', { name: 'Reservar horário' }).click();
  await page.getByRole('button', { name: 'Mensalista' }).click();
  await expect(page.getByRole('heading', { name: /Mensalista/ })).toBeVisible();
  await expect(page.getByText('Mensalista Farol')).toBeVisible();
  await noOverflow(page);
});

for (const width of [390, 768, 1366, 1440]) {
  test(`sem overflow horizontal em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
    await page.goto('/');
    await expect(page.locator('.court-frame')).toBeVisible();
    await noOverflow(page);
    await login(page, 'jogador@setvia.example', 'setvia-jogador-2026');
    await expect(page.locator('.slot-grid')).toBeVisible();
    await noOverflow(page);
  });
}
