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

const MOCK_MEMBERS = [
  { id: 'user-po-1', nome: 'Tiago Cabral', email: 'po@nexuseng.pt', papel: 'Gestor de Produto' }
];

const MOCK_SPRINTS = [
  {
    id: 'sprint-1',
    name: 'Sprint 1',
    startDate: '2026-12-01',
    endDate: '2026-12-15',
    state: 'EM_CURSO'
  }
];

const MOCK_AVAILABLE_FEATURES = [
  { id: 'feat-2', title: 'Exportação CSV', hasRequest: false }
];

const INITIAL_SPRINT_ITEMS = [
  {
    id: 'feat-1',
    title: 'Autenticação SSO',
    description: 'Login corporativo via SAML/OIDC',
    state: 'POR_FAZER',
    implementationUrl: '',
    request: { id: 'req-1', title: 'Permitir acesso SSO empresarial' },
    stories: [
      {
        id: 'story-1',
        text: 'Como utilizador, quero autenticar-me com SSO, para aceder com segurança.',
        featureId: 'feat-1',
        featureTitle: 'Autenticação SSO',
        criteria: [
          { id: 'crit-1', description: 'Dado que estou no login\nQuando clico em SSO\nEntão sou redirecionado ao provedor' }
        ],
        implementations: [
          { id: 'impl-1', url: 'https://github.com/nexuseng/app/pull/101' }
        ]
      }
    ]
  }
];

const INITIAL_STORIES = INITIAL_SPRINT_ITEMS[0].stories;

const INITIAL_TRACEABILITY = [
  {
    request: 'Permitir acesso SSO empresarial',
    feature: 'Autenticação SSO',
    story: 'Como utilizador, quero autenticar-me com SSO, para aceder com segurança.',
    implementations: [{ id: 'impl-1', url: 'https://github.com/nexuseng/app/pull/101' }]
  }
];

