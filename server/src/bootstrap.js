const { Perfil, Workspace, Software } = require('./models');

const PERFIS_BASE = [
  { nome: 'Cliente', descricao: 'Submete e vota pedidos de funcionalidades' },
  { nome: 'Developer', descricao: 'Consulta o backlog e atualiza o estado das funcionalidades' },
  { nome: 'Gestor de Produto', descricao: 'Gere workspaces, equipas, backlog e releases' },
];

// Garante os perfis e um workspace com software por omissão (a aplicação,
// por agora, trabalha com um único workspace). É seguro correr em cada arranque.
async function garantirDadosBase() {
  for (const perfil of PERFIS_BASE) {
    await Perfil.updateOne({ nome: perfil.nome }, { $setOnInsert: perfil }, { upsert: true });
  }
  let workspace = await Workspace.findOne().sort({ _id: 1 });
  if (!workspace) workspace = await Workspace.create({ nome: 'Workspace 1' });
  let software = await Software.findOne({ workspaceId: workspace._id });
  if (!software) {
    software = await Software.create({ workspaceId: workspace._id, nome: 'NexusEng', estado: 'ATIVO' });
  }
  return { workspace, software };
}

module.exports = { garantirDadosBase };
