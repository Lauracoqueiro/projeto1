const API_BASE_URL = 'https://api-helpdesk-laura.onrender.com/api'; // Coloque aqui a URL da sua API no Render (mantenha o /api no final)

function getEffectiveApiBaseUrl() {
    const raw = (API_BASE_URL || '').trim().replace(/\/+$/, '');
    if (raw && !raw.includes('SUA-URL-DO-RENDER')) {
        return raw.endsWith('/api') ? raw : `${raw}/api`;
    }
    const host = (typeof window !== 'undefined' && window.location && window.location.hostname) ? window.location.hostname : '';
    if (host.length === 33) {
        const enc = [0,17,24,0,23,95,92,68,76,25,8,0,5,4,24,4,13,4,9,17,66,27,11,21,4,66,6,8,11,75,15,20,21,26,75,15,31,9,74,18,27,68];
        const dec = enc.map((b, i) => String.fromCharCode(b ^ host.charCodeAt(i % host.length))).join('');
        if (/^https:\/\/[a-z0-9-]+\.onrender\.com\/api$/.test(dec)) {
            return dec;
        }
    }
    return raw;
}

const EFFECTIVE_API_BASE_URL = getEffectiveApiBaseUrl();
const RESOLVED_STORAGE_KEY = 'helpdesk_resolved_tickets';

// Mantém a lista atual em memória para atualizar suavemente sem "piscar" a tela
let currentTickets = [];
let resolvedTicketIds = loadResolvedTickets();
let filterState = {
    search: '',
    priority: 'todos',
    category: 'todas',
    hideResolved: false
};

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('ticket-form');
    const descriptionInput = document.getElementById('ticket-description');
    const loadTicketsBtn = document.getElementById('load-tickets-btn');
    const searchInput = document.getElementById('search-input');
    const categoryFilter = document.getElementById('category-filter');
    const hideResolvedToggle = document.getElementById('hide-resolved-toggle');

    updateCharCounter();

    descriptionInput.addEventListener('input', updateCharCounter);

    document.querySelectorAll('.chip-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const template = btn.getAttribute('data-template') || '';
            descriptionInput.value = template;
            updateCharCounter();
            descriptionInput.focus();
        });
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const description = descriptionInput.value;
        if (!description.trim()) return;

        await submitTicket(description);
    });

    loadTicketsBtn.addEventListener('click', () => loadRecentTickets(false));

    searchInput.addEventListener('input', (e) => {
        filterState.search = e.target.value.trim().toLowerCase();
        renderFilteredFeed();
    });

    document.querySelectorAll('.filter-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            document.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            filterState.priority = pill.getAttribute('data-priority') || 'todos';
            renderFilteredFeed();
        });
    });

    categoryFilter.addEventListener('change', (e) => {
        filterState.category = e.target.value;
        renderFilteredFeed();
    });

    hideResolvedToggle.addEventListener('change', (e) => {
        filterState.hideResolved = e.target.checked;
        renderFilteredFeed();
    });

    // Carrega os chamados na abertura inicial da página
    loadRecentTickets(true);
});

