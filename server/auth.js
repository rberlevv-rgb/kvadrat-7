// auth.js — регистрация, вход, выход, проверка сессии
const crypto = require('node:crypto');
const express = require('express');
const { db } = require('./db');

// Сколько живёт сессия: 30 дней
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const COOKIE_NAME = 'sid';

// Настройки cookie.
// secure: true — только по HTTPS. На Render HTTPS есть, поэтому в продакшене true.
// При локальном тесте по http cookie с secure:true не встанет — поэтому проверяем NODE_ENV.
const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  maxAge: SESSION_TTL_MS,
  path: '/'
};

// ---------- Пароли ----------
// Хешируем пароль: соль + scrypt. Сам пароль нигде не хранится.
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

// Проверяем пароль: берём соль из сохранённой строки, считаем хеш, сравниваем.
function verifyPassword(password, stored) {
  try {
    const [salt, hash] = String(stored).split(':');
    if (!salt || !hash) return false;
    const check = crypto.scryptSync(password, salt, 64).toString('hex');
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(check, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// ---------- Сессии ----------
function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
    .run(token, userId, expires);
  return token;
}

function getUserBySession(token) {
  if (!token) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!s) return null;
  if (s.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return db.prepare('SELECT id, email, display_name FROM users WHERE id = ?').get(s.user_id);
}

// Middleware: пускает дальше только если есть валидная сессия.
function requireSession(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  const user = getUserBySession(token);
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  req.user = user;
  next();
}

// ---------- Роуты ----------
function makeAuthRouter() {
  const router = express.Router();

  // Регистрация
  router.post('/api/register', (req, res) => {
    const { email, password, displayName } = req.body || {};
    const em = String(email || '').trim().toLowerCase();

    if (!em || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em))
      return res.status(400).json({ error: 'bad_email' });
    if (!password || String(password).length < 8)
      return res.status(400).json({ error: 'weak_password' });

    const name = String(displayName || em.split('@')[0]).trim().slice(0, 32) || 'Игрок';

    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(em);
    if (exists) return res.status(409).json({ error: 'email_taken' });

    const info = db.prepare(
      'INSERT INTO users (email, pass_hash, display_name, created_at) VALUES (?, ?, ?, ?)'
    ).run(em, hashPassword(String(password)), name, Date.now());

    const token = createSession(info.lastInsertRowid);
    res.cookie(COOKIE_NAME, token, COOKIE_OPTS);
    res.json({ id: info.lastInsertRowid, email: em, displayName: name });
  });

  // Вход
  router.post('/api/login', (req, res) => {
    const { email, password } = req.body || {};
    const em = String(email || '').trim().toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(em);

    if (!user || !verifyPassword(String(password || ''), user.pass_hash))
      return res.status(401).json({ error: 'invalid_credentials' });

    const token = createSession(user.id);
    res.cookie(COOKIE_NAME, token, COOKIE_OPTS);
    res.json({ id: user.id, email: user.email, displayName: user.display_name });
  });

  // Выход
  router.post('/api/logout', (req, res) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.clearCookie(COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  // Кто я
  router.get('/api/me', requireSession, (req, res) => {
    res.json({ id: req.user.id, email: req.user.email, displayName: req.user.display_name });
  });

  return router;
}

module.exports = { makeAuthRouter, requireSession, getUserBySession, COOKIE_NAME };