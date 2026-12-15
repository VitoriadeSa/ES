const express = require('express');
const mongoose = require('mongoose');
const {
  Workspace,
  Equipa,
  MembroEquipa,
  Utilizador,
  Perfil,
  Alteracao,
  Historico,
  Software,
} = require('../models');
const { GESTOR, autenticar, exigirPerfil } = require('../auth');

const router = express.Router();
const PERFIS_UTILIZADOR = ['Cliente', 'Developer', GESTOR];
const MAX_NOME_WORKSPACE = 50;
const MAX_MEMBROS_EQUIPA = 12;
const ERRO_LIMITE_MEMBROS = `Uma equipa pode ter no máximo ${MAX_MEMBROS_EQUIPA} membros.`;
const ERRO_TAMANHO_NOME_WORKSPACE = `O nome do workspace deve ter entre 1 e ${MAX_NOME_WORKSPACE} caracteres.`;

async function registarAlteracao(workspaceId, utilizadorId, entidade, acao, descricao) {
  await Alteracao.create({ workspaceId, utilizadorId, entidade, acao, descricao, dataHora: new Date() });
  await Historico.create({
    workspaceId,
    entidade,
    acao,
    autor: utilizadorId,
    conteudoAnterior: descricao ? { descricao } : null,
    data: new Date(),
  });
}

async function equipaDTO(equipa) {
  const membros = await MembroEquipa.find({ equipaId: equipa._id })
    .populate('utilizadorId', 'nome email');
  return {
    id: String(equipa._id),
    nome: equipa.nome,
    workspaceId: String(equipa.workspaceId),
    membros: membros
      .filter((m) => m.utilizadorId)
      .map((m) => ({
        id: String(m.utilizadorId._id),
        nome: m.utilizadorId.nome,
        email: m.utilizadorId.email,
        papel: m.papel,
      })),
  };
}

async function podeGerirWorkspace(req, workspace) {
  return req.utilizador.perfil === GESTOR || String(workspace.criadoPor || '') === req.utilizador.id;
}

async function podeAcederWorkspace(req, workspace) {
  if (await podeGerirWorkspace(req, workspace)) return true;
  const equipas = await Equipa.find({ workspaceId: workspace._id }).select('_id');
  return Boolean(await MembroEquipa.exists({
    utilizadorId: req.utilizador.id,
    equipaId: { $in: equipas.map((e) => e._id) },
  }));
}

router.get('/', autenticar, async (req, res, next) => {
  try {
    const associacoes = await MembroEquipa.find({ utilizadorId: req.utilizador.id }).select('equipaId');
    const equipasIds = associacoes.map((m) => m.equipaId);
    const equipasAssociadas = await Equipa.find({ _id: { $in: equipasIds } }).select('workspaceId');
    const workspaceIds = [...new Set(equipasAssociadas.map((e) => String(e.workspaceId)))];

    const workspaces = await Workspace.find({
      $or: [
        { criadoPor: req.utilizador.id },
        { _id: { $in: workspaceIds } },
      ],
    }).sort({ nome: 1 });

    res.json(workspaces.map((w) => ({
      id: String(w._id),
      nome: w.nome,
      descricao: w.descricao || '',
      criadoPor: w.criadoPor ? String(w.criadoPor) : null,
    })));
  } catch (err) {
    next(err);
  }
});

router.get('/membros', autenticar, async (req, res, next) => {
  try {
    let filtro = {};
    if (req.utilizador.perfil !== GESTOR) {
      const [associacoes, workspacesCriados] = await Promise.all([
        MembroEquipa.find({ utilizadorId: req.utilizador.id }).select('equipaId'),
        Workspace.find({ criadoPor: req.utilizador.id }).select('_id'),
      ]);
      const equipasIds = associacoes.map((membro) => membro.equipaId);
      const equipasAssociadas = equipasIds.length
        ? await Equipa.find({ _id: { $in: equipasIds } }).select('workspaceId')
        : [];
      const workspaceIds = [...new Set([
        ...workspacesCriados.map((workspace) => String(workspace._id)),
        ...equipasAssociadas.map((equipa) => String(equipa.workspaceId)),
      ])];
      const equipasWorkspace = workspaceIds.length
        ? await Equipa.find({ workspaceId: { $in: workspaceIds } }).select('_id')
        : [];
      const membrosWorkspace = equipasWorkspace.length
        ? await MembroEquipa.find({
          equipaId: { $in: equipasWorkspace.map((equipa) => equipa._id) },
        }).select('utilizadorId')
        : [];
      const utilizadorIds = [...new Set([
        req.utilizador.id,
        ...membrosWorkspace.map((membro) => String(membro.utilizadorId)),
      ])];
      filtro = { _id: { $in: utilizadorIds } };
    }

    const utilizadores = await Utilizador.find(filtro, 'nome email perfilId')
      .populate('perfilId', 'nome')
      .sort({ nome: 1 });
    res.json(utilizadores.map((u) => ({
      id: String(u._id),
      nome: u.nome,
      email: u.email,
      role: u.perfilId?.nome || '',
    })));
  } catch (err) {
    next(err);
  }
});