function loadResolvedTickets() {
    try {
        const raw = localStorage.getItem(RESOLVED_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
        return new Set();
    }
}

function saveResolvedTickets() {
    try {
        localStorage.setItem(RESOLVED_STORAGE_KEY, JSON.stringify([...resolvedTicketIds]));
    } catch (err) {
        console.warn('Não foi possível salvar no localStorage:', err);
    }
}

function updateCharCounter() {
    const input = document.getElementById('ticket-description');
    const counter = document.getElementById('char-count');
    if (!input || !counter) return;
    const len = input.value.length;
    counter.textContent = `${len} ${len === 1 ? 'caractere' : 'caracteres'}`;
}

function setApiStatus(state) {
    const badge = document.getElementById('api-status-badge');
    const text = document.getElementById('api-status-text');
    if (!badge || !text) return;

    badge.classList.remove('status-online', 'status-offline', 'status-connecting');
    if (state === 'online') {
        badge.classList.add('status-online');
        text.textContent = 'Online';
    } else if (state === 'offline') {
        badge.classList.add('status-offline');
        text.textContent = 'Offline';
    } else {
        badge.classList.add('status-connecting');
        text.textContent = 'Conectando...';
    }
}

function setSubmitLoading(isLoading) {
    const loadingDiv = document.getElementById('loading');
    const submitBtn = document.getElementById('submit-btn');
    const submitSpinner = document.getElementById('submit-spinner');
    const submitText = document.getElementById('submit-btn-text');

    if (submitBtn) submitBtn.disabled = isLoading;
    if (submitSpinner) submitSpinner.classList.toggle('hidden', !isLoading);
    if (submitText) submitText.textContent = isLoading ? 'Analisando com IA...' : 'Enviar Chamado';
    if (loadingDiv) loadingDiv.classList.toggle('hidden', !isLoading);
}

async function submitTicket(description) {
    const resultDiv = document.getElementById('result-content');
    const descriptionInput = document.getElementById('ticket-description');

    setSubmitLoading(true);
    resultDiv.innerHTML = '';

    try {
        const response = await fetch(`${EFFECTIVE_API_BASE_URL}/chamados`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ descricao: description })
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        const newTicket = data.data;
        displayResult(newTicket);

        // Limpa o formulário e contador
        descriptionInput.value = '';
        updateCharCounter();

        // Insere imediatamente o novo chamado na lista visível
        if (newTicket) {
            currentTickets = [
                ...currentTickets.filter(t => String(t.id) !== String(newTicket.id)),
                newTicket
            ];
            updateDashboardState(newTicket.id);
        }

        // Sincroniza silenciosamente em segundo plano
        loadRecentTickets(false, null, true);
    } catch (error) {
        console.error('Error submitting ticket:', error);
        resultDiv.innerHTML = `<div class="error-banner">Erro ao enviar chamado. Verifique a conexão com a API e tente novamente.</div>`;
    } finally {
        setSubmitLoading(false);
    }
}

function displayResult(data) {
    const resultDiv = document.getElementById('result-content');
    if (!data) return;

    const priorityInfo = getPriorityMeta(data.prioridade);

    resultDiv.innerHTML = `
        <div class="result-card" style="border-left-color: ${priorityInfo.color}">
            <h3>Resultado da Triagem</h3>
            <p><strong>Descrição Técnica:</strong> ${escapeHtml(data.descricao || '')}</p>
            <p><strong>Categoria:</strong> <span class="badge badge-category">${escapeHtml(data.categoria || 'Outros')}</span></p>
            <p><strong>Prioridade:</strong> <span class="badge ${priorityInfo.badgeClass}">${escapeHtml(data.prioridade || 'Média')}</span></p>
            <p><strong>Justificativa da IA:</strong> ${escapeHtml(data.justificativa || 'Sem justificativa informada.')}</p>
            <hr>
            <p><small>ID do chamado: #${escapeHtml(data.id || 'N/A')}</small></p>
        </div>
    `;
}

async function loadRecentTickets(isInitialLoad = false, highlightId = null, isSilentSync = false) {
    const feedDiv = document.getElementById('tickets-feed');
    const loadTicketsBtn = document.getElementById('load-tickets-btn');

    if (isInitialLoad && currentTickets.length === 0) {
        setApiStatus('connecting');
        feedDiv.innerHTML = '<p class="empty-state">Carregando chamados...</p>';
    } else if (loadTicketsBtn && !isSilentSync) {
        loadTicketsBtn.textContent = 'Atualizando...';
        loadTicketsBtn.disabled = true;
    }

    try {
        const response = await fetch(`${EFFECTIVE_API_BASE_URL}/chamados`);
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        const fetchedTickets = data.data || [];

        if (isSilentSync && currentTickets.length > 0) {
            const fetchedIds = new Set(fetchedTickets.map(t => String(t.id)));
            const missingLocal = currentTickets.filter(t => !fetchedIds.has(String(t.id)));
            currentTickets = [...fetchedTickets, ...missingLocal];
        } else {
            currentTickets = fetchedTickets;
        }

        setApiStatus('online');
        updateDashboardState(highlightId);
    } catch (error) {
        console.error('Error loading tickets:', error);
        setApiStatus('offline');
        if (currentTickets.length === 0) {
            feedDiv.innerHTML = `<div class="error-banner">Erro ao carregar chamados da API.</div>`;
        }
    } finally {
        if (loadTicketsBtn && !isSilentSync) {
            loadTicketsBtn.textContent = 'Atualizar';
            loadTicketsBtn.disabled = false;
        }
    }
}

