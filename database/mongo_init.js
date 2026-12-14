// =====================================================================
// NexusEng: criação da base de dados MongoDB (a partir do diagrama de classes v3)
//
// Como executar (com o MongoDB a correr e o mongosh instalado):
//   mongosh "mongodb://localhost:27017" -f mongo_init.js
//
// O script é idempotente: pode ser executado várias vezes sem duplicar dados.
// =====================================================================

db = db.getSiblingDB('nexuseng');

// ---------- Tipos auxiliares para os validadores ($jsonSchema) ----------
const oid = { bsonType: 'objectId' };
const str = { bsonType: 'string' };
const num = { bsonType: ['int', 'long', 'double'] };
const date = { bsonType: 'date' };
const bool = { bsonType: 'bool' };
const enumOf = (...valores) => ({ bsonType: 'string', enum: valores });
const arrayOf = (items) => ({ bsonType: 'array', items });
const obj = (required, properties) => ({ bsonType: 'object', required, properties });

// ---------- Enumerações (iguais às do diagrama de classes) ----------
const EstadoPedido = enumOf('PENDENTE', 'APROVADO', 'REJEITADO');
const TipoVoto = enumOf('A_FAVOR', 'CONTRA');
const EstadoFuncionalidade = enumOf('POR_FAZER', 'EM_PROGRESSO', 'FEITO');
const Nivel = enumOf('ALTO', 'MEDIO', 'BAIXO');
const EstadoSprint = enumOf('PLANEADA', 'EM_CURSO', 'CONCLUIDA');
const EstadoRelease = enumOf('PLANEADA', 'EM_PROGRESSO', 'LANCADA');
const EstadoSoftware = enumOf('ATIVO', 'ARQUIVADO');
const EstadoMarco = enumOf('PLANEADO', 'ATINGIDO');
const EstadoImplementacao = enumOf('EM_CURSO', 'CONCLUIDA');
const PapelScrum = enumOf('PRODUCT_OWNER', 'SCRUM_MASTER', 'DEVELOPER');
const TipoNotificacao = enumOf('ALTERACAO', 'MENCAO');

// ---------- Criação (ou atualização) de uma coleção com validação ----------
function colecao(nome, required, properties) {
  const validator = {
    $jsonSchema: { bsonType: 'object', required, properties: { _id: oid, ...properties } },
  };
  if (db.getCollectionNames().includes(nome)) {
    db.runCommand({ collMod: nome, validator, validationLevel: 'strict' });
  } else {
    db.createCollection(nome, { validator });
  }
}

// =====================================================================
// COLEÇÕES
// =====================================================================

// Perfil: Cliente, Developer, Gestor de Produto
colecao('perfis', ['nome'], {
  nome: str,
  descricao: str,
});

