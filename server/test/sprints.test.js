const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const { Funcionalidade, Persona, UserStory } = require('../src/models');

test('estado de sprint aceita os quatro estados do board', async () => {
  const funcionalidade = new Funcionalidade({
    backlogId: new mongoose.Types.ObjectId(),
    titulo: 'Exportar relatórios',
    estadoSprint: 'EM_TESTES',
  });

  await assert.doesNotReject(() => funcionalidade.validate());
});

test('item de sprint pode guardar um URL de implementação', async () => {
  const funcionalidade = new Funcionalidade({
    backlogId: new mongoose.Types.ObjectId(),
    titulo: 'Exportar relatórios',
    implementacaoUrl: 'https://github.com/acme/app/pull/42',
  });

  await assert.doesNotReject(() => funcionalidade.validate());
  assert.equal(funcionalidade.implementacaoUrl, 'https://github.com/acme/app/pull/42');
});

test('critérios de aceitação exigem Given-When-Then pela ordem correta', async () => {
  const story = new UserStory({
    workspaceId: new mongoose.Types.ObjectId(),
    texto: 'Como utilizador, quero exportar relatórios, para os partilhar.',
    criterios: [{
      descricao: 'Dado um relatório\nQuando exporto em PDF\nEntão recebo um ficheiro PDF',
      formatoPredefinido: true,
    }],
  });

  await assert.doesNotReject(() => story.validate());
  story.criterios[0].descricao = 'Dado um relatório\nEntão recebo um ficheiro\nQuando exporto em PDF';
  await assert.rejects(() => story.validate(), /Given-When-Then/);
});

test('User Story pode existir sem funcionalidade e sem Sprint', async () => {
  const story = new UserStory({
    workspaceId: new mongoose.Types.ObjectId(),
    texto: 'Como utilizador, quero registar uma ideia, para a detalhar mais tarde.',
  });

  await assert.doesNotReject(() => story.validate());
  assert.equal(story.funcionalidadeId, undefined);
});

test('implementação pode ser associada apenas pelo URL', async () => {
  const story = new UserStory({
    workspaceId: new mongoose.Types.ObjectId(),
    texto: 'Como utilizador, quero consultar uma ideia, para acompanhar o seu progresso.',
    implementacoes: [{ url: 'https://github.com/acme/repo/commit/abc123' }],
  });

  await assert.doesNotReject(() => story.validate());
  assert.equal(story.implementacoes[0].url, 'https://github.com/acme/repo/commit/abc123');
});

test('persona pode guardar nome e descrição sem depender do Ollama', async () => {
  const persona = new Persona({
    softwareId: new mongoose.Types.ObjectId(),
    nome: 'Gestora de projeto',
    descricao: 'Coordena as entregas da equipa.',
  });

  await assert.doesNotReject(() => persona.validate());
  assert.equal(persona.nome, 'Gestora de projeto');
  assert.equal(persona.descricao, 'Coordena as entregas da equipa.');
});
