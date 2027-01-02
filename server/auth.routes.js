// auth.js — регистрация, вход, выход, сессия, прогресс, game-ticket, player-action (Turso / async)
const crypto = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { db } = require('./db');

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const COOKIE_NAME = 'sid';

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

const CANON_EQ = new Map([
  ['Обрез БМ-16',          { slot: 'weapon', val: 5,  effect: null }],
  ['АКС-74У',              { slot: 'weapon', val: 10, effect: null }],
  ['Плащ рейдера',         { slot: 'armor',  val: 20, effect: null }],
  ['Комбинезон «Заря»',    { slot: 'armor',  val: 40, effect: null }],
  ['Детектор «Отклик»',    { slot: 'device', val: 10, effect: 'searchSpeed' }],
  ['Компас Сдвига',        { slot: 'device', val: 10, effect: 'moveSpeed' }]
]);
const ALLOWED_SLOTS = new Set(['weapon', 'armor', 'device']);
const BAG_CAPACITY = 12;
const BASE_ATK = 15;
const BASE_MAX_HP = 100;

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

function createDefaultPlayer(username, faction) {
  const f = faction || 'Свободные';
  let maxHp = BASE_MAX_HP, atk = BASE_ATK, money = 20;
  if (f === 'Контур') maxHp = 120;
  if (f === 'Искры') atk = 18;
  if (f === 'Тень') money = 100;
  return {
    username: username || 'Гость',
    faction: f,
    hp: maxHp,
    maxHp: maxHp,
    atk: atk,
    bonusAtk: 0,
    money: money,
    energy: 100,
    hunger: 100,
    thirst: 100,
    lastVitalAt: Date.now(),
    x: 0,
    y: 0,
    bag: [],
    equipment: { weapon: null, armor: null, device: null },
    skills: { search: 1, searchXp: 0, orient: 1, orientXp: 0 },
    talents: { pathfinder: false, scavenger: false, keenEye: false },
    talentPoints: 1,
    pendingMove: null,
    pendingSearch: null,
    savedAt: Date.now()
  };
}

function recalcDerivedStats(player) {
  const faction = player.faction || 'Свободные';
  let atk = BASE_ATK;
  let maxHp = BASE_MAX_HP;
  if (faction === 'Контур') maxHp += 20;
  if (faction === 'Искры') atk += 3;
  const eq = player.equipment || {};
  for (const slot of ['weapon', 'armor', 'device']) {
    const it = eq[slot];
    if (!it || typeof it !== 'object') continue;
    if (slot === 'weapon') atk += Number(it.val) || 0;
    if (slot === 'armor') maxHp += Number(it.val) || 0;
  }
  const hunger = Number(player.hunger) || 100;
  const thirst = Number(player.thirst) || 100;
  if (hunger < 30) atk = Math.max(1, Math.round(atk * 0.8));
  if (thirst < 30) atk = Math.max(1, Math.round(atk * 0.85));
  return {
    atk: Math.max(1, Math.min(100, atk)),
    maxHp: Math.max(20, Math.min(500, maxHp))
  };
}

function pushStatsToActiveSessions(userId, atk, maxHp) {
  const map = global.__KV7_WS_PLAYERS__;
  if (!map) return;
  for (const [, p] of map) {
    if (p && p.userId === userId) {
      p.atk = atk;
      p.maxHp = maxHp;
    }
  }
}

