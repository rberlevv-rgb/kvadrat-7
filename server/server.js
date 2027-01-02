'use strict';

const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const path = require('path');
const { makeAuthRouter, GAME_JWT_SECRET } = require('./auth.routes');
const { initDb, db } = require('./db');

const PORT = process.env.PORT || 8080;
const IS_PROD = process.env.NODE_ENV === 'production';

const WEATHER_LAT = 55.7558;
const WEATHER_LON = 37.6173;
const WEATHER_INTERVAL_MS = 10 * 60 * 1000;
let currentWeather = {
  weather: 'clear', code: 0, intensity: 0, windSpeed: 0, windDir: 0,
  cloudCover: 0, visibility: 10000, updatedAt: 0
};

const rateLimit = require('express-rate-limit');

const app = express();
app.set('trust proxy', 1);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20,
  standardHeaders: true, legacyHeaders: false,
  message: { error: 'rate_limited' }
});

app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'"
  );
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    console.log(`[http] ${req.method} ${req.path} ${res.statusCode} ${Date.now() - t0}ms`);
  });
  next();
});

app.use('/api', express.json({ limit: '64kb' }));
app.use(cookieParser());

app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
    return res.status(400).json({ error: 'bad_json' });
  }
  next(err);
});

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use((req, res, next) => {
  const blocked = [
    '/server.js', '/auth.routes.js', '/db.js',
    '/package.json', '/package-lock.json',
    '/.env', '/node_modules',
    '/.git', '/backup'
  ];
  if (blocked.some((b) => req.path === b || req.path.startsWith(b + '/'))) {
    return res.status(404).end();
  }
  next();
});

