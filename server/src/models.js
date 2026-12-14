// Modelos Mongoose. Os nomes das coleções e dos campos seguem o ficheiro
// database/mongo_init.js (e este segue o diagrama de classes).

const { Schema, model } = require('mongoose');

const ObjectId = Schema.Types.ObjectId;
const opcoes = (colecao) => ({ collection: colecao, versionKey: false });

const Perfil = model(
  'Perfil',
  new Schema(
    { nome: { type: String, required: true, unique: true }, descricao: String },
    opcoes('perfis')
  )
);

const Utilizador = model(
  'Utilizador',
  new Schema(
    {
      nome: { type: String, required: true },
      email: { type: String, required: true, unique: true, lowercase: true, trim: true },
      passwordHash: { type: String, required: true },
      perfilId: { type: ObjectId, ref: 'Perfil', required: true },
    },
    opcoes('utilizadores')
  )
);

const Workspace = model(
  'Workspace',
  new Schema(
    {
      nome: { type: String, required: true, unique: true },
      descricao: String,
      criadoPor: { type: ObjectId, ref: 'Utilizador' },
    },
    opcoes('workspaces')
  )
);

const Software = model(
  'Software',
  new Schema(
    {
      workspaceId: { type: ObjectId, ref: 'Workspace', required: true, unique: true },
      nome: { type: String, required: true },
      descricao: String,
      versaoAtual: String,
      repositorioUrl: String,
      estado: { type: String, enum: ['ATIVO', 'ARQUIVADO'], default: 'ATIVO', required: true },
    },
    opcoes('softwares')
  )
);

const etiquetaSchema = new Schema(
  {
    softwareId: { type: ObjectId, ref: 'Software', required: true },
    nome: { type: String, required: true },
  },
  opcoes('etiquetas')
);
etiquetaSchema.index({ softwareId: 1, nome: 1 }, { unique: true });
const Etiqueta = model('Etiqueta', etiquetaSchema);

const Pedido = model(
  'Pedido',
  new Schema(
    {
      softwareId: { type: ObjectId, ref: 'Software', required: true, index: true },
      autorId: { type: ObjectId, ref: 'Utilizador', required: true },
      funcionalidadeId: { type: ObjectId, ref: 'Funcionalidade', index: true },
      titulo: { type: String, required: true },
      descricao: String,
      estado: {
        type: String,
        enum: ['PENDENTE', 'APROVADO', 'REJEITADO'],
        default: 'PENDENTE',
        required: true,
      },
      dataCriacao: { type: Date, default: Date.now, required: true },
      etiquetaIds: [{ type: ObjectId, ref: 'Etiqueta' }],
      versoes: [
        {
          _id: false,
          numero: { type: Number, required: true },
          titulo: { type: String, required: true },
          descricao: String,
          data: { type: Date, required: true },
        },
      ],
      sugestoesIA: [
        {
          _id: false,
          prioridadeRecomendada: { type: Number, required: true },
          justificacao: String,
          dataGeracao: { type: Date, required: true },
        },
      ],
    },
    opcoes('pedidos')
  )
);

const votoSchema = new Schema(
  {
    pedidoId: { type: ObjectId, ref: 'Pedido', required: true },
    utilizadorId: { type: ObjectId, ref: 'Utilizador', required: true },
    tipo: { type: String, enum: ['A_FAVOR', 'CONTRA'], required: true },
    data: { type: Date, default: Date.now, required: true },
  },
  opcoes('votos')
);
votoSchema.index({ pedidoId: 1, utilizadorId: 1 }, { unique: true });
const Voto = model('Voto', votoSchema);

const Comentario = model(
  'Comentario',
  new Schema(
    {
      pedidoId: { type: ObjectId, ref: 'Pedido', required: true, index: true },
      autorId: { type: ObjectId, ref: 'Utilizador', required: true },
      texto: { type: String, required: true },
      dataHora: { type: Date, default: Date.now, required: true },
      respostaAId: { type: ObjectId, ref: 'Comentario' },
      mencoes: [{ type: ObjectId, ref: 'Utilizador' }],
    },
    opcoes('comentarios')
  )
);