function pushFullStateToActiveSessions(userId, player) {
  const map = global.__KV7_WS_PLAYERS__;
  if (!map) return;
  for (const [, p] of map) {
    if (p && p.userId === userId && p.ws && p.ws.readyState === 1) {
      p.hp = Number(player.hp) || p.hp;
      p.maxHp = Number(player.maxHp) || p.maxHp;
      p.atk = Number(player.atk) || p.atk;
      p.bonusAtk = Number(player.bonusAtk) || 0;
      p.money = Number(player.money) || 0;
      p.energy = Number(player.energy) || p.energy;
      p.hunger = Number(player.hunger) || p.hunger;
      p.thirst = Number(player.thirst) || p.thirst;
      p.bag = Array.isArray(player.bag) ? player.bag : p.bag;
      p.equipment = player.equipment || p.equipment;
      p.bagLen = Array.isArray(p.bag) ? p.bag.length : 0;
      try {
        p.ws.send(JSON.stringify({
          type: 'player-state',
          player: {
            hp: p.hp,
            maxHp: p.maxHp,
            atk: p.atk,
            bonusAtk: p.bonusAtk,
            money: p.money,
            energy: p.energy,
            hunger: p.hunger,
            thirst: p.thirst,
            bag: p.bag,
            equipment: p.equipment
          }
        }));
      } catch (_) {}
    }
  }
}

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

    const energy = Number(player.energy);
    const hunger = Number(player.hunger);
    const thirst = Number(player.thirst);
    if (!Number.isFinite(energy) || energy < 0 || energy > 100) return res.status(400).json({ error: 'bad_energy' });
    if (!Number.isFinite(hunger) || hunger < 0 || hunger > 100) return res.status(400).json({ error: 'bad_hunger' });
    if (!Number.isFinite(thirst) || thirst < 0 || thirst > 100) return res.status(400).json({ error: 'bad_thirst' });

    if (!Array.isArray(player.bag) || player.bag.length > BAG_CAPACITY) {
      return res.status(400).json({ error: 'bad_bag' });
    }
    for (const it of player.bag) {
      if (!it || typeof it !== 'object') return res.status(400).json({ error: 'bad_bag_item' });
      if (typeof it.name !== 'string' || it.name.length > 64) return res.status(400).json({ error: 'bad_bag_item_name' });
      if (typeof it.type !== 'string' || it.type.length > 16) return res.status(400).json({ error: 'bad_bag_item_type' });
    }

    const skills = player.skills || {};
    const search = Number(skills.search);
    const orient = Number(skills.orient);
    if (!Number.isFinite(search) || search < 1 || search > 10) return res.status(400).json({ error: 'bad_skill_search' });
    if (!Number.isFinite(orient) || orient < 1 || orient > 10) return res.status(400).json({ error: 'bad_skill_orient' });
    const tp = Number(player.talentPoints);
    if (!Number.isFinite(tp) || tp < 0 || tp > 100) return res.status(400).json({ error: 'bad_talentPoints' });

    const eq = player.equipment || {};
    for (const key of Object.keys(eq)) {
      if (!ALLOWED_SLOTS.has(key)) {
        return res.status(400).json({ error: 'bad_equip_slot' });
      }
    }
    for (const slot of ['weapon', 'armor', 'device']) {
      const item = eq[slot];
      if (item == null) continue;
      if (typeof item !== 'object' || Array.isArray(item)) {
        return res.status(400).json({ error: `bad_equip_${slot}` });
      }
      const canon = CANON_EQ.get(item.name);
      if (!canon) return res.status(400).json({ error: `bad_equip_${slot}_name` });
      if (canon.slot !== slot) return res.status(400).json({ error: `equip_slot_mismatch_${slot}` });
      if (Number(item.val) !== canon.val) return res.status(400).json({ error: `bad_equip_${slot}_val` });
      if (item.slot !== slot) return res.status(400).json({ error: `equip_item_slot_${slot}` });
    }

    const derived = recalcDerivedStats(player);
    if (Math.abs(derived.atk - atk) > 0.01) {
      return res.status(400).json({ error: 'atk_mismatch' });
    }
    if (Math.abs(derived.maxHp - maxHp) > 0.01) {
      return res.status(400).json({ error: 'maxHp_mismatch' });
    }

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

    pushStatsToActiveSessions(req.user.id, derived.atk, derived.maxHp);

    res.json({ ok: true, atk: derived.atk, maxHp: derived.maxHp });
  } catch (e) {
    console.error('[player:put]', e);
    res.status(500).json({ error: 'server_error' });
  }
};

