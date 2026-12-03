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
      dataNascimento: Date,
      telemovel: String,
      perfilId: { type: ObjectId, ref: 'Perfil', required: true },
    },
    opcoes('utilizadores')
  )
);

const Workspace = model(
  'Workspace',
  new Schema(
    { nome: { type: String, required: true, unique: true }, descricao: String },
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
};
