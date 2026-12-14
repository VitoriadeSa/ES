const { test } = require('node:test');
const assert = require('node:assert/strict');
const { atualizarCicloFuncionalidade } = require('../src/servicos');

test('regista início e conclusão reais do ciclo de uma funcionalidade', () => {
  const item = { estado: 'POR_FAZER', estadoSprint: 'POR_FAZER' };

  atualizarCicloFuncionalidade(item, 'estado', 'EM_PROGRESSO');
  assert.ok(item.dataInicioReal instanceof Date);
  assert.equal(item.dataConclusao, undefined);
  const inicio = item.dataInicioReal;

  atualizarCicloFuncionalidade(item, 'estado', 'FEITO');
  assert.equal(item.dataInicioReal, inicio);
  assert.ok(item.dataConclusao instanceof Date);
  assert.ok(item.dataConclusao >= item.dataInicioReal);
});

test('reinicia o ciclo se uma funcionalidade concluída for reaberta', () => {
  const item = {
    estado: 'FEITO',
    estadoSprint: 'POR_FAZER',
    dataInicioReal: new Date('2026-01-01T00:00:00.000Z'),
    dataConclusao: new Date('2026-01-02T00:00:00.000Z'),
  };

  atualizarCicloFuncionalidade(item, 'estado', 'EM_PROGRESSO');
  assert.ok(item.dataInicioReal > new Date('2026-01-02T00:00:00.000Z'));
  assert.equal(item.dataConclusao, undefined);
});

test('sincroniza o estado do Product Backlog com o estado da sprint', () => {
  const item = { estado: 'POR_FAZER', estadoSprint: 'POR_FAZER' };

  atualizarCicloFuncionalidade(item, 'estadoSprint', 'EM_DESENVOLVIMENTO');
  assert.equal(item.estado, 'EM_PROGRESSO');

  atualizarCicloFuncionalidade(item, 'estadoSprint', 'CONCLUIDO');
  assert.equal(item.estado, 'FEITO');

  atualizarCicloFuncionalidade(item, 'estadoSprint', 'EM_DESENVOLVIMENTO');
  assert.equal(item.estado, 'EM_PROGRESSO');
});
