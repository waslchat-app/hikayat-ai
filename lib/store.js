// Simple atomic JSON store. Free-tier friendly: no native deps.
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');
let state = null;
let writing = false;
let dirty = false;

function defaults() {
  return { users: [], sessions: {}, projects: [], createdAt: new Date().toISOString() };
}

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, 'media'), { recursive: true });
}

function load() {
  ensureDir();
  if (state) return state;
  try {
    state = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    state.users = state.users || [];
    state.sessions = state.sessions || {};
    state.projects = state.projects || [];
  } catch (e) {
    state = defaults();
  }
  return state;
}

function flush() {
  if (writing) { dirty = true; return; }
  writing = true;
  const tmp = STORE_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(state, null, 0));
    fs.renameSync(tmp, STORE_FILE);
  } catch (e) {
    console.error('store write failed', e.message);
  }
  writing = false;
  if (dirty) { dirty = false; flush(); }
}

function db() { return load(); }
function save() { load(); flush(); }

function mediaDir(projectId) {
  const d = path.join(DATA_DIR, 'media', projectId);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

module.exports = { db, save, mediaDir, DATA_DIR, STORE_FILE };
