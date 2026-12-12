# NexusEng

Projeto desenvolvido no âmbito da unidade curricular de Engenharia de Software. A aplicação inclui um frontend, uma API Node.js/Express e persistência MongoDB.

## Como executar

Para executar a aplicação completa:

1. Instala Node.js 18 ou superior e inicia uma instância MongoDB.
2. Usa `server/.env.example` como modelo. Se `server/.env` já existir, não o substituas: adiciona apenas as variáveis em falta e mantém o teu `MONGODB_URI` e `JWT_SECRET` privados.
3. Instala as dependências e inicia a aplicação:
   ```bash
   npm install
   npm start
   ```
4. Abre `http://localhost:3000`.

## Board de Sprints, User Stories e IA local

O Board de Sprints usa a API e a base de dados MongoDB do projeto. User Stories e critérios de aceitação são geridos numa secção própria do board e não dependem de uma Sprint; associar uma funcionalidade é opcional. Configura o servidor com `server/.env.example` e mantém o ficheiro `server/.env` local, sem o adicionar ao repositório.

A geração de User Stories a partir de pedidos e a sugestão de critérios Given-When-Then usam Ollama localmente, sem enviar os dados para um serviço externo. O Ollama tem de estar instalado e ativo no mesmo ambiente em que corre a API (Windows ou WSL):

1. Instala o Ollama para Windows ou na distribuição WSL onde executas o servidor.
2. Inicia o Ollama (no Windows, a aplicação normalmente inicia o serviço; em alternativa, executa `ollama serve`).
3. Descarrega o modelo configurado: `ollama pull llama3.2`.
4. Confirma, a partir do mesmo ambiente do servidor, que `http://127.0.0.1:11434/api/tags` responde. Se a API estiver no WSL e o Ollama no Windows, configura `OLLAMA_URL` para um endereço do Windows acessível a partir do WSL, ou instala o Ollama no WSL.
5. Se necessário, define `OLLAMA_URL` e `OLLAMA_MODEL` em `server/.env` (predefinições: `http://127.0.0.1:11434` e `llama3.2`) e reinicia a API.

Se a geração devolver `404` com uma mensagem de modelo não encontrado, confirma com `ollama list` que o modelo definido em `OLLAMA_MODEL` está instalado na mesma instância indicada por `OLLAMA_URL`; instalações no Windows e no WSL podem ter modelos diferentes. Se necessário, executa `ollama pull <modelo>` nessa instância. Se o erro indicar que a rota não foi encontrada, verifica que `OLLAMA_URL` aponta para a origem do servidor e não termina em `/api`.

Ex: wsl.exe -d Ubuntu -- sh -lc 'ollama pull llama3.2'

Se o Ollama não estiver instalado, ativo, ou se o modelo não estiver disponível, a geração apresentará um erro explícito; as restantes funcionalidades do Board continuam acessíveis. O ficheiro `server/.env.example` contém apenas valores de exemplo. Nunca publiques `server/.env`.

## Estrutura do repositório

```text
ES/
├── index.html           # Estrutura HTML da aplicação
├── script.js            # Lógica e comportamento (JavaScript)
├── style.css            # Estilos e design (CSS)
└── README.md
```

## Equipa

* Vitória Sá
* Bernardete Coelho
* Ricardo Jorge
* Tiago Cabral

## C4 — Gestão de Pedidos de Funcionalidades (API)

Todas as rotas exigem `Authorization: Bearer <token>`.

| Rota | Quem | Descrição |
| --- | --- | --- |
| `POST /api/pedidos` | qualquer utilizador | Cria pedido (`title`, `description`, `tags[]`). 409 se o título já existir. |
| `GET /api/pedidos?q=&status=&tag=&mine=true` | qualquer utilizador | Lista/pesquisa/filtra (filtros combinam-se; `status` = `PENDING`/`APPROVED`/`REJECTED`). |
| `GET /api/pedidos/:id` | qualquer utilizador | Consulta um pedido com o histórico de versões. |
| `PUT /api/pedidos/:id` | autor (só se Pendente) ou Gestor | Edita título/descrição/etiquetas e cria uma nova versão. |
| `DELETE /api/pedidos/:id` | autor (só se Pendente) ou Gestor | Elimina o pedido. |
| `GET /api/pedidos/etiquetas` | qualquer utilizador | Etiquetas existentes e nº de pedidos que as usam. |
| `PUT /api/pedidos/:id/etiquetas` | autor ou Gestor | Substitui as etiquetas (`tags[]`; lista vazia remove todas). |
| `PATCH /api/pedidos/:id/estado` | Gestor de Produto | `APPROVED` ou `REJECTED`, só a partir de Pendente (409 caso contrário). Ao aprovar cria uma funcionalidade no Product Backlog. |

Testes: `npm test` (servidor, regras puras) e `npm run check`.

## C5 — Priorização (API)

| Rota | Quem | Descrição |
| --- | --- | --- |
| `POST /api/pedidos/:id/votos` `{ type: 'up' \| 'down' }` | utilizador que pertence a uma equipa (ou Gestor) | Vota num pedido **pendente de outro utilizador**. Repetir o mesmo voto retira-o; o outro tipo substitui-o. |
| `DELETE /api/pedidos/:id/votos` | quem votou | Retira o voto (só em pedidos pendentes). |
| `POST /api/pedidos/sugestoes` | Gestor de Produto | Pede ao Ollama uma prioridade (1 a 5) e uma justificação para cada pedido pendente, com base nos votos, comentários e restantes dados. Guarda-a em `sugestoesIA` (últimas 5) e `GET /api/pedidos` passa a devolver `aiSuggestion`. |

Erros: 403 (próprio pedido / sem equipa), 409 (pedido já decidido / sem pendentes), 502-504 (Ollama indisponível ou resposta inválida). O pedido devolve ainda `myVote` e `canVote`.
A IA usa as variáveis `OLLAMA_URL` e `OLLAMA_MODEL` (as mesmas das User Stories).
