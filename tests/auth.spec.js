const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';
const WORKSPACE_ID = '000000000000000000000001';

const mockUser = {
  email: 'utilizador@nexuseng.pt',
  nome: 'Utilizador Nexus',
  role: 'Engenheiro'
};

async function mockPedidosVazio(page) {
  await page.route('**/api/pedidos**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([])
    });
  });
}

test.describe('C1 - Registo, Autenticação e Conta (NexusEng)', () => {
  test.beforeEach(async ({ page }) => {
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
    const pedidosWorkspace = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/api/pedidos') pedidosWorkspace.push(url.searchParams.get('workspaceId'));
    });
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
    await page.route('**/api/workspaces', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ id: WORKSPACE_ID, nome: 'Workspace de teste' }])
    }));
    await page.route('**/api/workspaces/membros', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([])
    }));
    await mockPedidosVazio(page);

    await page.goto(`${BASE_URL}/`);
    await page.fill('#login-email', mockUser.email);
    await page.fill('#login-password', 'SenhaValida123!');
    await page.click('#view-login button[type="submit"]');

    await expect.poll(() => pedidosWorkspace.length).toBeGreaterThan(0);
    expect(pedidosWorkspace[0]).toBe(WORKSPACE_ID);
    await expect(page.locator('#auth-flow')).toBeHidden();
    await expect(page.locator('#app-flow')).toBeVisible();
    await expect(page.locator('#user-display-email')).toHaveText(mockUser.email);
    await expect(page.locator('#user-display-role')).toHaveText(mockUser.role);
    await expect(page.locator('#header-role-badge')).toHaveText(mockUser.role);

    // Navegar para Configuração da Conta e validar e-mail exibido
    await page.click('#nav-settings');
    await expect(page.locator('#page-settings')).toBeVisible();
    await expect(page.locator('#settings-email')).toHaveValue(mockUser.email);
  });

  test('Atualizar dados da conta diretamente nos campos da página', async ({ page }) => {
    await page.route('**/api/auth/login', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ token: 'fake-jwt-token-valido', user: mockUser })
      });
    });
    await mockPedidosVazio(page);

    let dadosAtualizados;
    await page.route('**/api/auth/me', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      dadosAtualizados = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            ...mockUser,
            nome: dadosAtualizados.nome,
            email: dadosAtualizados.email
          }
        })
      });
    });

    await page.goto(`${BASE_URL}/`);
    await page.fill('#login-email', mockUser.email);
    await page.fill('#login-password', 'SenhaValida123!');
    await page.click('#view-login button[type="submit"]');
    await page.click('#nav-settings');

    await expect(page.locator('#settings-name')).toHaveValue(mockUser.nome);
    await expect(page.locator('#settings-phone')).toHaveCount(0);
    await page.fill('#settings-name', 'Nome Atualizado');
    await page.fill('#settings-email', 'novo.email@nexuseng.pt');
    await page.fill('#settings-current-password', 'SenhaAntiga');
    await page.fill('#settings-new-password', 'SenhaNova123');
    await page.fill('#settings-confirm-password', 'SenhaNova123');
    await page.getByRole('button', { name: /guardar alterações/i }).click();

    await expect(page.locator('#settings-email')).toHaveValue('novo.email@nexuseng.pt');
    await expect(page.locator('#user-display-email')).toHaveText('novo.email@nexuseng.pt');
    await expect(page.locator('#toast-container')).toContainText(/dados da conta atualizados/i);
    expect(dadosAtualizados).toMatchObject({
      nome: 'Nome Atualizado',
      email: 'novo.email@nexuseng.pt',
      passwordAtual: 'SenhaAntiga',
      novaPassword: 'SenhaNova123'
    });
    expect(dadosAtualizados).not.toHaveProperty('telemovel');
    expect(dadosAtualizados).not.toHaveProperty('dataNascimento');
    await expect(page.locator('#generic-modal')).toBeHidden();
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

  test('Falha de rede no login exibe mensagem de erro sem quebrar a interface', async ({ page }) => {
    await page.route('**/api/auth/login', async (route) => {
      await route.abort();
    });

    await page.goto(`${BASE_URL}/`);
    await page.fill('#login-email', 'utilizador@nexuseng.pt');
    await page.fill('#login-password', 'SenhaValida123!');
    await page.click('#view-login button[type="submit"]');

    await expect(page.locator('#toast-container')).toContainText(/não foi possível contactar o servidor/i);
    await expect(page.locator('#auth-flow')).toBeVisible();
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
    await mockPedidosVazio(page);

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

  test('TI-04: Bloqueio ao submeter login com campos vazios', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await page.click('#view-login button[type="submit"]');

    await expect(page.locator('#view-login')).toBeVisible();
    const emailInvalid = await page.$eval('#login-email', (el) => !el.validity.valid);
    expect(emailInvalid).toBeTruthy();
  });

  test('TI-06: Sem sessão ativa, área autenticada fica oculta e autenticação permanece visível', async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    await expect(page.locator('#auth-flow')).toBeVisible();
    await expect(page.locator('#app-flow')).toBeHidden();
  });

  test('Sessão persistida via /api/auth/me e Terminar Sessão limpa token e volta ao login', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('nexuseng_token', 'token-persistido-valido');
    });

    await page.route('**/api/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: mockUser })
      });
    });
    await mockPedidosVazio(page);

    await page.goto(`${BASE_URL}/`);
    await expect(page.locator('#app-flow')).toBeVisible();
    await expect(page.locator('#user-display-email')).toHaveText(mockUser.email);

    // Abrir Configuração da Conta -> Terminar Sessão -> Confirmar modal
    await page.click('#nav-settings');
    await page.getByRole('button', { name: /terminar sessão/i }).click();
    await expect(page.locator('#generic-modal')).toBeVisible();
    await page.click('#modal-confirm-btn');

    await expect(page.locator('#app-flow')).toBeHidden();
    await expect(page.locator('#auth-flow')).toBeVisible();
    const tokenAposLogout = await page.evaluate(() => localStorage.getItem('nexuseng_token'));
    expect(tokenAposLogout).toBeNull();
  });
});
