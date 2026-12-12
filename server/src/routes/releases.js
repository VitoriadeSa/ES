const express = require('express');
const mongoose = require('mongoose');
const {
  Workspace,
  Software,
  Equipa,
  MembroEquipa,
  ProductBacklog,
  Funcionalidade,
  Release,
} = require('../models');
const { GESTOR, autenticar, exigirPerfil } = require('../auth');
const { registarAlteracao } = require('../servicos');

const router = express.Router();
const ESTADOS = ['PLANEADA', 'EM_PROGRESSO', 'LANCADA'];

function dataISO(data) {
  return data ? new Date(data).toISOString().slice(0, 10) : '';
}

function dataOpcional(value, label) {
  if (value === '' || value === undefined || value === null) return { value: undefined };
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { error: `${label} inválida.` };
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return { error: `${label} inválida.` };
  }
  return { value: date };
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

function validarDados(body) {
  const nome = typeof body.name === 'string' ? body.name.trim() : '';
  const descricao = typeof body.description === 'string' ? body.description.trim() : '';
  const estado = body.state;
  const dataInicio = dataOpcional(body.startDate, 'Data de início');
  const dataLancamento = dataOpcional(body.targetDate, 'Data prevista de lançamento');
  if (!nome) return { error: 'O nome da release é obrigatório.' };
  if (dataInicio.error) return { error: dataInicio.error };
  if (dataLancamento.error) return { error: dataLancamento.error };
  if (!dataLancamento.value) return { error: 'A data prevista de lançamento é obrigatória.' };
  if (dataInicio.value && dataLancamento.value < dataInicio.value) {
    return { error: 'A data de lançamento não pode ser anterior à data de início.' };
  }
  if (!ESTADOS.includes(estado)) return { error: 'Estado da release inválido.' };
  if (!Array.isArray(body.featureIds)
    || body.featureIds.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))) {
    return { error: 'Selecione funcionalidades válidas para a release.' };
  }
  const featureIds = [...new Set(body.featureIds)];
  if (featureIds.length !== body.featureIds.length) return { error: 'A lista contém funcionalidades repetidas.' };
  return {
    value: {
      nome,
      descricao,
      estado,
      dataInicio: dataInicio.value,
      dataPrevistaLancamento: dataLancamento.value,
      featureIds,
    },
  };
}

async function funcionalidadesDoBacklog(software) {
  const backlog = await ProductBacklog.findOne({ softwareId: software._id });
  if (!backlog) return { backlog: null, funcionalidades: [] };
  const funcionalidades = await Funcionalidade.find({ backlogId: backlog._id })
    .sort({ posicao: 1, _id: 1 })
    .select('titulo releaseId dataInicio dataFim estado');
  return { backlog, funcionalidades };
}

function dtoRelease(release, funcionalidades) {
  return {
    id: String(release._id),
    name: release.nome,
    description: release.descricao || '',
    startDate: dataISO(release.dataInicio),
    targetDate: dataISO(release.dataPrevistaLancamento),
    state: release.estado,
    features: funcionalidades
      .filter((item) => String(item.releaseId || '') === String(release._id))
      .map((item) => ({
        id: String(item._id),
        title: item.titulo,
        startDate: dataISO(item.dataInicio),
        endDate: dataISO(item.dataFim),
        state: item.estado,
      })),
  };
}

async function releaseDoWorkspace(req, res, software) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(400).json({ error: 'Release inválida.' });
    return null;
  }
  const release = await Release.findOne({ _id: req.params.id, softwareId: software._id });
  if (!release) {
    res.status(404).json({ error: 'Release não encontrada neste workspace.' });
    return null;
  }
  return release;
}

router.get('/', autenticar, async (req, res, next) => {
  try {
    const context = await contextoWorkspace(req, res);
    if (!context) return;
    const [releases, data] = await Promise.all([
      Release.find({ softwareId: context.software._id }).sort({ dataPrevistaLancamento: 1, _id: 1 }),
      funcionalidadesDoBacklog(context.software),
    ]);
    res.json(releases.map((release) => dtoRelease(release, data.funcionalidades)));
  } catch (err) {
    next(err);
  }
});

