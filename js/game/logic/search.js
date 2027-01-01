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
  if (!KV7.loot) {
    console.error('search.js: loot.js не загружен');
    return;
  }

  KV7.game.logic = KV7.game.logic || {};

  const state = KV7.game.state.get();
  const MOVE_TICK_MS = KV7.CONST.MOVE_TICK_MS;
  const getSectorInfo = KV7.terrain.getSectorInfo;
  const MONSTERS = KV7.loot.MONSTERS;
  const rollSectorLoot = KV7.loot.rollSectorLoot;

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

    if (leftMs <= 0) {
      completePendingSearch();
    }
  }

  function startSearchTimer() {
    const ps = KV7.game.state.getActiveSearch();
    if (!ps) {
      KV7.game.state.clearSearchTimer();
      return;
    }
    if (Date.now() >= ps.endsAt) {
      KV7.game.state.clearSearchTimer();
      completePendingSearch();
      return;
    }

    if (state.searchTimerId !== null) {
      updateSearchProgressUI();
      return;
    }

    updateSearchProgressUI();
    if (!KV7.game.state.getActiveSearch()) return;

    state.searchTimerId = setInterval(updateSearchProgressUI, MOVE_TICK_MS);
  }

  function performSectorLootGeneration(cx, cy) {
    const targetCell = KV7.game.state.getCellRecord(cx, cy);
    const sector = getSectorInfo(cx, cy);
    const leveledSearch = KV7.grantSkillXp(state.player, 'search', 1);
    return { targetCell: targetCell, sector: sector, leveledSearch: leveledSearch };
  }

  function completePendingSearch() {
    if (state.searchCompleting) return;
    const ps = KV7.game.state.getActiveSearch();
    if (!ps) {
      /* Нет активного поиска — просто сбрасываем UI, чтобы не зависало */
      KV7.game.state.clearSearchTimer();
      resetSearchUI();
      return;
    }
    state.searchCompleting = true;
    KV7.game.state.clearSearchTimer();
    state.player.pendingSearch = null;
    try {
      KV7.runWithStableScroll(function () {
        const result = performSectorLootGeneration(state.x, state.y);
        const targetCell = result.targetCell;
        const sector = result.sector;
        const leveledSearch = result.leveledSearch;
        state.cell = targetCell;

        /* Локальная генерация лута, если сокета нет */
        if (!state.socketConnected && !targetCell.loot && !targetCell.monster) {
          const loot = rollSectorLoot(sector.group, state.player);
          if (loot) targetCell.loot = loot;
          if (sector.group !== 'base' && Math.random() < 0.28) {
            const m = MONSTERS[Math.floor(Math.random() * MONSTERS.length)];
            targetCell.monster = Object.assign({}, m, { maxHp: m.hp });
          }
          targetCell.lastSpawn = Date.now();
        }

        let msg;
        if (targetCell.loot) {
          msg = 'Осмотр завершён: найдено «' + targetCell.loot.name + '» (' + targetCell.loot.desc + ').';
          if (targetCell.monster) msg += ' Замечен враг: ' + targetCell.monster.name + '!';
        } else if (targetCell.monster) {
          msg = 'Осмотр завершён. Замечен враг: ' + targetCell.monster.name + '!';
        } else {
          msg = 'Осмотр завершён. Ничего не найдено — сектор пуст.';
        }
        if (leveledSearch) msg += ' Поиск повышен до ур. ' + state.player.skills.search + ' (+1 очко таланта)!';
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
    performSectorLootGeneration: performSectorLootGeneration,
    resetSearchUI: resetSearchUI
  };
})();