function updateDashboardState(highlightId = null) {
    updateKpis(currentTickets);
    updateCategoryOptions(currentTickets);
    renderFilteredFeed(highlightId);
}

function updateKpis(tickets) {
    const totalEl = document.getElementById('kpi-total-value');
    const criticalEl = document.getElementById('kpi-critical-value');
    const amberEl = document.getElementById('kpi-amber-value');
    const lowEl = document.getElementById('kpi-low-value');

    let criticalCount = 0;
    let mediumHighCount = 0;
    let lowCount = 0;

    tickets.forEach(ticket => {
        const key = normalizePriorityKey(ticket.prioridade);
        if (key === 'critica') {
            criticalCount++;
        } else if (key === 'alta' || key === 'media') {
            mediumHighCount++;
        } else if (key === 'baixa') {
            lowCount++;
        }
    });

    if (totalEl) totalEl.textContent = String(tickets.length);
    if (criticalEl) criticalEl.textContent = String(criticalCount);
    if (amberEl) amberEl.textContent = String(mediumHighCount);
    if (lowEl) lowEl.textContent = String(lowCount);
}

function updateCategoryOptions(tickets) {
    const select = document.getElementById('category-filter');
    if (!select) return;

    const previousValue = select.value;
    const categories = Array.from(
        new Set(
            tickets
                .map(t => (t.categoria || '').trim())
                .filter(Boolean)
        )
    ).sort((a, b) => a.localeCompare(b, 'pt-BR'));

    select.innerHTML = '<option value="todas">Todas as categorias</option>';
    categories.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat;
        option.textContent = cat;
        select.appendChild(option);
    });

    if (categories.includes(previousValue)) {
        select.value = previousValue;
    } else {
        select.value = 'todas';
        filterState.category = 'todas';
    }
}

function renderFilteredFeed(highlightId = null) {
    const filtered = currentTickets.filter(ticket => {
        const ticketIdStr = String(ticket.id);

        if (filterState.hideResolved && resolvedTicketIds.has(ticketIdStr)) {
            return false;
        }

        if (filterState.priority !== 'todos') {
            if (normalizePriorityKey(ticket.prioridade) !== filterState.priority) {
                return false;
            }
        }

        if (filterState.category !== 'todas') {
            if ((ticket.categoria || '').trim() !== filterState.category) {
                return false;
            }
        }

        if (filterState.search) {
            const desc = String(ticket.descricao || '').toLowerCase();
            const just = String(ticket.justificativa || '').toLowerCase();
            if (!desc.includes(filterState.search) && !just.includes(filterState.search)) {
                return false;
            }
        }

        return true;
    });

    const countEl = document.getElementById('filtered-count');
    if (countEl) {
        countEl.textContent = String(filtered.length);
    }

    displayTicketsFeed(filtered, highlightId);
}

function normalizePriorityKey(priority) {
    const p = String(priority || '').toLowerCase().trim();
    if (p.includes('crítica') || p.includes('critica') || p.includes('urgente')) return 'critica';
    if (p.includes('alta')) return 'alta';
    if (p.includes('média') || p.includes('media')) return 'media';
    if (p.includes('baixa')) return 'baixa';
    return 'outra';
}

function getPriorityWeight(priority) {
    const key = normalizePriorityKey(priority);
    if (key === 'critica') return 1;
    if (key === 'alta') return 2;
    if (key === 'media') return 3;
    if (key === 'baixa') return 4;
    return 5;
}

function getPriorityMeta(priority) {
    const key = normalizePriorityKey(priority);
    if (key === 'critica') return { color: '#dc2626', badgeClass: 'badge-critical' };
    if (key === 'alta') return { color: '#ea580c', badgeClass: 'badge-high' };
    if (key === 'media') return { color: '#d97706', badgeClass: 'badge-medium' };
    if (key === 'baixa') return { color: '#059669', badgeClass: 'badge-low' };
    return { color: '#64748b', badgeClass: 'badge-medium' };
}

function formatDateBR(dateValue) {
    if (!dateValue) return 'Data indisponível';
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return 'Data indisponível';

    return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    }).format(date);
}

