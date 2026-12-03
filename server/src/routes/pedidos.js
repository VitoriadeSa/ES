const express = require('express');
const { Pedido, Etiqueta, Voto, Comentario, Utilizador } = require('../models');
const { GESTOR, autenticar, exigirPerfil } = require('../auth');
const { softwareAtual, registarAlteracao } = require('../servicos');
const {
  ESTADO_API_PARA_DB,
  TIPO_VOTO_API_PARA_DB,
  toPedidoDTO,
  toComentarioDTO,
} = require('../mappers');

const router = express.Router();

// Junta a cada pedido a etiqueta, os votos e os comentários (formato do front-end)
async function montarDTOs(pedidos) {
  if (!pedidos.length) return [];
  const ids = pedidos.map((p) => p._id);
  const etiquetaIds = [...new Set(pedidos.flatMap((p) => p.etiquetaIds.map(String)))];

  const [etiquetas, contagens, comentarios] = await Promise.all([
    Etiqueta.find({ _id: { $in: etiquetaIds } }),
    Voto.aggregate([
      { $match: { pedidoId: { $in: ids } } },
      { $group: { _id: { pedidoId: '$pedidoId', tipo: '$tipo' }, n: { $sum: 1 } } },
    ]),
    Comentario.find({ pedidoId: { $in: ids } }).sort({ dataHora: 1 }),
  ]);
  const autores = await Utilizador.find({ _id: { $in: comentarios.map((c) => c.autorId) } }, 'nome');

  const nomeEtiqueta = new Map(etiquetas.map((e) => [String(e._id), e.nome]));
  const nomeAutor = new Map(autores.map((a) => [String(a._id), '@' + a.nome]));
  const votos = new Map(contagens.map((c) => [`${c._id.pedidoId}:${c._id.tipo}`, c.n]));

  return pedidos.map((pedido) => {
    const doPedido = comentarios
      .filter((c) => String(c.pedidoId) === String(pedido._id))
      .map((c) => toComentarioDTO(c, nomeAutor.get(String(c.autorId)) || '@Utilizador'));
    return toPedidoDTO(pedido, {
      tag: nomeEtiqueta.get(String(pedido.etiquetaIds[0])) || '',
      upvotes: votos.get(`${pedido._id}:A_FAVOR`) || 0,
      downvotes: votos.get(`${pedido._id}:CONTRA`) || 0,
      comentarios: doPedido,
    });
  });
}

async function etiquetaPorNome(softwareId, nome) {
  let etiqueta = await Etiqueta.findOne({ softwareId, nome });
  if (!etiqueta) etiqueta = await Etiqueta.create({ softwareId, nome });
  return etiqueta;
}

// Regra C4-US-01: o autor só edita/elimina o seu pedido se estiver "Pendente";
// o Gestor de Produto pode sempre.
function podeAlterar(req, pedido) {
  const eGestor = req.utilizador.perfil === GESTOR;
  const eAutor = String(pedido.autorId) === req.utilizador.id;
  return eGestor || (eAutor && pedido.estado === 'PENDENTE');
}

async function pedidoOu404(req, res) {
  const pedido = await Pedido.findById(req.params.id);
  if (!pedido) res.status(404).json({ error: 'Pedido não encontrado.' });
  return pedido;
}

// GET /api/pedidos?tag=Segurança
router.get('/', autenticar, async (req, res, next) => {
  try {
    const software = await softwareAtual();
    const filtro = { softwareId: software._id };
    if (req.query.tag) {
      const etiqueta = await Etiqueta.findOne({ softwareId: software._id, nome: String(req.query.tag) });
      if (!etiqueta) return res.json([]);
      filtro.etiquetaIds = etiqueta._id;
    }
    const pedidos = await Pedido.find(filtro).sort({ dataCriacao: -1 });
    res.json(await montarDTOs(pedidos));
  } catch (err) {
    next(err);
  }
});

