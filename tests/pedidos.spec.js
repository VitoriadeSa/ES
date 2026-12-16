// ESTES TESTES FUNCIONAM COMO TESTES BLACK-BOX PARA A INTERFACE
// usam o browser, simulam ações do utilizador e verificam resultados observáveis,
//  sem testar diretamente funções internas.

const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';

const MOCK_USER = {
  id: 'user-po-1',
  email: 'po@nexuseng.pt',
  role: 'Gestor de Produto'
};

const MOCK_WORKSPACES = [
  { id: 'workspace-1', nome: 'Workspace 1', descricao: 'Workspace principal', softwareNome: 'NexusEng' }
];

const MOCK_FEATURES = [
  { id: 'feature-1', title: 'Exportar relatórios', description: 'Exportar relatórios em PDF.', state: 'POR_FAZER' },
  { id: 'feature-2', title: 'Autenticação SSO', description: 'Permitir autenticação SSO.', state: 'EM_PROGRESSO' }
];

const INITIAL_TAGS = [
  { id: 'tag-api', nome: 'API', total: 1 },
  { id: 'tag-security', nome: 'Segurança', total: 1 }
];

const INITIAL_REQUESTS = [
  {
    id: 'req-1',
    ref: '#REQ-1',
    title: 'Login SSO Empresarial',
    description: 'Suporte a autenticação SAML 2.0 e OIDC.',
    tags: ['Segurança'],
    votes: 3,
    upvotes: 3,
    downvotes: 0,
    myVote: null,
    canVote: false,
    voteReason: 'Não pode votar no seu próprio pedido.',
    author: 'po@nexuseng.pt',
    status: 'PENDING',
    canDecide: true,
    canEdit: true,
    canTag: true,
    canDelete: true,
    comments: []
  }
];

async function setupC4Mocks(page, user = MOCK_USER, semelhantes = []) {
  let requests = JSON.parse(JSON.stringify(INITIAL_REQUESTS));
  let tags = JSON.parse(JSON.stringify(INITIAL_TAGS));
  let submittedPayload;

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();

    const json = (data, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });

    if (pathname === '/api/auth/login' && method === 'POST') {
      return json({ token: 'mock-jwt-token', user });
    }
    if (pathname === '/api/auth/me' && method === 'GET') {
      return json({ user });
    }
    if (pathname === '/api/workspaces' && method === 'GET') {
      return json(MOCK_WORKSPACES);
    }
    if (pathname === '/api/workspaces/membros' && method === 'GET') {
      return json([]);
    }
    if (/^\/api\/workspaces\/[^/]+\/equipas$/.test(pathname) && method === 'GET') {
      return json([]);
    }
    if (pathname === '/api/backlog' && method === 'GET') {
      return json({ items: MOCK_FEATURES, options: { requests: [], teams: [], sprints: [], releases: [] } });
    }
    if (pathname === '/api/backlog/history' && method === 'GET') {
      return json([]);
    }
    if (pathname === '/api/notificacoes' && method === 'GET') {
      return json([]);
    }
    if (pathname === '/api/pedidos/etiquetas' && method === 'GET') {
      return json(tags);
    }
    if (pathname === '/api/pedidos/etiquetas' && method === 'POST') {
      const body = req.postDataJSON() || {};
      let tag = tags.find(existing => existing.nome.toLowerCase() === String(body.name).toLowerCase());
      if (!tag) {
        tag = { id: `tag-${tags.length + 1}`, nome: body.name, total: 0 };
        tags.push(tag);
      }
      return json(tag, 201);
    }
    if (/^\/api\/pedidos\/etiquetas\/[^/]+$/.test(pathname) && method === 'DELETE') {
      const tagId = pathname.split('/').pop();
      const tag = tags.find(existing => existing.id === tagId);
      tags = tags.filter(existing => existing.id !== tagId);
      requests = requests.map(request => ({
        ...request,
        tags: (request.tags || []).filter(name => name !== tag?.nome)
      }));
      return route.fulfill({ status: 204 });
    }
    if (pathname === '/api/pedidos/semelhantes' && method === 'POST') {
      return json({ semelhantes });
    }

    if (pathname === '/api/pedidos' && method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const status = url.searchParams.get('status') || '';
      const tag = url.searchParams.get('tag') || '';
      const mine = url.searchParams.get('mine') === 'true';

      const filtered = requests.filter((item) => {
        if (q && !`${item.title} ${item.description}`.toLowerCase().includes(q)) return false;
        if (status && item.status !== status) return false;
        if (tag && !(item.tags || []).includes(tag)) return false;
        if (mine && item.author !== MOCK_USER.email) return false;
        return true;
      });
      return json(filtered);
    }

    if (pathname === '/api/pedidos' && method === 'POST') {
      const body = req.postDataJSON() || {};
      submittedPayload = body;
      const nextNum = requests.length + 1;
      const created = {
        id: `req-${nextNum}`,
        ref: `#REQ-${nextNum}`,
        title: body.title,
        description: body.description,
        tags: body.tags || [],
        votes: 0,
        upvotes: 0,
        downvotes: 0,
        myVote: null,
        canVote: false,
        voteReason: 'Não pode votar no seu próprio pedido.',
        author: user.email,
        status: 'PENDING',
        canDecide: true,
        canEdit: true,
        canTag: true,
        canDelete: true,
        comments: []
      };
      requests = [...requests, created];
      for (const t of created.tags) {
        if (!tags.some((existing) => existing.nome === t)) {
          tags.push({ id: `tag-${tags.length + 1}`, nome: t, total: 1 });
        }
      }
      return json(created, 201);
    }

    if (/^\/api\/pedidos\/[^/]+$/.test(pathname) && method === 'PUT') {
      const id = pathname.split('/').pop();
      const body = req.postDataJSON() || {};
      requests = requests.map((r) =>
        r.id === id
          ? { ...r, title: body.title ?? r.title, description: body.description ?? r.description, tags: body.tags ?? r.tags }
          : r
      );
      return json(requests.find((r) => r.id === id) || {});
    }

    if (/^\/api\/pedidos\/[^/]+\/estado$/.test(pathname) && method === 'PATCH') {
      const id = pathname.split('/')[3];
      const body = req.postDataJSON() || {};
      requests = requests.map((r) =>
        r.id === id ? { ...r, status: body.status, canDecide: false } : r
      );
      return json(requests.find((r) => r.id === id) || {});
    }

    if (/^\/api\/pedidos\/[^/]+$/.test(pathname) && method === 'DELETE') {
      const id = pathname.split('/').pop();
      requests = requests.filter((r) => r.id !== id);
      return json({ ok: true });
    }

    return json({ ok: true });
  });
  return { getSubmittedPayload: () => submittedPayload };
}

