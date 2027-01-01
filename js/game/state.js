(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('state.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};

  const KEYS = KV7.KEYS;
  const DEFAULT_CELL_MSG = KV7.CONST.DEFAULT_CELL_MSG;

  const state = {
    /* Координаты */
    x: 0,
    y: 0,
    baseX: 0,
    baseY: 0,

    /* Игрок */
    ctx: null,
    player: null,
    users: {},
    currentUsername: null,
    isGuestFallback: false,

    /* Клетки */
    cell: null,
    cells: KV7.readJson(KEYS.CELLS, {}),

    /* UI */
    currentLogMsg: DEFAULT_CELL_MSG,

    /* Таймеры */
    moveTimerId: null,
    searchTimerId: null,
    cooldownTimerId: null,

    /* Флаги */
    isRedirecting: false,

    /* Сеть */
    socket: null,
    socketReconnectTimer: null,
    socketConnected: false,
    reconnectAttempt: 0,
    pingTimer: null,
    remotePlayers: new Map(),
    myServerId: null,

    /* Троттлинг */
    lastMoveSendAt: 0,
    moveCompleting: false,
    searchCompleting: false,
    searchCompletingAt: 0,
    cooldownCellKey: ''
  };

  function getCellRecord(cx, cy) {
    const key = cx + ',' + cy;
    if (!state.cells[key] || typeof state.cells[key] !== 'object') {
      state.cells[key] = { lastSpawn: 0, monster: null, loot: null };
    }
    return state.cells[key];
  }

  function canSearchCell(c) {
    if (!c) return true;
    const last = Number(c.lastSpawn) || 0;
    return Date.now() - last >= KV7.CONST.SPAWN_INTERVAL_MS;
  }

  function getActiveMove() {
    if (!state.player || !state.player.pendingMove) return null;
    if (typeof state.player.pendingMove !== 'object') return null;
    return state.player.pendingMove;
  }

  function getActiveSearch() {
    if (!state.player || !state.player.pendingSearch) return null;
    if (typeof state.player.pendingSearch !== 'object') return null;
    return state.player.pendingSearch;
  }

  function clearMoveTimer() {
    if (state.moveTimerId !== null) {
      clearInterval(state.moveTimerId);
      state.moveTimerId = null;
    }
  }

  function clearSearchTimer() {
    if (state.searchTimerId !== null) {
      clearInterval(state.searchTimerId);
      state.searchTimerId = null;
    }
  }

  function clearCooldownTimer() {
    if (state.cooldownTimerId !== null) {
      clearInterval(state.cooldownTimerId);
      state.cooldownTimerId = null;
    }
  }

  function clearAllTimers() {
    clearMoveTimer();
    clearSearchTimer();
    clearCooldownTimer();
  }

  function resetRuntime() {
    clearAllTimers();
    state.lastMoveSendAt = 0;
    state.moveCompleting = false;
    state.searchCompleting = false;
    state.searchCompletingAt = 0;
    state.cooldownCellKey = '';
  }

  KV7.game.state = {
    get: function () { return state; },
    getCellRecord: getCellRecord,
    canSearchCell: canSearchCell,
    getActiveMove: getActiveMove,
    getActiveSearch: getActiveSearch,
    clearMoveTimer: clearMoveTimer,
    clearSearchTimer: clearSearchTimer,
    clearCooldownTimer: clearCooldownTimer,
    clearAllTimers: clearAllTimers,
    resetRuntime: resetRuntime
  };
})();