const Alteracao = model(
  'Alteracao',
  new Schema(
    {
      workspaceId: { type: ObjectId, ref: 'Workspace', required: true },
      utilizadorId: { type: ObjectId, ref: 'Utilizador', required: true },
      dataHora: { type: Date, default: Date.now, required: true },
      entidade: { type: String, required: true },
      acao: { type: String, required: true },
      descricao: String,
    },
    opcoes('alteracoes')
  )
);

const Historico = model(
  'Historico',
  new Schema(
    {
      workspaceId: { type: ObjectId, ref: 'Workspace', required: true },
      entidade: { type: String, required: true },
      acao: { type: String, required: true },
      autor: { type: ObjectId, ref: 'Utilizador', required: true },
      conteudoAnterior: Schema.Types.Mixed,
      data: { type: Date, default: Date.now, required: true },
    },
    opcoes('historicos')
  )
);

// ---------------------------------------------------------------------
// Equipas
// ---------------------------------------------------------------------

const equipaSchema = new Schema(
  {
    workspaceId: { type: ObjectId, ref: 'Workspace', required: true },
    nome: { type: String, required: true },
  },
  opcoes('equipas')
);
equipaSchema.index({ workspaceId: 1, nome: 1 }, { unique: true }); // C2-US-02: sem nomes duplicados
const Equipa = model('Equipa', equipaSchema);

// MembroEquipa: classe de associação entre Utilizador e Equipa
const membroEquipaSchema = new Schema(
  {
    equipaId: { type: ObjectId, ref: 'Equipa', required: true },
    utilizadorId: { type: ObjectId, ref: 'Utilizador', required: true, index: true },
    papel: { type: String, enum: ['PRODUCT_OWNER', 'SCRUM_MASTER', 'DEVELOPER'], required: true },
  },
  opcoes('membros_equipa')
);
// C2-US-03: o mesmo utilizador não pode estar duas vezes na mesma equipa
membroEquipaSchema.index({ equipaId: 1, utilizadorId: 1 }, { unique: true });

const MembroEquipa = model('MembroEquipa', membroEquipaSchema);

// ---------------------------------------------------------------------
// Notificações
// ---------------------------------------------------------------------

const notificacaoSchema = new Schema(
  {
    destinatarioId: { type: ObjectId, ref: 'Utilizador', required: true },
    tipo: { type: String, enum: ['ALTERACAO', 'MENCAO'], required: true },
    mensagem: { type: String, required: true },
    pedidoId: { type: ObjectId, ref: 'Pedido' },
    comentarioId: { type: ObjectId, ref: 'Comentario' },
    lida: { type: Boolean, default: false, required: true },
    dataHora: { type: Date, default: Date.now, required: true },
  },
  opcoes('notificacoes')
);
notificacaoSchema.index({ destinatarioId: 1, lida: 1, dataHora: -1 });
const Notificacao = model('Notificacao', notificacaoSchema);

// ---------------------------------------------------------------------
// Sprints e Backlogs
// ---------------------------------------------------------------------

const sprintSchema = new Schema(
  {
    workspaceId: { type: ObjectId, ref: 'Workspace', required: true },
    nome: { type: String, required: true },
    dataInicio: { type: Date, required: true },
    dataFim: { type: Date, required: true },
    estado: { type: String, enum: ['PLANEADA', 'EM_CURSO', 'CONCLUIDA'], default: 'PLANEADA', required: true },
  },
  opcoes('sprints')
);
sprintSchema.index({ workspaceId: 1, dataInicio: 1 });
sprintSchema.pre('validate', function () {
  if (this.dataInicio && this.dataFim && this.dataFim < this.dataInicio) {
    this.invalidate('dataFim', 'A data de fim não pode ser anterior à data de início.');
  }
});
const Sprint = model('Sprint', sprintSchema);

// Backlog é abstrato: ProductBacklog (tipo PRODUCT) e SprintBacklog (tipo SPRINT)
// vivem na mesma coleção "backlogs", distinguidos pelo campo "tipo".
const backlogSchema = new Schema({}, { ...opcoes('backlogs'), discriminatorKey: 'tipo' });
backlogSchema.index({ tipo: 1, softwareId: 1 });
const Backlog = model('Backlog', backlogSchema);