router.put('/membros/:membroId/perfil', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.membroId)) {
      return res.status(400).json({ error: 'Utilizador inválido.' });
    }
    if (req.params.membroId === req.utilizador.id) {
      return res.status(403).json({ error: 'Não pode alterar o seu próprio perfil.' });
    }
    const role = req.body.role;
    if (!PERFIS_UTILIZADOR.includes(role)) {
      return res.status(400).json({ error: 'O perfil selecionado é inválido.' });
    }
    const [utilizador, perfil] = await Promise.all([
      Utilizador.findById(req.params.membroId),
      Perfil.findOne({ nome: role }),
    ]);
    if (!utilizador) return res.status(404).json({ error: 'Utilizador não encontrado.' });
    if (!perfil) return res.status(500).json({ error: 'Perfil em falta. Execute database/mongo_init.js.' });

    utilizador.perfilId = perfil._id;
    await utilizador.save();
    res.json({ id: String(utilizador._id), role: perfil.nome });
  } catch (err) {
    next(err);
  }
});

router.post('/', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const nome = String(req.body.nome || '').trim();
    const descricao = String(req.body.descricao || '').trim();
    const softwareNome = String(req.body.softwareNome || '').trim();
    if (!nome) return res.status(400).json({ error: 'O nome do workspace é obrigatório.' });
    if (nome.length > MAX_NOME_WORKSPACE) {
      return res.status(400).json({ error: ERRO_TAMANHO_NOME_WORKSPACE });
    }
    if (!softwareNome) return res.status(400).json({ error: 'O nome do software é obrigatório.' });

    const workspace = await Workspace.create({ nome, descricao, criadoPor: req.utilizador.id });
    let software;
    try {
      software = await Software.create({
        workspaceId: workspace._id,
        nome: softwareNome,
        estado: 'ATIVO',
      });
    } catch (err) {
      await workspace.deleteOne();
      throw err;
    }
    await registarAlteracao(workspace._id, req.utilizador.id, 'Workspace', 'criar', `Workspace "${nome}" criado`);
    res.status(201).json({
      id: String(workspace._id),
      nome: workspace.nome,
      descricao: workspace.descricao || '',
      software: { id: String(software._id), nome: software.nome },
    });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const workspace = await Workspace.findById(req.params.id);
    if (!workspace) return res.status(404).json({ error: 'Workspace não encontrado.' });
    if (!(await podeGerirWorkspace(req, workspace))) return res.status(403).json({ error: 'Sem permissão.' });

    const nomeAnterior = workspace.nome;
    const nome = req.body.nome !== undefined ? String(req.body.nome).trim() : workspace.nome;
    const descricao = req.body.descricao !== undefined ? String(req.body.descricao).trim() : workspace.descricao;
    if (!nome) return res.status(400).json({ error: 'O nome do workspace é obrigatório.' });
    if (nome.length > MAX_NOME_WORKSPACE) {
      return res.status(400).json({ error: ERRO_TAMANHO_NOME_WORKSPACE });
    }
    workspace.nome = nome;
    workspace.descricao = descricao;
    await workspace.save();
    await registarAlteracao(workspace._id, req.utilizador.id, 'Workspace', 'editar', `Workspace "${nomeAnterior}" alterado para "${nome}"`);
    res.json({ id: String(workspace._id), nome: workspace.nome, descricao: workspace.descricao || '' });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const workspace = await Workspace.findById(req.params.id);
    if (!workspace) return res.status(404).json({ error: 'Workspace não encontrado.' });
    if (!(await podeGerirWorkspace(req, workspace))) return res.status(403).json({ error: 'Sem permissão.' });

    const equipas = await Equipa.find({ workspaceId: workspace._id }).select('_id');
    await MembroEquipa.deleteMany({ equipaId: { $in: equipas.map((e) => e._id) } });
    await Equipa.deleteMany({ workspaceId: workspace._id });
    await Software.deleteMany({ workspaceId: workspace._id });
    await Alteracao.deleteMany({ workspaceId: workspace._id });
    await Historico.deleteMany({ workspaceId: workspace._id });
    await workspace.deleteOne();
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

router.get('/:id/equipas', autenticar, async (req, res, next) => {
  try {
    const workspace = await Workspace.findById(req.params.id);
    if (!workspace) return res.status(404).json({ error: 'Workspace não encontrado.' });
    if (!(await podeAcederWorkspace(req, workspace))) return res.status(403).json({ error: 'Sem acesso a este workspace.' });
    const equipas = await Equipa.find({ workspaceId: workspace._id }).sort({ nome: 1 });
    res.json(await Promise.all(equipas.map(equipaDTO)));
  } catch (err) {
    next(err);
  }
});

router.post('/:id/equipas', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const workspace = await Workspace.findById(req.params.id);
    if (!workspace) return res.status(404).json({ error: 'Workspace não encontrado.' });
    if (!(await podeGerirWorkspace(req, workspace))) return res.status(403).json({ error: 'Sem permissão.' });

    if (req.body.equipaId) {
      const equipaExistente = await Equipa.findById(req.body.equipaId);
      if (!equipaExistente) return res.status(404).json({ error: 'Equipa não encontrada.' });
      equipaExistente.workspaceId = workspace._id;
      await equipaExistente.save();
      await registarAlteracao(workspace._id, req.utilizador.id, 'Equipa', 'associar', `Equipa "${equipaExistente.nome}" associada`);
      return res.status(201).json(await equipaDTO(equipaExistente));
    }

    const nome = String(req.body.nome || '').trim();
    if (!nome) return res.status(400).json({ error: 'O nome da equipa é obrigatório.' });
    const membros = Array.isArray(req.body.membros) ? req.body.membros : [];
    const membroIds = membros
      .map((membro) => (typeof membro === 'string' ? membro : membro?.id))
      .filter(Boolean);
    if (new Set(membroIds.map((id) => String(id).toLowerCase())).size > MAX_MEMBROS_EQUIPA) {
      return res.status(400).json({ error: ERRO_LIMITE_MEMBROS });
    }

    const equipa = await Equipa.create({ nome, workspaceId: workspace._id });
    for (const membro of membros) {
      const utilizadorId = typeof membro === 'string' ? membro : membro.id;
      const papel = typeof membro === 'string' ? 'DEVELOPER' : (membro.papel || 'DEVELOPER');
      if (utilizadorId) {
        await MembroEquipa.updateOne(
          { equipaId: equipa._id, utilizadorId },
          { $set: { equipaId: equipa._id, utilizadorId, papel } },
          { upsert: true }
        );
      }
    }

    await registarAlteracao(workspace._id, req.utilizador.id, 'Equipa', 'criar', `Equipa "${nome}" criada`);
    res.status(201).json(await equipaDTO(equipa));
  } catch (err) {
    next(err);
  }
});

