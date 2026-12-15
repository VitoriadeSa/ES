const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';
const GESTOR = { id: 'manager-1', email: 'gestor@nexuseng.pt', role: 'Gestor de Produto' };
const WORKSPACE_ID = '000000000000000000000001';
const FEATURE_ID = '000000000000000000000002';

test('Roadmap: criar, editar e eliminar release com funcionalidades', async ({ page }) => {
  const monthStart = new Date();
  monthStart.setUTCMonth(monthStart.getUTCMonth() + 1, 1);
  const startDate = monthStart.toISOString().slice(0, 10);
  const targetDate = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth(), 15))
    .toISOString().slice(0, 10);

  const features = [{
    id: FEATURE_ID,
    title: 'Exportar relatórios',
    state: 'POR_FAZER',
    releaseId: '',
    startDate: '',
    endDate: ''
  }];

  let releases = [];
  let dadosCriados;
  let dadosAtualizados;
  let pedidosDeMetricas = 0;

  await page.addInitScript((user) => {
    localStorage.setItem('nexuseng_token', 'token-de-teste');
    localStorage.setItem('nexuseng_user', JSON.stringify(user));
  }, GESTOR);

  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();

    const json = (body, status = 200) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body)
    });

    if (pathname === '/api/auth/me') return json({ user: GESTOR });
    if (pathname === '/api/pedidos') return json([]);
    if (pathname === '/api/notificacoes') return json([]);
    if (pathname === '/api/workspaces') return json([{ id: WORKSPACE_ID, nome: 'Workspace C8' }]);
    if (pathname === '/api/workspaces/membros') return json([]);
    if (/^\/api\/workspaces\/[^/]+\/equipas$/.test(pathname)) return json([]);
    if (pathname === '/api/backlog/history') return json([]);
    if (pathname === '/api/backlog') {
      return json({ items: features, options: { requests: [], teams: [], sprints: [], releases: [] } });
    }
    if (pathname === '/api/metrics') {
      pedidosDeMetricas += 1;
      return json({
        requests: { submitted: 0, approved: 0, rejected: 0 },
        leadTime: { averageDays: null, completedItems: 0 },
        cycleTime: { averageDays: null, completedItems: 0 },
        workload: { plannedItems: 0, unscheduledAssignedItems: 0, teams: [] },
        roadmap: { progressPercent: null, completedFeatures: 0, totalFeatures: 0, releases: [] }
      });
    }

    if (pathname === '/api/releases' && method === 'GET') return json(releases);

    if (pathname === '/api/releases' && method === 'POST') {
      dadosCriados = request.postDataJSON();
      const newRelease = {
        id: 'release-c8',
        name: dadosCriados.name,
        description: dadosCriados.description,
        startDate: dadosCriados.startDate,
        targetDate: dadosCriados.targetDate,
        state: dadosCriados.state,
        features: (dadosCriados.featureIds || []).includes(FEATURE_ID)
          ? [{ id: FEATURE_ID, title: 'Exportar relatórios', startDate: '', endDate: '', state: 'POR_FAZER' }]
          : []
      };
      releases = [newRelease];
      return json(newRelease, 201);
    }

    if (pathname === '/api/releases/release-c8' && method === 'PUT') {
      dadosAtualizados = request.postDataJSON();
      releases = [{
        ...releases[0],
        name: dadosAtualizados.name,
        description: dadosAtualizados.description,
        startDate: dadosAtualizados.startDate,
        targetDate: dadosAtualizados.targetDate,
        state: dadosAtualizados.state
      }];
      return json(releases[0]);
    }

    if (pathname === '/api/releases/release-c8' && method === 'DELETE') {
      releases = [];
      return route.fulfill({ status: 204 });
    }

    return json({});
  });

  await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#auth-flow')).toBeHidden();
  await expect(page.locator('#app-flow')).toBeVisible();

  await page.locator('#nav-roadmap').click();
  await expect(page.locator('#page-roadmap')).toBeVisible();
  await expect(page.locator('#release-list')).toContainText('Ainda não existem releases');

  let metricasAntesDaAlteracao = pedidosDeMetricas;
  await page.getByRole('button', { name: 'Nova Release' }).click();
  await expect(page.locator('#release-form-container')).toBeVisible();
  await page.fill('#release-name', 'Release C8');
  await page.fill('#release-description', 'Entrega das exportações.');
  await page.locator('#release-feature-options input[name="releaseFeatureIds"]').check();
  await page.fill('#release-start', startDate);
  await page.fill('#release-end', targetDate);
  await page.getByRole('button', { name: 'Guardar Release' }).click();

  await expect.poll(() => pedidosDeMetricas).toBeGreaterThan(metricasAntesDaAlteracao);
  await expect(page.locator('#release-list')).toContainText('Release C8');
  await expect(page.locator('#release-list')).toContainText('Exportar relatórios');
  await expect(page.locator('#roadmap-timeline')).toContainText('Release C8');
  await expect(page.locator('#roadmap-timeline')).toContainText('Exportar relatórios');

  expect(dadosCriados).toMatchObject({
    name: 'Release C8',
    description: 'Entrega das exportações.',
    startDate,
    targetDate,
    state: 'PLANEADA',
    featureIds: [FEATURE_ID]
  });

  await page.getByRole('button', { name: 'Editar Release C8' }).click();
  await expect(page.locator('#release-form-container')).toBeVisible();
  await expect(page.locator('#release-feature-options input[name="releaseFeatureIds"]')).toBeChecked();
  await page.selectOption('#release-status', 'LANCADA');
  metricasAntesDaAlteracao = pedidosDeMetricas;
  await page.getByRole('button', { name: 'Guardar Release' }).click();

  await expect.poll(() => pedidosDeMetricas).toBeGreaterThan(metricasAntesDaAlteracao);
  await expect(page.locator('#release-list')).toContainText('Lançada');
  expect(dadosAtualizados.state).toBe('LANCADA');

  await page.getByRole('button', { name: 'Eliminar Release C8' }).click();
  await expect(page.locator('#modal-confirm-btn')).toBeVisible();
  metricasAntesDaAlteracao = pedidosDeMetricas;
  await page.locator('#modal-confirm-btn').click();

  await expect.poll(() => pedidosDeMetricas).toBeGreaterThan(metricasAntesDaAlteracao);
  await expect(page.locator('#release-list')).toContainText('Ainda não existem releases');
  await expect(page.locator('#roadmap-timeline')).toContainText('Não existem releases');
});
