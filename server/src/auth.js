const jwt = require('jsonwebtoken');
const { Utilizador } = require('./models');

const GESTOR = 'Gestor de Produto';

function assinar(utilizador, perfilNome) {
  return jwt.sign({ sub: String(utilizador._id), perfil: perfilNome }, process.env.JWT_SECRET, {
    expiresIn: '8h',
  });
}

// Middleware: exige um token válido (cabeçalho Authorization: Bearer <token>)
async function autenticar(req, res, next) {
  const cabecalho = req.headers.authorization || '';
  const token = cabecalho.startsWith('Bearer ') ? cabecalho.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Sessão não iniciada.' });
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
  }
  try {
    const utilizador = await Utilizador.findById(payload.sub).populate('perfilId');
    if (!utilizador || !utilizador.perfilId) {
      return res.status(401).json({ error: 'Utilizador não encontrado.' });
    }
    req.utilizador = { id: String(utilizador._id), perfil: utilizador.perfilId.nome };
    return next();
  } catch (err) {
    return next(err);
  }
}

// Middleware: só deixa passar os perfis indicados
function exigirPerfil(...perfis) {
  return (req, res, next) =>
    perfis.includes(req.utilizador.perfil)
      ? next()
      : res.status(403).json({ error: 'Sem permissão para esta ação.' });
}

module.exports = { GESTOR, assinar, autenticar, exigirPerfil };
