const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const test = require('node:test');
const { Workspace, Equipa, MembroEquipa, Utilizador } = require('../src/models');
const { GESTOR } = require('../src/auth');
const workspaceRoutes = require('../src/routes/workspaces');

const JWT_SECRET = 'workspace-members-test-secret';
const USER_ID = 'user-current';

function queryResult(value) {
  return {
    select() { return this; },
    populate() { return this; },
    sort() { return this; },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  };
}

async function comApi(callback) {
  const app = express();
  app.use('/api/workspaces', workspaceRoutes);
  const server = await new Promise((resolve) => {
    const listeningServer = app.listen(0, '127.0.0.1', () => resolve(listeningServer));
  });
  try {
    await callback(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function obterMembros(baseUrl) {
  const token = jwt.sign({ sub: USER_ID }, JWT_SECRET);
  const response = await fetch(`${baseUrl}/api/workspaces/membros`, {
    headers: { Authorization: `Bearer ${token}`, Connection: 'close' },
  });
  return { status: response.status, members: await response.json() };
}

test('GET /api/workspaces/membros limita utilizadores a workspaces acessíveis e mantém acesso global do gestor', async () => {
  const anteriores = {
    findWorkspace: Workspace.find,
    findTeam: Equipa.find,
    findMembership: MembroEquipa.find,
    findUser: Utilizador.find,
    findUserById: Utilizador.findById,
  };
  const secretAnterior = process.env.JWT_SECRET;
  let perfilAtual = 'Developer';
  const utilizadores = [
    { _id: USER_ID, nome: 'Atual', email: 'atual@example.test', perfilId: { nome: 'Developer' } },
    { _id: 'member-joined', nome: 'Colega', email: 'colega@example.test', perfilId: { nome: 'Cliente' } },
    { _id: 'member-owned', nome: 'Convidada', email: 'convidada@example.test', perfilId: { nome: 'Developer' } },
    { _id: 'member-outsider', nome: 'Externo', email: 'externo@example.test', perfilId: { nome: 'Cliente' } },
  ];
  process.env.JWT_SECRET = JWT_SECRET;
  Utilizador.findById = () => ({
    populate: async () => ({ _id: USER_ID, perfilId: { nome: perfilAtual } }),
  });
  Workspace.find = (filtro) => queryResult(
    filtro.criadoPor === USER_ID ? [{ _id: 'workspace-owned' }] : []
  );
  MembroEquipa.find = (filtro) => queryResult(
    filtro.utilizadorId === USER_ID
      ? [{ equipaId: 'team-joined' }]
      : [
        { utilizadorId: USER_ID },
        { utilizadorId: 'member-joined' },
        { utilizadorId: 'member-owned' },
      ]
  );
  Equipa.find = (filtro) => queryResult(
    filtro._id
      ? [{ _id: 'team-joined', workspaceId: 'workspace-joined' }]
      : [{ _id: 'team-joined' }, { _id: 'team-owned' }]
  );
  Utilizador.find = (filtro) => {
    if (!Object.keys(filtro).length) return queryResult(utilizadores);
    const allowed = new Set(filtro._id.$in.map(String));
    return queryResult(utilizadores.filter((user) => allowed.has(String(user._id))));
  };

  try {
    await comApi(async (baseUrl) => {
      const resultadoMembro = await obterMembros(baseUrl);
      assert.equal(resultadoMembro.status, 200);
      assert.deepEqual(resultadoMembro.members.map((user) => user.id).sort(), [
        USER_ID,
        'member-joined',
        'member-owned',
      ].sort());

      perfilAtual = GESTOR;
      const resultadoGestor = await obterMembros(baseUrl);
      assert.equal(resultadoGestor.status, 200);
      assert.equal(resultadoGestor.members.length, utilizadores.length);
    });
  } finally {
    Workspace.find = anteriores.findWorkspace;
    Equipa.find = anteriores.findTeam;
    MembroEquipa.find = anteriores.findMembership;
    Utilizador.find = anteriores.findUser;
    Utilizador.findById = anteriores.findUserById;
    if (secretAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secretAnterior;
  }
});