const ProductBacklog = Backlog.discriminator(
  'ProductBacklog',
  new Schema({ softwareId: { type: ObjectId, ref: 'Software', required: true } }),
  'PRODUCT'
);

const SprintBacklog = Backlog.discriminator(
  'SprintBacklog',
  new Schema({
    sprintId: { type: ObjectId, ref: 'Sprint', required: true },
    // uma funcionalidade pode passar por mais do que uma sprint: guarda-se a lista aqui
    itens: [{ type: ObjectId, ref: 'Funcionalidade' }],
  }),
  'SPRINT'
);

// ---------------------------------------------------------------------
// Funcionalidades (itens do Product Backlog)
// ---------------------------------------------------------------------

const NIVEL = ['ALTO', 'MEDIO', 'BAIXO'];

const funcionalidadeSchema = new Schema(
  {
    backlogId: { type: ObjectId, ref: 'Backlog', required: true },
    titulo: { type: String, required: true },
    descricao: String,
    implementacaoUrl: String,
    estado: { type: String, enum: ['POR_FAZER', 'EM_PROGRESSO', 'FEITO'], default: 'POR_FAZER', required: true },
    posicao: { type: Number, default: 0, required: true },
    pedidoId: { type: ObjectId, ref: 'Pedido' }, // pedido que a originou (opcional)
    dependencias: [{ type: ObjectId, ref: 'Funcionalidade' }],
    releaseId: { type: ObjectId, ref: 'Release' }, // opcional (0..1)
    sprintId: { type: ObjectId, ref: 'Sprint' }, // sprint atual (opcional)
    dataInicioReal: Date,
    dataConclusao: Date,
    estadoSprint: {
      type: String,
      enum: ['POR_FAZER', 'EM_DESENVOLVIMENTO', 'EM_TESTES', 'CONCLUIDO'],
      default: 'POR_FAZER',
    },
    impacto: { type: String, enum: NIVEL },
    esforco: { type: String, enum: NIVEL },
    equipaId: { type: ObjectId, ref: 'Equipa' }, // equipa responsável (opcional)
    membroId: { type: ObjectId, ref: 'MembroEquipa' }, // membro responsável (opcional)
    dataInicio: Date,
    dataFim: Date,
  },
  opcoes('funcionalidades')
);
funcionalidadeSchema.index({ backlogId: 1, posicao: 1 });
funcionalidadeSchema.index({ sprintId: 1 });
funcionalidadeSchema.index({ releaseId: 1 });

funcionalidadeSchema.pre('validate', function () {
  if (this.dataInicio && this.dataFim && this.dataFim < this.dataInicio) {
    this.invalidate('dataFim', 'A data de fim não pode ser anterior à data de início.');
  }
});

// C3-US-09: não são permitidas dependências circulares
funcionalidadeSchema.pre('validate', async function () {
  if (!this.isModified('dependencias') || !this.dependencias.length) return;
  const alvo = String(this._id);
  const visitadas = new Set();
  const pilha = this.dependencias.map(String);
  while (pilha.length) {
    const id = pilha.pop();
    if (id === alvo) {
      this.invalidate('dependencias', 'Dependência circular detetada.');
      return;
    }
    if (visitadas.has(id)) continue;
    visitadas.add(id);
    const f = await this.constructor.findById(id, 'dependencias').lean();
    if (f) pilha.push(...f.dependencias.map(String));
  }
});

// C6-US-02: o estado não pode mudar se a funcionalidade pertence a uma release já lançada
funcionalidadeSchema.pre('validate', async function () {
  if (this.isNew || (!this.isModified('estado') && !this.isModified('estadoSprint')) || !this.releaseId) return;
  const release = await this.model('Release').findById(this.releaseId, 'estado').lean();
  if (release && release.estado === 'LANCADA') {
    const campo = this.isModified('estadoSprint') ? 'estadoSprint' : 'estado';
    this.invalidate(campo, 'Não é possível alterar o estado: a release já foi lançada.');
  }
});
const Funcionalidade = model('Funcionalidade', funcionalidadeSchema);