router.put('/:workspaceId/equipas/:equipaId', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const [workspace, equipa] = await Promise.all([
      Workspace.findById(req.params.workspaceId),
      Equipa.findById(req.params.equipaId),
    ]);
    if (!workspace) return res.status(404).json({ error: 'Workspace não encontrado.' });
    if (!equipa || String(equipa.workspaceId) !== req.params.workspaceId) {
      return res.status(404).json({ error: 'Equipa não encontrada.' });
    }
    if (!(await podeGerirWorkspace(req, workspace))) return res.status(403).json({ error: 'Sem permissão.' });

    const nome = req.body.nome !== undefined ? String(req.body.nome).trim() : equipa.nome;
    if (!nome) return res.status(400).json({ error: 'O nome da equipa é obrigatório.' });
    const nomeAnterior = equipa.nome;
    equipa.nome = nome;
    await equipa.save();
    await registarAlteracao(workspace._id, req.utilizador.id, 'Equipa', 'editar', `Equipa "${nomeAnterior}" alterada para "${nome}"`);
    res.json(await equipaDTO(equipa));
  } catch (err) {
    next(err);
  }
});

router.delete('/:workspaceId/equipas/:equipaId', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const [workspace, equipa] = await Promise.all([
      Workspace.findById(req.params.workspaceId),
      Equipa.findById(req.params.equipaId),
    ]);
    if (!workspace) return res.status(404).json({ error: 'Workspace não encontrado.' });
    if (!equipa || String(equipa.workspaceId) !== req.params.workspaceId) {
      return res.status(404).json({ error: 'Equipa não encontrada.' });
    }
    if (!(await podeGerirWorkspace(req, workspace))) return res.status(403).json({ error: 'Sem permissão.' });
    await MembroEquipa.deleteMany({ equipaId: equipa._id });
    await registarAlteracao(workspace._id, req.utilizador.id, 'Equipa', 'eliminar', `Equipa "${equipa.nome}" eliminada`);
    await equipa.deleteOne();
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

router.put('/:workspaceId/equipas/:equipaId/membros', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const { acao, membroId, equipaDestinoId, papel } = req.body;
    const [workspace, equipa] = await Promise.all([
      Workspace.findById(req.params.workspaceId),
      Equipa.findById(req.params.equipaId),
    ]);
    if (!workspace) return res.status(404).json({ error: 'Workspace não encontrado.' });
    if (!equipa || String(equipa.workspaceId) !== req.params.workspaceId) {
      return res.status(404).json({ error: 'Equipa não encontrada.' });
    }
    if (!(await podeGerirWorkspace(req, workspace))) return res.status(403).json({ error: 'Sem permissão.' });
    if (!membroId) return res.status(400).json({ error: 'O membro é obrigatório.' });

    if (acao === 'adicionar') {
      const jaAssociado = await MembroEquipa.exists({ equipaId: equipa._id, utilizadorId: membroId });
      if (!jaAssociado && await MembroEquipa.countDocuments({ equipaId: equipa._id }) >= MAX_MEMBROS_EQUIPA) {
        return res.status(400).json({ error: ERRO_LIMITE_MEMBROS });
      }
      await MembroEquipa.updateOne(
        { equipaId: equipa._id, utilizadorId: membroId },
        { $set: { papel: papel || 'DEVELOPER' } },
        { upsert: true }
      );
    } else if (acao === 'remover') {
      await MembroEquipa.deleteOne({ equipaId: equipa._id, utilizadorId: membroId });
    } else if (acao === 'trocar') {
      if (!equipaDestinoId) return res.status(400).json({ error: 'A equipa de destino é obrigatória.' });
      const destino = await Equipa.findById(equipaDestinoId);
      if (!destino || String(destino.workspaceId) !== req.params.workspaceId) {
        return res.status(404).json({ error: 'Equipa de destino não encontrada.' });
      }
      const jaAssociadoNoDestino = await MembroEquipa.exists({ equipaId: destino._id, utilizadorId: membroId });
      if (!jaAssociadoNoDestino && await MembroEquipa.countDocuments({ equipaId: destino._id }) >= MAX_MEMBROS_EQUIPA) {
        return res.status(400).json({ error: ERRO_LIMITE_MEMBROS });
      }
      await MembroEquipa.deleteOne({ equipaId: equipa._id, utilizadorId: membroId });
      await MembroEquipa.updateOne(
        { equipaId: destino._id, utilizadorId: membroId },
        { $set: { papel: papel || 'DEVELOPER' } },
        { upsert: true }
      );
    } else {
      return res.status(400).json({ error: 'Ação inválida.' });
    }

    await registarAlteracao(workspace._id, req.utilizador.id, 'Equipa', acao, `Ação "${acao}" executada na equipa "${equipa.nome}"`);
    res.json(await equipaDTO(equipa));
  } catch (err) {
    next(err);
  }
});

