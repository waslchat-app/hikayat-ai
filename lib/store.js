// State store. Postgres (Neon) when DATABASE_URL is set, otherwise a JSON file.
// The whole app state is one JSONB row: accounts, sessions and projects. That is enough
// for this app and it survives redeploys, which the container's disk does not.
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');
const DB_URL = process.env.DATABASE_URL || '';

let state = null;
let pool = null;
let ready = false;
let writing = false;
let dirty = false;
let chain = Promise.resolve();

function defaults() {
  return { users: [], sessions: {}, projects: [], createdAt: new Date().toISOString() };
}

function ensureDir() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(path.join(DATA_DIR, 'media'), { recursive: true });
  } catch (e) {}
}

function normalize(s) {
  const out = s || defaults();
  out.users = out.users || [];
  out.sessions = out.sessions || {};
  out.projects = out.projects || [];
  return out;
}

function pgEnabled() { return !!DB_URL; }

async function init() {
  ensureDir();
  if (!pgEnabled()) {
    loadFromFile();
    ready = true;
    return { backend: 'file' };
  }
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: DB_URL,
    ssl: /neon\.tech|sslmode=require|render\.com/.test(DB_URL) ? { rejectUnauthorized: false } : undefined,
    max: 3
  });
  await pool.query('CREATE TABLE IF NOT EXISTS app_state (id int primary key, data jsonb not null, updated_at timestamptz not null default now())');
  const r = await pool.query('SELECT data FROM app_state WHERE id = 1');
  if (r.rowCount) {
    state = normalize(r.rows[0].data);
  } else {
    state = loadFromFileOr(defaults());
    await pool.query('INSERT INTO app_state (id, data) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [state]);
  }
  ready = true;
  return { backend: 'postgres' };
}

function loadFromFile() {
  if (state) return state;
  try {
    state = normalize(JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')));
  } catch (e) {
    state = defaults();
  }
  return state;
}

function loadFromFileOr(fallback) {
  try {
    const s = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    return normalize(s);
  } catch (e) { return fallback; }
}

function flushFile() {
  if (writing) { dirty = true; return; }
  writing = true;
  const tmp = STORE_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, STORE_FILE);
  } catch (e) {
    console.error('store write failed', e.message);
  }
  writing = false;
  if (dirty) { dirty = false; flushFile(); }
}

function db() {
  if (!state) loadFromFile();
  return state;
}

function save() {
  if (!state) return;
  if (!pgEnabled() || !pool) { flushFile(); return; }
  chain = chain
    .then(function () { return pool.query('UPDATE app_state SET data = $1, updated_at = now() WHERE id = 1', [state]); })
    .catch(function (e) { console.error('pg save failed', e.message); });
  return chain;
}

function mediaDir(projectId) {
  const d = path.join(DATA_DIR, 'media', projectId);
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) {}
  return d;
}

module.exports = { db, save, mediaDir, init, DATA_DIR, STORE_FILE, pgEnabled, isReady: () => ready };
