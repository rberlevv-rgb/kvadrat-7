(function () {
  'use strict';

  const safe = (window.KV7 && typeof window.KV7.safeLoadPlayer === 'function')
    ? window.KV7.safeLoadPlayer
    : (window.KV7 && typeof window.KV7.loadPlayer === 'function')
      ? window.KV7.loadPlayer
      : null;

  if (!window.KV7 || typeof window.KV7 !== 'object' || !safe) {
    document.body.innerHTML = '<p class="fatal">Ошибка: common.js не загружен. Обновите страницу.</p>';
    console.error('[inventory] KV7 missing');
    return;
  }

  console.info('[inventory] init, common.js v' + (KV7.VERSION || '?'));

  const { KEYS, CONST } = KV7;
  const { escapeHtml: nameSafe } = KV7;

  let currentLogMsg = 'Выберите предмет для использования или сброса на текущую клетку.';
  let moveTimerId = null;
  let ctx, player, cells, x, y;

  function getActiveMove() {
    if (!player || !player.pendingMove || typeof player.pendingMove !== 'object') return null;
    return player.pendingMove;
  }

  function clearMoveTimer() {
    if (moveTimerId !== null) { clearInterval(moveTimerId); moveTimerId = null; }
  }

  function persistLocal() {
    try {
      KV7.savePlayer(ctx, { cells: cells });
      KV7.broadcastStateChange('inventory');
    } catch (e) { console.warn('[inventory] persistLocal error:', e); }
  }

  function sendPlayerAction(action, payload, anchor) {
    if (!KV7.isOnline || !KV7.isOnline()) {
      applyAction('Нет соединения с сервером.', anchor);
      return;
    }
    fetch('/api/player-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ action: action }, payload || {})),
      credentials: 'include'
    }).then(function (r) {
      return r.json().then(function (data) { return { ok: r.ok, data: data }; });
    }).then(function (res) {
      if (!res.ok) {
        const m = (res.data && res.data.error) || 'action_failed';
        const map = {
          no_item: 'Предмет не найден.',
          hp_full: 'Здоровье уже полное.',
          hunger_full: 'Голод не чувствуется.',
          thirst_full: 'Жажда не мучает.',
          energy_full: 'Энергия уже полная.',
          bag_full: 'Рюкзак полон.',
          full: 'Показатели уже полные.'
        };
        applyAction(map[m] || 'Действие отклонено сервером.', anchor);
        return;
      }
      if (res.data && res.data.player) {
        Object.assign(player, res.data.player);
      }
      const msg = (res.data && res.data.message) || 'Готово.';
      applyAction(msg, anchor);
    }).catch(function () {
      applyAction('Нет соединения с сервером.', anchor);
    });
  }

  function applyAction(msg, anchor) {
    KV7.runWithStableScroll(function () {
      currentLogMsg = msg;
      persistLocal();
      render();
    }, anchor);
  }

  function useBagItem(idx, anchor) {
    if (!player.bag[idx]) return;
    sendPlayerAction('use-item', { index: idx }, anchor);
  }

  function unequipSafe(slot, anchor) {
    if (!player.equipment || !player.equipment[slot]) return;
    sendPlayerAction('unequip', { slot: slot }, anchor);
  }

  function dropBagItem(idx, anchor) {
    if (getActiveMove()) { applyAction('Дождитесь окончания перехода на клетку.', anchor); return; }
    const item = player.bag[idx];
    if (!item) return;
    const key = x + ',' + y;
    if (!cells[key] || typeof cells[key] !== 'object') {
      cells[key] = { lastSpawn: 0, monster: null, loot: null };
    }
    if (cells[key].loot) {
      applyAction('На клетке [' + x + ', ' + y + '] уже есть предмет — сначала поднимите его в секторе.', anchor);
      return;
    }
    sendPlayerAction('drop-item', { index: idx }, anchor);
  }

  function renderEquipment() {
    const listEl = document.getElementById('equipment-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    const slotNames = { weapon: 'Оружие', armor: 'Броня', device: 'Прибор' };
    const slots = ['weapon', 'armor', 'device'];
    const items = slots.filter(function (s) { return player.equipment && player.equipment[s]; });
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'muted';
      empty.textContent = 'Ничего не надето.';
      listEl.appendChild(empty);
      return;
    }
    items.forEach(function (slot) {
      const it = player.equipment[slot];
      const row = document.createElement('div');
      row.className = 'bag-item';
      const info = document.createElement('div');
      info.innerHTML = '<b>' + nameSafe(it.name) + '</b><div class="muted" style="margin-top:2px;">' +
        slotNames[slot] + ' — ' + nameSafe(it.desc || '') + '</div>';
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm';
      btn.textContent = 'Снять';
      btn.disabled = player.hp <= 0;
      btn.onclick = function () { unequipSafe(slot, row.closest('fieldset.box')); };
      row.appendChild(info);
      row.appendChild(btn);
      listEl.appendChild(row);
    });
  }

  function updateLinks() {
    try {
      const sectorUrl = KV7.buildSectorUrl(x, y);
      const tabSector = document.getElementById('tab-sector');
      if (tabSector) tabSector.href = sectorUrl;
      const btnBack = document.getElementById('btn-back-sector');
      if (btnBack) btnBack.href = sectorUrl;
    } catch (e) { console.warn('[inventory] updateLinks error:', e); }
  }

  function render() {
    const isMoving = Boolean(getActiveMove());
    const bag = player.bag;
    const bagPenaltySec = ((bag.length * CONST.BAG_ITEM_PENALTY_MS) / 1000).toFixed(1);
    const storageNote = !KV7.isStorageAvailable() ? ' • локальное хранилище ограничено' : '';

    updateLinks();
    const tabInv = document.getElementById('tab-inventory');
    if (tabInv) tabInv.textContent = 'Рюкзак (' + bag.length + '/' + CONST.BAG_CAPACITY + ')';
    const legend = document.getElementById('player-legend');
    if (legend) legend.textContent = 'Рейдер: ' + player.username;
    const badge = document.getElementById('faction-badge');
    if (badge) badge.textContent = 'Фракция: ' + player.faction;
    const locInfo = document.getElementById('loc-info');
    if (locInfo) {
      locInfo.textContent = 'Клетка [' + x + ', ' + y + '] • штраф веса: +' + bagPenaltySec + ' с' +
        (isMoving ? ' • в пути' : '') + storageNote;
    }
    const uiHp = document.getElementById('ui-hp');
    if (uiHp) uiHp.textContent = player.hp;
    const uiMax = document.getElementById('ui-maxhp');
    if (uiMax) uiMax.textContent = player.maxHp;
    const uiAtk = document.getElementById('ui-atk');
    if (uiAtk) uiAtk.textContent = player.atk;
    const uiMoney = document.getElementById('ui-money');
    if (uiMoney) uiMoney.textContent = player.money;
    const uiEnergy = document.getElementById('ui-energy');
    if (uiEnergy) uiEnergy.textContent = Math.round(Number(player.energy) || 0);
    const uiHunger = document.getElementById('ui-hunger');
    if (uiHunger) uiHunger.textContent = Math.round(Number(player.hunger) || 0);
    const uiThirst = document.getElementById('ui-thirst');
    if (uiThirst) uiThirst.textContent = Math.round(Number(player.thirst) || 0);

    const bagLegend = document.getElementById('bag-legend');
    if (bagLegend) bagLegend.textContent = 'Содержимое рюкзака (' + bag.length + '/' + CONST.BAG_CAPACITY + ')';
    const invLog = document.getElementById('inv-log');
    if (invLog) {
      invLog.textContent = player.hp <= 0
        ? 'Сигнал прерван — вернитесь в сектор для возрождения на периметре.'
        : currentLogMsg;
    }

    renderEquipment();

    const listEl = document.getElementById('bag-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    if (!bag.length) {
      const empty = document.createElement('div');
      empty.className = 'muted';
      empty.textContent = 'Рюкзак пуст.';
      listEl.appendChild(empty);
      return;
    }
    bag.forEach(function (item, idx) {
      const row = document.createElement('div');
      row.className = 'bag-item';
      const info = document.createElement('div');
      info.innerHTML = '<b>' + nameSafe(item.name) + '</b><div class="muted" style="margin-top:2px;">' +
        nameSafe(item.desc || '') + '</div>';
      const actions = document.createElement('div');
      actions.className = 'bag-actions';

      const btnUse = document.createElement('button');
      btnUse.className = 'btn btn-sm btn-loot';
      btnUse.textContent = item.type === 'equip' ? 'Надеть' : 'Использовать';
      btnUse.disabled = player.hp <= 0;
      btnUse.onclick = function () { useBagItem(idx, row.closest('fieldset.box')); };

      const btnDrop = document.createElement('button');
      btnDrop.className = 'btn btn-sm';
      btnDrop.textContent = 'Выбросить';
      btnDrop.disabled = isMoving || player.hp <= 0;
      btnDrop.onclick = function () { dropBagItem(idx, row.closest('fieldset.box')); };

      actions.appendChild(btnUse);
      actions.appendChild(btnDrop);
      row.appendChild(info);
      row.appendChild(actions);
      listEl.appendChild(row);
    });
  }

  function syncFromStorage() {
    try {
      const freshCtx = safe();
      const keepMove = player.pendingMove;
      const keepSavedAt = player.savedAt;
      Object.assign(player, freshCtx.player);
      if (keepMove && freshCtx.player.savedAt <= keepSavedAt && !player.pendingMove) {
        player.pendingMove = keepMove;
      }
      ctx.users = freshCtx.users;
      ctx.currentUsername = freshCtx.currentUsername;

      const freshCells = KV7.readJson(KEYS.CELLS, {});
      Object.keys(cells).forEach(function (k) { delete cells[k]; });
      Object.assign(cells, freshCells);

      if (!getActiveMove()) { x = player.x; y = player.y; }
      if (getActiveMove()) {
        if (moveTimerId === null) startMoveWatcher();
      } else {
        clearMoveTimer();
      }
      render();
    } catch (e) {
      console.error('[inventory] syncFromStorage error:', e);
    }
  }

  function startMoveWatcher() {
    clearMoveTimer();
    const pm = getActiveMove();
    if (!pm) return;
    moveTimerId = setInterval(function () {
      const cur = getActiveMove();
      if (!cur) { clearMoveTimer(); return; }
      if (Date.now() >= cur.endsAt) {
        clearMoveTimer();
        KV7.runWithStableScroll(function () {
          const res = KV7.finalizeMoveIfDue(player, Date.now());
          x = player.x; y = player.y;
          if (res.moved) {
            currentLogMsg = 'Переход завершён: вы на клетке [' + x + ', ' + y + '].' +
              (res.leveledOrient ? ' Ориентирование повышено до ур. ' + player.skills.orient + ' (+1 очко таланта)!' : '');
          }
          persistLocal();
          render();
        });
      }
    }, CONST.MOVE_TICK_MS);
  }

  function boot() {
    try {
      if (!KV7.isOnline()) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.replace('auth.html?next=' + next + '&reason=offline');
        return;
      }

      ctx = safe();
      if (!ctx.currentUsername) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.replace('auth.html?next=' + next);
        return;
      }

      player = ctx.player;
      cells = KV7.readJson(KEYS.CELLS, {});
      x = player.x;
      y = player.y;

      const restoredMove = player.hp > 0 ? KV7.getValidPendingMove(player, x, y) : null;
      if (restoredMove && Date.now() >= restoredMove.endsAt) {
        const res = KV7.finalizeMoveIfDue(player, Date.now());
        x = player.x; y = player.y;
        if (res.leveledOrient) {
          currentLogMsg = 'Переход завершён: вы на клетке [' + x + ', ' + y + ']. Ориентирование повышено до ур. ' +
            player.skills.orient + ' (+1 очко таланта)!';
        } else {
          currentLogMsg = 'Переход завершён: вы на клетке [' + x + ', ' + y + '].';
        }
      } else if (restoredMove) {
        player.pendingMove = restoredMove;
      } else {
        player.pendingMove = null;
      }

      persistLocal();
      render();
      if (getActiveMove()) startMoveWatcher();

      KV7.onStateChange(function (payload) {
        if (payload && payload.type === 'logout') {
          window.location.replace('auth.html');
          return;
        }
        syncFromStorage();
      });

      const logoutEl = document.getElementById('link-logout');
      if (logoutEl) {
        logoutEl.addEventListener('click', async function (e) {
          e.preventDefault();
          try {
            KV7.flushPendingSave();
            persistLocal();
            await KV7.apiLogout();
          } catch (_) {}
          window.location.replace('auth.html');
        });
      }

      window.addEventListener('pagehide', function () {
        try { KV7.flushPendingSave(); persistLocal(); } catch (_) {}
      });
      window.addEventListener('visibilitychange', function () {
        if (document.hidden) { try { KV7.flushPendingSave(); } catch (_) {} }
      });

      (async function guardSession() {
        try {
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
          if (me && me.displayName) {
            const legend = document.getElementById('player-legend');
            if (legend) legend.textContent = 'Рейдер: ' + me.displayName;
            const sp = await KV7.apiGetPlayer();
            if (sp === null) {
              const next = encodeURIComponent(window.location.pathname + window.location.search);
              window.location.replace('auth.html?next=' + next + '&reason=expired');
              return;
            }
            if (sp && typeof sp === 'object') {
              sp.username = me.displayName;
              const usersMap = KV7.readJson(KV7.KEYS.USERS, {});
              usersMap[me.displayName] = sp;
              KV7.writeJson(KV7.KEYS.USERS, usersMap);
              KV7.writeString(KV7.KEYS.CURRENT_USER, me.displayName);
              const fresh = safe();
              Object.assign(player, fresh.player);
              ctx.users = fresh.users;
              ctx.currentUsername = fresh.currentUsername;
              if (!getActiveMove()) { x = player.x; y = player.y; }
              render();
            }
          }
        } catch (e) {
          console.error('[inventory] guardSession error:', e);
        }
      })();
    } catch (e) {
      console.error('[inventory] boot error:', e);
      const locInfo = document.getElementById('loc-info');
      if (locInfo) locInfo.textContent = 'Ошибка инициализации: ' + (e && e.message ? e.message : e);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();