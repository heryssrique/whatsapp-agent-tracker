/**
 * database.js — SQLite via sql.js (zero native compilation, pure JavaScript)
 * Persiste o banco em disco como arquivo binário e recarrega ao iniciar.
 */

const fs      = require('fs');
const path    = require('path');
const bcrypt  = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

const isVercel = process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_VERSION;
const DATA_DIR = process.env.DATA_DIR || (isVercel ? '/tmp/data' : path.resolve(__dirname, '..', 'data'));
const DB_FILE  = path.join(DATA_DIR, 'tracker.db');

let SQL = null;  // sql.js module
let db  = null;  // Database instance

// ─── Inicialização síncrona via Promise resolvida no startup ─────────────────

async function initDb() {
  if (db) return db;

  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

  // Carrega sql.js (WebAssembly puro, sem compilação)
  const initSqlJs = require('sql.js');
  SQL = await initSqlJs();

  // Carrega banco existente ou cria novo
  if (fs.existsSync(DB_FILE)) {
    const fileBuffer = fs.readFileSync(DB_FILE);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  // Configurações de performance
  run('PRAGMA journal_mode = WAL');
  run('PRAGMA foreign_keys = ON');

  initSchema();
  seedAdmin();
  persistDb(); // Salva o arquivo inicial

  // Persiste a cada 5 segundos automaticamente (exceto no Vercel Serverless)
  if (!isVercel) {
    setInterval(persistDb, 5000);
  }

  console.log('[DB] Banco SQLite inicializado em:', DB_FILE);
  return db;
}

function persistDb() {
  if (!db) return;
  try {
    const data = db.export();
    fs.writeFileSync(DB_FILE, Buffer.from(data));
  } catch (e) {
    console.error('[DB] Erro ao persistir banco:', e.message);
  }
}

// ─── Helpers de query ─────────────────────────────────────────────────────────

function run(sql, params = []) {
  db.run(sql, params);
}

function get(sql, params = []) {
  const stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);
  const found = stmt.step();
  const result = found ? stmt.getAsObject() : undefined;
  stmt.free();
  return result;
}

