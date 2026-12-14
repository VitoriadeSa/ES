const express = require('express');
const bcrypt = require('bcryptjs');
const { Utilizador, Perfil } = require('../models');
const { GESTOR, assinar, autenticar } = require('../auth');
const { emailValido, nomeDeEmail } = require('../mappers');

const router = express.Router();

function respostaUtilizador(utilizador, perfilNome) {
  return {
    id: String(utilizador._id),
    email: utilizador.email,
    nome: utilizador.nome,
    role: perfilNome,
  };
}

// POST /api/auth/register  { email, password }
// O primeiro utilizador registado fica Gestor de Produto; os seguintes ficam Cliente.
router.post('/register', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!emailValido(email)) return res.status(400).json({ error: 'Email inválido.' });
    if (password.length < 6) {
      return res.status(400).json({ error: 'A palavra-passe deve ter pelo menos 6 caracteres.' });
    }
    if (await Utilizador.exists({ email })) {
      return res.status(409).json({ error: 'Já existe uma conta com este email.' });
    }

    const gestor = await Perfil.findOne({ nome: GESTOR });
    const cliente = await Perfil.findOne({ nome: 'Cliente' });
    if (!gestor || !cliente) {
      return res.status(500).json({ error: 'Perfis em falta. Execute database/mongo_init.js.' });
    }
    const jaExisteGestor = await Utilizador.exists({ perfilId: gestor._id });
    const perfil = jaExisteGestor ? cliente : gestor;

    const utilizador = await Utilizador.create({
      nome: nomeDeEmail(email),
      email,
      passwordHash: await bcrypt.hash(password, 10),
      perfilId: perfil._id,
    });
    res.status(201).json({
      token: assinar(utilizador, perfil.nome),
      user: respostaUtilizador(utilizador, perfil.nome),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login  { email, password }
router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const utilizador = await Utilizador.findOne({ email }).populate('perfilId');
    const valido = utilizador && (await bcrypt.compare(password, utilizador.passwordHash));
    if (!valido) return res.status(401).json({ error: 'Email ou palavra-passe incorretos.' });
    res.json({
      token: assinar(utilizador, utilizador.perfilId.nome),
      user: respostaUtilizador(utilizador, utilizador.perfilId.nome),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', autenticar, async (req, res, next) => {
  try {
    const utilizador = await Utilizador.findById(req.utilizador.id).populate('perfilId');
    if (!utilizador) return res.status(401).json({ error: 'Utilizador não encontrado.' });
    res.json({ user: respostaUtilizador(utilizador, utilizador.perfilId.nome) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/auth/me
router.patch('/me', autenticar, async (req, res, next) => {
  try {
    const nome = String(req.body.nome || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const passwordAtual = String(req.body.passwordAtual || '');
    const novaPassword = String(req.body.novaPassword || '');

    if (!nome || nome.length > 100) {
      return res.status(400).json({ error: 'O nome é obrigatório e deve ter até 100 caracteres.' });
    }
    if (!emailValido(email)) return res.status(400).json({ error: 'Email inválido.' });
    if (!!passwordAtual !== !!novaPassword) {
      return res.status(400).json({ error: 'Indique a palavra-passe atual e a nova palavra-passe.' });
    }
    if (novaPassword && novaPassword.length < 6) {
      return res.status(400).json({ error: 'A nova palavra-passe deve ter pelo menos 6 caracteres.' });
    }

    const utilizador = await Utilizador.findById(req.utilizador.id);
    if (!utilizador) return res.status(401).json({ error: 'Utilizador não encontrado.' });

    if (email !== utilizador.email && await Utilizador.exists({ email, _id: { $ne: utilizador._id } })) {
      return res.status(409).json({ error: 'Já existe uma conta com este email.' });
    }
    if (novaPassword && !(await bcrypt.compare(passwordAtual, utilizador.passwordHash))) {
      return res.status(400).json({ error: 'A palavra-passe atual está incorreta.' });
    }

    utilizador.nome = nome;
    utilizador.email = email;
    if (novaPassword) utilizador.passwordHash = await bcrypt.hash(novaPassword, 10);
    await utilizador.save();
    await utilizador.populate('perfilId');

    res.json({ user: respostaUtilizador(utilizador, utilizador.perfilId.nome) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
