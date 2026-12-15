const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.APP_URL || 'http://localhost:3000';

const gestorUser = {
  id: 'm-4',
  email: 'gestor@nexuseng.pt',
  role: 'Gestor de Produto'
};

const developerUser = {
  email: 'developer@nexuseng.pt',
  role: 'Developer'
};

const clienteUser = {
  email: 'cliente@nexuseng.pt',
  role: 'Cliente'
};

const sampleWorkspaces = [
  { id: 'ws-alpha', nome: 'Alpha', descricao: 'Workspace principal' },
  { id: 'ws-beta', nome: 'Beta', descricao: 'Workspace secundário' }
];

const sampleMembers = [
  { id: 'm-1', nome: 'João Santos', email: 'joao@nexuseng.pt', role: 'Developer' },
  { id: 'm-2', nome: 'Maria Costa', email: 'maria@nexuseng.pt', role: 'Cliente' },
  { id: 'm-3', nome: 'Ana Ferreira', email: 'ana@nexuseng.pt', role: 'Gestor de Produto' },
  { id: 'm-4', nome: 'Gestor de Produto', email: 'gestor@nexuseng.pt', role: 'Gestor de Produto' }
];

const sampleTeams = [
  {
    id: 'team-1',
    nome: 'Equipa 1',
    membros: [
      { id: 'm-1', nome: 'João Santos', papel: 'DEVELOPER' }
    ]
  },
  {
    id: 'team-2',
    nome: 'Equipa 2',
    membros: []
  }
];

async function autenticarComMock(
  page,
  user = gestorUser,
  workspaces = sampleWorkspaces,
  teamsByWs = { 'ws-alpha': sampleTeams },
  members = sampleMembers
) {
  await page.addInitScript((u) => {
    localStorage.setItem('nexuseng_token', 'fake-jwt-token-c2');
    localStorage.setItem('nexuseng_user', JSON.stringify(u));
  }, user);

  await page.route('**/api/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user })
    });
  });

  await page.route('**/api/pedidos**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([])
    });
  });

  await page.route('**/api/workspaces/membros', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(members)
    });
  });

  await page.route('**/api/workspaces/*/historico', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{
        id: 'activity-1',
        entidade: 'Workspace',
        acao: 'editar',
        descricao: 'Nome do workspace atualizado.',
        autor: { id: 'm-1', nome: 'João Santos' },
        dataHora: '2026-12-14T16:00:00.000Z'
      }])
    });
  });

  await page.route('**/api/workspaces', async (route) => {
    const method = route.request().method();
    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(workspaces)
      });
      return;
    }
    if (method === 'POST') {
      const body = route.request().postDataJSON();
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'ws-novo', nome: body.nome, descricao: body.descricao || '' })
      });
    }
  });

  await page.route('**/api/workspaces/*/equipas', async (route) => {
    const url = route.request().url();
    const match = url.match(/\/api\/workspaces\/([^/]+)\/equipas/);
    const wsId = match ? decodeURIComponent(match[1]) : 'ws-alpha';
    const method = route.request().method();

    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(teamsByWs[wsId] || [])
      });
      return;
    }

    if (method === 'POST') {
      const body = route.request().postDataJSON();
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'team-nova', nome: body.nome, membros: [] })
      });
    }
  });

  await page.route('**/api/workspaces/*/equipas/*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true })
    });
  });
}

