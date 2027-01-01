(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('ws.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.state) {
    console.error('ws.js: state.js не загружен');
    return;
  }

  KV7.game.net = KV7.game.net || {};
  const state = KV7.game.state.get();

  const SERVER_URL = window.KV7_WS_URL ||
    ((window.location.protocol === 'https:' ? 'wss://' : 'ws://') + window.location.host);

  function startHeartbeat() {
    stopHeartbeat();
    state.pingTimer = setInterval(function () {
      if (state.socket && state.socket.readyState === 1) {
        sendToServer({ type: 'ping', t: Date.now() });
      }
    }, 25000);
  }

  function stopHeartbeat() {
    if (state.pingTimer) {
      clearInterval(state.pingTimer);
      state.pingTimer = null;
    }
  }

  function sendToServer(obj) {
    if (!state.socket || state.socket.readyState !== 1) return false;
    try {
      state.socket.send(JSON.stringify(obj));
      return true;
    } catch (_) {
      return false;
    }
  }

  function scheduleReconnect() {
    if (state.socketReconnectTimer) return;
    state.reconnectAttempt++;
    const delay = Math.min(30000, 1000 * Math.pow(1.5, state.reconnectAttempt - 1));
    state.socketReconnectTimer = setTimeout(function () {
      state.socketReconnectTimer = null;
      connectToServer();
    }, delay);
  }

  function connectToServer() {
    if (state.socket && (state.socket.readyState === 0 || state.socket.readyState === 1)) return;
    try {
      state.socket = new WebSocket(SERVER_URL);
    } catch (e) {
      console.error('[ws] create error:', e);
      scheduleReconnect();
      return;
    }

    const connectTimeout = setTimeout(function () {
      if (state.socket && state.socket.readyState === 0) {
        try { state.socket.close(); } catch (_) {}
      }
    }, 10000);

    state.socket.onopen = async function () {
      clearTimeout(connectTimeout);
      state.socketConnected = true;
      state.reconnectAttempt = 0;
      if (state.socketReconnectTimer) {
        clearTimeout(state.socketReconnectTimer);
        state.socketReconnectTimer = null;
      }
      startHeartbeat();
      console.log('[ws] connected');
      try {
        const ticket = await Promise.race([
          KV7.apiGameTicket(),
          new Promise(function (_, rej) {
            setTimeout(function () { rej(new Error('ticket_timeout')); }, 5000);
          })
        ]);
        if (ticket === null) {
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          window.location.replace('auth.html?next=' + next + '&reason=expired');
          return;
        }
        if (!ticket) {
          console.warn('[ws] no ticket — retry');
          state.socketConnected = false;
          try { state.socket.close(); } catch (_) {}
          return;
        }
        const player = state.player;
        sendToServer({
          type: 'auth',
          ticket: ticket,
          name: player.username,
          x: player.x,
          y: player.y,
          atk: player.atk
        });
      } catch (e) {
        console.error('[ws] auth error:', e);
        state.socketConnected = false;
        try { state.socket.close(); } catch (_) {}
      }
    };

    state.socket.onmessage = function (event) {
      let msg;
      try { msg = JSON.parse(event.data); } catch (_) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (KV7.game.net.handlers && KV7.game.net.handlers.handleServerMessage) {
        KV7.game.net.handlers.handleServerMessage(msg);
      }
    };

    state.socket.onclose = function () {
      clearTimeout(connectTimeout);
      state.socketConnected = false;
      stopHeartbeat();
      console.log('[ws] disconnected');
      scheduleReconnect();
    };

    state.socket.onerror = function (e) {
      console.error('[ws] error:', e && e.message ? e.message : e);
    };
  }

  KV7.game.net.ws = {
    connectToServer: connectToServer,
    scheduleReconnect: scheduleReconnect,
    sendToServer: sendToServer,
    startHeartbeat: startHeartbeat,
    stopHeartbeat: stopHeartbeat,
    SERVER_URL: SERVER_URL
  };
})();