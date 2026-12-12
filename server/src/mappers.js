// Funções puras (sem base de dados) que convertem entre o formato da API
// (usado pelo front-end) e o formato guardado no MongoDB.

const ESTADO_API_PARA_DB = { PENDING: 'PENDENTE', APPROVED: 'APROVADO', REJECTED: 'REJEITADO' };
const ESTADO_DB_PARA_API = Object.fromEntries(
  Object.entries(ESTADO_API_PARA_DB).map(([api, db]) => [db, api])
);
const TIPO_VOTO_API_PARA_DB = { up: 'A_FAVOR', down: 'CONTRA' };

// Identificador curto para mostrar no ecrã, por exemplo "#3F2A"
function refFromId(id) {
  return '#' + String(id).slice(-4).toUpperCase();
}

function nomeDeEmail(email) {
  return String(email).split('@')[0];
}

function emailValido(email) {
  return typeof email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

function formatarHora(data) {
  return new Date(data).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
}

function toComentarioDTO(comentario, autorNome, mencionados = []) {
  return {
    id: String(comentario._id),
    author: autorNome,
    time: formatarHora(comentario.dataHora),
    text: comentario.texto,
    mentions: mencionados,
    mencoes: mencionados,
  };
}

function toPedidoDTO(pedido, { tag = '', upvotes = 0, downvotes = 0, comentarios = [] } = {}) {
  return {
    id: String(pedido._id),
    ref: refFromId(pedido._id),
    title: pedido.titulo,
    tag,
    description: pedido.descricao || '',
    status: ESTADO_DB_PARA_API[pedido.estado] || pedido.estado,
    votes: upvotes,
    upvotes,
    downvotes,
    comments: comentarios,
  };
}

module.exports = {
  ESTADO_API_PARA_DB,
  ESTADO_DB_PARA_API,
  TIPO_VOTO_API_PARA_DB,
  refFromId,
  nomeDeEmail,
  emailValido,
  formatarHora,
  toComentarioDTO,
  toPedidoDTO,
};
