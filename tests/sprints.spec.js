const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';
const workspaceId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const sprintId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const featureId = 'cccccccccccccccccccccccc';
const standaloneStoryId = 'dddddddddddddddddddddddd';
const linkedStoryId = 'ffffffffffffffffffffffff';
const user = { email: 'gestor@nexuseng.pt', role: 'Gestor de Produto' };

async function prepareSprintPage(page, role = user.role) {
  const currentUser = { ...user, role };
  let sprints = [];
  let feature = {
    id: featureId,
    title: 'Exportar relatórios',
    description: 'Permitir exportar relatórios.',
    state: 'POR_FAZER',
    request: { id: 'eeeeeeeeeeeeeeeeeeeeeeee', title: 'Exportação de relatórios', description: 'O utilizador precisa de exportar relatórios em PDF.' },
    stories: []
  };
  let featureAssigned = role === 'Developer';
  const stories = [];
  if (role === 'Developer') {
    sprints.push({
      id: sprintId,
      name: 'Sprint existente',
      startDate: '2026-12-10',
      endDate: '2026-12-24',
      state: 'EM_CURSO'
    });
  }
  const sprintCalls = [];
  const storyCalls = [];
  const implementationCalls = [];
  const implementationEditCalls = [];
  const implementationDeleteCalls = [];
  const criterionDeleteCalls = [];
  const storyDeleteCalls = [];

  await page.addInitScript((current) => {
    localStorage.setItem('nexuseng_token', 'token-de-teste');
    localStorage.setItem('nexuseng_user', JSON.stringify(current));
  }, currentUser);
  await page.route('**/api/auth/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ user: currentUser })
  }));
  await page.route('**/api/pedidos**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([])
  }));
  await page.route('**/api/workspaces', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{ id: workspaceId, nome: 'Workspace Sprint' }])
  }));
  await page.route('**/api/workspaces/membros', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([])
  }));
  await page.route(`**/api/workspaces/${workspaceId}/equipas`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([])
  }));
  await page.route('**/api/backlog**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/history')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [{
          id: featureId,
          title: feature.title,
          description: feature.description,
          state: 'POR_FAZER',
          position: 0,
          dependencies: [],
          startDate: '',
          endDate: ''
        }],
        options: { requests: [], teams: [], sprints: [], releases: [] }
      })
    });
  });
  await page.route('**/api/sprints**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const sprint = sprints.find(item => path.includes(item.id));
    sprintCalls.push({ method, path, body: method !== 'GET' && method !== 'DELETE' ? request.postDataJSON() : null });

    if (path === '/api/sprints/user-stories' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: stories,
          features: [{ id: featureId, title: feature.title, hasRequest: true }]
        })
      });
    }
    if (path === '/api/sprints/user-stories' && method === 'POST') {
      const body = request.postDataJSON();
      const story = {
        id: stories.length ? linkedStoryId : standaloneStoryId,
        text: body.text,
        featureId: body.featureId || '',
        featureTitle: body.featureId ? feature.title : '',
        criteria: body.criteria.map((description, index) => ({ id: `criterion-${index}`, description, predefined: true })),
        implementations: []
      };
      stories.push(story);
      storyCalls.push({ method, ...body });
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(story) });
    }
    if (path === '/api/sprints/user-stories/criterios/sugestoes' && method === 'POST') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ suggestions: ['Given um pedido\nWhen crio a história\nThen posso guardar critérios válidos'] })
      });
    }
    if (path === '/api/sprints/user-stories/sugestoes' && method === 'POST') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ suggestions: ['Como utilizador, quero exportar um relatório em PDF, para o partilhar facilmente.'] })
      });
    }
    if (path.startsWith('/api/sprints/user-stories/') && path.endsWith('/implementations') && method === 'POST') {
      const id = path.split('/').slice(-2)[0];
      const story = stories.find(item => item.id === id);
      const body = request.postDataJSON();
      implementationCalls.push(body);
      const implementation = { id: 'implementation-id', ...body, state: 'CONCLUIDA' };
      story.implementations.push(implementation);
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(implementation) });
    }
    if (path.startsWith('/api/sprints/user-stories/') && path.includes('/implementations/') && method === 'PUT') {
      const [storyId, , implementationId] = path.split('/').slice(-3);
      const story = stories.find(item => item.id === storyId);
      const implementation = story.implementations.find(item => item.id === implementationId);
      const body = request.postDataJSON();
      implementation.url = body.url;
      implementationEditCalls.push(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(implementation) });
    }
    if (path.startsWith('/api/sprints/user-stories/') && path.includes('/implementations/') && method === 'DELETE') {
      const [storyId, , implementationId] = path.split('/').slice(-3);
      const story = stories.find(item => item.id === storyId);
      story.implementations = story.implementations.filter(item => item.id !== implementationId);
      implementationDeleteCalls.push(path);
      return route.fulfill({ status: 204 });
    }
    if (path.startsWith('/api/sprints/user-stories/') && path.includes('/criteria/') && method === 'DELETE') {
      const [storyId, , criterionId] = path.split('/').slice(-3);
      const story = stories.find(item => item.id === storyId);
      story.criteria = story.criteria.filter(item => item.id !== criterionId);
      criterionDeleteCalls.push(path);
      return route.fulfill({ status: 204 });
    }
    if (path.startsWith('/api/sprints/user-stories/') && method === 'DELETE') {
      const id = path.split('/').pop();
      const index = stories.findIndex(item => item.id === id);
      if (index >= 0) stories.splice(index, 1);
      storyDeleteCalls.push(path);
      return route.fulfill({ status: 204 });
    }
    if (path.startsWith('/api/sprints/user-stories/') && method === 'PUT') {
      const id = path.split('/').pop();
      const story = stories.find(item => item.id === id);
      const body = request.postDataJSON();
      Object.assign(story, {
        text: body.text,
        featureId: body.featureId || '',
        featureTitle: body.featureId ? feature.title : '',
        criteria: body.criteria.map((description, index) => ({ id: `criterion-${index}`, description, predefined: true }))
      });
      storyCalls.push({ method, ...body });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(story) });
    }

    if (path === '/api/sprints' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sprints,
          availableFeatures: featureAssigned ? [] : [{ id: featureId, title: feature.title }]
        })
      });
    }
    if (path === '/api/sprints' && method === 'POST') {
      const body = request.postDataJSON();
      const created = { id: sprintId, ...body };
      sprints.push(created);
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(created) });
    }
    if (sprint && path === `/api/sprints/${sprintId}` && method === 'PUT') {
      Object.assign(sprint, request.postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sprint) });
    }
    if (sprint && path === `/api/sprints/${sprintId}` && method === 'DELETE') {
      sprints = sprints.filter(item => item.id !== sprintId);
      featureAssigned = false;
      return route.fulfill({ status: 204 });
    }
    if (sprint && path.endsWith('/items') && method === 'POST') {
      featureAssigned = true;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: featureId, title: feature.title }) });
    }
    if (sprint && path.endsWith('/board') && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sprint,
          items: featureAssigned ? [{ ...feature, stories: stories.filter(story => story.featureId === featureId) }] : [],
          availableFeatures: featureAssigned ? [] : [{ id: featureId, title: feature.title }]
        })
      });
    }
    if (sprint && path.endsWith('/rastreabilidade') && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(featureAssigned ? [{
          request: feature.request.title,
          feature: feature.title,
          story: stories.find(story => story.featureId === featureId)?.text || 'Sem User Story associada',
          implementations: stories.find(story => story.featureId === featureId)?.implementations || []
        }] : [])
      });
    }
    if (sprint && path.endsWith('/estado') && method === 'PUT') {
      feature.state = request.postDataJSON().state;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: featureId, state: feature.state }) });
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: `Unexpected ${method} ${path}` }) });
  });

  await page.goto(`${BASE_URL}/`);
  await expect(page.locator('#auth-flow')).toBeHidden();
  await page.locator('#nav-sprints').click();
  return {
    sprintCalls,
    storyCalls,
    implementationCalls,
    implementationEditCalls,
    implementationDeleteCalls,
    criterionDeleteCalls,
    storyDeleteCalls
  };
}

