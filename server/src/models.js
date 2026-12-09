
        const API_URL = window.NEXUSENG_API_URL || 'http://localhost:3000/api';
        const TOKEN_KEY = 'nexuseng_token';

        const state = {
            currentUser: null,
            token: localStorage.getItem(TOKEN_KEY),
            currentView: 'dashboard',
            currentWorkspace: 'workspace-1',
            requests: [],   // vêm da API (MongoDB)
            workspaces: [],
            teams: [],
            members: []
        };

        // --- LIGAÇÃO À API ---

        // Evita HTML injetado em textos escritos pelos utilizadores
        function esc(valor) {
            return String(valor ?? '').replace(/[&<>"']/g, c => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            }[c]));
        }

        async function api(caminho, { method = 'GET', body } = {}) {
            const headers = { 'Content-Type': 'application/json' };
            if (state.token) headers.Authorization = `Bearer ${state.token}`;
            let resposta;
            try {
                resposta = await fetch(`${API_URL}${caminho}`, {
                    method,
                    headers,
                    body: body ? JSON.stringify(body) : undefined
                });
            } catch {
                throw new Error('Não foi possível contactar o servidor.');
            }
            if (resposta.status === 204) return null;
            const dados = await resposta.json().catch(() => ({}));
            if (!resposta.ok) throw new Error(dados.error || `Erro ${resposta.status}`);
            return dados;
        }

        async function loadRequests() {
            try {
                state.requests = await api('/pedidos');
            } catch (err) {
                showToast(err.message);
                state.requests = [];
            }
            renderRequestsTables();
            renderVotingCards();
        }

        // --- NAVEGAÇÃO DE AUTENTICAÇÃO ---

        function toggleAuthView(view) {
            const loginBox = document.getElementById('view-login');
            const regBox = document.getElementById('view-register');
            const heroLogin = document.getElementById('auth-hero-login');
            const heroReg = document.getElementById('auth-hero-register');

            if (view === 'register') {
                loginBox.classList.add('hidden');
                regBox.classList.remove('hidden');
                heroLogin.classList.add('hidden');
                heroReg.classList.remove('hidden');
            } else {
                regBox.classList.add('hidden');
                loginBox.classList.remove('hidden');
                heroReg.classList.add('hidden');
                heroLogin.classList.remove('hidden');
            }
        }

        function enterApp(user, token) {
            state.currentUser = user;
            state.token = token;
            localStorage.setItem(TOKEN_KEY, token);

            document.getElementById('user-display-email').innerText = user.email;
            document.getElementById('settings-email-display').innerText = user.email;
            document.getElementById('user-avatar-initials').innerText = user.email.substring(0,2).toUpperCase();
            document.getElementById('user-display-role').innerText = user.role;
            document.getElementById('header-role-badge').innerText = user.role;

            document.getElementById('auth-flow').classList.add('hidden');
            document.getElementById('app-flow').classList.remove('hidden');
            loadRequests();
            loadWorkspaces();
        }

        async function handleLogin(e) {
            e.preventDefault();
            const email = document.getElementById('login-email').value.trim();
            const password = document.getElementById('login-password').value;
            try {
                const { token, user } = await api('/auth/login', { method: 'POST', body: { email, password } });
                enterApp(user, token);
                showToast(`Sessão iniciada como ${user.email} (${user.role})`);
            } catch (err) {
                showToast(err.message);
            }
        }

        async function handleRegister(e) {
            e.preventDefault();
            const email = document.getElementById('reg-email').value.trim();
            const pass = document.getElementById('reg-pass').value;
            const passConf = document.getElementById('reg-pass-confirm').value;

            if (pass !== passConf) {
                showToast('As palavras-passe não coincidem!', 'error');
                return;
            }
            try {
                const { token, user } = await api('/auth/register', { method: 'POST', body: { email, password: pass } });
                enterApp(user, token);
                showToast('Conta registada com sucesso!');
            } catch (err) {
                showToast(err.message);
            }
        }

        function handleLogout() {
            openModal('Terminar Sessão', 'Deseja realmente sair da sua conta?', () => {
                state.currentUser = null;
                state.token = null;
                state.requests = [];
                localStorage.removeItem(TOKEN_KEY);
                document.getElementById('app-flow').classList.add('hidden');
                document.getElementById('auth-flow').classList.remove('hidden');
                toggleAuthView('login');
                showToast('Sessão terminada.');
            });
        }

        // --- ROUTING INTERNO DA SPA ---

        function navigateTo(viewId, event) {
            if (event) event.preventDefault();
            
            state.currentView = viewId;

            // Esconder todas as vistas
            document.querySelectorAll('.view-panel').forEach(panel => panel.classList.add('hidden'));
            
            // Mostrar vista ativa
            const target = document.getElementById(`page-${viewId}`);
            if (target) target.classList.remove('hidden');

            // Atualizar realce na sidebar
            document.querySelectorAll('.sidebar-item').forEach(item => {
                item.classList.remove('active');
            });
            const activeNav = document.getElementById(`nav-${viewId}`);
            if (activeNav) {
                activeNav.classList.add('active');
            }

            // Títulos da barra superior
            const titles = {
                'dashboard': ['Dashboard Principal', 'Visão geral unificada do projeto'],
                'requests-list': ['Lista de Pedidos de Funcionalidades', 'Gestão de aprovações e ciclo de vida'],
                'voting': ['Pedidos e Votação', 'Discussão direta com a comunidade'],
                'submit-request': ['Submeter Novo Pedido', 'Criação de novos requisitos para o sistema'],
                'backlog': ['Gestão do Product Backlog', 'Priorização Kanban e tarefas'],
                'sprints': ['Sprint Board & Requisitos', 'Planeamento de iterações e histórias'],
                'roadmap': ['Roadmap Visual & Estatísticas', 'Linha do tempo e entregas'],
                'teams': ['Gestão de Equipas e Papéis SCRUM', 'Workspaces e estrutura da equipa'],
                'settings': ['Configuração de Conta', 'Definições do perfil de utilizador']
            };

            if (titles[viewId]) {
                document.getElementById('page-header-title').innerText = titles[viewId][0];
                document.getElementById('page-header-subtitle').innerText = titles[viewId][1];
            }
        }

        function changeWorkspace(wsValue) {
            state.currentWorkspace = wsValue;
            localStorage.setItem('nexuseng_workspace', wsValue);
            document.querySelectorAll('#app-workspace-select, #teams-workspace-select').forEach(select => {
                if (select) select.value = wsValue;
            });
            loadTeams();
            const workspace = state.workspaces.find(w => w.id === wsValue);
            showToast(workspace ? `Workspace alterado para ${workspace.nome}` : 'Workspace selecionado');
        }

        async function loadWorkspaces() {
            try {
                state.workspaces = await api('/workspaces');
                state.members = await api('/workspaces/membros');
            } catch (err) {
                showToast(err.message);
                state.workspaces = [];
            }

            const options = state.workspaces.map(w =>
                `<option value="${esc(w.id)}">${esc(w.nome)}</option>`
            ).join('');
            ['app-workspace-select', 'teams-workspace-select'].forEach(id => {
                const select = document.getElementById(id);
                if (!select) return;
                select.innerHTML = options || '<option value="">Sem workspaces</option>';
                const saved = localStorage.getItem('nexuseng_workspace');
                const selected = state.workspaces.find(w => w.id === saved) ? saved : state.workspaces[0]?.id;
                if (selected) {
                    state.currentWorkspace = selected;
                    select.value = selected;
                }
            });
            if (state.currentWorkspace && state.workspaces.length) {
                loadTeams();
            }
        }

        async function loadTeams() {
            const container = document.getElementById('teams-container');
            if (!container || !state.currentWorkspace) return;
            try {
                state.teams = await api(`/workspaces/${encodeURIComponent(state.currentWorkspace)}/equipas`);
                renderTeams();
            } catch (err) {
                container.innerHTML = `<p class="text-xs text-red-600">${esc(err.message)}</p>`;
            }
        }

        function renderTeams() {
            const container = document.getElementById('teams-container');
            if (!container) return;
            if (!state.teams.length) {
                container.innerHTML = '<p class="text-xs text-slate-500">Este workspace ainda não tem equipas.</p>';
                return;
            }
            const eGestor = state.currentUser?.role === 'Gestor de Produto';
            container.innerHTML = state.teams.map(team => `
                <div class="p-4 border-l-4 border-l-[#d9480f] border border-slate-200 rounded-r-lg space-y-3 bg-white">
                    <div class="flex justify-between items-center">
                        <h3 class="font-bold text-xs text-slate-800">${esc(team.nome)}</h3>
                        ${eGestor ? `
                        <div class="flex gap-1">
                            <button onclick="editTeam('${esc(team.id)}')" class="btn py-1 px-2 text-[10px]" title="Editar equipa"><i class="fa-solid fa-pencil"></i></button>
                            <button onclick="deleteTeam('${esc(team.id)}')" class="btn py-1 px-2 text-[10px]" title="Eliminar equipa"><i class="fa-solid fa-trash"></i></button>
                        </div>` : ''}
                    </div>
                    <div class="space-y-1">
                        ${team.membros.map(member => `
                            <div class="flex items-center justify-between border-b border-slate-100 py-1.5 text-xs">
                                <span>${esc(member.nome)} <span class="text-slate-400">(${esc(member.papel)})</span></span>
                                ${eGestor ? `
                                <div class="flex gap-1">
                                    <button onclick="transferTeamMember('${esc(team.id)}','${esc(member.id)}','${esc(member.nome)}')" class="btn py-1 px-2 text-[10px]" title="Transferir membro"><i class="fa-solid fa-arrow-right-arrow-left"></i></button>
                                    <button onclick="removeTeamMember('${esc(team.id)}','${esc(member.id)}')" class="btn btn-outline py-1 px-2 text-[10px] text-red-600" title="Remover membro">
                                        <i class="fa-solid fa-user-minus"></i>
                                    </button>
                                </div>` : ''}
                            </div>
                        `).join('') || '<p class="text-xs text-slate-400">Sem membros associados.</p>'}
                    </div>
                    ${eGestor ? `
                    <div class="flex gap-2">
                        <select id="member-${esc(team.id)}" class="p-2 border border-slate-200 rounded-md text-xs flex-1">
                            ${state.members.map(member => `<option value="${esc(member.id)}">${esc(member.nome)} (${esc(member.email)})</option>`).join('')}
                        </select>
                        <button onclick="addTeamMember('${esc(team.id)}')" class="btn py-1.5 px-3 text-[10px]"><i class="fa-solid fa-user-plus"></i> Adicionar</button>
                    </div>` : ''}
                </div>
            `).join('');
        }

        async function createWorkspace() {
            const nome = window.prompt('Nome do workspace');
            if (!nome) return;
            const descricao = window.prompt('Descrição do workspace') || '';
            try {
                await api('/workspaces', { method: 'POST', body: { nome: nome.trim(), descricao: descricao.trim() } });
                showToast('Workspace criado com sucesso.');
                await loadWorkspaces();
            } catch (err) {
                showToast(err.message);
            }
        }

        async function editWorkspace() {
            const workspace = state.workspaces.find(w => w.id === state.currentWorkspace);
            if (!workspace) return;
            const nome = window.prompt('Nome do workspace', workspace.nome);
            if (!nome) return;
            const descricao = window.prompt('Descrição do workspace', workspace.descricao || '') ?? workspace.descricao;
            try {
                await api(`/workspaces/${encodeURIComponent(workspace.id)}`, { method: 'PUT', body: { nome: nome.trim(), descricao } });
                showToast('Workspace atualizado.');
                await loadWorkspaces();
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteWorkspace() {
            const workspace = state.workspaces.find(w => w.id === state.currentWorkspace);
            if (!workspace) return;
            openModal('Eliminar Workspace', `Deseja eliminar "${workspace.nome}" e as suas equipas?`, async () => {
                try {
                    await api(`/workspaces/${encodeURIComponent(workspace.id)}`, { method: 'DELETE' });
                    localStorage.removeItem('nexuseng_workspace');
                    showToast('Workspace eliminado.');
                    await loadWorkspaces();
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        async function createTeam() {
            if (!state.currentWorkspace) return;
            const nome = window.prompt('Nome da nova equipa');
            if (!nome) return;
            try {
                await api(`/workspaces/${encodeURIComponent(state.currentWorkspace)}/equipas`, {
                    method: 'POST',
                    body: { nome: nome.trim() }
                });
                showToast('Equipa criada.');
                await loadTeams();
            } catch (err) {
                showToast(err.message);
            }
        }

        async function editTeam(teamId) {
            const team = state.teams.find(t => t.id === teamId);
            if (!team) return;
            const nome = window.prompt('Nome da equipa', team.nome);
            if (!nome) return;
            try {
                await api(`/workspaces/${encodeURIComponent(state.currentWorkspace)}/equipas/${encodeURIComponent(teamId)}`, {
                    method: 'PUT',
                    body: { nome: nome.trim() }
                });
                showToast('Equipa atualizada.');
                await loadTeams();
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteTeam(teamId) {
            const team = state.teams.find(t => t.id === teamId);
            if (!team) return;
            openModal('Eliminar Equipa', `Deseja eliminar a equipa "${team.nome}"?`, async () => {
                try {
                    await api(`/workspaces/${encodeURIComponent(state.currentWorkspace)}/equipas/${encodeURIComponent(teamId)}`, { method: 'DELETE' });
                    showToast('Equipa eliminada.');
                    await loadTeams();
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        async function addTeamMember(teamId) {
            const membroId = document.getElementById(`member-${teamId}`)?.value;
            if (!membroId) return;
            try {
                await api(`/workspaces/${encodeURIComponent(state.currentWorkspace)}/equipas/${encodeURIComponent(teamId)}/membros`, {
                    method: 'PUT',
                    body: { acao: 'adicionar', membroId, papel: 'DEVELOPER' }
                });
                showToast('Membro associado à equipa.');
                await loadTeams();
            } catch (err) {
                showToast(err.message);
            }
        }

        async function removeTeamMember(teamId, membroId) {
            try {
                await api(`/workspaces/${encodeURIComponent(state.currentWorkspace)}/equipas/${encodeURIComponent(teamId)}/membros/${encodeURIComponent(membroId)}`, {
                    method: 'DELETE'
                });
                showToast('Membro removido da equipa.');
                await loadTeams();
            } catch (err) {
                showToast(err.message);
            }
        }

        async function transferTeamMember(teamId, membroId, nome) {
            const destino = state.teams.find(t => t.id !== teamId);
            if (!destino) {
                showToast('Não existe outra equipa neste workspace.', 'error');
                return;
            }
            openModal('Transferir Membro', `Transferir ${nome} para "${destino.nome}"?`, async () => {
                try {
                    await api(`/workspaces/${encodeURIComponent(state.currentWorkspace)}/equipas/${encodeURIComponent(teamId)}/membros`, {
                        method: 'PUT',
                        body: { acao: 'trocar', membroId, equipaDestinoId: destino.id, papel: 'DEVELOPER' }
                    });
                    showToast('Membro transferido.');
                    await loadTeams();
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        // --- RENDERIZAÇÃO DE DADOS ---

        function renderRequestsTables(filterTag = 'ALL') {
            const pendingBody = document.getElementById('table-pending-body');
            const approvedBody = document.getElementById('table-approved-body');
            const rejectedBody = document.getElementById('table-rejected-body');

            if (!pendingBody) return;

            pendingBody.innerHTML = '';
            approvedBody.innerHTML = '';
            rejectedBody.innerHTML = '';

            const eGestor = state.currentUser && state.currentUser.role === 'Gestor de Produto';

            state.requests.forEach((req, index) => {
                if (filterTag !== 'ALL' && req.tag !== filterTag) return;

                const tr = document.createElement('tr');
                tr.className = 'border-b border-slate-100 hover:bg-slate-50 transition';

                if (req.status === 'PENDING') {
                    tr.innerHTML = `
                        <td class="p-2.5"><strong>${esc(req.ref)}</strong></td>
                        <td class="p-2.5">${esc(req.title)}</td>
                        <td class="p-2.5"><span class="tag">${esc(req.tag)}</span></td>
                        <td class="p-2.5 font-bold">${req.votes}</td>
                        <td class="p-2.5"><button onclick="updateRequestStatus(${index}, 'APPROVED')" class="btn py-1 px-2 text-[10px]"><i class="fas fa-check"></i></button></td>
                        <td class="p-2.5"><button onclick="updateRequestStatus(${index}, 'REJECTED')" class="btn btn-outline py-1 px-2 text-[10px]"><i class="fas fa-times"></i></button></td>
                        <td class="p-2.5"><button onclick="deleteRequest(${index})" class="btn btn-outline py-1 px-2 text-[10px] text-red-600"><i class="fas fa-trash"></i></button></td>
                    `;
                    pendingBody.appendChild(tr);
                } else if (req.status === 'APPROVED') {
                    tr.innerHTML = `
                        <td class="p-2.5"><strong>${esc(req.ref)}</strong></td>
                        <td class="p-2.5">${esc(req.title)}</td>
                        <td class="p-2.5"><span class="tag">${esc(req.tag)}</span></td>
                        <td class="p-2.5 font-bold">${req.votes}</td>
                        <td class="p-2.5"><span class="tag bg-blue-100 text-blue-700">Backlog</span></td>
                        <td class="p-2.5">${eGestor ? `<button onclick="updateRequestStatus(${index}, 'APPROVED')" class="btn py-1 px-2 text-[10px]"><i class="fas fa-check"></i></button>` : '<span class="text-slate-300">—</span>'}</td>
                        <td class="p-2.5">${eGestor ? `<button onclick="updateRequestStatus(${index}, 'REJECTED')" class="btn btn-outline py-1 px-2 text-[10px]"><i class="fas fa-times"></i></button>` : '<span class="text-slate-300">—</span>'}</td>
                    `;
                    approvedBody.appendChild(tr);
                } else if (req.status === 'REJECTED') {
                    tr.innerHTML = `
                        <td class="p-2.5"><strong>${esc(req.ref)}</strong></td>
                        <td class="p-2.5">${esc(req.title)}</td>
                        <td class="p-2.5"><span class="tag">${esc(req.tag)}</span></td>
                        <td class="p-2.5 font-bold">${req.votes}</td>
                        <td class="p-2.5"><span class="tag bg-red-100 text-red-700">Rejeitado</span></td>
                        <td class="p-2.5"><button onclick="showToast('Editar pedido')" class="btn btn-outline py-1 px-2 text-[10px]"><i class="fas fa-pencil"></i></button></td>
                        <td class="p-2.5"><button onclick="deleteRequest(${index})" class="btn btn-outline py-1 px-2 text-[10px] text-red-600"><i class="fas fa-trash"></i></button></td>
                    `;
                    rejectedBody.appendChild(tr);
                }
            });
        }

        function filterRequestsTable(val) {
            renderRequestsTables(val);
        }

        async function updateRequestStatus(index, newStatus) {
            try {
                state.requests[index] = await api(`/pedidos/${state.requests[index].id}/estado`, {
                    method: 'PATCH',
                    body: { status: newStatus }
                });
                showToast(`Estado alterado para ${newStatus}`);
                renderRequestsTables();
                renderVotingCards();
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteRequest(index) {
            openModal('Confirmar Remoção', 'Deseja realmente eliminar este pedido?', async () => {
                try {
                    await api(`/pedidos/${state.requests[index].id}`, { method: 'DELETE' });
                    state.requests.splice(index, 1);
                    showToast('Pedido removido.');
                    renderRequestsTables();
                    renderVotingCards();
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        async function handleCreateRequest(e) {
            e.preventDefault();
            const title = document.getElementById('req-title').value;
            const tag = document.getElementById('req-tag').value;
            const desc = document.getElementById('req-desc').value;

            try {
                const novo = await api('/pedidos', {
                    method: 'POST',
                    body: { title, tag, description: desc }
                });
                state.requests.unshift(novo);
                showToast('Pedido submetido com sucesso!');

                document.getElementById('req-title').value = '';
                document.getElementById('req-desc').value = '';

                navigateTo('requests-list');
                renderRequestsTables();
                renderVotingCards();
            } catch (err) {
                showToast(err.message);
            }
        }

        function renderVotingCards() {
            const container = document.getElementById('voting-cards-container');
            if (!container) return;

            container.innerHTML = '';

            state.requests.forEach((req, reqIdx) => {
                const card = document.createElement('div');
                card.className = 'bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3';
                
                let commentsHtml = req.comments.map(c => `
                    <div class="bg-slate-50 p-2.5 rounded-md text-xs space-y-1">
                        <div class="flex justify-between font-bold text-slate-800">
                            <span>${esc(c.author)}</span>
                            <span class="text-[10px] text-slate-400 font-normal">· ${esc(c.time)}</span>
                        </div>
                        <p class="text-slate-600">${esc(c.text)}</p>
                    </div>
                `).join('');

                card.innerHTML = `
                    <div class="flex justify-between items-start">
                        <h2 class="text-xs font-bold text-slate-800">${esc(req.title)} (${esc(req.ref)})</h2>
                        <div class="flex gap-2">
                            <button onclick="vote(${reqIdx}, 'up')" class="btn py-1 px-2.5 text-[10px]"><i class="fa-solid fa-thumbs-up"></i> Quero (${req.upvotes})</button>
                            <button onclick="vote(${reqIdx}, 'down')" class="btn btn-outline py-1 px-2.5 text-[10px]"><i class="fa-solid fa-thumbs-down"></i> Não Quero (${req.downvotes})</button>
                        </div>
                    </div>
                    
                    <p class="text-xs text-slate-700">${esc(req.description)}</p>
                    
                    <div class="border border-orange-200 bg-orange-50/60 p-2.5 rounded-md text-xs text-orange-900 font-medium">
                        <strong><i class="fa-solid fa-wand-magic-sparkles"></i> Sugestão da IA:</strong>
                        Alta prioridade recomendada devido ao volume expressivo de solicitações semelhantes.
                    </div>

                    <div class="flex gap-2">
                        <span class="tag"><i class="fa-solid fa-check"></i> ${esc(req.status)}</span>
                        <span class="tag bg-blue-50 text-blue-700"><i class="fa-solid fa-shield-halved"></i> ${esc(req.tag)}</span>
                    </div>

                    <div class="space-y-2 pt-2 border-t border-slate-100">
                        ${commentsHtml}
                        <div class="flex gap-2 mt-2">
                            <textarea id="comment-input-${reqIdx}" placeholder="Escreva um comentário..." rows="1" class="flex-1 p-2 border border-slate-200 rounded-md text-xs outline-none focus:border-orange-500"></textarea>
                            <button onclick="addComment(${reqIdx})" class="btn px-3"><i class="fa-solid fa-paper-plane"></i></button>
                        </div>
                    </div>
                `;
                container.appendChild(card);
            });
        }

        async function vote(reqIdx, type) {
            try {
                state.requests[reqIdx] = await api(`/pedidos/${state.requests[reqIdx].id}/votos`, {
                    method: 'POST',
                    body: { type }
                });
                renderRequestsTables();
                renderVotingCards();
                showToast('Voto registado com sucesso!');
            } catch (err) {
                showToast(err.message);
            }
        }

        async function addComment(reqIdx) {
            const input = document.getElementById(`comment-input-${reqIdx}`);
            if (!input || !input.value.trim()) return;

            try {
                state.requests[reqIdx] = await api(`/pedidos/${state.requests[reqIdx].id}/comentarios`, {
                    method: 'POST',
                    body: { text: input.value }
                });
                renderVotingCards();
                showToast('Comentário registado!');
            } catch (err) {
                showToast(err.message);
            }
        }

        function toggleDetails(id) {
            const el = document.getElementById(id);
            if (el) el.classList.toggle('hidden');
        }

        // --- SISTEMA DE UTILS (MODAL & TOASTS) ---

        function showToast(message) {
            const container = document.getElementById('toast-container');
            const toast = document.createElement('div');
            toast.className = 'toast';
            toast.innerHTML = `<i class="fa-solid fa-circle-info text-orange-400"></i> <span>${esc(message)}</span>`;
            container.appendChild(toast);

            setTimeout(() => {
                toast.remove();
            }, 3000);
        }

        let pendingModalAction = null;

        function openModal(title, bodyText, onConfirm) {
            document.getElementById('modal-title').innerText = title;
            document.getElementById('modal-body').innerText = bodyText;
            pendingModalAction = onConfirm;
            document.getElementById('generic-modal').classList.remove('hidden');
        }

        function closeModal() {
            document.getElementById('generic-modal').classList.add('hidden');
        }

        document.getElementById('modal-confirm-btn').addEventListener('click', () => {
            if (pendingModalAction) pendingModalAction();
            closeModal();
        });
		
		function toggleReleaseForm() {
			const form = document.getElementById('release-form-container');
			if (form) {
				form.classList.toggle('hidden');
				if (!form.classList.contains('hidden')) {
					form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
				}
			}
		}

        // Inicialização: se já houver sessão guardada, entra diretamente
        window.onload = async function() {
            renderRequestsTables();
            renderVotingCards();
            if (!state.token) return;
            try {
                const { user } = await api('/auth/me');
                enterApp(user, state.token);
            } catch {
                state.token = null;
                localStorage.removeItem(TOKEN_KEY);
            }
        };
 