router.delete('/:workspaceId/equipas/:equipaId/membros/:membroId', autenticar, exigirPerfil(GESTOR), async (req, res, next) => {
  try {
    const [workspace, equipa] = await Promise.all([
      Workspace.findById(req.params.workspaceId),
      Equipa.findById(req.params.equipaId),
    ]);
    if (!workspace) return res.status(404).json({ error: 'Workspace não encontrado.' });
    if (!equipa || String(equipa.workspaceId) !== req.params.workspaceId) {
      return res.status(404).json({ error: 'Equipa não encontrada.' });
    }
    if (!(await podeGerirWorkspace(req, workspace))) return res.status(403).json({ error: 'Sem permissão.' });
    await MembroEquipa.deleteOne({ equipaId: equipa._id, utilizadorId: req.params.membroId });
    await registarAlteracao(workspace._id, req.utilizador.id, 'Equipa', 'remover', `Membro removido da equipa "${equipa.nome}"`);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

router.get('/:id/historico', autenticar, async (req, res, next) => {
  try {
    const workspace = await Workspace.findById(req.params.id);
    if (!workspace) return res.status(404).json({ error: 'Workspace não encontrado.' });
    if (!(await podeAcederWorkspace(req, workspace))) return res.status(403).json({ error: 'Sem acesso a este workspace.' });
    const historicos = await Historico.find({ workspaceId: req.params.id })
      .populate('autor', 'nome email')
      .sort({ data: -1 });
    if (historicos.length) {
      return res.json(historicos.map((h) => ({
        id: String(h._id),
        autor: h.autor ? { id: String(h.autor._id), nome: h.autor.nome, email: h.autor.email } : null,
        entidade: h.entidade,
        acao: h.acao,
        descricao: h.conteudoAnterior?.descricao || '',
        conteudoAnterior: h.conteudoAnterior,
        dataHora: h.data,
      })));
    }
    const alteracoes = await Alteracao.find({ workspaceId: req.params.id })
      .populate('utilizadorId', 'nome email')
      .sort({ dataHora: -1 });
    res.json(alteracoes.map((h) => ({
      id: String(h._id),
      autor: h.utilizadorId ? { id: String(h.utilizadorId._id), nome: h.utilizadorId.nome, email: h.utilizadorId.email } : null,
      entidade: h.entidade,
      acao: h.acao,
      descricao: h.descricao,
      dataHora: h.dataHora,
    })));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
