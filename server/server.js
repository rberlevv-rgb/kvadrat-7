/* ============================================================
   КВАДРАТ-7 — WebSocket relay server (этап 7.1)
   Принимает подключения, пересылает move/radio между игроками.
   Пока без авторитетной логики и хранения — всё в памяти.
   ============================================================ */
'use strict';

const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const wss = new WebSocketServer({ port: PORT });

// Игроки в памяти: id -> { ws, name, x, y, connectedAt }
const players = new Map();

// Счётчик для генерации id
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

wss.on('connection', (ws, req) => {
  const id = makeId();
  const player = {
    id,
    ws,
    name: 'Гость',
    x: 0,
    y: 0,
    connectedAt: Date.now()
  };
  players.set(id, player);

  console.log(`[+] ${id} подключился. Всего: ${players.size}`);

  // Приветствие: сообщаем id и текущий список игроков
  send(ws, {
    type: 'welcome',
    id,
    players: Array.from(players.values()).map((p) => ({
      id: p.id, name: p.name, x: p.x, y: p.y
    }))
  });

  // Уведомляем остальных о новом игроке
  broadcast({ type: 'player-joined', id, name: player.name, x: player.x, y: player.y }, id);

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch (_) {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    const p = players.get(id);
    if (!p) return;

    switch (msg.type) {
      case 'hello': {
        // Игрок представился
        if (typeof msg.name === 'string' && msg.name.trim()) {
          p.name = msg.name.trim().slice(0, 32);
          broadcast({ type: 'player-renamed', id, name: p.name }, id);
        }
        if (Number.isFinite(Number(msg.x))) p.x = Number(msg.x);
        if (Number.isFinite(Number(msg.y))) p.y = Number(msg.y);
        broadcast({ type: 'player-moved', id, x: p.x, y: p.y }, id);
        break;
      }
      case 'move': {
        const nx = Number(msg.x);
        const ny = Number(msg.y);
        if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
        p.x = nx;
        p.y = ny;
        broadcast({ type: 'player-moved', id, x: nx, y: ny }, id);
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
        // Неизвестный тип — игнорируем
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

// Периодический ping, чтобы Render не засыпал при активных игроках
// (WebSocket-соединение само по себе считается трафиком, но ping — надёжнее)
setInterval(() => {
  for (const [pid, p] of players) {
    if (p.ws.readyState === 1) {
      try { p.ws.ping(); } catch (_) {}
    }
  }
}, 30000);

console.log(`КВАДРАТ-7 relay server запущен на порту ${PORT}`);
