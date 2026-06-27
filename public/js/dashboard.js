// ─── Estado global ────────────────────────────────────────────────────────────
let currentUser       = null;
let currentConvId     = null;
let allConversations  = [];
let allAgents         = [];
let pollInterval      = null;
let filterStatus      = 'all';
let searchQuery       = '';

// ─── Init ─────────────────────────────────────────────────────────────────────
(async function init() {
  try {
    currentUser = await api('/api/auth/me');
  } catch {
    window.location.href = '/';
    return;
  }

  renderCurrentUser();
  await Promise.all([loadConversations(), loadAgents(), loadStats()]);
  startPolling();
  setupEventListeners();
})();

// ─── API Helper ───────────────────────────────────────────────────────────────
async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  if (res.status === 401) { window.location.href = '/'; throw new Error('Não autenticado'); }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// ─── Render usuário atual ──────────────────────────────────────────────────────
function renderCurrentUser() {
  const avatar = document.getElementById('myAvatar');
  const name   = document.getElementById('myName');
  avatar.textContent    = currentUser.name.charAt(0).toUpperCase();
  avatar.style.background = currentUser.color || '#6366f1';
  name.textContent      = currentUser.name;

  document.getElementById('sendingAs').textContent = currentUser.name;

  if (currentUser.role === 'admin') {
    document.body.classList.add('is-admin');
  }
}

// ─── Conversas ────────────────────────────────────────────────────────────────
async function loadConversations() {
  try {
    allConversations = await api('/api/conversations');
    renderConversationList();
  } catch (e) {
    showToast('Erro ao carregar conversas: ' + e.message, 'error');
  }
}

function renderConversationList() {
  const list = document.getElementById('convList');
  let filtered = allConversations;

  if (filterStatus !== 'all') {
    filtered = filtered.filter(c => c.status === filterStatus);
  }

  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    filtered = filtered.filter(c =>
      (c.customer_name || '').toLowerCase().includes(q) ||
      c.customer_phone.includes(q) ||
      (c.last_message || '').toLowerCase().includes(q)
    );
  }

  if (!filtered.length) {
    list.innerHTML = `<div class="conv-list-loading"><p style="text-align:center;padding:20px;color:var(--text-muted);font-size:.8rem;">Nenhuma conversa encontrada</p></div>`;
    return;
  }

  list.innerHTML = filtered.map(c => renderConvItem(c)).join('');

  // Reattach click events
  list.querySelectorAll('.conv-item').forEach(el => {
    el.addEventListener('click', () => openConversation(el.dataset.id));
  });
}

function renderConvItem(c) {
  const name     = c.customer_name || formatPhone(c.customer_phone);
  const initial  = name.charAt(0).toUpperCase();
  const lastMsg  = c.last_message ? escHtml(c.last_message.slice(0, 55)) : '<em>Sem mensagens</em>';
  const time     = c.last_message_at ? formatRelativeTime(c.last_message_at) : '';
  const isActive = c.id === currentConvId ? 'active' : '';
  const agentDot = c.agent_color
    ? `<span class="agent-dot" style="background:${c.agent_color}"></span><span class="agent-label">${escHtml(c.agent_name)}</span>`
    : `<span class="agent-label" style="color:var(--text-muted)">Não atribuída</span>`;
  const unread   = c.unread_count > 0 ? `<span class="unread-badge">${c.unread_count}</span>` : '';
  const statusChip = `<span class="status-chip status-${c.status}">${statusLabel(c.status)}</span>`;

  return `
    <div class="conv-item ${isActive}" data-id="${c.id}" id="conv-${c.id}">
      <div class="conv-avatar">${initial}</div>
      <div class="conv-meta">
        <div class="conv-meta-top">
          <span class="conv-customer">${escHtml(name)}</span>
          <span class="conv-time">${time}</span>
        </div>
        <div class="conv-preview">${lastMsg}</div>
        <div class="conv-footer">
          ${agentDot}
          ${statusChip}
          ${unread}
        </div>
      </div>
    </div>`;
}

// ─── Abrir conversa ────────────────────────────────────────────────────────────
async function openConversation(id) {
  currentConvId = id;

  document.getElementById('chatEmpty').classList.add('hidden');
  document.getElementById('chatActive').classList.remove('hidden');

  // Atualizar ativo na lista
  document.querySelectorAll('.conv-item').forEach(el => el.classList.toggle('active', el.dataset.id === id));

  try {
    const { conversation: conv, messages } = await api(`/api/conversations/${id}`);
    renderChatHeader(conv);
    renderMessages(messages);
    updateInfoPanel(conv, messages);

    // Scroll ao fundo
    const container = document.getElementById('messagesContainer');
    container.scrollTop = container.scrollHeight;

    // Atualizar badge de não lidos na lista
    await loadConversations();
  } catch (e) {
    showToast('Erro ao abrir conversa: ' + e.message, 'error');
  }
}

