const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const test = require('node:test');
const {
  Workspace,
  Software,
  Utilizador,
  Alteracao,
  Historico,
} = require('../src/models');
const { GESTOR } = require('../src/auth');
const workspaceRoutes = require('../src/routes/workspaces');

const USER_ID = 'utilizador-teste';
const JWT_SECRET = 'workspace-route-test-secret';

async function comApiWorkspace(callback) {
  const app = express();
  app.use(express.json());
  app.use('/api/workspaces', workspaceRoutes);

  const server = await new Promise((resolve) => {
    const listeningServer = app.listen(0, '127.0.0.1', () => resolve(listeningServer));
  });

  try {
    const { port } = server.address();
    await callback(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function enviarPedido(baseUrl, method, path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${jwt.sign({ sub: USER_ID }, JWT_SECRET)}`,
      'Content-Type': 'application/json',
      Connection: 'close',
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function autenticarComoGestor() {
  const secretAnterior = process.env.JWT_SECRET;
  const findByIdAnterior = Utilizador.findById;
  process.env.JWT_SECRET = JWT_SECRET;
  Utilizador.findById = () => ({
    populate: async () => ({ _id: USER_ID, perfilId: { nome: GESTOR } }),
  });

  return () => {
    Utilizador.findById = findByIdAnterior;
    if (secretAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secretAnterior;
  };
}

test('POST /api/workspaces aceita nomes de 1, 30 e 50 caracteres e rejeita 0 e 51 antes de persistir', async () => {
  const restoreAuth = autenticarComoGestor();
  const createWorkspaceAnterior = Workspace.create;
  const createSoftwareAnterior = Software.create;
  const createAlteracaoAnterior = Alteracao.create;
  const createHistoricoAnterior = Historico.create;
  const workspacesCriados = [];
  const softwaresCriados = [];

  Workspace.create = async (dados) => {
    workspacesCriados.push(dados);
    return {
      _id: `workspace-${workspacesCriados.length}`,
      nome: dados.nome,
      descricao: dados.descricao,
    };
  };
  Software.create = async (dados) => {
    softwaresCriados.push(dados);
    return { _id: `software-${softwaresCriados.length}`, nome: dados.nome };
  };
  Alteracao.create = async () => ({});
  Historico.create = async () => ({});

  try {
    await comApiWorkspace(async (baseUrl) => {
      for (const tamanho of [0, 1, 30, 50, 51]) {
        const nome = tamanho === 0 ? '' : 'x'.repeat(tamanho);
        const valido = tamanho >= 1 && tamanho <= 50;
        const workspacesAntes = workspacesCriados.length;
        const softwaresAntes = softwaresCriados.length;
        const resultado = await enviarPedido(baseUrl, 'POST', '/api/workspaces', {
          nome: valido && tamanho !== 1 ? ` ${nome} ` : nome,
          descricao: '',
          softwareNome: 'NexusEng',
        });

        assert.equal(resultado.status, valido ? 201 : 400, `comprimento ${tamanho}`);
        if (valido) {
          assert.equal(workspacesCriados.length, workspacesAntes + 1);
          assert.equal(softwaresCriados.length, softwaresAntes + 1);
          assert.equal(workspacesCriados.at(-1).nome, nome);
          assert.equal(resultado.body.nome, nome);
        } else {
          assert.equal(workspacesCriados.length, workspacesAntes);
          assert.equal(softwaresCriados.length, softwaresAntes);
        }
      }

      assert.deepEqual(workspacesCriados.map((workspace) => workspace.nome.length), [1, 30, 50]);
    });
  } finally {
    Workspace.create = createWorkspaceAnterior;
    Software.create = createSoftwareAnterior;
    Alteracao.create = createAlteracaoAnterior;
    Historico.create = createHistoricoAnterior;
    restoreAuth();
  }
});

test('PUT /api/workspaces/:id valida os mesmos limites antes de guardar', async () => {
  const restoreAuth = autenticarComoGestor();
  const findWorkspaceAnterior = Workspace.findById;
  const createAlteracaoAnterior = Alteracao.create;
  const createHistoricoAnterior = Historico.create;
  let guardados = 0;
  const workspace = {
    _id: 'workspace-teste',
    nome: 'Nome anterior',
    descricao: '',
    criadoPor: USER_ID,
    async save() {
      guardados += 1;
    },
  };
  Workspace.findById = async () => workspace;
  Alteracao.create = async () => ({});
  Historico.create = async () => ({});

  try {
    await comApiWorkspace(async (baseUrl) => {
      for (const tamanho of [0, 1, 30, 50, 51]) {
        const nome = tamanho === 0 ? '' : 'y'.repeat(tamanho);
        const valido = tamanho >= 1 && tamanho <= 50;
        const guardadosAntes = guardados;
        const resultado = await enviarPedido(baseUrl, 'PUT', '/api/workspaces/workspace-teste', {
          nome: valido && tamanho !== 1 ? ` ${nome} ` : nome,
          descricao: '',
        });

        assert.equal(resultado.status, valido ? 200 : 400, `comprimento ${tamanho}`);
        if (valido) {
          assert.equal(guardados, guardadosAntes + 1);
          assert.equal(workspace.nome, nome);
          assert.equal(resultado.body.nome, nome);
        } else {
          assert.equal(guardados, guardadosAntes);
          assert.equal(workspace.nome, tamanho === 0 ? 'Nome anterior' : 'y'.repeat(50));
        }
      }

      assert.equal(guardados, 3);
    });
  } finally {
    Workspace.findById = findWorkspaceAnterior;
    Alteracao.create = createAlteracaoAnterior;
    Historico.create = createHistoricoAnterior;
    restoreAuth();
  }
});
