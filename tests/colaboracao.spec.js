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

const MOCK_TEAM = {
  id: 'team-1',
  nome: 'Equipa Core',
  membros: [{ id: 'mem-1', nome: 'João Santos', papel: 'DEVELOPER' }]
};

const INITIAL_NOTIFICATIONS = [
  {
    id: 'notif-1',
    tipo: 'MENCAO',
    mensagem: '@po mencionou-o no pedido #REQ-10.',
    dataHora: '2026-12-12T10:00:00.000Z',
    lida: false
  }
];

const INITIAL_VOTING_REQUEST = {
  id: 'req-10',
  ref: '#REQ-10',
  title: 'Autenticação MFA',
  description: 'Adicionar autenticação em dois fatores.',
  tags: ['Segurança'],
  votes: 1,
  upvotes: 1,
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
};

async function setupC7Mocks(page) {
  let notifications = JSON.parse(JSON.stringify(INITIAL_NOTIFICATIONS));
  let requests = [JSON.parse(JSON.stringify(INITIAL_VOTING_REQUEST))];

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
      return json([MOCK_TEAM]);
    }
    if (pathname === '/api/backlog' && method === 'GET') {
      return json({ items: [], options: { requests: [], teams: [], sprints: [], releases: [] } });
    }
    if (pathname === '/api/backlog/history' && method === 'GET') {
      return json([]);
    }
    if (pathname === '/api/pedidos/etiquetas' && method === 'GET') {
      return json([]);
    }
    if (pathname === '/api/pedidos' && method === 'GET') {
      return json(requests);
    }

    if (pathname === '/api/notificacoes' && method === 'GET') {
      return json(notifications);
    }

    if (/^\/api\/notificacoes\/[^/]+\/lida$/.test(pathname) && method === 'PATCH') {
      const id = pathname.split('/')[3];
      notifications = notifications.map((n) => (n.id === id ? { ...n, lida: true } : n));
      return json({ ok: true });
    }

    if (/^\/api\/pedidos\/[^/]+\/comentarios$/.test(pathname) && method === 'POST') {
      const id = pathname.split('/')[3];
      const body = req.postDataJSON() || {};
      requests = requests.map((r) => {
        if (r.id !== id) return r;
        const comments = [
          ...(r.comments || []),
          { id: 'comment-1', author: MOCK_USER.email, time: 'agora', text: body.text, canEdit: true, canDelete: true }
        ];
        return { ...r, comments };
      });
      return json(requests.find((r) => r.id === id) || {});
    }

    if (/^\/api\/pedidos\/[^/]+\/comentarios\/[^/]+$/.test(pathname) && ['PUT', 'DELETE'].includes(method)) {
      const [, , , id, , commentId] = pathname.split('/');
      const body = req.postDataJSON() || {};
      requests = requests.map((r) => {
        if (r.id !== id) return r;
        const comments = method === 'DELETE'
          ? r.comments.filter((comment) => comment.id !== commentId)
          : r.comments.map((comment) => comment.id === commentId ? { ...comment, text: body.text } : comment);
        return { ...r, comments };
      });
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

test.describe('C7 - Colaboração num Workspace', () => {
  test('C7-US-02: Consultar notificacoes no dashboard e marcar como lida', async ({ page }) => {
    await setupC7Mocks(page);
    await loginApp(page);
    await expect(page.locator('#dashboard-notifications')).toContainText('@po mencionou-o no pedido #REQ-10.');
    await page.locator('#dashboard-notifications button', { hasText: 'Marcar como lida' }).click();
    await expect(page.locator('#dashboard-notifications button', { hasText: 'Marcar como lida' })).toHaveCount(0);
  });

  test('C7-US-01 e C7-US-03: Comentar e mencionar membro num pedido', async ({ page }) => {
    await setupC7Mocks(page);
    await loginApp(page);
    await page.click('#nav-voting');
    await expect(page.locator('#voting-cards-container')).toContainText('Autenticação MFA');
    await page.fill('#comment-input-0', 'Revisto por @João Santos');
    await page.locator('#voting-cards-container button').last().click();
    await expect(page.locator('#voting-cards-container')).toContainText('Revisto por @João Santos');
  });

  test('Autor pode editar e eliminar o seu comentário', async ({ page }) => {
    await setupC7Mocks(page);
    await loginApp(page);
    await page.click('#nav-voting');
    await page.fill('#comment-input-0', 'Comentário inicial');
    await page.locator('#voting-cards-container button').last().click();
    await expect(page.locator('#voting-cards-container')).toContainText('Comentário inicial');

    page.once('dialog', (dialog) => dialog.accept('Comentário atualizado'));
    await page.getByRole('button', { name: 'Editar comentário' }).click();
    await expect(page.locator('#voting-cards-container')).toContainText('Comentário atualizado');

    await page.getByRole('button', { name: 'Eliminar comentário' }).click();
    await page.click('#modal-confirm-btn');
    await expect(page.locator('#voting-cards-container')).not.toContainText('Comentário atualizado');
  });
});
