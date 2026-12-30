// auth.js — регистрация, вход, выход, сессия, прогресс, game-ticket (Turso / async)
const crypto = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { db } = require('./db');

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const COOKIE_NAME = 'sid';

// ⚠️ Без fallback: если секрет не задан — выходим, иначе тикет можно подделать
const GAME_JWT_SECRET = process.env.GAME_JWT_SECRET;
if (!GAME_JWT_SECRET || GAME_JWT_SECRET.length < 32) {
  console.error('[auth] GAME_JWT_SECRET не задан или слишком короткий (нужно ≥32 символов)');
  process.exit(1);
}

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  maxAge: SESSION_TTL_MS,
  path: '/'
};

// ⚠️ Async scrypt — не блокирует event loop
function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, hash) => {
      if (err) return reject(err);
      resolve(`${salt}:${hash.toString('hex')}`);
    });
  });
}

function verifyPassword(password, stored) {
  return new Promise((resolve) => {
    try {
      const [salt, hash] = String(stored).split(':');
      if (!salt || !hash) return resolve(false);
      crypto.scrypt(password, salt, 64, (err, check) => {
        if (err) return resolve(false);
        const a = Buffer.from(hash, 'hex');
        const b = Buffer.from(check);
        resolve(a.length === b.length && crypto.timingSafeEqual(a, b));
      });
    } catch (_) { resolve(false); }
  });
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_TTL_MS;
  await db.execute({
    sql: 'INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)',
    args: [token, userId, expires]
  });
  return token;
}

async function getUserBySession(token) {
  if (!token) return null;
  const r = await db.execute({
    sql: 'SELECT * FROM sessions WHERE token = ?',
    args: [token]
  });
  const s = r.rows[0];
  if (!s) return null;
  if (Number(s.expires_at) < Date.now()) {
    await db.execute({ sql: 'DELETE FROM sessions WHERE token = ?', args: [token] });
    return null;
  }
  const u = await db.execute({
    sql: 'SELECT id, email, display_name FROM users WHERE id = ?',
    args: [s.user_id]
  });
  return u.rows[0] || null;
}

async function requireSession(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    const user = await getUserBySession(token);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    req.user = user;
    next();
  } catch (e) {
    console.error('[requireSession]', e);
    res.status(500).json({ error: 'server_error' });
  }
}

// ⚠️ Общий handler для PUT и POST /api/player
const savePlayerHandler = async (req, res) => {
  try {
    const body = req.body || {};
    const player = body.player;
    if (!player || typeof player !== 'object')
      return res.status(400).json({ error: 'bad_player' });

    const hp = Number(player.hp);
    const maxHp = Number(player.maxHp);
    const atk = Number(player.atk);
    const money = Number(player.money);
    const x = Number(player.x);
    const y = Number(player.y);

    if (!Number.isFinite(hp) || hp < 0) return res.status(400).json({ error: 'bad_hp' });
    if (!Number.isFinite(maxHp) || maxHp < 1 || maxHp > 500) return res.status(400).json({ error: 'bad_maxHp' });
    if (hp > maxHp) return res.status(400).json({ error: 'hp_over_max' });
    if (!Number.isFinite(atk) || atk < 1 || atk > 100) return res.status(400).json({ error: 'bad_atk' });
    if (!Number.isFinite(money) || money < 0 || money > 1000000) return res.status(400).json({ error: 'bad_money' });
    if (!Number.isFinite(x) || x < 0 || x >= 100) return res.status(400).json({ error: 'bad_x' });
    if (!Number.isFinite(y) || y < 0 || y >= 100) return res.status(400).json({ error: 'bad_y' });
    if (!Array.isArray(player.bag) || player.bag.length > 12) return res.status(400).json({ error: 'bad_bag' });

    // ⚠️ Валидация skills / talentPoints
    const skills = player.skills || {};
    const search = Number(skills.search);
    const orient = Number(skills.orient);
    if (!Number.isFinite(search) || search < 1 || search > 10) return res.status(400).json({ error: 'bad_skill_search' });
    if (!Number.isFinite(orient) || orient < 1 || orient > 10) return res.status(400).json({ error: 'bad_skill_orient' });
    const tp = Number(player.talentPoints);
    if (!Number.isFinite(tp) || tp < 0 || tp > 100) return res.status(400).json({ error: 'bad_talentPoints' });

    // ⚠️ Валидация equipment.val
    const eq = player.equipment || {};
    for (const slot of ['weapon', 'armor', 'device']) {
      const item = eq[slot];
      if (item && typeof item === 'object') {
        const val = Number(item.val);
        if (!Number.isFinite(val) || val < 0 || val > 100) return res.status(400).json({ error: `bad_equip_${slot}` });
      }
    }

    // ⚠️ Принудительно выставить username из сессии
    const expectedName = req.user.display_name;
    if (player.username && player.username !== expectedName) player.username = expectedName;

    const data = JSON.stringify(player);
    if (data.length > 20000)
      return res.status(413).json({ error: 'player_too_large' });

    await db.execute({
      sql: `
        INSERT INTO players (user_id, data, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          data = excluded.data,
          updated_at = excluded.updated_at
      `,
      args: [req.user.id, data, Date.now()]
    });

    res.json({ ok: true });
  } catch (e) {
    console.error('[player:put]', e);
    res.status(500).json({ error: 'server_error' });
  }
};

