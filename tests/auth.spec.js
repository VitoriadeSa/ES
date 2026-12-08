const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';

test.describe('C1 - Registo, Autenticação e Conta', () => {
  test('TI-02: Login com credenciais válidas', async ({ page }) => {
    await page.goto(`${BASE_URL}/login.html`);

    await page.fill('input[name="email"]', 'utilizador@exemplo.com');
    await page.fill('input[name="password"]', 'SenhaValida123!');
    await page.click('button[type="submit"]');

    await expect(page).toHaveURL(/dashboard|conta|home/i);
  });

  test('TI-03: Login com credenciais inválidas mostra erro', async ({ page }) => {
    await page.goto(`${BASE_URL}/login.html`);

    await page.fill('input[name="email"]', 'utilizador@exemplo.com');
    await page.fill('input[name="password"]', 'SenhaErrada');
    await page.click('button[type="submit"]');

    await expect(page.locator('.error, [role="alert"], .mensagem-erro')).toBeVisible();
  });

  test('TI-06: Acesso a dados de conta sem sessão bloqueado ou redirecionado', async ({ page }) => {
    await page.goto(`${BASE_URL}/conta.html`);

    await expect(page).toHaveURL(/login|index/i);
  });
});