function all(sql, params = []) {
  const stmt    = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

// ─── Schema ──────────────────────────────────────────────────────────────────

function initSchema() {
  run(`CREATE TABLE IF NOT EXISTS agents (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    email       TEXT NOT NULL UNIQUE,
    password    TEXT NOT NULL,
    color       TEXT NOT NULL DEFAULT '#4ade80',
    avatar      TEXT,
    role        TEXT NOT NULL DEFAULT 'agent',
    active      INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  run(`CREATE TABLE IF NOT EXISTS conversations (
    id              TEXT PRIMARY KEY,
    customer_phone  TEXT NOT NULL,
    customer_name   TEXT,
    assigned_agent_id TEXT,
    status          TEXT NOT NULL DEFAULT 'open',
    last_message_at TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (assigned_agent_id) REFERENCES agents(id)
  )`);

  run(`CREATE TABLE IF NOT EXISTS messages (
    id              TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    wamid           TEXT,
    direction       TEXT NOT NULL,
    type            TEXT NOT NULL DEFAULT 'text',
    content         TEXT,
    agent_id        TEXT,
    status          TEXT DEFAULT 'sent',
    timestamp       TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (conversation_id) REFERENCES conversations(id),
    FOREIGN KEY (agent_id) REFERENCES agents(id)
  )`);

  run(`CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id)`);
  run(`CREATE INDEX IF NOT EXISTS idx_conv_phone ON conversations(customer_phone)`);
  run(`CREATE INDEX IF NOT EXISTS idx_conv_status ON conversations(status)`);
}

function seedAdmin() {
  const existing = get('SELECT id FROM agents WHERE email = ?', ['admin@empresa.com']);
  if (!existing || !existing.id) {
    const hash = bcrypt.hashSync('admin123', 10);
    run(
      'INSERT INTO agents (id, name, email, password, color, role) VALUES (?,?,?,?,?,?)',
      [uuidv4(), 'Administrador', 'admin@empresa.com', hash, '#6366f1', 'admin']
    );
    console.log('[DB] Usuário admin criado: admin@empresa.com / admin123');
  }
}

// ─── Agents ──────────────────────────────────────────────────────────────────

function getAllAgents() {
  return all('SELECT id, name, email, color, avatar, role, active, created_at FROM agents ORDER BY name');
}

function getAgentById(id) {
  return get('SELECT id, name, email, color, avatar, role, active FROM agents WHERE id = ?', [id]);
}

function getAgentByEmail(email) {
  return get('SELECT * FROM agents WHERE email = ?', [email]);
}

function createAgent({ id, name, email, password, color, role = 'agent' }) {
  run('INSERT INTO agents (id, name, email, password, color, role) VALUES (?,?,?,?,?,?)',
    [id, name, email, password, color, role]);
  persistDb();
}

function updateAgent(agentId, fields) {
  const allowed = ['name', 'email', 'color', 'avatar', 'role', 'active'];
  const keys    = Object.keys(fields).filter(k => allowed.includes(k) && fields[k] !== undefined);
  if (!keys.length) return;
  const sets   = keys.map(k => `${k} = ?`).join(', ');
  const values = keys.map(k => fields[k]);
  run(`UPDATE agents SET ${sets} WHERE id = ?`, [...values, agentId]);
  persistDb();
}

function updateAgentPassword(agentId, hash) {
  run('UPDATE agents SET password = ? WHERE id = ?', [hash, agentId]);
  persistDb();
}

// ─── Conversations ────────────────────────────────────────────────────────────

function getOrCreateConversation(customerPhone, customerName = null) {
  let conv = get(
    "SELECT * FROM conversations WHERE customer_phone = ? AND status != 'closed' ORDER BY created_at DESC LIMIT 1",
    [customerPhone]
  );

  if (!conv) {
    const id  = uuidv4();
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    run('INSERT INTO conversations (id, customer_phone, customer_name, last_message_at) VALUES (?,?,?,?)',
      [id, customerPhone, customerName, now]);
    persistDb();
    conv = get('SELECT * FROM conversations WHERE id = ?', [id]);
  } else if (customerName && !conv.customer_name) {
    run('UPDATE conversations SET customer_name = ? WHERE id = ?', [customerName, conv.id]);
    persistDb();
    conv.customer_name = customerName;
  }
  return conv;
}

function getAllConversations() {
  return all(`
    SELECT c.*,
           a.name  AS agent_name,
           a.color AS agent_color,
           (SELECT content   FROM messages WHERE conversation_id = c.id ORDER BY timestamp DESC LIMIT 1) AS last_message,
           (SELECT COUNT(*)  FROM messages WHERE conversation_id = c.id AND direction = 'inbound' AND status != 'read') AS unread_count
    FROM conversations c
    LEFT JOIN agents a ON c.assigned_agent_id = a.id
    ORDER BY c.last_message_at DESC
  `);
}

function getConversationById(id) {
  return get(`
    SELECT c.*, a.name AS agent_name, a.color AS agent_color
    FROM conversations c
    LEFT JOIN agents a ON c.assigned_agent_id = a.id
    WHERE c.id = ?
  `, [id]);
}

function assignAgent(conversationId, agentId) {
  run('UPDATE conversations SET assigned_agent_id = ? WHERE id = ?', [agentId, conversationId]);
  persistDb();
}

function updateConversationStatus(id, status) {
  run('UPDATE conversations SET status = ? WHERE id = ?', [status, id]);
  persistDb();
}

function touchConversation(id) {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  run('UPDATE conversations SET last_message_at = ? WHERE id = ?', [now, id]);
}

// ─── Messages ─────────────────────────────────────────────────────────────────

function saveMessage({ id, conversation_id, wamid, direction, type, content, agent_id, status }) {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  run(`
    INSERT OR IGNORE INTO messages (id, conversation_id, wamid, direction, type, content, agent_id, status, timestamp)
    VALUES (?,?,?,?,?,?,?,?,?)
  `, [id, conversation_id, wamid || null, direction, type || 'text', content, agent_id || null, status || 'sent', now]);
  touchConversation(conversation_id);
  persistDb();
}

function getMessagesByConversation(conversationId) {
  return all(`
    SELECT m.*, a.name AS agent_name, a.color AS agent_color, a.avatar AS agent_avatar
    FROM messages m
    LEFT JOIN agents a ON m.agent_id = a.id
    WHERE m.conversation_id = ?
    ORDER BY m.timestamp ASC
  `, [conversationId]);
}

function updateMessageStatus(wamid, status) {
  if (!wamid) return;
  run('UPDATE messages SET status = ? WHERE wamid = ?', [status, wamid]);
  persistDb();
}

function markConversationRead(conversationId) {
  run("UPDATE messages SET status = 'read' WHERE conversation_id = ? AND direction = 'inbound'", [conversationId]);
  persistDb();
}

// ─── Stats ────────────────────────────────────────────────────────────────────

function getStats() {
  const today = new Date().toISOString().slice(0, 10);
  return {
    totalConversations: (get("SELECT COUNT(*) as n FROM conversations") || {}).n || 0,
    openConversations:  (get("SELECT COUNT(*) as n FROM conversations WHERE status='open'") || {}).n || 0,
    totalMessages:      (get("SELECT COUNT(*) as n FROM messages") || {}).n || 0,
    todayMessages:      (get(`SELECT COUNT(*) as n FROM messages WHERE timestamp >= '${today}'`) || {}).n || 0,
    agentStats: all(`
      SELECT a.id, a.name, a.color,
             COUNT(m.id) AS messages_sent,
             COUNT(DISTINCT m.conversation_id) AS conversations_handled
      FROM agents a
      LEFT JOIN messages m ON m.agent_id = a.id AND m.direction='outbound'
      WHERE a.active = 1
      GROUP BY a.id
      ORDER BY messages_sent DESC
    `),
  };
}

module.exports = {
  initDb, persistDb,
  getAllAgents, getAgentById, getAgentByEmail, createAgent, updateAgent, updateAgentPassword,
  getOrCreateConversation, getAllConversations, getConversationById,
  assignAgent, updateConversationStatus, touchConversation,
  saveMessage, getMessagesByConversation, updateMessageStatus, markConversationRead,
  getStats,
};
