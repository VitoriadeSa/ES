const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';

const mockUser = {
  email: 'utilizador@nexuseng.pt',
  role: 'Engenheiro'
};

test.describe('C1 - Registo, Autenticação e Conta (NexusEng)', () => {
  test.beforeEach(async ({ page }) => {
    // Garante estado limpo de sessão antes de cada teste
    await page.addInitScript(() => {
      localStorage.removeItem('nexuseng_token');
    });
  });

  test('Alternar entre Login e Registo e voltar ao Login', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    await expect(page.locator('#view-login')).toBeVisible();
    await page.getByRole('button', { name: /criar nova conta/i }).click();

    await expect(page.locator('#view-register')).toBeVisible();
    await expect(page.locator('#reg-email')).toBeVisible();
    await expect(page.locator('#reg-pass')).toBeVisible();
    await expect(page.locator('#reg-pass-confirm')).toBeVisible();

    await page.getByRole('button', { name: /já tenho uma conta/i }).click();
    await expect(page.locator('#view-login')).toBeVisible();
  });

  test('TI-02 e TI-05: Login com credenciais válidas abre aplicação e exibe dados da conta', async ({ page }) => {
    await page.route('**/api/auth/login', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          token: 'fake-jwt-token-valido',
          user: mockUser
        })
      });
    });

    await page.route('**/api/pedidos', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([])
      });
    });

    await page.goto(`${BASE_URL}/`);
    await page.fill('#login-email', mockUser.email);
    await page.fill('#login-password', 'SenhaValida123!');
    await page.click('#view-login button[type="submit"]');

    await expect(page.locator('#auth-flow')).toBeHidden();
    await expect(page.locator('#app-flow')).toBeVisible();
    await expect(page.locator('#user-display-email')).toHaveText(mockUser.email);
    await expect(page.locator('#settings-email-display')).toHaveText(mockUser.email);
    await expect(page.locator('#user-display-role')).toHaveText(mockUser.role);
  });

  test('TI-03: Login com credenciais inválidas exibe erro e mantém ecrã de login', async ({ page }) => {
    await page.route('**/api/auth/login', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Credenciais inválidas.' })
      });
    });

    await page.goto(`${BASE_URL}/`);
    await page.fill('#login-email', 'utilizador@nexuseng.pt');
    await page.fill('#login-password', 'SenhaErrada');
    await page.click('#view-login button[type="submit"]');

    await expect(page.locator('#toast-container')).toContainText(/credenciais inválidas/i);
    await expect(page.locator('#auth-flow')).toBeVisible();
    await expect(page.locator('#app-flow')).toBeHidden();
  });

  test('TI-01: Registo com dados válidos autentica e entra na aplicação', async ({ page }) => {
    const novoEmail = 'novo.membro@nexuseng.pt';

    await page.route('**/api/auth/register', async (route) => {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          token: 'fake-jwt-token-novo',
          user: { email: novoEmail, role: 'Membro' }
        })
      });
    });

    await page.route('**/api/pedidos', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([])
      });
    });

    await page.goto(`${BASE_URL}/`);
    await page.getByRole('button', { name: /criar nova conta/i }).click();

    await page.fill('#reg-email', novoEmail);
    await page.fill('#reg-pass', 'SenhaForte123!');
    await page.fill('#reg-pass-confirm', 'SenhaForte123!');
    await page.click('#view-register button[type="submit"]');

    await expect(page.locator('#app-flow')).toBeVisible();
    await expect(page.locator('#user-display-email')).toHaveText(novoEmail);
  });

  test('Registo com palavras-passe diferentes bloqueia envio e mostra aviso', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await page.getByRole('button', { name: /criar nova conta/i }).click();

    await page.fill('#reg-email', 'novo.membro@nexuseng.pt');
    await page.fill('#reg-pass', 'SenhaForte123!');
    await page.fill('#reg-pass-confirm', 'SenhaDiferente123!');
    await page.click('#view-register button[type="submit"]');

    await expect(page.locator('#toast-container')).toContainText(/palavras-passe não coincidem/i);
    await expect(page.locator('#view-register')).toBeVisible();
  });

  test('TI-06: Sem sessão ativa, área autenticada fica oculta e autenticação permanece visível', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    await expect(page.locator('#auth-flow')).toBeVisible();
    await expect(page.locator('#app-flow')).toBeHidden();
  });
});
