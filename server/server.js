/* ============================================================
   КВАДРАТ-7 — WebSocket server (этап 7.5)
   + авторизация через game-ticket (JWT).
   ============================================================ */
'use strict';

const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { makeAuthRouter, GAME_JWT_SECRET } = require('./auth');
const { initDb, db } = require('./db');

const PORT = process.env.PORT || 8080;

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use(cookieParser());
app.use(makeAuthRouter());

const path = require('path');
app.use(express.static(path.join(__dirname, '..')));

// ⚠️ Блокируем доступ к серверным файлам (auth.js, db.js, server.js, package.json, .env, node_modules)
app.use((req, res, next) => {
  const blocked = [
    '/server.js', '/auth.js', '/db.js',
    '/package.json', '/package-lock.json',
    '/.env', '/node_modules'
  ];
  if (blocked.some((b) => req.path === b || req.path.startsWith(b + '/'))) {
    return res.status(404).end();
  }
  next();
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

const MAP_SIZE = 100;
const SPAWN_INTERVAL_MS = 30000;

const players = new Map();
const cells = new Map();
let nextId = 1;

function makeId() {
  return `p${nextId++}_${Math.random().toString(36).slice(2, 6)}`;
}

function cellKey(x, y) { return `${x},${y}`; }

function getCellRecord(x, y) {
  const key = cellKey(x, y);
  if (!cells.has(key)) {
    cells.set(key, { lastSpawn: 0, loot: null, monster: null });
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

function isAdjacentOrSame(nx, ny, cx, cy) {
  return Math.abs(nx - cx) + Math.abs(ny - cy) <= 1;
}

const MONSTERS = [
  { name: 'Гончая Сдвига', hp: 26, atk: 7, reward: 25 },
  { name: 'Падальщик', hp: 36, atk: 9, reward: 35 },
  { name: 'Бронированный вепрь', hp: 46, atk: 12, reward: 50 },
  { name: 'Прыгун', hp: 56, atk: 15, reward: 70 }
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
    { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
    { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true }
  ],
  urban: [
    { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
    { name: 'Аптечка', desc: '+45 HP', type: 'heal', val: 45, rare: false },
    { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
    { name: 'Старые жетоны', desc: 'обналичить +35 ◈', type: 'money', val: 35, rare: false },
    { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true }
  ],
  highRisk: [
    { name: 'Армейская аптечка', desc: '+60 HP', type: 'heal', val: 60, rare: false },
    { name: 'Бронебойные 5.45', desc: '+3 к урону', type: 'atk', val: 3, rare: false },
    { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
    { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true },
    { name: 'Контейнер Сдвига', desc: 'обналичить +120 ◈', type: 'money', val: 120, rare: true }
  ],
  road: [
    { name: 'Автоаптечка', desc: '+35 HP', type: 'heal', val: 35, rare: false },
    { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
    { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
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

// ⚠️ Время перехода — по расстоянию между клетками, не по абсолютным координатам
function computeMoveDuration(p, toX, toY) {
  const dist = Math.abs(toX - p.x) + Math.abs(toY - p.y);
  return Math.min(4000, 1500 + dist * 100);
}

const SEARCH_DURATION = 2500;

async function loadAtkForUserId(userId) {
  try {
    const r = await db.execute({
      sql: 'SELECT data FROM players WHERE user_id = ?',
      args: [userId]
    });
    if (r.rows.length === 0) return null;
    const data = r.rows[0].data;
    if (!data) return null;
    const parsed = JSON.parse(data);
    const atk = Number(parsed.atk);
    return Number.isFinite(atk) ? Math.max(1, Math.min(100, atk)) : null;
  } catch (_) {
    return null;
  }
}

wss.on('connection', (ws, req) => {
  const id = makeId();
  const player = {
    id,
    ws,
    name: 'Гость',
    username: null,
    userId: null,
    authed: false,
    x: 0,
    y: 0,
    atk: 15,
    pendingMove: null,
    pendingSearch: null,
    connectedAt: Date.now()
  };
  players.set(id, player);

  // ⚠️ isAlive для heartbeat (см. setInterval внизу)
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  const authTimeout = setTimeout(() => {
    if (!player.authed) {
      try { ws.close(4001, 'auth_timeout'); } catch (_) {}
    }
  }, 5000);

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

          // ⚠️ КРИТИЧНО: принимаем координаты от клиента (из player.x, player.y)
          if (Number.isFinite(Number(msg.x))) p.x = Number(msg.x);
          if (Number.isFinite(Number(msg.y))) p.y = Number(msg.y);

          const atk = await loadAtkForUserId(userId);
          if (atk != null) p.atk = atk;

          send(ws, { type: 'auth-ok', id });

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
              key, lastSpawn: c.lastSpawn, loot: c.loot, monster: c.monster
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
        const toX = Number(msg.toX);
        const toY = Number(msg.toY);
        if (!Number.isFinite(toX) || !Number.isFinite(toY)) return;

        if (p.pendingMove) { send(ws, { type: 'move-rejected', reason: 'busy' }); return; }
        if (p.pendingSearch) { send(ws, { type: 'move-rejected', reason: 'searching' }); return; }
        if (!isAdjacentOrSame(toX, toY, p.x, p.y)) {
          send(ws, { type: 'move-rejected', reason: 'not-adjacent' }); return;
        }
        if (toX === p.x && toY === p.y) {
          send(ws, { type: 'move-rejected', reason: 'same-cell' }); return;
        }

        const now = Date.now();
        const duration = computeMoveDuration(p, toX, toY);
        const endsAt = now + duration;

        p.pendingMove = { toX, toY, endsAt };

        broadcastAll({
          type: 'player-moved',
          id, x: toX, y: toY, endsAt,
          fromX: p.x, fromY: p.y
        });

        setTimeout(() => {
          if (!players.has(id)) return;
          const cur = players.get(id);
          if (!cur.pendingMove || cur.pendingMove.endsAt !== endsAt) return;
          cur.x = toX;
          cur.y = toY;
          cur.pendingMove = null;
          broadcastAll({ type: 'player-move-complete', id, x: toX, y: toY });
        }, duration + 20);
        break;
      }

      case 'respawn': {
        p.x = 0; p.y = 0;
        p.pendingMove = null;
        p.pendingSearch = null;
        broadcastAll({ type: 'player-moved', id, x: 0, y: 0, endsAt: Date.now() });
        break;
      }

      case 'move': {
        const nx = Number(msg.x);
        const ny = Number(msg.y);
        if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
        if (!isAdjacentOrSame(nx, ny, p.x, p.y)) return;
        p.x = nx;
        p.y = ny;
        broadcastAll({ type: 'player-moved', id, x: nx, y: ny, endsAt: Date.now() });
        break;
      }

      case 'search-start': {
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

        const now = Date.now();
        const endsAt = now + SEARCH_DURATION;
        p.pendingSearch = { x: sx, y: sy, endsAt };

        broadcastAll({ type: 'player-search-started', id, x: sx, y: sy, endsAt });

        setTimeout(() => {
          if (!players.has(id)) return;
          const cur = players.get(id);
          if (!cur.pendingSearch || cur.pendingSearch.endsAt !== endsAt) return;

          cur.pendingSearch = null;

          const updatedCell = performSectorLootGeneration(sx, sy);
          broadcastAll({
            type: 'cell-updated',
            key: cellKey(sx, sy),
            lastSpawn: updatedCell.lastSpawn,
            loot: updatedCell.loot,
            monster: updatedCell.monster
          });

          broadcastAll({ type: 'player-search-complete', id, x: sx, y: sy });
        }, SEARCH_DURATION + 20);
        break;
      }

      case 'cell-take-loot': {
        const cx = Number(msg.x);
        const cy = Number(msg.y);
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
        if (p.x !== cx || p.y !== cy) {
          send(ws, { type: 'action-rejected', reason: 'not-on-cell' });
          return;
        }
        const cell = getCellRecord(cx, cy);
        if (!cell.loot) {
          send(ws, { type: 'action-rejected', reason: 'no-loot' });
          return;
        }
        const item = cell.loot;
        cell.loot = null;

        broadcastAll({
          type: 'cell-updated',
          key: cellKey(cx, cy),
          lastSpawn: cell.lastSpawn,
          loot: null,
          monster: cell.monster
        });

        send(ws, { type: 'loot-taken', item, x: cx, y: cy });
        break;
      }

      case 'cell-drop-loot': {
        const cx = Number(msg.x);
        const cy = Number(msg.y);
        const item = msg.item;
        if (!Number.isFinite(cx) || !Number.isFinite(cy) || !item || typeof item !== 'object') return;
        if (p.x !== cx || p.y !== cy) {
          send(ws, { type: 'action-rejected', reason: 'not-on-cell' });
          return;
        }
        const cell = getCellRecord(cx, cy);
        if (cell.loot) {
          send(ws, { type: 'action-rejected', reason: 'cell-occupied' });
          return;
        }
        const safeItem = {
          name: String(item.name || '').slice(0, 64),
          desc: String(item.desc || '').slice(0, 128),
          type: String(item.type || ''),
          val: Number(item.val) || 0,
          rare: Boolean(item.rare)
        };
        if (item.slot) safeItem.slot = String(item.slot).slice(0, 16);
        if (item.effect) safeItem.effect = String(item.effect).slice(0, 16);
        cell.loot = safeItem;
        broadcastAll({
          type: 'cell-updated',
          key: cellKey(cx, cy),
          lastSpawn: cell.lastSpawn,
          loot: cell.loot,
          monster: cell.monster
        });
        send(ws, { type: 'loot-dropped', x: cx, y: cy });
        break;
      }

      case 'cell-attack': {
        const cx = Number(msg.x);
        const cy = Number(msg.y);
        const atk = Math.max(1, Math.min(100, Number(p.atk) || 15));
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
        if (p.x !== cx || p.y !== cy) {
          send(ws, { type: 'action-rejected', reason: 'not-on-cell' });
          return;
        }
        const cell = getCellRecord(cx, cy);
        if (!cell.monster) {
          send(ws, { type: 'action-rejected', reason: 'no-monster' });
          return;
        }

        cell.monster.hp -= atk;
        if (cell.monster.hp <= 0) {
          const name = cell.monster.name;
          const reward = cell.monster.reward;
          cell.monster = null;

          broadcastAll({
            type: 'cell-updated',
            key: cellKey(cx, cy),
            lastSpawn: cell.lastSpawn,
            loot: cell.loot,
            monster: null
          });

          send(ws, { type: 'monster-killed', name, reward, x: cx, y: cy });
        } else {
          const mAtk = cell.monster.atk;
          broadcastAll({
            type: 'cell-updated',
            key: cellKey(cx, cy),
            lastSpawn: cell.lastSpawn,
            loot: cell.loot,
            monster: cell.monster
          });
          send(ws, { type: 'monster-damaged', hp: cell.monster.hp, maxHp: cell.monster.maxHp, atk, monsterAtk: mAtk });
        }
        break;
      }

      case 'radio': {
        const text = String(msg.text || '').slice(0, 200);
        const from = String(p.name || 'Гость').slice(0, 32);   // ⚠️ не msg.from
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

// ⚠️ Heartbeat: ping + terminate мёртвых соединений
setInterval(() => {
  for (const [pid, p] of players) {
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

console.log(`КВАДРАТ-7 relay server (этап 7.5) запущен на порту ${PORT}`);