test.describe('C2 - Workspaces e Equipas (NexusEng)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.removeItem('nexuseng_token');
      localStorage.removeItem('nexuseng_workspace');
    });
  });

  test('Carrega workspaces, alterna workspace e exibe equipas', async ({ page }) => {
    await autenticarComMock(page, gestorUser, sampleWorkspaces, {
      'ws-alpha': sampleTeams,
      'ws-beta': [
        {
          id: 'team-beta-1',
          nome: 'Equipa Beta',
          membros: [{ id: 'm-3', nome: 'Ana Ferreira', papel: 'DEVELOPER' }]
        }
      ]
    });

    await page.goto(`${BASE_URL}/`);
    await expect(page.locator('#dashboard-activity')).toContainText('Nome do workspace atualizado.');
    await expect(page.locator('#dashboard-activity')).toContainText('João Santos');
    await page.click('#nav-teams');

    await expect(page.locator('#page-teams')).toBeVisible();
    await expect(page.locator('#workspace-management-panel')).toBeVisible();
    await expect(page.locator('#teams-workspace-select')).toHaveValue('ws-alpha');
    await expect(page.locator('#teams-current-workspace')).toHaveText('Alpha');
    await expect(page.locator('#teams-container')).toContainText('Equipa 1');
    await expect(page.locator('#teams-container')).toContainText('João Santos');

    await page.selectOption('#teams-workspace-select', 'ws-beta');
    await expect(page.locator('#toast-container')).toContainText(/workspace alterado para beta/i);
    await expect(page.locator('#teams-current-workspace')).toHaveText('Beta');
    await expect(page.locator('#teams-container')).toContainText('Equipa Beta');
    await expect(page.locator('#teams-container')).toContainText('Ana Ferreira');
  });

  test('Exibe estado vazio quando não existem workspaces', async ({ page }) => {
    await autenticarComMock(page, gestorUser, [], {});

    await page.goto(`${BASE_URL}/`);
    await page.click('#nav-teams');

    await expect(page.locator('#teams-workspace-select')).toHaveValue('');
    await expect(page.locator('#teams-workspace-select option')).toHaveText('Sem workspaces');
  });

  test('Criar workspace e software com sucesso através do formulário', async ({ page }) => {
    let criada = false;
    let dadosCriacao;
    await page.addInitScript(() => {
      localStorage.setItem('nexuseng_token', 'fake-jwt-token-c2');
    });
    await page.route('**/api/auth/me', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: gestorUser }) });
    });
    await page.route('**/api/pedidos**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    });
    await page.route('**/api/workspaces/membros', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sampleMembers) });
    });
    await page.route('**/api/workspaces', async (route) => {
      if (route.request().method() === 'GET') {
        const lista = criada
          ? [...sampleWorkspaces, { id: 'ws-gamma', nome: 'Gamma', descricao: 'Novo workspace' }]
          : sampleWorkspaces;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(lista) });
        return;
      }
      if (route.request().method() === 'POST') {
        dadosCriacao = route.request().postDataJSON();
        criada = true;
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'ws-gamma',
            nome: 'Gamma',
            descricao: 'Novo workspace',
            software: { id: 'sw-gamma', nome: 'NexusEng' }
          })
        });
      }
    });
    await page.route('**/api/workspaces/*/equipas', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    });

    await page.goto(`${BASE_URL}/`);
    await page.click('#nav-teams');
    await page.click('#workspace-create-btn');

    await expect(page.locator('#workspace-modal')).toBeVisible();
    await expect(page.locator('#workspace-name')).toBeVisible();
    await expect(page.locator('#workspace-description')).toBeVisible();
    await expect(page.locator('#workspace-software-name')).toBeVisible();
    await page.fill('#workspace-name', 'Gamma');
    await page.fill('#workspace-description', 'Novo workspace');
    await page.fill('#workspace-software-name', 'NexusEng');
    await page.click('#workspace-submit-btn');

    await expect(page.locator('#toast-container')).toContainText(/workspace e software criados com sucesso/i);
    await expect(page.locator('#teams-workspace-select option', { hasText: 'Gamma' })).toHaveCount(1);
    expect(dadosCriacao).toEqual({
      nome: 'Gamma',
      descricao: 'Novo workspace',
      softwareNome: 'NexusEng'
    });
  });

  test('Nome do workspace respeita os limites de 1 a 50 caracteres', async ({ page }) => {
    const nomesCriados = [];
    await autenticarComMock(page);
    await page.route('**/api/workspaces', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            ...sampleWorkspaces,
            ...nomesCriados.map((nome, index) => ({ id: `ws-limite-${index}`, nome, descricao: '' }))
          ])
        });
        return;
      }

      const body = route.request().postDataJSON();
      if (!body.nome || body.nome.length > 50) {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'O nome do workspace deve ter entre 1 e 50 caracteres.' })
        });
        return;
      }
      nomesCriados.push(body.nome);
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: `ws-limite-${nomesCriados.length}`,
          nome: body.nome,
          descricao: body.descricao || '',
          software: { id: `sw-limite-${nomesCriados.length}`, nome: body.softwareNome }
        })
      });
    });

    await page.goto(`${BASE_URL}/`);
    await page.click('#nav-teams');
    await page.click('#workspace-create-btn');
    await page.fill('#workspace-software-name', 'NexusEng');
    await page.click('#workspace-submit-btn');
    await expect(page.locator('#workspace-modal')).toBeVisible();
    expect(nomesCriados).toHaveLength(0);
    await page.getByRole('button', { name: 'Cancelar' }).click();

    for (const tamanho of [1, 30, 50]) {
      await page.click('#workspace-create-btn');
      const nome = 'x'.repeat(tamanho);
      await page.fill('#workspace-name', nome);
      await page.fill('#workspace-software-name', 'NexusEng');
      await page.click('#workspace-submit-btn');
      await expect(page.locator('#toast-container')).toContainText(/workspace e software criados com sucesso/i);
      await expect(page.locator('#workspace-modal')).toBeHidden();
      expect(nomesCriados[nomesCriados.length - 1]).toHaveLength(tamanho);
    }

    await page.click('#workspace-create-btn');
    await page.fill('#workspace-name', 'x'.repeat(51));
    await page.fill('#workspace-software-name', 'NexusEng');
    await page.click('#workspace-submit-btn');
    await expect(page.locator('#toast-container')).toContainText(/entre 1 e 50 caracteres/i);
    await expect(page.locator('#workspace-modal')).toBeVisible();
    expect(nomesCriados.map((nome) => nome.length)).toEqual([1, 30, 50]);
  });

  test('Nome de workspace duplicado exibe erro devolvido pela API', async ({ page }) => {
    await autenticarComMock(page);
    await page.route('**/api/workspaces', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sampleWorkspaces) });
        return;
      }
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Já existe um workspace com esse nome.' })
        });
      }
    });

    await page.goto(`${BASE_URL}/`);
    await page.click('#nav-teams');
    await page.click('#workspace-create-btn');
    await page.fill('#workspace-name', 'Alpha');
    await page.fill('#workspace-description', 'Duplicado');
    await page.fill('#workspace-software-name', 'Software Alpha');
    await page.click('#workspace-submit-btn');

    await expect(page.locator('#toast-container')).toContainText(/já existe um workspace com esse nome/i);
    await expect(page.locator('#workspace-modal')).toBeVisible();
  });

  test('Adicionar membro à equipa e gerir perfis globalmente como Gestor de Produto', async ({ page }) => {
    let membroAdicionado;
    let perfilAtualizado;
    await autenticarComMock(page);
    await page.route('**/api/workspaces/ws-alpha/equipas', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sampleTeams) });
        return;
      }
      if (route.request().method() === 'POST') {
        await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: 'team-3', nome: 'Equipa 3', membros: [] }) });
      }
    });
    await page.route('**/api/workspaces/ws-alpha/equipas/team-1/membros', async (route) => {
      membroAdicionado = route.request().postDataJSON();
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });
    await page.route('**/api/workspaces/membros/m-2/perfil', async (route) => {
      perfilAtualizado = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'm-2', role: perfilAtualizado.role })
      });
    });

    page.on('dialog', async (dialog) => {
      await dialog.accept('Equipa 3');
    });

    await page.goto(`${BASE_URL}/`);
    await page.click('#nav-teams');
    await page.click('#team-create-btn');
    await expect(page.locator('#toast-container')).toContainText(/equipa criada/i);

    await page.selectOption('#member-team-1', 'm-2');
    await expect(page.locator('#member-role-team-1')).toHaveCount(0);
    await page.click('#teams-container button:has-text("Adicionar") >> nth=0');
    await expect(page.locator('#toast-container')).toContainText(/membro associado à equipa/i);
    expect(membroAdicionado).toMatchObject({
      acao: 'adicionar',
      membroId: 'm-2',
      papel: 'DEVELOPER'
    });

    await expect(page.locator('#user-role-management-panel')).toBeVisible();
    await expect(page.locator('#user-role-m-4')).toBeDisabled();
    await expect(page.locator('#user-role-save-m-4')).toHaveCount(0);
    await page.selectOption('#user-role-m-2', 'Developer');
    await page.click('#user-role-save-m-2');
    await expect(page.locator('#toast-container')).toContainText(/perfil de maria costa atualizado/i);
    expect(perfilAtualizado).toEqual({ role: 'Developer' });
  });

  test('Permite equipas vazias e bloqueia a adição acima de 12 membros', async ({ page }) => {
    const members = Array.from({ length: 12 }, (_, index) => ({
      id: `m-limit-${index + 1}`,
      nome: `Membro ${index + 1}`,
      email: `membro${index + 1}@nexuseng.pt`,
      role: 'Developer'
    }));
    const teamsByWs = {
      'ws-alpha': [
        {
          id: 'team-limit',
          nome: 'Equipa limite',
          membros: members.slice(0, 11).map(({ id, nome }) => ({ id, nome, papel: 'DEVELOPER' }))
        },
        { id: 'team-empty', nome: 'Equipa vazia', membros: [] }
      ]
    };
    let pedidosAdicao = 0;
    await autenticarComMock(page, gestorUser, sampleWorkspaces, teamsByWs, members);
    await page.route('**/api/workspaces/ws-alpha/equipas/team-limit/membros', async (route) => {
      const { acao, membroId } = route.request().postDataJSON();
      pedidosAdicao += 1;
      const team = teamsByWs['ws-alpha'][0];
      if (acao === 'adicionar' && team.membros.length < 12) {
        const member = members.find((item) => item.id === membroId);
        team.membros.push({ id: member.id, nome: member.nome, papel: 'DEVELOPER' });
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(team) });
        return;
      }
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Uma equipa pode ter no máximo 12 membros.' })
      });
    });
    await page.route('**/api/workspaces/ws-alpha/equipas/team-empty/membros', async (route) => {
      const { membroId } = route.request().postDataJSON();
      const member = members.find((item) => item.id === membroId);
      teamsByWs['ws-alpha'][1].membros.push({ id: member.id, nome: member.nome, papel: 'DEVELOPER' });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(teamsByWs['ws-alpha'][1]) });
    });
    await page.route('**/api/workspaces/ws-alpha/equipas/team-empty/membros/*', async (route) => {
      const membroId = route.request().url().split('/').pop();
      teamsByWs['ws-alpha'][1].membros = teamsByWs['ws-alpha'][1].membros.filter((member) => member.id !== membroId);
      await route.fulfill({ status: 204 });
    });

    await page.goto(`${BASE_URL}/`);
    await page.click('#nav-teams');

    const teamLimit = page.locator('#teams-container > div').filter({ hasText: 'Equipa limite' });
    const teamEmpty = page.locator('#teams-container > div').filter({ hasText: 'Equipa vazia' });
    await expect(teamLimit).toContainText('11/12 membros');
    await expect(teamEmpty).toContainText('0/12 membros');
    await expect(teamEmpty).toContainText('Sem membros associados.');
    await expect(teamEmpty.getByRole('button', { name: /adicionar/i })).toBeEnabled();

    await page.selectOption('#member-team-empty', 'm-limit-1');
    await teamEmpty.getByRole('button', { name: /adicionar/i }).click();
    await expect(teamEmpty).toContainText('1/12 membros');
    await teamEmpty.locator('button[title="Remover membro"]').click();
    await expect(teamEmpty).toContainText('0/12 membros');
    await expect(teamEmpty).toContainText('Sem membros associados.');

    await page.selectOption('#member-team-limit', 'm-limit-12');
    await teamLimit.getByRole('button', { name: /adicionar/i }).click();
    await expect(teamLimit).toContainText('12/12 membros');
    await expect(teamLimit.getByRole('button', { name: /adicionar/i })).toBeDisabled();
    expect(pedidosAdicao).toBe(1);
  });

  for (const user of [developerUser, clienteUser]) {
    test(`${user.role} não vê a lista de pedidos nem a gestão de workspaces`, async ({ page }) => {
      await autenticarComMock(page, user);

      await page.goto(`${BASE_URL}/`);
      await expect(page.locator('#nav-requests-list')).toBeHidden();
      await page.evaluate(() => navigateTo('requests-list'));
      await expect(page.locator('#page-requests-list')).toBeHidden();
      await expect(page.locator('#page-voting')).toBeVisible();

      await page.click('#nav-teams');
      await expect(page.locator('#workspace-management-panel')).toBeHidden();
      await expect(page.locator('#user-role-management-panel')).toBeHidden();
      await expect(page.locator('#workspace-create-btn')).toBeHidden();
      await expect(page.locator('#team-create-btn')).toBeHidden();
      await expect(page.locator('#teams-container')).toContainText('Equipa 1');
      await expect(page.locator('#teams-container button[title="Eliminar equipa"]')).toHaveCount(0);
      await expect(page.locator('#teams-container button:has-text("Adicionar")')).toHaveCount(0);
    });
  }
});
