const { Software, Alteracao } = require('./models');

const ESTADO_BACKLOG_POR_ESTADO_SPRINT = {
  POR_FAZER: 'POR_FAZER',
  EM_DESENVOLVIMENTO: 'EM_PROGRESSO',
  EM_TESTES: 'EM_PROGRESSO',
  CONCLUIDO: 'FEITO',
};

// O software com que a aplicação trabalha (um workspace, um software)
async function softwareAtual() {
  return Software.findOne({ estado: 'ATIVO' }).sort({ _id: 1 });
}

// Alteracao: histórico de auditoria (só se insere)
async function registarAlteracao(workspaceId, utilizadorId, entidade, acao, descricao) {
  return Alteracao.create({ workspaceId, utilizadorId, entidade, acao, descricao, dataHora: new Date() });
}

function atualizarCicloFuncionalidade(item, campo, estadoNovo) {
  const estadosAtivos = new Set(['EM_PROGRESSO', 'EM_DESENVOLVIMENTO', 'EM_TESTES']);
  const estadosConcluidos = new Set(['FEITO', 'CONCLUIDO']);
  const estadosAntes = [item.estado, item.estadoSprint];
  const estavaAtiva = estadosAntes.some((estado) => estadosAtivos.has(estado));
  const estavaConcluida = estadosAntes.some((estado) => estadosConcluidos.has(estado));

  item[campo] = estadoNovo;
  if (campo === 'estadoSprint' && ESTADO_BACKLOG_POR_ESTADO_SPRINT[estadoNovo]) {
    item.estado = ESTADO_BACKLOG_POR_ESTADO_SPRINT[estadoNovo];
  }
  const estadosDepois = [item.estado, item.estadoSprint];
  const estaAtiva = estadosDepois.some((estado) => estadosAtivos.has(estado));
  const estaConcluida = estadosDepois.some((estado) => estadosConcluidos.has(estado));
  const agora = new Date();

  if (estavaConcluida && !estaConcluida && estaAtiva) {
    item.dataInicioReal = agora;
    item.dataConclusao = undefined;
  } else if (!estavaConcluida && estaConcluida) {
    if (!item.dataInicioReal) item.dataInicioReal = agora;
    item.dataConclusao = agora;
  } else if (!estavaAtiva && estaAtiva && !estaConcluida) {
    item.dataInicioReal = agora;
    item.dataConclusao = undefined;
  } else if (!estaAtiva && !estaConcluida) {
    item.dataInicioReal = undefined;
    item.dataConclusao = undefined;
  }
}

module.exports = { softwareAtual, registarAlteracao, atualizarCicloFuncionalidade };