app.use('/api/login', authLimiter);
app.use('/api/register', authLimiter);
app.use('/api/captcha', authLimiter);
app.use(makeAuthRouter());
app.use(express.static(path.join(__dirname, '..'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Vary', 'Cookie');
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'not_found' });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

console.log('[db] URL set:', Boolean(process.env.TURSO_DATABASE_URL));
console.log('[db] Token set:', Boolean(process.env.TURSO_AUTH_TOKEN));
console.log('[jwt] Secret set:', Boolean(process.env.GAME_JWT_SECRET));

initDb()
  .then(() => {
    console.log('[db] Turso tables ready');
    server.listen(PORT, () => console.log(`[server] listening on ${PORT}`));
  })
  .catch((e) => {
    console.error('[db] init failed:', e && e.message ? e.message : e);
    process.exit(1);
  });

server.on('error', (e) => {
  console.error('[http]', e && e.message ? e.message : e);
  process.exit(1);
});

const players = new Map();
global.__KV7_WS_PLAYERS__ = players;

process.on('SIGTERM', () => {
  console.log('[shutdown] SIGTERM');
  for (const [, p] of players) {
    try { p.ws.close(1001, 'server_shutdown'); } catch (_) {}
  }
  try { wss.close(); } catch (_) {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
});

const MAP_SIZE = 100;
const SPAWN_INTERVAL_MS = 30000;
const BAG_CAPACITY = 12;
const BAG_ITEM_PENALTY_MS = 150;
const BASE_ATK = 15;
const BASE_MAX_HP = 100;
const SEARCH_DURATION_DEFAULT = 2500;

const BIOME_TERRAIN = {
  field: 1900, forest: 2500, settlement: 1800, industrial: 2300,
  bunker: 2600, quarry: 3200, swamp: 3600,
  road: 1300, base: 1500
};

const SEARCH_BASE_BY_GROUP = {
  road: 1800, base: 2000, field: 2200, quarry: 2800,
  forest: 3200, settlement: 3500, swamp: 3800, industrial: 4000, bunker: 4400
};

let nextId = 1;
function makeId() {
  return `p${nextId++}_${crypto.randomBytes(3).toString('hex')}`;
}
function cellKey(x, y) { return `${x},${y}`; }

const cells = new Map();
function getCellRecord(x, y) {
  const key = cellKey(x, y);
  if (!cells.has(key)) {
    cells.set(key, { lastSpawn: 0, loot: null, monster: null, searchedBy: new Set() });
  }
  return cells.get(key);
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch (_) {}
  }
}

function broadcast(obj, excludeId) {
  const msg = JSON.stringify(obj);
  for (const [pid, p] of players) {
    if (pid !== excludeId && p.ws.readyState === 1) {
      try { p.ws.send(msg); } catch (_) {}
    }
  }
}
function broadcastAll(obj) { broadcast(obj, null); }

function mapWmoToGame(code, precip) {
  if (code === 0) return { weather: 'clear', intensity: 0 };
  if (code <= 3) return { weather: 'clear', intensity: 0.1 };
  if (code === 45 || code === 48) return { weather: 'fog', intensity: 0.8 };
  if (code >= 51 && code <= 57) return { weather: 'rain', intensity: 0.3 };
  if (code >= 61 && code <= 67) return { weather: 'rain', intensity: Math.min(1, 0.5 + (precip || 0) / 10) };
  if (code >= 71 && code <= 77) return { weather: 'snow', intensity: Math.min(1, 0.4 + (precip || 0) / 10) };
  if (code >= 80 && code <= 82) return { weather: 'rain', intensity: Math.min(1, 0.6 + (precip || 0) / 10) };
  if (code === 85 || code === 86) return { weather: 'snow', intensity: 0.7 };
  if (code >= 95 && code <= 99) return { weather: 'thunder', intensity: 1 };
  return { weather: 'clear', intensity: 0 };
}

async function fetchRealWeather() {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${WEATHER_LAT}&longitude=${WEATHER_LON}` +
      `&current=temperature_2m,weather_code,cloud_cover,precipitation,wind_speed_10m,wind_direction_10m,visibility&timezone=auto`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('http ' + res.status);
    const data = await res.json();
    const cur = data && data.current;
    if (!cur) throw new Error('no current');
    const mapped = mapWmoToGame(Number(cur.weather_code) || 0, Number(cur.precipitation) || 0);
    currentWeather = {
      weather: mapped.weather,
      code: Number(cur.weather_code) || 0,
      intensity: mapped.intensity,
      windSpeed: Number(cur.wind_speed_10m) || 0,
      windDir: Number(cur.wind_direction_10m) || 0,
      cloudCover: Number(cur.cloud_cover) || 0,
      visibility: Number(cur.visibility) || 10000,
      updatedAt: Date.now()
    };
    console.log('[weather]', currentWeather.weather, 'code', currentWeather.code, 'int', currentWeather.intensity.toFixed(2));
  } catch (e) {
    console.warn('[weather] fetch failed:', e && e.message ? e.message : e);
  }
}
function broadcastWeather() { broadcastAll({ type: 'weather', ...currentWeather }); }

function isAdjacentOrSame(nx, ny, cx, cy) {
  return Math.abs(nx - cx) + Math.abs(ny - cy) <= 1;
}

const MONSTERS = [
  { name: 'Гончая Сдвига', hp: 38, atk: 12, reward: 12 },
  { name: 'Падальщик', hp: 54, atk: 15, reward: 18 },
  { name: 'Бронированный вепрь', hp: 72, atk: 19, reward: 26 },
  { name: 'Прыгун', hp: 88, atk: 24, reward: 36 }
];

const EQUIP_DROPS = [
  { name: 'Обрез БМ-16', desc: 'Оружие (+5 к урону)', type: 'equip', slot: 'weapon', val: 5, rare: false },
  { name: 'АКС-74У', desc: 'Оружие (+10 к урону)', type: 'equip', slot: 'weapon', val: 10, rare: true },
  { name: 'Плащ рейдера', desc: 'Броня (+20 макс. HP)', type: 'equip', slot: 'armor', val: 20, rare: false },
  { name: 'Комбинезон «Заря»', desc: 'Броня (+40 макс. HP)', type: 'equip', slot: 'armor', val: 40, rare: true },
  { name: 'Детектор «Отклик»', desc: 'Прибор (-10% осмотра)', type: 'equip', slot: 'device', effect: 'searchSpeed', val: 10, rare: false },
  { name: 'Компас Сдвига', desc: 'Прибор (-10% перехода)', type: 'equip', slot: 'device', effect: 'moveSpeed', val: 10, rare: true }
];

const LOOT_BY_GROUP = {
  nature: [
    { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
    { name: 'Целебный сбор', desc: '+30 HP', type: 'heal', val: 30, rare: false },
    { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
    { name: 'Консервы', desc: '+30 голода', type: 'food', val: 30, rare: false },
    { name: 'Вода', desc: '+40 жажды', type: 'water', val: 40, rare: false },
    { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
    { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true }
  ],
  urban: [
    { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
    { name: 'Аптечка', desc: '+45 HP', type: 'heal', val: 45, rare: false },
    { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
    { name: 'Консервы', desc: '+30 голода', type: 'food', val: 30, rare: false },
    { name: 'Вода', desc: '+40 жажды', type: 'water', val: 40, rare: false },
    { name: 'Энергетик', desc: '+25 энергии', type: 'energy', val: 25, rare: false },
    { name: 'Старые жетоны', desc: 'обналичить +35 ◈', type: 'money', val: 35, rare: false },
    { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true }
  ],
  highRisk: [
    { name: 'Армейская аптечка', desc: '+60 HP', type: 'heal', val: 60, rare: false },
    { name: 'Бронебойные 5.45', desc: '+3 к урону', type: 'atk', val: 3, rare: false },
    { name: 'Энергетик', desc: '+25 энергии', type: 'energy', val: 25, rare: false },
    { name: 'Армейский паёк', desc: '+50 голода, +30 жажды', type: 'ration', val: 50, rare: true },
    { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
    { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true },
    { name: 'Контейнер Сдвига', desc: 'обналичить +120 ◈', type: 'money', val: 120, rare: true }
  ],
  road: [
    { name: 'Автоаптечка', desc: '+35 HP', type: 'heal', val: 35, rare: false },
    { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
    { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
    { name: 'Вода', desc: '+40 жажды', type: 'water', val: 40, rare: false },
    { name: 'Консервы', desc: '+30 голода', type: 'food', val: 30, rare: false },
    { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true }
  ]
};

function getSectorGroup(mx, my) {
  if (mx <= 3 && my <= 3) return 'base';
  const r = (Math.abs(mx * 7 + my * 13) % 10);
  if (r < 2) return 'field';
  if (r < 4) return 'forest';
  if (r < 5) return 'settlement';
  if (r < 7) return 'industrial';
  if (r < 8) return 'bunker';
  if (r < 9) return 'quarry';
  return 'swamp';
}

function computeMoveDuration(p, toX, toY) {
  const group = getSectorGroup(toX, toY);
  const baseMs = BIOME_TERRAIN[group] ?? 1900;
  const eq = p.equipment || {};
  const dev = eq.device;
  const moveMult = (dev && dev.effect === 'moveSpeed')
    ? Math.max(0.7, 1 - (Number(dev.val) || 0) / 100)
    : 1;
  const terrainMs = Math.max(800, Math.round((baseMs * moveMult) / 50) * 50);
  const bagCount = Math.max(0, Math.min(BAG_CAPACITY, Number(p.bagLen) || 0));
  const bagMs = bagCount * BAG_ITEM_PENALTY_MS;
  return { terrainMs, bagMs, totalMs: terrainMs + bagMs };
}

function computeSearchDuration(p, group) {
  const baseMs = SEARCH_BASE_BY_GROUP[group] ?? SEARCH_DURATION_DEFAULT;
  const skills = p.skills || {};
  const searchLvl = Math.max(1, Math.min(10, Number(skills.search) || 1));
  const orientLvl = Math.max(1, Math.min(10, Number(skills.orient) || 1));
  const searchMult = Math.max(0.55, 1 - (searchLvl - 1) * 0.05);
  const orientMult = Math.max(0.64, 1 - (orientLvl - 1) * 0.04);
  let talentMult = 1;
  const nature = new Set(['forest', 'field', 'swamp', 'quarry']);
  const urban = new Set(['settlement', 'industrial', 'bunker', 'base']);
  const talents = p.talents || {};
  if (talents.pathfinder && nature.has(group)) talentMult *= 0.8;
  if (talents.scavenger && urban.has(group)) talentMult *= 0.8;
  if (talents.keenEye) talentMult *= 0.85;
  const eq = p.equipment || {};
  const dev = eq.device;
  if (dev && dev.effect === 'searchSpeed') {
    talentMult *= Math.max(0.7, 1 - (Number(dev.val) || 0) / 100);
  }
  const totalMs = Math.max(900, Math.round((baseMs * searchMult * orientMult * talentMult) / 100) * 100);
  return totalMs;
}

function rollSectorLoot(group) {
  const equipChance = 0.22;
  if (Math.random() < equipChance) {
    return { ...EQUIP_DROPS[Math.floor(Math.random() * EQUIP_DROPS.length)] };
  }
  let pool = LOOT_BY_GROUP.road;
  if (group === 'forest' || group === 'field' || group === 'swamp') pool = LOOT_BY_GROUP.nature;
  else if (group === 'settlement' || group === 'base') pool = LOOT_BY_GROUP.urban;
  else if (group === 'industrial' || group === 'bunker' || group === 'quarry') pool = LOOT_BY_GROUP.highRisk;
  return { ...pool[Math.floor(Math.random() * pool.length)] };
}

function performSectorLootGeneration(cx, cy) {
  const cell = getCellRecord(cx, cy);
  const group = getSectorGroup(cx, cy);
  cell.lastSpawn = Date.now();
  if (!cell.loot) cell.loot = rollSectorLoot(group);
  if (group !== 'base' && !cell.monster && Math.random() < 0.35) {
    const tpl = MONSTERS[Math.floor(Math.random() * MONSTERS.length)];
    cell.monster = { ...tpl, maxHp: tpl.hp };
  }
  return cell;
}

async function loadPlayerDataForUserId(userId) {
  try {
    const r = await db.execute({
      sql: 'SELECT data FROM players WHERE user_id = ?',
      args: [userId]
    });
    if (r.rows.length === 0) return null;
    const data = r.rows[0].data;
    if (!data) return null;
    return JSON.parse(data);
  } catch (_) { return null; }
}

async function savePlayerDataForUserId(userId, data) {
  try {
    if (!userId || !data) return;
    const str = JSON.stringify(data);
    if (str.length > 20000) return;
    await db.execute({
      sql: `INSERT INTO players (user_id, data, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      args: [userId, str, Date.now()]
    });
  } catch (e) { console.error('[savePlayer]', e && e.message); }
}

