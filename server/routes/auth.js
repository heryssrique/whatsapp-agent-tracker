const express = require('express');
const bcrypt  = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const db = require('../database');

const router = express.Router();

// ── POST /api/auth/login ────────────────────────────────────────────────────
router.post('/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email e senha são obrigatórios.' });
  }

  const agent = db.getAgentByEmail(email.trim().toLowerCase());

  if (!agent || !agent.active) {
    return res.status(401).json({ error: 'Credenciais inválidas.' });
  }

  const valid = bcrypt.compareSync(password, agent.password);
  if (!valid) {
    return res.status(401).json({ error: 'Credenciais inválidas.' });
  }

  req.session.agentId   = agent.id;
  req.session.agentName = agent.name;
  req.session.agentRole = agent.role;

  return res.json({
    id:    agent.id,
    name:  agent.name,
    email: agent.email,
    color: agent.color,
    role:  agent.role,
  });
});

// ── POST /api/auth/logout ───────────────────────────────────────────────────
router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// ── GET /api/auth/me ────────────────────────────────────────────────────────
router.get('/me', (req, res) => {
  if (!req.session.agentId) {
    return res.status(401).json({ error: 'Não autenticado.' });
  }
  const agent = db.getAgentById(req.session.agentId);
  if (!agent) return res.status(401).json({ error: 'Não autenticado.' });
  return res.json(agent);
});

// ── POST /api/auth/change-password ─────────────────────────────────────────
router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const agent = db.getAgentByEmail(
    db.getAgentById(req.session.agentId).email
  );

  if (!bcrypt.compareSync(currentPassword, agent.password)) {
    return res.status(400).json({ error: 'Senha atual incorreta.' });
  }

  const hash = bcrypt.hashSync(newPassword, 10);
  db.updateAgentPassword(req.session.agentId, hash);
  res.json({ ok: true });
});

// ── GET  /api/auth/agents  (admin only) ────────────────────────────────────
router.get('/agents', requireAdmin, (req, res) => {
  res.json(db.getAllAgents());
});

// ── POST /api/auth/agents  (admin only) ────────────────────────────────────
router.post('/agents', requireAdmin, (req, res) => {
  const { name, email, password, color, role } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ error: 'name, email e password são obrigatórios.' });
  }

  const existing = db.getAgentByEmail(email.toLowerCase());
  if (existing) {
    return res.status(409).json({ error: 'Email já cadastrado.' });
  }

  const id   = uuidv4();
  const hash = bcrypt.hashSync(password, 10);

  db.createAgent({ id, name, email: email.toLowerCase(), password: hash, color: color || '#6366f1', role: role || 'agent' });
  res.status(201).json(db.getAgentById(id));
});

// ── PATCH /api/auth/agents/:id  (admin only) ───────────────────────────────
router.patch('/agents/:id', requireAdmin, (req, res) => {
  const { name, color, role, active } = req.body;
  db.updateAgent(req.params.id, { name, color, role, active });
  res.json(db.getAgentById(req.params.id));
});

// ── DELETE /api/auth/agents/:id  (admin only) ──────────────────────────────
router.delete('/agents/:id', requireAdmin, (req, res) => {
  if (req.params.id === req.session.agentId) {
    return res.status(400).json({ error: 'Você não pode desativar a si mesmo.' });
  }
  db.updateAgent(req.params.id, { active: 0 });
  res.json({ ok: true });
});

// ── Middlewares ─────────────────────────────────────────────────────────────
function requireAuth(req, res, next) {
  if (!req.session.agentId) return res.status(401).json({ error: 'Não autenticado.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.agentId) return res.status(401).json({ error: 'Não autenticado.' });
  if (req.session.agentRole !== 'admin') return res.status(403).json({ error: 'Acesso negado.' });
  next();
}

module.exports = router;
module.exports.requireAuth = requireAuth;
