const express = require('express');
const mongoose = require('mongoose');
const {
  ProductBacklog,
  Funcionalidade,
  Alteracao,
  Pedido,
  Workspace,
  Software,
  Equipa,
  MembroEquipa,
  Sprint,
  SprintBacklog,
  Release,
  UserStory,
} = require('../models');
const { GESTOR, autenticar, exigirPerfil } = require('../auth');
const { registarAlteracao, atualizarCicloFuncionalidade } = require('../servicos');

const router = express.Router();
const ESTADOS = ['POR_FAZER', 'EM_PROGRESSO', 'FEITO'];
const NIVEIS = ['ALTO', 'MEDIO', 'BAIXO'];

function dataISO(data) {
  return data ? new Date(data).toISOString().slice(0, 10) : '';
}

function funcionalidadeDTO(item, pedidosAssociados = []) {
  return {
    id: String(item._id),
    title: item.titulo,
    description: item.descricao || '',
    state: item.estado,
    position: item.posicao,
    requestId: item.pedidoId ? String(item.pedidoId._id || item.pedidoId) : '',
    requestTitle: item.pedidoId?.titulo || '',
    associatedRequests: pedidosAssociados,
    dependencies: (item.dependencias || []).map((dependency) => ({
      id: String(dependency._id || dependency),
      title: dependency.titulo || '',
    })),
    releaseId: item.releaseId ? String(item.releaseId._id || item.releaseId) : '',
    releaseName: item.releaseId?.nome || '',
    sprintId: item.sprintId ? String(item.sprintId._id || item.sprintId) : '',
    sprintName: item.sprintId?.nome || '',
    teamId: item.equipaId ? String(item.equipaId._id || item.equipaId) : '',
    teamName: item.equipaId?.nome || '',
    impact: item.impacto || '',
    effort: item.esforco || '',
    startDate: dataISO(item.dataInicio),
    endDate: dataISO(item.dataFim),
  };
}

async function carregarFuncionalidades(backlogId) {
  const items = await Funcionalidade.find({ backlogId })
    .sort({ posicao: 1, _id: 1 })
    .populate('pedidoId', 'titulo descricao')
    .populate('dependencias', 'titulo')
    .populate('releaseId', 'nome')
    .populate('sprintId', 'nome')
    .populate('equipaId', 'nome');
  if (!items.length) return [];

  const associados = await Pedido.find({
    funcionalidadeId: { $in: items.map((item) => item._id) },
  }).sort({ dataCriacao: -1, _id: 1 }).select('titulo descricao funcionalidadeId');
  const porFuncionalidade = new Map();
  for (const pedido of associados) {
    const featureId = String(pedido.funcionalidadeId);
    if (!porFuncionalidade.has(featureId)) porFuncionalidade.set(featureId, []);
    porFuncionalidade.get(featureId).push({
      id: String(pedido._id),
      title: pedido.titulo,
      description: pedido.descricao || '',
    });
  }

  return items.map((item) => {
    const pedidos = new Map();
    if (item.pedidoId) {
      pedidos.set(String(item.pedidoId._id || item.pedidoId), {
        id: String(item.pedidoId._id || item.pedidoId),
        title: item.pedidoId.titulo || '',
        description: item.pedidoId.descricao || '',
      });
    }
    for (const pedido of porFuncionalidade.get(String(item._id)) || []) pedidos.set(pedido.id, pedido);
    return funcionalidadeDTO(item, [...pedidos.values()]);
  });
}

function dataDoPedido(pedido) {
  return { id: String(pedido._id), title: pedido.titulo };
}

function opcoesDe(docs) {
  return docs.map((doc) => ({ id: String(doc._id), name: doc.nome }));
}

async function softwareDoWorkspace(req, res) {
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
  return software;
}

