const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ESTADO_API_PARA_DB,
  ESTADO_DB_PARA_API,
  TIPO_VOTO_API_PARA_DB,
  refFromId,
  nomeDeEmail,
  emailValido,
  toPedidoDTO,
  toComentarioDTO,
} = require('../src/mappers');

test('estados da API e da base de dados são inversos um do outro', () => {
  for (const [api, db] of Object.entries(ESTADO_API_PARA_DB)) {
    assert.equal(ESTADO_DB_PARA_API[db], api);
  }
  assert.equal(ESTADO_API_PARA_DB.PENDING, 'PENDENTE');
});

test('tipos de voto', () => {
  assert.equal(TIPO_VOTO_API_PARA_DB.up, 'A_FAVOR');
  assert.equal(TIPO_VOTO_API_PARA_DB.down, 'CONTRA');
});

test('refFromId usa os 4 últimos caracteres em maiúsculas', () => {
  assert.equal(refFromId('64b7f0c2a1b2c3d4e5f6a7b8'), '#A7B8');
});

test('nomeDeEmail e emailValido', () => {
  assert.equal(nomeDeEmail('ana.silva@ubi.pt'), 'ana.silva');
  assert.equal(emailValido('ana@ubi.pt'), true);
  assert.equal(emailValido('ana@ubi'), false);
  assert.equal(emailValido('sem-arroba'), false);
  assert.equal(emailValido(undefined), false);
});

test('toPedidoDTO converte para o formato do front-end', () => {
  const dto = toPedidoDTO(
    { _id: '64b7f0c2a1b2c3d4e5f6a7b8', titulo: 'SSO', descricao: 'Login único', estado: 'APROVADO' },
    { tag: 'Segurança', upvotes: 3, downvotes: 1, comentarios: [] }
  );
  assert.deepEqual(dto, {
    id: '64b7f0c2a1b2c3d4e5f6a7b8',
    ref: '#A7B8',
    title: 'SSO',
    tag: 'Segurança',
    description: 'Login único',
    status: 'APPROVED',
    votes: 3,
    upvotes: 3,
    downvotes: 1,
    comments: [],
  });
});

test('toPedidoDTO tem valores por omissão seguros', () => {
  const dto = toPedidoDTO({ _id: 'abc1', titulo: 'X', estado: 'PENDENTE' });
  assert.equal(dto.description, '');
  assert.equal(dto.tag, '');
  assert.equal(dto.upvotes, 0);
  assert.deepEqual(dto.comments, []);
});

test('toComentarioDTO', () => {
  const dto = toComentarioDTO(
    { _id: 'c1', dataHora: new Date('2026-11-18T10:30:00'), texto: 'Concordo' },
    '@ana'
  );
  assert.equal(dto.author, '@ana');
  assert.equal(dto.text, 'Concordo');
  assert.match(dto.time, /^\d{2}:\d{2}$/);
});