async function setupC6Mocks(page, user = MOCK_USER) {
  let sprintItems = JSON.parse(JSON.stringify(INITIAL_SPRINT_ITEMS));
  let backlogItems = [
    { id: 'feat-1', title: 'Autenticação SSO', description: 'Login corporativo via SAML/OIDC', state: 'POR_FAZER', position: 0 },
    { id: 'feat-2', title: 'Exportação CSV', state: 'POR_FAZER', position: 1 }
  ];
  let availableFeatures = JSON.parse(JSON.stringify(MOCK_AVAILABLE_FEATURES));
  let stories = JSON.parse(JSON.stringify(INITIAL_STORIES));
  let traceability = JSON.parse(JSON.stringify(INITIAL_TRACEABILITY));
  let personas = [
    { id: 'persona-1', name: 'Utilizador frequente', description: 'Usa a plataforma todos os dias.' }
  ];
  const implementationCalls = [];

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();

    const fulfillJson = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data)
      });

    if (pathname === '/api/auth/login' && method === 'POST') {
      return fulfillJson({ token: 'mock-jwt-token', user });
    }
    if (pathname === '/api/auth/me' && method === 'GET') {
      return fulfillJson({ user });
    }
    if (pathname === '/api/pedidos' && method === 'GET') {
      return fulfillJson([]);
    }
    if (pathname === '/api/workspaces' && method === 'GET') {
      return fulfillJson(MOCK_WORKSPACES);
    }
    if (pathname === '/api/workspaces/membros' && method === 'GET') {
      return fulfillJson(MOCK_MEMBERS);
    }
    if (/^\/api\/workspaces\/[^/]+\/equipas$/.test(pathname) && method === 'GET') {
      return fulfillJson([]);
    }
    if (pathname === '/api/backlog' && method === 'GET') {
      return fulfillJson({
        items: backlogItems,
        options: { requests: [], teams: [], sprints: MOCK_SPRINTS, releases: [] }
      });
    }
    if (pathname === '/api/backlog/history' && method === 'GET') {
      return fulfillJson([]);
    }

    if (pathname === '/api/sprints' && method === 'GET') {
      return fulfillJson({ sprints: MOCK_SPRINTS, availableFeatures });
    }

    if (/^\/api\/sprints\/[^/]+\/board$/.test(pathname) && method === 'GET') {
      return fulfillJson({ items: sprintItems, availableFeatures });
    }
    if (pathname === '/api/sprints/personas' && method === 'GET') {
      return fulfillJson(personas);
    }
    if (pathname === '/api/sprints/personas' && method === 'POST') {
      const body = request.postDataJSON() || {};
      const persona = { id: `persona-${personas.length + 1}`, name: body.name, description: body.description };
      personas = [...personas, persona];
      return fulfillJson(persona, 201);
    }
    if (/^\/api\/sprints\/personas\/[^/]+$/.test(pathname) && method === 'PUT') {
      const personaId = pathname.split('/').pop();
      const body = request.postDataJSON() || {};
      personas = personas.map(persona =>
        persona.id === personaId ? { ...persona, name: body.name, description: body.description } : persona
      );
      return fulfillJson(personas.find(persona => persona.id === personaId) || {});
    }
    if (/^\/api\/sprints\/personas\/[^/]+$/.test(pathname) && method === 'DELETE') {
      const personaId = pathname.split('/').pop();
      personas = personas.filter(persona => persona.id !== personaId);
      return route.fulfill({ status: 204 });
    }

    if (/^\/api\/sprints\/[^/]+\/items\/[^/]+\/implementation$/.test(pathname) && method === 'PUT') {
      const featureId = pathname.split('/')[5];
      const body = request.postDataJSON() || {};
      implementationCalls.push({ method, pathname, body });
      sprintItems = sprintItems.map((item) =>
        item.id === featureId ? { ...item, implementationUrl: body.url } : item
      );
      return fulfillJson({ id: featureId, url: body.url });
    }

    if (/^\/api\/sprints\/[^/]+\/items\/[^/]+\/implementation$/.test(pathname) && method === 'DELETE') {
      const featureId = pathname.split('/')[5];
      sprintItems = sprintItems.map((item) =>
        item.id === featureId ? { ...item, implementationUrl: '' } : item
      );
      return route.fulfill({ status: 204 });
    }

    if (/^\/api\/sprints\/[^/]+\/rastreabilidade$/.test(pathname) && method === 'GET') {
      return fulfillJson(traceability);
    }

    if (/^\/api\/sprints\/[^/]+\/items\/[^/]+\/estado$/.test(pathname) && method === 'PUT') {
      const parts = pathname.split('/');
      const featureId = parts[5];
      const body = request.postDataJSON() || {};
      const estadoBacklog = {
        POR_FAZER: 'POR_FAZER',
        EM_DESENVOLVIMENTO: 'EM_PROGRESSO',
        EM_TESTES: 'EM_PROGRESSO',
        CONCLUIDO: 'FEITO'
      }[body.state];
      sprintItems = sprintItems.map((item) =>
        item.id === featureId ? { ...item, state: body.state } : item
      );
      backlogItems = backlogItems.map((item) =>
        item.id === featureId ? { ...item, state: estadoBacklog } : item
      );
      const updated = sprintItems.find((item) => item.id === featureId);
      return fulfillJson(updated || {});
    }

    if (pathname === '/api/sprints/user-stories' && method === 'GET') {
      return fulfillJson({
        items: stories,
        features: [
          { id: 'feat-1', title: 'Autenticação SSO', hasRequest: true },
          { id: 'feat-2', title: 'Exportação CSV', hasRequest: false }
        ]
      });
    }

    if (pathname === '/api/sprints/user-stories/sugestoes' && method === 'POST') {
      return fulfillJson({
        suggestions: [
          'Como gestor de produto, quero gerar histórias automaticamente a partir do pedido, para acelerar o refinamento.'
        ]
      });
    }

    if (pathname === '/api/sprints/user-stories' && method === 'POST') {
      const body = request.postDataJSON() || {};
      const linkedFeature = sprintItems.find((f) => f.id === body.featureId);
      const newStory = {
        id: `story-${Date.now()}`,
        text: body.text,
        featureId: body.featureId || '',
        featureTitle: linkedFeature ? linkedFeature.title : '',
        criteria: (body.criteria || []).map((desc, idx) => ({
          id: `crit-${Date.now()}-${idx}`,
          description: desc
        })),
        implementations: []
      };
      stories = [...stories, newStory];
      if (linkedFeature) {
        linkedFeature.stories = [...(linkedFeature.stories || []), newStory];
        traceability = [
          ...traceability,
          {
            request: linkedFeature.request?.title || 'Sem pedido associado',
            feature: linkedFeature.title,
            story: newStory.text,
            implementations: []
          }
        ];
      }
      return fulfillJson(newStory, 201);
    }

    if (/^\/api\/sprints\/user-stories\/[^/]+$/.test(pathname) && method === 'PUT') {
      const storyId = pathname.split('/').pop();
      const body = request.postDataJSON() || {};
      stories = stories.map((s) =>
        s.id === storyId
          ? {
              ...s,
              text: body.text ?? s.text,
              featureId: body.featureId ?? s.featureId,
              criteria: Array.isArray(body.criteria)
                ? body.criteria.map((desc, idx) => ({
                    id: s.criteria[idx]?.id || `crit-${Date.now()}-${idx}`,
                    description: desc
                  }))
                : s.criteria
            }
          : s
      );
      const updated = stories.find((s) => s.id === storyId);
      return fulfillJson(updated || {});
    }

    if (/^\/api\/sprints\/user-stories\/[^/]+\/implementations$/.test(pathname) && method === 'POST') {
      const parts = pathname.split('/');
      const storyId = parts[4];
      const body = request.postDataJSON() || {};
      const newImpl = { id: `impl-${Date.now()}`, url: body.url };
      stories = stories.map((s) =>
        s.id === storyId
          ? { ...s, implementations: [...(s.implementations || []), newImpl] }
          : s
      );
      return fulfillJson(newImpl, 201);
    }

    return fulfillJson({ ok: true });
  });
  return { implementationCalls };
}