test('Board de Sprints: gerir sprints, estado, User Stories, critérios e rastreabilidade', async ({ page }) => {
  const {
    sprintCalls,
    storyCalls,
    implementationCalls,
    implementationEditCalls,
    implementationDeleteCalls,
    criterionDeleteCalls,
    storyDeleteCalls
  } = await prepareSprintPage(page);
  await expect(page.getByRole('heading', { name: 'User Stories e Critérios de Aceitação' })).toBeVisible();
  await expect(page.locator('#sprint-select')).toHaveValue('');
  await page.getByRole('button', { name: 'Nova User Story' }).click();
  await page.fill('#sprint-story-text', 'Como utilizador, quero guardar uma história, para documentar uma necessidade.');
  await page.getByRole('button', { name: 'Gerar critérios' }).click();
  await expect(page.locator('#sprint-story-criteria')).toHaveValue(/Given um pedido/);
  await page.getByRole('button', { name: 'Guardar User Story' }).click();
  await expect(page.locator('#workspace-user-stories')).toContainText('Sem funcionalidade associada');
  expect(storyCalls[0]).toMatchObject({ featureId: '', criteria: ['Given um pedido\nWhen crio a história\nThen posso guardar critérios válidos'] });

  await expect(page.locator('#sprint-create-btn')).toBeVisible();
  await page.locator('#sprint-create-btn').click();
  await expect(page.locator('#sprint-modal')).toBeVisible();
  await page.fill('#sprint-name', 'Sprint 1');
  await page.fill('#sprint-start-date', '2026-12-10');
  await page.fill('#sprint-end-date', '2026-12-24');
  await page.selectOption('#sprint-state', 'EM_CURSO');
  await page.getByRole('button', { name: 'Guardar sprint' }).click();
  await expect(page.locator('#sprint-select')).toHaveValue(sprintId);
  expect(sprintCalls.find(call => call.method === 'POST' && call.path === '/api/sprints').body).toMatchObject({
    name: 'Sprint 1',
    state: 'EM_CURSO'
  });

  await page.locator('#sprint-edit-btn').click();
  await page.fill('#sprint-name', 'Sprint 1 - edição');
  await page.getByRole('button', { name: 'Guardar sprint' }).click();
  await expect(page.locator('#sprint-select')).toContainText('Sprint 1 - edição');
  expect(sprintCalls.some(call => call.method === 'PUT' && call.body.name === 'Sprint 1 - edição')).toBeTruthy();

  await page.selectOption('#sprint-feature-select', featureId);
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await expect(page.locator('#sprint-board')).toContainText('Exportar relatórios');
  await page.selectOption(`#sprint-state-${featureId}`, 'EM_TESTES');
  await expect(page.locator('#sprint-board > div').nth(2)).toContainText('Exportar relatórios');
  expect(sprintCalls.some(call => call.method === 'PUT' && call.path.endsWith('/estado') && call.body.state === 'EM_TESTES')).toBeTruthy();

  await page.getByRole('button', { name: '+ User Story' }).click();
  await page.getByRole('button', { name: 'Gerar User Story' }).click();
  await expect(page.locator('#sprint-story-text')).toHaveValue(/Como utilizador/);
  await page.getByRole('button', { name: 'Guardar User Story' }).click();
  await expect(page.locator('#sprint-board')).toContainText('Como utilizador, quero exportar');
  expect(storyCalls[1].text).toContain('Como utilizador');
  expect(storyCalls[1].featureId).toBe(featureId);

  const linkedStoryCard = page.locator('#workspace-user-stories article')
    .filter({ has: page.locator(`#workspace-story-text-${linkedStoryId}`) });
  await page.fill(`#workspace-story-criteria-${linkedStoryId}`, 'Given que tenho um relatório\nWhen escolho exportar em PDF\nThen recebo um ficheiro PDF');
  await linkedStoryCard.getByRole('button', { name: 'Guardar história e critérios' }).click();
  await expect(linkedStoryCard).toContainText('1 critérios');
  expect(storyCalls[2].criteria).toEqual(['Given que tenho um relatório\nWhen escolho exportar em PDF\nThen recebo um ficheiro PDF']);
  await linkedStoryCard.getByRole('button', { name: 'Eliminar critério 1' }).click();
  await page.locator('#modal-confirm-btn').click();
  await expect(linkedStoryCard).toContainText('0 critérios');
  expect(criterionDeleteCalls[0]).toContain('/criteria/criterion-0');

  await linkedStoryCard.locator('input[name="url"]').fill('https://github.com/acme/repo/commit/abc123');
  await linkedStoryCard.getByRole('button', { name: 'Associar URL' }).click();
  await expect(page.locator('#sprint-traceability-body')).toContainText('https://github.com/acme/repo/commit/abc123');
  await expect(page.locator('#sprint-traceability-body')).toContainText('Exportação de relatórios');
  expect(implementationCalls[0]).toEqual({ url: 'https://github.com/acme/repo/commit/abc123' });
  await linkedStoryCard.locator('#workspace-story-implementation-implementation-id').fill('https://github.com/acme/repo/commit/updated');
  await linkedStoryCard.getByRole('button', { name: 'Guardar URL' }).click();
  await expect(page.locator('#sprint-traceability-body')).toContainText('https://github.com/acme/repo/commit/updated');
  expect(implementationEditCalls[0]).toEqual({ url: 'https://github.com/acme/repo/commit/updated' });
  await linkedStoryCard.getByRole('button', { name: 'Eliminar URL' }).click();
  await expect(page.locator('#generic-modal')).toBeVisible();
  await page.locator('#modal-confirm-btn').click();
  await expect(linkedStoryCard).toContainText('Sem implementação associada.');
  await expect(page.locator('#sprint-traceability-body')).toContainText('Sem implementação');
  expect(implementationDeleteCalls[0]).toContain('/implementations/implementation-id');

  const standaloneStoryCard = page.locator('#workspace-user-stories article')
    .filter({ has: page.locator(`#workspace-story-text-${standaloneStoryId}`) });
  await standaloneStoryCard.getByRole('button', { name: 'Eliminar User Story' }).click();
  await page.locator('#modal-confirm-btn').click();
  await expect(standaloneStoryCard).toHaveCount(0);
  expect(storyDeleteCalls[0]).toContain(`/user-stories/${standaloneStoryId}`);

  const historyScroll = await page.locator('#backlog-history-body').evaluate(body => body.closest('.max-h-80') !== null);
  expect(historyScroll).toBeTruthy();

  await page.locator('#sprint-delete-btn').click();
  await page.locator('#modal-confirm-btn').click();
  await expect(page.locator('#sprint-select')).toHaveValue('');
  await expect(page.locator('#sprint-board')).toContainText('Ainda não existem sprints');
  expect(sprintCalls.some(call => call.method === 'DELETE' && call.path === `/api/sprints/${sprintId}`)).toBeTruthy();
});

test('Developer pode atualizar o estado, mas não gerir sprints', async ({ page }) => {
  const { sprintCalls } = await prepareSprintPage(page, 'Developer');
  await expect(page.locator('#sprint-create-btn')).toBeHidden();
  await expect(page.locator(`#sprint-state-${featureId}`)).toBeVisible();
  await page.selectOption(`#sprint-state-${featureId}`, 'EM_DESENVOLVIMENTO');
  await expect(page.locator('#sprint-board > div').nth(1)).toContainText('Exportar relatórios');
  expect(sprintCalls.some(call => call.method === 'PUT' && call.path.endsWith('/estado'))).toBeTruthy();
});