function idOpcional(value, label) {
  if (value === '' || value === undefined || value === null) return { value: undefined };
  if (typeof value !== 'string' || !mongoose.isValidObjectId(value)) {
    return { error: `${label} inválido.` };
  }
  return { value };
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

async function dadosFuncionalidade(req, backlog, item, software) {
  const body = req.body;
  const titulo = typeof body.title === 'string' ? body.title.trim() : '';
  if (!titulo) return { error: 'O nome da funcionalidade é obrigatório.' };
  if (typeof body.state !== 'string' || !ESTADOS.includes(body.state)) {
    return { error: 'Estado da funcionalidade inválido.' };
  }
  if (body.impact && !NIVEIS.includes(body.impact)) {
    return { error: 'Impacto inválido.' };
  }
  if (body.effort && !NIVEIS.includes(body.effort)) {
    return { error: 'Esforço inválido.' };
  }
  if (!Array.isArray(body.dependencyIds)) {
    return { error: 'As dependências devem ser uma lista.' };
  }
  if (body.dependencyIds.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))) {
    return { error: 'Dependência inválida.' };
  }

  const dependencyIds = [...new Set(body.dependencyIds)];
  if (item && dependencyIds.includes(String(item._id))) {
    return { error: 'Uma funcionalidade não pode depender de si própria.' };
  }

  const request = idOpcional(body.requestId, 'Pedido');
  const team = idOpcional(body.teamId, 'Equipa');
  const sprint = idOpcional(body.sprintId, 'Sprint');
  const release = idOpcional(body.releaseId, 'Release');
  const startDate = dataOpcional(body.startDate, 'Data de início');
  const endDate = dataOpcional(body.endDate, 'Data de fim');
  const invalid = [request, team, sprint, release, startDate, endDate].find((field) => field.error);
  if (invalid) return { error: invalid.error };
  if (startDate.value && endDate.value && endDate.value < startDate.value) {
    return { error: 'A data de fim não pode ser anterior à data de início.' };
  }

  const [pedido, equipa, sprintEncontrada, releaseEncontrada, dependencias] = await Promise.all([
    request.value ? Pedido.findOne({ _id: request.value, softwareId: software._id }) : null,
    team.value ? Equipa.findOne({ _id: team.value, workspaceId: software.workspaceId }) : null,
    sprint.value ? Sprint.findOne({ _id: sprint.value, workspaceId: software.workspaceId }) : null,
    release.value ? Release.findOne({ _id: release.value, softwareId: software._id }) : null,
    dependencyIds.length
      ? Funcionalidade.find({ _id: { $in: dependencyIds }, backlogId: backlog._id }).select('_id')
      : [],
  ]);
  if (request.value && !pedido) return { error: 'Pedido associado não encontrado.' };
  if (team.value && !equipa) return { error: 'Equipa não encontrada.' };
  if (sprint.value && !sprintEncontrada) return { error: 'Sprint não encontrada.' };
  if (release.value && !releaseEncontrada) return { error: 'Release não encontrada.' };
  if (dependencias.length !== dependencyIds.length) return { error: 'Uma ou mais dependências não foram encontradas.' };

  return {
    value: {
      titulo,
      descricao: typeof body.description === 'string' ? body.description.trim() : '',
      estado: body.state,
      pedidoId: pedido?._id,
      equipaId: equipa?._id,
      sprintId: sprintEncontrada?._id,
      releaseId: releaseEncontrada?._id,
      dependencias: dependencyIds,
      impacto: body.impact || undefined,
      esforco: body.effort || undefined,
      dataInicio: startDate.value,
      dataFim: endDate.value,
    },
  };
}

router.get('/', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    let backlog = await ProductBacklog.findOne({ softwareId: software._id });
    if (!backlog) backlog = await ProductBacklog.create({ softwareId: software._id });

    const [items, requests, teams, sprints, releases] = await Promise.all([
      carregarFuncionalidades(backlog._id),
      Pedido.find({ softwareId: software._id }).sort({ dataCriacao: -1 }).select('titulo'),
      Equipa.find({ workspaceId: software.workspaceId }).sort({ nome: 1 }).select('nome'),
      Sprint.find({ workspaceId: software.workspaceId }).sort({ dataInicio: 1 }).select('nome'),
      Release.find({ softwareId: software._id }).sort({ nome: 1 }).select('nome'),
    ]);

    res.json({
      items,
      options: {
        requests: requests.map(dataDoPedido),
        teams: opcoesDe(teams),
        sprints: opcoesDe(sprints),
        releases: opcoesDe(releases),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/history', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const historico = await Alteracao.find({
      workspaceId: software.workspaceId,
      entidade: { $in: ['Funcionalidade', 'Product Backlog'] },
    })
      .populate('utilizadorId', 'nome email')
      .sort({ dataHora: -1 });

    res.json(historico.map((alteracao) => ({
      id: String(alteracao._id),
      entity: alteracao.entidade,
      action: alteracao.acao,
      content: alteracao.descricao || '',
      date: alteracao.dataHora,
      author: alteracao.utilizadorId
        ? {
            id: String(alteracao.utilizadorId._id),
            name: alteracao.utilizadorId.nome,
            email: alteracao.utilizadorId.email,
          }
        : null,
    })));
  } catch (err) {
    next(err);
  }
});

router.post('/', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    let backlog = await ProductBacklog.findOne({ softwareId: software._id });
    if (!backlog) backlog = await ProductBacklog.create({ softwareId: software._id });

    const dados = await dadosFuncionalidade(req, backlog, null, software);
    if (dados.error) return res.status(400).json({ error: dados.error });
    const posicao = await Funcionalidade.countDocuments({ backlogId: backlog._id });
    const agora = new Date();
    const comecou = dados.value.estado === 'EM_PROGRESSO' || dados.value.estado === 'FEITO';
    const item = await Funcionalidade.create({
      ...dados.value,
      backlogId: backlog._id,
      posicao,
      dataInicioReal: comecou ? agora : undefined,
      dataConclusao: dados.value.estado === 'FEITO' ? agora : undefined,
    });

    await registarAlteracao(
      software.workspaceId,
      req.utilizador.id,
      'Funcionalidade',
      'criar',
      `Funcionalidade "${item.titulo}" criada`
    );
    const items = await carregarFuncionalidades(backlog._id);
    res.status(201).json(items.find((feature) => feature.id === String(item._id)));
  } catch (err) {
    next(err);
  }
});

