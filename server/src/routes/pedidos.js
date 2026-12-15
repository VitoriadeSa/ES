const express = require('express');
const mongoose = require('mongoose');
const {
  Pedido, Etiqueta, Voto, Comentario, Utilizador, ProductBacklog, Funcionalidade, MembroEquipa, Notificacao, Workspace,
  Software, Equipa,
} = require('../models');
const { GESTOR, autenticar, exigirPerfil } = require('../auth');
const { registarAlteracao } = require('../servicos');
const { gerarJsonOllama, tratarErroOllama } = require('../ollama');
const {
  refFromId,
  ESTADO_API_PARA_DB,
  TIPO_VOTO_API_PARA_DB,
  toPedidoDTO,
  toComentarioDTO,
} = require('../mappers');
const {
  normalizarEtiquetas,
  escaparRegex,
  construirFiltro,
  permissoes,
  motivoSemVoto,
  construirPromptPrioridades,
  validarSugestoes,
  MAX_PEDIDOS_IA,
  construirPromptPedidosSemelhantes,
  validarPedidosSemelhantes,
} = require('../pedidosUtil');

const router = express.Router();

async function softwareDoWorkspace(req, res) {
  const workspaceId = req.query.workspaceId || req.body?.workspaceId;
  if (!workspaceId) {
    res.status(400).json({ error: 'Workspace inválido.' });
    return null;
  }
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

// Junta a cada pedido as etiquetas, os votos, os comentários e as permissões
// de quem pede (formato do front-end)
async function montarDTOs(pedidos, req) {
  if (!pedidos.length) return [];
  const ids = pedidos.map((p) => p._id);
  const etiquetaIds = [...new Set(pedidos.flatMap((p) => p.etiquetaIds.map(String)))];

  const [etiquetas, contagens, comentarios, meusVotos, eMembro] = await Promise.all([
    Etiqueta.find({ _id: { $in: etiquetaIds } }),
    Voto.aggregate([
      { $match: { pedidoId: { $in: ids } } },
      { $group: { _id: { pedidoId: '$pedidoId', tipo: '$tipo' }, n: { $sum: 1 } } },
    ]),
    Comentario.find({ pedidoId: { $in: ids } }).sort({ dataHora: 1 }),
    Voto.find({ pedidoId: { $in: ids }, utilizadorId: req.utilizador.id }),
    pertenceAEquipa(req.utilizador.id, req.query.workspaceId),
  ]);
  const votoDe = new Map(meusVotos.map((v) => [String(v.pedidoId), v.tipo]));
  const utilizadorIds = [
    ...comentarios.flatMap((c) => [c.autorId, ...(c.mencoes || [])]),
    ...pedidos.map((p) => p.autorId),
  ];
  const utilizadores = await Utilizador.find({ _id: { $in: utilizadorIds } }, 'nome');

  const nomeEtiqueta = new Map(etiquetas.map((e) => [String(e._id), e.nome]));
  const nomeUtilizador = new Map(utilizadores.map((u) => [String(u._id), u.nome]));
  const nomeAutor = new Map(utilizadores.map((u) => [String(u._id), '@' + u.nome]));
  const votos = new Map(contagens.map((c) => [`${c._id.pedidoId}:${c._id.tipo}`, c.n]));
  const eGestor = req.utilizador.perfil === GESTOR;

  return pedidos.map((pedido) => {
    const doPedido = comentarios
      .filter((c) => String(c.pedidoId) === String(pedido._id))
      .map((c) => toComentarioDTO(
        c,
        nomeAutor.get(String(c.autorId)) || '@Utilizador',
        (c.mencoes || []).map((id) => nomeUtilizador.get(String(id))).filter(Boolean).map((nome) => '@' + nome),
        String(c.autorId) === req.utilizador.id
      ));
    return toPedidoDTO(pedido, {
      tags: pedido.etiquetaIds.map((id) => nomeEtiqueta.get(String(id))).filter(Boolean),
      upvotes: votos.get(`${pedido._id}:A_FAVOR`) || 0,
      downvotes: votos.get(`${pedido._id}:CONTRA`) || 0,
      comentarios: doPedido,
      autorNome: nomeUtilizador.get(String(pedido.autorId)) || '',
      permissoes: permissoes({ eGestor, eAutor: String(pedido.autorId) === req.utilizador.id, estado: pedido.estado }),
      meuVoto: votoDe.get(String(pedido._id)) || null,
      ...motivoDoVoto(
        motivoSemVoto({
          eAutor: String(pedido.autorId) === req.utilizador.id,
          estado: pedido.estado,
          eMembro,
          eGestor,
        })
      ),
    });
  });
}

// Converte o resultado de motivoSemVoto nas opções do DTO
function motivoDoVoto(motivo) {
  return { podeVotar: !motivo, motivoVoto: motivo ? motivo.error : '' };
}

// O utilizador pertence a uma equipa do workspace selecionado.
async function pertenceAEquipa(utilizadorId, workspaceId) {
  if (!workspaceId || !mongoose.isValidObjectId(workspaceId)) {
    return !!(await MembroEquipa.exists({ utilizadorId }));
  }
  const equipas = await Equipa.find({ workspaceId }).select('_id');
  return !!(await MembroEquipa.exists({
    utilizadorId,
    equipaId: { $in: equipas.map((equipa) => equipa._id) },
  }));
}

async function etiquetaPorNome(softwareId, nome) {
  // Etiquetas existentes comparam-se sem distinguir maiúsculas/minúsculas
  let etiqueta = await Etiqueta.findOne({ softwareId, nome: new RegExp(`^${escaparRegex(nome)}$`, 'i') });
  if (!etiqueta) etiqueta = await Etiqueta.create({ softwareId, nome });
  return etiqueta;
}

async function utilizadoresMencionados(texto, pedido, idsSelecionados = []) {
  if (!texto.includes('@') && !idsSelecionados.length) return [];
  const software = await Software.findById(pedido.softwareId).select('workspaceId');
  if (!software) return [];
  const equipas = await Equipa.find({ workspaceId: software.workspaceId }).select('_id');
  const associacoes = await MembroEquipa.find({
    equipaId: { $in: equipas.map((equipa) => equipa._id) },
  }).select('utilizadorId');
  const utilizadorIds = [...new Set(associacoes.map((membro) => String(membro.utilizadorId)))];
  if (!utilizadorIds.length) return [];

  const membros = await Utilizador.find({ _id: { $in: utilizadorIds } }, 'nome email');
  const textoNormalizado = texto.toLocaleLowerCase();
  const selecionados = new Set(idsSelecionados.map(String));
  const porTexto = membros.filter((membro) =>
    textoNormalizado.includes(`@${membro.nome.toLocaleLowerCase()}`)
  );
  const idsNoWorkspace = new Set(membros.map((membro) => String(membro._id)));
  if ([...selecionados].some((id) => !idsNoWorkspace.has(id))) return null;

  if (!selecionados.size) return porTexto;
  const idsComTexto = new Set(porTexto.map((membro) => String(membro._id)));
  if ([...selecionados].some((id) => !idsComTexto.has(id))) return null;
  const nomesSelecionados = new Set(
    membros.filter((membro) => selecionados.has(String(membro._id))).map((membro) => membro.nome.toLocaleLowerCase())
  );
  return porTexto.filter((membro) =>
    selecionados.has(String(membro._id)) || !nomesSelecionados.has(membro.nome.toLocaleLowerCase())
  );
}

async function criarNotificacao({ destinatarioId, tipo, mensagem, pedidoId, comentarioId }) {
  if (String(destinatarioId) === '') return;
  await Notificacao.create({ destinatarioId, tipo, mensagem, pedidoId, comentarioId });
}

async function idsDasEtiquetas(softwareId, nomes) {
  const ids = [];
  for (const nome of nomes) ids.push((await etiquetaPorNome(softwareId, nome))._id);
  return ids;
}

// Lê as etiquetas do corpo do pedido: `tags` (lista) ou, por compatibilidade, `tag` (texto).
// Devolve undefined se não vierem, null se forem inválidas.
function etiquetasDoCorpo(body) {
  if (body.tags !== undefined) return normalizarEtiquetas(body.tags);
  if (body.tag !== undefined) return normalizarEtiquetas(body.tag);
  return undefined;
}

const MSG_ETIQUETAS = 'Etiquetas inválidas (máximo 5, até 30 caracteres cada).';

// Já existe um pedido com este título (sem distinguir maiúsculas)? C4-US-01: pedido não duplicado.
function existeTitulo(softwareId, titulo, ignorarId) {
  const filtro = { softwareId, titulo: new RegExp(`^${escaparRegex(titulo)}$`, 'i') };
  if (ignorarId) filtro._id = { $ne: ignorarId };
  return Pedido.exists(filtro);
}

// Regra C4-US-02: o autor só edita/elimina o seu pedido se estiver "Pendente";
// o Gestor de Produto pode sempre.
function perms(req, pedido) {
  return permissoes({
    eGestor: req.utilizador.perfil === GESTOR,
    eAutor: String(pedido.autorId) === req.utilizador.id,
    estado: pedido.estado,
  });
}

async function pedidoOu404(req, res) {
  const pedido = await Pedido.findById(req.params.id);
  if (!pedido) res.status(404).json({ error: 'Pedido não encontrado.' });
  return pedido;
}

// Cria (ou obtém) o Product Backlog do software e acrescenta-lhe uma funcionalidade
// nascida do pedido aprovado (C4-US-05). Não duplica se já existir.
async function criarFuncionalidadeDoPedido(software, pedido) {
  if (pedido.funcionalidadeId) return;
  if (await Funcionalidade.exists({ pedidoId: pedido._id })) return;
  let backlog = await ProductBacklog.findOne({ softwareId: software._id });
  if (!backlog) backlog = await ProductBacklog.create({ softwareId: software._id });
  const posicao = (await Funcionalidade.countDocuments({ backlogId: backlog._id })) + 1;
  await Funcionalidade.create({
    backlogId: backlog._id,
    titulo: pedido.titulo,
    descricao: pedido.descricao,
    estado: 'POR_FAZER',
    posicao,
    pedidoId: pedido._id,
  });
}

// GET /api/pedidos?q=texto&status=PENDING|APPROVED|REJECTED&tag=Segurança&tag=Relatórios&mine=true
// (C4-US-03) Todos os filtros são opcionais e combinam-se (E).
router.get('/', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    let estado;
    if (req.query.status) {
      estado = ESTADO_API_PARA_DB[String(req.query.status)];
      if (!estado) return res.status(400).json({ error: 'Estado inválido.' });
    }
    let etiquetaIds;
    if (req.query.tag) {
      const nomes = normalizarEtiquetas([].concat(req.query.tag));
      if (!nomes) return res.status(400).json({ error: MSG_ETIQUETAS });
      const encontradas = await Etiqueta.find({
        softwareId: software._id,
        nome: { $in: nomes.map((n) => new RegExp(`^${escaparRegex(n)}$`, 'i')) },
      });
      if (encontradas.length < nomes.length) return res.json([]); // etiqueta inexistente: nada corresponde
      etiquetaIds = encontradas.map((e) => e._id);
    }
    const filtro = construirFiltro({
      softwareId: software._id,
      texto: req.query.q,
      estado,
      etiquetaIds,
      autorId: req.query.mine === 'true' ? req.utilizador.id : undefined,
    });
    const pedidos = await Pedido.find(filtro).sort({ dataCriacao: -1 });
    res.json(await montarDTOs(pedidos, req));
  } catch (err) {
    next(err);
  }
});

