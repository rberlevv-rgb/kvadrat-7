(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    const fatal = document.createElement('div');
    fatal.className = 'fatal';
    fatal.setAttribute('role', 'alert');
    fatal.textContent = 'Ошибка: common.js не загружен. Обновите страницу.';
    document.body.appendChild(fatal);
    return;
  }

  const required = [
    ['terrain', 'terrain.js'],
    ['loot', 'loot.js'],
    ['render.trees', 'trees.js'],
    ['render.roads', 'roads.js'],
    ['render.ground', 'ground.js'],
    ['render.cells', 'cells.js'],
    ['render.minimap', 'minimap.js'],
    ['render.radar', 'radar.js'],
    ['ui.radio', 'radio.js'],
    ['game.constants', 'constants.js'],
    ['game.state', 'state.js'],
    ['game.time', 'time.js'],
    ['game.weather', 'weather.js'],
    ['game.logic.durations', 'durations.js'],
    ['game.logic.move', 'move.js'],
    ['game.logic.search', 'search.js'],
    ['game.net.ws', 'ws.js'],
    ['game.net.actions', 'actions.js'],
    ['game.net.handlers', 'handlers.js'],
    ['game.ui.progress', 'progress.js'],
    ['game.ui.nav', 'nav.js'],
    ['game.ui.panels', 'panels.js']
  ];

  function hasPath(obj, path) {
    const parts = path.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length; i++) {
      if (cur == null) return false;
      cur = cur[parts[i]];
    }
    return cur != null;
  }

  for (let i = 0; i < required.length; i++) {
    const path = required[i][0];
    const file = required[i][1];
    if (!hasPath(KV7, path)) {
      const fatal = document.createElement('div');
      fatal.className = 'fatal';
      fatal.setAttribute('role', 'alert');
      fatal.textContent = 'Ошибка: ' + file + ' не загружен. Обновите страницу.';
      document.body.appendChild(fatal);
      console.error('main.js: missing KV7.' + path + ' (' + file + ')');
      return;
    }
  }

  const state = KV7.game.state.get();
  const C = KV7.game.constants;
  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const DEFAULT_CELL_MSG = KV7.CONST.DEFAULT_CELL_MSG;
  const isAdjacentOrSame = KV7.isAdjacentOrSame;
  const buildPageUrl = KV7.buildSectorUrl;
  const saveScrollPosition = KV7.saveScrollPosition;
  const restoreScrollPosition = KV7.restoreScrollPosition;
  const consumeFlashMessage = KV7.consumeFlashMessage;
  const clearFlashMessage = KV7.clearFlashMessage;
  const setFlashMessage = KV7.setFlashMessage;
  const runWithStableScroll = KV7.runWithStableScroll;

  const getSectorInfo = KV7.terrain.getSectorInfo;
  const renderPanels = KV7.game.ui.panels.render;
  const renderRemotePlayers = KV7.game.ui.panels.renderRemotePlayers;
  const startMoveTimer = KV7.game.logic.move.startMoveTimer;
  const startSearchTimer = KV7.game.logic.search.startSearchTimer;
  const completePendingMove = KV7.game.logic.move.completePendingMove;
  const completePendingSearch = KV7.game.logic.search.completePendingSearch;
  const updateMoveProgressUI = KV7.game.logic.move.updateMoveProgressUI;
  const updateSearchProgressUI = KV7.game.logic.search.updateSearchProgressUI;
  const performSectorLootGeneration = KV7.game.logic.search.performSectorLootGeneration;
  const invalidateRadarCache = KV7.render.radar.invalidateCache;
  const drawRadarCanvas = KV7.render.radar.drawRadarCanvas;
  const isRadarGliding = KV7.render.radar.isGliding;
  const initRadar = KV7.render.radar.initRadar;
  const connectToServer = KV7.game.net.ws.connectToServer;
  const sendToServer = KV7.game.net.ws.sendToServer;
  const persistOnly = KV7.game.net.actions.persistOnly;
  const sendRadio = KV7.game.net.actions.sendRadio;
  const logout = KV7.game.net.actions.logout;

  initRadar({
    getState: function () {
      return {
        x: state.x,
        y: state.y,
        currentWeather: KV7.game.weather.getWeather(),
        timePhase: KV7.game.time.getTimeOfDay().phase
      };
    },
    getTimeOfDay: KV7.game.time.getTimeOfDay,
    drawRealisticCellDetails: KV7.render.cells.drawRealisticCellDetails
  });

  function restorePositionAndPending() {
    const player = state.player;

    state.x = state.baseX;
    state.y = state.baseY;

    const restoredMove = player.hp > 0 ? KV7.getValidPendingMove(player, state.baseX, state.baseY) : null;

    if (restoredMove && Date.now() >= restoredMove.endsAt) {
      const res = KV7.finalizeMoveIfDue(player, Date.now());
      state.baseX = player.x;
      state.baseY = player.y;
      state.x = state.baseX;
      state.y = state.baseY;
      player.pendingSearch = null;
      state.currentLogMsg = 'Прибыл в ' + getSectorInfo(state.x, state.y).name + ' [' + state.x + ', ' + state.y + '].' +
        (res.leveledOrient ? ' Ориентирование повышено до ур. ' + player.skills.orient + ' (+1 очко таланта)!' : '') +
        ' Нажмите «Осмотреться».';
      if (window.location.search !== '?x=' + state.x + '&y=' + state.y) {
        try { history.replaceState(null, '', buildPageUrl(state.x, state.y)); } catch (_) {}
      }
      return;
    }

    if (restoredMove) {
      player.pendingMove = restoredMove;
      player.pendingSearch = null;
      state.x = state.baseX;
      state.y = state.baseY;
      player.x = state.x;
      player.y = state.y;
      if (window.location.search !== '?x=' + state.x + '&y=' + state.y) {
        try { history.replaceState(null, '', buildPageUrl(state.x, state.y)); } catch (_) {}
      }
      return;
    }

    player.pendingMove = null;
    const params = new URLSearchParams(window.location.search);
    const hasParamX = params.has('x');
    const hasParamY = params.has('y');
    const rawX = parseInt(params.get('x') != null ? params.get('x') : String(state.baseX), 10);
    const rawY = parseInt(params.get('y') != null ? params.get('y') : String(state.baseY), 10);
    const clampedX = Math.max(0, Math.min(MAP_SIZE - 1, Number.isFinite(rawX) ? rawX : state.baseX));
    const clampedY = Math.max(0, Math.min(MAP_SIZE - 1, Number.isFinite(rawY) ? rawY : state.baseY));

    if ((hasParamX || hasParamY) && !isAdjacentOrSame(clampedX, clampedY, state.baseX, state.baseY)) {
      setFlashMessage('Переход в [' + clampedX + ', ' + clampedY +
        '] заблокирован: можно идти только на соседнюю клетку.');
      player.x = state.baseX;
      player.y = state.baseY;
      if (state.currentUsername) {
        state.users[state.currentUsername] = player;
        KV7.writeJson(KV7.KEYS.USERS, state.users);
      }
      if (window.location.search !== '?x=' + state.baseX + '&y=' + state.baseY) {
        state.isRedirecting = true;
        window.location.replace(buildPageUrl(state.baseX, state.baseY));
      }
    } else {
      state.x = clampedX;
      state.y = clampedY;
      player.x = state.x;
      player.y = state.y;
      const flashNotice = consumeFlashMessage();
      if (flashNotice) state.currentLogMsg = flashNotice;
      if (window.location.search !== '?x=' + state.x + '&y=' + state.y) {
        try { history.replaceState(null, '', buildPageUrl(state.x, state.y)); } catch (_) {}
      }
    }
  }

  function restorePendingSearch() {
    const player = state.player;
    const restoredSearch = (!KV7.game.state.getActiveMove() && player.hp > 0)
      ? KV7.getValidPendingSearch(player, state.x, state.y)
      : null;

    if (restoredSearch && Date.now() >= restoredSearch.endsAt) {
      player.pendingSearch = null;
      const result = performSectorLootGeneration(state.x, state.y);
      state.cell = result.targetCell;
      state.currentLogMsg = 'Осмотр завершён: найдено «' +
        (result.targetCell.loot ? result.targetCell.loot.name : '—') + '».' +
        (result.targetCell.monster ? ' Замечен враг: ' + result.targetCell.monster.name + '!' : '') +
        (result.leveledSearch ? ' Поиск повышен до ур. ' + player.skills.search + '!' : '');
    } else if (restoredSearch) {
      player.pendingSearch = restoredSearch;
    } else {
      player.pendingSearch = null;
    }
  }

  function init() {
    if (!KV7.isOnline()) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next + '&reason=offline');
      return;
    }

    const ctx = KV7.loadPlayer();
    state.ctx = ctx;
    state.player = ctx.player;
    state.users = ctx.users;
    state.currentUsername = ctx.currentUsername;
    state.isGuestFallback = false;

    if (!state.currentUsername) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next);
      return;
    }

    if (window.__KV7_AUTH_USER && window.__KV7_AUTH_USER.displayName) {
      state.player.username = window.__KV7_AUTH_USER.displayName;
    }

    state.baseX = state.player.x;
    state.baseY = state.player.y;

    restorePositionAndPending();

    if (!state.isRedirecting) {
      try {
        state.cell = KV7.game.state.getCellRecord(state.x, state.y);
        restorePendingSearch();
        persistOnly();
        if (window.scrollY < 10) restoreScrollPosition();
        renderPanels();
        if (KV7.game.state.getActiveMove()) startMoveTimer();
        else if (KV7.game.state.getActiveSearch()) startSearchTimer();
        requestAnimationFrame(function () {
          if (!isRadarGliding()) drawRadarCanvas(0, 0);
        });
      } catch (err) {
        const locInfo = document.getElementById('loc-info');
        if (locInfo) {
          locInfo.textContent = 'Ошибка инициализации: ' + (err && err.message ? err.message : err);
        }
      }
    }
  }

  function syncFromStorage() {
    const freshCtx = KV7.loadPlayer();
    const freshPlayer = freshCtx.player;
    const keepMove = state.player.pendingMove;
    const keepSearch = state.player.pendingSearch;
    const keepSavedAt = state.player.savedAt;

    Object.assign(state.player, freshPlayer);
    if (keepMove && freshPlayer.savedAt <= keepSavedAt && !state.player.pendingMove) {
      state.player.pendingMove = keepMove;
    }
    if (keepSearch && freshPlayer.savedAt <= keepSavedAt && !state.player.pendingSearch) {
      state.player.pendingSearch = keepSearch;
    }

    state.ctx.users = freshCtx.users;
    state.ctx.currentUsername = freshCtx.currentUsername;

    const freshCells = KV7.readJson(KV7.KEYS.CELLS, {});
    Object.keys(state.cells).forEach(function (k) { delete state.cells[k]; });
    Object.assign(state.cells, freshCells);

    state.x = state.player.x;
    state.y = state.player.y;
    state.cell = KV7.game.state.getCellRecord(state.x, state.y);

    if (KV7.game.state.getActiveMove()) {
      if (state.moveTimerId === null) startMoveTimer();
    } else {
      KV7.game.state.clearMoveTimer();
    }
    if (KV7.game.state.getActiveSearch()) {
      if (state.searchTimerId === null) startSearchTimer();
    } else {
      KV7.game.state.clearSearchTimer();
    }

    renderPanels();
  }

  async function checkAuth() {
    if (!KV7.isOnline()) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next + '&reason=offline');
      return;
    }
    const me = await KV7.apiMe();
    if (me === null) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next);
      return;
    }
    if (me === undefined) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next + '&reason=offline');
      return;
    }
    window.__KV7_AUTH_USER = me;

    const serverPlayer = await KV7.apiGetPlayer();
    if (serverPlayer === null) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next + '&reason=expired');
      return;
    }
    if (serverPlayer && typeof serverPlayer === 'object') {
      serverPlayer.username = me.displayName;
      const usersMap = KV7.readJson(KV7.KEYS.USERS, {});
      usersMap[me.displayName] = serverPlayer;
      KV7.writeJson(KV7.KEYS.USERS, usersMap);
      KV7.writeString(KV7.KEYS.CURRENT_USER, me.displayName);

      const fresh = KV7.loadPlayer();
      Object.assign(state.player, fresh.player);
      state.ctx.users = fresh.users;
      state.ctx.currentUsername = fresh.currentUsername;
      state.player.username = me.displayName;
      state.x = state.player.x;
      state.y = state.player.y;
      state.cell = KV7.game.state.getCellRecord(state.x, state.y);
      renderPanels();

      if (state.socketConnected && !KV7.game.state.getActiveMove() && !KV7.game.state.getActiveSearch()) {
        sendToServer({ type: 'move', x: state.x, y: state.y });
      }
    }
  }

  function bindEvents() {
    KV7.onStateChange(function (payload) {
      if (payload && payload.type === 'logout') {
        window.location.replace('auth.html');
        return;
      }
      try { syncFromStorage(); }
      catch (e) { console.error('[game] sync error:', e); }
    });

    const saveBeforeLeave = function () {
      KV7.rememberSectorPage();
      persistOnly();
      saveScrollPosition();
    };
    const navBag = document.getElementById('nav-link-bag');
    if (navBag) navBag.addEventListener('click', saveBeforeLeave);
    const navPlayer = document.getElementById('nav-link-player');
    if (navPlayer) navPlayer.addEventListener('click', saveBeforeLeave);

    const btnLogout = document.getElementById('btn-logout');
    if (btnLogout) {
      btnLogout.addEventListener('click', function () { logout(); });
    }

    const radioForm = document.getElementById('radio-form');
    if (radioForm) {
      radioForm.addEventListener('submit', function (e) {
        e.preventDefault();
        const input = document.getElementById('radio-input');
        if (!input) return;
        const text = input.value.trim();
        if (!text) return;
        runWithStableScroll(function () {
          input.value = '';
          sendRadio(text);
        }, radioForm);
      });
    }

    let scrollSaveScheduled = false;
    window.addEventListener('scroll', function () {
      if (scrollSaveScheduled) return;
      scrollSaveScheduled = true;
      requestAnimationFrame(function () {
        scrollSaveScheduled = false;
        saveScrollPosition();
      });
    }, { passive: true });

    window.addEventListener('pagehide', function () {
      if (state.socket && state.socket.readyState === 1) {
        try { state.socket.send(JSON.stringify({ type: 'bye' })); } catch (_) {}
      }
      KV7.flushPendingSave();
      saveScrollPosition();
      persistOnly();
    });

    let resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        invalidateRadarCache();
        if (!isRadarGliding()) drawRadarCanvas(0, 0);
      }, 150);
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        if (!KV7.isOnline()) return;
        if (!state.socketConnected || !state.socket || state.socket.readyState > 1) {
          state.reconnectAttempt = 0;
          connectToServer();
        }
        if (KV7.game.state.getActiveMove()) updateMoveProgressUI();
        if (KV7.game.state.getActiveSearch()) updateSearchProgressUI();
      }
    });

    window.addEventListener('pageshow', function (e) {
      if (e.persisted) {
        clearFlashMessage();
        state.currentLogMsg = DEFAULT_CELL_MSG;
        const logEl = document.getElementById('search-log');
        if (logEl) logEl.textContent = DEFAULT_CELL_MSG;
        if (!KV7.isOnline()) return;
        if (!state.socketConnected || !state.socket || state.socket.readyState > 1) {
          state.reconnectAttempt = 0;
          connectToServer();
        }
        const pm = KV7.game.state.getActiveMove();
        if (pm && Date.now() >= pm.endsAt) completePendingMove();
        const ps = KV7.game.state.getActiveSearch();
        if (ps && Date.now() >= ps.endsAt) completePendingSearch();
      }
    });

    window.addEventListener('online', function () {
      if (!state.socketConnected) {
        state.reconnectAttempt = 0;
        connectToServer();
      }
    });

    if ('scrollRestoration' in history) {
      try { history.scrollRestoration = 'manual'; } catch (_) {}
    }
  }

  function setupNavHeight() {
    const nav = document.querySelector('.fixed-nav');
    if (!nav) return;
    let lastH = 0;
    const setH = function () {
      const h = nav.offsetHeight;
      if (Math.abs(h - lastH) < 2) return;
      lastH = h;
      document.body.style.setProperty('--nav-h', h + 'px');
    };
    setH();
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(setH);
      ro.observe(nav);
    } else {
      window.addEventListener('resize', setH);
    }
  }

  KV7.rememberSectorPage();
  init();
  bindEvents();
  setupNavHeight();
  connectToServer();
  checkAuth();
})();