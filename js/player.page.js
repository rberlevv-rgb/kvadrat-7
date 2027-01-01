(function () {
  'use strict';

  const safe = (window.KV7 && typeof window.KV7.safeLoadPlayer === 'function')
    ? window.KV7.safeLoadPlayer
    : (window.KV7 && typeof window.KV7.loadPlayer === 'function')
      ? window.KV7.loadPlayer
      : null;

  if (!window.KV7 || typeof window.KV7 !== 'object' || !safe) {
    document.body.innerHTML = '<p class="fatal">Ошибка: common.js не загружен. Обновите страницу.</p>';
    console.error('[player] KV7 missing');
    return;
  }

  console.info('[player] init, common.js v' + (KV7.VERSION || '?'));
  const CELLS_KEY = KV7.KEYS.CELLS;
  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const nameSafe = KV7.escapeHtml;

  let ctx, player;

  function ensureEquipment(p) {
    if (!p || typeof p !== 'object') return;
    if (!p.equipment || typeof p.equipment !== 'object') {
      p.equipment = { weapon: null, armor: null, device: null };
    }
    ['weapon', 'armor', 'device'].forEach(function (slot) {
      if (!(slot in p.equipment)) p.equipment[slot] = null;
    });
  }

  function recalcStats(p) {
    ensureEquipment(p);
    try { KV7.recalcStatsFromEquipment(p); } catch (e) { console.warn('[player] recalcStats error:', e); }
  }

  function persist() {
    try {
      const cells = KV7.readJson(CELLS_KEY, {});
      KV7.savePlayer(ctx, { cells: cells });
      KV7.apiSavePlayerDebounced(player);
      KV7.broadcastStateChange('player');
    } catch (e) { console.warn('[player] persist error:', e); }
  }

  function setLog(text) {
    const el = document.getElementById('player-log');
    if (el) el.textContent = text;
  }

  function renderStats() {
    const elMeta = document.getElementById('player-meta');
    if (elMeta) elMeta.textContent = 'Сектор [' + player.x + ', ' + player.y + '] • Фракция: ' + (player.faction || '—');
    const topUser = document.getElementById('top-username');
    if (topUser) topUser.textContent = player.username || 'Игрок';
    const hp = document.getElementById('stat-hp');
    if (hp) hp.textContent = player.hp + '/' + player.maxHp;
    const atk = document.getElementById('stat-atk');
    if (atk) atk.textContent = player.atk;
    const money = document.getElementById('stat-money');
    if (money) money.textContent = player.money + ' ◈';
    const energy = document.getElementById('stat-energy');
    if (energy) energy.textContent = Math.round(Number(player.energy) || 0) + '/100';
    const hunger = document.getElementById('stat-hunger');
    if (hunger) hunger.textContent = Math.round(Number(player.hunger) || 0) + '/100';
    const thirst = document.getElementById('stat-thirst');
    if (thirst) thirst.textContent = Math.round(Number(player.thirst) || 0) + '/100';
    const sSearch = document.getElementById('skill-search');
    if (sSearch) sSearch.textContent = player.skills.search;
    const sOrient = document.getElementById('skill-orient');
    if (sOrient) sOrient.textContent = player.skills.orient;
    const tCount = document.getElementById('talent-count');
    if (tCount) tCount.textContent = Object.values(player.talents || {}).filter(Boolean).length;
  }

  function renderEquipment() {
    ensureEquipment(player);
    const box = document.getElementById('equipment-list');
    if (!box) return;
    box.innerHTML = '';
    const slotNames = { weapon: 'Оружие', armor: 'Броня', device: 'Прибор' };
    let any = false;
    ['weapon', 'armor', 'device'].forEach(function (slot) {
      const item = player.equipment[slot];
      if (!item) return;
      any = true;
      const row = document.createElement('div');
      row.className = 'row-card';
      const info = document.createElement('div');
      info.innerHTML = '<div>' + nameSafe(item.name) + ' <span class="row-sub">(' + slotNames[slot] + ')</span></div>' +
        '<div class="row-sub">' + nameSafe(item.desc || '') + '</div>';
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm';
      btn.textContent = 'Снять';
      btn.onclick = function () {
        if (unequipItem(slot)) { setLog('Снято: ' + item.name + '.'); renderAll(); }
        else setLog('Рюкзак полон — некуда снять предмет.');
      };
      row.appendChild(info); row.appendChild(btn); box.appendChild(row);
    });
    if (!any) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = '— пусто —';
      box.appendChild(empty);
    }
  }

  function renderBag() {
    const box = document.getElementById('bag-list');
    if (!box) return;
    const meta = document.getElementById('bag-meta');
    if (meta) meta.textContent = player.bag.length + ' / ' + BAG_CAPACITY;
    box.innerHTML = '';
    if (!player.bag.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Рюкзак пуст.';
      box.appendChild(empty);
      return;
    }
    player.bag.forEach(function (item, idx) {
      const row = document.createElement('div');
      row.className = 'row-card';
      const info = document.createElement('div');
      info.innerHTML = '<div>' + nameSafe(item.name) + (item.rare ? ' ★' : '') + '</div>' +
        '<div class="row-sub">' + nameSafe(item.desc || '') + '</div>';
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm';
      if (item.type === 'equip') {
        btn.textContent = 'Надеть';
        btn.onclick = function () {
          if (equipItem(idx)) { setLog('Надето: ' + item.name + '.'); renderAll(); }
          else setLog('Не удалось надеть предмет.');
        };
      } else {
        btn.textContent = 'Использовать';
        btn.onclick = function () {
          const name = item.name;
          if (useItem(idx)) { setLog('Использовано: ' + name + '.'); renderAll(); }
          else setLog('Предмет не сработал (показатель уже полон?).');
        };
      }
      row.appendChild(info); row.appendChild(btn); box.appendChild(row);
    });
  }

  function equipItem(bagIndex) {
    ensureEquipment(player);
    const item = player.bag[bagIndex];
    if (!item || item.type !== 'equip' || !item.slot) return false;
    const slot = item.slot;
    const previous = player.equipment[slot];
    if (previous) player.bag.push(previous);
    player.equipment[slot] = item;
    player.bag.splice(bagIndex, 1);
    recalcStats(player);
    persist();
    return true;
  }

  function unequipItem(slot) {
    ensureEquipment(player);
    const item = player.equipment[slot];
    if (!item) return false;
    if (player.bag.length >= BAG_CAPACITY) return false;
    player.equipment[slot] = null;
    player.bag.push(item);
    recalcStats(player);
    persist();
    return true;
  }

  function useItem(bagIndex) {
    const item = player.bag[bagIndex];
    if (!item || item.type === 'equip') return false;
    let consumed = false;
    if (item.type === 'heal') {
      const before = player.hp;
      player.hp = Math.min(player.maxHp, player.hp + (Number(item.val) || 0));
      consumed = player.hp !== before;
    } else if (item.type === 'money') {
      player.money = (Number(player.money) || 0) + (Number(item.val) || 0);
      consumed = true;
    } else if (item.type === 'atk') {
      player.bonusAtk = (Number(player.bonusAtk) || 0) + (Number(item.val) || 0);
      KV7.recalcStatsFromEquipment(player);
      consumed = true;
    } else if (item.type === 'food') {
      const before = Number(player.hunger) || 0;
      player.hunger = Math.min(100, before + (Number(item.val) || 0));
      consumed = player.hunger !== before;
    } else if (item.type === 'water') {
      const before = Number(player.thirst) || 0;
      player.thirst = Math.min(100, before + (Number(item.val) || 0));
      consumed = player.thirst !== before;
    } else if (item.type === 'energy') {
      const before = Number(player.energy) || 0;
      player.energy = Math.min(100, before + (Number(item.val) || 0));
      consumed = player.energy !== before;
    } else if (item.type === 'ration') {
      const h0 = Number(player.hunger) || 0;
      const t0 = Number(player.thirst) || 0;
      player.hunger = Math.min(100, h0 + 50);
      player.thirst = Math.min(100, t0 + 30);
      consumed = (player.hunger !== h0) || (player.thirst !== t0);
    }
    if (consumed) {
      player.bag.splice(bagIndex, 1);
      recalcStats(player);
      persist();
    }
    return consumed;
  }

  function renderAll() {
    ensureEquipment(player);
    recalcStats(player);
    renderStats();
    renderEquipment();
    renderBag();
  }

  function updateLinks() {
    try {
      const sectorUrl = KV7.buildSectorUrl(player.x, player.y);
      const back = document.getElementById('link-back');
      if (back) back.href = sectorUrl;
      const tabSector = document.getElementById('tab-sector');
      if (tabSector) tabSector.href = sectorUrl;
      const tabInv = document.getElementById('tab-inventory');
      if (tabInv) tabInv.href = 'inventory.html';
    } catch (e) { console.warn('[player] updateLinks error:', e); }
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
      ensureEquipment(player);
      recalcStats(player);
      updateLinks();
      renderAll();
      persist();

      KV7.onStateChange(function (payload) {
        if (payload && payload.type === 'logout') {
          window.location.replace('auth.html');
          return;
        }
        try {
          const fresh = safe();
          Object.assign(player, fresh.player);
          ctx.users = fresh.users;
          ctx.currentUsername = fresh.currentUsername;
          updateLinks();
          renderAll();
        } catch (e) {
          console.error('[player] onStateChange error:', e);
        }
      });

      const logoutEl = document.getElementById('link-logout');
      if (logoutEl) {
        logoutEl.addEventListener('click', async function (e) {
          e.preventDefault();
          try {
            KV7.flushPendingSave();
            persist();
            await KV7.apiLogout();
          } catch (_) {}
          window.location.replace('auth.html');
        });
      }

      window.addEventListener('pagehide', function () {
        try { KV7.flushPendingSave(); persist(); } catch (_) {}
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
            const el = document.getElementById('top-username');
            if (el) el.textContent = me.displayName;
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
              ensureEquipment(player);
              recalcStats(player);
              updateLinks();
              renderAll();
            }
          }
        } catch (e) {
          console.error('[player] guardSession error:', e);
        }
      })();
    } catch (e) {
      console.error('[player] boot error:', e);
      const meta = document.getElementById('player-meta');
      if (meta) meta.textContent = 'Ошибка инициализации: ' + (e && e.message ? e.message : e);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();