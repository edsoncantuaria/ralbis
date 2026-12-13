import { expect, test, type Page } from '@playwright/test';

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

async function login(page: Page, email: string, password: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Entro na minha conta' }).first().click();
  await page.getByLabel('Meu e-mail').fill(email);
  await page.getByLabel('Minha senha').fill(password);
  await page.locator('.modal').getByRole('button', { name: 'Entro na minha conta' }).click();
  await page.waitForTimeout(700);
}

test('landing mostra a quadra desenhada com a grade ao vivo', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Eu vejo a grade/ })).toBeVisible();
  await expect(page.getByText('Grade ao vivo de hoje')).toBeVisible();
  await expect(page.locator('.slot-chip').first()).toBeVisible();
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test('jogador reserva, paga no Pix e vê em minhas reservas', async ({ page }) => {
  await login(page, 'jogador@setvia.example', 'setvia-jogador-2026');
  await expect(page.getByRole('heading', { name: /Grade/ })).toBeVisible();
  await page.getByRole('button', { name: 'Amanhã' }).click();
  await page.waitForTimeout(500);
  await expect(page.locator('.chip-filter.active')).toBeVisible();
  await expect(page.locator('.slot.free').first()).not.toContainText('R$');
  await page.locator('.slot.free').first().click();
  await expect(page.getByText(/recebo tudo de volta/)).toBeVisible();
  await page.getByRole('button', { name: 'Confirmo minha reserva' }).click();
  await expect(page.getByText(/código de check-in é/)).toBeVisible();
  await page.getByRole('button', { name: 'Pago agora' }).click();
  await page.getByRole('button', { name: /Metade agora/ }).click();
  await page.locator('.modal').last().getByRole('button', { name: 'Pago agora' }).click();
  await expect(page.locator('.pix-box')).toContainText('BR.GOV.BCB.PIX');
  await page.locator('.modal').last().getByText('Fecho', { exact: true }).click();
  await page.getByRole('button', { name: 'Minhas reservas' }).last().click();
  await expect(page.getByRole('heading', { name: 'Minhas reservas' })).toBeVisible();
  await expect(page.locator('.code-chip').first()).toBeVisible();
  await noOverflow(page);
});

test('dono vê clube, quadras com foto e relatórios', async ({ page }) => {
  await login(page, 'dono@setvia.example', 'setvia-dono-2026');
  await expect(page.getByRole('heading', { name: 'Atualizo meu clube' })).toBeVisible();
  await expect(page.getByText('Minhas quadras')).toBeVisible();
  await expect(page.locator('.court-card img').first()).toBeVisible();
  await page.getByRole('button', { name: 'Relatórios' }).click();
  await expect(page.getByRole('heading', { name: 'Ocupação e receita' })).toBeVisible();
  await expect(page.getByText('Baixo o CSV')).toBeVisible();
  await noOverflow(page);
});

test('mensalista e troca de idioma', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Idioma: Português' }).click();
  await page.getByRole('option', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: /I see the grid/ })).toBeVisible();
  await page.getByRole('button', { name: 'Language: English' }).click();
  await page.getByRole('option', { name: 'Português' }).click();
  await page.getByRole('button', { name: 'Quero reservar meu horário' }).click();
  await page.getByRole('button', { name: 'Mensalista' }).click();
  await expect(page.getByRole('heading', { name: /Viro mensalista/ })).toBeVisible();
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
