const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../database');
const { sendTextMessage, markAsRead } = require('../whatsapp');
const { requireAuth } = require('./auth');

const router = express.Router();

// ── GET /api/conversations ──────────────────────────────────────────────────
router.get('/', requireAuth, (req, res) => {
  const conversations = db.getAllConversations();
  res.json(conversations);
});

// ── GET /api/conversations/:id ──────────────────────────────────────────────
router.get('/:id', requireAuth, (req, res) => {
  const conv = db.getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversa não encontrada.' });

  const messages = db.getMessagesByConversation(req.params.id);

  // Marca mensagens recebidas como lidas
  db.markConversationRead(req.params.id);

  // Marca como lida no WhatsApp (última mensagem recebida)
  const lastInbound = [...messages].reverse().find(m => m.direction === 'inbound' && m.wamid);
  if (lastInbound) {
    markAsRead(lastInbound.wamid).catch(() => {}); // fire-and-forget
  }

  res.json({ conversation: conv, messages });
});

// ── POST /api/conversations/:id/send ───────────────────────────────────────
router.post('/:id/send', requireAuth, async (req, res) => {
  const { text } = req.body;
  if (!text?.trim()) return res.status(400).json({ error: 'Texto vazio.' });

  const conv = db.getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversa não encontrada.' });

  const agentId = req.session.agentId;

  try {
    // Envia via WhatsApp API
    const { wamid } = await sendTextMessage(conv.customer_phone, text.trim());

    // Persiste com atribuição ao atendente
    const msgId = uuidv4();
    db.saveMessage({
      id:              msgId,
      conversation_id: conv.id,
      wamid,
      direction:       'outbound',
      type:            'text',
      content:         text.trim(),
      agent_id:        agentId,
      status:          'sent',
    });

    // Atribui conversa ao atendente se ainda não atribuída
    if (!conv.assigned_agent_id) {
      db.assignAgent(conv.id, agentId);
    }

    const message = db.getMessagesByConversation(conv.id)
      .find(m => m.id === msgId);

    res.json({ ok: true, message });
  } catch (err) {
    console.error('[Send] Erro ao enviar mensagem:', err.response?.data || err.message);
    res.status(500).json({ error: 'Falha ao enviar mensagem para o WhatsApp.' });
  }
});

// ── PATCH /api/conversations/:id/assign ────────────────────────────────────
router.patch('/:id/assign', requireAuth, (req, res) => {
  const { agentId } = req.body;
  const conv = db.getConversationById(req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversa não encontrada.' });

  db.assignAgent(conv.id, agentId || null);
  res.json({ ok: true, conversation: db.getConversationById(conv.id) });
});

// ── PATCH /api/conversations/:id/status ────────────────────────────────────
router.patch('/:id/status', requireAuth, (req, res) => {
  const { status } = req.body;
  if (!['open', 'closed', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'Status inválido.' });
  }
  db.updateConversationStatus(req.params.id, status);
  res.json({ ok: true });
});

// ── GET /api/conversations/:id/messages ────────────────────────────────────
router.get('/:id/messages', requireAuth, (req, res) => {
  const messages = db.getMessagesByConversation(req.params.id);
  res.json(messages);
});

module.exports = router;
