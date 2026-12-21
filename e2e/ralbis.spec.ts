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

test('landing mostra foto real, prova interativa completa e FAQ próprio sem erros', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Grade do dia ao vivo/ })).toBeVisible();
  await expect(page.locator('.hero-photo-frame img')).toBeVisible();
  await expect(page.locator('.slot-chip').first()).toBeVisible();
  // Identidade da landing preservada: faixa superior verde-quadra escura
  const topbarBg = await page.locator('.topbar').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(topbarBg).toBe('rgb(30, 61, 51)');
  await noOverflow(page);

  // Prova interativa: escolher livre -> reservar -> pagar 50% -> recibo/saldo -> check-in
  await page.locator('.proof-slot.free').first().click();
  await expect(page.getByText('Reserva confirmada na simulação')).toBeVisible();
  await page.getByRole('button', { name: /Pagar 50% agora/ }).click();
  await expect(page.getByText('RAL-000104')).toBeVisible();
  await page.getByRole('button', { name: 'Validar check-in' }).click();
  await expect(page.getByText(/check-in feito · RAL84K/)).toBeVisible();

  // Horário ocupado na prova interativa -> lista de espera
  await page.locator('.proof-slot.booked').first().click();
  await expect(page.getByText(/bloqueio de conflito ativo/)).toBeVisible();
  await page.getByRole('button', { name: 'Entrar na fila de espera' }).click();
  await expect(page.getByText(/Posição 1 na fila de espera/)).toBeVisible();

  // FAQ próprio (sem <details>)
  await page.getByRole('button', { name: /Como funciona o pagamento sem chave/ }).click();
  await expect(page.getByText(/checkout externo falha de forma visível/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('jogador reserva na grade multi-quadra, paga Pix, vê recibo e remarca', async ({ page }) => {
  await login(page, 'jogador@ralbis.example', 'ralbis-jogador-2026');
  await expect(page.getByRole('heading', { name: 'Grade', exact: true })).toBeVisible();

  // Prancheta clara: abas com ícone + rótulo, aba ativa, contexto do dia e sem contador na navegação
  const deskbarBg = await page.locator('.deskbar').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(deskbarBg).not.toBe('rgb(30, 61, 51)');
  await expect(page.locator('.desk-tabs .desk-tab')).toHaveCount(4);
  await expect(page.locator('.desk-tabs .desk-tab.active')).toHaveText(/Grade/);
  await expect(page.locator('.desk-context')).toBeVisible();
  await expect(page.locator('.desk-tabs .free-pill')).toHaveCount(0);

  await page.getByRole('button', { name: 'Amanhã' }).click();
  await page.waitForTimeout(500);
  await expect(page.locator('.day-matrix')).toBeVisible();
  await page.locator('.slot-cell.free').first().click();
  await expect(page.getByRole('dialog', { name: 'Reservar horário' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar reserva' }).click();
  await expect(page.getByText(/Código de check-in:/)).toBeVisible();
  await page.getByRole('button', { name: 'Pagar agora' }).click();
  await page.getByRole('button', { name: /Metade agora/ }).click();
  await page.locator('.modal').last().getByRole('button', { name: 'Pagar agora' }).click();
  await expect(page.locator('.pix-box')).toContainText('BR.GOV.BCB.PIX');
  await page.locator('.modal').last().getByRole('button', { name: 'Fechar', exact: true }).last().click();

  await page.locator('.desk-tabs').getByRole('button', { name: 'Reservas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Reservas', exact: true })).toBeVisible();
  await expect(page.locator('.code-chip').first()).toBeVisible();

  // Abre recibo no drawer
  await page.getByRole('button', { name: 'Ver recibo' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Recibo' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Recibo' }).getByRole('button', { name: 'Fechar' }).last().click();

  // Abre remarcação
  await page.getByRole('button', { name: 'Remarcar' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Remarcar reserva' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Remarcar reserva' }).getByRole('button', { name: 'Voltar' }).click();
  await noOverflow(page);
});

test('dono vê clube, quadras com foto real, pagamentos, relatórios e backup JSON', async ({ page }) => {
  await login(page, 'dono@ralbis.example', 'ralbis-dono-2026');
  await expect(page.getByRole('heading', { name: 'Salvar clube' })).toBeVisible();
  await expect(page.getByText(/SMTP não configurado/)).toBeVisible();

  await page.getByRole('tab', { name: 'Quadras' }).click();
  await expect(page.locator('.court-item-photo').first()).toBeVisible();

  await page.getByRole('button', { name: /^Ações / }).first().click();
  await page.getByRole('menuitem', { name: 'Bloqueios de manutenção' }).click();
  await expect(page.getByRole('heading', { name: /Bloqueios de manutenção/ })).toBeVisible();

  await page.getByRole('tab', { name: 'Reservas' }).click();
  await expect(page.getByRole('heading', { name: 'Reservas do dia' })).toBeVisible();

  await page.getByRole('tab', { name: 'Pagamentos' }).click();
  await expect(page.getByRole('heading', { name: 'Pagamentos e recibos' })).toBeVisible();

  await page.getByRole('tab', { name: 'Mensalistas' }).click();
  await expect(page.getByRole('heading', { name: 'Mensalistas', exact: true })).toBeVisible();

  await page.locator('.desk-tabs').getByRole('button', { name: 'Relatórios' }).click();
  await expect(page.getByRole('heading', { name: 'Ocupação e receita' })).toBeVisible();
  await expect(page.getByText('Baixar CSV')).toBeVisible();
  await expect(page.getByText('Exportar backup JSON')).toBeVisible();
  await noOverflow(page);
});

test('jornada sistêmica dado criado: novo dono cadastra clube e quadra e novo jogador reserva', async ({ page }) => {
  const suffix = Date.now();
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar conta', exact: true }).first().click();
  await page.getByLabel('Nome', { exact: true }).fill('Lucas Dono');
  await page.getByRole('button', { name: 'Clube ou arena', exact: true }).click();
  await page.getByLabel('E-mail', { exact: true }).fill(`dono-${suffix}@teste.example`);
  await page.getByLabel('Senha', { exact: true }).fill('senha-segura-2026');
  await page.locator('.modal').getByRole('button', { name: 'Criar conta', exact: true }).click();
  await page.waitForTimeout(600);

  await page.getByLabel('Nome do clube').fill(`Arena Teste ${suffix}`);
  await page.getByLabel('Cidade').fill('Curitiba');
  await page.getByRole('button', { name: 'Cadastrar clube' }).click();
  await page.waitForTimeout(500);

  await page.getByRole('tab', { name: 'Quadras' }).click();
  await page.getByRole('button', { name: 'Nova quadra' }).click();
  await page.getByLabel('Nome da quadra').fill('Quadra Central');
  await page.getByLabel('Esporte').fill('Beach Tennis');
  await page.getByLabel('Piso').fill('Areia');
  await page.getByRole('dialog', { name: 'Nova quadra' }).getByRole('button', { name: 'Salvar' }).click();
  await page.waitForTimeout(500);
  await expect(page.locator('.court-list').getByText('Quadra Central')).toBeVisible();

  // Sai e entra como novo jogador
  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await page.getByRole('button', { name: 'Criar conta', exact: true }).first().click();
  await page.getByLabel('Nome', { exact: true }).fill('Ana Jogadora');
  await page.getByLabel('E-mail', { exact: true }).fill(`ana-${suffix}@teste.example`);
  await page.getByLabel('Senha', { exact: true }).fill('senha-segura-2026');
  await page.locator('.modal').getByRole('button', { name: 'Criar conta', exact: true }).click();
  await page.waitForTimeout(600);

  // Seleciona o clube recém-criado e reserva na quadra recém-criada
  await page.locator('.select-btn').first().click();
  await page.getByRole('option', { name: new RegExp(`Arena Teste ${suffix}`) }).click();
  await page.getByRole('button', { name: 'Amanhã' }).click();
  await page.waitForTimeout(400);
  await expect(page.getByRole('table', { name: 'Grade' }).getByText('Quadra Central')).toBeVisible();
  await page.locator('.slot-cell.free').first().click();
  await page.getByRole('button', { name: 'Confirmar reserva' }).click();
  await expect(page.getByText(/Código de check-in:/)).toBeVisible();
});

test('mensalista e troca de idioma pt-BR / EN / ES', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Idioma: Português' }).click();
  await page.getByRole('option', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: /Live day grid/ })).toBeVisible();
  await page.getByRole('button', { name: 'Language: English' }).click();
  await page.getByRole('option', { name: 'Español' }).click();
  await expect(page.getByRole('heading', { name: /Grilla del día en vivo/ })).toBeVisible();
  await page.getByRole('button', { name: 'Idioma: Español' }).click();
  await page.getByRole('option', { name: 'Português' }).click();
  await page.getByRole('button', { name: 'Reservar horário' }).first().click();
  await page.locator('.desk-tabs').getByRole('button', { name: 'Mensalistas' }).click();
  await expect(page.getByRole('heading', { name: 'Mensalistas', exact: true })).toBeVisible();
  await expect(page.getByText('Mensalista Farol')).toBeVisible();
  await noOverflow(page);
});

for (const width of [390, 768, 1366, 1440]) {
  test(`sem overflow horizontal em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
    await page.goto('/');
    await expect(page.locator('.hero-band')).toBeVisible();
    await noOverflow(page);
    await login(page, 'jogador@ralbis.example', 'ralbis-jogador-2026');
    await expect(page.getByRole('heading', { name: 'Grade', exact: true })).toBeVisible();
    if (width <= 800) {
      // Prancheta móvel equivalente, sem contador
      await expect(page.locator('.mobile-bottom-nav')).toBeVisible();
      await expect(page.locator('.m-nav-btn.active')).toHaveText(/Grade/);
    }
    await noOverflow(page);
  });
}
