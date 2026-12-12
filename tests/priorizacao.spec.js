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

const INITIAL_PENDING_REQUEST = {
  id: 'req-10',
  ref: '#REQ-10',
  title: 'Autenticação MFA',
  description: 'Adicionar autenticação em dois fatores.',
  tags: ['Segurança'],
  votes: 2,
  upvotes: 2,
  downvotes: 0,
  myVote: null,
  canVote: true,
  voteReason: '',
  author: 'dev@nexuseng.pt',
  status: 'PENDING',
  canDecide: true,
  canEdit: false,
  canTag: true,
  canDelete: true,
  aiSuggestion: null,
  comments: []
};

async function setupC5Mocks(page) {
  let requests = [JSON.parse(JSON.stringify(INITIAL_PENDING_REQUEST))];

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
      return json([{ nome: 'Segurança', count: 1 }]);
    }
    if (pathname === '/api/pedidos' && method === 'GET') {
      return json(requests);
    }

    if (pathname === '/api/pedidos/sugestoes' && method === 'POST') {
      requests = requests.map((r) =>
        r.status === 'PENDING'
          ? {
              ...r,
              aiSuggestion: {
                priority: 5,
                justification: 'Elevado impacto de segurança e apoio da equipa.'
              }
            }
          : r
      );
      return json({ suggested: requests.length, evaluated: requests.length });
    }

    if (/^\/api\/pedidos\/[^/]+\/votos$/.test(pathname) && method === 'POST') {
      const id = pathname.split('/')[3];
      const body = req.postDataJSON() || {};
      requests = requests.map((r) => {
        if (r.id !== id) return r;
        const nextUp = body.type === 'up' ? r.upvotes + 1 : r.upvotes;
        const nextDown = body.type === 'down' ? r.downvotes + 1 : r.downvotes;
        return {
          ...r,
          myVote: body.type,
          upvotes: nextUp,
          downvotes: nextDown,
          votes: nextUp - nextDown
        };
      });
      return json(requests.find((r) => r.id === id) || {});
    }

    if (/^\/api\/pedidos\/[^/]+\/votos$/.test(pathname) && method === 'DELETE') {
      const id = pathname.split('/')[3];
      requests = requests.map((r) =>
        r.id === id ? { ...r, myVote: null, upvotes: 2, downvotes: 0, votes: 2 } : r
      );
      return json(requests.find((r) => r.id === id) || {});
    }

    return json({ ok: true });
  });
}

async function loginApp(page) {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.fill('#login-email', MOCK_USER.email);
  await page.fill('#login-password', 'teste123');
  await page.click('#view-login button[type="submit"]');
  await expect(page.locator('#app-flow')).toBeVisible();
}

test.describe('C5 - Priorização', () => {
  test('C5-US-01: Pedir sugestao de prioridade por IA para pedidos pendentes', async ({ page }) => {
    await setupC5Mocks(page);
    await loginApp(page);
    await page.click('#nav-requests-list');
    await expect(page.locator('#btn-ai-suggest')).toBeVisible();
    await page.click('#btn-ai-suggest');
    await expect(page.locator('#ai-suggestion-content')).toContainText('Autenticação MFA');
    await expect(page.locator('#ai-suggestion-content')).toContainText('5/5');
  });

  test('C5-US-02: Votar num pedido pendente na vista de votacao', async ({ page }) => {
    await setupC5Mocks(page);
    await loginApp(page);
    await page.click('#nav-voting');
    await expect(page.locator('#voting-cards-container')).toContainText('Autenticação MFA');
    const upBtn = page.locator('#voting-cards-container button', { hasText: 'Quero' }).first();
    await upBtn.click();
    await expect(upBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(upBtn).toContainText('Quero (3)');
  });
});