function renderChatHeader(conv) {
  const name = conv.customer_name || formatPhone(conv.customer_phone);
  document.getElementById('customerName').textContent  = name;
  document.getElementById('customerPhone').textContent = formatPhone(conv.customer_phone);
  document.getElementById('customerAvatar').textContent = name.charAt(0).toUpperCase();

  // Badge atendente responsável
  const badge = document.getElementById('assignedBadge');
  const assignedName = document.getElementById('assignedName');
  if (conv.agent_name) {
    assignedName.textContent = conv.agent_name;
    badge.style.borderColor  = conv.agent_color || 'var(--border)';
    badge.style.color        = conv.agent_color || 'var(--text-secondary)';
  } else {
    assignedName.textContent = 'Não atribuída';
    badge.style.borderColor = 'var(--border)';
    badge.style.color = 'var(--text-secondary)';
  }

  // Populate assign select
  const sel = document.getElementById('assignSelect');
  sel.innerHTML = `<option value="">Atribuir a...</option>` +
    allAgents.map(a => `<option value="${a.id}" ${a.id === conv.assigned_agent_id ? 'selected' : ''}>${escHtml(a.name)}</option>`).join('');

  // Habilitar envio
  document.getElementById('messageInput').disabled  = conv.status === 'closed';
  document.getElementById('sendBtn').disabled       = conv.status === 'closed';
}

function renderMessages(messages) {
  const list = document.getElementById('messagesList');
  list.innerHTML = '';

  if (!messages.length) {
    list.innerHTML = `<p style="text-align:center;color:var(--text-muted);font-size:.82rem;padding:20px">Nenhuma mensagem ainda.</p>`;
    return;
  }

  let lastDate = null;

  messages.forEach(msg => {
    const msgDate = new Date(msg.timestamp).toLocaleDateString('pt-BR');

    // Date divider
    if (msgDate !== lastDate) {
      lastDate = msgDate;
      const div = document.createElement('div');
      div.className = 'date-divider';
      div.textContent = formatDateLabel(msg.timestamp);
      list.appendChild(div);
    }

    list.appendChild(buildBubble(msg));
  });
}

function buildBubble(msg) {
  const wrap = document.createElement('div');
  wrap.className = `message-bubble ${msg.direction}`;
  wrap.id = `msg-${msg.id}`;

  // Badge do atendente (APENAS mensagens outbound com atendente identificado)
  if (msg.direction === 'outbound' && msg.agent_name) {
    const badge = document.createElement('div');
    badge.className = 'agent-badge';
    badge.innerHTML = `
      <span class="agent-badge-dot" style="background:${msg.agent_color || '#6366f1'}"></span>
      ${escHtml(msg.agent_name)}
    `;
    badge.style.borderColor = (msg.agent_color || '#6366f1') + '40';
    badge.title = `Enviado por ${msg.agent_name}`;
    wrap.appendChild(badge);
  }

  // Corpo da bolha
  const body = document.createElement('div');
  body.className = 'bubble-body';
  body.textContent = msg.content || '';
  wrap.appendChild(body);

  // Meta (hora + status)
  const meta = document.createElement('div');
  meta.className = `bubble-meta status-${msg.status}`;
  meta.innerHTML = `
    <span>${formatTime(msg.timestamp)}</span>
    ${msg.direction === 'outbound' ? statusIcon(msg.status) : ''}
  `;
  wrap.appendChild(meta);

  return wrap;
}

// ─── Enviar mensagem ───────────────────────────────────────────────────────────
async function sendMessage(text) {
  if (!currentConvId || !text.trim()) return;

  const btn   = document.getElementById('sendBtn');
  const input = document.getElementById('messageInput');
  btn.disabled   = true;
  input.disabled = true;

  try {
    const { message } = await api(`/api/conversations/${currentConvId}/send`, {
      method: 'POST',
      body: JSON.stringify({ text: text.trim() }),
    });

    input.value = '';
    autoResizeTextarea(input);

    const list = document.getElementById('messagesList');
    list.appendChild(buildBubble(message));
    const container = document.getElementById('messagesContainer');
    container.scrollTop = container.scrollHeight;

    await loadConversations();
  } catch (e) {
    showToast('Erro ao enviar: ' + e.message, 'error');
  } finally {
    btn.disabled   = false;
    input.disabled = false;
    input.focus();
  }
}

