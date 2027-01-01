(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('move.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.state) {
    console.error('move.js: state.js не загружен');
    return;
  }

  KV7.game.logic = KV7.game.logic || {};

  const state = KV7.game.state.get();
  const MOVE_TICK_MS = KV7.CONST.MOVE_TICK_MS;
  const getSectorInfo = KV7.terrain.getSectorInfo;

  function updatePanelStatusBar(pct) {
    const fillEl = document.getElementById('travel-fill');
    if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
  }

  function updateMoveProgressUI() {
    const pm = KV7.game.state.getActiveMove();
    const ps = KV7.game.state.getActiveSearch();
    const statusEl = document.getElementById('nav-status');

    if (!pm) {
      if (!ps) {
        updatePanelStatusBar(0);
        if (statusEl) statusEl.innerHTML = 'Координаты: <b id="nav-coords">[' + state.x + ', ' + state.y + ']</b>';
      }
      return;
    }

    const now = Date.now();
    const total = Math.max(1, pm.endsAt - pm.startedAt);
    const elapsed = Math.max(0, Math.min(total, now - pm.startedAt));
    const leftMs = Math.max(0, pm.endsAt - now);
    const leftSec = (leftMs / 1000).toFixed(1);
    const pct = total > 0 ? Math.min(100, Math.max(0, (elapsed / total) * 100)) : 100;

    updatePanelStatusBar(pct);

    const logSecEl = document.getElementById('travel-log-sec');
    if (logSecEl) logSecEl.textContent = leftSec;

    if (statusEl) {
      let moveTo = document.getElementById('nav-move-to');
      let moveSec = document.getElementById('nav-move-sec');
      if (!moveTo || !moveSec) {
        statusEl.innerHTML = 'Переход → <b>[<span id="nav-move-to"></span>] (<span id="nav-move-sec"></span> с)</b>';
        moveTo = document.getElementById('nav-move-to');
        moveSec = document.getElementById('nav-move-sec');
      }
      if (moveTo) moveTo.textContent = '[' + pm.toX + ', ' + pm.toY + ']';
      if (moveSec) moveSec.textContent = leftSec;
    }

    if (leftMs <= 0) {
      completePendingMove();
    }
  }

  function startMoveTimer() {
    const pm = KV7.game.state.getActiveMove();
    if (!pm) {
      KV7.game.state.clearMoveTimer();
      return;
    }
    if (Date.now() >= pm.endsAt) {
      KV7.game.state.clearMoveTimer();
      completePendingMove();
      return;
    }

    if (state.moveTimerId !== null) {
      updateMoveProgressUI();
      return;
    }

    updateMoveProgressUI();
    if (!KV7.game.state.getActiveMove()) return;

    if (KV7.game.net && KV7.game.net.actions && KV7.game.net.actions.playSound) {
      KV7.game.net.actions.playSound('step');
    }

    state.moveTimerId = setInterval(updateMoveProgressUI, MOVE_TICK_MS);
  }

  function completePendingMove() {
    if (state.moveCompleting) return;
    const pm = KV7.game.state.getActiveMove();
    if (!pm) {
      KV7.game.state.clearMoveTimer();
      return;
    }
    if (Date.now() < pm.endsAt) return;

    state.moveCompleting = true;
    KV7.game.state.clearMoveTimer();
    try {
      KV7.runWithStableScroll(function () {
        const res = KV7.finalizeMoveIfDue(state.player, Date.now());
        state.x = state.player.x;
        state.y = state.player.y;
        state.cell = KV7.game.state.getCellRecord(state.x, state.y);
        const sector = getSectorInfo(state.x, state.y);
        state.currentLogMsg = 'Прибыл в ' + sector.name + ' [' + state.x + ', ' + state.y + '].' +
          (res.leveledOrient ? ' Ориентирование повышено до ур. ' + state.player.skills.orient + ' (+1 очко таланта)!' : '');
        if (KV7.game.net && KV7.game.net.actions && KV7.game.net.actions.persistOnly) {
          KV7.game.net.actions.persistOnly();
        }
        try { history.replaceState(null, '', KV7.buildSectorUrl(state.x, state.y)); } catch (_) {}
        if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
          KV7.game.ui.panels.render();
        }
        if (state.socketConnected && KV7.game.net.ws) {
          KV7.game.net.ws.sendToServer({ type: 'move', x: state.x, y: state.y });
        }
      });
    } finally {
      state.moveCompleting = false;
    }
  }

  KV7.game.logic.move = {
    updatePanelStatusBar: updatePanelStatusBar,
    updateMoveProgressUI: updateMoveProgressUI,
    startMoveTimer: startMoveTimer,
    completePendingMove: completePendingMove
  };
})();