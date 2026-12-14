// Funções puras (sem base de dados) que convertem entre o formato da API
// (usado pelo front-end) e o formato guardado no MongoDB.

const ESTADO_API_PARA_DB = { PENDING: 'PENDENTE', APPROVED: 'APROVADO', REJECTED: 'REJEITADO' };
const ESTADO_DB_PARA_API = Object.fromEntries(
  Object.entries(ESTADO_API_PARA_DB).map(([api, db]) => [db, api])
);
const TIPO_VOTO_API_PARA_DB = { up: 'A_FAVOR', down: 'CONTRA' };
const TIPO_VOTO_DB_PARA_API = Object.fromEntries(
  Object.entries(TIPO_VOTO_API_PARA_DB).map(([api, db]) => [db, api])
);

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

function toComentarioDTO(comentario, autorNome, mencionados = [], podeGerir = false) {
  return {
    id: String(comentario._id),
    author: autorNome,
    time: formatarHora(comentario.dataHora),
    text: comentario.texto,
    replyToId: comentario.respostaAId ? String(comentario.respostaAId) : null,
    mentions: mencionados,
    mencoes: mencionados,
    mentionIds: (comentario.mencoes || []).map(String),
    canEdit: podeGerir,
    canDelete: podeGerir,
  };
}

// Última sugestão de prioridade gerada pela IA (C5-US-01), ou null
function ultimaSugestao(pedido) {
  const lista = pedido.sugestoesIA || [];
  const s = lista[lista.length - 1];
  if (!s) return null;
  return { priority: s.prioridadeRecomendada, justification: s.justificacao || '', generatedAt: s.dataGeracao };
}

function toPedidoDTO(
  pedido,
  { tags = [], upvotes = 0, downvotes = 0, comentarios = [], autorNome = '', permissoes = {}, meuVoto = null, podeVotar = false, motivoVoto = '' } = {}
) {
  return {
    id: String(pedido._id),
    ref: refFromId(pedido._id),
    title: pedido.titulo,
    tag: tags[0] || '', // compatibilidade: primeira etiqueta
    tags,
    description: pedido.descricao || '',
    featureId: pedido.funcionalidadeId ? String(pedido.funcionalidadeId) : '',
    status: ESTADO_DB_PARA_API[pedido.estado] || pedido.estado,
    authorId: String(pedido.autorId),
    author: autorNome,
    createdAt: pedido.dataCriacao,
    versions: (pedido.versoes || []).map((v) => ({
      number: v.numero,
      title: v.titulo,
      description: v.descricao || '',
      date: v.data,
    })),
    votes: upvotes,
    upvotes,
    downvotes,
    comments: comentarios,
    myVote: meuVoto ? TIPO_VOTO_DB_PARA_API[meuVoto] || null : null,
    canVote: !!podeVotar,
    voteReason: podeVotar ? '' : motivoVoto,
    aiSuggestion: ultimaSugestao(pedido),
    canEdit: !!permissoes.podeEditar,
    canDelete: !!permissoes.podeEliminar,
    canTag: !!permissoes.podeEtiquetar,
    canDecide: !!permissoes.podeDecidir,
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