async function loginAndOpenSprints(page, user = MOCK_USER) {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.fill('#login-email', user.email);
  await page.fill('#login-password', 'teste123');
  await page.click('#view-login button[type="submit"]');
  await expect(page.locator('#app-flow')).toBeVisible();
  await page.click('#nav-sprints');
  await expect(page.locator('#page-sprints')).toBeVisible();
  await expect(page.locator('#sprint-board')).toContainText('Autenticação SSO');
}

test.describe('C6 - Engenharia de Requisitos de um Workspace', () => {
  test('C6-US-01: Consultar Sprint Backlogs e selecionar sprint', async ({ page }) => {
    await setupC6Mocks(page);
    await loginAndOpenSprints(page);
    await expect(page.locator('#sprint-select')).toHaveValue('sprint-1');
    await expect(page.locator('#sprint-summary')).toContainText('2026-12-01 – 2026-12-15 · Em curso');
  });

  test('C6-US-02: Atualizar estado de funcionalidade no Sprint Board', async ({ page }) => {
    await setupC6Mocks(page);
    await loginAndOpenSprints(page);
    await page.selectOption('#sprint-state-feat-1', 'EM_DESENVOLVIMENTO');
    await expect(page.locator('#sprint-state-feat-1')).toHaveValue('EM_DESENVOLVIMENTO');

    await page.click('#nav-backlog');
    await expect(page.locator('#backlog-board > div').nth(1)).toContainText('Autenticação SSO');
    await expect(page.locator('#backlog-board > div').nth(2)).not.toContainText('Autenticação SSO');

    await page.click('#nav-sprints');
    await page.selectOption('#sprint-state-feat-1', 'CONCLUIDO');
    await expect(page.locator('#sprint-state-feat-1')).toHaveValue('CONCLUIDO');
    await page.click('#nav-backlog');
    await expect(page.locator('#backlog-board > div').nth(2)).toContainText('Autenticação SSO');
  });

  test('Gerir o link de implementação diretamente no item da sprint', async ({ page }) => {
    const mocks = await setupC6Mocks(page);
    await loginAndOpenSprints(page);

    const field = page.locator('#sprint-implementation-feat-1');
    await expect(field).toBeVisible();
    await field.fill('https://github.com/nexuseng/app/pull/202');
    await page.locator('#sprint-implementation-form-feat-1 button[type="submit"]').click();
    await expect.poll(() => mocks.implementationCalls.length).toBe(1);
    expect(mocks.implementationCalls[0]).toMatchObject({
      method: 'PUT',
      pathname: '/api/sprints/sprint-1/items/feat-1/implementation',
      body: { url: 'https://github.com/nexuseng/app/pull/202' }
    });
    await expect(page.locator('#sprint-board a[href="https://github.com/nexuseng/app/pull/202"]')).toBeVisible();

    await field.fill('https://github.com/nexuseng/app/pull/203');
    await page.locator('#sprint-implementation-form-feat-1 button[type="submit"]').click();
    await expect(page.locator('#sprint-board a[href="https://github.com/nexuseng/app/pull/203"]')).toBeVisible();

    await page.getByRole('button', { name: 'Eliminar link' }).click();
    await expect(page.locator('#generic-modal')).toBeVisible();
    await page.locator('#modal-confirm-btn').click();
    await expect(field).toHaveValue('');
    await expect(page.locator('#sprint-board a[href^="https://github.com/"]')).toHaveCount(0);
  });

  test('Criar, editar e eliminar uma persona sem recorrer ao Ollama', async ({ page }) => {
    await setupC6Mocks(page);
    await loginAndOpenSprints(page);

    await expect(page.locator('#workspace-personas-panel #workspace-personas')).toHaveCount(1);
    await expect(page.locator('#workspace-stories-panel #workspace-personas')).toHaveCount(0);
    await page.click('#persona-create-btn');
    await expect(page.locator('#persona-modal')).toBeVisible();
    await page.fill('#persona-name', 'Gestora de projeto');
    await page.fill('#persona-description', 'Coordena as entregas e acompanha o progresso.');
    await page.click('#persona-form button[type="submit"]');

    await expect(page.locator('#persona-modal')).toBeHidden();
    await expect(page.locator('#workspace-personas')).toContainText('Gestora de projeto');
    await expect(page.locator('#workspace-personas')).toContainText('Coordena as entregas');

    await page.click('#persona-edit-persona-2');
    await expect(page.locator('#persona-modal-title')).toHaveText('Editar Persona');
    await page.fill('#persona-name', 'Gestora de produto');
    await page.fill('#persona-description', 'Define prioridades e acompanha resultados.');
    await page.click('#persona-save-btn');
    await expect(page.locator('#workspace-personas')).toContainText('Gestora de produto');
    await expect(page.locator('#workspace-personas')).toContainText('Define prioridades');

    await page.click('#persona-delete-persona-2');
    await expect(page.locator('#generic-modal')).toBeVisible();
    await page.locator('#modal-confirm-btn').click();
    await expect(page.locator('#workspace-personas')).not.toContainText('Gestora de produto');
  });

  for (const user of [
    { id: 'user-client-1', email: 'cliente@nexuseng.pt', role: 'Cliente' },
    { id: 'user-dev-1', email: 'developer@nexuseng.pt', role: 'Developer' }
  ]) {
    test(`${user.role} consulta os backlogs sem permissões de edição indevidas`, async ({ page }) => {
      await setupC6Mocks(page, user);
      await loginAndOpenSprints(page, user);

      await page.click('#nav-backlog');
      await expect(page.locator('#backlog-board')).toContainText('Autenticação SSO');
      await expect(page.locator('#backlog-board')).toContainText('Login corporativo via SAML/OIDC');
      await expect(page.locator('#backlog-title')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Adicionar funcionalidade a To Do' })).toHaveCount(0);

      await page.click('#nav-sprints');
      await expect(page.locator('#sprint-board')).toContainText('Login corporativo via SAML/OIDC');
      await expect(page.locator('#sprint-create-btn')).toBeHidden();
      await expect(page.locator('#sprint-edit-btn')).toBeHidden();
      await expect(page.locator('#sprint-delete-btn')).toBeHidden();
      await expect(page.locator('#sprint-feature-assignment')).toBeHidden();
      await expect(page.locator('#persona-create-btn')).toBeHidden();
      await expect(page.locator('#workspace-personas')).toContainText('Utilizador frequente');
      await expect(page.locator('[id^="persona-edit-"]')).toHaveCount(0);
      await expect(page.locator('[id^="persona-delete-"]')).toHaveCount(0);
      await expect(page.locator('#user-story-create-btn')).toBeHidden();
      await expect(page.locator('#workspace-story-text-story-1')).toHaveAttribute('readonly', '');
      await expect(page.locator('#workspace-story-criteria-story-1')).toHaveAttribute('readonly', '');
      await expect(page.locator('#workspace-story-implementation-impl-1')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Associar URL' })).toHaveCount(0);

      if (user.role === 'Cliente') {
        await expect(page.locator('#sprint-state-feat-1')).toHaveCount(0);
        await expect(page.locator('#sprint-implementation-feat-1')).toHaveCount(0);
      } else {
        await expect(page.locator('#sprint-state-feat-1')).toBeVisible();
        await expect(page.locator('#sprint-implementation-feat-1')).toBeVisible();
        await page.selectOption('#sprint-state-feat-1', 'EM_DESENVOLVIMENTO');
        await expect(page.locator('#sprint-state-feat-1')).toHaveValue('EM_DESENVOLVIMENTO');
        await page.locator('#sprint-implementation-feat-1').fill('https://github.com/nexuseng/app/pull/303');
        await page.locator('#sprint-implementation-form-feat-1 button[type="submit"]').click();
        await expect(page.locator('#sprint-board a[href="https://github.com/nexuseng/app/pull/303"]')).toBeVisible();
      }
    });
  }

  test('C6-US-03: Gerar sugestao de User Story com IA e guardar', async ({ page }) => {
    await setupC6Mocks(page);
    await loginAndOpenSprints(page);
    await page.click('#user-story-create-btn');
    await expect(page.locator('#sprint-story-modal')).toBeVisible();
    await page.selectOption('#sprint-story-feature-select', 'feat-1');
    await page.click('#sprint-story-generate-btn');
    await expect(page.locator('#sprint-story-text')).toHaveValue(/gerar histórias automaticamente/i);
    await page.click('#sprint-story-form button[type="submit"]');
    await expect(page.locator('#workspace-user-stories')).toContainText('gerar histórias automaticamente');
  });

  test('C6-US-04: Consultar rastreabilidade da sprint', async ({ page }) => {
    await setupC6Mocks(page);
    await loginAndOpenSprints(page);
    await expect(page.locator('#sprint-traceability-body')).toContainText('Permitir acesso SSO empresarial');
    await expect(page.locator('#sprint-traceability-body')).toContainText('Autenticação SSO');
    await expect(page.locator('#sprint-traceability-body')).toContainText('https://github.com/nexuseng/app/pull/101');
  });

  test('C6-US-05: Criar criterio de aceitacao e guardar na User Story', async ({ page }) => {
    await setupC6Mocks(page);
    await loginAndOpenSprints(page);
    const criteriaBox = page.locator('#workspace-story-criteria-story-1');
    await expect(criteriaBox).toBeVisible();
    const currentVal = await criteriaBox.inputValue();
    await criteriaBox.fill(`${currentVal}\n---\nDado que o SSO falha\nQuando tento entrar\nEntão vejo mensagem de erro`);
    await page.locator('#workspace-user-stories article').first().getByRole('button', { name: 'Guardar história e critérios' }).click();
    await expect(page.locator('#workspace-user-stories')).toContainText('2 critérios');
  });
});
