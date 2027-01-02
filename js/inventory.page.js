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

  const icon = (kind, name, cls, size) => window.kv7Icon ? window.kv7Icon(kind, name, cls, size) : '•';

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
      info.innerHTML = '<b>' + icon('item', it.name, '', 'sm') + ' ' + nameSafe(it.name) + '</b>' +
        '<div class="muted" style="margin-top:2px;">' +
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
    if (badge) {
      badge.innerHTML = icon('faction', player.faction || 'Свободные', '', 'sm') +
        ' ' + nameSafe(player.faction || 'Свободные');
    }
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
      info.innerHTML = '<b>' + icon('item', item.name, '', 'sm') + ' ' + nameSafe(item.name) + '</b>' +
        '<div class="muted" style="margin-top:2px;">' +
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
      const freshCells = KV7.readJson(KEYS.CELLS, {});
      Object.keys(cells).forEach(function (k) { delete cells[k]; });
      Object.assign(cells, freshCells);
      render();
    } catch (e) {
      console.error('[inventory] syncFromStorage error:', e);
    }
  }

  function boot() {
    try {
      if (!KV7.isOnline()) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.replace('auth.html?next=' + next + '&reason=offline');
        return;
      }

      player = KV7.normalizePlayer(null, null);
      cells = KV7.readJson(KEYS.CELLS, {});
      ctx = { player: player, users: {}, currentUsername: null, isGuestFallback: false };
      x = 0; y = 0;

      render();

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
            await KV7.apiLogout();
          } catch (_) {}
          window.location.replace('auth.html');
        });
      }

      (async function guardSession() {
        try {
          const me = await KV7.apiMe();
          if (me === null) {
            const next = encodeURIComponent(window.location.pathname + window.location.search);
            window.location.replace('auth.html?next=' + next);
            return;
          }
          if (me === undefined) {
            setTimeout(guardSession, 2000);
            return;
          }
          const legend = document.getElementById('player-legend');
          if (legend) legend.textContent = 'Рейдер: ' + me.displayName;

          const sp = await KV7.apiGetPlayer();
          if (sp === null) {
            const next = encodeURIComponent(window.location.pathname + window.location.search);
            window.location.replace('auth.html?next=' + next + '&reason=expired');
            return;
          }
          if (sp === undefined) {
            setTimeout(guardSession, 2000);
            return;
          }

          const normalized = KV7.normalizePlayer(sp, me.displayName);
          normalized.username = me.displayName;
          player = normalized;
          ctx.player = player;
          ctx.currentUsername = me.displayName;
          x = player.x;
          y = player.y;

          render();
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