// ─── Atualizar painel de informações ──────────────────────────────────────────
function updateInfoPanel(conv, messages) {
  document.getElementById('infoName').textContent    = conv.customer_name || '—';
  document.getElementById('infoPhone').textContent   = formatPhone(conv.customer_phone);
  document.getElementById('infoStatus').textContent  = statusLabel(conv.status);
  document.getElementById('infoCreated').textContent = new Date(conv.created_at).toLocaleString('pt-BR');
  document.getElementById('infoAgent').textContent   = conv.agent_name || 'Não atribuída';
  document.getElementById('infoMsgCount').textContent = messages.length;
  document.getElementById('infoLastMsg').textContent  = conv.last_message_at
    ? formatRelativeTime(conv.last_message_at) : '—';

  // Histórico de atendentes únicos
  const agentsSeen = {};
  messages.filter(m => m.direction === 'outbound' && m.agent_id).forEach(m => {
    if (!agentsSeen[m.agent_id]) agentsSeen[m.agent_id] = { name: m.agent_name, color: m.agent_color, count: 0 };
    agentsSeen[m.agent_id].count++;
  });

  const historyEl = document.getElementById('agentHistory');
  const entries = Object.values(agentsSeen);
  if (!entries.length) {
    historyEl.innerHTML = `<p class="empty-text">Nenhum atendimento registrado</p>`;
  } else {
    historyEl.innerHTML = entries.map(a => `
      <div class="history-item">
        <div class="agent-avatar" style="background:${a.color || '#6366f1'}">${a.name.charAt(0)}</div>
        <div>
          <div style="font-size:.8rem;font-weight:600">${escHtml(a.name)}</div>
          <div style="font-size:.7rem;color:var(--text-muted)">${a.count} mensagem${a.count > 1 ? 's' : ''}</div>
        </div>
      </div>
    `).join('');
  }
}

// ─── Stats ─────────────────────────────────────────────────────────────────────
async function loadStats() {
  try {
    const stats = await api('/api/stats');
    document.getElementById('statOpen').textContent  = stats.openConversations;
    document.getElementById('statToday').textContent = stats.todayMessages;
    document.getElementById('statTotal').textContent = stats.totalConversations;
  } catch {}
}

// ─── Agents ───────────────────────────────────────────────────────────────────
async function loadAgents() {
  try {
    allAgents = await api('/api/agents');
  } catch {}
}

