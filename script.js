const API_URL = window.NEXUSENG_API_URL || 'http://localhost:3000/api';
        const TOKEN_KEY = 'nexuseng_token';
        const DASHBOARD_ACTIVITY_LIMIT = 5;
        const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
        const MAX_WORKSPACE_NAME_LENGTH = 50;
        const MAX_TEAM_MEMBERS = 12;

        const state = {
            currentUser: null,
            token: localStorage.getItem(TOKEN_KEY),
            currentView: 'dashboard',
            currentWorkspace: 'workspace-1',
            requests: [],   // vêm da API (MongoDB), já filtrados pelo servidor
            requestsRequestId: 0,
            tags: [],       // etiquetas existentes
            tagsRequestId: 0,
            filters: { q: '', status: '', tag: '', mine: false },
            workspaces: [],
            teams: [],
            members: [],
            backlog: [],
            backlogOptions: { requests: [], teams: [], sprints: [], releases: [] },
            releases: [],
            releaseEditingId: '',
            backlogHistory: [],
            backlogHistoryError: '',
            backlogEditor: null,
            draggedBacklogId: null,
            sprints: [],
            availableSprintFeatures: [],
            selectedSprintId: '',
            sprintItems: [],
            sprintTraceability: [],
            userStories: [],
            personas: [],
            personaEditingId: '',
            storyFeatureOptions: [],
            sprintStorySuggestions: [],
            notifications: [],
            notificationsError: '',
            metrics: null,
            metricsError: '',
            commentReplyTargets: {},
            commentEditing: null,
            commentMentionSelections: {},
            pendingRequestSubmission: null,
            dashboardActivity: [],
            dashboardActivityLoading: false,
            dashboardActivityError: '',
            dashboardActivityRequestId: 0
        };

        // --- LIGAÇÃO À API ---

        // Evita HTML injetado em textos escritos pelos utilizadores
        function esc(valor) {
            return String(valor ?? '').replace(/[&<>"']/g, c => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            }[c]));
        }

        function formatDateTimePt(value) {
            const date = value ? new Date(value) : null;
            return date && !Number.isNaN(date.getTime()) ? date.toLocaleString('pt-PT') : '';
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

        // Sem filtros chama-se só /pedidos (sem query string)
        function requestsQuery() {
            const f = state.filters;
            const params = new URLSearchParams();
            if (state.currentWorkspace) params.set('workspaceId', state.currentWorkspace);
            if (f.q.trim()) params.set('q', f.q.trim());
            if (f.status) params.set('status', f.status);
            if (f.tag) params.set('tag', f.tag);
            if (f.mine) params.set('mine', 'true');
            const qs = params.toString();
            return qs ? `?${qs}` : '';
        }

        async function loadRequests() {
            const requestId = ++state.requestsRequestId;
            const workspaceId = state.currentWorkspace;
            try {
                state.requests = await api(`/pedidos${requestsQuery()}`);
            } catch (err) {
                if (requestId !== state.requestsRequestId || workspaceId !== state.currentWorkspace) return;
                showToast(err.message);
                state.requests = [];
            }
            if (requestId !== state.requestsRequestId || workspaceId !== state.currentWorkspace) return;
            renderRequestsTables();
            renderVotingCards();
            if (state.currentView === 'roadmap') await loadMetrics();
        }

        async function loadNotifications() {
            try {
                const notifications = await api(`/notificacoes?workspaceId=${encodeURIComponent(state.currentWorkspace)}`);
                if (!Array.isArray(notifications)) throw new Error('O servidor devolveu notificações inválidas.');
                state.notifications = notifications;
                state.notificationsError = '';
            } catch (err) {
                state.notifications = [];
                state.notificationsError = err.message;
            }
            renderNotifications();
        }

        async function loadDashboardActivity(workspaceId = state.currentWorkspace) {
            const requestId = ++state.dashboardActivityRequestId;
            if (!workspaceId) {
                state.dashboardActivity = [];
                state.dashboardActivityLoading = false;
                state.dashboardActivityError = '';
                renderDashboardActivity();
                return;
            }

            state.dashboardActivityLoading = true;
            state.dashboardActivityError = '';
            renderDashboardActivity();
            try {
                const activity = await api(`/workspaces/${encodeURIComponent(workspaceId)}/historico`);
                if (requestId !== state.dashboardActivityRequestId || workspaceId !== state.currentWorkspace) return;
                if (!Array.isArray(activity)) throw new Error('O servidor devolveu um histórico inválido.');
                state.dashboardActivity = activity;
            } catch (err) {
                if (requestId !== state.dashboardActivityRequestId || workspaceId !== state.currentWorkspace) return;
                state.dashboardActivity = [];
                state.dashboardActivityError = err.message;
            }
            if (requestId !== state.dashboardActivityRequestId) return;
            state.dashboardActivityLoading = false;
            renderDashboardActivity();
        }

        function renderDashboardActivity() {
            const container = document.getElementById('dashboard-activity');
            if (!container) return;
            if (state.dashboardActivityLoading) {
                container.innerHTML = '<li class="text-xs text-slate-500">A carregar atividade...</li>';
                return;
            }
            if (state.dashboardActivityError) {
                container.innerHTML = `<li class="text-xs text-red-600">${esc(state.dashboardActivityError)}</li>`;
                return;
            }
            if (!state.currentWorkspace) {
                container.innerHTML = '<li class="text-xs text-slate-500">Selecione um workspace para consultar a atividade.</li>';
                return;
            }
            if (!state.dashboardActivity.length) {
                container.innerHTML = '<li class="text-xs text-slate-500">Não existem atividades recentes neste workspace.</li>';
                return;
            }

            container.innerHTML = state.dashboardActivity.slice(0, DASHBOARD_ACTIVITY_LIMIT).map(activity => {
                const title = [activity.entidade, activity.acao].filter(Boolean).join(' · ') || 'Atividade';
                const description = typeof activity.descricao === 'string' ? activity.descricao : '';
                const author = activity.autor?.nome || 'Utilizador desconhecido';
                const dateText = formatDateTimePt(activity.dataHora);
                return `
                    <li class="rounded-md border border-slate-100 bg-slate-50 p-2.5">
                        <p class="text-xs font-semibold text-slate-800">${esc(title)}</p>
                        ${description ? `<p class="mt-1 whitespace-pre-line text-xs text-slate-600">${esc(description)}</p>` : ''}
                        <p class="mt-1 text-[10px] text-slate-500">Por ${esc(author)}${dateText ? ` · ${esc(dateText)}` : ''}</p>
                    </li>
                `;
            }).join('');
        }

        async function loadMetrics() {
            const workspaceId = state.currentWorkspace;
            const period = document.getElementById('metrics-period')?.value || '30d';
            if (!workspaceId) {
                state.metrics = null;
                state.metricsError = '';
                renderMetrics();
                return;
            }
            try {
                const metrics = await api(`/metrics?workspaceId=${encodeURIComponent(workspaceId)}&period=${encodeURIComponent(period)}`);
                if (workspaceId !== state.currentWorkspace
                    || period !== document.getElementById('metrics-period')?.value) return;
                state.metrics = metrics;
                state.metricsError = '';
            } catch (err) {
                if (workspaceId !== state.currentWorkspace
                    || period !== document.getElementById('metrics-period')?.value) return;
                state.metrics = null;
                state.metricsError = err.message;
            }
            renderMetrics();
        }

        function renderMetrics() {
            const metrics = state.metrics;
            const error = document.getElementById('metrics-error');
            const periodNames = {
                '30d': 'Últimos 30 dias',
                '90d': 'Últimos 90 dias',
                '12m': 'Últimos 12 meses',
                all: 'Todo o período'
            };
            const period = document.getElementById('metrics-period')?.value || '30d';
            document.getElementById('metrics-period-label').textContent =
                `${periodNames[period] || 'Período selecionado'} · métricas do workspace atual`;
            error.textContent = state.metricsError;
            error.classList.toggle('hidden', !state.metricsError);

            const valores = {
                'metric-submitted': metrics?.requests?.submitted ?? '—',
                'metric-approved': metrics?.requests?.approved ?? '—',
                'metric-rejected': metrics?.requests?.rejected ?? '—',
                'metric-lead-time': metrics?.leadTime?.averageDays === null || metrics?.leadTime?.averageDays === undefined
                    ? '—' : `${metrics.leadTime.averageDays} dias`,
                'metric-cycle-time': metrics?.cycleTime?.averageDays === null || metrics?.cycleTime?.averageDays === undefined
                    ? '—' : `${metrics.cycleTime.averageDays} dias`,
                'metric-workload': metrics?.workload?.plannedItems ?? '—',
                'metric-roadmap-progress': metrics?.roadmap?.progressPercent === null || metrics?.roadmap?.progressPercent === undefined
                    ? '—' : `${metrics.roadmap.progressPercent}%`,
                'metric-release-features': metrics?.roadmap?.totalFeatures ?? '—'
            };
            Object.entries(valores).forEach(([id, value]) => {
                document.getElementById(id).textContent = value;
            });
            document.getElementById('metric-lead-sample').textContent = metrics
                ? `${metrics.leadTime.completedItems} itens concluídos com pedido associado`
                : '';
            document.getElementById('metric-cycle-sample').textContent = metrics
                ? `${metrics.cycleTime.completedItems} itens com ciclo registado`
                : '';
            document.getElementById('metric-workload-note').textContent = metrics
                ? `${metrics.workload.unscheduledAssignedItems} atribuídas sem datas planeadas`
                : '';
            document.getElementById('metric-roadmap-sample').textContent = metrics
                ? `${metrics.roadmap.completedFeatures} de ${metrics.roadmap.totalFeatures} funcionalidades concluídas`
                : '';

            const releases = metrics?.roadmap?.releases || [];
            document.getElementById('metric-release-breakdown').innerHTML = releases.length
                ? releases.map(release => `<div class="flex justify-between gap-2"><span>${esc(release.name)}</span><span>${release.features}</span></div>`).join('')
                : '<span>Sem releases no período.</span>';
            const teams = metrics?.workload?.teams || [];
            document.getElementById('metric-team-breakdown').innerHTML = teams.length
                ? teams.map(team => `<div class="flex justify-between gap-2"><span>${esc(team.name)}</span><span>${team.items}</span></div>`).join('')
                : '<span>Sem funcionalidades planeadas por equipa neste período.</span>';
        }

        function renderNotifications() {
            const container = document.getElementById('dashboard-notifications');
            if (!container) return;
            if (state.notificationsError) {
                container.innerHTML = `<p role="alert" class="text-xs text-red-600">Não foi possível carregar notificações: ${esc(state.notificationsError)}</p>`;
                return;
            }
            if (!state.notifications.length) {
                container.innerHTML = '<p class="text-xs text-slate-500">Não existem notificações.</p>';
                return;
            }
            container.innerHTML = state.notifications.map((notificacao) => {
                const lida = notificacao.lida ?? notificacao.read;
                const mensagem = notificacao.mensagem ?? notificacao.message ?? '';
                const tipo = notificacao.tipo ?? notificacao.type ?? 'ALTERACAO';
                const data = notificacao.dataHora ?? notificacao.date;
                const hora = formatDateTimePt(data);
                return `
                    <div class="flex items-start justify-between gap-3 rounded-md border p-2.5 ${lida ? 'border-slate-100 bg-slate-50' : 'border-orange-200 bg-orange-50'}">
                        <div class="text-xs text-slate-700">
                            <div class="font-bold ${tipo === 'MENCAO' ? 'text-orange-700' : 'text-slate-800'}">${tipo === 'MENCAO' ? 'Menção' : 'Alteração'}</div>
                            <p class="mt-1">${esc(mensagem)}</p>
                            ${hora ? `<span class="mt-1 block text-[10px] text-slate-400">${esc(hora)}</span>` : ''}
                        </div>
                        ${lida ? '' : `<button type="button" onclick="marcarNotificacaoComoLida('${esc(notificacao.id)}')" class="shrink-0 text-[10px] font-semibold text-orange-700 hover:text-orange-900">Marcar como lida</button>`}
                    </div>
                `;
            }).join('');
        }

        async function marcarNotificacaoComoLida(id) {
            try {
                await api(`/notificacoes/${encodeURIComponent(id)}/lida`, { method: 'PATCH' });
                await loadNotifications();
            } catch (err) {
                showToast(err.message);
            }
        }

        function backlogPath(suffix = '') {
            return `/backlog${suffix}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`;
        }

        async function loadBacklog() {
            const workspaceId = state.currentWorkspace;
            if (!workspaceId) {
                state.backlog = [];
                state.backlogOptions = { requests: [], teams: [], sprints: [], releases: [] };
                state.backlogHistory = [];
                state.backlogHistoryError = '';
                state.sprints = [];
                state.availableSprintFeatures = [];
                state.selectedSprintId = '';
                state.sprintItems = [];
                state.sprintTraceability = [];
                state.userStories = [];
                state.storyFeatureOptions = [];
                state.requests = [];
                state.tags = [];
                state.notifications = [];
                state.metrics = null;
                state.metricsError = '';
                renderBacklog();
                renderBacklogHistory();
                renderSprintControls();
                renderSprintBoard();
                renderSprintTraceability();
                renderWorkspaceStories();
                return;
            }
            try {
                const dados = await api(`/backlog?workspaceId=${encodeURIComponent(workspaceId)}`);
                if (workspaceId !== state.currentWorkspace) return;
                state.backlog = dados.items;
                state.backlogOptions = dados.options;
            } catch (err) {
                showToast(err.message);
            }
            await loadBacklogHistory(workspaceId);
            renderBacklog();
        }

        async function loadReleases() {
            const workspaceId = state.currentWorkspace;
            if (!workspaceId) {
                state.releases = [];
                state.backlog = [];
                renderReleases();
                renderRoadmapTimeline();
                return true;
            }
            try {
                const [releases, backlog] = await Promise.all([
                    api(`/releases?workspaceId=${encodeURIComponent(workspaceId)}`),
                    api(`/backlog?workspaceId=${encodeURIComponent(workspaceId)}`)
                ]);
                if (workspaceId !== state.currentWorkspace) return;
                state.releases = releases;
                state.backlog = backlog.items;
                state.backlogOptions = backlog.options;
                renderReleases();
                renderRoadmapTimeline();
                return true;
            } catch (err) {
                showToast(err.message);
                state.releases = [];
                renderReleases();
                renderRoadmapTimeline();
                return false;
            }
        }

        const releaseStates = {
            PLANEADA: 'Planeada',
            EM_PROGRESSO: 'Em Progresso',
            LANCADA: 'Lançada'
        };

        function renderReleases() {
            const container = document.getElementById('release-list');
            if (!container) return;
            const manager = state.currentUser?.role === 'Gestor de Produto';
            const createButton = document.getElementById('release-create-btn');
            if (createButton) createButton.classList.toggle('hidden', !manager);
            if (!state.releases.length) {
                container.innerHTML = '<p class="rounded-lg border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">Ainda não existem releases neste workspace.</p>';
                return;
            }
            container.innerHTML = state.releases.map(release => `
                <article class="rounded-r-lg border border-slate-200 border-l-4 border-l-[#d9480f] bg-white p-3.5 space-y-2">
                    <div class="flex flex-wrap items-start justify-between gap-2">
                        <div>
                            <h3 class="text-xs font-bold text-slate-800">${esc(release.name)}</h3>
                            <p class="mt-1 text-[11px] text-slate-500">${esc(release.description || 'Sem descrição.')}</p>
                        </div>
                        <span class="tag">${esc(releaseStates[release.state] || release.state)}</span>
                    </div>
                    <p class="text-[11px] text-slate-500">Início: ${esc(release.startDate || '—')} · Lançamento previsto: ${esc(release.targetDate)}</p>
                    <div class="flex flex-wrap gap-1">
                        ${(release.features || []).length
                            ? release.features.map(feature => `<span class="tag bg-orange-50 text-orange-800">${esc(feature.title)}</span>`).join('')
                            : '<span class="text-[11px] text-slate-400">Sem funcionalidades associadas.</span>'}
                    </div>
                    ${manager ? `<div class="flex justify-end gap-2">
                        <button type="button" onclick="showReleaseForm('${esc(release.id)}')" class="btn btn-outline py-1 px-2 text-[10px]" aria-label="Editar ${esc(release.name)}"><i class="fa-solid fa-pencil"></i> Editar</button>
                        <button type="button" onclick="deleteRelease('${esc(release.id)}')" class="btn btn-outline py-1 px-2 text-[10px]" aria-label="Eliminar ${esc(release.name)}"><i class="fa-solid fa-trash"></i> Eliminar</button>
                    </div>` : ''}
                </article>
            `).join('');
        }

        function renderRoadmapTimeline() {
            const container = document.getElementById('roadmap-timeline');
            if (!container) return;
            const monthsCount = Number(document.getElementById('roadmap-period')?.value) || 12;
            const type = document.getElementById('roadmap-type')?.value || 'TODOS';
            const now = new Date();
            const rangeStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
            const rangeEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsCount, 1));
            const rangeDays = (rangeEnd - rangeStart) / MILLISECONDS_PER_DAY;
            const months = Array.from({ length: monthsCount }, (_, index) =>
                new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + index, 1))
            );
            const formatMonth = date => date.toLocaleDateString('pt-PT', { month: 'short', year: 'numeric', timeZone: 'UTC' });
            const rows = [];

            state.releases.forEach(release => {
                const releaseStart = new Date(`${release.startDate || release.targetDate}T00:00:00Z`);
                const releaseEnd = new Date(`${release.targetDate}T00:00:00Z`);
                const features = release.features || [];
                if (type !== 'FUNCIONALIDADES') rows.push({
                    title: release.name,
                    start: releaseStart,
                    end: releaseEnd,
                    state: releaseStates[release.state] || release.state,
                    kind: 'release'
                });
                if (type !== 'RELEASES') features.forEach(feature => rows.push({
                    title: feature.title,
                    start: new Date(`${feature.startDate || release.startDate || release.targetDate}T00:00:00Z`),
                    end: new Date(`${feature.endDate || release.targetDate}T00:00:00Z`),
                    state: ({ POR_FAZER: 'Por Fazer', EM_PROGRESSO: 'Em Progresso', FEITO: 'Concluído' })[feature.state] || feature.state,
                    kind: 'feature'
                }));
            });

            const visible = rows.filter(row => Number.isFinite(row.start.getTime())
                && Number.isFinite(row.end.getTime())
                && row.end >= rangeStart
                && row.start < rangeEnd);
            if (!visible.length) {
                container.innerHTML = '<p class="rounded-lg border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">Não existem releases ou funcionalidades planeadas para o período selecionado.</p>';
                return;
            }
            const header = `
                <div class="grid min-w-[650px] grid-cols-[180px_1fr] border-b-2 border-[#d9480f] pb-2 text-xs font-bold text-slate-800">
                    <div>Release / Funcionalidade</div>
                    <div class="grid text-center" style="grid-template-columns:repeat(${monthsCount},minmax(0,1fr))">
                        ${months.map(month => `<span>${esc(formatMonth(month))}</span>`).join('')}
                    </div>
                </div>`;
            const body = visible.map(row => {
                const clippedStart = Math.max(row.start.getTime(), rangeStart.getTime());
                const clippedEnd = Math.min(row.end.getTime() + MILLISECONDS_PER_DAY, rangeEnd.getTime());
                const left = Math.max(0, ((clippedStart - rangeStart.getTime()) / (rangeDays * MILLISECONDS_PER_DAY)) * 100);
                const width = Math.max(2, ((clippedEnd - clippedStart) / (rangeDays * MILLISECONDS_PER_DAY)) * 100);
                const terminalState = row.kind === 'release' ? 'Lançada' : 'Concluído';
                const color = row.state === terminalState
                    ? 'bg-green-600'
                    : row.state === 'Em Progresso' ? 'bg-[#a13105]' : 'bg-[#f27f27]';
                return `
                    <div class="grid min-w-[650px] grid-cols-[180px_1fr] items-center gap-2 border-b border-slate-100 py-2">
                        <span class="truncate text-[11px] ${row.kind === 'feature' ? 'pl-3 text-slate-600' : 'font-semibold text-slate-800'}" title="${esc(row.title)}">${row.kind === 'feature' ? '- ' : ''}${esc(row.title)}</span>
                        <div class="relative h-8 rounded bg-slate-50" style="background-image:linear-gradient(to right,#e2e8f0 1px,transparent 1px);background-size:${100 / monthsCount}% 100%">
                            <div class="absolute top-1 h-6 overflow-hidden rounded px-2 py-1 text-center text-[10px] font-medium text-white ${color}" style="left:${left}%;width:${Math.min(width, 100 - left)}%;min-width:36px" title="${esc(row.state)}">${esc(row.state)}</div>
                        </div>
                    </div>`;
            }).join('');
            container.innerHTML = header + body;
        }

        function showReleaseForm(releaseId = '') {
            const form = document.getElementById('release-form-container');
            const release = state.releases.find(item => item.id === releaseId);
            state.releaseEditingId = release?.id || '';
            document.getElementById('release-form-title').textContent = release ? 'Editar Release' : 'Nova Release';
            document.getElementById('release-name').value = release?.name || '';
            document.getElementById('release-description').value = release?.description || '';
            document.getElementById('release-start').value = release?.startDate || '';
            document.getElementById('release-end').value = release?.targetDate || '';
            document.getElementById('release-status').value = release?.state || 'PLANEADA';
            const selectedIds = new Set((release?.features || []).map(feature => feature.id));
            renderReleaseFeatureOptions(selectedIds);
            form.classList.remove('hidden');
            form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        function renderBacklogFeatureCheckbox(feature, { inputName, selected, singleSelect = false, showDescription = false }) {
            const title = showDescription
                ? `<span class="block font-semibold text-slate-700">${esc(feature.title)}</span>`
                : esc(feature.title);
            const description = showDescription && feature.description
                ? `<span class="mt-0.5 block whitespace-pre-wrap text-[10px] text-slate-500">${esc(feature.description)}</span>`
                : '';
            const hoverClass = showDescription ? 'hover:bg-white' : 'hover:bg-slate-50';
            const contentClass = showDescription ? 'min-w-0' : '';
            return `
                <label class="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 ${hoverClass}">
                    <input type="checkbox" name="${esc(inputName)}" value="${esc(feature.id)}" ${selected ? 'checked' : ''} ${singleSelect ? 'onchange="selectRequestFeature(this)"' : ''} class="mt-0.5">
                    <span class="${contentClass}">
                        ${title}
                        ${description}
                    </span>
                </label>
            `;
        }

        function renderReleaseFeatureOptions(selectedIds = new Set()) {
            const container = document.getElementById('release-feature-options');
            if (!container) return;
            container.innerHTML = state.backlog.length
                ? state.backlog.map(feature => renderBacklogFeatureCheckbox(feature, {
                    inputName: 'releaseFeatureIds',
                    selected: selectedIds.has(feature.id)
                })).join('')
                : '<p class="px-2 py-1.5 text-slate-500">Não existem funcionalidades no backlog.</p>';
        }

        function hideReleaseForm() {
            document.getElementById('release-form-container')?.classList.add('hidden');
            state.releaseEditingId = '';
        }

        async function saveRelease(event) {
            event.preventDefault();
            const editing = Boolean(state.releaseEditingId);
            const body = {
                name: document.getElementById('release-name').value.trim(),
                description: document.getElementById('release-description').value.trim(),
                startDate: document.getElementById('release-start').value,
                targetDate: document.getElementById('release-end').value,
                state: document.getElementById('release-status').value,
                featureIds: [...document.querySelectorAll('#release-feature-options input[name="releaseFeatureIds"]:checked')]
                    .map(input => input.value)
            };
            const suffix = state.releaseEditingId ? `/${encodeURIComponent(state.releaseEditingId)}` : '';
            try {
                await api(`/releases${suffix}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: editing ? 'PUT' : 'POST',
                    body
                });
                hideReleaseForm();
                if (await loadReleases()) {
                    await loadMetrics();
                    showToast(editing ? 'Release atualizada.' : 'Release criada.');
                }
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteRelease(releaseId) {
            const release = state.releases.find(item => item.id === releaseId);
            if (!release) return;
            openModal('Eliminar Release', `Deseja eliminar "${release.name}"? As funcionalidades associadas não serão eliminadas.`, async () => {
                try {
                    await api(`/releases/${encodeURIComponent(releaseId)}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, { method: 'DELETE' });
                    if (await loadReleases()) {
                        await loadMetrics();
                        showToast('Release eliminada.');
                    }
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        async function loadBacklogHistory(workspaceId = state.currentWorkspace) {
            if (!workspaceId) {
                state.backlogHistory = [];
                state.backlogHistoryError = '';
                renderBacklogHistory();
                return;
            }
            try {
                const history = await api(`/backlog/history?workspaceId=${encodeURIComponent(workspaceId)}`);
                if (workspaceId !== state.currentWorkspace) return;
                state.backlogHistory = history;
                state.backlogHistoryError = '';
            } catch (err) {
                if (workspaceId !== state.currentWorkspace) return;
                state.backlogHistoryError = err.message;
                showToast(err.message);
            }
            renderBacklogHistory();
        }

        function renderBacklogHistory() {
            const body = document.getElementById('backlog-history-body');
            if (!body) return;
            if (state.backlogHistoryError) {
                body.innerHTML = `<tr><td colspan="4" class="p-3 text-center text-red-600">${esc(state.backlogHistoryError)}</td></tr>`;
                return;
            }
            if (!state.backlogHistory.length) {
                body.innerHTML = '<tr><td colspan="4" class="p-3 text-center text-slate-400">Ainda não existem alterações no Product Backlog.</td></tr>';
                return;
            }

            const labelsAcao = { criar: 'Criado', editar: 'Editado', eliminar: 'Eliminado', reordenar: 'Reordenado' };
            body.innerHTML = state.backlogHistory.map(entry => {
                const data = new Date(entry.date);
                const dataFormatada = Number.isNaN(data.getTime()) ? 'Data indisponível' : data.toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' });
                return `
                    <tr class="border-b border-slate-100 align-top">
                        <td class="whitespace-nowrap p-2.5 text-slate-600">${esc(dataFormatada)}</td>
                        <td class="p-2.5">
                            <span class="font-medium text-slate-800">${esc(entry.author?.name || 'Utilizador desconhecido')}</span>
                            ${entry.author?.email ? `<span class="mt-0.5 block text-[10px] text-slate-400">${esc(entry.author.email)}</span>` : ''}
                        </td>
                        <td class="p-2.5"><span class="tag">${esc(labelsAcao[entry.action] || entry.action)}</span></td>
                        <td class="p-2.5 text-slate-600">${esc(entry.content)}</td>
                    </tr>
                `;
            }).join('');
        }

        function optionMarkup(opcoes, selecionado, labelVazio) {
            return `<option value="">${labelVazio}</option>${opcoes.map(opcao => `
                <option value="${esc(opcao.id)}" ${opcao.id === selecionado ? 'selected' : ''}>${esc(opcao.name || opcao.title)}</option>
            `).join('')}`;
        }

        function renderBacklogEditor(item, estadoInicial) {
            const opcoes = state.backlogOptions;
            const estado = item?.state || estadoInicial;
            const dependencias = item?.dependencies || [];
            return `
                <form class="bg-white p-3 rounded-md border border-slate-200 border-l-4 border-l-[#d9480f] shadow-sm text-xs space-y-3" onsubmit="saveBacklogItem(event)">
                    ${item ? `
                    <button type="button" onclick="toggleBacklogEditor('${esc(item.id)}')" aria-label="Recolher detalhes de ${esc(item.title)}" class="flex w-full items-center justify-between gap-2 border-b border-slate-100 pb-2 text-left font-bold text-slate-800 hover:text-orange-700">
                        <span class="truncate">${esc(item.title)}</span>
                        <i class="fa-solid fa-chevron-up shrink-0 text-[10px]"></i>
                    </button>` : '<div class="border-b border-slate-100 pb-2 font-bold text-slate-800">Nova funcionalidade</div>'}

                    <label class="block font-semibold" for="backlog-title">Nome</label>
                    <input id="backlog-title" name="title" required maxlength="200" value="${esc(item?.title || '')}" class="w-full p-1.5 border rounded bg-slate-50 text-xs" placeholder="Nome da funcionalidade">

                    <label class="block font-semibold" for="backlog-description">Descrição</label>
                    <textarea id="backlog-description" name="description" rows="2" class="w-full p-1.5 border rounded bg-slate-50 text-xs" placeholder="Descreva a funcionalidade">${esc(item?.description || '')}</textarea>

                    <label class="block font-semibold" for="backlog-state">Estado</label>
                    <select id="backlog-state" name="state" class="w-full p-1.5 border rounded bg-slate-50 text-xs">
                        <option value="POR_FAZER" ${estado === 'POR_FAZER' ? 'selected' : ''}>Por fazer</option>
                        <option value="EM_PROGRESSO" ${estado === 'EM_PROGRESSO' ? 'selected' : ''}>Em desenvolvimento</option>
                        <option value="FEITO" ${estado === 'FEITO' ? 'selected' : ''}>Concluído</option>
                    </select>

                    <label class="block font-semibold" for="backlog-team">Equipa</label>
                    <select id="backlog-team" name="teamId" class="w-full p-1.5 border rounded bg-slate-50 text-xs">
                        ${optionMarkup(opcoes.teams, item?.teamId, 'Sem equipa associada')}
                    </select>

                    <label class="block font-semibold" for="backlog-request"><i class="fa-solid fa-link"></i> Pedido associado</label>
                    <select id="backlog-request" name="requestId" class="w-full p-1.5 border rounded bg-slate-50 text-xs">
                        ${optionMarkup(opcoes.requests, item?.requestId, 'Sem pedido associado')}
                    </select>

                    <label class="block font-semibold" for="backlog-sprint"><i class="fa-solid fa-flag-checkered"></i> Sprint</label>
                    <select id="backlog-sprint" name="sprintId" class="w-full p-1.5 border rounded bg-slate-50 text-xs">
                        ${optionMarkup(opcoes.sprints, item?.sprintId, 'Sem sprint associada')}
                    </select>

                    <label class="block font-semibold" for="backlog-release">Release</label>
                    <select id="backlog-release" name="releaseId" class="w-full p-1.5 border rounded bg-slate-50 text-xs">
                        ${optionMarkup(opcoes.releases, item?.releaseId, 'Sem release associada')}
                    </select>

                    <span class="block font-semibold">Dependências</span>
                    <details id="backlog-dependencies" class="relative">
                        <summary class="flex cursor-pointer list-none items-center justify-between rounded border bg-slate-50 p-1.5 text-xs">
                            <span id="backlog-dependencies-label">${dependencias.length ? `${dependencias.length} selecionada(s)` : 'Selecionar dependências'}</span>
                            <i class="fa-solid fa-chevron-down text-[10px]"></i>
                        </summary>
                        <div id="backlog-dependency-options" class="absolute z-20 mt-1 max-h-40 w-full overflow-y-auto rounded border border-slate-200 bg-white p-2 shadow-lg">
                        ${state.backlog.map(feature => `
                            <label class="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-slate-50 ${feature.id === item?.id ? 'text-slate-400' : 'text-slate-700'}">
                                <input type="checkbox" name="dependencyIds" value="${esc(feature.id)}" ${feature.id === item?.id ? 'disabled' : ''} ${dependencias.some(dependency => dependency.id === feature.id) ? 'checked' : ''} onchange="updateBacklogDependencyLabel()">
                                <span>${esc(feature.title)}</span>
                            </label>
                        `).join('')}
                        ${state.backlog.length ? '' : '<span class="block px-1.5 py-1 text-slate-500">Ainda não existem itens neste workspace.</span>'}
                        </div>
                    </details>

                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <label class="block font-semibold" for="backlog-impact">Impacto</label>
                            <select id="backlog-impact" name="impact" class="w-full p-1 border rounded text-xs bg-slate-50">
                                <option value="">Não definido</option>
                                <option value="ALTO" ${item?.impact === 'ALTO' ? 'selected' : ''}>Alto</option>
                                <option value="MEDIO" ${item?.impact === 'MEDIO' ? 'selected' : ''}>Médio</option>
                                <option value="BAIXO" ${item?.impact === 'BAIXO' ? 'selected' : ''}>Baixo</option>
                            </select>
                        </div>
                        <div>
                            <label class="block font-semibold" for="backlog-effort">Esforço</label>
                            <select id="backlog-effort" name="effort" class="w-full p-1 border rounded text-xs bg-slate-50">
                                <option value="">Não definido</option>
                                <option value="ALTO" ${item?.effort === 'ALTO' ? 'selected' : ''}>Alto</option>
                                <option value="MEDIO" ${item?.effort === 'MEDIO' ? 'selected' : ''}>Médio</option>
                                <option value="BAIXO" ${item?.effort === 'BAIXO' ? 'selected' : ''}>Baixo</option>
                            </select>
                        </div>
                    </div>

                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <label class="block font-semibold" for="backlog-start-date">Data de início</label>
                            <input id="backlog-start-date" name="startDate" type="date" value="${esc(item?.startDate || '')}" class="w-full p-1 border rounded text-xs bg-slate-50">
                        </div>
                        <div>
                            <label class="block font-semibold" for="backlog-end-date">Data de fim</label>
                            <input id="backlog-end-date" name="endDate" type="date" value="${esc(item?.endDate || '')}" class="w-full p-1 border rounded text-xs bg-slate-50">
                        </div>
                    </div>

                    <div class="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">
                        <button type="submit" class="btn col-span-2 flex items-center justify-center gap-2 py-2"><i class="fa-solid fa-floppy-disk"></i><span>Guardar alterações</span></button>
                        <button type="button" onclick="cancelBacklogEditor()" class="btn btn-outline flex items-center justify-center gap-2 py-1.5"><i class="fa-solid fa-xmark"></i><span>Cancelar</span></button>
                        ${item ? `<button type="button" onclick="deleteBacklogItem('${esc(item.id)}')" class="btn btn-outline flex items-center justify-center gap-2 py-1.5 text-red-600 hover:bg-red-50"><i class="fa-solid fa-trash"></i><span>Eliminar</span></button>` : '<span class="col-span-1"></span>'}
                    </div>
                </form>
            `;
        }

        function renderBacklog() {
            const board = document.getElementById('backlog-board');
            renderRequestFeatureOptions();
            if (!board) return;
            const colunas = [
                { estado: 'POR_FAZER', titulo: 'To Do', border: 'border-[#d9480f]' },
                { estado: 'EM_PROGRESSO', titulo: 'In Progress', border: 'border-orange-500' },
                { estado: 'FEITO', titulo: 'Done', border: 'border-green-600' }
            ];
            const eGestor = state.currentUser?.role === 'Gestor de Produto';

            board.innerHTML = colunas.map(coluna => {
                const items = state.backlog.filter(item => item.state === coluna.estado);
                const editor = state.backlogEditor?.state === coluna.estado ? state.backlogEditor : null;
                const cards = items.map(item => {
                    if (editor?.id === item.id) return renderBacklogEditor(item, coluna.estado);
                    const pedidosAssociados = item.associatedRequests || [];
                    const itemTitle = eGestor
                        ? `<button type="button" draggable="true" ondragstart="startBacklogDrag(event, '${esc(item.id)}')" ondragover="allowBacklogDrop(event, '${esc(item.id)}')" ondrop="dropBacklogItem(event, '${esc(item.id)}')" ondragend="endBacklogDrag()" onclick="openBacklogEditor('${esc(item.id)}')" class="w-full text-left text-xs font-semibold text-slate-800 hover:text-orange-700 cursor-move">${esc(item.title)}</button>`
                        : `<div class="text-xs font-semibold text-slate-800">${esc(item.title)}</div>`;
                    const requestsList = pedidosAssociados.length ? `
                        <div class="mt-2 border-t border-slate-100 pt-2">
                            <p class="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Pedidos associados</p>
                            <ul class="space-y-1.5">
                                ${pedidosAssociados.map(request => `
                                    <li class="rounded bg-slate-50 px-2 py-1.5">
                                        <p class="text-[11px] font-semibold text-slate-700">${esc(request.title)}</p>
                                        <p class="mt-0.5 whitespace-pre-wrap text-[10px] font-normal text-slate-500">${esc(request.description || '')}</p>
                                    </li>
                                `).join('')}
                            </ul>
                        </div>
                    ` : '';
                    const details = [
                        item.teamName && `Equipa: ${item.teamName}`,
                        item.impact && `Impacto: ${item.impact}`,
                        item.effort && `Esforço: ${item.effort}`,
                        item.releaseName && `Release: ${item.releaseName}`,
                        item.sprintName && `Sprint: ${item.sprintName}`,
                        item.startDate && `Início: ${item.startDate}`,
                        item.endDate && `Fim: ${item.endDate}`,
                        item.dependencies?.length && `Dependências: ${item.dependencies.map(dependency => dependency.title).join(', ')}`
                    ].filter(Boolean);
                    return `
                        <article class="space-y-2 rounded-md border-l-4 ${coluna.border} bg-white p-3 shadow-sm">
                            ${itemTitle}
                            <p class="whitespace-pre-line text-[11px] leading-relaxed text-slate-600">${esc(item.description || 'Sem descrição.')}</p>
                            ${details.length ? `<div class="space-y-0.5 border-t border-slate-100 pt-2 text-[10px] text-slate-500">${details.map(detail => `<p>${esc(detail)}</p>`).join('')}</div>` : ''}
                            ${requestsList}
                        </article>`;
                });
                if (editor && !editor.id) cards.push(renderBacklogEditor(null, coluna.estado));
                return `
                    <div class="bg-slate-100 p-3 rounded-xl border border-slate-200 min-h-[220px] space-y-2">
                        <h3 class="text-xs font-bold text-slate-800 mb-3 border-b border-slate-200 pb-2 flex justify-between items-center">
                            <span>${coluna.titulo} <span class="text-slate-400 font-normal">(${items.length})</span></span>
                            ${eGestor ? `<button type="button" onclick="openBacklogEditor(null, '${coluna.estado}')" class="btn py-0.5 px-2" aria-label="Adicionar funcionalidade a ${coluna.titulo}">+</button>` : ''}
                        </h3>
                        ${cards.join('') || '<p class="text-xs text-slate-400">Sem funcionalidades.</p>'}
                    </div>
                `;
            }).join('');
        }

        function startBacklogDrag(event, id) {
            if (state.currentUser?.role !== 'Gestor de Produto') {
                event.preventDefault();
                return;
            }
            state.draggedBacklogId = id;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', id);
        }

        function endBacklogDrag() {
            state.draggedBacklogId = null;
        }

        function allowBacklogDrop(event, targetId) {
            const dragged = state.backlog.find(item => item.id === state.draggedBacklogId);
            const target = state.backlog.find(item => item.id === targetId);
            if (!dragged || !target || dragged.state !== target.state || dragged.id === target.id) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
        }

        async function dropBacklogItem(event, targetId) {
            event.preventDefault();
            const draggedId = event.dataTransfer.getData('text/plain') || state.draggedBacklogId;
            state.draggedBacklogId = null;
            if (!draggedId || draggedId === targetId) return;

            const original = [...state.backlog].sort((a, b) => a.position - b.position);
            const ordered = [...original];
            const draggedIndex = ordered.findIndex(item => item.id === draggedId);
            const targetIndex = ordered.findIndex(item => item.id === targetId);
            if (draggedIndex < 0 || targetIndex < 0) return;
            if (ordered[draggedIndex].state !== ordered[targetIndex].state) return;

            const [dragged] = ordered.splice(draggedIndex, 1);
            ordered.splice(draggedIndex < targetIndex ? targetIndex - 1 : targetIndex, 0, dragged);
            if (ordered.every((item, index) => item.id === original[index].id)) return;

            state.backlog = ordered.map((item, position) => ({ ...item, position }));
            renderBacklog();
            try {
                const { items } = await api(backlogPath('/reorder'), {
                    method: 'PUT',
                    body: { itemIds: state.backlog.map(item => item.id) }
                });
                state.backlog = items;
                renderBacklog();
                showToast('Ordem do backlog atualizada.');
                await loadBacklogHistory();
            } catch (err) {
                state.backlog = original;
                renderBacklog();
                showToast(err.message);
            }
        }

        function openBacklogEditor(id, estado) {
            const item = id ? state.backlog.find(feature => feature.id === id) : null;
            state.backlogEditor = item
                ? { id: item.id, state: item.state }
                : { id: null, state: estado || 'POR_FAZER' };
            renderBacklog();
        }

        function toggleBacklogEditor(id) {
            if (state.backlogEditor?.id !== id) return;
            state.backlogEditor = null;
            renderBacklog();
        }

        function cancelBacklogEditor() {
            state.backlogEditor = null;
            renderBacklog();
        }

        function updateBacklogDependencyLabel() {
            const quantidade = document.querySelectorAll('#backlog-dependency-options input[name="dependencyIds"]:checked').length;
            const label = document.getElementById('backlog-dependencies-label');
            if (label) label.textContent = quantidade ? `${quantidade} selecionada(s)` : 'Selecionar dependências';
        }

        async function saveBacklogItem(event) {
            event.preventDefault();
            const form = event.currentTarget;
            const dados = new FormData(form);
            const body = {
                title: dados.get('title'),
                description: dados.get('description'),
                state: dados.get('state'),
                teamId: dados.get('teamId'),
                requestId: dados.get('requestId'),
                sprintId: dados.get('sprintId'),
                releaseId: dados.get('releaseId'),
                dependencyIds: dados.getAll('dependencyIds'),
                impact: dados.get('impact'),
                effort: dados.get('effort'),
                startDate: dados.get('startDate'),
                endDate: dados.get('endDate')
            };
            const id = state.backlogEditor?.id;
            try {
                const item = await api(backlogPath(id ? `/${encodeURIComponent(id)}` : ''), {
                    method: id ? 'PUT' : 'POST',
                    body
                });
                state.backlog = id
                    ? state.backlog.map(feature => feature.id === id ? item : feature)
                    : [...state.backlog, item];
                state.backlogEditor = null;
                renderBacklog();
                showToast('Funcionalidade guardada com sucesso.');
                await loadBacklog();
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteBacklogItem(id) {
            const item = state.backlog.find(feature => feature.id === id);
            if (!item) return;
            openModal(
                'Eliminar funcionalidade',
                `Deseja eliminar "${item.title}"? Esta ação não pode ser desfeita.`,
                async () => {
                    try {
                        await api(backlogPath(`/${encodeURIComponent(id)}`), { method: 'DELETE' });
                        state.backlog = state.backlog.filter(feature => feature.id !== id);
                        state.backlogEditor = null;
                        renderBacklog();
                        showToast('Funcionalidade eliminada.');
                        await loadBacklog();
                    } catch (err) {
                        showToast(err.message);
                    }
                }
            );
        }

        function sprintPath(sprintId = '', suffix = '') {
            const path = sprintId ? `/sprints/${encodeURIComponent(sprintId)}${suffix}` : '/sprints';
            return `${path}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`;
        }

        function workspaceStoriesPath(suffix = '') {
            return `/sprints/user-stories${suffix}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`;
        }

        function sprintStateLabel(value) {
            return ({
                POR_FAZER: 'Por fazer',
                EM_DESENVOLVIMENTO: 'Em desenvolvimento',
                EM_TESTES: 'Em testes',
                CONCLUIDO: 'Concluído'
            })[value] || value;
        }

        function sprintLifecycleLabel(value) {
            return ({ PLANEADA: 'Planeada', EM_CURSO: 'Em curso', CONCLUIDA: 'Concluída' })[value] || value;
        }

        async function loadSprints() {
            const workspaceId = state.currentWorkspace;
            if (!workspaceId) {
                state.sprints = [];
                state.availableSprintFeatures = [];
                state.selectedSprintId = '';
                state.sprintItems = [];
                state.sprintTraceability = [];
                state.userStories = [];
                state.personas = [];
                state.storyFeatureOptions = [];
                renderSprintControls();
                renderSprintBoard();
                renderSprintTraceability();
                renderWorkspaceStories();
                renderWorkspacePersonas();
                return;
            }
            await Promise.all([loadWorkspaceStories(workspaceId), loadPersonas(workspaceId)]);
            try {
                const data = await api(sprintPath());
                if (workspaceId !== state.currentWorkspace) return;
                state.sprints = data.sprints || [];
                state.availableSprintFeatures = data.availableFeatures || [];
                if (!state.sprints.some(sprint => sprint.id === state.selectedSprintId)) {
                    state.selectedSprintId = state.sprints[0]?.id || '';
                }
                renderSprintControls();
                await loadSprintBoard();
            } catch (err) {
                if (workspaceId !== state.currentWorkspace) return;
                state.sprints = [];
                state.availableSprintFeatures = [];
                state.selectedSprintId = '';
                renderSprintControls();
                renderSprintBoard();
                renderSprintTraceability();
                renderWorkspaceStories();
                showToast(err.message);
            }
        }

        async function loadWorkspaceStories(workspaceId = state.currentWorkspace) {
            if (!workspaceId) {
                state.userStories = [];
                state.storyFeatureOptions = [];
                renderWorkspaceStories();
                return;
            }
            try {
                const result = await api(`/sprints/user-stories?workspaceId=${encodeURIComponent(workspaceId)}`);
                if (workspaceId !== state.currentWorkspace) return;
                state.userStories = result.items || [];
                state.storyFeatureOptions = result.features || [];
                renderWorkspaceStories();
                renderSprintStoryFeatureOptions();
            } catch (err) {
                if (workspaceId !== state.currentWorkspace) return;
                state.userStories = [];
                state.storyFeatureOptions = [];
                renderWorkspaceStories();
                showToast(err.message);
            }
        }

        async function loadPersonas(workspaceId = state.currentWorkspace) {
            if (!workspaceId) {
                state.personas = [];
                renderWorkspacePersonas();
                return;
            }
            try {
                const personas = await api(`/sprints/personas?workspaceId=${encodeURIComponent(workspaceId)}`);
                if (workspaceId !== state.currentWorkspace) return;
                state.personas = personas;
            } catch (err) {
                if (workspaceId !== state.currentWorkspace) return;
                state.personas = [];
                showToast(err.message);
            }
            renderWorkspacePersonas();
        }

        async function loadSprintBoard() {
            const workspaceId = state.currentWorkspace;
            const sprintId = state.selectedSprintId;
            if (!workspaceId || !sprintId) {
                state.sprintItems = [];
                state.sprintTraceability = [];
                renderSprintBoard();
                renderSprintTraceability();
                return;
            }
            try {
                const [board, traceability] = await Promise.all([
                    api(sprintPath(sprintId, '/board')),
                    api(sprintPath(sprintId, '/rastreabilidade'))
                ]);
                if (workspaceId !== state.currentWorkspace || sprintId !== state.selectedSprintId) return;
                state.sprintItems = board.items || [];
                state.availableSprintFeatures = board.availableFeatures || state.availableSprintFeatures;
                state.sprintTraceability = traceability;
                renderSprintControls();
                renderSprintBoard();
                renderSprintTraceability();
            } catch (err) {
                if (workspaceId !== state.currentWorkspace || sprintId !== state.selectedSprintId) return;
                state.sprintItems = [];
                state.sprintTraceability = [];
                renderSprintBoard();
                renderSprintTraceability();
                showToast(err.message);
            }
        }

        function renderSprintControls() {
            const selector = document.getElementById('sprint-select');
            if (!selector) return;
            selector.innerHTML = state.sprints.length
                ? state.sprints.map(sprint => `<option value="${esc(sprint.id)}" ${sprint.id === state.selectedSprintId ? 'selected' : ''}>${esc(sprint.name)}</option>`).join('')
                : '<option value="">Sem sprints</option>';
            selector.disabled = !state.sprints.length;

            const selected = state.sprints.find(sprint => sprint.id === state.selectedSprintId);
            const manager = state.currentUser?.role === 'Gestor de Produto' && Boolean(state.currentWorkspace);
            const editButton = document.getElementById('sprint-edit-btn');
            const deleteButton = document.getElementById('sprint-delete-btn');
            const createButton = document.getElementById('sprint-create-btn');
            const assignment = document.getElementById('sprint-feature-assignment');
            editButton.disabled = !selected;
            deleteButton.disabled = !selected;
            createButton.classList.toggle('hidden', !manager);
            editButton.classList.toggle('hidden', !manager);
            deleteButton.classList.toggle('hidden', !manager);
            assignment.classList.toggle('hidden', !manager || !selected);

            const featureSelect = document.getElementById('sprint-feature-select');
            featureSelect.innerHTML = state.availableSprintFeatures.length
                ? state.availableSprintFeatures.map(item => `<option value="${esc(item.id)}">${esc(item.title)}</option>`).join('')
                : '<option value="">Sem funcionalidades disponíveis</option>';
            featureSelect.disabled = !state.availableSprintFeatures.length;
            const addButton = assignment.querySelector('button');
            if (addButton) addButton.disabled = !state.availableSprintFeatures.length;
        }

        function selectSprint(sprintId) {
            state.selectedSprintId = sprintId;
            renderSprintControls();
            loadSprintBoard();
        }

        function renderSprintBoard() {
            const board = document.getElementById('sprint-board');
            if (!board) return;
            const selected = state.sprints.find(sprint => sprint.id === state.selectedSprintId);
            const summary = document.getElementById('sprint-summary');
            if (!selected) {
                summary.textContent = 'Selecione ou crie uma sprint.';
                board.innerHTML = '<p class="col-span-full rounded-lg border border-dashed border-slate-300 p-8 text-center text-xs text-slate-400">Ainda não existem sprints neste workspace.</p>';
                return;
            }
            summary.textContent = `${selected.startDate} – ${selected.endDate} · ${sprintLifecycleLabel(selected.state)}`;

            const lanes = [
                { state: 'POR_FAZER', title: 'To Do', border: 'border-slate-400' },
                { state: 'EM_DESENVOLVIMENTO', title: 'Em Desenvolvimento', border: 'border-orange-500' },
                { state: 'EM_TESTES', title: 'Em Testes', border: 'border-blue-500' },
                { state: 'CONCLUIDO', title: 'Concluído', border: 'border-green-600' }
            ];
            const canUpdate = ['Gestor de Produto', 'Developer'].includes(state.currentUser?.role);
            const canManage = state.currentUser?.role === 'Gestor de Produto';
            board.innerHTML = lanes.map(lane => {
                const items = state.sprintItems.filter(item => item.state === lane.state);
                return `
                    <div class="min-h-[220px] space-y-2 rounded-lg border border-slate-200 bg-slate-100 p-3">
                        <h3 class="flex items-center justify-between border-b border-slate-200 pb-2 text-xs font-bold text-slate-800">
                            <span>${lane.title}</span><span class="font-normal text-slate-400">${items.length}</span>
                        </h3>
                        ${items.map(item => renderSprintFeature(item, lane, canUpdate, canManage)).join('') || '<p class="pt-2 text-xs text-slate-400">Sem funcionalidades.</p>'}
                    </div>
                `;
            }).join('');
        }

        function renderSprintFeature(item, lane, canUpdate, canManage) {
            return `
                <article class="space-y-3 rounded-xl border border-slate-200 border-l-4 ${lane.border} bg-white p-4 text-xs shadow-sm transition hover:shadow-md">
                    <div class="flex items-start justify-between gap-2">
                        <h4 class="text-sm font-bold leading-snug text-slate-800">${esc(item.title)}</h4>
                        <span class="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">${sprintStateLabel(item.state)}</span>
                    </div>
                    ${item.description ? `<p class="whitespace-pre-line leading-relaxed text-slate-600">${esc(item.description)}</p>` : ''}
                    ${item.request ? `<div class="rounded-lg bg-orange-50 px-3 py-2 text-[11px] text-orange-800"><span class="font-semibold">Pedido associado</span><p class="mt-0.5">${esc(item.request.title)}</p></div>` : ''}
                    ${item.implementationUrl ? `<a href="${esc(item.implementationUrl)}" target="_blank" rel="noopener noreferrer" class="block break-all rounded-lg bg-blue-50 px-3 py-2 text-[11px] font-medium text-blue-700 underline">Abrir implementação</a>` : ''}
                    ${canUpdate ? `
                        <form id="sprint-implementation-form-${esc(item.id)}" onsubmit="saveSprintFeatureImplementation(event, '${esc(item.id)}')" class="space-y-2 rounded-lg border border-slate-100 p-3">
                            <label for="sprint-implementation-${esc(item.id)}" class="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Link da implementação</label>
                            <input id="sprint-implementation-${esc(item.id)}" type="url" required maxlength="2048" value="${esc(item.implementationUrl || '')}" placeholder="https://..." class="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs">
                            <div class="flex flex-wrap gap-2">
                                <button type="submit" class="btn py-1.5 px-3 text-[10px]">Guardar link</button>
                                ${item.implementationUrl ? `<button type="button" onclick="deleteSprintFeatureImplementation('${esc(item.id)}')" class="btn btn-outline py-1.5 px-3 text-[10px] text-red-600">Eliminar link</button>` : ''}
                            </div>
                        </form>
                    ` : ''}
                    ${canUpdate ? `
                        <div>
                            <label class="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500" for="sprint-state-${esc(item.id)}">Estado na sprint</label>
                            <select id="sprint-state-${esc(item.id)}" onchange="updateSprintFeatureState('${esc(item.id)}', this.value)" class="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs">
                            ${['POR_FAZER', 'EM_DESENVOLVIMENTO', 'EM_TESTES', 'CONCLUIDO'].map(status => `<option value="${status}" ${status === item.state ? 'selected' : ''}>${sprintStateLabel(status)}</option>`).join('')}
                            </select>
                        </div>
                    ` : ''}
                    <div class="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <span class="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] text-slate-600">${(item.stories || []).length} User Stories</span>
                        ${canManage ? `<button type="button" onclick="openSprintStoryModal('${esc(item.id)}')" class="rounded-lg border border-orange-200 px-2.5 py-1.5 text-[10px] font-semibold text-orange-700 hover:bg-orange-50">+ User Story</button>` : ''}
                    </div>
                    ${(item.stories || []).length ? `<div class="max-h-24 space-y-1 overflow-y-auto border-l-2 border-slate-200 pl-2">${item.stories.map(story => `<p class="line-clamp-2 text-[10px] leading-relaxed text-slate-500">${esc(story.text)}</p>`).join('')}</div>` : ''}
                    ${canManage ? `<button type="button" onclick="removeFeatureFromSprint('${esc(item.id)}')" class="text-[10px] font-medium text-red-600 hover:underline">Remover da sprint</button>` : ''}
                </article>
            `;
        }

        function renderSprintStoryFeatureOptions(selected = '') {
            const selector = document.getElementById('sprint-story-feature-select');
            if (!selector) return;
            selector.innerHTML = `<option value="">Sem funcionalidade associada</option>${state.storyFeatureOptions.map(feature => `
                <option value="${esc(feature.id)}" data-has-request="${feature.hasRequest ? 'true' : 'false'}" ${feature.id === selected ? 'selected' : ''}>${esc(feature.title)}</option>
            `).join('')}`;
            updateStoryGenerationControls();
        }

        function renderWorkspaceStories() {
            const container = document.getElementById('workspace-user-stories');
            if (!container) return;
            const canEdit = Boolean(state.currentWorkspace) && state.currentUser?.role === 'Gestor de Produto';
            const createButton = document.getElementById('user-story-create-btn');
            if (createButton) createButton.classList.toggle('hidden', !canEdit);
            if (!state.userStories.length) {
                container.innerHTML = '<p class="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">Ainda não existem User Stories neste workspace. Pode criar uma sem a associar a um pedido ou a uma sprint.</p>';
                return;
            }
            container.innerHTML = state.userStories.map(story => {
                const criteria = (story.criteria || []).map(criterion => criterion.description).join('\n---\n');
                const savedCriteria = (story.criteria || []).map((criterion, index) => `
                    <div class="flex items-start justify-between gap-2 rounded-lg bg-slate-50 p-2 text-[10px]">
                        <p class="whitespace-pre-line text-slate-600">${esc(criterion.description)}</p>
                        ${canEdit ? `<button type="button" onclick="deleteWorkspaceStoryCriterion('${esc(story.id)}', '${esc(criterion.id)}')" class="shrink-0 text-red-600 hover:underline" aria-label="Eliminar critério ${index + 1}">Eliminar</button>` : ''}
                    </div>
                `).join('');
                const implementations = (story.implementations || []).map(implementation => {
                    if (!implementation.id || !implementation.url || !/^https?:\/\//i.test(implementation.url)) return '';
                    return canEdit ? `
                            <div class="flex flex-col gap-2 sm:flex-row">
                                <form class="flex min-w-0 flex-1 gap-2" onsubmit="updateWorkspaceStoryImplementation(event, '${esc(story.id)}', '${esc(implementation.id)}')">
                                    <input id="workspace-story-implementation-${esc(implementation.id)}" name="url" type="url" required value="${esc(implementation.url)}" class="min-w-0 flex-1 rounded-lg border border-slate-200 p-2 text-[10px]">
                                    <button type="submit" class="btn py-1.5 text-[10px]">Guardar URL</button>
                                </form>
                                <button type="button" onclick="deleteWorkspaceStoryImplementation('${esc(story.id)}', '${esc(implementation.id)}')" class="btn btn-outline py-1.5 text-[10px] text-red-600">Eliminar URL</button>
                            </div>`
                        : `<a class="block break-all text-[10px] text-blue-700 underline" href="${esc(implementation.url)}" target="_blank" rel="noopener noreferrer">${esc(implementation.url)}</a>`;
                }).join('');
                return `
                    <article class="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <div class="flex items-start justify-between gap-3">
                            <div>
                                <span class="text-[10px] font-semibold uppercase tracking-wide text-orange-700">User Story</span>
                                <p class="mt-1 text-[11px] text-slate-500">${story.featureTitle ? `Funcionalidade: ${esc(story.featureTitle)}` : 'Sem funcionalidade associada'}</p>
                            </div>
                            <div class="flex items-center gap-2">
                                <span class="rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-500">${(story.criteria || []).length} critérios</span>
                                ${canEdit ? `<button type="button" onclick="deleteWorkspaceStory('${esc(story.id)}')" class="text-[10px] font-medium text-red-600 hover:underline">Eliminar User Story</button>` : ''}
                            </div>
                        </div>
                        <label for="workspace-story-text-${esc(story.id)}" class="block text-[10px] font-semibold text-slate-500">Texto</label>
                        <textarea id="workspace-story-text-${esc(story.id)}" rows="2" ${canEdit ? '' : 'readonly'} class="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">${esc(story.text)}</textarea>
                        <label for="workspace-story-feature-${esc(story.id)}" class="block text-[10px] font-semibold text-slate-500">Funcionalidade associada (opcional)</label>
                        <select id="workspace-story-feature-${esc(story.id)}" ${canEdit ? '' : 'disabled'} class="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs">
                            <option value="">Sem funcionalidade associada</option>
                            ${state.storyFeatureOptions.map(feature => `<option value="${esc(feature.id)}" ${feature.id === story.featureId ? 'selected' : ''}>${esc(feature.title)}</option>`).join('')}
                        </select>
                        <label for="workspace-story-criteria-${esc(story.id)}" class="block text-[10px] font-semibold text-slate-500">Critérios de aceitação (separe vários com ---)</label>
                        <textarea id="workspace-story-criteria-${esc(story.id)}" rows="4" ${canEdit ? '' : 'readonly'} class="w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px]" placeholder="Given/Dado ...&#10;When/Quando ...&#10;Then/Então ...">${esc(criteria)}</textarea>
                        ${savedCriteria ? `<div class="space-y-1"><p class="text-[10px] font-semibold text-slate-500">Critérios guardados</p>${savedCriteria}</div>` : ''}
                        <div class="flex flex-wrap gap-2">
                            ${canEdit ? `
                                <button type="button" onclick="generateWorkspaceStoryCriteria('${esc(story.id)}')" class="btn btn-outline py-1.5 text-[10px]"><i class="fa-solid fa-wand-magic-sparkles"></i> Gerar critérios</button>
                                <button type="button" onclick="saveWorkspaceStory('${esc(story.id)}')" class="btn py-1.5 text-[10px]">Guardar história e critérios</button>
                            ` : ''}
                        </div>
                        <div class="space-y-1 border-t border-slate-100 pt-2">
                            <strong class="block text-[10px] uppercase tracking-wide text-slate-500">Implementações</strong>
                            ${implementations || '<span class="text-xs text-slate-400">Sem implementação associada.</span>'}
                            ${canEdit ? `
                                <form class="flex flex-col gap-2 pt-2 sm:flex-row" onsubmit="addWorkspaceStoryImplementation(event, '${esc(story.id)}')">
                                    <input name="url" type="url" required class="min-w-0 flex-1 rounded-lg border border-slate-200 p-2 text-[10px]" placeholder="URL da implementação">
                                    <button type="submit" class="btn py-1.5 text-[10px]">Associar URL</button>
                                </form>
                            ` : ''}
                        </div>
                    </article>
                `;
            }).join('');
        }

        function renderWorkspacePersonas() {
            const container = document.getElementById('workspace-personas');
            if (!container) return;
            const canCreate = Boolean(state.currentWorkspace) && state.currentUser?.role === 'Gestor de Produto';
            const createButton = document.getElementById('persona-create-btn');
            if (createButton) createButton.classList.toggle('hidden', !canCreate);
            container.innerHTML = state.personas.length
                ? state.personas.map(persona => `
                    <article class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div class="flex items-start justify-between gap-2">
                            <h5 class="text-xs font-semibold text-slate-800">${esc(persona.name)}</h5>
                            ${canCreate ? `
                                <div class="flex shrink-0 gap-2">
                                    <button type="button" id="persona-edit-${esc(persona.id)}" onclick="openPersonaModal('${esc(persona.id)}')" class="text-[10px] font-medium text-orange-700 hover:underline">Editar</button>
                                    <button type="button" id="persona-delete-${esc(persona.id)}" onclick="deletePersona('${esc(persona.id)}')" class="text-[10px] font-medium text-red-600 hover:underline">Eliminar</button>
                                </div>
                            ` : ''}
                        </div>
                        <p class="mt-1 whitespace-pre-line text-[11px] text-slate-600">${esc(persona.description || 'Sem descrição.')}</p>
                    </article>
                `).join('')
                : '<p class="text-xs text-slate-500">Ainda não existem personas neste workspace.</p>';
        }

        function openPersonaModal(personaId = '') {
            if (state.currentUser?.role !== 'Gestor de Produto') return;
            const persona = state.personas.find(item => item.id === personaId);
            if (personaId && !persona) return;
            state.personaEditingId = persona?.id || '';
            document.getElementById('persona-name').value = persona?.name || '';
            document.getElementById('persona-description').value = persona?.description || '';
            document.getElementById('persona-modal-title').textContent = persona ? 'Editar Persona' : 'Nova Persona';
            document.getElementById('persona-save-btn').textContent = persona ? 'Guardar alterações' : 'Guardar Persona';
            document.getElementById('persona-modal').classList.remove('hidden');
            document.getElementById('persona-modal').classList.add('flex');
            document.getElementById('persona-name').focus();
        }

        function closePersonaModal() {
            const modal = document.getElementById('persona-modal');
            modal.classList.add('hidden');
            modal.classList.remove('flex');
            document.getElementById('persona-form').reset();
            state.personaEditingId = '';
            document.getElementById('persona-modal-title').textContent = 'Nova Persona';
            document.getElementById('persona-save-btn').textContent = 'Guardar Persona';
        }

        async function savePersona(event) {
            event.preventDefault();
            if (state.currentUser?.role !== 'Gestor de Produto' || !state.currentWorkspace) return;
            const personaId = state.personaEditingId;
            const name = document.getElementById('persona-name').value.trim();
            const description = document.getElementById('persona-description').value.trim();
            try {
                const suffix = personaId ? `/${encodeURIComponent(personaId)}` : '';
                const persona = await api(`/sprints/personas${suffix}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: personaId ? 'PUT' : 'POST',
                    body: { name, description }
                });
                state.personas = personaId
                    ? state.personas.map(item => item.id === personaId ? persona : item)
                    : [...state.personas, persona];
                state.personas.sort((a, b) => a.name.localeCompare(b.name));
                renderWorkspacePersonas();
                closePersonaModal();
                showToast(personaId ? 'Persona atualizada com sucesso.' : 'Persona criada com sucesso.');
            } catch (err) {
                showToast(err.message);
            }
        }

        function deletePersona(personaId) {
            if (state.currentUser?.role !== 'Gestor de Produto' || !state.currentWorkspace) return;
            const persona = state.personas.find(item => item.id === personaId);
            if (!persona) return;
            openModal('Eliminar Persona', `Eliminar a persona "${persona.name}"?`, async () => {
                try {
                    await api(`/sprints/personas/${encodeURIComponent(personaId)}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                        method: 'DELETE'
                    });
                    state.personas = state.personas.filter(item => item.id !== personaId);
                    renderWorkspacePersonas();
                    showToast('Persona eliminada.');
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        function renderSprintTraceability() {
            const body = document.getElementById('sprint-traceability-body');
            if (!body) return;
            if (!state.selectedSprintId) {
                body.innerHTML = '<tr><td colspan="4" class="p-3 text-center text-slate-400">Selecione uma sprint.</td></tr>';
                return;
            }
            if (!state.sprintTraceability.length) {
                body.innerHTML = '<tr><td colspan="4" class="p-3 text-center text-slate-400">Ainda não existem funcionalidades nesta sprint.</td></tr>';
                return;
            }
            body.innerHTML = state.sprintTraceability.map(entry => {
                const implementations = (entry.implementations || [])
                    .filter(implementation => implementation.url && /^https?:\/\//i.test(implementation.url))
                    .map(implementation => `<a class="block break-all text-blue-700 underline" href="${esc(implementation.url)}" target="_blank" rel="noopener noreferrer">${esc(implementation.url)}</a>`)
                    .join('') || '<span class="text-slate-400">Sem implementação</span>';
                return `<tr class="border-b border-slate-100 align-top">
                    <td class="p-2.5">${esc(entry.request)}</td>
                    <td class="p-2.5">${esc(entry.feature)}</td>
                    <td class="p-2.5 whitespace-pre-wrap">${esc(entry.story)}</td>
                    <td class="p-2.5">${implementations}</td>
                </tr>`;
            }).join('');
        }

        function openSprintModal(id = '') {
            if (state.currentUser?.role !== 'Gestor de Produto') return;
            const sprint = state.sprints.find(item => item.id === id);
            const form = document.getElementById('sprint-form');
            form.reset();
            form.dataset.sprintId = sprint?.id || '';
            document.getElementById('sprint-modal-title').textContent = sprint ? 'Editar sprint' : 'Criar sprint';
            document.getElementById('sprint-name').value = sprint?.name || '';
            document.getElementById('sprint-start-date').value = sprint?.startDate || '';
            document.getElementById('sprint-end-date').value = sprint?.endDate || '';
            document.getElementById('sprint-state').value = sprint?.state || 'PLANEADA';
            document.getElementById('sprint-modal').classList.remove('hidden');
            document.getElementById('sprint-modal').classList.add('flex');
        }

        function closeSprintModal() {
            document.getElementById('sprint-modal').classList.add('hidden');
            document.getElementById('sprint-modal').classList.remove('flex');
        }

        async function saveSprint(event) {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const sprintId = form.dataset.sprintId;
            try {
                const sprint = await api(sprintPath(sprintId), {
                    method: sprintId ? 'PUT' : 'POST',
                    body: {
                        name: data.get('name'),
                        startDate: data.get('startDate'),
                        endDate: data.get('endDate'),
                        state: data.get('state')
                    }
                });
                if (!sprintId) state.selectedSprintId = sprint.id;
                closeSprintModal();
                showToast(sprintId ? 'Sprint atualizada.' : 'Sprint criada.');
                await loadSprints();
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteSprint(sprintId) {
            const sprint = state.sprints.find(item => item.id === sprintId);
            if (!sprint) return;
            openModal(
                'Eliminar sprint',
                `Eliminar "${sprint.name}"? As funcionalidades permanecem no Product Backlog e deixam de estar associadas à sprint.`,
                async () => {
                    try {
                        await api(sprintPath(sprintId), { method: 'DELETE' });
                        state.selectedSprintId = '';
                        showToast('Sprint eliminada.');
                        await loadSprints();
                    } catch (err) {
                        showToast(err.message);
                    }
                }
            );
        }

        async function addFeatureToSprint() {
            const featureId = document.getElementById('sprint-feature-select').value;
            if (!featureId || !state.selectedSprintId) return;
            try {
                await api(sprintPath(state.selectedSprintId, '/items'), { method: 'POST', body: { featureId } });
                showToast('Funcionalidade adicionada à sprint.');
                await loadSprints();
            } catch (err) {
                showToast(err.message);
            }
        }

        async function removeFeatureFromSprint(featureId) {
            if (!state.selectedSprintId) return;
            try {
                await api(sprintPath(state.selectedSprintId, `/items/${encodeURIComponent(featureId)}`), { method: 'DELETE' });
                showToast('Funcionalidade removida da sprint.');
                await loadSprints();
            } catch (err) {
                showToast(err.message);
            }
        }

        async function updateSprintFeatureState(featureId, status) {
            if (!state.selectedSprintId) return;
            try {
                await api(sprintPath(state.selectedSprintId, `/items/${encodeURIComponent(featureId)}/estado`), {
                    method: 'PUT',
                    body: { state: status }
                });
                showToast('Estado da funcionalidade atualizado.');
                await Promise.all([loadSprintBoard(), loadBacklog()]);
            } catch (err) {
                showToast(err.message);
                await Promise.all([loadSprintBoard(), loadBacklog()]);
            }
        }

        async function saveSprintFeatureImplementation(event, featureId) {
            event.preventDefault();
            if (!state.selectedSprintId) return;
            const input = document.getElementById(`sprint-implementation-${featureId}`);
            if (!input) return;
            try {
                await api(sprintPath(state.selectedSprintId, `/items/${encodeURIComponent(featureId)}/implementation`), {
                    method: 'PUT',
                    body: { url: input.value.trim() }
                });
                showToast('Link de implementação guardado.');
                await loadSprintBoard();
            } catch (err) {
                showToast(err.message);
                await loadSprintBoard();
            }
        }

        function deleteSprintFeatureImplementation(featureId) {
            if (!state.selectedSprintId) return;
            openModal('Eliminar link', 'Deseja eliminar o link de implementação desta funcionalidade?', async () => {
                try {
                    await api(sprintPath(state.selectedSprintId, `/items/${encodeURIComponent(featureId)}/implementation`), {
                        method: 'DELETE'
                    });
                    showToast('Link de implementação eliminado.');
                    await loadSprintBoard();
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        function openSprintStoryModal(featureId = '') {
            if (state.currentUser?.role !== 'Gestor de Produto') return;
            const item = state.sprintItems.find(feature => feature.id === featureId)
                || state.backlog.find(feature => feature.id === featureId);
            state.sprintStorySuggestions = [];
            document.getElementById('sprint-story-feature-title').textContent = item
                ? `Funcionalidade: ${item.title}`
                : 'Sem pedido, funcionalidade ou sprint obrigatórios.';
            document.getElementById('sprint-story-text').value = '';
            document.getElementById('sprint-story-criteria').value = '';
            document.getElementById('sprint-story-suggestions-wrap').classList.add('hidden');
            renderSprintStoryFeatureOptions(featureId);
            document.getElementById('sprint-story-modal').classList.remove('hidden');
            document.getElementById('sprint-story-modal').classList.add('flex');
        }

        function closeSprintStoryModal() {
            document.getElementById('sprint-story-modal').classList.add('hidden');
            document.getElementById('sprint-story-modal').classList.remove('flex');
        }

        function updateStoryGenerationControls() {
            const selector = document.getElementById('sprint-story-feature-select');
            const button = document.getElementById('sprint-story-generate-btn');
            if (!selector || !button) return;
            const option = selector.options[selector.selectedIndex];
            button.classList.toggle('hidden', !option?.dataset.hasRequest || option.dataset.hasRequest !== 'true');
        }

        async function generateSprintStoryDraft() {
            const featureId = document.getElementById('sprint-story-feature-select').value;
            if (!featureId) {
                showToast('Para gerar uma User Story, selecione uma funcionalidade ligada a um pedido.');
                return;
            }
            try {
                const result = await api(workspaceStoriesPath('/sugestoes'), {
                    method: 'POST',
                    body: { featureId }
                });
                state.sprintStorySuggestions = result.suggestions || [];
                const selector = document.getElementById('sprint-story-suggestions');
                selector.innerHTML = state.sprintStorySuggestions.map((suggestion, index) => (
                    `<option value="${index}">${esc(suggestion)}</option>`
                )).join('');
                document.getElementById('sprint-story-suggestions-wrap').classList.toggle('hidden', !state.sprintStorySuggestions.length);
                if (state.sprintStorySuggestions.length) {
                    document.getElementById('sprint-story-text').value = state.sprintStorySuggestions[0];
                    showToast('Rascunho gerado pelo Ollama local. Reveja antes de guardar.');
                }
            } catch (err) {
                showToast(err.message);
            }
        }

        function selectSprintStorySuggestion(index) {
            const suggestion = state.sprintStorySuggestions[Number(index)];
            if (suggestion) document.getElementById('sprint-story-text').value = suggestion;
        }

        async function saveNewSprintStory(event) {
            event.preventDefault();
            const criteria = splitAcceptanceCriteria(document.getElementById('sprint-story-criteria').value);
            try {
                await api(workspaceStoriesPath(), {
                    method: 'POST',
                    body: {
                        text: document.getElementById('sprint-story-text').value,
                        featureId: document.getElementById('sprint-story-feature-select').value,
                        criteria
                    }
                });
                closeSprintStoryModal();
                showToast('User Story guardada.');
                await Promise.all([loadWorkspaceStories(), loadSprintBoard()]);
            } catch (err) {
                showToast(err.message);
            }
        }

        function splitAcceptanceCriteria(value) {
            return String(value || '')
                .split(/\r?\n\s*---\s*\r?\n/)
                .map(item => item.trim())
                .filter(Boolean);
        }

        async function saveWorkspaceStory(storyId) {
            const text = document.getElementById(`workspace-story-text-${storyId}`).value;
            const criteria = splitAcceptanceCriteria(document.getElementById(`workspace-story-criteria-${storyId}`).value);
            const featureId = document.getElementById(`workspace-story-feature-${storyId}`).value;
            try {
                await api(workspaceStoriesPath(`/${encodeURIComponent(storyId)}`), {
                    method: 'PUT',
                    body: { text, criteria, featureId }
                });
                showToast('User Story e critérios guardados.');
                await Promise.all([loadWorkspaceStories(), loadSprintBoard()]);
            } catch (err) {
                showToast(err.message);
            }
        }

        async function generateAcceptanceCriteria(text) {
            const result = await api(workspaceStoriesPath('/criterios/sugestoes'), {
                method: 'POST',
                body: { text }
            });
            return result.suggestions || [];
        }

        async function generateSprintStoryCriteria() {
            const text = document.getElementById('sprint-story-text').value;
            try {
                const suggestions = await generateAcceptanceCriteria(text);
                document.getElementById('sprint-story-criteria').value = suggestions.join('\n---\n');
                showToast('Critérios sugeridos por IA. Reveja antes de guardar.');
            } catch (err) {
                showToast(err.message);
            }
        }

        async function generateWorkspaceStoryCriteria(storyId) {
            const text = document.getElementById(`workspace-story-text-${storyId}`).value;
            try {
                const suggestions = await generateAcceptanceCriteria(text);
                document.getElementById(`workspace-story-criteria-${storyId}`).value = suggestions.join('\n---\n');
                showToast('Critérios sugeridos por IA. Reveja antes de guardar.');
            } catch (err) {
                showToast(err.message);
            }
        }

        async function addWorkspaceStoryImplementation(event, storyId) {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            try {
                await api(workspaceStoriesPath(`/${encodeURIComponent(storyId)}/implementations`), {
                    method: 'POST',
                    body: { url: data.get('url') }
                });
                showToast('Implementação associada à User Story.');
                await Promise.all([loadWorkspaceStories(), loadSprintBoard()]);
            } catch (err) {
                showToast(err.message);
            }
        }

        async function updateWorkspaceStoryImplementation(event, storyId, implementationId) {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            try {
                await api(workspaceStoriesPath(`/${encodeURIComponent(storyId)}/implementations/${encodeURIComponent(implementationId)}`), {
                    method: 'PUT',
                    body: { url: data.get('url') }
                });
                showToast('URL da implementação atualizado.');
                await Promise.all([loadWorkspaceStories(), loadSprintBoard()]);
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteWorkspaceStory(storyId) {
            openModal('Eliminar User Story', 'Deseja eliminar esta User Story, os seus critérios e as implementações associadas?', async () => {
                try {
                    await api(workspaceStoriesPath(`/${encodeURIComponent(storyId)}`), { method: 'DELETE' });
                    showToast('User Story eliminada.');
                    await Promise.all([loadWorkspaceStories(), loadSprintBoard()]);
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        function deleteWorkspaceStoryCriterion(storyId, criterionId) {
            openModal('Eliminar critério de aceitação', 'Deseja eliminar este critério de aceitação?', async () => {
                try {
                    await api(workspaceStoriesPath(`/${encodeURIComponent(storyId)}/criteria/${encodeURIComponent(criterionId)}`), {
                        method: 'DELETE'
                    });
                    showToast('Critério de aceitação eliminado.');
                    await Promise.all([loadWorkspaceStories(), loadSprintBoard()]);
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        function deleteWorkspaceStoryImplementation(storyId, implementationId) {
            openModal('Eliminar URL', 'Deseja eliminar este URL de implementação?', async () => {
                try {
                    await api(workspaceStoriesPath(`/${encodeURIComponent(storyId)}/implementations/${encodeURIComponent(implementationId)}`), {
                        method: 'DELETE'
                    });
                    showToast('URL da implementação eliminado.');
                    await Promise.all([loadWorkspaceStories(), loadSprintBoard()]);
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        async function loadTags() {
            const requestId = ++state.tagsRequestId;
            const workspaceId = state.currentWorkspace;
            try {
                state.tags = await api(`/pedidos/etiquetas?workspaceId=${encodeURIComponent(workspaceId)}`);
            } catch {
                if (requestId !== state.tagsRequestId || workspaceId !== state.currentWorkspace) return;
                state.tags = [];
            }
            if (requestId !== state.tagsRequestId || workspaceId !== state.currentWorkspace) return;
            const options = state.tags.map(t => `<option value="${esc(t.nome)}">${esc(t.nome)}</option>`).join('');
            [['filter-tag', 'Todas as etiquetas'], ['voting-filter-tag', 'Todas as Etiquetas']].forEach(([id, vazio]) => {
                const select = document.getElementById(id);
                if (!select) return;
                select.innerHTML = `<option value="">${vazio}</option>${options}`;
                // se a etiqueta filtrada deixou de existir, o filtro cai
                if (state.filters.tag && !state.tags.some(t => t.nome === state.filters.tag)) state.filters.tag = '';
                select.value = state.filters.tag;
            });
            const lista = document.getElementById('tag-options');
            if (lista) lista.innerHTML = state.tags.map(t => `<option value="${esc(t.nome)}"></option>`).join('');
            renderRequestTagCatalog();
        }

        function renderRequestTagCatalog() {
            const container = document.getElementById('request-tag-catalog');
            if (!container) return;
            const eGestor = state.currentUser?.role === 'Gestor de Produto';
            container.innerHTML = state.tags.length
                ? state.tags.map(tag => `
                    <span class="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 text-xs">
                        <button type="button" data-add-request-tag="${esc(tag.nome)}" class="px-2.5 py-1 hover:bg-orange-50 rounded-l-full">
                            ${esc(tag.nome)} <span class="text-slate-400">(${Number(tag.total) || 0})</span>
                        </button>
                        ${eGestor ? `<button type="button" data-delete-request-tag="${esc(tag.id)}" aria-label="Eliminar etiqueta ${esc(tag.nome)}" class="px-2 py-1 text-red-600 hover:bg-red-50 rounded-r-full"><i class="fa-solid fa-xmark"></i></button>` : ''}
                    </span>
                `).join('')
                : '<span class="text-[10px] text-slate-400">Ainda não existem etiquetas.</span>';
            container.onclick = event => {
                const addButton = event.target.closest('[data-add-request-tag]');
                if (addButton) {
                    addRequestTagToDraft(addButton.dataset.addRequestTag);
                    return;
                }
                const deleteButton = event.target.closest('[data-delete-request-tag]');
                if (deleteButton) deleteExistingTag(deleteButton.dataset.deleteRequestTag);
            };
        }

        function addRequestTagToDraft(nome) {
            const input = document.getElementById('req-tag');
            const atuais = splitTags(input.value);
            if (atuais.some(tag => tag.toLocaleLowerCase() === nome.toLocaleLowerCase())) return;
            if (atuais.length >= 5) {
                showToast('Um pedido pode ter no máximo 5 etiquetas.');
                return;
            }
            input.value = [...atuais, nome].join(', ');
            clearSimilarRequestsWarning();
        }

        async function addRequestTag() {
            const input = document.getElementById('req-tag');
            const nomes = splitTags(input.value);
            if (nomes.length !== 1) {
                showToast('Escreva uma única etiqueta para a adicionar ao catálogo.');
                return;
            }
            try {
                const etiqueta = await api(`/pedidos/etiquetas?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: 'POST',
                    body: { name: nomes[0] }
                });
                await loadTags();
                addRequestTagToDraft(etiqueta.nome);
                showToast('Etiqueta adicionada ao catálogo.');
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteExistingTag(id) {
            const etiqueta = state.tags.find(tag => tag.id === id);
            if (!etiqueta || state.currentUser?.role !== 'Gestor de Produto') return;
            clearSimilarRequestsWarning();
            openModal(
                'Eliminar etiqueta',
                `A etiqueta "${etiqueta.nome}" será removida de todos os pedidos. Pretende continuar?`,
                async () => {
                    try {
                        await api(`/pedidos/etiquetas/${encodeURIComponent(id)}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, { method: 'DELETE' });
                        const input = document.getElementById('req-tag');
                        input.value = splitTags(input.value)
                            .filter(tag => tag.toLocaleLowerCase() !== etiqueta.nome.toLocaleLowerCase())
                            .join(', ');
                        await Promise.all([loadTags(), loadRequests()]);
                        showToast('Etiqueta eliminada.');
                    } catch (err) {
                        showToast(err.message);
                    }
                }
            );
        }

        // --- PESQUISA E FILTRAGEM (C4-US-03) ---

        function syncFilterControls() {
            const f = state.filters;
            const set = (id, valor) => { const el = document.getElementById(id); if (el) el.value = valor; };
            set('voting-filter-q', f.q);
            set('filter-status', f.status);
            set('filter-tag', f.tag);
            set('voting-filter-status', f.status);
            set('voting-filter-tag', f.tag);
            const mine = document.getElementById('voting-filter-mine');
            if (mine) mine.checked = f.mine;
            updateListFilterNote();
        }

        // A pesquisa e o «Só os meus» vivem em Pedidos e Votação; na Lista de Pedidos avisa-se
        // que estão ativos, para não parecer que a lista está incompleta sem motivo
        function updateListFilterNote() {
            const note = document.getElementById('list-filter-note');
            if (note) note.classList.toggle('hidden', !(state.filters.q.trim() || state.filters.mine));
        }

        function setFilter(chave, valor) {
            state.filters[chave] = valor;
            syncFilterControls();
            return loadRequests();
        }

        let searchTimer = null;
        function onSearchInput(valor) {
            state.filters.q = valor;
            clearTimeout(searchTimer);
            searchTimer = setTimeout(loadRequests, 300);
        }

        function clearFilters() {
            state.filters = { q: '', status: '', tag: '', mine: false };
            syncFilterControls();
            return loadRequests();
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

        async function enterApp(user, token) {
            state.currentUser = user;
            state.token = token;
            localStorage.setItem(TOKEN_KEY, token);

            renderRoleVisibility();
            renderAccountProfile(user);
            document.getElementById('user-display-role').innerText = user.role;
            document.getElementById('header-role-badge').innerText = user.role;

            document.getElementById('auth-flow').classList.add('hidden');
            document.getElementById('app-flow').classList.remove('hidden');
            await loadWorkspaces();
        }

        function renderRoleVisibility() {
            const isProductManager = state.currentUser?.role === 'Gestor de Produto';
            document.querySelectorAll('[data-manager-only]').forEach(element => {
                element.classList.toggle('hidden', !isProductManager);
            });
        }

        function renderAccountProfile(user) {
            const email = user.email || '';
            document.getElementById('user-display-email').innerText = email;
            document.getElementById('user-avatar-initials').innerText = email.substring(0, 2).toUpperCase();
            document.getElementById('settings-name').value = user.nome || email.split('@')[0];
            document.getElementById('settings-email').value = email;
        }

        async function saveAccountProfile(event) {
            event.preventDefault();
            const passwordAtual = document.getElementById('settings-current-password').value;
            const novaPassword = document.getElementById('settings-new-password').value;
            const confirmarPassword = document.getElementById('settings-confirm-password').value;

            if (novaPassword && novaPassword !== confirmarPassword) {
                showToast('As novas palavras-passe não coincidem.');
                return;
            }
            if (!novaPassword && (passwordAtual || confirmarPassword)) {
                showToast('Preencha os campos de palavra-passe atual e nova para a alterar.');
                return;
            }

            const button = document.getElementById('settings-save-button');
            button.disabled = true;
            try {
                const { user } = await api('/auth/me', {
                    method: 'PATCH',
                    body: {
                        nome: document.getElementById('settings-name').value,
                        email: document.getElementById('settings-email').value,
                        passwordAtual,
                        novaPassword
                    }
                });
                state.currentUser = user;
                renderAccountProfile(user);
                document.getElementById('settings-current-password').value = '';
                document.getElementById('settings-new-password').value = '';
                document.getElementById('settings-confirm-password').value = '';
                showToast('Dados da conta atualizados com sucesso.');
            } catch (err) {
                showToast(err.message);
            } finally {
                button.disabled = false;
            }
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
                state.filters = { q: '', status: '', tag: '', mine: false };
                syncFilterControls();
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
            if (viewId === 'requests-list' && state.currentUser?.role !== 'Gestor de Produto') {
                showToast('A lista de pedidos está reservada ao Gestor de Produto.');
                viewId = 'voting';
            }
            
            state.currentView = viewId;

            // Esconder todas as vistas
            document.querySelectorAll('.view-panel').forEach(panel => panel.classList.add('hidden'));
            
            // Mostrar vista ativa
            const target = document.getElementById(`page-${viewId}`);
            if (target) target.classList.remove('hidden');
            if (viewId === 'submit-request') renderRequestFeatureOptions();

            // Atualizar realce na sidebar
            document.querySelectorAll('.sidebar-item').forEach(item => {
                item.classList.remove('active');
            });
            const activeNav = document.getElementById(`nav-${viewId}`);
            if (activeNav) {
                activeNav.classList.add('active');
            }
            if (viewId === 'sprints') loadSprints();
            if (viewId === 'dashboard') {
                loadNotifications();
                loadDashboardActivity();
            }
            if (viewId === 'roadmap') loadReleases();
            if (viewId === 'roadmap') loadMetrics();

            // Títulos da barra superior
            const titles = {
                'dashboard': ['Dashboard Principal', 'Visão geral unificada do projeto'],
                'requests-list': ['Lista de Pedidos de Funcionalidades', 'Gestão de aprovações e ciclo de vida'],
                'voting': ['Pedidos e Votação', 'Discussão direta com a comunidade'],
                'submit-request': ['Submeter Novo Pedido', 'Criação de novos requisitos para o sistema'],
                'backlog': ['Gestão do Product Backlog', 'Priorização Kanban e tarefas'],
                'sprints': ['Sprint Board & Requisitos', 'Planeamento de iterações e histórias'],
                'roadmap': ['Roadmap Visual & Estatísticas', 'Linha do tempo e entregas'],
                'teams': ['Gestão de Workspaces, Equipas e Perfis', 'Organização do workspace e perfis globais'],
                'settings': ['Configuração de Conta', 'Definições do perfil de utilizador']
            };

            if (titles[viewId]) {
                document.getElementById('page-header-title').innerText = titles[viewId][0];
                document.getElementById('page-header-subtitle').innerText = titles[viewId][1];
            }
        }

        function changeWorkspace(wsValue) {
            state.currentWorkspace = wsValue;
            state.backlogEditor = null;
            state.backlog = [];
            state.backlogOptions = { requests: [], teams: [], sprints: [], releases: [] };
            state.backlogHistory = [];
            state.backlogHistoryError = '';
            state.sprints = [];
            state.availableSprintFeatures = [];
            state.selectedSprintId = '';
            state.sprintItems = [];
            state.sprintTraceability = [];
            state.userStories = [];
            state.storyFeatureOptions = [];
            state.requests = [];
            state.tags = [];
            state.notifications = [];
            state.metrics = null;
            state.metricsError = '';
            state.requestsRequestId += 1;
            state.tagsRequestId += 1;
            renderBacklog();
            renderBacklogHistory();
            renderSprintControls();
            renderSprintBoard();
            renderSprintTraceability();
            renderWorkspaceStories();
            localStorage.setItem('nexuseng_workspace', wsValue);
            document.querySelectorAll('#app-workspace-select, #teams-workspace-select').forEach(select => {
                if (select) select.value = wsValue;
            });
            loadTeams();
            loadBacklog();
            loadRequests();
            loadTags();
            if (state.currentView === 'dashboard') {
                loadDashboardActivity(wsValue);
                loadNotifications();
            }
            if (state.currentView === 'roadmap') loadReleases();
            if (state.currentView === 'roadmap') loadMetrics();
            if (state.currentView === 'sprints') loadSprints();
            const workspace = state.workspaces.find(w => w.id === wsValue);
            showToast(workspace ? `Workspace alterado para ${workspace.nome}` : 'Workspace selecionado');
        }

        async function loadWorkspaces() {
            const previousWorkspace = state.currentWorkspace;
            try {
                state.workspaces = await api('/workspaces');
                state.members = await api('/workspaces/membros');
            } catch (err) {
                showToast(err.message);
                state.workspaces = [];
                state.members = [];
            }

            renderUserRoleManagement();
            const options = state.workspaces.map(w =>
                `<option value="${esc(w.id)}">${esc(w.nome)}</option>`
            ).join('');
            const saved = localStorage.getItem('nexuseng_workspace');
            const selected = state.workspaces.find(w => w.id === saved)?.id || state.workspaces[0]?.id || '';
            state.currentWorkspace = selected;
            if (selected) localStorage.setItem('nexuseng_workspace', selected);
            else localStorage.removeItem('nexuseng_workspace');
            ['app-workspace-select', 'teams-workspace-select'].forEach(id => {
                const select = document.getElementById(id);
                if (!select) return;
                select.innerHTML = options || '<option value="">Sem workspaces</option>';
                if (selected) {
                    select.value = selected;
                }
            });
            if (state.currentWorkspace && state.workspaces.length) {
                loadTeams();
                await loadBacklog();
                await loadRequests();
                await loadTags();
                if (state.currentView === 'dashboard') {
                    await loadNotifications();
                }
                if (state.currentView === 'roadmap') {
                    await loadReleases();
                    await loadMetrics();
                }
                if (state.currentView === 'sprints' && previousWorkspace !== state.currentWorkspace) await loadSprints();
            } else {
                state.teams = [];
                state.requests = [];
                state.tags = [];
                state.notifications = [];
                state.metrics = null;
                state.metricsError = '';
                state.backlog = [];
                state.backlogOptions = { requests: [], teams: [], sprints: [], releases: [] };
                state.backlogHistory = [];
                state.backlogHistoryError = '';
                renderBacklog();
                renderBacklogHistory();
                if (state.currentView === 'sprints' && previousWorkspace !== state.currentWorkspace) await loadSprints();
            }
            if (state.currentView === 'dashboard') loadDashboardActivity();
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

        function renderUserRoleManagement() {
            const container = document.getElementById('user-role-management-list');
            if (!container) return;
            if (state.currentUser?.role !== 'Gestor de Produto') {
                container.innerHTML = '';
                return;
            }
            if (!state.members.length) {
                container.innerHTML = '<p class="text-xs text-slate-500">Não existem utilizadores para gerir.</p>';
                return;
            }

            container.innerHTML = state.members.map(user => {
                const isCurrentUser = user.id === state.currentUser?.id;
                return `
                    <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                        <div class="min-w-48">
                            <p class="text-xs font-semibold text-slate-800">${esc(user.nome)}</p>
                            <p class="text-[10px] text-slate-500">${esc(user.email)}</p>
                        </div>
                        <div class="flex items-center gap-2">
                            <select id="user-role-${esc(user.id)}" ${isCurrentUser ? 'disabled' : ''} class="rounded-md border border-slate-200 bg-white p-2 text-xs">
                                ${['Cliente', 'Developer', 'Gestor de Produto'].map(role => `
                                    <option value="${esc(role)}" ${role === user.role ? 'selected' : ''}>${esc(role)}</option>
                                `).join('')}
                            </select>
                            ${isCurrentUser
                                ? '<span class="text-[10px] font-medium text-slate-500">Perfil fixo</span>'
                                : `<button id="user-role-save-${esc(user.id)}" type="button" onclick="saveUserRole('${esc(user.id)}')" class="btn py-1.5 px-3 text-[10px]">Guardar perfil</button>`}
                        </div>
                    </div>
                `;
            }).join('');
        }

        async function saveUserRole(userId) {
            if (state.currentUser?.role !== 'Gestor de Produto' || userId === state.currentUser.id) return;
            const user = state.members.find(member => member.id === userId);
            const role = document.getElementById(`user-role-${userId}`)?.value;
            if (!user || !role || role === user.role) return;
            try {
                const updated = await api(`/workspaces/membros/${encodeURIComponent(userId)}/perfil`, {
                    method: 'PUT',
                    body: { role }
                });
                user.role = updated.role;
                renderUserRoleManagement();
                showToast(`Perfil de ${user.nome} atualizado.`);
            } catch (err) {
                showToast(err.message);
            }
        }

        function renderTeams() {
            const container = document.getElementById('teams-container');
            if (!container) return;
            const eGestor = state.currentUser?.role === 'Gestor de Produto';
            const createButton = document.getElementById('team-create-btn');
            if (createButton) createButton.classList.toggle('hidden', !eGestor);
            const workspaceLabel = document.getElementById('teams-current-workspace');
            if (workspaceLabel) {
                workspaceLabel.textContent = state.workspaces.find(workspace => workspace.id === state.currentWorkspace)?.nome
                    || 'Sem workspace selecionado';
            }
            if (!state.teams.length) {
                container.innerHTML = '<p class="text-xs text-slate-500">Este workspace ainda não tem equipas.</p>';
                return;
            }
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
                    <p class="text-[10px] text-slate-500">${team.membros.length}/${MAX_TEAM_MEMBERS} membros</p>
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
                    <div class="flex flex-wrap gap-2">
                        <select id="member-${esc(team.id)}" ${team.membros.length >= MAX_TEAM_MEMBERS ? 'disabled' : ''} class="min-w-40 flex-1 rounded-md border border-slate-200 p-2 text-xs disabled:cursor-not-allowed disabled:opacity-50">
                            ${state.members.map(member => `<option value="${esc(member.id)}">${esc(member.nome)} (${esc(member.email)})</option>`).join('')}
                        </select>
                        <button onclick="addTeamMember('${esc(team.id)}')" ${team.membros.length >= MAX_TEAM_MEMBERS ? 'disabled title="Limite de 12 membros atingido."' : ''} class="btn py-1.5 px-3 text-[10px] disabled:cursor-not-allowed disabled:opacity-50"><i class="fa-solid fa-user-plus"></i> Adicionar</button>
                    </div>` : ''}
                </div>
            `).join('');
        }

        function createWorkspace() {
            document.getElementById('workspace-form').reset();
            const modal = document.getElementById('workspace-modal');
            modal.classList.remove('hidden');
            modal.classList.add('flex');
            document.getElementById('workspace-name').focus();
        }

        function closeWorkspaceModal() {
            const modal = document.getElementById('workspace-modal');
            modal.classList.add('hidden');
            modal.classList.remove('flex');
            document.getElementById('workspace-form').reset();
        }

        async function submitWorkspaceForm(event) {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const nome = String(data.get('nome') || '').trim();
            if (!nome || nome.length > MAX_WORKSPACE_NAME_LENGTH) {
                showToast(`O nome do workspace deve ter entre 1 e ${MAX_WORKSPACE_NAME_LENGTH} caracteres.`);
                return;
            }
            const button = document.getElementById('workspace-submit-btn');
            button.disabled = true;
            try {
                await api('/workspaces', {
                    method: 'POST',
                    body: {
                        nome,
                        descricao: data.get('descricao').trim(),
                        softwareNome: data.get('softwareNome').trim()
                    }
                });
                closeWorkspaceModal();
                showToast('Workspace e software criados com sucesso.');
                await loadWorkspaces();
            } catch (err) {
                showToast(err.message);
            } finally {
                button.disabled = false;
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
            if (state.currentUser?.role !== 'Gestor de Produto' || !state.currentWorkspace) return;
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
            const team = state.teams.find(item => item.id === teamId);
            if (!team || team.membros.length >= MAX_TEAM_MEMBERS) return;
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

        const STATUS_LABEL = { PENDING: 'Pendente', APPROVED: 'Aprovado', REJECTED: 'Rejeitado' };
        const STATUS_CLASS = {
            PENDING: 'bg-amber-100 text-amber-700',
            APPROVED: 'bg-green-100 text-green-700',
            REJECTED: 'bg-red-100 text-red-700'
        };

        function renderTagChips(req) {
            if (!req.tags || !req.tags.length) return '<span class="text-slate-300">—</span>';
            return req.tags.map(t => `<span class="tag mr-1">${esc(t)}</span>`).join('');
        }

        // Os botões só aparecem se o servidor disser que o utilizador pode usá-los
        function renderRequestActions(req, index) {
            const botoes = [];
            if (req.canDecide) {
                botoes.push(`<button onclick="updateRequestStatus(${index}, 'APPROVED')" class="btn py-1 px-2 text-[10px]" title="Aprovar"><i class="fas fa-check"></i></button>`);
                botoes.push(`<button onclick="updateRequestStatus(${index}, 'REJECTED')" class="btn btn-outline py-1 px-2 text-[10px]" title="Rejeitar"><i class="fas fa-times"></i></button>`);
            }
            if (req.canEdit) {
                botoes.push(`<button onclick="openEditRequest(${index})" class="btn btn-outline py-1 px-2 text-[10px]" title="Editar pedido"><i class="fas fa-pencil"></i></button>`);
            }
            // Se o lápis aparece, as etiquetas já se alteram no modal de edição; este botão
            // só serve quando o pedido já não é editável (aprovado/rejeitado) mas ainda se pode etiquetar
            if (req.canTag && !req.canEdit) {
                botoes.push(`<button onclick="editRequestTags(${index})" class="btn btn-outline py-1 px-2 text-[10px]" title="Alterar etiquetas"><i class="fas fa-tags"></i></button>`);
            }
            if (req.canDelete) {
                botoes.push(`<button onclick="deleteRequest(${index})" class="btn btn-outline py-1 px-2 text-[10px] text-red-600" title="Eliminar pedido"><i class="fas fa-trash"></i></button>`);
            }
            return botoes.length ? `<div class="flex gap-1 flex-wrap">${botoes.join('')}</div>` : '<span class="text-slate-300">—</span>';
        }

        // --- SUGESTÕES DE PRIORIDADE POR IA (C5-US-01) ---

        function aiPriorityLabel(priority) {
            return priority >= 4 ? 'Alta' : priority === 3 ? 'Média' : 'Baixa';
        }

        function renderAiBadge(req) {
            if (!req.aiSuggestion) return '';
            const s = req.aiSuggestion;
            return `<span class="tag bg-orange-100 text-orange-700" title="${esc(s.justification)}"><i class="fa-solid fa-wand-magic-sparkles"></i> IA: ${s.priority}/5</span>`;
        }

        // Mostra as 3 sugestões mais prioritárias entre os pedidos pendentes visíveis
        function renderAiBanner() {
            const content = document.getElementById('ai-suggestion-content');
            const button = document.getElementById('btn-ai-suggest');
            if (!content) return;
            const eGestor = state.currentUser?.role === 'Gestor de Produto';
            if (button) button.classList.toggle('hidden', !eGestor);

            const comSugestao = state.requests
                .filter(r => r.status === 'PENDING' && r.aiSuggestion)
                .sort((a, b) => b.aiSuggestion.priority - a.aiSuggestion.priority)
                .slice(0, 3);
            if (!comSugestao.length) {
                content.textContent = eGestor
                    ? 'Ainda não há sugestões. Use o botão acima para pedir à IA uma prioridade para os pedidos pendentes.'
                    : 'Ainda não há sugestões de prioridade para os pedidos pendentes.';
                return;
            }
            content.innerHTML = comSugestao.map(r => `
                <div>${esc(r.ref)} <strong>${esc(r.title)}</strong> — prioridade ${aiPriorityLabel(r.aiSuggestion.priority)} (${r.aiSuggestion.priority}/5): ${esc(r.aiSuggestion.justification)}</div>
            `).join('');
        }

        async function requestAiSuggestions() {
            const button = document.getElementById('btn-ai-suggest');
            const textoOriginal = button ? button.innerHTML : '';
            if (button) {
                button.disabled = true;
                button.textContent = 'A pedir à IA…';
            }
            try {
                const r = await api(`/pedidos/sugestoes?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, { method: 'POST', body: { workspaceId: state.currentWorkspace } });
                showToast(`Sugestões geradas para ${r.suggested} de ${r.evaluated} pedidos.`);
                await loadRequests();
            } catch (err) {
                showToast(err.message);
            } finally {
                if (button) {
                    button.disabled = false;
                    button.innerHTML = textoOriginal;
                }
            }
        }

        function renderRequestsTables() {
            const bodies = {
                PENDING: document.getElementById('table-pending-body'),
                APPROVED: document.getElementById('table-approved-body'),
                REJECTED: document.getElementById('table-rejected-body')
            };
            if (!bodies.PENDING) return;
            updateListFilterNote();
            renderAiBanner();
            Object.values(bodies).forEach(body => { body.innerHTML = ''; });

            state.requests.forEach((req, index) => {
                const body = bodies[req.status];
                if (!body) return;
                const tr = document.createElement('tr');
                tr.className = 'border-b border-slate-100 hover:bg-slate-50 transition';
                tr.innerHTML = `
                    <td class="p-2.5"><strong>${esc(req.ref)}</strong></td>
                    <td class="p-2.5">${esc(req.title)} ${renderAiBadge(req)}</td>
                    <td class="p-2.5">${renderTagChips(req)}</td>
                    <td class="p-2.5 font-bold">${req.votes}</td>
                    <td class="p-2.5">${esc(req.author)}</td>
                    <td class="p-2.5"><span class="tag ${STATUS_CLASS[req.status] || ''}">${STATUS_LABEL[req.status] || esc(req.status)}</span></td>
                    <td class="p-2.5">${renderRequestActions(req, index)}</td>
                `;
                body.appendChild(tr);
            });

            Object.entries(bodies).forEach(([status, body]) => {
                if (body.children.length) return;
                const filtrado = state.filters.q || state.filters.status || state.filters.tag || state.filters.mine;
                const texto = filtrado ? 'Nenhum pedido corresponde aos filtros.' : `Sem pedidos ${STATUS_LABEL[status].toLowerCase()}s.`;
                body.innerHTML = `<tr><td colspan="7" class="p-3 text-center text-slate-400">${texto}</td></tr>`;
            });
        }

        // C4-US-05: só o Gestor de Produto decide, e só pedidos pendentes
        async function updateRequestStatus(index, newStatus) {
            const req = state.requests[index];
            if (!req) return;
            try {
                await api(`/pedidos/${req.id}/estado?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, { method: 'PATCH', body: { status: newStatus, workspaceId: state.currentWorkspace } });
                showToast(`Pedido ${req.ref} ${newStatus === 'APPROVED' ? 'aprovado' : 'rejeitado'}.`);
                await loadRequests();
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteRequest(index) {
            const req = state.requests[index];
            if (!req) return;
            openModal('Confirmar Remoção', `Deseja realmente eliminar o pedido ${req.ref}?`, async () => {
                try {
                    await api(`/pedidos/${req.id}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, { method: 'DELETE', body: { workspaceId: state.currentWorkspace } });
                    showToast('Pedido removido.');
                    await Promise.all([loadRequests(), loadTags()]);
                } catch (err) {
                    showToast(err.message);
                }
            });
        }

        function splitTags(texto) {
            return String(texto || '').split(',').map(t => t.trim()).filter(Boolean);
        }

        function renderRequestFeatureOptions() {
            const container = document.getElementById('request-backlog-features');
            if (!container) return;
            const selectedId = state.pendingRequestSubmission?.featureId || '';
            container.innerHTML = state.backlog.length
                ? state.backlog.map(feature => renderBacklogFeatureCheckbox(feature, {
                    inputName: 'requestFeatureId',
                    selected: feature.id === selectedId,
                    singleSelect: true,
                    showDescription: true
                })).join('')
                : '<p class="px-2 py-1.5 text-slate-500">Não existem funcionalidades no backlog deste workspace.</p>';
        }

        function selectRequestFeature(checkbox) {
            if (checkbox.checked) {
                document.querySelectorAll('#request-backlog-features input[name="requestFeatureId"]').forEach(input => {
                    if (input !== checkbox) input.checked = false;
                });
            }
            clearSimilarRequestsWarning();
        }

        function clearSimilarRequestsWarning() {
            state.pendingRequestSubmission = null;
            document.getElementById('similar-requests-warning')?.classList.add('hidden');
            const list = document.getElementById('similar-requests-list');
            if (list) list.innerHTML = '';
        }

        function showSimilarRequestsWarning(message, semelhantes, falhou = false) {
            const warning = document.getElementById('similar-requests-warning');
            const messageElement = document.getElementById('similar-requests-message');
            const list = document.getElementById('similar-requests-list');
            const continueButton = document.getElementById('similar-requests-continue');
            messageElement.textContent = message;
            list.innerHTML = semelhantes.map(request => `
                <li><strong>${esc(request.ref)} ${esc(request.title)}</strong>${request.justification ? ` — ${esc(request.justification)}` : ''}</li>
            `).join('');
            continueButton.textContent = falhou ? 'Submeter sem verificação' : 'Submeter mesmo assim';
            warning.classList.remove('hidden');
            warning.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        async function createRequest(payload) {
            try {
                await api(`/pedidos?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: 'POST',
                    body: { ...payload, workspaceId: state.currentWorkspace }
                });
                clearSimilarRequestsWarning();
                showToast('Pedido submetido com sucesso!');
                document.getElementById('req-title').value = '';
                document.getElementById('req-tag').value = '';
                document.getElementById('req-desc').value = '';
                document.querySelectorAll('#request-backlog-features input[name="requestFeatureId"]').forEach(input => {
                    input.checked = false;
                });
                navigateTo(state.currentUser?.role === 'Gestor de Produto' ? 'requests-list' : 'voting');
                await Promise.all([loadRequests(), loadTags(), loadBacklog()]);
            } catch (err) {
                showToast(err.message);
            }
        }

        function buildRequestPayload() {
            const tags = splitTags(document.getElementById('req-tag').value);
            const nomesUnicos = new Set(tags.map(tag => tag.toLocaleLowerCase()));
            if (nomesUnicos.size > 5 || tags.some(tag => tag.length > 30)) return null;
            return {
                title: document.getElementById('req-title').value,
                tags,
                description: document.getElementById('req-desc').value,
                featureId: document.querySelector('#request-backlog-features input[name="requestFeatureId"]:checked')?.value || '',
            };
        }

        async function checkRequestSimilarity(payload) {
            try {
                const { semelhantes } = await api(`/pedidos/semelhantes?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: 'POST',
                    body: { ...payload, workspaceId: state.currentWorkspace }
                });
                if (semelhantes.length) {
                    state.pendingRequestSubmission = payload;
                    showSimilarRequestsWarning('Encontrámos pedidos que podem ser semelhantes:', semelhantes);
                } else {
                    await createRequest(payload);
                }
            } catch (err) {
                state.pendingRequestSubmission = payload;
                showSimilarRequestsWarning(
                    `Não foi possível verificar pedidos semelhantes: ${err.message}`,
                    [],
                    true
                );
            }
        }

        async function handleCreateRequest(e) {
            e.preventDefault();
            const payload = buildRequestPayload();
            if (!payload) {
                showToast('Etiquetas inválidas (máximo 5, até 30 caracteres cada).');
                return;
            }
            const button = e.currentTarget.querySelector('button[type="submit"]');
            button.disabled = true;
            try {
                await checkRequestSimilarity(payload);
            } finally {
                button.disabled = false;
            }
        }

        async function continueRequestSubmission() {
            const payload = state.pendingRequestSubmission;
            if (!payload) return;
            state.pendingRequestSubmission = null;
            document.getElementById('similar-requests-warning')?.classList.add('hidden');
            await createRequest(payload);
        }

        function cancelSimilarRequestSubmission() {
            clearSimilarRequestsWarning();
            document.getElementById('req-title').focus();
        }

        // --- EDITAR PEDIDO E ETIQUETAS (C4-US-02 e C4-US-04) ---

        function openEditRequest(index) {
            const req = state.requests[index];
            if (!req) return;
            document.getElementById('edit-req-id').value = req.id;
            document.getElementById('edit-req-title').value = req.title;
            document.getElementById('edit-req-tags').value = (req.tags || []).join(', ');
            document.getElementById('edit-req-desc').value = req.description;
            document.getElementById('edit-request-modal').classList.remove('hidden');
        }

        function closeEditRequest() {
            document.getElementById('edit-request-modal').classList.add('hidden');
        }

        async function saveEditRequest(e) {
            e.preventDefault();
            const id = document.getElementById('edit-req-id').value;
            try {
                await api(`/pedidos/${encodeURIComponent(id)}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: 'PUT',
                    body: {
                        title: document.getElementById('edit-req-title').value,
                        description: document.getElementById('edit-req-desc').value,
                        tags: splitTags(document.getElementById('edit-req-tags').value),
                        workspaceId: state.currentWorkspace
                    }
                });
                closeEditRequest();
                showToast('Pedido atualizado (nova versão criada).');
                await Promise.all([loadRequests(), loadTags()]);
            } catch (err) {
                showToast(err.message);
            }
        }

        async function editRequestTags(index) {
            const req = state.requests[index];
            if (!req) return;
            const atual = (req.tags || []).join(', ');
            const resposta = window.prompt('Etiquetas do pedido (separadas por vírgulas; vazio remove todas)', atual);
            if (resposta === null) return;
            try {
                await api(`/pedidos/${encodeURIComponent(req.id)}/etiquetas?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: 'PUT',
                    body: { tags: splitTags(resposta), workspaceId: state.currentWorkspace }
                });
                showToast('Etiquetas atualizadas.');
                await Promise.all([loadRequests(), loadTags()]);
            } catch (err) {
                showToast(err.message);
            }
        }

        function workspaceTeamMembers() {
            const members = new Map();
            state.teams.forEach(team => (team.membros || []).forEach(member => {
                if (member.id) members.set(member.id, member);
            }));
            return [...members.values()];
        }

        function commentMentionIds(inputId) {
            const input = document.getElementById(inputId);
            if (!input) return [];
            const selected = state.commentMentionSelections[inputId] || [];
            const text = input.value.toLocaleLowerCase();
            const active = selected.filter(mention => text.includes(`@${mention.nome.toLocaleLowerCase()}`));
            state.commentMentionSelections[inputId] = active;
            return [...new Set(active.map(mention => mention.id))];
        }

        function updateCommentMentions(event, reqIdx, listId) {
            const input = event.currentTarget;
            const list = document.getElementById(listId);
            if (!list) return;

            const selected = state.commentMentionSelections[input.id] || [];
            state.commentMentionSelections[input.id] = selected.filter(mention =>
                input.value.toLocaleLowerCase().includes(`@${mention.nome.toLocaleLowerCase()}`)
            );

            const beforeCaret = input.value.slice(0, input.selectionStart);
            const match = /(^|\s)@([^\s@]*)$/.exec(beforeCaret);
            if (!match) {
                list.classList.add('hidden');
                return;
            }

            const start = beforeCaret.length - match[0].length + match[1].length;
            input.dataset.mentionStart = String(start);
            input.dataset.mentionEnd = String(input.selectionStart);
            const query = match[2].toLocaleLowerCase();
            const members = workspaceTeamMembers().filter(member =>
                member.nome.toLocaleLowerCase().includes(query) ||
                (member.email || '').toLocaleLowerCase().startsWith(query)
            );
            if (!members.length) {
                list.innerHTML = '<p class="px-3 py-2 text-xs text-slate-500">Não existem membros correspondentes neste workspace.</p>';
            } else {
                list.innerHTML = members.map(member => `
                    <button type="button" data-member-id="${esc(member.id)}" class="block w-full px-3 py-2 text-left text-xs hover:bg-orange-50">
                        <span class="font-semibold">${esc(member.nome)}</span>
                        ${member.email ? `<span class="ml-1 text-slate-500">${esc(member.email)}</span>` : ''}
                    </button>
                `).join('');
                list.onmousedown = e => {
                    if (e.target.closest('button[data-member-id]')) e.preventDefault();
                };
                list.onclick = e => {
                    const button = e.target.closest('button[data-member-id]');
                    if (button) selectCommentMention(reqIdx, input.id, listId, button.dataset.memberId);
                };
            }
            list.classList.remove('hidden');
        }

        function selectCommentMention(reqIdx, inputId, listId, memberId) {
            const input = document.getElementById(inputId);
            const list = document.getElementById(listId);
            const member = workspaceTeamMembers().find(item => item.id === memberId);
            if (!input || !list || !member) return;

            const start = Number(input.dataset.mentionStart);
            const end = Number(input.dataset.mentionEnd);
            if (!Number.isInteger(start) || !Number.isInteger(end)) return;
            const mentionText = `@${member.nome}`;
            input.value = `${input.value.slice(0, start)}${mentionText} ${input.value.slice(end)}`;
            const caret = start + mentionText.length + 1;
            input.setSelectionRange(caret, caret);

            const selected = state.commentMentionSelections[inputId] || [];
            state.commentMentionSelections[inputId] = [
                ...selected.filter(item => item.id !== member.id),
                { id: member.id, nome: member.nome },
            ];
            list.classList.add('hidden');
            input.focus();
        }

        function renderCommentMentionInput({ requestIndex, value, commentIndex = null }) {
            const editing = commentIndex !== null;
            const suffix = editing ? `${requestIndex}-${commentIndex}` : requestIndex;
            const inputId = editing ? `comment-edit-input-${suffix}` : `comment-input-${suffix}`;
            const listId = editing ? `comment-edit-mentions-${suffix}` : `comment-mentions-${suffix}`;
            const rows = editing ? 3 : 2;
            return `
                <div class="relative min-w-0 flex-1">
                    <textarea id="${inputId}" rows="${rows}" placeholder="Escreva aqui. Use @ para selecionar um membro do workspace." oninput="updateCommentMentions(event, ${requestIndex}, '${listId}')" class="w-full p-2 border border-slate-200 rounded-md text-xs outline-none focus:border-orange-500">${esc(value)}</textarea>
                    <div id="${listId}" class="hidden absolute z-20 top-full left-0 right-0 max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg"></div>
                </div>
            `;
        }

        function renderCommentComposer(reqIdx, replyTarget) {
            const isReply = !!replyTarget;
            return `
                <div id="comment-composer-${reqIdx}" class="${isReply ? 'ml-4 border-l-2 border-orange-200 pl-3' : ''} space-y-2">
                    ${isReply ? `
                        <div id="comment-reply-context-${reqIdx}" class="flex items-center justify-between rounded-md bg-orange-50 px-3 py-2 text-xs">
                            <span>A responder a ${esc(replyTarget.author)}</span>
                            <button type="button" onclick="cancelReplyToComment(${reqIdx})" aria-label="Cancelar resposta" class="text-slate-500 hover:text-slate-800"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    ` : ''}
                    <div class="flex items-end gap-2">
                        ${renderCommentMentionInput({ requestIndex: reqIdx, value: '' })}
                        <button type="button" onclick="addComment(${reqIdx})" aria-label="${isReply ? 'Enviar resposta' : 'Enviar comentário'}" class="btn px-3"><i class="fa-solid fa-paper-plane"></i></button>
                    </div>
                </div>
            `;
        }

        function renderCommentThreads(reqIdx, comments) {
            const visited = new Set();
            const replyTarget = state.commentReplyTargets[reqIdx];
            const renderComment = (comment, depth) => {
                if (visited.has(comment.id)) return '';
                visited.add(comment.id);
                const commentIdx = comments.indexOf(comment);
                const editing = state.commentEditing?.commentId === comment.id;
                const body = editing
                    ? `<form onsubmit="saveEditedComment(event, ${reqIdx}, ${commentIdx})" class="space-y-2">
                           ${renderCommentMentionInput({
                               requestIndex: reqIdx,
                               value: comment.text,
                               commentIndex: commentIdx
                           })}
                           <div class="flex justify-end gap-2">
                               <button type="button" onclick="cancelEditComment()" class="px-2 py-1 text-slate-600 hover:text-slate-900">Cancelar</button>
                               <button type="submit" class="btn px-3 py-1">Guardar</button>
                           </div>
                       </form>`
                    : `<p class="text-slate-600 whitespace-pre-wrap">${esc(comment.text)}</p>`;
                const children = comments
                    .filter(child => child.replyToId === comment.id)
                    .map(child => renderComment(child, depth + 1))
                    .join('');
                return `
                    <div class="space-y-2 ${depth ? 'border-l-2 border-orange-200 pl-3' : ''}" data-comment-id="${esc(comment.id)}" data-reply-to="${esc(comment.replyToId || '')}" data-depth="${depth}" style="${depth ? `margin-left:${Math.min(depth, 5) * 16}px` : ''}">
                        <div class="bg-slate-50 p-2.5 rounded-md text-xs space-y-1">
                            <div class="flex justify-between font-bold text-slate-800">
                                <span>${esc(comment.author)}</span>
                                <span class="text-[10px] text-slate-400 font-normal">· ${esc(comment.time)}</span>
                            </div>
                            ${body}
                            <div class="flex justify-end gap-2">
                                <button type="button" onclick="replyToComment(${reqIdx}, ${commentIdx})" aria-label="Responder ao comentário" class="text-slate-600 hover:text-slate-900"><i class="fa-solid fa-reply"></i> Responder</button>
                                ${!editing && comment.canEdit ? `<button type="button" onclick="editComment(${reqIdx}, ${commentIdx})" aria-label="Editar comentário" class="text-orange-600 hover:text-orange-800"><i class="fa-solid fa-pen"></i> Editar</button>` : ''}
                                ${!editing && comment.canDelete ? `<button type="button" onclick="deleteComment(${reqIdx}, ${commentIdx})" aria-label="Eliminar comentário" class="text-red-600 hover:text-red-800"><i class="fa-solid fa-trash"></i> Eliminar</button>` : ''}
                            </div>
                        </div>
                        ${replyTarget?.commentId === comment.id ? renderCommentComposer(reqIdx, replyTarget) : ''}
                        ${children}
                    </div>
                `;
            };

            const ids = new Set(comments.map(comment => comment.id));
            const roots = comments.filter(comment => !comment.replyToId || !ids.has(comment.replyToId));
            const renderedRoots = roots.map(comment => renderComment(comment, 0)).join('');
            const orphans = comments.filter(comment => !visited.has(comment.id)).map(comment => renderComment(comment, 0)).join('');
            return renderedRoots + orphans;
        }

        function renderVotingCards() {
            const container = document.getElementById('voting-cards-container');
            if (!container) return;

            container.innerHTML = state.requests.length ? '' : '<p class="text-xs text-slate-400">Sem pedidos para mostrar.</p>';

            state.requests.forEach((req, reqIdx) => {
                const card = document.createElement('div');
                card.className = 'bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3';
                
                const commentsHtml = renderCommentThreads(reqIdx, req.comments || []);
                const replyTarget = state.commentReplyTargets[reqIdx];

                card.innerHTML = `
                    <div class="flex justify-between items-start">
                        <h2 class="text-xs font-bold text-slate-800">${esc(req.title)} (${esc(req.ref)})</h2>
                        <div class="flex gap-2 items-center" title="${esc(voteHint(req))}">
                            <button onclick="vote(${reqIdx}, 'up')" ${req.canVote ? '' : 'disabled'} aria-pressed="${req.myVote === 'up'}" class="${req.myVote === 'up' ? 'btn' : 'btn btn-outline'} py-1 px-2.5 text-[10px] ${req.canVote ? '' : 'opacity-50 cursor-not-allowed'}"><i class="fa-solid fa-thumbs-up"></i> Quero (${req.upvotes})</button>
                            <button onclick="vote(${reqIdx}, 'down')" ${req.canVote ? '' : 'disabled'} aria-pressed="${req.myVote === 'down'}" class="${req.myVote === 'down' ? 'btn' : 'btn btn-outline'} py-1 px-2.5 text-[10px] ${req.canVote ? '' : 'opacity-50 cursor-not-allowed'}"><i class="fa-solid fa-thumbs-down"></i> Não Quero (${req.downvotes})</button>
                        </div>
                    </div>
                    
                    <p class="text-xs text-slate-700">${esc(req.description)}</p>
                    ${req.canVote ? '' : `<p class="text-[10px] text-slate-400"><i class="fa-solid fa-circle-info"></i> ${esc(voteHint(req))}</p>`}
                    
                    ${req.aiSuggestion ? `
                    <div class="border border-orange-200 bg-orange-50/60 p-2.5 rounded-md text-xs text-orange-900 font-medium">
                        <strong><i class="fa-solid fa-wand-magic-sparkles"></i> Sugestão da IA:</strong>
                        Prioridade ${aiPriorityLabel(req.aiSuggestion.priority)} (${req.aiSuggestion.priority}/5) — ${esc(req.aiSuggestion.justification)}
                    </div>` : ''}

                    <div class="flex gap-2">
                        <span class="tag ${STATUS_CLASS[req.status] || ''}"><i class="fa-solid fa-check"></i> ${STATUS_LABEL[req.status] || esc(req.status)}</span>
                        ${(req.tags || []).map(t => `<span class="tag bg-blue-50 text-blue-700"><i class="fa-solid fa-shield-halved"></i> ${esc(t)}</span>`).join('')}
                    </div>

                    <div class="space-y-2 pt-2 border-t border-slate-100">
                        ${commentsHtml}
                        ${replyTarget ? '' : renderCommentComposer(reqIdx, null)}
                    </div>
                `;
                container.appendChild(card);
            });
        }

        // Porque é que os botões de voto estão desativados (C5-US-02)
        function voteHint(req) {
            if (req.canVote) return '';
            // o servidor diz exatamente porquê (próprio pedido, já decidido ou sem equipa)
            return req.voteReason || 'Não pode votar neste pedido.';
        }

        function refreshAfterVote() {
            renderRequestsTables();
            renderVotingCards();
        }

        // Votar; carregar outra vez no voto ativo retira-o
        async function vote(reqIdx, type) {
            const req = state.requests[reqIdx];
            if (!req) return;
            if (req.myVote === type) return removeVote(reqIdx);
            try {
                state.requests[reqIdx] = await api(`/pedidos/${req.id}/votos?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: 'POST',
                    body: { type, workspaceId: state.currentWorkspace }
                });
                refreshAfterVote();
                showToast('Voto registado com sucesso!');
            } catch (err) {
                showToast(err.message);
            }
        }

        async function removeVote(reqIdx) {
            const req = state.requests[reqIdx];
            if (!req) return;
            try {
                state.requests[reqIdx] = await api(`/pedidos/${req.id}/votos?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: 'DELETE',
                    body: { workspaceId: state.currentWorkspace }
                });
                refreshAfterVote();
                showToast('Voto retirado.');
            } catch (err) {
                showToast(err.message);
            }
        }

        async function addComment(reqIdx) {
            const input = document.getElementById(`comment-input-${reqIdx}`);
            if (!input || !input.value.trim()) return;

            try {
                const req = state.requests[reqIdx];
                const replyTarget = state.commentReplyTargets[reqIdx];
                state.requests[reqIdx] = await api(`/pedidos/${req.id}/comentarios?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: 'POST',
                    body: {
                        text: input.value,
                        parentId: replyTarget?.commentId || null,
                        mentions: commentMentionIds(input.id),
                        workspaceId: state.currentWorkspace
                    }
                });
                delete state.commentReplyTargets[reqIdx];
                delete state.commentMentionSelections[input.id];
                renderVotingCards();
                showToast(replyTarget ? 'Resposta registada!' : 'Comentário registado!');
            } catch (err) {
                showToast(err.message);
            }
        }

        function replyToComment(reqIdx, commentIdx) {
            const comment = state.requests[reqIdx]?.comments?.[commentIdx];
            if (!comment) return;
            state.commentReplyTargets[reqIdx] = { commentId: comment.id, author: comment.author };
            renderVotingCards();
            document.getElementById(`comment-input-${reqIdx}`)?.focus();
        }

        function cancelReplyToComment(reqIdx) {
            delete state.commentReplyTargets[reqIdx];
            renderVotingCards();
            document.getElementById(`comment-input-${reqIdx}`)?.focus();
        }

        async function editComment(reqIdx, commentIdx) {
            const req = state.requests[reqIdx];
            const comment = req?.comments?.[commentIdx];
            if (!req || !comment?.canEdit) return;
            const inputId = `comment-edit-input-${reqIdx}-${commentIdx}`;
            const mentionedIds = new Set(comment.mentionIds || []);
            state.commentMentionSelections[inputId] = workspaceTeamMembers()
                .filter(member => mentionedIds.has(member.id))
                .map(member => ({ id: member.id, nome: member.nome }));
            state.commentEditing = { reqIdx, commentIdx, commentId: comment.id };
            renderVotingCards();
            const input = document.getElementById(inputId);
            input?.focus();
            input?.setSelectionRange(input.value.length, input.value.length);
        }

        function cancelEditComment() {
            if (state.commentEditing) {
                const { reqIdx, commentIdx } = state.commentEditing;
                delete state.commentMentionSelections[`comment-edit-input-${reqIdx}-${commentIdx}`];
            }
            state.commentEditing = null;
            renderVotingCards();
        }

        async function saveEditedComment(event, reqIdx, commentIdx) {
            event.preventDefault();
            const req = state.requests[reqIdx];
            const comment = req?.comments?.[commentIdx];
            const input = document.getElementById(`comment-edit-input-${reqIdx}-${commentIdx}`);
            if (!req || !comment || !input || !input.value.trim()) return;
            try {
                state.requests[reqIdx] = await api(`/pedidos/${encodeURIComponent(req.id)}/comentarios/${encodeURIComponent(comment.id)}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                    method: 'PUT',
                    body: { text: input.value, mentions: commentMentionIds(input.id), workspaceId: state.currentWorkspace }
                });
                delete state.commentMentionSelections[input.id];
                state.commentEditing = null;
                renderVotingCards();
                showToast('Comentário atualizado.');
            } catch (err) {
                showToast(err.message);
            }
        }

        function deleteComment(reqIdx, commentIdx) {
            const req = state.requests[reqIdx];
            const comment = req?.comments?.[commentIdx];
            if (!req || !comment?.canDelete) return;
            openModal('Eliminar comentário', 'Deseja realmente eliminar este comentário?', async () => {
                try {
                    state.requests[reqIdx] = await api(`/pedidos/${encodeURIComponent(req.id)}/comentarios/${encodeURIComponent(comment.id)}?workspaceId=${encodeURIComponent(state.currentWorkspace)}`, {
                        method: 'DELETE',
                        body: { workspaceId: state.currentWorkspace }
                    });
                    renderVotingCards();
                    showToast('Comentário eliminado.');
                } catch (err) {
                    showToast(err.message);
                }
            });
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
            pendingModalAction = null;
        }

        document.getElementById('modal-confirm-btn').addEventListener('click', () => {
            if (pendingModalAction) pendingModalAction();
            closeModal();
        });
		
		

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