const playerActionHandler = async (req, res) => {
  try {
    const d = req.body || {};
    const action = String(d.action || '');

    const r = await db.execute({
      sql: 'SELECT data FROM players WHERE user_id = ?',
      args: [req.user.id]
    });
    let player = {};
    if (r.rows.length > 0) {
      try { player = JSON.parse(r.rows[0].data) || {}; } catch (_) { player = {}; }
    } else {
      player = createDefaultPlayer(req.user.display_name, 'Свободные');
    }
    if (!Array.isArray(player.bag)) player.bag = [];
    if (!player.equipment || typeof player.equipment !== 'object') {
      player.equipment = { weapon: null, armor: null, device: null };
    }

    const derived = recalcDerivedStats(player);
    player.atk = derived.atk;
    player.maxHp = derived.maxHp;
    if (!Number.isFinite(Number(player.hp))) player.hp = player.maxHp;
    player.hp = Math.min(Math.max(0, Number(player.hp)), player.maxHp);

    let msg = '';
    let ok = false;

    if (action === 'use-item') {
      const idx = Number(d.index);
      const item = player.bag[idx];
      if (!item) { return res.status(400).json({ error: 'no_item' }); }

      if (item.type === 'equip' && item.slot) {
        const slotKey = item.slot;
        const current = player.equipment[slotKey];
        player.bag.splice(idx, 1);
        if (current) player.bag.push(current);
        player.equipment[slotKey] = item;
        msg = 'Надел «' + item.name + '».';
        ok = true;
      } else if (item.type === 'heal') {
        if (player.hp >= player.maxHp) {
          return res.status(400).json({ error: 'hp_full' });
        }
        const before = player.hp;
        player.hp = Math.min(player.maxHp, player.hp + (Number(item.val) || 0));
        player.bag.splice(idx, 1);
        msg = 'Использовал ' + item.name + ' (+' + (player.hp - before) + ' HP).';
        ok = true;
      } else if (item.type === 'money') {
        player.money = (Number(player.money) || 0) + (Number(item.val) || 0);
        player.bag.splice(idx, 1);
        msg = 'Обналичил ' + item.name + ' (+' + item.val + ' ◈).';
        ok = true;
      } else if (item.type === 'atk') {
        player.bonusAtk = (Number(player.bonusAtk) || 0) + (Number(item.val) || 0);
        player.bag.splice(idx, 1);
        msg = 'Усилил оружие: ' + item.name + ' (+' + item.val + ').';
        ok = true;
      } else if (item.type === 'food') {
        if ((Number(player.hunger) || 0) >= 100) {
          return res.status(400).json({ error: 'hunger_full' });
        }
        const before = Number(player.hunger) || 0;
        player.hunger = Math.min(100, before + (Number(item.val) || 0));
        player.bag.splice(idx, 1);
        msg = 'Съел ' + item.name + ' (+' + Math.round(player.hunger - before) + ' голода).';
        ok = true;
      } else if (item.type === 'water') {
        if ((Number(player.thirst) || 0) >= 100) {
          return res.status(400).json({ error: 'thirst_full' });
        }
        const before = Number(player.thirst) || 0;
        player.thirst = Math.min(100, before + (Number(item.val) || 0));
        player.bag.splice(idx, 1);
        msg = 'Выпил ' + item.name + ' (+' + Math.round(player.thirst - before) + ' жажды).';
        ok = true;
      } else if (item.type === 'energy') {
        if ((Number(player.energy) || 0) >= 100) {
          return res.status(400).json({ error: 'energy_full' });
        }
        const before = Number(player.energy) || 0;
        player.energy = Math.min(100, before + (Number(item.val) || 0));
        player.bag.splice(idx, 1);
        msg = 'Использовал ' + item.name + ' (+' + Math.round(player.energy - before) + ' энергии).';
        ok = true;
      } else if (item.type === 'ration') {
        const h0 = Number(player.hunger) || 0;
        const t0 = Number(player.thirst) || 0;
        if (h0 >= 100 && t0 >= 100) {
          return res.status(400).json({ error: 'full' });
        }
        player.hunger = Math.min(100, h0 + 50);
        player.thirst = Math.min(100, t0 + 30);
        player.bag.splice(idx, 1);
        msg = 'Съел ' + item.name + ' (+50 голода, +30 жажды).';
        ok = true;
      } else {
        return res.status(400).json({ error: 'unknown_item_type' });
      }
    } else if (action === 'unequip') {
      const slot = String(d.slot || '');
      if (!ALLOWED_SLOTS.has(slot)) return res.status(400).json({ error: 'bad_slot' });
      const item = player.equipment[slot];
      if (!item) return res.status(400).json({ error: 'no_item' });
      if (player.bag.length >= BAG_CAPACITY) return res.status(400).json({ error: 'bag_full' });
      player.equipment[slot] = null;
      player.bag.push(item);
      msg = 'Снял «' + item.name + '».';
      ok = true;
    } else if (action === 'drop-item') {
      const idx = Number(d.index);
      const item = player.bag[idx];
      if (!item) return res.status(400).json({ error: 'no_item' });
      player.bag.splice(idx, 1);
      msg = 'Выбросил ' + item.name + '.';
      ok = true;
    } else {
      return res.status(400).json({ error: 'unknown_action' });
    }

    if (!ok) return res.status(400).json({ error: 'action_failed' });

    const derived2 = recalcDerivedStats(player);
    player.atk = derived2.atk;
    player.maxHp = derived2.maxHp;
    if (player.hp > player.maxHp) player.hp = player.maxHp;
    player.savedAt = Date.now();

    await db.execute({
      sql: `INSERT INTO players (user_id, data, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      args: [req.user.id, JSON.stringify(player), Date.now()]
    });

    pushFullStateToActiveSessions(req.user.id, player);

    res.json({ ok: true, message: msg, player });
  } catch (e) {
    console.error('[player-action]', e);
    res.status(500).json({ error: 'server_error' });
  }
};

function makeAuthRouter() {
  const router = express.Router();

  router.post('/api/register', async (req, res) => {
    try {
      const { email, password, displayName, faction } = req.body || {};
      const em = String(email || '').trim().toLowerCase();
      if (!em || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em))
        return res.status(400).json({ error: 'bad_email' });
      if (!password || String(password).length < 8)
        return res.status(400).json({ error: 'weak_password' });
      const name = String(displayName || em.split('@')[0]).trim().slice(0, 32) || 'Игрок';
      const fac = ['Свободные', 'Контур', 'Искры', 'Тень'].includes(String(faction))
        ? String(faction) : 'Свободные';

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

      // Создаём игрока сразу при регистрации
      const player = createDefaultPlayer(name, fac);
      await db.execute({
        sql: `INSERT INTO players (user_id, data, updated_at) VALUES (?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
        args: [userId, JSON.stringify(player), Date.now()]
      });

      const token = await createSession(userId);
      res.cookie(COOKIE_NAME, token, COOKIE_OPTS);
      res.json({ id: userId, email: em, displayName: name, player });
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
      if (r.rows.length === 0) {
        const player = createDefaultPlayer(req.user.display_name, 'Свободные');
        await db.execute({
          sql: `INSERT INTO players (user_id, data, updated_at) VALUES (?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
          args: [req.user.id, JSON.stringify(player), Date.now()]
        });
        return res.json({ player });
      }
      let parsed = null;
      try { parsed = JSON.parse(r.rows[0].data); } catch (_) {}
      res.json({ player: parsed });
    } catch (e) {
      console.error('[player:get]', e);
      res.status(500).json({ error: 'server_error' });
    }
  });

  router.put('/api/player', requireSession, savePlayerHandler);
  router.post('/api/player', requireSession, savePlayerHandler);
  router.post('/api/player-action', requireSession, playerActionHandler);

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

setInterval(async () => {
  try {
    await db.execute({ sql: 'DELETE FROM sessions WHERE expires_at < ?', args: [Date.now()] });
  } catch (e) {
    console.error('[sessions cleanup]', e && e.message);
  }
}, 3600 * 1000);

module.exports = { makeAuthRouter, requireSession, getUserBySession, COOKIE_NAME, GAME_JWT_SECRET };