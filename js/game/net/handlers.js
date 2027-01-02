(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('handlers.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.state || !KV7.game.constants) {
    console.error('handlers.js: state.js / constants.js не загружены');
    return;
  }
  if (!KV7.game.logic || !KV7.game.logic.move || !KV7.game.logic.search) {
    console.error('handlers.js: logic/move.js или logic/search.js не загружены');
    return;
  }

  KV7.game.net = KV7.game.net || {};
  const state = KV7.game.state.get();
  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const nameSafe = KV7.escapeHtml;
  const runWithStableScroll = KV7.runWithStableScroll;
  const pushRadio = (KV7.ui && KV7.ui.radio && KV7.ui.radio.pushRadio) || function () {};
  const renderRadio = (KV7.ui && KV7.ui.radio && KV7.ui.radio.renderRadio) || function () {};
  const renderPanels = function () {
    if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
      KV7.game.ui.panels.render();
    }
  };
  const getSectorInfo = function (mx, my) {
    return KV7.terrain.getSectorInfo(mx, my);
  };
  const persistOnly = function () {
    if (KV7.game.net && KV7.game.net.actions && KV7.game.net.actions.persistOnly) {
      KV7.game.net.actions.persistOnly();
    }
  };

  function handlePlayerMoved(msg) {
    const existing = state.remotePlayers.get(msg.id);
    if (existing) {
      existing.x = msg.x;
      existing.y = msg.y;
    } else {
      state.remotePlayers.set(msg.id, { name: 'Игрок', x: msg.x, y: msg.y });
    }
    if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.renderRemotePlayers) {
      KV7.game.ui.panels.renderRemotePlayers();
    }

    if (msg.id !== state.myServerId) return;

    const now = Date.now();
    const endsAt = Number(msg.endsAt) || now;
    const durationMs = Number(msg.durationMs) || Math.max(0, endsAt - now);
    const cur = KV7.game.state.getActiveMove();

    if (cur && cur.toX === msg.x && cur.toY === msg.y && Math.abs(cur.endsAt - endsAt) < 50) {
      return;
    }
    if (cur && endsAt <= now) return;

    if (endsAt <= now) {
      state.player.x = msg.x;
      state.player.y = msg.y;
      state.x = state.player.x;
      state.y = state.player.y;
      state.player.pendingMove = null;
      KV7.game.state.clearMoveTimer();
      state.cell = KV7.game.state.getCellRecord(state.x, state.y);
      const sector = getSectorInfo(state.x, state.y);
      state.currentLogMsg = 'Прибыл в ' + sector.name + ' [' + state.x + ', ' + state.y + '].';
      persistOnly();
      try { history.replaceState(null, '', KV7.buildSectorUrl(state.x, state.y)); } catch (_) {}
      renderPanels();
      return;
    }

    const startedAt = endsAt - durationMs;
    runWithStableScroll(function () {
      state.player.pendingMove = {
        toX: msg.x,
        toY: msg.y,
        startedAt: startedAt,
        endsAt: endsAt
      };
      persistOnly();
      renderPanels();
    });
    if (state.moveTimerId === null) {
      KV7.game.logic.move.startMoveTimer();
    }
  }

  function handlePlayerMoveComplete(msg) {
    if (msg.id !== state.myServerId) return;

    KV7.game.state.clearMoveTimer();
    if (msg.x != null && msg.y != null) {
      state.player.x = msg.x;
      state.player.y = msg.y;
      state.x = state.player.x;
      state.y = state.player.y;
      state.cell = KV7.game.state.getCellRecord(state.x, state.y);
    }

    state.player.pendingMove = null;
    const sector = getSectorInfo(state.x, state.y);
    state.currentLogMsg = 'Прибыл в ' + sector.name + ' [' + state.x + ', ' + state.y + '].';
    persistOnly();
    try { history.replaceState(null, '', KV7.buildSectorUrl(state.x, state.y)); } catch (_) {}
    renderPanels();
  }

  function handleServerMessage(msg) {
    switch (msg.type) {
      case 'auth-ok': {
        if (msg.id) state.myServerId = msg.id;
        console.log('[ws] authenticated as', msg.id);
        break;
      }
      case 'auth-error': {
        console.warn('[ws] auth error:', msg.reason);
        state.socketConnected = false;
        try { state.socket.close(); } catch (_) {}
        break;
      }
      case 'vitals': {
        const srvE = Number(msg.energy);
        const srvH = Number(msg.hunger);
        const srvT = Number(msg.thirst);
        if (Number.isFinite(srvE)) state.player.energy = srvE;
        if (Number.isFinite(srvH)) state.player.hunger = srvH;
        if (Number.isFinite(srvT)) state.player.thirst = srvT;
        renderPanels();
        break;
      }
      case 'vitals-warning': {
        state.currentLogMsg = 'Внимание: голод или жажда на нуле — здоровье падает!';
        renderPanels();
        break;
      }
      case 'player-state': {
        const s = msg.player || {};
        if (Number.isFinite(Number(s.hp))) state.player.hp = Number(s.hp);
        if (Number.isFinite(Number(s.maxHp))) state.player.maxHp = Number(s.maxHp);
        if (Number.isFinite(Number(s.atk))) state.player.atk = Number(s.atk);
        if (Number.isFinite(Number(s.bonusAtk))) state.player.bonusAtk = Number(s.bonusAtk);
        if (Number.isFinite(Number(s.money))) state.player.money = Number(s.money);
        if (Number.isFinite(Number(s.energy))) state.player.energy = Number(s.energy);
        if (Number.isFinite(Number(s.hunger))) state.player.hunger = Number(s.hunger);
        if (Number.isFinite(Number(s.thirst))) state.player.thirst = Number(s.thirst);
        if (Array.isArray(s.bag)) state.player.bag = s.bag;
        if (s.equipment) state.player.equipment = s.equipment;
        renderPanels();
        break;
      }
      case 'welcome': {
        state.myServerId = msg.id;
        state.remotePlayers.clear();
        if (Array.isArray(msg.players)) {
          msg.players.forEach(function (p) {
            if (p && p.id && p.id !== msg.id) {
              state.remotePlayers.set(p.id, { name: p.name, x: p.x, y: p.y });
            }
          });
        }
        if (Array.isArray(msg.cells)) {
          msg.cells.forEach(function (c) {
            if (!c || !c.key) return;
            const parts = c.key.split(',');
            const cx = Number(parts[0]);
            const cy = Number(parts[1]);
            const targetCell = KV7.game.state.getCellRecord(cx, cy);
            targetCell.lastSpawn = Number(c.lastSpawn) || 0;
          });
          state.cell = KV7.game.state.getCellRecord(state.x, state.y);
        }
        renderPanels();
        break;
      }
      case 'player-joined': {
        state.remotePlayers.set(msg.id, { name: msg.name, x: msg.x, y: msg.y });
        pushRadio('Система', 'Игрок ' + (msg.name || 'Гость') + ' вошёл в сектор [' + msg.x + ', ' + msg.y + '].');
        renderRadio();
        if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.renderRemotePlayers) {
          KV7.game.ui.panels.renderRemotePlayers();
        }
        break;
      }
      case 'player-left': {
        const left = state.remotePlayers.get(msg.id);
        state.remotePlayers.delete(msg.id);
        if (left) {
          pushRadio('Система', 'Игрок ' + (left.name || 'Гость') + ' покинул сектор.');
          renderRadio();
        }
        if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.renderRemotePlayers) {
          KV7.game.ui.panels.renderRemotePlayers();
        }
        break;
      }
      case 'player-moved': {
        handlePlayerMoved(msg);
        break;
      }
      case 'player-renamed': {
        const existing = state.remotePlayers.get(msg.id);
        if (existing) existing.name = msg.name;
        if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.renderRemotePlayers) {
          KV7.game.ui.panels.renderRemotePlayers();
        }
        break;
      }
      case 'radio': {
        pushRadio(msg.from || 'Гость', msg.text || '');
        renderRadio();
        break;
      }
      case 'player-move-complete': {
        handlePlayerMoveComplete(msg);
        break;
      }
      case 'player-search-started': {
        if (msg.id === state.myServerId) {
          const now = Date.now();
          const endsAt = Number(msg.endsAt) || now;
          const durationMs = Number(msg.durationMs) || Math.max(1, endsAt - now);
          const startedAt = endsAt - durationMs;
          runWithStableScroll(function () {
            state.player.pendingSearch = {
              x: msg.x,
              y: msg.y,
              startedAt: startedAt,
              endsAt: endsAt
            };
            persistOnly();
            renderPanels();
          });
          if (state.searchTimerId === null) {
            KV7.game.logic.search.startSearchTimer();
          } else {
            KV7.game.logic.search.updateSearchProgressUI();
          }
        }
        break;
      }
      case 'player-search-complete': {
        if (msg.id === state.myServerId) {
          KV7.game.state.clearSearchTimer();
          KV7.game.logic.search.completePendingSearch();
          if (KV7.game.logic.search.resetSearchUI) {
            KV7.game.logic.search.resetSearchUI();
          }
          if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.resetCellSignature) {
            KV7.game.ui.panels.resetCellSignature();
          }
        }
        break;
      }
      case 'cell-updated': {
        const parts = msg.key.split(',');
        const cx = Number(parts[0]);
        const cy = Number(parts[1]);
        const targetCell = KV7.game.state.getCellRecord(cx, cy);
        targetCell.lastSpawn = Number(msg.lastSpawn) || 0;

        if (cx === state.x && cy === state.y) {
          const cellKey = cx + ',' + cy;
          const isSearched = KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.isSearched
            ? KV7.game.ui.panels.isSearched(cellKey)
            : false;
          if (isSearched) {
            if (msg.hasMonster === false) targetCell.monster = null;
            if (msg.hasLoot === false) targetCell.loot = null;
          }
          state.cell = targetCell;
          if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.resetCellSignature) {
            KV7.game.ui.panels.resetCellSignature();
          }
          renderPanels();
        }
        break;
      }
      case 'cell-revealed': {
        const parts = msg.key.split(',');
        const cx = Number(parts[0]);
        const cy = Number(parts[1]);
        const targetCell = KV7.game.state.getCellRecord(cx, cy);
        targetCell.lastSpawn = Number(msg.lastSpawn) || 0;
        targetCell.loot = msg.loot || null;
        targetCell.monster = msg.monster || null;
        if (cx === state.x && cy === state.y) {
          state.cell = targetCell;
          if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.markSearched) {
            KV7.game.ui.panels.markSearched();
          }
          if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.resetCellSignature) {
            KV7.game.ui.panels.resetCellSignature();
          }
          renderPanels();
        }
        break;
      }
      case 'loot-taken': {
        const item = msg.item;
        if (item && typeof item === 'object' && state.player.bag.length < BAG_CAPACITY) {
          state.player.bag.push(Object.assign({}, item));
          state.currentLogMsg = 'Положил в рюкзак: ' + item.name + '.';
          persistOnly();
          renderPanels();
        } else if (item && typeof item === 'object') {
          state.currentLogMsg = 'Рюкзак полон — предмет остался на клетке.';
          renderPanels();
        }
        break;
      }
      case 'monster-damaged': {
        state.player.hp = Math.max(0, state.player.hp - (Number(msg.monsterAtk) || 0));
        state.currentLogMsg = 'Удар по монстру (-' + msg.atk + '). В ответ получено -' + msg.monsterAtk + ' HP.';
        persistOnly();
        if (state.player.hp <= 0) {
          KV7.flushPendingSave();
        }
        renderPanels();
        break;
      }
      case 'monster-killed': {
        state.player.money += Number(msg.reward) || 0;
        state.currentLogMsg = 'Цель устранена: ' + msg.name + ' (+' + msg.reward + ' ◈).';
        pushRadio('Система', state.player.username + ' зачистил клетку [' + state.x + ',' + state.y + '] от «' + msg.name + '».');
        persistOnly();
        renderPanels();
        break;
      }
      case 'action-rejected': {
        const reason = msg.reason || 'unknown';
        state.currentLogMsg = reason === 'not-on-cell' ? 'Вы не на этой клетке.'
          : reason === 'no-loot' ? 'Лута уже нет — кто-то забрал.'
          : reason === 'no-monster' ? 'Монстра уже нет — кто-то убил.'
          : reason === 'bag-full' ? 'Рюкзак полон — освободите слот.'
          : 'Действие отклонено сервером.';
        renderPanels();
        break;
      }
      case 'move-rejected': {
        const reason = msg.reason || 'unknown';
        state.currentLogMsg = reason === 'busy' ? 'Вы уже в пути.'
          : reason === 'not-adjacent' ? 'Слишком далеко — только соседняя клетка.'
          : reason === 'same-cell' ? 'Вы уже здесь.'
          : reason === 'searching' ? 'Сначала завершите осмотр.'
          : reason === 'no-energy' ? 'Недостаточно энергии для перехода.'
          : 'Переход отклонён сервером.';
        renderPanels();
        break;
      }
      case 'search-rejected': {
        const reason = msg.reason || 'unknown';
        state.currentLogMsg = reason === 'busy' ? 'Осмотр уже идёт.'
          : reason === 'moving' ? 'Сначала завершите переход.'
          : reason === 'wrong-cell' ? 'Клетка не совпадает с вашей позицией.'
          : reason === 'cooldown' ? 'Сектор недавно осмотрен. Подождите обновления.'
          : reason === 'no-energy' ? 'Недостаточно энергии для осмотра.'
          : 'Осмотр отклонён сервером.';
        renderPanels();
        break;
      }
      default:
        if (location.search.includes('debug')) console.debug('[ws] unknown msg:', msg.type, msg);
        break;
    }
  }

  KV7.game.net.handlers = {
    handleServerMessage: handleServerMessage,
    handlePlayerMoved: handlePlayerMoved,
    handlePlayerMoveComplete: handlePlayerMoveComplete
  };
})();