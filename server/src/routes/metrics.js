const express = require('express');
const mongoose = require('mongoose');
const {
  Workspace,
  Software,
  Equipa,
  MembroEquipa,
  ProductBacklog,
  Funcionalidade,
  Pedido,
  Alteracao,
  Release,
} = require('../models');
const { GESTOR, autenticar } = require('../auth');

const router = express.Router();
const PERIODOS_DIAS = { '30d': 30, '90d': 90, '12m': 365 };

function isConcluida(item) {
  return item.estado === 'FEITO' || item.estadoSprint === 'CONCLUIDO';
}

function isDataNoPeriodo(data, inicio, fim) {
  return data && data >= inicio && data <= fim;
}

function mediaDias(valores) {
  if (!valores.length) return null;
  return Math.round((valores.reduce((soma, valor) => soma + valor, 0) / valores.length) * 10) / 10;
}

async function contextoWorkspace(req, res) {
  const workspaceId = req.query.workspaceId;
  if (typeof workspaceId !== 'string' || !mongoose.isValidObjectId(workspaceId)) {
    res.status(400).json({ error: 'Workspace inválido.' });
    return null;
  }
  const workspace = await Workspace.findById(workspaceId);
  if (!workspace) {
    res.status(404).json({ error: 'Workspace não encontrado.' });
    return null;
  }
  if (req.utilizador.perfil !== GESTOR && String(workspace.criadoPor || '') !== req.utilizador.id) {
    const equipas = await Equipa.find({ workspaceId: workspace._id }).select('_id');
    const membro = await MembroEquipa.exists({
      utilizadorId: req.utilizador.id,
      equipaId: { $in: equipas.map((equipa) => equipa._id) },
    });
    if (!membro) {
      res.status(403).json({ error: 'Sem acesso a este workspace.' });
      return null;
    }
  }
  const software = await Software.findOne({ workspaceId: workspace._id, estado: 'ATIVO' });
  if (!software) {
    res.status(404).json({ error: 'Software ativo não encontrado neste workspace.' });
    return null;
  }
  return { workspace, software };
}

router.get('/', autenticar, async (req, res, next) => {
  try {
    const context = await contextoWorkspace(req, res);
    if (!context) return;

    const periodo = String(req.query.period || '30d');
    if (periodo !== 'all' && !PERIODOS_DIAS[periodo]) {
      return res.status(400).json({ error: 'Período de métricas inválido.' });
    }
    const fim = new Date();
    const inicio = periodo === 'all'
      ? new Date(0)
      : new Date(fim.getTime() - PERIODOS_DIAS[periodo] * 86400000);

    const backlog = await ProductBacklog.findOne({ softwareId: context.software._id });
    const [pedidosSubmetidos, alteracoesEstado, releases, funcionalidades] = await Promise.all([
      Pedido.countDocuments({
        softwareId: context.software._id,
        dataCriacao: { $gte: inicio, $lte: fim },
      }),
      Alteracao.find({
        workspaceId: context.workspace._id,
        entidade: 'Pedido',
        dataHora: { $gte: inicio, $lte: fim },
        acao: { $in: ['aprovar', 'alterar estado'] },
      }).select('acao descricao'),
      Release.find({
        softwareId: context.software._id,
        dataPrevistaLancamento: { $gte: inicio, $lte: fim },
      }).sort({ dataPrevistaLancamento: 1, nome: 1 }).select('nome dataPrevistaLancamento'),
      backlog
        ? Funcionalidade.find({ backlogId: backlog._id }).populate('equipaId', 'nome')
        : [],
    ]);

    const aprovados = alteracoesEstado.filter((alteracao) =>
      alteracao.acao === 'aprovar' || /:\s*APROVADO\s*$/.test(alteracao.descricao || '')
    ).length;
    const rejeitados = alteracoesEstado.filter((alteracao) =>
      /:\s*REJEITADO\s*$/.test(alteracao.descricao || '')
    ).length;

    const concluidasNoPeriodo = funcionalidades.filter((item) =>
      isConcluida(item) && isDataNoPeriodo(item.dataConclusao, inicio, fim)
    );
    const diasLead = [];
    const idsPedidos = [...new Set(concluidasNoPeriodo
      .filter((item) => item.pedidoId && item.dataConclusao)
      .map((item) => String(item.pedidoId)))];
    const pedidosAssociados = idsPedidos.length
      ? await Pedido.find({ _id: { $in: idsPedidos }, softwareId: context.software._id }).select('dataCriacao')
      : [];
    const pedidosPorId = new Map(pedidosAssociados.map((pedido) => [String(pedido._id), pedido]));
    const diasCycle = [];
    for (const item of concluidasNoPeriodo) {
      if (item.dataInicioReal && item.dataConclusao && item.dataConclusao >= item.dataInicioReal) {
        diasCycle.push((item.dataConclusao - item.dataInicioReal) / 86400000);
      }
      const pedido = item.pedidoId ? pedidosPorId.get(String(item.pedidoId)) : null;
      if (pedido && pedido.dataCriacao && item.dataConclusao >= pedido.dataCriacao) {
        diasLead.push((item.dataConclusao - pedido.dataCriacao) / 86400000);
      }
    }

    const releasesPorId = new Map(releases.map((release) => [String(release._id), {
      id: String(release._id),
      name: release.nome,
      features: 0,
      completed: 0,
    }]));
    for (const item of funcionalidades) {
      const release = releasesPorId.get(String(item.releaseId || ''));
      if (!release) continue;
      release.features += 1;
      if (isConcluida(item)) release.completed += 1;
    }
    const releasesDTO = [...releasesPorId.values()];
    const totalFeaturesInReleases = releasesDTO.reduce((sum, release) => sum + release.features, 0);
    const completedFeaturesInReleases = releasesDTO.reduce((sum, release) => sum + release.completed, 0);

    const cargaPorEquipa = new Map();
    let tarefasPlaneadas = 0;
    let tarefasSemDatas = 0;
    for (const item of funcionalidades) {
      if (isConcluida(item)) continue;
      const inicioItem = item.dataInicio || item.dataFim;
      const fimItem = item.dataFim || item.dataInicio;
      if (!inicioItem || !fimItem) {
        if (item.equipaId) tarefasSemDatas += 1;
        continue;
      }
      if (fimItem < inicio || inicioItem > fim) continue;
      tarefasPlaneadas += 1;
      const equipaId = item.equipaId ? String(item.equipaId._id) : '';
      const nomeEquipa = item.equipaId?.nome || 'Sem equipa atribuída';
      const chave = equipaId || 'sem-equipa';
      const carga = cargaPorEquipa.get(chave) || { teamId: equipaId || null, name: nomeEquipa, items: 0 };
      carga.items += 1;
      cargaPorEquipa.set(chave, carga);
    }

    res.json({
      period: periodo,
      from: inicio.toISOString(),
      to: fim.toISOString(),
      requests: { submitted: pedidosSubmetidos, approved: aprovados, rejected: rejeitados },
      leadTime: { averageDays: mediaDias(diasLead), completedItems: diasLead.length },
      cycleTime: { averageDays: mediaDias(diasCycle), completedItems: diasCycle.length },
      workload: {
        plannedItems: tarefasPlaneadas,
        unscheduledAssignedItems: tarefasSemDatas,
        teams: [...cargaPorEquipa.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt')),
      },
      roadmap: {
        progressPercent: totalFeaturesInReleases
          ? Math.round((completedFeaturesInReleases / totalFeaturesInReleases) * 100)
          : null,
        completedFeatures: completedFeaturesInReleases,
        totalFeatures: totalFeaturesInReleases,
        releases: releasesDTO,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