router.post('/', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const context = await contextoWorkspace(req, res);
    if (!context) return;
    const dados = validarDados(req.body);
    if (dados.error) return res.status(400).json({ error: dados.error });
    const { backlog, funcionalidades } = await funcionalidadesDoBacklog(context.software);
    if (dados.value.featureIds.length && (!backlog
      || funcionalidades.filter((item) => dados.value.featureIds.includes(String(item._id))).length !== dados.value.featureIds.length)) {
      return res.status(400).json({ error: 'Uma ou mais funcionalidades não pertencem a este workspace.' });
    }

    const release = await Release.create({
      softwareId: context.software._id,
      nome: dados.value.nome,
      descricao: dados.value.descricao,
      estado: dados.value.estado,
      dataInicio: dados.value.dataInicio,
      dataPrevistaLancamento: dados.value.dataPrevistaLancamento,
    });
    if (dados.value.featureIds.length) {
      await Funcionalidade.updateMany(
        { _id: { $in: dados.value.featureIds }, backlogId: backlog._id },
        { $set: { releaseId: release._id } }
      );
    }
    await registarAlteracao(
      context.workspace._id,
      req.utilizador.id,
      'Release',
      'criar',
      `Release "${release.nome}" criada`
    );
    const atualizadas = await funcionalidadesDoBacklog(context.software);
    res.status(201).json(dtoRelease(release, atualizadas.funcionalidades));
  } catch (err) {
    next(err);
  }
});

router.put('/:id', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const context = await contextoWorkspace(req, res);
    if (!context) return;
    const release = await releaseDoWorkspace(req, res, context.software);
    if (!release) return;
    const dados = validarDados(req.body);
    if (dados.error) return res.status(400).json({ error: dados.error });
    const { backlog, funcionalidades } = await funcionalidadesDoBacklog(context.software);
    if (dados.value.featureIds.length && (!backlog
      || funcionalidades.filter((item) => dados.value.featureIds.includes(String(item._id))).length !== dados.value.featureIds.length)) {
      return res.status(400).json({ error: 'Uma ou mais funcionalidades não pertencem a este workspace.' });
    }

    const nomeAnterior = release.nome;
    release.nome = dados.value.nome;
    release.descricao = dados.value.descricao;
    release.estado = dados.value.estado;
    release.dataInicio = dados.value.dataInicio;
    release.dataPrevistaLancamento = dados.value.dataPrevistaLancamento;
    await release.save();

    if (backlog) {
      const featureIds = dados.value.featureIds;
      await Funcionalidade.updateMany(
        { backlogId: backlog._id, releaseId: release._id, _id: { $nin: featureIds } },
        { $unset: { releaseId: 1 } }
      );
      if (featureIds.length) {
        await Funcionalidade.updateMany(
          { backlogId: backlog._id, _id: { $in: featureIds } },
          { $set: { releaseId: release._id } }
        );
      }
    }
    await registarAlteracao(
      context.workspace._id,
      req.utilizador.id,
      'Release',
      'editar',
      `Release "${nomeAnterior}" atualizada para "${release.nome}"`
    );
    const atualizadas = await funcionalidadesDoBacklog(context.software);
    res.json(dtoRelease(release, atualizadas.funcionalidades));
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const context = await contextoWorkspace(req, res);
    if (!context) return;
    const release = await releaseDoWorkspace(req, res, context.software);
    if (!release) return;
    await Funcionalidade.updateMany(
      { releaseId: release._id },
      { $unset: { releaseId: 1 } }
    );
    await release.deleteOne();
    await registarAlteracao(
      context.workspace._id,
      req.utilizador.id,
      'Release',
      'eliminar',
      `Release "${release.nome}" eliminada`
    );
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
