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

  const icon = (kind, name, cls, size) => window.kv7Icon ? window.kv7Icon(kind, name, cls, size) : '•';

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

  function persistLocal() {
    try {
      const cells = KV7.readJson(CELLS_KEY, {});
      KV7.savePlayer(ctx, { cells: cells });
      KV7.broadcastStateChange('player');
    } catch (e) { console.warn('[player] persist error:', e); }
  }

  function setLog(text) {
    const el = document.getElementById('player-log');
    if (el) el.textContent = text;
  }

  function sendPlayerAction(action, payload) {
    if (!KV7.isOnline || !KV7.isOnline()) {
      setLog('Нет соединения с сервером.');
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
        setLog(map[m] || 'Действие отклонено сервером.');
        return;
      }
      if (res.data && res.data.player) {
        Object.assign(player, res.data.player);
        ensureEquipment(player);
        recalcStats(player);
      }
      setLog((res.data && res.data.message) || 'Готово.');
      renderAll();
      persistLocal();
    }).catch(function () {
      setLog('Нет соединения с сервером.');
    });
  }

  function hashString(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function renderAvatar(name) {
    const el = document.getElementById('avatar');
    if (!el) return;
    const h = hashString(String(name || 'Рейдер'));
    const hue = h % 360;
    const colorA = 'hsl(' + hue + ', 35%, 38%)';
    const colorB = 'hsl(' + ((hue + 40) % 360) + ', 30%, 22%)';
    const eye = 'hsl(' + ((hue + 180) % 360) + ', 70%, 60%)';
    el.innerHTML =
      '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">' +
      '<defs><radialGradient id="bg" cx="30%" cy="30%" r="80%">' +
      '<stop offset="0%" stop-color="' + colorA + '"/>' +
      '<stop offset="100%" stop-color="' + colorB + '"/>' +
      '</radialGradient></defs>' +
      '<rect width="64" height="64" fill="url(#bg)"/>' +
      '<path d="M8 64 C8 48, 20 42, 32 42 C44 42, 56 48, 56 64 Z" fill="#2a2f24"/>' +
      '<path d="M32 8 C22 8, 17 15, 17 24 C17 31, 21 37, 27 39 L37 39 C43 37, 47 31, 47 24 C47 15, 42 8, 32 8 Z" fill="#3d4434"/>' +
      '<path d="M32 12 C24 12, 21 17, 21 24 C21 30, 24 35, 29 37 L35 37 C40 35, 43 30, 43 24 C43 17, 40 12, 32 12 Z" fill="#151813"/>' +
      '<path d="M24 22 C24 20, 40 20, 40 22 L39 30 C38 33, 36 35, 32 35 C28 35, 26 33, 25 30 Z" fill="#22261e"/>' +
      '<circle cx="27" cy="24" r="3" fill="' + eye + '"/>' +
      '<circle cx="37" cy="24" r="3" fill="' + eye + '"/>' +
      '<circle cx="26.2" cy="23.2" r="0.9" fill="#fff"/>' +
      '<circle cx="36.2" cy="23.2" r="0.9" fill="#fff"/>' +
      '<circle cx="32" cy="33" r="4" fill="#3a4032"/>' +
      '<circle cx="32" cy="33" r="1.8" fill="#0e100c"/>' +
      '</svg>';
  }

  function renderHeader() {
    const nameEl = document.getElementById('top-username');
    if (nameEl) nameEl.textContent = player.username || 'Игрок';
    const metaEl = document.getElementById('player-meta');
    if (metaEl) metaEl.textContent = 'Сектор [' + player.x + ', ' + player.y + '] • Фракция: ' + (player.faction || '—');
    const badge = document.getElementById('faction-badge');
    if (badge) {
      badge.innerHTML = icon('faction', player.faction || 'Свободные', '', 'sm') +
        ' ' + nameSafe(player.faction || 'Свободные');
    }
    renderAvatar(player.username || 'Рейдер');
  }

  function renderBars() {
    const hpPct = Math.max(0, Math.min(100, (Number(player.hp) || 0) / Math.max(1, Number(player.maxHp) || 1) * 100));
    const ePct = Math.max(0, Math.min(100, Number(player.energy) || 0));
    const hPct = Math.max(0, Math.min(100, Number(player.hunger) || 0));
    const tPct = Math.max(0, Math.min(100, Number(player.thirst) || 0));
    const setBar = function (id, val) {
      const el = document.getElementById(id);
      if (el) el.style.width = val + '%';
    };
    setBar('bar-hp', hpPct);
    setBar('bar-energy', ePct);
    setBar('bar-hunger', hPct);
    setBar('bar-thirst', tPct);
    const sHp = document.getElementById('stat-hp');
    if (sHp) sHp.textContent = player.hp + '/' + player.maxHp;
    const sE = document.getElementById('stat-energy');
    if (sE) sE.textContent = Math.round(Number(player.energy) || 0);
    const sH = document.getElementById('stat-hunger');
    if (sH) sH.textContent = Math.round(Number(player.hunger) || 0);
    const sT = document.getElementById('stat-thirst');
    if (sT) sT.textContent = Math.round(Number(player.thirst) || 0);
    const lE = document.querySelector('.bar-label[data-stat="energy"]');
    if (lE) lE.innerHTML = icon('stat', 'energy', '', 'sm');
    const lH = document.querySelector('.bar-label[data-stat="hunger"]');
    if (lH) lH.innerHTML = icon('stat', 'hunger', '', 'sm');
    const lT = document.querySelector('.bar-label[data-stat="thirst"]');
    if (lT) lT.innerHTML = icon('stat', 'thirst', '', 'sm');
    const lHp = document.querySelector('.bar-label[data-stat="hp"]');
    if (lHp) lHp.innerHTML = '♥';
  }

  function renderSlots() {
    ensureEquipment(player);
    const slots = [
      { slot: 'weapon', label: 'Оружие', icon: '⚔' },
      { slot: 'armor', label: 'Броня', icon: '🛡' },
      { slot: 'device', label: 'Прибор', icon: '📡' }
    ];
    slots.forEach(function (s) {
      const slotEl = document.querySelector('.slot[data-slot="' + s.slot + '"]');
      if (!slotEl) return;
      const item = player.equipment[s.slot];
      if (item) {
        slotEl.classList.remove('empty');
        slotEl.innerHTML =
          icon('item', item.name, '', 'lg') +
          '<div class="slot-label">' + s.label + '</div>' +
          '<div class="slot-item">' + nameSafe(item.name) + '</div>';
      } else {
        slotEl.classList.add('empty');
        slotEl.innerHTML =
          '<div class="slot-icon">' + s.icon + '</div>' +
          '<div class="slot-label">' + s.label + '</div>' +
          '<div class="slot-item">—</div>';
      }
    });
  }

  function renderStats() {
    const atk = document.getElementById('stat-atk');
    if (atk) atk.textContent = player.atk;
    const money = document.getElementById('stat-money');
    if (money) money.innerHTML = icon('stat', 'money', '', 'sm') + ' ' + player.money;
    const maxhp = document.getElementById('stat-maxhp');
    if (maxhp) maxhp.textContent = player.maxHp;
    const sSearch = document.getElementById('skill-search');
    if (sSearch) sSearch.textContent = player.skills.search;
    const sOrient = document.getElementById('skill-orient');
    if (sOrient) sOrient.textContent = player.skills.orient;
    const tCount = document.getElementById('talent-count');
    if (tCount) tCount.textContent = Object.values(player.talents || {}).filter(Boolean).length;
  }

  function renderBag() {
    const box = document.getElementById('bag-list');
    if (!box) return;
    const meta = document.getElementById('bag-meta');
    if (meta) meta.textContent = player.bag.length + ' / ' + BAG_CAPACITY;
    box.innerHTML = '';
    for (let i = 0; i < BAG_CAPACITY; i++) {
      const item = player.bag[i];
      const cell = document.createElement('div');
      cell.className = 'bag-cell' + (item ? '' : ' empty') + (item && item.rare ? ' rare' : '');
      if (item) {
        cell.innerHTML = icon('item', item.name, '', 'sm') +
          '<div class="item-name">' + nameSafe(item.name) + '</div>';
        cell.title = item.name + (item.desc ? ' — ' + item.desc : '');
        cell.onclick = function () {
          sendPlayerAction('use-item', { index: i });
        };
      } else {
        cell.innerHTML = '<div class="item-icon">·</div>';
      }
      box.appendChild(cell);
    }
  }

  function renderAll() {
    ensureEquipment(player);
    recalcStats(player);
    renderHeader();
    renderBars();
    renderSlots();
    renderStats();
    renderBag();
  }

  function updateLinks() {
    try {
      const sectorUrl = KV7.buildSectorUrl(player.x, player.y);
      const back = document.getElementById('link-back');
      if (back) back.href = sectorUrl;
    } catch (e) { console.warn('[player] updateLinks error:', e); }
  }

  function boot() {
    try {
      if (!KV7.isOnline()) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.replace('auth.html?next=' + next + '&reason=offline');
        return;
      }

      player = KV7.normalizePlayer(null, null);
      ctx = { player: player, users: {}, currentUsername: null, isGuestFallback: false };

      renderAll();

      KV7.onStateChange(function (payload) {
        if (payload && payload.type === 'logout') {
          window.location.replace('auth.html');
          return;
        }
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
          const el = document.getElementById('top-username');
          if (el) el.textContent = me.displayName;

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

          ensureEquipment(player);
          recalcStats(player);
          updateLinks();
          renderAll();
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