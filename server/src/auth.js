const jwt = require('jsonwebtoken');

const GESTOR = 'Gestor de Produto';

function assinar(utilizador, perfilNome) {
  return jwt.sign({ sub: String(utilizador._id), perfil: perfilNome }, process.env.JWT_SECRET, {
    expiresIn: '8h',
  });
}

// Middleware: exige um token válido (cabeçalho Authorization: Bearer <token>)
function autenticar(req, res, next) {
  const cabecalho = req.headers.authorization || '';
  const token = cabecalho.startsWith('Bearer ') ? cabecalho.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Sessão não iniciada.' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.utilizador = { id: payload.sub, perfil: payload.perfil };
    next();
  } catch {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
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
