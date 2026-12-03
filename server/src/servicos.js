const { Software, Alteracao } = require('./models');

// O software com que a aplicação trabalha (um workspace, um software)
async function softwareAtual() {
  return Software.findOne({ estado: 'ATIVO' }).sort({ _id: 1 });
}

// Alteracao: histórico de auditoria (só se insere)
async function registarAlteracao(workspaceId, utilizadorId, entidade, acao, descricao) {
  return Alteracao.create({ workspaceId, utilizadorId, entidade, acao, descricao, dataHora: new Date() });
}

module.exports = { softwareAtual, registarAlteracao };
