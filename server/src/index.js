// Lê server/.env, qualquer que seja a pasta de onde o servidor é arrancado
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const path = require('path');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { garantirDadosBase } = require('./bootstrap');
const { abrirNoChrome } = require('./abrir');

const PORT = Number(process.env.PORT) || 3000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/nexuseng';

if (!process.env.JWT_SECRET) {
  console.error('Falta a variável JWT_SECRET (ver server/.env.example).');
  process.exit(1);
}

const app = express();
const origens = (process.env.CORS_ORIGIN || '*').split(',').map((o) => o.trim());
app.use(cors({ origin: origens.includes('*') ? '*' : origens }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, baseDeDados: mongoose.connection.readyState === 1 ? 'ligada' : 'desligada' });
});
app.use('/api/auth', require('./routes/auth'));
app.use('/api/workspaces', require('./routes/workspaces'));
app.use('/api/backlog', require('./routes/backlog'));
app.use('/api/sprints', require('./routes/sprints'));
app.use('/api/pedidos', require('./routes/pedidos'));
app.use('/api/notificacoes', require('./routes/notificacoes'));
app.use('/api/releases', require('./routes/releases'));
app.use('/api/metrics', require('./routes/metrics'));

// Front-end servido pelo próprio servidor: só estes ficheiros (nunca a pasta
// inteira, para não expor o server/.env nem o código do servidor).
const RAIZ = path.join(__dirname, '..', '..');
app.get('/', (req, res) => res.sendFile(path.join(RAIZ, 'index.html')));
['script.js', 'style.css', 'config.js'].forEach((ficheiro) => {
  app.get('/' + ficheiro, (req, res) => res.sendFile(path.join(RAIZ, ficheiro)));
});

app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.code === 11000) return res.status(409).json({ error: 'Registo duplicado.' });
  if (err.code === 121 || err.name === 'CastError' || err.name === 'ValidationError') {
    return res.status(400).json({ error: 'Dados inválidos.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Erro interno do servidor.' });
});

mongoose
  .connect(MONGODB_URI)
  .then(garantirDadosBase)
  .then(() =>
    app.listen(PORT, () => {
      const url = `http://localhost:${PORT}`;
      console.log(`Aplicação em ${url}  |  API em ${url}/api`);
      // Abre o Chrome automaticamente (desative com ABRIR_NAVEGADOR=false no .env)
      if (process.env.ABRIR_NAVEGADOR !== 'false' && process.env.NODE_ENV !== 'production') {
        abrirNoChrome(url);
      }
    })
  )
  .catch((err) => {
    console.error('Não foi possível iniciar a API:', err.message);
    process.exit(1);
  });