// POST /api/pedidos  { title, tag, description }
router.post('/', autenticar, async (req, res, next) => {
  try {
    const titulo = String(req.body.title || '').trim();
    const descricao = String(req.body.description || '').trim();
    const tag = String(req.body.tag || '').trim();
    if (!titulo) return res.status(400).json({ error: 'O título é obrigatório.' });

    const software = await softwareAtual();
    const etiquetaIds = tag ? [(await etiquetaPorNome(software._id, tag))._id] : [];
    const agora = new Date();
    const pedido = await Pedido.create({
      softwareId: software._id,
      autorId: req.utilizador.id,
      titulo,
      descricao,
      estado: 'PENDENTE',
      dataCriacao: agora,
      etiquetaIds,
      versoes: [{ numero: 1, titulo, descricao, data: agora }],
    });
    // o autor vota a favor do seu próprio pedido (como no protótipo)
    await Voto.create({ pedidoId: pedido._id, utilizadorId: req.utilizador.id, tipo: 'A_FAVOR', data: agora });
    await registarAlteracao(software.workspaceId, req.utilizador.id, 'Pedido', 'criar', `Pedido "${titulo}" submetido`);
    res.status(201).json((await montarDTOs([pedido]))[0]);
  } catch (err) {
    next(err);
  }
});

// PUT /api/pedidos/:id  { title, description, tag }  (cria uma nova versão)
router.put('/:id', autenticar, async (req, res, next) => {
  try {
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (!podeAlterar(req, pedido)) {
      return res.status(403).json({ error: 'Só pode editar os seus pedidos pendentes.' });
    }
    const software = await softwareAtual();
    if (req.body.title !== undefined) {
      const titulo = String(req.body.title).trim();
      if (!titulo) return res.status(400).json({ error: 'O título é obrigatório.' });
      pedido.titulo = titulo;
    }
    if (req.body.description !== undefined) pedido.descricao = String(req.body.description).trim();
    if (req.body.tag) pedido.etiquetaIds = [(await etiquetaPorNome(software._id, String(req.body.tag).trim()))._id];
    pedido.versoes.push({
      numero: pedido.versoes.length + 1,
      titulo: pedido.titulo,
      descricao: pedido.descricao,
      data: new Date(),
    });
    await pedido.save();
    await registarAlteracao(software.workspaceId, req.utilizador.id, 'Pedido', 'atualizar', `Pedido "${pedido.titulo}" editado`);
    res.json((await montarDTOs([pedido]))[0]);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/pedidos/:id/estado  { status: 'APPROVED' | 'REJECTED' | 'PENDING' }  (só Gestor de Produto)
router.patch('/:id/estado', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const estado = ESTADO_API_PARA_DB[req.body.status];
    if (!estado) return res.status(400).json({ error: 'Estado inválido.' });
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    pedido.estado = estado;
    await pedido.save();
    const software = await softwareAtual();
    await registarAlteracao(software.workspaceId, req.utilizador.id, 'Pedido', estado === 'APROVADO' ? 'aprovar' : 'alterar estado', `Pedido "${pedido.titulo}": ${estado}`);
    res.json((await montarDTOs([pedido]))[0]);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/pedidos/:id
router.delete('/:id', autenticar, async (req, res, next) => {
  try {
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    if (!podeAlterar(req, pedido)) {
      return res.status(403).json({ error: 'Só pode eliminar os seus pedidos pendentes.' });
    }
    await Promise.all([
      Voto.deleteMany({ pedidoId: pedido._id }),
      Comentario.deleteMany({ pedidoId: pedido._id }),
      pedido.deleteOne(),
    ]);
    const software = await softwareAtual();
    await registarAlteracao(software.workspaceId, req.utilizador.id, 'Pedido', 'eliminar', `Pedido "${pedido.titulo}" eliminado`);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// POST /api/pedidos/:id/votos  { type: 'up' | 'down' }
// Um voto por utilizador: repetir o mesmo voto retira-o; o outro tipo substitui-o.
router.post('/:id/votos', autenticar, async (req, res, next) => {
  try {
    const tipo = TIPO_VOTO_API_PARA_DB[req.body.type];
    if (!tipo) return res.status(400).json({ error: 'Tipo de voto inválido.' });
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;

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
    res.json((await montarDTOs([pedido]))[0]);
  } catch (err) {
    next(err);
  }
});

// POST /api/pedidos/:id/comentarios  { text }
router.post('/:id/comentarios', autenticar, async (req, res, next) => {
  try {
    const texto = String(req.body.text || '').trim();
    if (!texto) return res.status(400).json({ error: 'O comentário não pode estar vazio.' });
    const pedido = await pedidoOu404(req, res);
    if (!pedido) return;
    await Comentario.create({ pedidoId: pedido._id, autorId: req.utilizador.id, texto, dataHora: new Date() });
    res.status(201).json((await montarDTOs([pedido]))[0]);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