function allowed(p, type, ms = 200) {
  if (!p.lastMsg) p.lastMsg = {};
  const now = Date.now();
  if (now - (p.lastMsg[type] || 0) < ms) return false;
  p.lastMsg[type] = now;
  return true;
}

function buildPlayerSnapshot(p) {
  return {
    username: p.username,
    faction: p.faction || 'Свободные',
    hp: p.hp,
    maxHp: p.maxHp,
    atk: p.atk,
    bonusAtk: p.bonusAtk || 0,
    money: p.money || 0,
    energy: p.energy,
    hunger: p.hunger,
    thirst: p.thirst,
    lastVitalAt: p.lastVitalAt,
    x: p.x,
    y: p.y,
    bag: p.bag || [],
    equipment: p.equipment || { weapon: null, armor: null, device: null },
    skills: p.skills || { search: 1, searchXp: 0, orient: 1, orientXp: 0 },
    talents: p.talents || { pathfinder: false, scavenger: false, keenEye: false },
    talentPoints: p.talentPoints || 1,
    pendingMove: p.pendingMove,
    pendingSearch: p.pendingSearch,
    savedAt: Date.now()
  };
}

function sendCellUpdatedFlags(cx, cy, cell) {
  broadcastAll({
    type: 'cell-updated',
    key: cellKey(cx, cy),
    lastSpawn: cell.lastSpawn,
    hasLoot: Boolean(cell.loot),
    hasMonster: Boolean(cell.monster)
  });
}

