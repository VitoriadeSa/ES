const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const test = require('node:test');
const {
  Workspace,
  Software,
  Utilizador,
  ProductBacklog,
  Funcionalidade,
  Pedido,
  Release,
} = require('../src/models');
const { GESTOR } = require('../src/auth');
const metricsRoutes = require('../src/routes/metrics');

const USER_ID = 'utilizador-teste';
const JWT_SECRET = 'metrics-route-test-secret';
const WORKSPACE_ID = '000000000000000000000001';
const SOFTWARE_ID = '000000000000000000000002';
const BACKLOG_ID = '000000000000000000000003';
const RELEASE_ID = '000000000000000000000004';

test('GET /api/metrics usa estados atuais, releases futuras e funcionalidades atribuídas sem datas', async () => {
  const anteriores = {
    findWorkspace: Workspace.findById,
    findSoftware: Software.findOne,
    findUtilizador: Utilizador.findById,
    findBacklog: ProductBacklog.findOne,
    findFuncionalidades: Funcionalidade.find,
    countPedidos: Pedido.countDocuments,
    findReleases: Release.find,
  };
  const secretAnterior = process.env.JWT_SECRET;
  const filtrosPedidos = [];
  let filtroReleases;
  process.env.JWT_SECRET = JWT_SECRET;
  Workspace.findById = async () => ({ _id: WORKSPACE_ID, criadoPor: USER_ID });
  Software.findOne = async () => ({ _id: SOFTWARE_ID, workspaceId: WORKSPACE_ID });
  Utilizador.findById = () => ({
    populate: async () => ({ _id: USER_ID, perfilId: { nome: GESTOR } }),
  });
  ProductBacklog.findOne = async () => ({ _id: BACKLOG_ID });
  Pedido.countDocuments = async (filtro) => {
    filtrosPedidos.push(filtro);
    if (filtro.estado === 'APROVADO') return 2;
    if (filtro.estado === 'REJEITADO') return 1;
    return 6;
  };
  const releases = [{
    _id: RELEASE_ID,
    nome: 'Release futura',
    dataPrevistaLancamento: new Date('2030-01-01T00:00:00.000Z'),
  }];
  Release.find = (filtro) => {
    filtroReleases = filtro;
    return {
      sort() { return this; },
      select() { return Promise.resolve(releases); },
    };
  };
  Funcionalidade.find = () => ({
    populate: async () => [
      {
        releaseId: RELEASE_ID,
        estado: 'FEITO',
        estadoSprint: 'POR_FAZER',
      },
      {
        releaseId: RELEASE_ID,
        estado: 'POR_FAZER',
        estadoSprint: 'POR_FAZER',
        equipaId: { _id: 'equipa-1', nome: 'Equipa Alpha' },
      },
      {
        estado: 'POR_FAZER',
        estadoSprint: 'POR_FAZER',
      },
    ],
  });

  const app = express();
  app.use('/api/metrics', metricsRoutes);
  const server = await new Promise((resolve) => {
    const listeningServer = app.listen(0, '127.0.0.1', () => resolve(listeningServer));
  });

  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/metrics?workspaceId=${WORKSPACE_ID}&period=30d`,
      {
        headers: {
          Authorization: `Bearer ${jwt.sign({ sub: USER_ID }, JWT_SECRET)}`,
          Connection: 'close',
        },
      }
    );
    assert.equal(response.status, 200);
    const metrics = await response.json();

    assert.deepEqual(metrics.requests, { submitted: 6, approved: 2, rejected: 1 });
    assert.deepEqual(filtrosPedidos.map((filtro) => filtro.estado || 'ALL').sort(), ['ALL', 'APROVADO', 'REJEITADO']);
    assert.deepEqual(filtroReleases, { softwareId: SOFTWARE_ID });
    assert.equal(metrics.roadmap.totalFeatures, 2);
    assert.equal(metrics.roadmap.completedFeatures, 1);
    assert.equal(metrics.roadmap.progressPercent, 50);
    assert.equal(metrics.roadmap.releases[0].name, 'Release futura');
    assert.equal(metrics.workload.plannedItems, 1);
    assert.equal(metrics.workload.unscheduledAssignedItems, 1);
    assert.deepEqual(metrics.workload.teams, [{ teamId: 'equipa-1', name: 'Equipa Alpha', items: 1 }]);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    Workspace.findById = anteriores.findWorkspace;
    Software.findOne = anteriores.findSoftware;
    Utilizador.findById = anteriores.findUtilizador;
    ProductBacklog.findOne = anteriores.findBacklog;
    Funcionalidade.find = anteriores.findFuncionalidades;
    Pedido.countDocuments = anteriores.countPedidos;
    Release.find = anteriores.findReleases;
    if (secretAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secretAnterior;
  }
});
