// Cliente do Ollama (IA local). Mesmo comportamento do helper usado em routes/sprints.js,
// aqui partilhado para que outras rotas (ex.: prioridades dos pedidos) o possam usar.

class OllamaError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function gerarJsonOllama(prompt) {
  const ollamaUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const model = process.env.OLLAMA_MODEL || 'llama3.2';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);
  let response;
  try {
    response = await fetch(`${ollamaUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ model, stream: false, format: 'json', prompt }),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw new OllamaError(504, 'O serviço Ollama excedeu o tempo limite.');
    throw new OllamaError(503, 'Não foi possível contactar o Ollama local. Confirme se está ativo e se o modelo está instalado.');
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) {
    let payload;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const detalhe = typeof payload?.error === 'string' ? payload.error : '';
    if (response.status === 404 && /model\b.*\bnot found\b/i.test(detalhe)) {
      throw new OllamaError(503, `O modelo "${model}" não está instalado no Ollama. Execute "ollama pull ${model}" no ambiente do Ollama.`);
    }
    if (response.status === 404) {
      throw new OllamaError(502, 'O Ollama respondeu 404. Confirme que OLLAMA_URL aponta para a origem do servidor, sem acrescentar /api.');
    }
    throw new OllamaError(502, `O Ollama devolveu HTTP ${response.status}.`);
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new OllamaError(502, 'O Ollama devolveu uma resposta inválida.');
  }
  try {
    if (typeof payload.response !== 'string') throw new Error('Resposta sem conteúdo.');
    return JSON.parse(payload.response);
  } catch {
    throw new OllamaError(502, 'O Ollama devolveu uma resposta inválida.');
  }
}

function tratarErroOllama(err, res, next) {
  if (err instanceof OllamaError) return res.status(err.status).json({ error: err.message });
  return next(err);
}

module.exports = { OllamaError, gerarJsonOllama, tratarErroOllama };