// Utilizador (a palavra-passe guarda-se SEMPRE com hash, nunca em texto simples)
colecao('utilizadores', ['nome', 'email', 'passwordHash', 'perfilId'], {
  nome: str,
  email: { bsonType: 'string', pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' },
  passwordHash: str,
  perfilId: oid,
});

colecao('workspaces', ['nome'], {
  nome: str,
  descricao: str,
  criadoPor: oid,
});

// Software (1 para 1 com Workspace: workspaceId é único)
colecao('softwares', ['workspaceId', 'nome', 'estado'], {
  workspaceId: oid,
  nome: str,
  descricao: str,
  versaoAtual: str,
  repositorioUrl: str,
  estado: EstadoSoftware,
});

colecao('equipas', ['workspaceId', 'nome'], {
  workspaceId: oid,
  nome: str,
});

colecao('historicos', ['workspaceId', 'entidade', 'acao', 'autor'], {
  workspaceId: oid,
  entidade: str,
  acao: str,
  autor: oid,
  conteudoAnterior: { bsonType: 'object' },
  data: date,
});

// MembroEquipa (classe de associação entre Utilizador e Equipa)
colecao('membros_equipa', ['equipaId', 'utilizadorId', 'papel'], {
  equipaId: oid,
  utilizadorId: oid,
  papel: PapelScrum,
});

colecao('etiquetas', ['softwareId', 'nome'], {
  softwareId: oid,
  nome: str,
});

// Pedido: as versões e as sugestões de IA vão embutidas (poucas e sempre lidas com o pedido)
colecao('pedidos', ['softwareId', 'autorId', 'titulo', 'estado', 'dataCriacao'], {
  softwareId: oid,
  autorId: oid,
  funcionalidadeId: oid,     // funcionalidade opcional associada ao pedido
  titulo: str,
  descricao: str,
  estado: EstadoPedido,
  dataCriacao: date,
  etiquetaIds: arrayOf(oid),
  versoes: arrayOf(obj(['numero', 'titulo', 'data'], {
    numero: num, titulo: str, descricao: str, data: date,
  })),
  sugestoesIA: arrayOf(obj(['prioridadeRecomendada', 'dataGeracao'], {
    prioridadeRecomendada: num, justificacao: str, dataGeracao: date,
  })),
});

// Voto (um por utilizador e pedido: índice único mais abaixo)
colecao('votos', ['pedidoId', 'utilizadorId', 'tipo', 'data'], {
  pedidoId: oid,
  utilizadorId: oid,
  tipo: TipoVoto,
  data: date,
});

// Comentário (ilimitados, por isso ficam numa coleção própria)
colecao('comentarios', ['pedidoId', 'autorId', 'texto', 'dataHora'], {
  pedidoId: oid,
  autorId: oid,
  texto: str,
  dataHora: date,
  respostaAId: oid,          // comentário a que responde (opcional)
  mencoes: arrayOf(oid),     // utilizadores mencionados com @
});

colecao('notificacoes', ['destinatarioId', 'tipo', 'mensagem', 'lida', 'dataHora'], {
  destinatarioId: oid,
  tipo: TipoNotificacao,
  mensagem: str,
  lida: bool,
  dataHora: date,
});

colecao('sprints', ['workspaceId', 'nome', 'dataInicio', 'dataFim', 'estado'], {
  workspaceId: oid,
  nome: str,
  dataInicio: date,
  dataFim: date,
  estado: EstadoSprint,
});

// Backlog (hierarquia): tipo PRODUCT (ligado ao software) ou SPRINT (ligado a uma sprint)
colecao('backlogs', ['tipo'], {
  tipo: enumOf('PRODUCT', 'SPRINT'),
  softwareId: oid,           // só para PRODUCT
  sprintId: oid,             // só para SPRINT
  itens: arrayOf(oid),       // só para SPRINT: ids de funcionalidades
});

// Funcionalidade (item do Product Backlog)
colecao('funcionalidades', ['backlogId', 'titulo', 'estado', 'posicao'], {
  backlogId: oid,            // Product Backlog a que pertence
  titulo: str,
  descricao: str,
  implementacaoUrl: str,     // URL da implementação associada ao item
  estado: EstadoFuncionalidade,
  posicao: num,
  pedidoId: oid,             // pedido que a originou (opcional)
  dependencias: arrayOf(oid),
  releaseId: oid,            // opcional (0..1)
  sprintId: oid,             // sprint atual (opcional)
  dataInicioReal: date,
  dataConclusao: date,
  impacto: Nivel,
  esforco: Nivel,
  equipaId: oid,             // equipa responsável (opcional)
  membroId: oid,             // membro responsável (opcional)
  dataInicio: date,
  dataFim: date,
});

// Release: os marcos (composição) vão embutidos
colecao('releases', ['softwareId', 'nome', 'estado'], {
  softwareId: oid,
  nome: str,
  descricao: str,
  dataInicio: date,
  dataPrevistaLancamento: date,
  estado: EstadoRelease,
  marcos: arrayOf(obj(['nome', 'estado'], {
    nome: str, descricao: str, data: date, estado: EstadoMarco,
  })),
});

// UserStory: critérios de aceitação e implementações (composição) vão embutidos
colecao('userstories', ['funcionalidadeId', 'texto'], {
  funcionalidadeId: oid,
  texto: str,
  personaId: oid,
  cenarioIds: arrayOf(oid),
  criterios: arrayOf(obj(['descricao'], { descricao: str, formatoPredefinido: bool })),
  implementacoes: arrayOf(obj(['tipo', 'referencia'], {
    tipo: enumOf('COMMIT', 'PULL_REQUEST'),
    referencia: str, url: str, estado: EstadoImplementacao,
  })),
});

colecao('personas', ['softwareId', 'nome'], { softwareId: oid, nome: str, descricao: str });
colecao('cenarios', ['softwareId', 'descricao'], { softwareId: oid, descricao: str });

// Alteração (histórico de auditoria: só se insere e se consulta)
colecao('alteracoes', ['workspaceId', 'utilizadorId', 'dataHora', 'entidade', 'acao'], {
  workspaceId: oid,
  utilizadorId: oid,
  dataHora: date,
  entidade: str,
  acao: str,
  descricao: str,
});

// Roadmap e Metrica não têm coleção: calculam-se com agregações sobre
// releases, funcionalidades, pedidos e sprints (ver notas no fim).

// =====================================================================
// ÍNDICES
// =====================================================================

// Restrições de unicidade vindas dos casos de uso
db.perfis.createIndex({ nome: 1 }, { unique: true });
db.utilizadores.createIndex({ email: 1 }, { unique: true });
db.workspaces.createIndex({ nome: 1 }, { unique: true });                      // C2-US-01
db.softwares.createIndex({ workspaceId: 1 }, { unique: true });                // Workspace 1 para 1 Software
db.equipas.createIndex({ workspaceId: 1, nome: 1 }, { unique: true });         // C2-US-02
db.membros_equipa.createIndex({ equipaId: 1, utilizadorId: 1 }, { unique: true }); // C2-US-03
db.membros_equipa.createIndex({ utilizadorId: 1 });
db.etiquetas.createIndex({ softwareId: 1, nome: 1 }, { unique: true });
db.releases.createIndex({ softwareId: 1, nome: 1 }, { unique: true });         // C8-US-02
db.votos.createIndex({ pedidoId: 1, utilizadorId: 1 }, { unique: true });      // um voto por utilizador

// Índices para as consultas mais frequentes
db.pedidos.createIndex({ softwareId: 1, estado: 1 });                          // listas Pendentes/Aprovados/Rejeitados
db.pedidos.createIndex({ autorId: 1 });                                        // "ver só os meus pedidos"
db.pedidos.createIndex({ etiquetaIds: 1 });                                    // filtro por etiquetas
db.pedidos.createIndex({ funcionalidadeId: 1 });                               // pedidos associados a uma funcionalidade
db.pedidos.createIndex({ titulo: 'text', descricao: 'text' });                 // pesquisarPedidos()
db.comentarios.createIndex({ pedidoId: 1, dataHora: 1 });
db.notificacoes.createIndex({ destinatarioId: 1, lida: 1, dataHora: -1 });
db.funcionalidades.createIndex({ backlogId: 1, posicao: 1 });                  // reordenar itens
db.funcionalidades.createIndex({ sprintId: 1 });
db.funcionalidades.createIndex({ releaseId: 1 });
db.sprints.createIndex({ workspaceId: 1, dataInicio: 1 });
db.backlogs.createIndex({ tipo: 1, softwareId: 1 });
db.userstories.createIndex({ funcionalidadeId: 1 });
db.alteracoes.createIndex({ workspaceId: 1, dataHora: -1 });                   // histórico do dashboard

// =====================================================================
// DADOS BASE (perfis)
// =====================================================================
[
  { nome: 'Cliente', descricao: 'Submete e vota pedidos de funcionalidades' },
  { nome: 'Developer', descricao: 'Consulta o backlog e atualiza o estado das funcionalidades' },
  { nome: 'Gestor de Produto', descricao: 'Gere workspaces, equipas, backlog e releases' },
].forEach((p) => db.perfis.updateOne({ nome: p.nome }, { $setOnInsert: p }, { upsert: true }));

print('Base de dados "nexuseng" pronta: ' + db.getCollectionNames().length + ' coleções.');

/*
 NOTAS DE MODELAÇÃO
 - Embutido (dentro do documento): versões e sugestões de IA em pedidos, marcos em
   releases, critérios e implementações em user stories. São partes (composição),
   poucas e sempre lidas com o todo.
 - Referenciado (por ObjectId): votos, comentários, notificações, membros de equipa,
   funcionalidades. Podem crescer muito ou têm ciclo de vida próprio.
 - Backlog: o Product Backlog guarda os itens pelas funcionalidades (backlogId e
   posicao). O Sprint Backlog guarda a lista "itens", porque uma funcionalidade pode
   passar por mais do que uma sprint; funcionalidades.sprintId é a sprint atual.
 - Roadmap e Metrica calculam-se com agregações, por exemplo:
     db.funcionalidades.aggregate([{ $match: { releaseId: { $ne: null } } },
                                   { $group: { _id: '$releaseId', total: { $sum: 1 } } }])
 - Hash de palavras-passe (bcrypt ou argon2) e verificação de permissões por perfil
   fazem-se no back-end, nunca na base de dados.
*/