// GET /api/pedidos/etiquetas  → etiquetas existentes e quantos pedidos usam cada uma
router.get('/etiquetas', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const [etiquetas, usos] = await Promise.all([
      Etiqueta.find({ softwareId: software._id }).sort({ nome: 1 }),
      Pedido.aggregate([
        { $match: { softwareId: software._id } },
        { $unwind: '$etiquetaIds' },
        { $group: { _id: '$etiquetaIds', n: { $sum: 1 } } },
      ]),
    ]);
    const total = new Map(usos.map((u) => [String(u._id), u.n]));
    res.json(etiquetas.map((e) => ({ id: String(e._id), nome: e.nome, total: total.get(String(e._id)) || 0 })));
  } catch (err) {
    next(err);
  }
});

// POST /api/pedidos/etiquetas { name } — qualquer utilizador autenticado pode criar etiquetas
router.post('/etiquetas', autenticar, async (req, res, next) => {
  try {
    if (typeof req.body.name !== 'string') {
      return res.status(400).json({ error: 'Indique uma etiqueta válida (até 30 caracteres).' });
    }
    const nomes = normalizarEtiquetas([req.body.name]);
    if (!nomes || nomes.length !== 1) return res.status(400).json({ error: 'Indique uma etiqueta válida (até 30 caracteres).' });
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const regex = new RegExp(`^${escaparRegex(nomes[0])}$`, 'i');
    let etiqueta = await Etiqueta.findOne({ softwareId: software._id, nome: regex });
    if (etiqueta) return res.json({ id: String(etiqueta._id), nome: etiqueta.nome, total: 0 });

    etiqueta = await Etiqueta.create({ softwareId: software._id, nome: nomes[0] });
    res.status(201).json({ id: String(etiqueta._id), nome: etiqueta.nome, total: 0 });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/pedidos/etiquetas/:id — só o Gestor de Produto pode remover etiquetas globais
router.delete('/etiquetas/:id', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const etiqueta = await Etiqueta.findOne({ _id: req.params.id, softwareId: software._id });
    if (!etiqueta) return res.status(404).json({ error: 'Etiqueta não encontrada.' });

    await Pedido.updateMany(
      { softwareId: software._id, etiquetaIds: etiqueta._id },
      { $pull: { etiquetaIds: etiqueta._id } }
    );
    await etiqueta.deleteOne();
    await registarAlteracao(
      software.workspaceId,
      req.utilizador.id,
      'Etiqueta',
      'eliminar',
      `Etiqueta "${etiqueta.nome}" eliminada`
    );
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// POST /api/pedidos/semelhantes { title, description, tags }
// Compara o rascunho com pedidos do mesmo software antes da submissão.
router.post('/semelhantes', autenticar, async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    const tags = etiquetasDoCorpo(req.body);
    if (!title) return res.status(400).json({ error: 'O título é obrigatório.' });
    if (tags === null) return res.status(400).json({ error: MSG_ETIQUETAS });

    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const existentes = await Pedido.find({ softwareId: software._id })
      .sort({ dataCriacao: -1 })
      .limit(MAX_PEDIDOS_IA);
    if (!existentes.length) return res.json({ semelhantes: [] });

    const etiquetaIds = [...new Set(existentes.flatMap((pedido) => pedido.etiquetaIds.map(String)))];
    const etiquetas = await Etiqueta.find({ _id: { $in: etiquetaIds } }, 'nome');
    const nomeEtiqueta = new Map(etiquetas.map((etiqueta) => [String(etiqueta._id), etiqueta.nome]));
    const candidatos = existentes.map((pedido) => ({
      id: String(pedido._id),
      ref: refFromId(pedido._id),
      title: pedido.titulo,
      description: pedido.descricao || '',
      tags: pedido.etiquetaIds.map((id) => nomeEtiqueta.get(String(id))).filter(Boolean),
    }));
    const prompt = construirPromptPedidosSemelhantes({ title, description, tags }, candidatos);
    const resposta = await gerarJsonOllama(prompt);
    const semelhantes = validarPedidosSemelhantes(resposta, candidatos);
    if (!semelhantes) return res.status(502).json({ error: 'O Ollama devolveu uma lista de pedidos semelhantes inválida.' });
    res.json({ semelhantes });
  } catch (err) {
    tratarErroOllama(err, res, next);
  }
});

// GET /api/pedidos/:id  (consulta de um pedido, com as respetivas versões)
router.get('/:id', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    res.json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

// POST /api/pedidos  { title, description, tags: [..], featureId? }   (também aceita tag: "texto")
router.post('/', autenticar, async (req, res, next) => {
  try {
    const titulo = String(req.body.title || '').trim();
    const descricao = String(req.body.description || '').trim();
    const tags = etiquetasDoCorpo(req.body);
    if (!titulo) return res.status(400).json({ error: 'O título é obrigatório.' });
    if (tags === null) return res.status(400).json({ error: MSG_ETIQUETAS });

    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const featureId = req.body.featureId;
    if (featureId !== undefined && featureId !== null && featureId !== ''
      && (typeof featureId !== 'string' || !mongoose.isValidObjectId(featureId))) {
      return res.status(400).json({ error: 'Funcionalidade inválida.' });
    }
    let funcionalidade;
    if (featureId) {
      const backlog = await ProductBacklog.findOne({ softwareId: software._id });
      funcionalidade = backlog
        ? await Funcionalidade.findOne({ _id: featureId, backlogId: backlog._id })
        : null;
      if (!funcionalidade) {
        return res.status(400).json({ error: 'A funcionalidade selecionada não pertence ao workspace ativo.' });
      }
    }
    if (await existeTitulo(software._id, titulo)) {
      return res.status(409).json({ error: 'Já existe um pedido com este título.' });
    }
    const etiquetaIds = await idsDasEtiquetas(software._id, tags || []);
    const agora = new Date();
    const pedido = await Pedido.create({
      softwareId: software._id,
      autorId: req.utilizador.id,
      funcionalidadeId: funcionalidade?._id,
      titulo,
      descricao,
      estado: 'PENDENTE',
      dataCriacao: agora,
      etiquetaIds,
      versoes: [{ numero: 1, titulo, descricao, data: agora }],
    });
    await registarAlteracao(software.workspaceId, req.utilizador.id, 'Pedido', 'criar', `Pedido "${titulo}" submetido`);
    res.status(201).json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

// PUT /api/pedidos/:id  { title?, description?, tags? }  (cria uma nova versão do pedido)
router.put('/:id', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    if (!perms(req, pedido).podeEditar) {
      return res.status(403).json({ error: 'Só pode editar os seus pedidos pendentes.' });
    }
    if (req.body.title !== undefined) {
      const titulo = String(req.body.title).trim();
      if (!titulo) return res.status(400).json({ error: 'O título é obrigatório.' });
      if (await existeTitulo(software._id, titulo, pedido._id)) {
        return res.status(409).json({ error: 'Já existe um pedido com este título.' });
      }
      pedido.titulo = titulo;
    }
    if (req.body.description !== undefined) pedido.descricao = String(req.body.description).trim();
    const tags = etiquetasDoCorpo(req.body);
    if (tags === null) return res.status(400).json({ error: MSG_ETIQUETAS });
    if (tags !== undefined) pedido.etiquetaIds = await idsDasEtiquetas(software._id, tags);
    pedido.versoes.push({
      numero: pedido.versoes.length + 1,
      titulo: pedido.titulo,
      descricao: pedido.descricao,
      data: new Date(),
    });
    await pedido.save();
    await registarAlteracao(software.workspaceId, req.utilizador.id, 'Pedido', 'atualizar', `Pedido "${pedido.titulo}" editado`);
    res.json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

// PUT /api/pedidos/:id/etiquetas  { tags: [..] }  (C4-US-04: adicionar, remover ou alterar etiquetas)
// O autor (em qualquer estado) e o Gestor de Produto podem fazê-lo; não cria nova versão.
router.put('/:id/etiquetas', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    if (!perms(req, pedido).podeEtiquetar) {
      return res.status(403).json({ error: 'Só pode etiquetar os seus pedidos.' });
    }
    if (!Array.isArray(req.body.tags)) return res.status(400).json({ error: 'Indique a lista de etiquetas.' });
    const tags = normalizarEtiquetas(req.body.tags);
    if (tags === null) return res.status(400).json({ error: MSG_ETIQUETAS });
    pedido.etiquetaIds = await idsDasEtiquetas(software._id, tags);
    await pedido.save();
    await registarAlteracao(software.workspaceId, req.utilizador.id, 'Pedido', 'etiquetar', `Etiquetas do pedido "${pedido.titulo}": ${tags.join(', ') || '(nenhuma)'}`);
    res.json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/pedidos/:id/estado  { status: 'APPROVED' | 'REJECTED', tags?: [..] }  (só Gestor de Produto)
// C4-US-05: só se decide um pedido "Pendente". Ao aprovar, nasce uma funcionalidade no
// Product Backlog. Opcionalmente atualiza as etiquetas na mesma operação («extends»).
router.patch('/:id/estado', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const estado = ESTADO_API_PARA_DB[req.body.status];
    if (!estado || estado === 'PENDENTE') {
      return res.status(400).json({ error: 'Estado inválido: indique APPROVED ou REJECTED.' });
    }
    let tags;
    if (req.body.tags !== undefined) {
      tags = normalizarEtiquetas(req.body.tags);
      if (tags === null) return res.status(400).json({ error: MSG_ETIQUETAS });
    }
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    if (pedido.estado !== 'PENDENTE') {
      return res.status(409).json({ error: 'Só é possível aprovar ou rejeitar pedidos pendentes.' });
    }
    if (tags !== undefined) pedido.etiquetaIds = await idsDasEtiquetas(software._id, tags);
    pedido.estado = estado;
    await pedido.save();
    if (estado === 'APROVADO') await criarFuncionalidadeDoPedido(software, pedido);
    await registarAlteracao(software.workspaceId, req.utilizador.id, 'Pedido', estado === 'APROVADO' ? 'aprovar' : 'rejeitar', `Pedido "${pedido.titulo}": ${estado}`);
    await criarNotificacao({
      destinatarioId: pedido.autorId,
      tipo: 'ALTERACAO',
      mensagem: `O estado do seu pedido "${pedido.titulo}" foi alterado para ${estado}.`,
      pedidoId: pedido._id,
    });
    res.json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/pedidos/:id
router.delete('/:id', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    if (!perms(req, pedido).podeEliminar) {
      return res.status(403).json({ error: 'Só pode eliminar os seus pedidos pendentes.' });
    }
    await Promise.all([
      Voto.deleteMany({ pedidoId: pedido._id }),
      Comentario.deleteMany({ pedidoId: pedido._id }),
      Funcionalidade.updateMany({ pedidoId: pedido._id }, { $unset: { pedidoId: 1 } }),
      pedido.deleteOne(),
    ]);
    await registarAlteracao(software.workspaceId, req.utilizador.id, 'Pedido', 'eliminar', `Pedido "${pedido.titulo}" eliminado`);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// Valida as regras de C5-US-02; se não puder votar responde com o motivo e devolve false.
async function podeVotarOuResponde(req, res, pedido, { exigirEquipa }) {
  const motivo = motivoSemVoto({
    eAutor: String(pedido.autorId) === req.utilizador.id,
    estado: pedido.estado,
    eMembro: exigirEquipa ? await pertenceAEquipa(req.utilizador.id, req.query.workspaceId || req.body?.workspaceId) : true,
    eGestor: req.utilizador.perfil === GESTOR,
    exigirEquipa,
  });
  if (motivo) res.status(motivo.status).json({ error: motivo.error });
  return !motivo;
}

// POST /api/pedidos/:id/votos  { type: 'up' | 'down' }
// Um voto por utilizador, só em pedidos pendentes de outros e por quem pertence a uma equipa.
// Repetir o mesmo voto retira-o; o outro tipo substitui-o.
router.post('/:id/votos', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const tipo = TIPO_VOTO_API_PARA_DB[req.body.type];
    if (!tipo) return res.status(400).json({ error: 'Tipo de voto inválido.' });
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    if (!(await podeVotarOuResponde(req, res, pedido, { exigirEquipa: true }))) return;

    const existente = await Voto.findOne({ pedidoId: pedido._id, utilizadorId: req.utilizador.id });
    if (existente && existente.tipo === tipo) {
      await existente.deleteOne();
    } else if (existente) {
      existente.tipo = tipo;
      existente.data = new Date();
      await existente.save();
    } else {
      await Voto.create({ pedidoId: pedido._id, utilizadorId: req.utilizador.id, tipo, data: new Date() });
    }
    res.json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/pedidos/:id/votos  → retira o voto do utilizador (se não tiver voto, não faz nada)
router.delete('/:id/votos', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    if (!(await podeVotarOuResponde(req, res, pedido, { exigirEquipa: false }))) return;
    await Voto.deleteOne({ pedidoId: pedido._id, utilizadorId: req.utilizador.id });
    res.json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

// POST /api/pedidos/sugestoes  (só Gestor de Produto) — C5-US-01
// Pede à IA uma prioridade (1 a 5) e uma justificação para cada pedido pendente, com base nos
// votos, nos comentários e nas restantes informações, e guarda-a em cada pedido (sugestoesIA).
router.post('/sugestoes', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const pedidos = await Pedido.find({ softwareId: software._id, estado: 'PENDENTE' })
      .sort({ dataCriacao: -1 })
      .limit(MAX_PEDIDOS_IA);
    if (!pedidos.length) return res.status(409).json({ error: 'Não há pedidos pendentes para avaliar.' });

    const dtos = await montarDTOs(pedidos, req);
    const prompt = construirPromptPrioridades(
      dtos.map((d) => ({
        id: d.id,
        title: d.title,
        description: d.description,
        tags: d.tags,
        upvotes: d.upvotes,
        downvotes: d.downvotes,
        comments: d.comments.length,
      }))
    );
    const resposta = await gerarJsonOllama(prompt);
    const sugestoes = validarSugestoes(resposta, dtos.map((d) => ({ id: d.id, ref: d.ref })));
    if (!sugestoes.length) {
      return res.status(502).json({ error: 'A IA não devolveu sugestões válidas. Tente novamente.' });
    }

    const dataGeracao = new Date();
    await Promise.all(
      sugestoes.map((s) =>
        Pedido.updateOne(
          { _id: s.id },
          {
            $push: {
              sugestoesIA: {
                $each: [{ prioridadeRecomendada: s.prioridade, justificacao: s.justificacao, dataGeracao }],
                $slice: -5, // guarda só as 5 últimas
              },
            },
          }
        )
      )
    );
    await registarAlteracao(
      software.workspaceId,
      req.utilizador.id,
      'Pedido',
      'sugerir_prioridade',
      `Sugestões de prioridade por IA geradas para ${sugestoes.length} pedido(s)`
    );
    res.json({ generatedAt: dataGeracao, evaluated: pedidos.length, suggested: sugestoes.length });
  } catch (err) {
    tratarErroOllama(err, res, next);
  }
});

// POST /api/pedidos/:id/comentarios  { text }
router.post('/:id/comentarios', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const texto = String(req.body.text || '').trim();
    if (!texto) return res.status(400).json({ error: 'O comentário não pode estar vazio.' });
    if (req.body.mentions !== undefined &&
      (!Array.isArray(req.body.mentions) || req.body.mentions.some((id) => typeof id !== 'string'))) {
      return res.status(400).json({ error: 'Lista de menções inválida.' });
    }
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    const parentId = String(req.body.parentId || '').trim();
    let comentarioPai = null;
    if (parentId) {
      comentarioPai = await Comentario.findOne({ _id: parentId, pedidoId: pedido._id });
      if (!comentarioPai) return res.status(404).json({ error: 'Comentário a responder não encontrado.' });
    }
    const mencionados = await utilizadoresMencionados(texto, pedido, req.body.mentions || []);
    if (!mencionados) {
      return res.status(400).json({ error: 'Só pode mencionar membros deste workspace e presentes no comentário.' });
    }
    const comentario = await Comentario.create({
      pedidoId: pedido._id,
      autorId: req.utilizador.id,
      texto,
      dataHora: new Date(),
      respostaAId: comentarioPai?._id,
      mencoes: mencionados.map((u) => u._id),
    });
    const destinatarios = new Map();
    for (const utilizador of mencionados) {
      if (String(utilizador._id) !== req.utilizador.id) {
        destinatarios.set(String(utilizador._id), {
          destinatarioId: utilizador._id,
          tipo: 'MENCAO',
          mensagem: `Foi mencionado num comentário do pedido "${pedido.titulo}".`,
        });
      }
    }
    if (String(pedido.autorId) !== req.utilizador.id && !destinatarios.has(String(pedido.autorId))) {
      destinatarios.set(String(pedido.autorId), {
        destinatarioId: pedido.autorId,
        tipo: 'ALTERACAO',
        mensagem: `Existem um novo comentário no seu pedido "${pedido.titulo}".`,
      });
    }
    await Promise.all([...destinatarios.values()].map((dados) => criarNotificacao({
      ...dados,
      pedidoId: pedido._id,
      comentarioId: comentario._id,
    })));
    res.status(201).json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

// PUT /api/pedidos/:id/comentarios/:comentarioId  { text }
router.put('/:id/comentarios/:comentarioId', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const texto = String(req.body.text || '').trim();
    if (!texto) return res.status(400).json({ error: 'O comentário não pode estar vazio.' });
    if (req.body.mentions !== undefined &&
      (!Array.isArray(req.body.mentions) || req.body.mentions.some((id) => typeof id !== 'string'))) {
      return res.status(400).json({ error: 'Lista de menções inválida.' });
    }
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    const comentario = await Comentario.findOne({
      _id: req.params.comentarioId,
      pedidoId: pedido._id,
    });
    if (!comentario) return res.status(404).json({ error: 'Comentário não encontrado.' });
    if (String(comentario.autorId) !== req.utilizador.id) {
      return res.status(403).json({ error: 'Só pode editar os seus comentários.' });
    }

    const mencionados = await utilizadoresMencionados(texto, pedido, req.body.mentions || []);
    if (!mencionados) {
      return res.status(400).json({ error: 'Só pode mencionar membros deste workspace e presentes no comentário.' });
    }
    const mencoesAnteriores = new Set((comentario.mencoes || []).map(String));
    comentario.texto = texto;
    comentario.mencoes = mencionados.map((u) => u._id);
    await comentario.save();

    await Notificacao.deleteMany({
      comentarioId: comentario._id,
      tipo: 'MENCAO',
      destinatarioId: { $nin: mencionados.map((u) => u._id) },
    });
    await Promise.all(mencionados
      .filter((u) => String(u._id) !== req.utilizador.id && !mencoesAnteriores.has(String(u._id)))
      .map((u) => criarNotificacao({
        destinatarioId: u._id,
        tipo: 'MENCAO',
        mensagem: `Foi mencionado num comentário do pedido "${pedido.titulo}".`,
        pedidoId: pedido._id,
        comentarioId: comentario._id,
      })));

    res.json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/pedidos/:id/comentarios/:comentarioId
router.delete('/:id/comentarios/:comentarioId', autenticar, async (req, res, next) => {
  try {
    const software = await softwareDoWorkspace(req, res);
    if (!software) return;
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (String(pedido.softwareId) !== String(software._id)) {
      return res.status(404).json({ error: 'Pedido não encontrado neste workspace.' });
    }
    const comentario = await Comentario.findOne({
      _id: req.params.comentarioId,
      pedidoId: pedido._id,
    });
    if (!comentario) return res.status(404).json({ error: 'Comentário não encontrado.' });
    if (String(comentario.autorId) !== req.utilizador.id) {
      return res.status(403).json({ error: 'Só pode eliminar os seus comentários.' });
    }

    await Promise.all([
      comentario.deleteOne(),
      Notificacao.deleteMany({ comentarioId: comentario._id }),
    ]);
    res.json((await montarDTOs([pedido], req))[0]);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
