(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('search.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.state) {
    console.error('search.js: state.js не загружен');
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

  function resetSearchUI() {
    const fillEl = document.getElementById('search-fill');
    if (fillEl) fillEl.style.width = '0%';
    const secEl = document.getElementById('search-sec');
    if (secEl) secEl.textContent = '0.0';
    const btnSecEl = document.getElementById('btn-search-sec');
    if (btnSecEl) btnSecEl.textContent = '0.0';
    const navSearchSecEl = document.getElementById('nav-search-sec');
    if (navSearchSecEl) navSearchSecEl.textContent = '0.0';
    const topSec = document.getElementById('nav-search-top-sec');
    if (topSec) topSec.textContent = '0.0';
    if (!KV7.game.state.getActiveMove()) updatePanelStatusBar(0);
  }

  function updateSearchProgressUI() {
    const ps = KV7.game.state.getActiveSearch();
    const fillEl = document.getElementById('search-fill');
    const statusEl = document.getElementById('nav-status');

    if (!ps) {
      if (fillEl) fillEl.style.width = '0%';
      if (!KV7.game.state.getActiveMove()) updatePanelStatusBar(0);
      return;
    }

    const now = Date.now();
    const total = Math.max(1, ps.endsAt - ps.startedAt);
    const elapsed = Math.max(0, Math.min(total, now - ps.startedAt));
    const leftMs = Math.max(0, ps.endsAt - now);
    const leftSec = (leftMs / 1000).toFixed(1);
    const pct = total > 0 ? Math.min(100, Math.max(0, (elapsed / total) * 100)) : 100;

    if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
    updatePanelStatusBar(pct);

    const secEl = document.getElementById('search-sec');
    if (secEl) secEl.textContent = leftSec;
    const btnSecEl = document.getElementById('btn-search-sec');
    if (btnSecEl) btnSecEl.textContent = leftSec;
    const navSearchSecEl = document.getElementById('nav-search-sec');
    if (navSearchSecEl) navSearchSecEl.textContent = leftSec;

    if (statusEl && !KV7.game.state.getActiveMove()) {
      let topSec = document.getElementById('nav-search-top-sec');
      if (!topSec) {
        statusEl.innerHTML = 'Осмотр [' + state.x + ', ' + state.y + '] (<b><span id="nav-search-top-sec"></span> с</b>)';
        topSec = document.getElementById('nav-search-top-sec');
      }
      if (topSec) topSec.textContent = leftSec;
    }

    // Клиент НЕ завершает поиск — ждёт player-search-complete от сервера.
  }

  function startSearchTimer() {
    const ps = KV7.game.state.getActiveSearch();
    if (!ps) {
      KV7.game.state.clearSearchTimer();
      return;
    }
    if (state.searchTimerId !== null) {
      updateSearchProgressUI();
      return;
    }
    updateSearchProgressUI();
    state.searchTimerId = setInterval(updateSearchProgressUI, MOVE_TICK_MS);
  }

  function completePendingSearch() {
    // Вызывается только из handlers.js при получении player-search-complete от сервера.
    if (state.searchCompleting) return;
    const ps = KV7.game.state.getActiveSearch();
    state.searchCompleting = true;
    KV7.game.state.clearSearchTimer();
    state.player.pendingSearch = null;
    try {
      KV7.runWithStableScroll(function () {
        state.cell = KV7.game.state.getCellRecord(state.x, state.y);
        const sector = getSectorInfo(state.x, state.y);
        let msg;
        if (state.cell.loot) {
          msg = 'Осмотр завершён: найдено «' + state.cell.loot.name + '» (' + state.cell.loot.desc + ').';
          if (state.cell.monster) msg += ' Замечен враг: ' + state.cell.monster.name + '!';
        } else if (state.cell.monster) {
          msg = 'Осмотр завершён. Замечен враг: ' + state.cell.monster.name + '!';
        } else {
          msg = 'Осмотр завершён. Ничего не найдено — сектор пуст.';
        }
        state.currentLogMsg = msg;

        if (KV7.game.net && KV7.game.net.actions && KV7.game.net.actions.persistOnly) {
          KV7.game.net.actions.persistOnly();
        }
        if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
          KV7.game.ui.panels.render();
        }
      }, document.getElementById('btn-search') ? document.getElementById('btn-search').closest('fieldset.box') : null);
    } finally {
      state.searchCompleting = false;
    }
  }

  KV7.game.logic.search = {
    updatePanelStatusBar: updatePanelStatusBar,
    updateSearchProgressUI: updateSearchProgressUI,
    startSearchTimer: startSearchTimer,
    completePendingSearch: completePendingSearch,
    resetSearchUI: resetSearchUI
  };
})();