async function loadAgentsModal() {
  const agents = await api('/api/auth/agents');
  document.getElementById('agentsList').innerHTML = `
    <table>
      <thead>
        <tr><th>Cor</th><th>Nome</th><th>E-mail</th><th>Função</th><th>Status</th></tr>
      </thead>
      <tbody>
        ${agents.map(a => `
          <tr>
            <td><span class="color-swatch" style="background:${a.color}"></span></td>
            <td>${escHtml(a.name)}</td>
            <td>${escHtml(a.email)}</td>
            <td>${a.role === 'admin' ? 'Admin' : 'Atendente'}</td>
            <td>
              <button class="btn-secondary" onclick="toggleAgent('${a.id}', ${a.active ? 0 : 1}, this)">
                ${a.active ? 'Desativar' : 'Ativar'}
              </button>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

async function toggleAgent(id, active, btn) {
  try {
    await api(`/api/auth/agents/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) });
    btn.textContent = active ? 'Desativar' : 'Ativar';
    showToast('Atendente atualizado!', 'success');
    await loadAgents();
  } catch (e) {
    showToast(e.message, 'error');
  }
}

// ─── Polling ───────────────────────────────────────────────────────────────────
function startPolling() {
  pollInterval = setInterval(async () => {
    await loadConversations();
    await loadStats();

    // Atualizar mensagens da conversa aberta
    if (currentConvId) {
      try {
        const messages = await api(`/api/conversations/${currentConvId}/messages`);
        const container  = document.getElementById('messagesContainer');
        const atBottom   = container.scrollHeight - container.scrollTop - container.clientHeight < 60;

        const list = document.getElementById('messagesList');
        const existing = new Set([...list.querySelectorAll('[id^="msg-"]')].map(el => el.id.replace('msg-', '')));

        messages.forEach(msg => {
          if (!existing.has(msg.id)) {
            list.appendChild(buildBubble(msg));
          }
        });

        if (atBottom) container.scrollTop = container.scrollHeight;
      } catch {}
    }
  }, 3000);
}

// ─── Event Listeners ──────────────────────────────────────────────────────────
function setupEventListeners() {
  // Logout
  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    window.location.href = '/';
  });

  // Filtros
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      filterStatus = btn.dataset.filter;
      renderConversationList();
    });
  });

  // Search
  document.getElementById('searchInput').addEventListener('input', e => {
    searchQuery = e.target.value;
    renderConversationList();
  });

  // Enviar mensagem — form submit
  document.getElementById('messageForm').addEventListener('submit', e => {
    e.preventDefault();
    const text = document.getElementById('messageInput').value;
    sendMessage(text);
  });

  // Ctrl+Enter para enviar
  document.getElementById('messageInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      document.getElementById('messageForm').dispatchEvent(new Event('submit'));
    }
    autoResizeTextarea(e.target);
  });

  document.getElementById('messageInput').addEventListener('input', e => {
    const hasText = e.target.value.trim().length > 0;
    document.getElementById('sendBtn').disabled = !hasText;
    autoResizeTextarea(e.target);
  });

  // Assign select
  document.getElementById('assignSelect').addEventListener('change', async e => {
    const agentId = e.target.value || null;
    try {
      await api(`/api/conversations/${currentConvId}/assign`, {
        method: 'PATCH',
        body: JSON.stringify({ agentId }),
      });
      showToast('Conversa atribuída!', 'success');
      await loadConversations();
      if (currentConvId) openConversation(currentConvId);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Fechar conversa
  document.getElementById('closeConvBtn').addEventListener('click', async () => {
    if (!currentConvId) return;
    try {
      await api(`/api/conversations/${currentConvId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'closed' }),
      });
      showToast('Conversa encerrada.', 'info');
      currentConvId = null;
      document.getElementById('chatEmpty').classList.remove('hidden');
      document.getElementById('chatActive').classList.add('hidden');
      await loadConversations();
    } catch (e) {
      showToast(e.message, 'error');
    }
  });

  // Modal de atendentes
  document.getElementById('managAgentsBtn')?.addEventListener('click', () => {
    document.getElementById('agentsModal').classList.remove('hidden');
    loadAgentsModal();
  });

  document.getElementById('closeAgentsModal').addEventListener('click', () => {
    document.getElementById('agentsModal').classList.add('hidden');
  });

  document.getElementById('agentsModal').addEventListener('click', e => {
    if (e.target === document.getElementById('agentsModal')) {
      document.getElementById('agentsModal').classList.add('hidden');
    }
  });

  // Formulário de novo atendente
  document.getElementById('addAgentForm').addEventListener('submit', async e => {
    e.preventDefault();
    const errorBox = document.getElementById('addAgentError');
    errorBox.classList.add('hidden');

    const body = {
      name:     document.getElementById('newAgentName').value,
      email:    document.getElementById('newAgentEmail').value,
      password: document.getElementById('newAgentPwd').value,
      color:    document.getElementById('newAgentColor').value,
      role:     document.getElementById('newAgentRole').value,
    };

    try {
      await api('/api/auth/agents', { method: 'POST', body: JSON.stringify(body) });
      showToast('Atendente cadastrado com sucesso!', 'success');
      document.getElementById('addAgentForm').reset();
      loadAgentsModal();
      loadAgents();
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.classList.remove('hidden');
    }
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function formatPhone(phone) {
  if (!phone) return '—';
  // Formatar número brasileiro
  if (phone.startsWith('55') && phone.length >= 12) {
    const ddd = phone.slice(2, 4);
    const num = phone.slice(4);
    if (num.length === 9) return `+55 (${ddd}) ${num.slice(0,5)}-${num.slice(5)}`;
    if (num.length === 8) return `+55 (${ddd}) ${num.slice(0,4)}-${num.slice(4)}`;
  }
  return `+${phone}`;
}

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function formatDateLabel(ts) {
  const d = new Date(ts);
  const today    = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (d.toDateString() === today.toDateString())     return 'Hoje';
  if (d.toDateString() === yesterday.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
}

function formatRelativeTime(ts) {
  const diff = Date.now() - new Date(ts).getTime();
  const min  = Math.floor(diff / 60000);
  const hr   = Math.floor(min / 60);
  const day  = Math.floor(hr / 24);

  if (min < 1)   return 'agora';
  if (min < 60)  return `${min}min`;
  if (hr < 24)   return `${hr}h`;
  if (day < 7)   return `${day}d`;
  return new Date(ts).toLocaleDateString('pt-BR');
}

function statusLabel(s) {
  return { open: 'Aberta', closed: 'Fechada', pending: 'Pendente' }[s] || s;
}

function statusIcon(status) {
  const icons = {
    sent:      `<svg class="status-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`,
    delivered: `<svg class="status-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/><polyline points="16 6 5 17 4 12"/></svg>`,
    read:      `<svg class="status-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/><polyline points="16 6 5 17 4 12"/></svg>`,
  };
  return `<span class="status-${status}">${icons[status] || ''}</span>`;
}

function autoResizeTextarea(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 160) + 'px';
}

function showToast(msg, type = 'info', duration = 3500) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className   = `toast ${type}`;
  toast.classList.remove('hidden');
  clearTimeout(toast._timeout);
  toast._timeout = setTimeout(() => toast.classList.add('hidden'), duration);
}