function revealCellToPlayer(p, cx, cy, cell) {
  send(p.ws, {
    type: 'cell-revealed',
    key: cellKey(cx, cy),
    lastSpawn: cell.lastSpawn,
    loot: cell.loot || null,
    monster: cell.monster || null
  });
}

wss.on('connection', (ws, req) => {
  const id = makeId();
  const player = {
    id, ws,
    name: 'Гость',
    username: null,
    userId: null,
    authed: false,
    x: 0, y: 0,
    atk: BASE_ATK,
    maxHp: BASE_MAX_HP,
    hp: BASE_MAX_HP,
    energy: 100,
    hunger: 100,
    thirst: 100,
    lastVitalAt: Date.now(),
    money: 0,
    faction: 'Свободные',
    bag: [],
    equipment: { weapon: null, armor: null, device: null },
    skills: { search: 1, searchXp: 0, orient: 1, orientXp: 0 },
    talents: { pathfinder: false, scavenger: false, keenEye: false },
    talentPoints: 1,
    bonusAtk: 0,
    bagLen: 0,
    pendingMove: null,
    pendingSearch: null,
    lastMsg: {},
    connectedAt: Date.now()
  };
  players.set(id, player);

  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  const authTimeout = setTimeout(() => {
    if (!player.authed) {
      try { ws.close(4001, 'auth_timeout'); } catch (_) {}
    }
  }, 10000);

  console.log(`[+] ${id} подключился (ожидает auth). Всего: ${players.size}`);

  ws.on('message', async (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch (_) { return; }
    if (!msg || typeof msg !== 'object') return;

    const p = players.get(id);
    if (!p) return;

    if (!p.authed && msg.type !== 'auth') {
      send(ws, { type: 'auth-error', reason: 'auth_required' });
      return;
    }

    switch (msg.type) {
      case 'auth': {
        const ticket = String(msg.ticket || '');
        if (!ticket) { send(ws, { type: 'auth-error', reason: 'no-ticket' }); return; }
        try {
          const payload = jwt.verify(ticket, GAME_JWT_SECRET);
          const userId = Number(payload.sub);
          if (!Number.isFinite(userId)) { send(ws, { type: 'auth-error', reason: 'bad-sub' }); return; }

          const u = await db.execute({
            sql: 'SELECT id, display_name FROM users WHERE id = ?',
            args: [userId]
          });
          if (u.rows.length === 0) { send(ws, { type: 'auth-error', reason: 'user_not_found' }); return; }

          const user = u.rows[0];
          p.userId = userId;
          p.username = user.display_name;
          p.name = user.display_name;
          p.authed = true;
          clearTimeout(authTimeout);

          if (Number.isFinite(Number(msg.x))) p.x = Number(msg.x);
          if (Number.isFinite(Number(msg.y))) p.y = Number(msg.y);

          const fresh = await loadPlayerDataForUserId(userId);
          if (fresh && typeof fresh === 'object') {
            if (Number.isFinite(Number(fresh.hp))) p.hp = Math.max(0, Math.min(500, Number(fresh.hp)));
            if (Number.isFinite(Number(fresh.maxHp))) p.maxHp = Math.max(20, Math.min(500, Number(fresh.maxHp)));
            if (Number.isFinite(Number(fresh.atk))) p.atk = Math.max(1, Math.min(100, Number(fresh.atk)));
            if (Number.isFinite(Number(fresh.bonusAtk))) p.bonusAtk = Math.max(0, Number(fresh.bonusAtk));
            if (Number.isFinite(Number(fresh.money))) p.money = Math.max(0, Number(fresh.money));
            if (Number.isFinite(Number(fresh.energy))) p.energy = Math.max(0, Math.min(100, Number(fresh.energy)));
            if (Number.isFinite(Number(fresh.hunger))) p.hunger = Math.max(0, Math.min(100, Number(fresh.hunger)));
            if (Number.isFinite(Number(fresh.thirst))) p.thirst = Math.max(0, Math.min(100, Number(fresh.thirst)));
            if (Number.isFinite(Number(fresh.x))) p.x = Math.max(0, Math.min(MAP_SIZE - 1, Number(fresh.x)));
            if (Number.isFinite(Number(fresh.y))) p.y = Math.max(0, Math.min(MAP_SIZE - 1, Number(fresh.y)));
            if (fresh.faction) p.faction = fresh.faction;
            if (Array.isArray(fresh.bag)) p.bag = fresh.bag;
            if (fresh.equipment) p.equipment = fresh.equipment;
            if (fresh.skills) p.skills = fresh.skills;
            if (fresh.talents) p.talents = fresh.talents;
            if (Number.isFinite(Number(fresh.talentPoints))) p.talentPoints = Number(fresh.talentPoints);
            p.bagLen = Array.isArray(fresh.bag) ? fresh.bag.length : 0;
            p.lastVitalAt = Date.now();
          }

          send(ws, { type: 'auth-ok', id });

          send(ws, {
            type: 'vitals',
            energy: p.energy,
            hunger: p.hunger,
            thirst: p.thirst
          });

          send(ws, { type: 'weather', ...currentWeather });

          send(ws, {
            type: 'welcome',
            id,
            players: Array.from(players.values())
              .filter((pl) => pl.authed)
              .map((pl) => ({
                id: pl.id, name: pl.name, x: pl.x, y: pl.y,
                pendingMove: pl.pendingMove,
                pendingSearch: pl.pendingSearch
              })),
            cells: Array.from(cells.entries()).map(([key, c]) => ({
              key,
              lastSpawn: c.lastSpawn,
              hasLoot: Boolean(c.loot),
              hasMonster: Boolean(c.monster)
            }))
          });
          broadcast({ type: 'player-joined', id, name: p.name, x: p.x, y: p.y }, id);
        } catch (e) {
          send(ws, { type: 'auth-error', reason: 'bad-ticket' });
          try { ws.close(4003, 'bad_ticket'); } catch (_) {}
        }
        break;
      }

      case 'hello': {
        if (Number.isFinite(Number(msg.x))) p.x = Number(msg.x);
        if (Number.isFinite(Number(msg.y))) p.y = Number(msg.y);
        broadcast({ type: 'player-moved', id, x: p.x, y: p.y, endsAt: Date.now() }, id);
        break;
      }

      case 'move-start': {
        if (!allowed(p, 'move', 200)) return;

        const toX = Number(msg.toX);
        const toY = Number(msg.toY);
        if (!Number.isFinite(toX) || !Number.isFinite(toY)) return;
        if (Math.abs(toX - p.x) + Math.abs(toY - p.y) > 1) {
          send(ws, { type: 'move-rejected', reason: 'not-adjacent' });
          return;
        }
        if (toX === p.x && toY === p.y) {
          send(ws, { type: 'move-rejected', reason: 'same-cell' });
          return;
        }

        if (p.pendingMove) { send(ws, { type: 'move-rejected', reason: 'busy' }); return; }
        if (p.pendingSearch) { send(ws, { type: 'move-rejected', reason: 'searching' }); return; }

        const energyCost = 5 + Math.floor(Math.random() * 4);
        if ((Number(p.energy) || 0) < energyCost) {
          send(ws, { type: 'move-rejected', reason: 'no-energy' });
          return;
        }
        p.energy = Math.max(0, (Number(p.energy) || 0) - energyCost);

        send(ws, { type: 'vitals', energy: p.energy, hunger: p.hunger, thirst: p.thirst });

        const bagLen = Array.isArray(p.bag) ? p.bag.length : 0;
        p.bagLen = bagLen;

        const now = Date.now();
        const duration = computeMoveDuration(p, toX, toY);
        const endsAt = now + duration.totalMs;

        p.pendingMove = { toX, toY, endsAt };

        broadcastAll({
          type: 'player-moved',
          id, x: toX, y: toY, endsAt,
          fromX: p.x, fromY: p.y,
          durationMs: duration.totalMs
        });

        setTimeout(async () => {
          if (!players.has(id)) return;
          const cur = players.get(id);
          if (!cur.pendingMove || cur.pendingMove.endsAt !== endsAt) return;
          cur.x = toX;
          cur.y = toY;
          cur.pendingMove = null;
          broadcastAll({ type: 'player-move-complete', id, x: toX, y: toY });
          await savePlayerDataForUserId(cur.userId, buildPlayerSnapshot(cur));
        }, duration.totalMs + 20);
        break;
      }

      case 'respawn': {
        const fresh = await loadPlayerDataForUserId(p.userId);
        if (fresh && Number(fresh.hp) > 0) {
          send(ws, { type: 'action-rejected', reason: 'not-dead' });
          return;
        }
        p.x = 0; p.y = 0;
        p.pendingMove = null;
        p.pendingSearch = null;
        p.energy = 100;
        p.hunger = 100;
        p.thirst = 100;
        p.hp = p.maxHp;
        p.lastVitalAt = Date.now();
        broadcast({ type: 'player-moved', id, x: 0, y: 0, endsAt: Date.now() }, id);
        await savePlayerDataForUserId(p.userId, buildPlayerSnapshot(p));
        break;
      }

      case 'move': {
        if (!allowed(p, 'move-fallback', 300)) return;
        const nx = Number(msg.x);
        const ny = Number(msg.y);
        if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
        if (!isAdjacentOrSame(nx, ny, p.x, p.y)) return;
        if (p.pendingMove) return;
        p.x = nx; p.y = ny;
        broadcast({ type: 'player-moved', id, x: nx, y: ny, endsAt: Date.now() }, id);
        await savePlayerDataForUserId(p.userId, buildPlayerSnapshot(p));
        break;
      }

      case 'search-start': {
        if (!allowed(p, 'search', 200)) return;

        const sx = Number(msg.x);
        const sy = Number(msg.y);
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) return;
        if (p.pendingSearch) { send(ws, { type: 'search-rejected', reason: 'busy' }); return; }
        if (p.pendingMove) { send(ws, { type: 'search-rejected', reason: 'moving' }); return; }
        if (sx !== p.x || sy !== p.y) {
          send(ws, { type: 'search-rejected', reason: 'wrong-cell' }); return;
        }
        const cell = getCellRecord(sx, sy);
        if (Date.now() - (cell.lastSpawn || 0) < SPAWN_INTERVAL_MS) {
          send(ws, { type: 'search-rejected', reason: 'cooldown' }); return;
        }

        const energyCost = 3;
        if ((Number(p.energy) || 0) < energyCost) {
          send(ws, { type: 'search-rejected', reason: 'no-energy' });
          return;
        }
        p.energy = Math.max(0, (Number(p.energy) || 0) - energyCost);

        send(ws, { type: 'vitals', energy: p.energy, hunger: p.hunger, thirst: p.thirst });

        const now = Date.now();
        const group = getSectorGroup(sx, sy);
        const totalMs = computeSearchDuration(p, group);
        const endsAt = now + totalMs;
        p.pendingSearch = { x: sx, y: sy, endsAt };

        broadcastAll({ type: 'player-search-started', id, x: sx, y: sy, endsAt, durationMs: totalMs });

        setTimeout(async () => {
          if (!players.has(id)) return;
          const cur = players.get(id);
          if (!cur.pendingSearch || cur.pendingSearch.endsAt !== endsAt) return;

          cur.pendingSearch = null;
          const updatedCell = performSectorLootGeneration(sx, sy);
          updatedCell.searchedBy.add(id);

          sendCellUpdatedFlags(sx, sy, updatedCell);
          revealCellToPlayer(cur, sx, sy, updatedCell);

          broadcastAll({ type: 'player-search-complete', id, x: sx, y: sy });
          await savePlayerDataForUserId(cur.userId, buildPlayerSnapshot(cur));
        }, totalMs + 20);
        break;
      }

      case 'cell-take-loot': {
        if (!allowed(p, 'take', 150)) return;
        const cx = Number(msg.x);
        const cy = Number(msg.y);
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
        if (p.x !== cx || p.y !== cy) {
          send(ws, { type: 'action-rejected', reason: 'not-on-cell' });
          return;
        }
        if (p.pendingMove || p.pendingSearch) {
          send(ws, { type: 'action-rejected', reason: 'busy' });
          return;
        }
        if (p.bag.length >= BAG_CAPACITY) {
          send(ws, { type: 'action-rejected', reason: 'bag-full' });
          return;
        }

        const cell = getCellRecord(cx, cy);
        if (!cell.loot) {
          send(ws, { type: 'action-rejected', reason: 'no-loot' });
          return;
        }
        const item = cell.loot;
        cell.loot = null;
        p.bag.push(item);
        p.bagLen = p.bag.length;

        sendCellUpdatedFlags(cx, cy, cell);
        revealCellToPlayer(p, cx, cy, cell);
        send(ws, { type: 'loot-taken', item, x: cx, y: cy });
        await savePlayerDataForUserId(p.userId, buildPlayerSnapshot(p));
        break;
      }

      case 'cell-attack': {
        if (!allowed(p, 'attack', 100)) return;
        const cx = Number(msg.x);
        const cy = Number(msg.y);
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
        if (p.x !== cx || p.y !== cy) {
          send(ws, { type: 'action-rejected', reason: 'not-on-cell' });
          return;
        }
        if (p.pendingMove || p.pendingSearch) {
          send(ws, { type: 'action-rejected', reason: 'busy' });
          return;
        }
        const cell = getCellRecord(cx, cy);
        if (!cell.monster) {
          send(ws, { type: 'action-rejected', reason: 'no-monster' });
          return;
        }

        const atk = Math.max(1, Math.min(100, Number(p.atk) || BASE_ATK));

        cell.monster.hp -= atk;
        if (cell.monster.hp <= 0) {
          const name = cell.monster.name;
          const reward = cell.monster.reward;
          cell.monster = null;
          p.money += Number(reward) || 0;

          sendCellUpdatedFlags(cx, cy, cell);
          revealCellToPlayer(p, cx, cy, cell);
          send(ws, { type: 'monster-killed', name, reward, x: cx, y: cy });
        } else {
          const mAtk = cell.monster.atk;
          p.hp = Math.max(0, p.hp - mAtk);

          sendCellUpdatedFlags(cx, cy, cell);
          revealCellToPlayer(p, cx, cy, cell);
          send(ws, { type: 'monster-damaged', hp: cell.monster.hp, maxHp: cell.monster.maxHp, atk, monsterAtk: mAtk });
        }
        await savePlayerDataForUserId(p.userId, buildPlayerSnapshot(p));
        break;
      }

      case 'vitals-sync': {
        if (!allowed(p, 'vitals', 200)) return;
        const e = Number(msg.energy);
        const h = Number(msg.hunger);
        const t = Number(msg.thirst);
        if (Number.isFinite(e)) p.energy = Math.max(0, Math.min(100, e));
        if (Number.isFinite(h)) p.hunger = Math.max(0, Math.min(100, h));
        if (Number.isFinite(t)) p.thirst = Math.max(0, Math.min(100, t));
        p.lastVitalAt = Date.now();
        break;
      }

      case 'radio': {
        if (!allowed(p, 'radio', 500)) return;
        const raw = String(msg.text || '');
        const text = Array.from(raw).slice(0, 200).join('');
        const from = String(p.name || 'Гость').slice(0, 32);
        if (!text.trim()) return;
        broadcastAll({ type: 'radio', from, text, ts: Date.now() });
        break;
      }

      case 'ping': {
        send(ws, { type: 'pong', ts: Date.now() });
        break;
      }

      case 'bye': {
        try { ws.close(); } catch (_) {}
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    players.delete(id);
    broadcast({ type: 'player-left', id }, id);
    console.log(`[-] ${id} отключился. Всего: ${players.size}`);
  });

  ws.on('error', (err) => {
    console.error(`[!] ${id} error:`, err.message);
  });
});

setInterval(() => {
  for (const [, p] of players) {
    if (p.ws.readyState === 1) {
      if (p.ws.isAlive === false) {
        try { p.ws.terminate(); } catch (_) {}
        continue;
      }
      p.ws.isAlive = false;
      try { p.ws.ping(); } catch (_) {}
    }
  }
}, 30000);

setInterval(() => {
  const now = Date.now();
  for (const [, p] of players) {
    if (!p.authed) continue;
    const dt = (now - (p.lastVitalAt || now)) / 1000;
    if (dt < 5) continue;
    p.lastVitalAt = now;
    p.hunger = Math.max(0, (Number(p.hunger) || 100) - dt / 30);
    p.thirst = Math.max(0, (Number(p.thirst) || 100) - dt / 25);
    if (!p.pendingMove && !p.pendingSearch) {
      p.energy = Math.min(100, (Number(p.energy) || 0) + dt);
    }
    if ((p.hunger <= 0 || p.thirst <= 0) && p.ws && p.ws.readyState === 1) {
      send(p.ws, { type: 'vitals-warning', hunger: p.hunger, thirst: p.thirst });
    }
  }
}, 5000);

fetchRealWeather().then(broadcastWeather);
setInterval(() => { fetchRealWeather().then(broadcastWeather); }, WEATHER_INTERVAL_MS);

console.log(`КВАДРАТ-7 relay server (server-authoritative) запущен на порту ${PORT}`);