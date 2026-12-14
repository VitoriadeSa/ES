const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const { Utilizador } = require('../src/models');
const { autenticar } = require('../src/auth');

test('autenticar aplica o perfil atual da conta em vez do papel antigo do token', async () => {
  const secretAnterior = process.env.JWT_SECRET;
  const findByIdAnterior = Utilizador.findById;
  process.env.JWT_SECRET = 'test-secret';
  Utilizador.findById = () => ({
    populate: async () => ({
      _id: 'utilizador-1',
      perfilId: { nome: 'Cliente' },
    }),
  });

  try {
    const req = {
      headers: {
        authorization: `Bearer ${jwt.sign({ sub: 'utilizador-1', perfil: 'Gestor de Produto' }, process.env.JWT_SECRET)}`,
      },
    };
    const res = {
      status(status) {
        this.statusCode = status;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    let nextError;

    await autenticar(req, res, (err) => {
      nextError = err;
    });

    assert.equal(nextError, undefined);
    assert.deepEqual(req.utilizador, { id: 'utilizador-1', perfil: 'Cliente' });
  } finally {
    Utilizador.findById = findByIdAnterior;
    if (secretAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = secretAnterior;
  }
});
