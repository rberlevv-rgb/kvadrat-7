/* ============================================================
   КВАДРАТ-7 — WebSocket server (этап 7.3)
   Сервер авторитетен по координатам и времени переходов/осмотра.
   Клиент шлёт move-start → сервер проверяет, применяет, рассылает
   player-moved с endsAt. Клиент ждёт endsAt и применяет локально.
   ============================================================ */
'use strict';

const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const wss = new WebSocketServer({ port: PORT });

const players = new Map();
let nextId = 1;

function makeId() {
  return `p${nextId++}_${Math.random().toString(36).slice(2, 6)}`;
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

function broadcastAll(obj) {
  broadcast(obj, null);
}

function isAdjacentOrSame(nx, ny, cx, cy) {
  return Math.abs(nx - cx) + Math.abs(ny - cy) <= 1;
}

// Упрощённая длительность перехода (клиент всё равно показывает свою,
// но сервер присылает свой endsAt — истина по времени)
function computeMoveDuration(p, toX, toY) {
  const dist = Math.abs(toX) + Math.abs(toY);
  return Math.min(4000, 1500 + dist * 100);
}

wss.on('connection', (ws, req) => {
  const id = makeId();
  const player = {
    id,
    ws,
    name: 'Гость',
    x: 0,
    y: 0,
    pendingMove: null,
    pendingSearch: null,
    connectedAt: Date.now()
  };
  players.set(id, player);

  console.log(`[+] ${id} подключился. Всего: ${players.size}`);

  // Приветствие: id, список игроков с их pendingMove/pendingSearch
  send(ws, {
    type: 'welcome',
    id,
    players: Array.from(players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      x: p.x,
      y: p.y,
      pendingMove: p.pendingMove,
      pendingSearch: p.pendingSearch
    }))
  });

  broadcast({ type: 'player-joined', id, name: player.name, x: player.x, y: player.y }, id);

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch (_) { return; }
    if (!msg || typeof msg !== 'object') return;

    const p = players.get(id);
    if (!p) return;

    switch (msg.type) {
      case 'hello': {
        if (typeof msg.name === 'string' && msg.name.trim()) {
          p.name = msg.name.trim().slice(0, 32);
          broadcast({ type: 'player-renamed', id, name: p.name }, id);
        }
        if (Number.isFinite(Number(msg.x))) p.x = Number(msg.x);
        if (Number.isFinite(Number(msg.y))) p.y = Number(msg.y);
        broadcast({ type: 'player-moved', id, x: p.x, y: p.y, endsAt: Date.now() }, id);
        break;
      }

      case 'move-start': {
        const toX = Number(msg.toX);
        const toY = Number(msg.toY);
        if (!Number.isFinite(toX) || !Number.isFinite(toY)) return;

        if (p.pendingMove) {
          send(ws, { type: 'move-rejected', reason: 'busy' });
          return;
        }
        if (p.pendingSearch) {
          send(ws, { type: 'move-rejected', reason: 'searching' });
          return;
        }
        if (!isAdjacentOrSame(toX, toY, p.x, p.y)) {
          send(ws, { type: 'move-rejected', reason: 'not-adjacent' });
          return;
        }
        if (toX === p.x && toY === p.y) {
          send(ws, { type: 'move-rejected', reason: 'same-cell' });
          return;
        }

        const now = Date.now();
        const duration = computeMoveDuration(p, toX, toY);
        const endsAt = now + duration;

        p.pendingMove = { toX, toY, endsAt };

        // Рассылаем всем (включая отправителя)
        broadcastAll({
          type: 'player-moved',
          id,
          x: toX,
          y: toY,
          endsAt,
          fromX: p.x,
          fromY: p.y
        });

        // Через duration применяем позицию и рассылаем complete
        setTimeout(() => {
          if (!players.has(id)) return;
          const cur = players.get(id);
          if (!cur.pendingMove || cur.pendingMove.endsAt !== endsAt) return;

          cur.x = toX;
          cur.y = toY;
          cur.pendingMove = null;

          broadcastAll({
            type: 'player-move-complete',
            id,
            x: toX,
            y: toY
          });
        }, duration + 20);
        break;
      }

      case 'move': {
        // Обратная совместимость + оффлайн-клиенты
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

        if (p.pendingSearch) {
          send(ws, { type: 'search-rejected', reason: 'busy' });
          return;
        }
        if (p.pendingMove) {
          send(ws, { type: 'search-rejected', reason: 'moving' });
          return;
        }
        if (sx !== p.x || sy !== p.y) {
          send(ws, { type: 'search-rejected', reason: 'wrong-cell' });
          return;
        }

        const now = Date.now();
        const duration = 2500;
        const endsAt = now + duration;
        p.pendingSearch = { x: sx, y: sy, endsAt };

        broadcastAll({
          type: 'player-search-started',
          id,
          x: sx,
          y: sy,
          endsAt
        });

        setTimeout(() => {
          if (!players.has(id)) return;
          const cur = players.get(id);
          if (!cur.pendingSearch || cur.pendingSearch.endsAt !== endsAt) return;

          cur.pendingSearch = null;

          broadcastAll({
            type: 'player-search-complete',
            id,
            x: sx,
            y: sy
          });
        }, duration + 20);
        break;
      }

      case 'radio': {
        const text = String(msg.text || '').slice(0, 200);
        const from = String(msg.from || p.name || 'Гость').slice(0, 32);
        if (!text.trim()) return;
        broadcastAll({ type: 'radio', from, text, ts: Date.now() });
        break;
      }

      case 'ping': {
        send(ws, { type: 'pong', ts: Date.now() });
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
  for (const [pid, p] of players) {
    if (p.ws.readyState === 1) {
      try { p.ws.ping(); } catch (_) {}
    }
  }
}, 30000);

console.log(`КВАДРАТ-7 relay server (этап 7.3) запущен на порту ${PORT}`);
