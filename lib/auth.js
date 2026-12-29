const crypto = require('crypto');
const store = require('./store');

const OWNER_EMAIL = (process.env.OWNER_EMAIL || 'adminadmin200911@gmail.com').toLowerCase();
const SESSION_DAYS = 30;

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(password), s, 64).toString('hex');
  return { salt: s, hash: h };
}

function checkPassword(user, password) {
  const { hash } = hashPassword(password, user.salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(user.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createUser(email, password, name) {
  const db = store.db();
  const mail = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) throw new Error('اكتب إيميل صحيح');
  if (String(password || '').length < 6) throw new Error('الباسورد لازم 6 حروف على الأقل');
  if (db.users.some(u => u.email === mail)) throw new Error('الإيميل ده مسجل قبل كده');
  const { salt, hash } = hashPassword(password);
  const user = {
    id: 'u_' + crypto.randomBytes(8).toString('hex'),
    email: mail,
    name: name || mail.split('@')[0],
    salt, hash,
    role: mail === OWNER_EMAIL ? 'owner' : 'member',
    createdAt: new Date().toISOString()
  };
  db.users.push(user);
  store.save();
  return user;
}

function findUser(email) {
  const mail = String(email || '').trim().toLowerCase();
  return store.db().users.find(u => u.email === mail);
}

function startSession(userId) {
  const db = store.db();
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions[token] = { userId, exp: Date.now() + SESSION_DAYS * 864e5 };
  store.save();
  return token;
}

function endSession(token) {
  const db = store.db();
  if (token && db.sessions[token]) { delete db.sessions[token]; store.save(); }
}

function userFromToken(token) {
  if (!token) return null;
  const db = store.db();
  const s = db.sessions[token];
  if (!s) return null;
  if (s.exp < Date.now()) { delete db.sessions[token]; store.save(); return null; }
  return db.users.find(u => u.id === s.userId) || null;
}

function publicUser(u) {
  return u ? { id: u.id, email: u.email, name: u.name, role: u.role } : null;
}

module.exports = { createUser, findUser, checkPassword, startSession, endSession, userFromToken, publicUser, OWNER_EMAIL };
