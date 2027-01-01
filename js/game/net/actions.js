(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('actions.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.state || !KV7.game.constants) {
    console.error('actions.js: state.js / constants.js не загружены');
    return;
  }
  if (!KV7.game.net || !KV7.game.net.ws) {
    console.error('actions.js: ws.js не загружен');
    return;
  }
  if (!KV7.game.logic || !KV7.game.logic.move || !KV7.game.logic.search) {
    console.error('actions.js: logic/move.js или logic/search.js не загружены');
    return;
  }

  KV7.game.net = KV7.game.net || {};
  const state = KV7.game.state.get();
  const C = KV7.game.constants;
  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const DEFAULT_CELL_MSG = KV7.CONST.DEFAULT_CELL_MSG;
  const nameSafe = KV7.escapeHtml;
  const isAdjacentOrSame = KV7.isAdjacentOrSame;
  const runWithStableScroll = KV7.runWithStableScroll;
  const clearFlashMessage = KV7.clearFlashMessage;
  const sendToServer = KV7.game.net.ws.sendToServer;

  function playSound(name) {
    try {
      if (window.KV7_SOUNDS && typeof window.KV7_SOUNDS[name] === 'function') {
        window.KV7_SOUNDS[name]();
      }
    } catch (_) {}
  }

  function persistOnly() {
    const player = state.player;
    const ctx = state.ctx;
    const cells = state.cells;
    const snapshot = Object.assign({}, player);
    if (player.pendingMove && typeof player.pendingMove === 'object') {
      snapshot.x = player.pendingMove.toX;
      snapshot.y = player.pendingMove.toY;
    }
    KV7.savePlayer(ctx, { cells: cells });
    KV7.apiSavePlayerDebounced(snapshot);
    KV7.broadcastStateChange('game');
  }

  function applyAction(msg, preferredAnchor) {
    runWithStableScroll(function () {
      state.currentLogMsg = msg || DEFAULT_CELL_MSG;
      persistOnly();
      if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
        KV7.game.ui.panels.render();
      }
    }, preferredAnchor);
  }

  function getSectorInfo(mx, my) {
    return KV7.terrain.getSectorInfo(mx, my);
  }

  function moveTo(targetX, targetY) {
    const player = state.player;
    if (player.hp <= 0) return;
    if (KV7.game.state.getActiveMove() || KV7.game.state.getActiveSearch()) return;
    if (targetX < 0 || targetY < 0 || targetX >= MAP_SIZE || targetY >= MAP_SIZE) return;
    if (!isAdjacentOrSame(targetX, targetY, state.x, state.y)) return;
    if (targetX === state.x && targetY === state.y) return;

    const energyCost = 5;
    const prevEnergy = Number(player.energy) || 0;
    if (prevEnergy < energyCost) {
      applyAction('Недостаточно энергии для перехода. Отдохните (↻) или используйте энергетик.');
      return;
    }

    const nowMs = Date.now();
    if (nowMs - state.lastMoveSendAt < 220) return;
    state.lastMoveSendAt = nowMs;

    // Оптимистичное списание энергии на клиенте
    player.energy = Math.max(0, prevEnergy - energyCost);
    if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
      KV7.game.ui.panels.render();
    }

    if (state.socketConnected && sendToServer({
      type: 'move-start',
      toX: targetX,
      toY: targetY,
      fromX: state.x,
      fromY: state.y
    })) {
      return;
    }

    const moveInfo = KV7.game.logic.durations.getMoveTimeDetails(targetX, targetY, player.bag.length);
    const now = Date.now();
    runWithStableScroll(function () {
      clearFlashMessage();
      player.pendingMove = {
        toX: targetX,
        toY: targetY,
        startedAt: now,
        endsAt: now + moveInfo.totalMs
      };
      persistOnly();
      if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
        KV7.game.ui.panels.render();
      }
    });
    KV7.game.logic.move.startMoveTimer();
  }

  function startSearch() {
    const player = state.player;
    if (player.hp <= 0) return;
    if (KV7.game.state.getActiveMove() || KV7.game.state.getActiveSearch()) return;
    if (!KV7.game.state.canSearchCell(state.cell)) return;

    const energyCost = 3;
    const prevEnergy = Number(player.energy) || 0;
    if (prevEnergy < energyCost) {
      applyAction('Недостаточно энергии для осмотра. Отдохните (↻).');
      return;
    }

    // Оптимистичное списание энергии на клиенте
    player.energy = Math.max(0, prevEnergy - energyCost);
    if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
      KV7.game.ui.panels.render();
    }

    if (state.socketConnected && sendToServer({ type: 'search-start', x: state.x, y: state.y })) {
      return;
    }

    const details = KV7.game.logic.durations.getSearchTimeDetails(state.x, state.y);
    const now = Date.now();
    runWithStableScroll(function () {
      player.pendingSearch = { x: state.x, y: state.y, startedAt: now, endsAt: now + details.totalMs };
      persistOnly();
      if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
        KV7.game.ui.panels.render();
      }
    }, document.getElementById('btn-search') ? document.getElementById('btn-search').closest('fieldset.box') : null);
    KV7.game.logic.search.startSearchTimer();
  }

  function stayAndRefresh() {
    if (KV7.game.state.getActiveMove() || KV7.game.state.getActiveSearch()) return;
    const player = state.player;
    runWithStableScroll(function () {
      clearFlashMessage();
      player.x = state.x;
      player.y = state.y;
      state.cell = KV7.game.state.getCellRecord(state.x, state.y);

      const before = Number(player.energy) || 0;
      player.energy = Math.min(100, before + 15);
      player.lastVitalAt = Date.now();

      state.currentLogMsg = (player.energy > before
        ? 'Вы отдохнули: +' + Math.round(player.energy - before) + ' энергии. '
        : 'Энергия уже полная. ') +
        (KV7.game.state.canSearchCell(state.cell)
          ? DEFAULT_CELL_MSG
          : 'Сектор недавно осмотрен. Подождите обновления.');
      persistOnly();
      if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
        KV7.game.ui.panels.render();
      }
    });
  }

  function attackCell() {
    const player = state.player;
    const cell = state.cell;
    if (!cell || !cell.monster) return;
    if (KV7.game.state.getActiveMove() || KV7.game.state.getActiveSearch()) return;

    const div = document.querySelector('#cell-content .entity');
    const anchor = div ? div.closest('fieldset.box') : null;

    if (state.socketConnected && sendToServer({ type: 'cell-attack', x: state.x, y: state.y, atk: player.atk })) {
      playSound('shot');
      return;
    }

    playSound('shot');
    const m = cell.monster;
    m.hp -= player.atk;
    if (m.hp <= 0) {
      const name = m.name;
      const reward = m.reward;
      cell.monster = null;
      player.money += reward;
      if (KV7.ui && KV7.ui.radio) {
        KV7.ui.radio.pushRadio('Система', player.username + ' зачистил клетку [' + state.x + ',' + state.y + '] от «' + name + '».');
      }
      applyAction('Цель устранена: ' + name + ' (+' + reward + ' ◈).', anchor);
    } else {
      player.hp = Math.max(0, player.hp - m.atk);
      applyAction('Удар по ' + nameSafe(m.name) + ' (-' + player.atk + '). В ответ получено -' + m.atk + ' HP.', anchor);
    }
  }

  function takeLoot() {
    const player = state.player;
    const cell = state.cell;
    if (!cell || !cell.loot) return;
    if (KV7.game.state.getActiveMove() || KV7.game.state.getActiveSearch()) return;

    const div = document.querySelector('#cell-content .entity');
    const anchor = div ? div.closest('fieldset.box') : null;

    if (player.bag.length >= BAG_CAPACITY) {
      applyAction('Рюкзак полон — освободите слот на странице инвентаря.', anchor);
      return;
    }

    if (state.socketConnected && sendToServer({ type: 'cell-take-loot', x: state.x, y: state.y })) {
      playSound('loot');
      return;
    }

    playSound('loot');
    const name = cell.loot.name;
    player.bag.push(Object.assign({}, cell.loot));
    cell.loot = null;
    applyAction('Положил в рюкзак: ' + name + '.', anchor);
  }

  function respawnPlayer() {
    const player = state.player;
    const anchorEl = document.querySelector('#cell-content .entity');
    const anchor = anchorEl ? anchorEl.closest('fieldset.box') : null;

    KV7.game.state.clearMoveTimer();
    KV7.game.state.clearSearchTimer();

    runWithStableScroll(function () {
      player.hp = player.maxHp;
      player.pendingMove = null;
      player.pendingSearch = null;
      player.energy = 100;
      player.hunger = 100;
      player.thirst = 100;
      player.lastVitalAt = Date.now();
      state.x = 0;
      state.y = 0;
      player.x = 0;
      player.y = 0;
      state.currentLogMsg = 'Медики периметра вернули вас в строй.';
      state.cell = KV7.game.state.getCellRecord(0, 0);
      persistOnly();
      KV7.flushPendingSave();
      try { history.replaceState(null, '', KV7.buildSectorUrl(0, 0)); } catch (_) {}
      if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
        KV7.game.ui.panels.render();
      }
      if (state.socketConnected) sendToServer({ type: 'respawn' });
    }, anchor);
  }

  function sendRadio(text) {
    const player = state.player;
    const sent = state.socketConnected && sendToServer({
      type: 'radio',
      from: player.username,
      text: text
    });
    if (!sent) {
      if (KV7.ui && KV7.ui.radio) {
        KV7.ui.radio.pushRadio(player.username, text);
        KV7.ui.radio.renderRadio();
      }
      KV7.broadcastStateChange('game');
    }
  }

  function sendBye() {
    if (state.socket && state.socket.readyState === 1) {
      try { state.socket.send(JSON.stringify({ type: 'bye' })); } catch (_) {}
    }
  }

  function logout() {
    sendBye();
    KV7.flushPendingSave();
    persistOnly();
    return KV7.apiLogout().then(function () {
      window.location.replace('auth.html');
    });
  }

  KV7.game.net.actions = {
    moveTo: moveTo,
    startSearch: startSearch,
    stayAndRefresh: stayAndRefresh,
    attackCell: attackCell,
    takeLoot: takeLoot,
    respawnPlayer: respawnPlayer,
    sendRadio: sendRadio,
    sendBye: sendBye,
    logout: logout,
    persistOnly: persistOnly,
    applyAction: applyAction,
    playSound: playSound
  };
})();