// ---------------------------------------------------------------------
// Releases (os marcos vão embutidos)
// ---------------------------------------------------------------------

const marcoSchema = new Schema({
  nome: { type: String, required: true },
  descricao: String,
  data: Date,
  estado: { type: String, enum: ['PLANEADO', 'ATINGIDO'], default: 'PLANEADO', required: true },
});

const releaseSchema = new Schema(
  {
    softwareId: { type: ObjectId, ref: 'Software', required: true },
    nome: { type: String, required: true },
    descricao: String,
    dataInicio: Date,
    dataPrevistaLancamento: Date,
    estado: { type: String, enum: ['PLANEADA', 'EM_PROGRESSO', 'LANCADA'], default: 'PLANEADA', required: true },
    marcos: [marcoSchema],
  },
  opcoes('releases')
);
releaseSchema.index({ softwareId: 1, nome: 1 }, { unique: true }); // C8-US-02: sem nomes duplicados
releaseSchema.pre('validate', function () {
  if (this.dataInicio && this.dataPrevistaLancamento && this.dataPrevistaLancamento < this.dataInicio) {
    this.invalidate('dataPrevistaLancamento', 'A data de lançamento não pode ser anterior à data de início.');
  }
});
const Release = model('Release', releaseSchema);

// ---------------------------------------------------------------------
// Requisitos: User Stories (critérios e implementações embutidos), Personas e Cenários
// ---------------------------------------------------------------------

const criterioSchema = new Schema({
  descricao: { type: String, required: true },
  formatoPredefinido: Boolean,
});
// C6-US-05: com formato predefinido, o critério tem de seguir Given-When-Then
// (aceita também as palavras em português: Dado-Quando-Então)
criterioSchema.pre('validate', function () {
  if (!this.formatoPredefinido) return;
  const d = this.descricao || '';
  const valido = /^\s*(given|dado)\b[\s\S]+?\b(when|quando)\b[\s\S]+?\b(then|ent[aã]o)\b[\s\S]+$/i.test(d);
  if (!valido) this.invalidate('descricao', 'O critério tem de seguir o formato Given-When-Then.');
});

const implementacaoSchema = new Schema({
  tipo: { type: String, enum: ['COMMIT', 'PULL_REQUEST'] },
  referencia: String,
  url: String,
  estado: { type: String, enum: ['EM_CURSO', 'CONCLUIDA'], default: 'EM_CURSO' },
});

const userStorySchema = new Schema(
  {
    workspaceId: { type: ObjectId, ref: 'Workspace', required: true, index: true },
    funcionalidadeId: { type: ObjectId, ref: 'Funcionalidade', index: true },
    texto: { type: String, required: true },
    personaId: { type: ObjectId, ref: 'Persona' },
    cenarioIds: [{ type: ObjectId, ref: 'Cenario' }],
    criterios: [criterioSchema],
    implementacoes: [implementacaoSchema],
  },
  opcoes('userstories')
);
const UserStory = model('UserStory', userStorySchema);

const Persona = model(
  'Persona',
  new Schema(
    {
      softwareId: { type: ObjectId, ref: 'Software', required: true },
      nome: { type: String, required: true },
      descricao: String,
    },
    opcoes('personas')
  )
);

const Cenario = model(
  'Cenario',
  new Schema(
    {
      softwareId: { type: ObjectId, ref: 'Software', required: true },
      descricao: { type: String, required: true },
    },
    opcoes('cenarios')
  )
);

module.exports = {
  Perfil,
  Utilizador,
  Workspace,
  Software,
  Etiqueta,
  Pedido,
  Voto,
  Comentario,
  Alteracao,
  Historico,
  Equipa,
  MembroEquipa,
  Notificacao,
  Sprint,
  Backlog,
  ProductBacklog,
  SprintBacklog,
  Funcionalidade,
  Release,
  UserStory,
  Persona,
  Cenario,
};