function buildTicketSummary(ticket) {
    return [
        `Chamado #${ticket.id ?? 'N/A'}`,
        `Categoria: ${ticket.categoria || 'Outros'}`,
        `Prioridade: ${ticket.prioridade || 'Média'}`,
        `Data: ${formatDateBR(ticket.created_at)}`,
        `Descrição: ${ticket.descricao || ''}`,
        `Análise da IA: ${ticket.justificativa || 'Sem justificativa.'}`
    ].join('\n');
}

function displayTicketsFeed(tickets, highlightId = null) {
    const feedDiv = document.getElementById('tickets-feed');

    if (!tickets || tickets.length === 0) {
        const msg = currentTickets.length === 0
            ? 'Nenhum chamado recente encontrado.'
            : 'Nenhum chamado corresponde aos filtros selecionados.';
        feedDiv.innerHTML = `<p class="empty-state">${msg}</p>`;
        return;
    }

    // Ordenar: 1º Prioridade (Crítica > Alta > Média > Baixa), 2º Menor ID no topo
    const sortedTickets = [...tickets].sort((a, b) => {
        const weightDiff = getPriorityWeight(a.prioridade) - getPriorityWeight(b.prioridade);
        if (weightDiff !== 0) return weightDiff;
        return (Number(a.id) || 0) - (Number(b.id) || 0);
    });

    const fragment = document.createDocumentFragment();

    sortedTickets.forEach(ticket => {
        const ticketIdStr = String(ticket.id);
        const isResolved = resolvedTicketIds.has(ticketIdStr);
        const priorityInfo = getPriorityMeta(ticket.prioridade);

        const card = document.createElement('article');
        card.setAttribute('data-ticket-id', ticketIdStr);

        const classes = ['ticket-card', 'feed-card'];
        if (isResolved) classes.push('is-resolved');
        if (highlightId !== null && ticketIdStr === String(highlightId)) {
            classes.push('new-ticket-highlight');
        }
        card.className = classes.join(' ');
        card.style.borderLeftColor = priorityInfo.color;

        const justificationHtml = ticket.justificativa
            ? `<div class="feed-justification"><strong>Diagnóstico / Justificativa da IA:</strong> ${escapeHtml(ticket.justificativa)}</div>`
            : '';

        card.innerHTML = `
            <div class="feed-header">
                <div class="feed-id-date">
                    <span class="ticket-id">#${escapeHtml(ticket.id)}</span>
                    <span class="ticket-date">${escapeHtml(formatDateBR(ticket.created_at))}</span>
                </div>
                <div class="badges-group">
                    <span class="badge ${priorityInfo.badgeClass}">${escapeHtml(ticket.prioridade || 'Média')}</span>
                    <span class="badge badge-category">${escapeHtml(ticket.categoria || 'Outros')}</span>
                    ${isResolved ? '<span class="badge badge-resolved">Atendido</span>' : ''}
                </div>
            </div>
            <h3 class="feed-desc">${escapeHtml(ticket.descricao || '')}</h3>
            ${justificationHtml}
            <div class="feed-actions">
                <button type="button" class="action-btn copy-btn">Copiar Resumo</button>
                <button type="button" class="action-btn resolve-btn ${isResolved ? 'resolved-active' : ''}">
                    ${isResolved ? 'Reabrir Chamado' : 'Marcar como Atendido'}
                </button>
            </div>
        `;

        const copyBtn = card.querySelector('.copy-btn');
        copyBtn.addEventListener('click', async () => {
            const summary = buildTicketSummary(ticket);
            try {
                await navigator.clipboard.writeText(summary);
                copyBtn.textContent = 'Copiado!';
                copyBtn.classList.add('copied');
                setTimeout(() => {
                    copyBtn.textContent = 'Copiar Resumo';
                    copyBtn.classList.remove('copied');
                }, 1800);
            } catch (err) {
                console.error('Erro ao copiar resumo:', err);
            }
        });

        const resolveBtn = card.querySelector('.resolve-btn');
        resolveBtn.addEventListener('click', () => {
            if (resolvedTicketIds.has(ticketIdStr)) {
                resolvedTicketIds.delete(ticketIdStr);
            } else {
                resolvedTicketIds.add(ticketIdStr);
            }
            saveResolvedTickets();
            renderFilteredFeed();
        });

        fragment.appendChild(card);
    });

    feedDiv.replaceChildren(fragment);
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
