require('dotenv').config();
const express        = require('express');
const session        = require('express-session');
const path           = require('path');
const { v4: uuidv4 } = require('uuid');
const fs             = require('fs');

const db          = require('./database');
const wa          = require('./whatsapp');
const authRouter  = require('./routes/auth');
const convRouter  = require('./routes/conversations');
const { requireAuth } = require('./routes/auth');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Body parsers ─────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Session (em memória — adequado para 1 servidor ou demonstração na Vercel)
app.use(session({
  secret:            process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    secure:   process.env.NODE_ENV === 'production' && !process.env.VERCEL, // Vercel gerencia HTTPS no proxy
    httpOnly: true,
    maxAge:   8 * 60 * 60 * 1000, // 8 horas
  },
}));

// ── Middleware de inicialização do Banco (garante init antes de qualquer rota)
let isDbReady = false;
app.use(async (req, res, next) => {
  if (!isDbReady) {
    try {
      await db.initDb();
      isDbReady = true;
    } catch (err) {
      console.error('[Middleware DB] Erro ao inicializar banco:', err);
      return res.status(500).json({ error: 'Erro de inicialização do banco de dados.' });
    }
  }
  next();
});

// ── Static files ─────────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, '../public')));

// ── API Routes ───────────────────────────────────────────────────────────────
app.use('/api/auth',          authRouter);
app.use('/api/conversations', convRouter);

// ── GET /api/stats ───────────────────────────────────────────────────────────
app.get('/api/stats', requireAuth, (req, res) => {
  res.json(db.getStats());
});

// ── GET /api/agents ──────────────────────────────────────────────────────────
app.get('/api/agents', requireAuth, (req, res) => {
  res.json(db.getAllAgents().filter(a => a.active));
});

// ─────────────────────────────────────────────────────────────────────────────
// WEBHOOK DO WHATSAPP
// ─────────────────────────────────────────────────────────────────────────────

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

// ── SPA fallback ─────────────────────────────────────────────────────────────
app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/dashboard.html'));
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// ── Iniciar servidor (Render.com, VPS, PM2 — ambientes tradicionais) ───────
if (!process.env.VERCEL) {
  db.initDb().then(() => {
    app.listen(PORT, () => {
      console.log(`\n✅ WhatsApp Agent Tracker rodando na porta ${PORT}`);
      console.log(`   Webhook URL: https://SEU_DOMINIO/webhook`);
      console.log(`   Login padrão: admin@empresa.com / admin123\n`);
    });
  }).catch(err => {
    console.error('❌ Erro fatal ao inicializar banco de dados:', err);
    process.exit(1);
  });
}

module.exports = app;

