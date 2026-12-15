const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';
const gestor = { email: 'gestor@nexuseng.pt', role: 'Gestor de Produto' };

test('Backlog: dependências por workspace, edição, reordenação e eliminação', async ({ page }) => {
  let items = [{
    id: '000000000000000000000001',
    title: 'Configurar base de dados',
    description: '',
    state: 'POR_FAZER',
    position: 0,
    associatedRequests: [{
      id: 'request-linked-1',
      title: 'Exportar em PDF',
      description: 'Permitir descarregar os relatórios como ficheiro PDF.'
    }],
    dependencies: [],
    startDate: '',
    endDate: ''
  }];
  let bodyCriado;
  let bodyAtualizado;
  let bodyReordenado;
  let urlEliminado;
  const workspacesConsultados = [];
  let history = [{
    id: 'history-initial',
    date: '2026-12-09T12:30:00.000Z',
    author: { name: 'Ana Ferreira', email: 'ana@nexuseng.pt' },
    action: 'editar',
    content: 'Funcionalidade "Configurar base de dados" criada'
  }];
  const options = {
    requests: [{ id: 'pedido-1', title: 'Relatórios PDF' }],
    teams: [{ id: 'equipa-1', name: 'Equipa 1' }],
    sprints: [{ id: 'sprint-1', name: 'Sprint 1' }],
    releases: [{ id: 'release-1', name: 'Release 1' }]
  };
  const adicionarHistorico = (action, content) => {
    history.unshift({
      id: `history-${history.length + 1}`,
      date: '2026-12-09T13:00:00.000Z',
      author: { name: 'Ana Ferreira', email: 'ana@nexuseng.pt' },
      action,
      content
    });
  };

  await page.addInitScript((user) => {
    localStorage.setItem('nexuseng_token', 'token-de-teste');
    localStorage.setItem('nexuseng_user', JSON.stringify(user));
  }, gestor);
  await page.route('**/api/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ user: gestor })
  }));
  await page.route('**/api/pedidos**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([])
  }));
  await page.route('**/api/workspaces', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{ id: 'workspace-1', nome: 'Workspace 1' }])
  }));
  await page.route('**/api/workspaces/membros', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([])
  }));
  await page.route('**/api/workspaces/*/equipas', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([])
  }));
  await page.route('**/api/backlog**', async route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (method === 'GET') {
      if (url.pathname.endsWith('/history')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(history)
        });
      }
      workspacesConsultados.push(url.searchParams.get('workspaceId'));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items, options })
      });
    }

    if (url.pathname.endsWith('/reorder')) {
      bodyReordenado = route.request().postDataJSON();
      items = bodyReordenado.itemIds.map((id, position) => ({
        ...items.find(item => item.id === id),
        position
      }));
      adicionarHistorico('reordenar', 'Ordem das funcionalidades atualizada');
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items })
      });
    }

    if (method === 'POST') {
      bodyCriado = route.request().postDataJSON();
      adicionarHistorico('criar', `Funcionalidade "${bodyCriado.title}" criada`);
      items.push({
        id: '0123456789abcdef01234567',
        title: bodyCriado.title,
        description: bodyCriado.description,
        state: bodyCriado.state,
        position: 1,
        dependencies: bodyCriado.dependencyIds.map(id => ({ id, title: 'Configurar base de dados' })),
        startDate: bodyCriado.startDate,
        endDate: bodyCriado.endDate
      });
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(items[1])
      });
    }

    if (method === 'DELETE') {
      urlEliminado = url.pathname;
      adicionarHistorico('eliminar', 'Funcionalidade eliminada');
      items = items.filter(item => item.id !== url.pathname.split('/').pop());
      return route.fulfill({ status: 204 });
    }

    bodyAtualizado = route.request().postDataJSON();
    adicionarHistorico('editar', `Funcionalidade atualizada para "${bodyAtualizado.title}"`);
    const index = items.findIndex(item => item.id === url.pathname.split('/').pop());
    items[index] = {
      ...items[index],
      title: bodyAtualizado.title,
      description: bodyAtualizado.description,
      state: bodyAtualizado.state,
      dependencies: bodyAtualizado.dependencyIds.map(id => ({
        id,
        title: items.find(item => item.id === id)?.title || ''
      }))
    };
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(items[index])
    });
  });

  await page.goto(`${BASE_URL}/`);
  await expect(page.locator('#auth-flow')).toBeHidden();
  await page.locator('#nav-backlog').click();
  expect(workspacesConsultados).toContain('workspace-1');
  await expect(page.locator('#backlog-history-body')).toContainText('Ana Ferreira');
  await expect(page.locator('#backlog-history-body')).toContainText('Configurar base de dados');
  await expect(page.locator('#backlog-board')).toContainText('Pedidos associados');
  await expect(page.locator('#backlog-board')).toContainText('Exportar em PDF');
  await expect(page.locator('#backlog-board')).toContainText('Permitir descarregar os relatórios como ficheiro PDF.');
  await page.getByRole('button', { name: 'Adicionar funcionalidade a To Do' }).click();
  await expect(page.locator('#backlog-title')).toBeVisible();
  await page.fill('#backlog-title', 'Exportação de relatórios');
  await page.fill('#backlog-description', 'Exportar relatórios em PDF.');
  await page.selectOption('#backlog-team', 'equipa-1');
  await page.selectOption('#backlog-request', 'pedido-1');
  await page.selectOption('#backlog-sprint', 'sprint-1');
  await page.selectOption('#backlog-release', 'release-1');
  await page.selectOption('#backlog-impact', 'ALTO');
  await page.selectOption('#backlog-effort', 'MEDIO');
  await page.locator('#backlog-dependencies summary').click();
  await page.locator('#backlog-dependencies input[value="000000000000000000000001"]').check();
  await page.fill('#backlog-start-date', '2026-12-10');
  await page.fill('#backlog-end-date', '2026-12-20');
  await page.getByRole('button', { name: /Guardar/ }).click();

  await expect(page.getByRole('button', { name: 'Exportação de relatórios' })).toBeVisible();
  await expect(page.locator('#backlog-history-body')).toContainText('Exportação de relatórios');
  await expect(page.locator('#backlog-title')).toHaveCount(0);
  expect(bodyCriado).toMatchObject({
    title: 'Exportação de relatórios',
    description: 'Exportar relatórios em PDF.',
    state: 'POR_FAZER',
    teamId: 'equipa-1',
    requestId: 'pedido-1',
    sprintId: 'sprint-1',
    releaseId: 'release-1',
    dependencyIds: ['000000000000000000000001'],
    impact: 'ALTO',
    effort: 'MEDIO',
    startDate: '2026-12-10',
    endDate: '2026-12-20'
  });

  await page.getByRole('button', { name: 'Exportação de relatórios' }).click();
  await page.fill('#backlog-title', 'Exportação PDF e CSV');
  await page.fill('#backlog-end-date', '2026-12-22');
  await page.getByRole('button', { name: /Guardar/ }).click();

  await expect(page.getByRole('button', { name: 'Exportação PDF e CSV' })).toBeVisible();
  expect(bodyAtualizado).toMatchObject({
    title: 'Exportação PDF e CSV',
    endDate: '2026-12-22'
  });

  await page.getByRole('button', { name: 'Exportação PDF e CSV' })
    .dragTo(page.getByRole('button', { name: 'Configurar base de dados' }));
  await expect(page.locator('#backlog-board button[draggable="true"]')).toHaveText([
    'Exportação PDF e CSV',
    'Configurar base de dados'
  ]);
  expect(bodyReordenado.itemIds).toEqual([
    '0123456789abcdef01234567',
    '000000000000000000000001'
  ]);

  await page.getByRole('button', { name: 'Exportação PDF e CSV' }).click();
  await page.selectOption('#backlog-state', 'EM_PROGRESSO');
  await page.getByRole('button', { name: /Guardar/ }).click();
  expect(bodyAtualizado.state).toBe('EM_PROGRESSO');
  await expect(page.locator('#backlog-board > div').nth(0))
    .not.toContainText('Exportação PDF e CSV');
  await expect(page.locator('#backlog-board > div').nth(1))
    .toContainText('Exportação PDF e CSV');

  await page.getByRole('button', { name: 'Exportação PDF e CSV' }).click();
  await expect(page.locator('#backlog-title')).toBeVisible();
  await page.getByRole('button', { name: 'Recolher detalhes de Exportação PDF e CSV' }).click();
  await expect(page.locator('#backlog-title')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Exportação PDF e CSV' })).toBeVisible();
  await page.getByRole('button', { name: 'Exportação PDF e CSV' }).click();
  await page.locator('#backlog-dependencies summary').click();
  await expect(page.locator('#backlog-dependencies input[name="dependencyIds"]')).toHaveCount(2);
  await expect(page.locator('#backlog-dependencies input[value="0123456789abcdef01234567"]')).toBeDisabled();
  await page.getByRole('button', { name: /Eliminar/ }).click();
  await expect(page.locator('#generic-modal')).toBeVisible();
  await page.locator('#modal-actions button.btn-outline').click();
  await expect(page.locator('#generic-modal')).toBeHidden();
  await expect(page.locator('#backlog-title')).toHaveValue('Exportação PDF e CSV');
  await page.getByRole('button', { name: /Eliminar/ }).click();
  await page.locator('#modal-confirm-btn').click();
  await expect(page.getByRole('button', { name: 'Exportação PDF e CSV' })).toHaveCount(0);
  expect(urlEliminado).toBe('/api/backlog/0123456789abcdef01234567');
});