async function loginAndOpenPage(page, viewId, user = MOCK_USER) {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.fill('#login-email', user.email);
  await page.fill('#login-password', 'teste123');
  await page.click('#view-login button[type="submit"]');
  await expect(page.locator('#app-flow')).toBeVisible();
  await page.click(`#nav-${viewId}`);
  await expect(page.locator(`#page-${viewId}`)).toBeVisible();
}

async function loginAndOpenRequests(page, user = MOCK_USER) {
  await loginAndOpenPage(page, 'requests-list', user);
}

test.describe('C4 - Gestão de Pedidos de Funcionalidades', () => {
  test('C4-US-01: Submeter e consultar pedido na lista', async ({ page }) => {
    await setupC4Mocks(page);
    await loginAndOpenRequests(page);
    await expect(page.locator('#table-pending-body')).toContainText('Login SSO Empresarial');

    await page.click('#nav-submit-request');
    await page.fill('#req-title', 'Exportar Relatório PDF');
    await page.fill('#req-tag', 'API');
    await page.fill('#req-desc', 'Permitir exportar métricas em PDF.');
    await page.click('#page-submit-request button[type="submit"]');

    await expect(page.locator('#page-requests-list')).toBeVisible();
    await expect(page.locator('#table-pending-body')).toContainText('Exportar Relatório PDF');
  });

  test('Associar opcionalmente um pedido a uma funcionalidade do backlog', async ({ page }) => {
    const mocks = await setupC4Mocks(page);
    await loginAndOpenRequests(page);
    await page.click('#nav-submit-request');

    const features = page.locator('#request-backlog-features input[name="requestFeatureId"]');
    await expect(features).toHaveCount(2);
    await features.nth(0).check();
    await features.nth(1).check();
    await expect(features.nth(0)).not.toBeChecked();
    await expect(features.nth(1)).toBeChecked();

    await page.fill('#req-title', 'Nova autenticação SSO');
    await page.fill('#req-desc', 'Adicionar autenticação empresarial.');
    await page.click('#page-submit-request button[type="submit"]');

    await expect(page.locator('#page-requests-list')).toBeVisible();
    expect(mocks.getSubmittedPayload()).toMatchObject({ featureId: 'feature-2' });
  });

  test('Qualquer utilizador pode adicionar uma etiqueta; só o Gestor pode eliminá-la', async ({ page }) => {
    const user = { ...MOCK_USER, role: 'Cliente' };
    await setupC4Mocks(page, user);
    await loginAndOpenPage(page, 'submit-request', user);

    await expect(page.locator('#request-tag-catalog [data-delete-request-tag]')).toHaveCount(0);
    await page.fill('#req-tag', 'Documentação');
    await page.getByRole('button', { name: 'Adicionar etiqueta' }).click();
    await expect(page.locator('#request-tag-catalog [data-add-request-tag="Documentação"]')).toBeVisible();
    await expect(page.locator('#request-tag-catalog [data-delete-request-tag]')).toHaveCount(0);
  });

  test('Gestor de Produto pode eliminar uma etiqueta existente', async ({ page }) => {
    await setupC4Mocks(page);
    await loginAndOpenRequests(page);
    await page.click('#nav-submit-request');

    await page.locator('#request-tag-catalog [data-delete-request-tag="tag-api"]').click();
    await expect(page.locator('#generic-modal')).toBeVisible();
    await page.click('#modal-confirm-btn');
    await expect(page.locator('#request-tag-catalog [data-add-request-tag="API"]')).toHaveCount(0);
    await expect(page.locator('#table-pending-body')).not.toContainText('API');
  });

  test('Submissão alerta sobre pedidos semelhantes e só cria após confirmação', async ({ page }) => {
    await setupC4Mocks(page, MOCK_USER, [{
      id: 'req-1',
      ref: '#REQ-1',
      title: 'Login SSO Empresarial',
      justification: 'Ambos pedem integração de autenticação única.'
    }]);
    await loginAndOpenRequests(page);
    await page.click('#nav-submit-request');
    await page.fill('#req-title', 'Integração de autenticação única');
    await page.fill('#req-desc', 'Adicionar autenticação SSO para a equipa.');
    await page.click('#page-submit-request button[type="submit"]');

    await expect(page.locator('#similar-requests-warning')).toBeVisible();
    await expect(page.locator('#similar-requests-warning')).toContainText('Login SSO Empresarial');
    await expect(page.locator('#page-submit-request')).toBeVisible();
    await page.getByRole('button', { name: 'Submeter mesmo assim' }).click();
    await expect(page.locator('#page-requests-list')).toBeVisible();
    await expect(page.locator('#table-pending-body')).toContainText('Integração de autenticação única');
  });

  test('C4-US-02: Pesquisar e filtrar pedidos', async ({ page }) => {
    await setupC4Mocks(page);
    await loginAndOpenRequests(page);
    // a pesquisa por texto e o «Só os meus» não estão na Lista de Pedidos...
    await expect(page.locator('#page-requests-list input[type="search"]')).toHaveCount(0);
    await expect(page.locator('#page-requests-list #voting-filter-mine')).toHaveCount(0);
    // ...mas sim na página Pedidos e Votação
    await page.click('#nav-voting');
    await expect(page.locator('#page-voting #voting-filter-q')).toBeVisible();
    await expect(page.locator('#page-voting #voting-filter-mine')).toBeVisible();
    await page.fill('#voting-filter-q', 'SSO');
    await page.waitForTimeout(350);
    await expect(page.locator('#voting-cards-container')).toContainText('Login SSO Empresarial');
    await page.selectOption('#voting-filter-tag', 'Segurança');
    await expect(page.locator('#voting-cards-container')).toContainText('Login SSO Empresarial');
  });

  test('C4-US-02: Filtro "Só os meus" pede à API apenas os pedidos do próprio utilizador', async ({ page }) => {
    await setupC4Mocks(page, { ...MOCK_USER, role: 'Cliente' });
    await loginAndOpenPage(page, 'voting', { ...MOCK_USER, role: 'Cliente' });
    const [pedido] = await Promise.all([
      page.waitForRequest((req) => /\/api\/pedidos\?.*mine=true/.test(req.url())),
      page.check('#voting-filter-mine')
    ]);
    expect(pedido.url()).toContain('mine=true');
    // «Limpar» repõe a lista completa
    await Promise.all([
      page.waitForRequest((req) => req.url().endsWith('/api/pedidos')),
      page.locator('#page-voting').getByRole('button', { name: 'Limpar' }).click()
    ]);
    await expect(page.locator('#voting-filter-mine')).not.toBeChecked();
  });

  test('C4-US-04: Aprovar pedido pendente', async ({ page }) => {
    await setupC4Mocks(page);
    await loginAndOpenRequests(page);
    await page.locator('#table-pending-body tr').first().locator('button[title="Aprovar"]').click();
    await expect(page.locator('#table-approved-body')).toContainText('Login SSO Empresarial');
  });
});
