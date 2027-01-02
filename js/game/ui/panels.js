(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('panels.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.state || !KV7.game.constants) {
    console.error('panels.js: state.js / constants.js не загружены');
    return;
  }
  if (!KV7.game.ui || !KV7.game.ui.nav) {
    console.error('panels.js: nav.js не загружен');
    return;
  }
  if (!KV7.game.ui.progress) {
    console.error('panels.js: progress.js не загружен');
    return;
  }
  if (!KV7.render || !KV7.render.minimap || !KV7.render.radar) {
    console.error('panels.js: minimap.js / radar.js не загружены');
    return;
  }

  KV7.game.ui = KV7.game.ui || {};

  const state = KV7.game.state.get();
  const C = KV7.game.constants;
  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const RADAR_RADIUS = KV7.CONST.RADAR_RADIUS;
  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const SPAWN_INTERVAL_MS = KV7.CONST.SPAWN_INTERVAL_MS;
  const DEFAULT_CELL_MSG = KV7.CONST.DEFAULT_CELL_MSG;
  const nameSafe = KV7.escapeHtml;
  const isAdjacentOrSame = KV7.isAdjacentOrSame;
  const STALKER_ICON_SVG = C.STALKER_ICON_SVG;

  const icon = (kind, name, cls, size) => window.kv7Icon ? window.kv7Icon(kind, name, cls, size) : '•';

  const getSectorInfo = KV7.terrain.getSectorInfo;
  const getSearchTimeDetails = KV7.game.logic.durations.getSearchTimeDetails;
  const startSearch = KV7.game.net.actions.startSearch;
  const stayAndRefresh = KV7.game.net.actions.stayAndRefresh;
  const attackCell = KV7.game.net.actions.attackCell;
  const takeLoot = KV7.game.net.actions.takeLoot;
  const respawnPlayer = KV7.game.net.actions.respawnPlayer;

  const renderRadio = (KV7.ui && KV7.ui.radio && KV7.ui.radio.renderRadio) || function () {};
  const pushRadio = (KV7.ui && KV7.ui.radio && KV7.ui.radio.pushRadio) || function () {};

  const ensureMinimapCells = KV7.render.minimap.ensureMinimapCells;
  const getMinimapCells = KV7.render.minimap.getMinimapCells;
  const renderRemotePlayersModule = KV7.render.minimap.renderRemotePlayers;

  const drawRadarCanvas = KV7.render.radar.drawRadarCanvas;
  const triggerRadarGlide = KV7.render.radar.triggerRadarGlide;
  const getLastDrawn = KV7.render.radar.getLastDrawn;
  const setLastDrawn = KV7.render.radar.setLastDrawn;
  const isRadarGliding = KV7.render.radar.isGliding;

  const updateMoveProgressUI = KV7.game.logic.move.updateMoveProgressUI;
  const completePendingMove = KV7.game.logic.move.completePendingMove;
  const updateSearchProgressUI = KV7.game.logic.search.updateSearchProgressUI;
  const completePendingSearch = KV7.game.logic.search.completePendingSearch;

  let lastCellSignature = '';
  let searchedCellKey = '';
  let lastRenderedCellKey = '';

  function ensureCooldownWatcher() {
    const cell = state.cell;
    const cellKey = cell ? (state.x + ',' + state.y) : '';
    const needWatcher = cell && !KV7.game.state.canSearchCell(cell)
      && !KV7.game.state.getActiveSearch() && !KV7.game.state.getActiveMove();

    if (!needWatcher) {
      if (state.cooldownTimerId !== null) {
        clearInterval(state.cooldownTimerId);
        state.cooldownTimerId = null;
      }
      state.cooldownCellKey = '';
      return;
    }

    if (state.cooldownTimerId !== null && state.cooldownCellKey === cellKey) return;
    if (state.cooldownTimerId !== null) {
      clearInterval(state.cooldownTimerId);
      state.cooldownTimerId = null;
    }
    state.cooldownCellKey = cellKey;

    state.cooldownTimerId = setInterval(function () {
      const c = state.cell;
      if (!c || KV7.game.state.getActiveSearch() || KV7.game.state.getActiveMove()) {
        clearInterval(state.cooldownTimerId);
        state.cooldownTimerId = null;
        state.cooldownCellKey = '';
        return;
      }
      const leftSec = Math.max(0, Math.ceil((SPAWN_INTERVAL_MS - (Date.now() - c.lastSpawn)) / 1000));
      const timerEl = document.getElementById('spawn-timer');
      if (leftSec <= 0) {
        clearInterval(state.cooldownTimerId);
        state.cooldownTimerId = null;
        state.cooldownCellKey = '';
        render();
      } else if (timerEl) {
        timerEl.textContent = 'Повторный осмотр сектора через ' + leftSec + ' сек.';
      }
    }, 1000);
  }

  function renderRemotePlayers() {
    renderRemotePlayersModule({ x: state.x, y: state.y, remotePlayers: state.remotePlayers });
  }

  function buildCellContent() {
    const box = document.getElementById('cell-content');
    if (!box) return;
    const cell = state.cell;
    const player = state.player;
    if (!cell) return;

    const pm = KV7.game.state.getActiveMove();
    const ps = KV7.game.state.getActiveSearch();
    const isBusy = Boolean(pm || ps);

    const cellKey = state.x + ',' + state.y;
    const wasSearched = searchedCellKey === cellKey;

    const monsterSig = (wasSearched && cell.monster)
      ? (cell.monster.name + ':' + cell.monster.hp + ':' + cell.monster.maxHp + ':' + cell.monster.atk)
      : '';
    const lootSig = (wasSearched && cell.loot)
      ? (cell.loot.name + ':' + (cell.loot.desc || ''))
      : '';
    const deadSig = player.hp <= 0 ? 'dead' : '';
    const signature = deadSig + '|' + monsterSig + '|' + lootSig;

    if (signature === lastCellSignature) {
      const btns = box.querySelectorAll('button');
      btns.forEach(function (b) {
        if (b.dataset.role === 'attack' || b.dataset.role === 'take') {
          b.disabled = isBusy;
        }
      });
      return;
    }
    lastCellSignature = signature;

    box.innerHTML = '';

    if (player.hp <= 0) {
      const dead = document.createElement('div');
      dead.className = 'entity';
      dead.innerHTML = '<div class="entity-title entity-title-error">Сигнал прерван — вы пали в секторе</div>';
      const btnRevive = document.createElement('button');
      btnRevive.className = 'btn btn-danger';
      btnRevive.textContent = 'Возродиться на периметре [0,0]';
      btnRevive.onclick = respawnPlayer;
      dead.appendChild(btnRevive);
      box.appendChild(dead);
      return;
    }

    if (wasSearched && cell.monster) {
      const m = cell.monster;
      const div = document.createElement('div');
      div.className = 'entity';
      div.innerHTML = '<div class="entity-title">' + icon('monster', m.name, '', 'sm') +
        ' Цель: ' + nameSafe(m.name) +
        ' (HP ' + m.hp + '/' + m.maxHp + ', урон ' + m.atk + ')</div>';
      const btnAtk = document.createElement('button');
      btnAtk.className = 'btn btn-danger';
      btnAtk.dataset.role = 'attack';
      btnAtk.textContent = 'Атаковать';
      btnAtk.disabled = isBusy;
      btnAtk.onclick = attackCell;
      div.appendChild(btnAtk);
      box.appendChild(div);
    }

    if (wasSearched && cell.loot) {
      const l = cell.loot;
      const div = document.createElement('div');
      div.className = 'entity';
      div.innerHTML = '<div class="entity-title">' + icon('item', l.name, '', 'sm') +
        ' Находка: ' + nameSafe(l.name) +
        ' (' + nameSafe(l.desc || '') + ')</div>';
      const btnTake = document.createElement('button');
      btnTake.className = 'btn btn-loot';
      btnTake.dataset.role = 'take';
      btnTake.textContent = 'В рюкзак';
      btnTake.disabled = isBusy;
      btnTake.onclick = takeLoot;
      div.appendChild(btnTake);
      box.appendChild(div);
    }

    if (!wasSearched || (!cell.monster && !cell.loot)) {
      lastCellSignature = deadSig + '|empty';
    }
  }

  function renderMinimap() {
    ensureMinimapCells();
    const mcellEls = getMinimapCells();
    if (!mcellEls) return;

    const pm = KV7.game.state.getActiveMove();
    const isMoving = Boolean(pm);
    let idx = 0;

    for (let dy = -RADAR_RADIUS; dy <= RADAR_RADIUS; dy++) {
      for (let dx = -RADAR_RADIUS; dx <= RADAR_RADIUS; dx++) {
        const mx = state.x + dx;
        const my = state.y + dy;
        const span = mcellEls[idx++];
        if (mx < 0 || my < 0 || mx >= MAP_SIZE || my >= MAP_SIZE) {
          span.className = 'mcell oob';
          span.textContent = '';
          continue;
        }
        const isCurrent = mx === state.x && my === state.y;
        const isTarget = pm && mx === pm.toX && my === pm.toY;
        const isAdj = !isCurrent && isAdjacentOrSame(mx, my, state.x, state.y);
        span.className = 'mcell' + (isCurrent
          ? ' active' + (isMoving ? ' moving' : '')
          : isTarget
            ? ' moving-to'
            : isAdj
              ? ' adj'
              : ' locked');
        if (isCurrent) span.innerHTML = STALKER_ICON_SVG;
        else span.textContent = isTarget ? '◎' : '';
      }
    }
  }

  function render() {
    const player = state.player;
    if (!player) return;

    const curCellKey = state.x + ',' + state.y;
    if (lastRenderedCellKey !== curCellKey) {
      lastRenderedCellKey = curCellKey;
      searchedCellKey = '';
      lastCellSignature = '';
    }

    const pm = KV7.game.state.getActiveMove();
    const ps = KV7.game.state.getActiveSearch();
    const isMoving = Boolean(pm);
    const isSearching = Boolean(ps);
    const isBusy = isMoving || isSearching;
    const sector = getSectorInfo(state.x, state.y);
    const terrainSec = (sector.terrainMs / 1000).toFixed(1);
    const searchDetails = getSearchTimeDetails(state.x, state.y);
    const searchSecText = (searchDetails.totalMs / 1000).toFixed(1);
    const storageNote = !KV7.isStorageAvailable() ? ' • локальное хранилище ограничено' : '';

    const navBag = document.getElementById('nav-link-bag');
    if (navBag) navBag.textContent = '🎒 Рюкзак ' + player.bag.length + '/' + BAG_CAPACITY;

    const sectorLegend = document.getElementById('sector-legend');
    if (sectorLegend) sectorLegend.innerHTML = icon('biome', sector.group, '', 'sm') + ' ' + nameSafe(sector.name) + ' [' + state.x + ', ' + state.y + ']';

    const locInfo = document.getElementById('loc-info');
    if (locInfo) locInfo.textContent = 'Рельеф перехода: ' + terrainSec + ' с' + storageNote;

    const dotEl = document.getElementById('nav-dot');
    if (dotEl) dotEl.className = 'nav-dot' + (player.hp <= 0 ? ' dead' : isBusy ? ' busy' : '');

    const hpEl = document.getElementById('nav-hp');
    if (hpEl) {
      hpEl.textContent = '♥ ' + player.hp + '/' + player.maxHp;
      hpEl.className = 'nav-hp-pill' + (player.hp / Math.max(1, player.maxHp) <= 0.35 ? ' low' : '');
    }

    const radarFrame = document.getElementById('radar-frame');
    if (radarFrame) {
      radarFrame.classList.toggle('moving', isMoving);
      radarFrame.classList.toggle('low-hp', player.hp / Math.max(1, player.maxHp) <= 0.35);
    }

    const navSearchBtn = document.getElementById('nav-btn-search');
    const searchReady = KV7.game.state.canSearchCell(state.cell);

    if (navSearchBtn) {
      if (isSearching) {
        const leftSec = Math.max(0, (ps.endsAt - Date.now()) / 1000).toFixed(1);
        navSearchBtn.innerHTML = '🔍 <span id="nav-search-sec">' + leftSec + '</span>с';
        navSearchBtn.disabled = true;
      } else if (player.hp <= 0 || isMoving || !searchReady) {
        navSearchBtn.textContent = searchReady ? ('🔍 ' + searchSecText + 'с') : '🔍 Осмотрен';
        navSearchBtn.disabled = true;
      } else {
        navSearchBtn.textContent = '🔍 ' + searchSecText + 'с';
        navSearchBtn.disabled = false;
      }
      navSearchBtn.title = 'База ' + (searchDetails.baseMs / 1000).toFixed(1) +
        'с × навыки ' + searchDetails.skillsMult.toFixed(2) +
        ' × таланты ' + searchDetails.talentMult.toFixed(2);
      navSearchBtn.onclick = startSearch;
    }

    const logEl = document.getElementById('search-log');
    if (logEl) {
      if (pm) {
        const targetSector = getSectorInfo(pm.toX, pm.toY);
        const leftSec = Math.max(0, (pm.endsAt - Date.now()) / 1000).toFixed(1);
        logEl.innerHTML = 'Переход в ' + nameSafe(targetSector.name) + ' [' + pm.toX + ', ' + pm.toY +
          ']... Осталось: <b id="travel-log-sec">' + leftSec + '</b> сек.';
      } else if (ps) {
        const leftSec = Math.max(0, (ps.endsAt - Date.now()) / 1000).toFixed(1);
        logEl.innerHTML = 'Осмотр местности (' + nameSafe(sector.name) +
          ')... Осталось: <b id="search-sec">' + leftSec + '</b> сек.';
      } else {
        logEl.textContent = state.currentLogMsg || DEFAULT_CELL_MSG;
      }
    }

    buildCellContent();

    const cell = state.cell;
    const leftSec = Math.max(0, Math.ceil((SPAWN_INTERVAL_MS -
      (Date.now() - (Number(cell && cell.lastSpawn) || 0))) / 1000));
    const timerEl = document.getElementById('spawn-timer');
    if (timerEl) {
      timerEl.textContent = searchReady
        ? 'Сектор готов к осмотру.'
        : ('Повторный осмотр сектора через ' + leftSec + ' сек.');
    }

    ensureCooldownWatcher();
    renderRadio();

    KV7.game.ui.nav.bindAllNav();

    const stayBtn = document.getElementById('btn-stay');
    if (stayBtn) {
      stayBtn.disabled = isBusy;
      stayBtn.onclick = isBusy ? null : stayAndRefresh;
    }

    const remoteCount = state.remotePlayers.size;
    const radarCaption = document.getElementById('radar-caption');
    if (radarCaption) {
      radarCaption.textContent = 'Радар 5×5 • сектор ' + MAP_SIZE + '×' + MAP_SIZE +
        (remoteCount > 0 ? ' • в секторе: ' + remoteCount : '');
    }
    const radarCoords = document.getElementById('radar-coords');
    if (radarCoords) radarCoords.textContent = '[' + state.x + ', ' + state.y + ']';

    const minimapNow = document.getElementById('minimap');
    if (minimapNow) {
      minimapNow.setAttribute('aria-label', 'Мини-карта 5×5, вы в [' + state.x + ', ' + state.y + ']');
    }

    if (isMoving) {
      const left = pm.endsAt - Date.now();
      if (left <= 0) { completePendingMove(); return; }
      updateMoveProgressUI();
    } else if (isSearching) {
      const left = ps.endsAt - Date.now();
      if (left <= 0) { completePendingSearch(); return; }
      updateSearchProgressUI();
    } else {
      updateMoveProgressUI();
      KV7.game.ui.progress.resetSearchBar();
    }

    renderMinimap();

    const prevDrawn = getLastDrawn();
    const prevX = prevDrawn.x;
    const prevY = prevDrawn.y;
    const posChanged = (prevX !== state.x || prevY !== state.y);
    setLastDrawn(state.x, state.y);

    if (posChanged && prevX !== null && prevY !== null &&
        Math.abs(state.x - prevX) + Math.abs(state.y - prevY) === 1) {
      triggerRadarGlide(state.x - prevX, state.y - prevY);
    } else if (!isRadarGliding() && (posChanged || prevX === null)) {
      drawRadarCanvas(0, 0);
    }

    renderRemotePlayers();

    /* ВЕРХНИЙ HUD */
    const hudSector = document.getElementById('hud-sector');
    if (hudSector) hudSector.textContent = '[' + state.x + ', ' + state.y + ']';
    const hudDot = document.getElementById('hud-dot');
    if (hudDot) hudDot.className = 'hud-dot' + (player.hp <= 0 ? ' dead' : isBusy ? ' busy' : '');
    const hudHp = document.getElementById('hud-hp');
    if (hudHp) {
      hudHp.textContent = '♥ ' + player.hp + '/' + player.maxHp;
      hudHp.className = 'hud-hp' + (player.hp / Math.max(1, player.maxHp) <= 0.35 ? ' low' : '');
    }
    const hudMoney = document.getElementById('hud-money');
    if (hudMoney) hudMoney.innerHTML = icon('stat', 'money', '', 'sm') + ' ' + player.money;

    const hudEnergy = document.getElementById('hud-energy');
    if (hudEnergy) {
      const e = Math.round(Number(player.energy) || 0);
      hudEnergy.innerHTML = icon('stat', 'energy', '', 'sm') + ' ' + e;
      hudEnergy.className = 'hud-energy' + (e < 20 ? ' low' : e < 50 ? ' mid' : '');
    }
    const hudHunger = document.getElementById('hud-hunger');
    if (hudHunger) {
      const h = Math.round(Number(player.hunger) || 0);
      hudHunger.innerHTML = icon('stat', 'hunger', '', 'sm') + ' ' + h;
      hudHunger.className = 'hud-hunger' + (h < 20 ? ' low' : h < 50 ? ' mid' : '');
    }
    const hudThirst = document.getElementById('hud-thirst');
    if (hudThirst) {
      const t = Math.round(Number(player.thirst) || 0);
      hudThirst.innerHTML = icon('stat', 'thirst', '', 'sm') + ' ' + t;
      hudThirst.className = 'hud-thirst' + (t < 20 ? ' low' : t < 50 ? ' mid' : '');
    }
  }

  KV7.game.ui.panels = {
    render: render,
    renderRemotePlayers: renderRemotePlayers,
    buildCellContent: buildCellContent,
    ensureCooldownWatcher: ensureCooldownWatcher,
    resetCellSignature: function () { lastCellSignature = ''; },
    markSearched: function () {
      searchedCellKey = state.x + ',' + state.y;
      lastCellSignature = '';
    },
    isSearched: function (key) { return searchedCellKey === key; }
  };
})();