const express = require('express');
const mongoose = require('mongoose');
const { Notificacao, Pedido, Software, Workspace } = require('../models');
const { autenticar } = require('../auth');

const router = express.Router();

router.get('/', autenticar, async (req, res, next) => {
  try {
    const filtro = { destinatarioId: req.utilizador.id };
    if (req.query.somenteNaoLidas === 'true') filtro.lida = false;
    let notificacoes = await Notificacao.find(filtro).sort({ dataHora: -1 });
    if (req.query.workspaceId && mongoose.isValidObjectId(req.query.workspaceId)) {
      const workspace = await Workspace.findById(req.query.workspaceId).select('_id');
      if (workspace) {
        const software = await Software.findOne({ workspaceId: workspace._id, estado: 'ATIVO' }).select('_id');
        if (software) {
          const pedidosIds = [...new Set(notificacoes
            .map((notificacao) => notificacao.pedidoId)
            .filter(Boolean)
            .map(String))];
          const pedidos = pedidosIds.length
            ? await Pedido.find({ _id: { $in: pedidosIds }, softwareId: software._id }).select('_id')
            : [];
          const pedidosDoWorkspace = new Set(pedidos.map((pedido) => String(pedido._id)));
          notificacoes = notificacoes.filter((notificacao) =>
            !notificacao.pedidoId || pedidosDoWorkspace.has(String(notificacao.pedidoId))
          );
        }
      }
    }
    res.json(notificacoes.map((notificacao) => ({
      id: String(notificacao._id),
      type: notificacao.tipo,
      tipo: notificacao.tipo,
      message: notificacao.mensagem,
      mensagem: notificacao.mensagem,
      read: notificacao.lida,
      lida: notificacao.lida,
      date: notificacao.dataHora,
      dataHora: notificacao.dataHora,
      pedidoId: notificacao.pedidoId ? String(notificacao.pedidoId) : null,
    })));
  } catch (err) {
    next(err);
  }
});

async function marcarComoLida(req, res, next) {
  try {
    const notificacao = await Notificacao.findOne({
      _id: req.params.id,
      destinatarioId: req.utilizador.id,
    });
    if (!notificacao) return res.status(404).json({ error: 'Notificação não encontrada.' });
    notificacao.lida = true;
    await notificacao.save();
    res.json({
      id: String(notificacao._id),
      type: notificacao.tipo,
      tipo: notificacao.tipo,
      message: notificacao.mensagem,
      mensagem: notificacao.mensagem,
      read: true,
      lida: true,
      date: notificacao.dataHora,
      dataHora: notificacao.dataHora,
      pedidoId: notificacao.pedidoId ? String(notificacao.pedidoId) : null,
    });
  } catch (err) {
    next(err);
  }
}

router.patch('/:id/lida', autenticar, marcarComoLida);
router.post('/:id/lida', autenticar, marcarComoLida);

router.patch('/:id/ler', autenticar, marcarComoLida);

module.exports = router;
