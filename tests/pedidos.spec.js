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

const INITIAL_TAGS = [
  { nome: 'API', count: 1 },
  { nome: 'Segurança', count: 1 }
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

async function setupC4Mocks(page) {
  let requests = JSON.parse(JSON.stringify(INITIAL_REQUESTS));
  let tags = JSON.parse(JSON.stringify(INITIAL_TAGS));

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();

    const json = (data, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });

    if (pathname === '/api/auth/login' && method === 'POST') {
      return json({ token: 'mock-jwt-token', user: MOCK_USER });
    }
    if (pathname === '/api/auth/me' && method === 'GET') {
      return json({ user: MOCK_USER });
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
      return json({ items: [], options: { requests: [], teams: [], sprints: [], releases: [] } });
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
        author: MOCK_USER.email,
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
          tags.push({ nome: t, count: 1 });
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
}

async function loginAndOpenRequests(page) {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.fill('#login-email', MOCK_USER.email);
  await page.fill('#login-password', 'teste123');
  await page.click('#view-login button[type="submit"]');
  await expect(page.locator('#app-flow')).toBeVisible();
  await page.click('#nav-requests-list');
  await expect(page.locator('#page-requests-list')).toBeVisible();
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

  test('C4-US-02: Pesquisar e filtrar pedidos', async ({ page }) => {
    await setupC4Mocks(page);
    await loginAndOpenRequests(page);
    await page.fill('#filter-q', 'SSO');
    await page.waitForTimeout(350);
    await expect(page.locator('#table-pending-body')).toContainText('Login SSO Empresarial');
    await page.selectOption('#filter-tag', 'Segurança');
    await expect(page.locator('#table-pending-body')).toContainText('Login SSO Empresarial');
  });

  test('C4-US-04: Aprovar pedido pendente', async ({ page }) => {
    await setupC4Mocks(page);
    await loginAndOpenRequests(page);
    await page.locator('#table-pending-body tr').first().locator('button[title="Aprovar"]').click();
    await expect(page.locator('#table-approved-body')).toContainText('Login SSO Empresarial');
  });
});