router.put('/reorder', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const backlog = await ProductBacklog.findOne({ softwareId: software._id });
    if (!backlog) return res.status(404).json({ error: 'Product Backlog não encontrado.' });

    const itemIds = req.body.itemIds;
    if (!Array.isArray(itemIds) || itemIds.some((id) => typeof id !== 'string' || !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ error: 'A ordem dos itens é inválida.' });
    }
    if (new Set(itemIds).size !== itemIds.length) {
      return res.status(400).json({ error: 'A ordem não pode conter itens repetidos.' });
    }

    const atuais = await Funcionalidade.find({ backlogId: backlog._id }).select('_id').lean();
    const atuaisIds = new Set(atuais.map((item) => String(item._id)));
    if (atuais.length !== itemIds.length || itemIds.some((id) => !atuaisIds.has(id))) {
      return res.status(400).json({ error: 'A ordem tem de incluir todos os itens do backlog.' });
    }

    const ordemAtual = await Funcionalidade.find({ backlogId: backlog._id })
      .sort({ posicao: 1, _id: 1 })
      .select('_id')
      .lean();
    const mudou = itemIds.some((id, index) => id !== String(ordemAtual[index]._id));
    if (mudou) {
      await Funcionalidade.bulkWrite(itemIds.map((id, posicao) => ({
        updateOne: {
          filter: { _id: id, backlogId: backlog._id },
          update: { $set: { posicao } },
        },
      })));
      await registarAlteracao(
        software.workspaceId,
        req.utilizador.id,
        'Product Backlog',
        'reordenar',
        'Ordem das funcionalidades atualizada'
      );
    }

    res.json({ items: await carregarFuncionalidades(backlog._id) });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const backlog = await ProductBacklog.findOne({ softwareId: software._id });
    if (!backlog) return res.status(404).json({ error: 'Product Backlog não encontrado.' });
    const item = await Funcionalidade.findOne({ _id: req.params.id, backlogId: backlog._id });
    if (!item) return res.status(404).json({ error: 'Funcionalidade não encontrada.' });

    const dados = await dadosFuncionalidade(req, backlog, item, software);
    if (dados.error) return res.status(400).json({ error: dados.error });
    const tituloAnterior = item.titulo;
    const sprintAnterior = item.sprintId ? String(item.sprintId) : '';
    const estadoNovo = dados.value.estado;
    const restantes = { ...dados.value };
    delete restantes.estado;
    Object.assign(item, restantes);
    atualizarCicloFuncionalidade(item, 'estado', estadoNovo);
    await item.save();
    const sprintAtual = item.sprintId ? String(item.sprintId) : '';
    if (sprintAnterior && sprintAnterior !== sprintAtual) {
      await SprintBacklog.updateOne({ sprintId: sprintAnterior }, { $pull: { itens: item._id } });
    }
    if (sprintAtual) {
      await SprintBacklog.findOneAndUpdate(
        { sprintId: item.sprintId },
        { $addToSet: { itens: item._id } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    await registarAlteracao(
      software.workspaceId,
      req.utilizador.id,
      'Funcionalidade',
      'editar',
      `Funcionalidade "${tituloAnterior}" atualizada para "${item.titulo}"`
    );
    const items = await carregarFuncionalidades(backlog._id);
    res.json(items.find((feature) => feature.id === String(item._id)));
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const backlog = await ProductBacklog.findOne({ softwareId: software._id });
    if (!backlog) return res.status(404).json({ error: 'Product Backlog não encontrado.' });
    const item = await Funcionalidade.findOne({ _id: req.params.id, backlogId: backlog._id });
    if (!item) return res.status(404).json({ error: 'Funcionalidade não encontrada.' });

    if (await Funcionalidade.exists({ backlogId: backlog._id, dependencias: item._id })) {
      return res.status(409).json({
        error: 'Não é possível eliminar este item enquanto for dependência de outra funcionalidade.',
      });
    }
    if (await UserStory.exists({ funcionalidadeId: item._id })) {
      return res.status(409).json({
        error: 'Não é possível eliminar este item enquanto tiver User Stories associadas.',
      });
    }

    await Promise.all([
      SprintBacklog.updateMany({ itens: item._id }, { $pull: { itens: item._id } }),
      Pedido.updateMany({ funcionalidadeId: item._id }, { $unset: { funcionalidadeId: 1 } }),
      item.deleteOne(),
    ]);
    await Funcionalidade.updateMany(
      { backlogId: backlog._id, posicao: { $gt: item.posicao } },
      { $inc: { posicao: -1 } }
    );
    await registarAlteracao(
      software.workspaceId,
      req.utilizador.id,
      'Funcionalidade',
      'eliminar',
      `Funcionalidade "${item.titulo}" eliminada`
    );
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