function makeAuthRouter() {
  const router = express.Router();

  router.post('/api/register', async (req, res) => {
    try {
      const { email, password, displayName } = req.body || {};
      const em = String(email || '').trim().toLowerCase();
      if (!em || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em))
        return res.status(400).json({ error: 'bad_email' });
      if (!password || String(password).length < 8)
        return res.status(400).json({ error: 'weak_password' });
      const name = String(displayName || em.split('@')[0]).trim().slice(0, 32) || 'Игрок';

      const exists = await db.execute({
        sql: 'SELECT id FROM users WHERE email = ?',
        args: [em]
      });
      if (exists.rows.length > 0) return res.status(409).json({ error: 'email_taken' });

      const passHash = await hashPassword(String(password));
      const info = await db.execute({
        sql: 'INSERT INTO users (email, pass_hash, display_name, created_at) VALUES (?, ?, ?, ?)',
        args: [em, passHash, name, Date.now()]
      });

      const userId = Number(info.lastInsertRowid);
      const token = await createSession(userId);
      res.cookie(COOKIE_NAME, token, COOKIE_OPTS);
      res.json({ id: userId, email: em, displayName: name });
    } catch (e) {
      console.error('[register]', e);
      res.status(500).json({ error: 'server_error' });
    }
  });

  router.post('/api/login', async (req, res) => {
    try {
      const { email, password } = req.body || {};
      const em = String(email || '').trim().toLowerCase();
      const r = await db.execute({
        sql: 'SELECT * FROM users WHERE email = ?',
        args: [em]
      });
      const user = r.rows[0];
      const ok = user ? await verifyPassword(String(password || ''), user.pass_hash) : false;
      if (!ok)
        return res.status(401).json({ error: 'invalid_credentials' });

      const token = await createSession(Number(user.id));
      res.cookie(COOKIE_NAME, token, COOKIE_OPTS);
      res.json({ id: Number(user.id), email: user.email, displayName: user.display_name });
    } catch (e) {
      console.error('[login]', e);
      res.status(500).json({ error: 'server_error' });
    }
  });

  router.post('/api/logout', async (req, res) => {
    try {
      const token = req.cookies?.[COOKIE_NAME];
      if (token) await db.execute({ sql: 'DELETE FROM sessions WHERE token = ?', args: [token] });
      res.clearCookie(COOKIE_NAME, { path: '/' });
      res.json({ ok: true });
    } catch (e) {
      console.error('[logout]', e);
      res.status(500).json({ error: 'server_error' });
    }
  });

  router.get('/api/me', requireSession, (req, res) => {
    res.json({ id: req.user.id, email: req.user.email, displayName: req.user.display_name });
  });

  router.get('/api/player', requireSession, async (req, res) => {
    try {
      const r = await db.execute({
        sql: 'SELECT data FROM players WHERE user_id = ?',
        args: [req.user.id]
      });
      if (r.rows.length === 0) return res.json({ player: null });
      let parsed = null;
      try { parsed = JSON.parse(r.rows[0].data); } catch (_) {}
      res.json({ player: parsed });
    } catch (e) {
      console.error('[player:get]', e);
      res.status(500).json({ error: 'server_error' });
    }
  });

  // ⚠️ PUT для обычного сохранения, POST для navigator.sendBeacon (flushPendingSave)
  router.put('/api/player', requireSession, savePlayerHandler);
  router.post('/api/player', requireSession, savePlayerHandler);

  router.post('/api/game-ticket', requireSession, (req, res) => {
    try {
      const ticket = jwt.sign(
        { sub: req.user.id },
        GAME_JWT_SECRET,
        { expiresIn: '60s' }
      );
      res.json({ ticket, expiresIn: 60 });
    } catch (e) {
      console.error('[game-ticket]', e);
      res.status(500).json({ error: 'server_error' });
    }
  });

  return router;
}

// ⚠️ Периодическая чистка истёкших сессий (раз в час)
setInterval(async () => {
  try {
    await db.execute({ sql: 'DELETE FROM sessions WHERE expires_at < ?', args: [Date.now()] });
  } catch (e) {
    console.error('[sessions cleanup]', e && e.message);
  }
}, 3600 * 1000);

module.exports = { makeAuthRouter, requireSession, getUserBySession, COOKIE_NAME, GAME_JWT_SECRET };