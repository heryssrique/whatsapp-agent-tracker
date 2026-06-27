require('dotenv').config();
const express        = require('express');
const session        = require('express-session');
const path           = require('path');
const { v4: uuidv4 } = require('uuid');
const fs             = require('fs');

const db      = require('./database');
const wa      = require('./whatsapp');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Body parsers ─────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Session (em memória — adequado para 1 servidor; troque por Redis em cluster)
app.use(session({
  secret:            process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    secure:   false, // coloque true se usar HTTPS com proxy reverso e trust proxy
    httpOnly: true,
    maxAge:   8 * 60 * 60 * 1000, // 8 horas
  },
}));

// ── Static files ─────────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, '../public')));

// ── API Routes (carregados após DB init) ─────────────────────────────────────
async function startServer() {
  // Aguarda inicialização do banco SQLite
  await db.initDb();

  const authRouter  = require('./routes/auth');
  const convRouter  = require('./routes/conversations');
  const { requireAuth } = require('./routes/auth');

  app.use('/api/auth',          authRouter);
  app.use('/api/conversations', convRouter);

  // ── GET /api/stats ──────────────────────────────────────────────────────────
  app.get('/api/stats', requireAuth, (req, res) => {
    res.json(db.getStats());
  });

  // ── GET /api/agents ─────────────────────────────────────────────────────────
  app.get('/api/agents', requireAuth, (req, res) => {
    res.json(db.getAllAgents().filter(a => a.active));
  });

  // ────────────────────────────────────────────────────────────────────────────
  // WEBHOOK DO WHATSAPP
  // ────────────────────────────────────────────────────────────────────────────

  app.get('/webhook', (req, res) => {
    const mode      = req.query['hub.mode'];
    const token     = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token === process.env.VERIFY_TOKEN) {
      console.log('[Webhook] Verificação bem-sucedida.');
      return res.status(200).send(challenge);
    }
    console.warn('[Webhook] Verificação falhou. Token recebido:', token);
    res.sendStatus(403);
  });

  app.post('/webhook', async (req, res) => {
    res.sendStatus(200);

    const events = wa.parseWebhookPayload(req.body);

    for (const event of events) {
      if (event.type === 'message') {
        try {
          const customerName = event.contacts?.[0]?.profile?.name || null;
          const conv = db.getOrCreateConversation(event.from, customerName);

          const msgId = uuidv4();
          db.saveMessage({
            id:              msgId,
            conversation_id: conv.id,
            wamid:           event.wamid,
            direction:       'inbound',
            type:            event.messageType,
            content:         event.text || `[${event.messageType}]`,
            agent_id:        null,
            status:          'received',
          });

          console.log(`[Webhook] Nova mensagem de ${event.from}: ${event.text || event.messageType}`);
        } catch (err) {
          console.error('[Webhook] Erro ao processar mensagem:', err.message);
        }
      }

      if (event.type === 'status') {
        db.updateMessageStatus(event.wamid, event.status);
      }
    }
  });

  // ── SPA fallback ──────────────────────────────────────────────────────────
  app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, '../public/dashboard.html'));
  });

  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../public/index.html'));
  });

  // ── Iniciar servidor ──────────────────────────────────────────────────────
  app.listen(PORT, () => {
    console.log(`\n✅ WhatsApp Agent Tracker rodando em http://localhost:${PORT}`);
    console.log(`   Webhook URL: https://SEU_DOMINIO/webhook`);
    console.log(`   Login padrão: admin@empresa.com / admin123\n`);
  });
}

startServer().catch(err => {
  console.error('❌ Erro fatal ao iniciar servidor:', err);
  process.exit(1);
});

module.exports = app;

