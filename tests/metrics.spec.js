const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';
const GESTOR = { id: 'manager-1', email: 'gestor@nexuseng.pt', role: 'Gestor de Produto' };
const WORKSPACE_ID = '000000000000000000000001';

test('Métricas: filtrar por período e apresentar indicadores do workspace', async ({ page }) => {
  const periodosConsultados = [];
  const metrics = {
    requests: { submitted: 6, approved: 2, rejected: 1 },
    leadTime: { averageDays: 4.5, completedItems: 2 },
    cycleTime: { averageDays: 2.3, completedItems: 3 },
    workload: {
      plannedItems: 5,
      unscheduledAssignedItems: 1,
      teams: [{ teamId: 'team-1', name: 'Equipa Alpha', items: 5 }]
    },
    roadmap: {
      progressPercent: 50,
      completedFeatures: 2,
      totalFeatures: 4,
      releases: [{ id: 'release-1', name: 'Release 1', features: 4, completed: 2 }]
    }
  };

  await page.addInitScript((user) => {
    localStorage.setItem('nexuseng_token', 'token-de-teste');
    localStorage.setItem('nexuseng_user', JSON.stringify(user));
  }, GESTOR);

  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;
    const method = route.request().method();

    const json = (body, status = 200) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body)
    });

    if (url.pathname === '/api/auth/me') return json({ user: GESTOR });
    if (url.pathname === '/api/pedidos' || url.pathname === '/api/notificacoes') return json([]);
    if (url.pathname === '/api/workspaces') return json([{ id: WORKSPACE_ID, nome: 'Workspace C9' }]);
    if (url.pathname === '/api/workspaces/membros') return json([]);
    if (/^\/api\/workspaces\/[^/]+\/equipas$/.test(pathname)) return json([]);
    if (url.pathname === '/api/backlog/history') return json([]);
    if (url.pathname === '/api/backlog') {
      return json({ items: [], options: { requests: [], teams: [], sprints: [], releases: [] } });
    }
    if (url.pathname === '/api/releases' && method === 'GET') return json([]);
    if (url.pathname === '/api/metrics') {
      periodosConsultados.push(url.searchParams.get('period'));
      return json(metrics);
    }

    return json({});
  });

  await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#auth-flow')).toBeHidden();
  await expect(page.locator('#app-flow')).toBeVisible();

  await page.locator('#nav-roadmap').click();
  await expect(page.locator('#page-roadmap')).toBeVisible();

  await expect(page.locator('#metric-submitted')).toHaveText('6');
  await expect(page.locator('#metric-approved')).toHaveText('2');
  await expect(page.locator('#metric-rejected')).toHaveText('1');
  await expect(page.locator('#metric-lead-time')).toHaveText('4.5 dias');
  await expect(page.locator('#metric-cycle-time')).toHaveText('2.3 dias');
  await expect(page.locator('#metric-workload')).toHaveText('5');
  await expect(page.locator('#metric-roadmap-progress')).toHaveText('50%');
  await expect(page.locator('#metric-release-features')).toHaveText('4');
  await expect(page.locator('#metric-team-breakdown')).toContainText('Equipa Alpha');

  await page.selectOption('#metrics-period', '90d');
  await expect.poll(() => periodosConsultados.includes('90d')).toBe(true);
  await expect(page.locator('#metrics-period-label')).toContainText('Últimos 90 dias');
});
