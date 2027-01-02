/* ============================================================
   КВАДРАТ-7 — общий модуль (server-authoritative, без localStorage для игрока)
   ============================================================ */
(function (global) {
  'use strict';

  const KV7_VERSION = '2.4.0';

  const API_BASE = '';

  async function apiRegister(email, password, displayName) {
    const r = await fetch(`${API_BASE}/api/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName }),
      credentials: 'include'
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'register_failed');
    return data;
  }

  async function apiLogin(email, password) {
    const r = await fetch(`${API_BASE}/api/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      credentials: 'include'
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'login_failed');
    return data;
  }

  async function apiLogout() {
    flushPendingSave();
    try { await fetch(`${API_BASE}/api/logout`, { method: 'POST', credentials: 'include' }); } catch (_) {}
    try { removeKey(KEYS.CURRENT_USER); } catch (_) {}
    if (channel) {
      try { channel.postMessage({ type: 'logout', tabId: TAB_ID }); } catch (_) {}
    }
    if (primaryStorage) {
      try {
        primaryStorage.setItem('kvadrat7_sync_ping', JSON.stringify({ type: 'logout', tabId: TAB_ID }));
        primaryStorage.removeItem('kvadrat7_sync_ping');
      } catch (_) {}
    }
  }

  async function apiMe() {
    if (!navigator.onLine) return undefined;
    try {
      const r = await fetch(`${API_BASE}/api/me`, { credentials: 'include' });
      if (r.status === 401 || r.status === 403) return null;
      if (!r.ok) throw new Error(`api_me_${r.status}`);
      return await r.json();
    } catch (e) { console.warn('[KV7] apiMe error:', e && e.message); return undefined; }
  }

  async function apiGetPlayer() {
    if (!navigator.onLine) return undefined;
    try {
      const r = await fetch(`${API_BASE}/api/player`, { credentials: 'include' });
      if (r.status === 401 || r.status === 403) return null;
      if (!r.ok) throw new Error(`api_player_${r.status}`);
      const data = await r.json();
      if (data.player === null || data.player === undefined) return undefined;
      return data.player;
    } catch (e) { console.warn('[KV7] apiGetPlayer error:', e && e.message); return undefined; }
  }

  function apiSavePlayerDebounced(player) {
    if (player && typeof player === 'object') player.savedAt = Date.now();
  }

  function flushPendingSave() {}

  async function apiGameTicket() {
    if (!navigator.onLine) return undefined;
    try {
      const r = await fetch(`${API_BASE}/api/game-ticket`, { method: 'POST', credentials: 'include' });
      if (r.status === 401 || r.status === 403) return null;
      if (!r.ok) return undefined;
      const data = await r.json();
      return data.ticket || undefined;
    } catch (e) { console.warn('[KV7] apiGameTicket error:', e && e.message); return undefined; }
  }

  const KEYS = {
    USERS: 'kvadrat7_users_v1',
    CURRENT_USER: 'kvadrat7_current_user_v1',
    GUEST: 'kvadrat7_guest_v1',
    CELLS: 'kvadrat7_cells_v1',
    RADIO: 'kvadrat7_radio_v1',
    FLASH: 'kvadrat7_flash_v1',
    FLASH_SEEN: 'kvadrat7_flash_seen_v1',
    SCROLL: 'kvadrat7_scroll_v1',
    SECTOR_PAGE: 'kvadrat7_sector_page_v1',
    SETTINGS: 'kvadrat7_settings_v1'
  };

  const CONST = {
    MAP_SIZE: 100, RADAR_RADIUS: 2, BAG_CAPACITY: 12,
    BAG_ITEM_PENALTY_MS: 150, SPAWN_INTERVAL_MS: 30000,
    MOVE_TICK_MS: 80, REGION_STEP: 6, MAX_SKILL_LEVEL: 10,
    MAX_TERRAIN_MS: 3600, MAX_MOVE_DURATION_MS: 3600 + 12 * 150,
    MAX_SEARCH_DURATION_MS: 5000,
    DEFAULT_CELL_MSG: 'Сектор не осмотрен. Нажмите «Осмотреться», чтобы найти добычу.'
  };

  const DEFAULT_SETTINGS = { sound: true, vibration: true, dust: true, showCoords: true, autoCenter: true };

  let storageAvailable = true;
  const primaryStorage = (() => {
    try { const k = '__kv7_test__'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return localStorage; }
    catch (_) { storageAvailable = false; }
    try { const k = '__kv7_test__'; sessionStorage.setItem(k, '1'); sessionStorage.removeItem(k); return sessionStorage; }
    catch (_) { return null; }
  })();

  function isStorageAvailable() { return storageAvailable; }
  function isOnline() { return navigator.onLine !== false; }

  function readJson(key, fallback) {
    if (!primaryStorage) return fallback;
    try {
      const raw = primaryStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed != null ? parsed : fallback;
    } catch (_) { storageAvailable = false; return fallback; }
  }
  function writeJson(key, value) {
    if (!primaryStorage) return;
    try { primaryStorage.setItem(key, JSON.stringify(value)); } catch (_) { storageAvailable = false; }
  }
  function readString(key) {
    if (!primaryStorage) return null;
    try { return primaryStorage.getItem(key); } catch (_) { storageAvailable = false; return null; }
  }
  function writeString(key, value) {
    if (!primaryStorage) return;
    try { primaryStorage.setItem(key, String(value)); } catch (_) { storageAvailable = false; }
  }
  function removeKey(key) {
    if (!primaryStorage) return;
    try { primaryStorage.removeItem(key); } catch (_) { storageAvailable = false; }
  }

  function loadSettings() {
    const raw = readJson(KEYS.SETTINGS, null);
    if (!raw || typeof raw !== 'object') return Object.assign({}, DEFAULT_SETTINGS);
    return {
      sound: raw.sound !== false, vibration: raw.vibration !== false,
      dust: raw.dust !== false, showCoords: raw.showCoords !== false,
      autoCenter: raw.autoCenter !== false
    };
  }

  function saveSettings(settings) {
    const safe = {
      sound: settings.sound !== false, vibration: settings.vibration !== false,
      dust: settings.dust !== false, showCoords: settings.showCoords !== false,
      autoCenter: settings.autoCenter !== false
    };
    writeJson(KEYS.SETTINGS, safe);
    return safe;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const nameSafe = escapeHtml;

  function isAdjacentOrSame(nx, ny, cx, cy) {
    return Math.abs(nx - cx) + Math.abs(ny - cy) <= 1;
  }

  const BASE_ATK = 15;
  const BASE_MAX_HP = 100;

  function createDefaultPlayer(username, faction) {
    const f = faction || 'Свободные';
    let maxHp = BASE_MAX_HP, atk = BASE_ATK, money = 20;
    if (f === 'Контур') maxHp = 120;
    if (f === 'Искры') atk = 18;
    if (f === 'Тень') money = 100;
    return {
      username: username || 'Гость', faction: f,
      hp: maxHp, maxHp: maxHp, atk: atk, bonusAtk: 0, money: money,
      energy: 100, maxEnergy: 100,
      hunger: 100, thirst: 100,
      lastVitalAt: Date.now(),
      x: 0, y: 0, bag: [],
      equipment: { weapon: null, armor: null, device: null },
      skills: { search: 1, searchXp: 0, orient: 1, orientXp: 0 },
      talents: { pathfinder: false, scavenger: false, keenEye: false },
      talentPoints: 1, pendingMove: null, pendingSearch: null,
      lastMsg: CONST.DEFAULT_CELL_MSG, savedAt: 0
    };
  }

  function recalcStatsFromEquipment(p) {
    if (!p || typeof p !== 'object') return;
    let atk = BASE_ATK;
    let maxHp = BASE_MAX_HP;
    if (p.faction === 'Контур') maxHp += 20;
    if (p.faction === 'Искры') atk += 3;
    atk += Number(p.bonusAtk) || 0;
    const eq = p.equipment || {};
    for (const slot of ['weapon', 'armor', 'device']) {
      const it = eq[slot];
      if (!it || typeof it !== 'object') continue;
      if (slot === 'weapon') atk += Number(it.val) || 0;
      if (slot === 'armor') maxHp += Number(it.val) || 0;
    }
    const hunger = Number(p.hunger) || 100;
    const thirst = Number(p.thirst) || 100;
    if (hunger < 30) atk = Math.max(1, Math.round(atk * 0.8));
    if (thirst < 30) atk = Math.max(1, Math.round(atk * 0.85));
    p.atk = Math.max(1, atk);
    p.maxHp = Math.max(20, maxHp);
    if (!Number.isFinite(Number(p.hp))) p.hp = p.maxHp;
    p.hp = Math.min(Math.max(0, Number(p.hp)), p.maxHp);
  }

  function normalizePlayer(player, username) {
    const p = (player && typeof player === 'object') ? player : createDefaultPlayer(username);
    p.username = p.username || username || 'Гость';
    p.faction = p.faction || 'Свободные';
    p.bag = Array.isArray(p.bag) ? p.bag.slice(0, CONST.BAG_CAPACITY) : [];
    p.maxHp = Number(p.maxHp) || BASE_MAX_HP;
    p.hp = Number.isFinite(Number(p.hp)) ? Number(p.hp) : p.maxHp;
    p.atk = Number(p.atk) || BASE_ATK;
    p.bonusAtk = Math.max(0, Number(p.bonusAtk) || 0);
    p.money = Number(p.money) || 0;
    p.energy = Math.max(0, Math.min(100, Number.isFinite(Number(p.energy)) ? Number(p.energy) : 100));
    p.hunger = Math.max(0, Math.min(100, Number.isFinite(Number(p.hunger)) ? Number(p.hunger) : 100));
    p.thirst = Math.max(0, Math.min(100, Number.isFinite(Number(p.thirst)) ? Number(p.thirst) : 100));
    p.lastVitalAt = Number(p.lastVitalAt) || Date.now();
    p.x = Math.max(0, Math.min(CONST.MAP_SIZE - 1, Number.isFinite(Number(p.x)) ? Number(p.x) : 0));
    p.y = Math.max(0, Math.min(CONST.MAP_SIZE - 1, Number.isFinite(Number(p.y)) ? Number(p.y) : 0));
    if (!p.equipment || typeof p.equipment !== 'object') p.equipment = {};
    if (!('weapon' in p.equipment)) p.equipment.weapon = null;
    if (!('armor' in p.equipment)) p.equipment.armor = null;
    if (!('device' in p.equipment)) p.equipment.device = null;
    for (const slot of ['weapon', 'armor', 'device']) {
      const v = p.equipment[slot];
      if (v !== null && (typeof v !== 'object' || Array.isArray(v))) p.equipment[slot] = null;
    }
    if (!p.skills || typeof p.skills !== 'object') p.skills = {};
    p.skills.search = Math.max(1, Math.min(CONST.MAX_SKILL_LEVEL, Number(p.skills.search) || 1));
    p.skills.searchXp = Math.max(0, Number(p.skills.searchXp) || 0);
    p.skills.orient = Math.max(1, Math.min(CONST.MAX_SKILL_LEVEL, Number(p.skills.orient) || 1));
    p.skills.orientXp = Math.max(0, Number(p.skills.orientXp) || 0);
    if (!p.talents || typeof p.talents !== 'object') p.talents = {};
    p.talents.pathfinder = Boolean(p.talents.pathfinder);
    p.talents.scavenger = Boolean(p.talents.scavenger);
    p.talents.keenEye = Boolean(p.talents.keenEye);
    p.talentPoints = Number.isFinite(Number(p.talentPoints)) ? Math.max(0, Number(p.talentPoints)) : 1;
    p.lastMsg = CONST.DEFAULT_CELL_MSG;
    p.savedAt = Number(p.savedAt) || 0;
    recalcStatsFromEquipment(p);
    return p;
  }

  function loadPlayer() {
    // Прогресс больше не читается из localStorage — он на сервере.
    // Возвращаем дефолтного игрока; реальные данные придут через apiGetPlayer().
    return { player: normalizePlayer(null, null), users: {}, currentUsername: null, isGuestFallback: false };
  }

  function safeLoadPlayer() {
    try {
      return loadPlayer();
    } catch (e) {
      console.error('[KV7] safeLoadPlayer error:', e);
      const p = createDefaultPlayer(null);
      return { player: p, users: {}, currentUsername: null, isGuestFallback: false };
    }
  }

  function savePlayer(ctx, extra) {
    // Прогресс сохраняется сервером. Оставляем только cells (для совместимости).
    if (extra && extra.cells) writeJson(KEYS.CELLS, extra.cells);
  }

  function grantSkillXp(player, kind, amount) {
    if (!player || !player.skills) return false;
    if (kind === 'search') {
      if (player.skills.search >= CONST.MAX_SKILL_LEVEL) return false;
      player.skills.searchXp += amount;
      const req = player.skills.search * 3;
      if (player.skills.searchXp >= req) {
        player.skills.searchXp -= req; player.skills.search += 1;
        player.talentPoints += 1; return true;
      }
      return false;
    }
    if (kind === 'orient') {
      if (player.skills.orient >= CONST.MAX_SKILL_LEVEL) return false;
      player.skills.orientXp += amount;
      const req = player.skills.orient * 5;
      if (player.skills.orientXp >= req) {
        player.skills.orientXp -= req; player.skills.orient += 1;
        player.talentPoints += 1; return true;
      }
      return false;
    }
    return false;
  }

  function getValidPendingMove(player, originX, originY) {
    if (!player || !player.pendingMove) return null;
    const pm = player.pendingMove;
    if (!pm || typeof pm !== 'object') return null;
    const toX = Number(pm.toX); const toY = Number(pm.toY);
    const startedAt = Number(pm.startedAt); const endsAt = Number(pm.endsAt);
    if (!Number.isInteger(toX) || !Number.isInteger(toY) ||
      toX < 0 || toY < 0 || toX >= CONST.MAP_SIZE || toY >= CONST.MAP_SIZE ||
      !Number.isFinite(startedAt) || !Number.isFinite(endsAt) ||
      endsAt <= startedAt || endsAt - startedAt > CONST.MAX_MOVE_DURATION_MS + 1000 ||
      endsAt - Date.now() > CONST.MAX_MOVE_DURATION_MS + 1000) return null;
    if (!isAdjacentOrSame(toX, toY, originX, originY)) return null;
    if (toX === originX && toY === originY) return null;
    return { toX: toX, toY: toY, startedAt: startedAt, endsAt: endsAt };
  }

  function getValidPendingSearch(player, curX, curY) {
    if (!player || !player.pendingSearch) return null;
    const ps = player.pendingSearch;
    if (!ps || typeof ps !== 'object') return null;
    const sx = Number(ps.x); const sy = Number(ps.y);
    const startedAt = Number(ps.startedAt); const endsAt = Number(ps.endsAt);
    if (sx !== curX || sy !== curY ||
      !Number.isFinite(startedAt) || !Number.isFinite(endsAt) ||
      endsAt <= startedAt || endsAt - startedAt > CONST.MAX_SEARCH_DURATION_MS + 1000 ||
      endsAt - Date.now() > CONST.MAX_SEARCH_DURATION_MS + 1000) return null;
    return { x: sx, y: sy, startedAt: startedAt, endsAt: endsAt };
  }

  function finalizeMoveIfDue(player, now) {
    if (!player) return { moved: false, leveledOrient: false, x: 0, y: 0 };
    const pm = player.pendingMove;
    if (!pm || typeof pm !== 'object') return { moved: false, leveledOrient: false, x: player.x, y: player.y };
    const t = now == null ? Date.now() : now;
    if (t < Number(pm.endsAt)) return { moved: false, leveledOrient: false, x: player.x, y: player.y };
    const toX = Number(pm.toX); const toY = Number(pm.toY);
    player.pendingMove = null; player.x = toX; player.y = toY;
    const leveledOrient = grantSkillXp(player, 'orient', 1);
    return { moved: true, leveledOrient: leveledOrient, x: toX, y: toY };
  }

  function tickVitals(p) {
    if (!p || typeof p !== 'object') return { hunger: 100, thirst: 100, energy: 100, damaged: 0 };
    const now = Date.now();
    const last = Number(p.lastVitalAt) || now;
    const dt = Math.max(0, (now - last) / 1000);
    if (dt < 1) return { hunger: p.hunger || 100, thirst: p.thirst || 100, energy: p.energy || 100, damaged: 0 };
    p.lastVitalAt = now;

    const hungerLoss = dt / 30;
    const thirstLoss = dt / 25;
    p.hunger = Math.max(0, (Number(p.hunger) || 100) - hungerLoss);
    p.thirst = Math.max(0, (Number(p.thirst) || 100) - thirstLoss);

    const busy = Boolean(p.pendingMove || p.pendingSearch);
    if (!busy) {
      p.energy = Math.min(100, (Number(p.energy) || 0) + dt * 1);
    } else {
      p.energy = Math.max(0, (Number(p.energy) || 0));
    }

    let damaged = 0;
    if (p.hunger <= 0 || p.thirst <= 0) {
      damaged = Math.max(1, Math.round(dt));
      p.hp = Math.max(0, (Number(p.hp) || 0) - damaged);
    }
    return { hunger: p.hunger, thirst: p.thirst, energy: p.energy, damaged: damaged };
  }

  function spendEnergy(p, amount) {
    if (!p) return false;
    const e = Number(p.energy) || 0;
    if (e < amount) return false;
    p.energy = Math.max(0, e - amount);
    return true;
  }

  function restoreEnergy(p, amount) {
    if (!p) return;
    p.energy = Math.min(100, (Number(p.energy) || 0) + amount);
  }

  function buildSectorUrl(tx, ty) {
    let base = 'game.html';
    try { const saved = sessionStorage.getItem(KEYS.SECTOR_PAGE); if (saved) base = saved; } catch (_) {}
    try {
      const url = new URL(base, window.location.href);
      url.search = '?x=' + tx + '&y=' + ty; url.hash = '';
      return url.toString();
    } catch (_) { return 'game.html?x=' + tx + '&y=' + ty; }
  }

  function rememberSectorPage() {
    try {
      const base = window.location.href.split('?')[0].split('#')[0];
      sessionStorage.setItem(KEYS.SECTOR_PAGE, base);
    } catch (_) {}
  }

  function saveScrollPosition() {
    try { sessionStorage.setItem(KEYS.SCROLL, String(Math.round(window.scrollY || 0))); } catch (_) {}
  }
  function restoreScrollPosition() {
    try {
      const raw = sessionStorage.getItem(KEYS.SCROLL);
      if (raw === null) return;
      const saved = Number(raw);
      if (Number.isFinite(saved) && saved >= 0) window.scrollTo(0, saved);
    } catch (_) {}
  }

  function findVisibleAnchor(preferredEl) {
    if (preferredEl && document.contains(preferredEl)) {
      const r = preferredEl.getBoundingClientRect();
      if (r.bottom > 0 && r.top < window.innerHeight) return preferredEl;
    }
    const boxes = document.querySelectorAll('fieldset.box, .box');
    for (const box of boxes) { const r = box.getBoundingClientRect(); if (r.top >= 0 && r.top < window.innerHeight) return box; }
    for (const box of boxes) { const r = box.getBoundingClientRect(); if (r.bottom > 24 && r.top < window.innerHeight) return box; }
    return null;
  }

  function runWithStableScroll(fn, preferredAnchor) {
    const startScrollY = window.scrollY;
    if (startScrollY <= 2) {
      fn();
      saveScrollPosition();
      return;
    }
    const anchor = findVisibleAnchor(preferredAnchor);
    const beforeTop = anchor ? anchor.getBoundingClientRect().top : null;
    fn();
    if (anchor && beforeTop !== null && document.contains(anchor)) {
      const delta = anchor.getBoundingClientRect().top - beforeTop;
      if (Math.abs(delta) >= 2) window.scrollBy(0, delta);
    } else {
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const target = Math.min(startScrollY, maxScroll);
      if (Math.abs(window.scrollY - target) >= 2) window.scrollTo(0, target);
    }
    saveScrollPosition();
  }

  function makeFlashId() { return Date.now() + '_' + Math.random().toString(36).slice(2, 8); }

  function setFlashMessage(text) {
    if (!text) return;
    try { sessionStorage.setItem(KEYS.FLASH, JSON.stringify({ id: makeFlashId(), text: text })); } catch (_) {}
  }
  function consumeFlashMessage() {
    try {
      const raw = sessionStorage.getItem(KEYS.FLASH);
      sessionStorage.removeItem(KEYS.FLASH);
      if (!raw) return '';
      const data = JSON.parse(raw);
      if (!data || !data.text) return '';
      const seen = sessionStorage.getItem(KEYS.FLASH_SEEN);
      if (data.id && seen === data.id) return '';
      if (data.id) sessionStorage.setItem(KEYS.FLASH_SEEN, data.id);
      return String(data.text);
    } catch (_) { return ''; }
  }
  function clearFlashMessage() {
    try { sessionStorage.removeItem(KEYS.FLASH); sessionStorage.removeItem(KEYS.FLASH_SEEN); } catch (_) {}
  }

  const TAB_ID = 'tab_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  let currentSource = 'unknown';
  const channel = (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('kvadrat7_sync') : null;
  const stateListeners = new Set();
  let lastStateSignature = '';

  function computeStateSignature() {
    try {
      if (!primaryStorage) return '';
      const keys = [KEYS.USERS, KEYS.CELLS, KEYS.RADIO, KEYS.SETTINGS];
      let h = 2166136261;
      for (const k of keys) {
        const s = primaryStorage.getItem(k) || '';
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
        h ^= 0x1f; h = Math.imul(h, 16777619);
      }
      return String(h >>> 0);
    } catch (_) { return ''; }
  }

  function broadcastStateChange(source) {
    const src = source || 'unknown';
    currentSource = src;
    const payload = { type: 'state-changed', source: src, tabId: TAB_ID, ts: Date.now() };
    if (channel) { try { channel.postMessage(payload); } catch (_) {} }
    if (!channel && primaryStorage) {
      try {
        primaryStorage.setItem('kvadrat7_sync_ping', JSON.stringify(payload));
        primaryStorage.removeItem('kvadrat7_sync_ping');
      } catch (_) {}
    }
  }

  function onStateChange(handler) {
    if (typeof handler !== 'function') return function () {};
    stateListeners.add(handler);
    return function () { stateListeners.delete(handler); };
  }

  function notifyStateListeners(payload) {
    if (payload && payload.type === 'logout') {
      stateListeners.forEach(function (fn) {
        try { fn(payload); } catch (e) { console.error('[KV7 sync] listener error:', e); }
      });
      return;
    }
    const sig = computeStateSignature();
    if (sig === lastStateSignature) return;
    lastStateSignature = sig;
    stateListeners.forEach(function (fn) {
      try { fn(payload); } catch (e) { console.error('[KV7 sync] listener error:', e); }
    });
  }

  if (channel) {
    channel.addEventListener('message', function (e) {
      const data = e.data;
      if (!data) return;
      if (data.type === 'logout') {
        try { removeKey(KEYS.CURRENT_USER); } catch (_) {}
        notifyStateListeners({ type: 'logout' });
        return;
      }
      if (data.type !== 'state-changed') return;
      if (data.tabId === TAB_ID) return;
      currentSource = data.source || 'unknown';
      notifyStateListeners(data);
    });
  }

  window.addEventListener('storage', function (e) {
    if (!e.key) return;
    if (e.key === 'kvadrat7_sync_ping' && e.newValue) {
      try {
        const data = JSON.parse(e.newValue);
        if (data && data.type === 'logout') {
          try { removeKey(KEYS.CURRENT_USER); } catch (_) {}
          notifyStateListeners({ type: 'logout' });
          return;
        }
      } catch (_) {}
    }
    const isGameKey = e.key === KEYS.USERS || e.key === KEYS.CELLS ||
      e.key === KEYS.RADIO || e.key === KEYS.SETTINGS || e.key === 'kvadrat7_sync_ping';
    if (!isGameKey) return;
    if (channel && e.key === 'kvadrat7_sync_ping') return;
    notifyStateListeners({ type: 'state-changed', source: 'storage', via: 'storage' });
  });

  global.KV7 = {
    VERSION: KV7_VERSION,
    KEYS: KEYS, CONST: CONST, API_BASE: API_BASE,
    apiRegister: apiRegister, apiLogin: apiLogin, apiLogout: apiLogout, apiMe: apiMe,
    apiGetPlayer: apiGetPlayer, apiSavePlayerDebounced: apiSavePlayerDebounced,
    flushPendingSave: flushPendingSave, apiGameTicket: apiGameTicket,
    isStorageAvailable: isStorageAvailable, isOnline: isOnline,
    readJson: readJson, writeJson: writeJson, readString: readString,
    writeString: writeString, removeKey: removeKey,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS, loadSettings: loadSettings, saveSettings: saveSettings,
    escapeHtml: escapeHtml, nameSafe: nameSafe, isAdjacentOrSame: isAdjacentOrSame,
    createDefaultPlayer: createDefaultPlayer, normalizePlayer: normalizePlayer,
    recalcStatsFromEquipment: recalcStatsFromEquipment,
    loadPlayer: loadPlayer, safeLoadPlayer: safeLoadPlayer, savePlayer: savePlayer,
    grantSkillXp: grantSkillXp,
    getValidPendingMove: getValidPendingMove,
    getValidPendingSearch: getValidPendingSearch,
    finalizeMoveIfDue: finalizeMoveIfDue,
    tickVitals: tickVitals,
    spendEnergy: spendEnergy,
    restoreEnergy: restoreEnergy,
    buildSectorUrl: buildSectorUrl, rememberSectorPage: rememberSectorPage,
    saveScrollPosition: saveScrollPosition, restoreScrollPosition: restoreScrollPosition,
    findVisibleAnchor: findVisibleAnchor, runWithStableScroll: runWithStableScroll,
    setFlashMessage: setFlashMessage, consumeFlashMessage: consumeFlashMessage,
    clearFlashMessage: clearFlashMessage,
    TAB_ID: TAB_ID, broadcastStateChange: broadcastStateChange,
    onStateChange: onStateChange, computeStateSignature: computeStateSignature,
    getCurrentSource: function () { return currentSource; }
  };

  console.log('[KV7] common.js v' + KV7_VERSION + ' loaded (server-authoritative)');

  (function () {
    'use strict';

    var DURATION = 280;

    function fadeIn() {
      document.body.classList.add('page-entering');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          document.body.classList.remove('page-entering');
          document.body.classList.add('page-entered');
        });
      });
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fadeIn);
    } else {
      fadeIn();
    }

    function isInternal(href) {
      if (!href) return false;
      if (href.charAt(0) === '#') return false;
      if (/^(mailto:|tel:|javascript:)/i.test(href)) return false;
      try {
        var url = new URL(href, window.location.href);
        return url.origin === window.location.origin;
      } catch (e) { return false; }
    }

    document.addEventListener('click', function (e) {
      if (e.defaultPrevented) return;
      if (e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      var target = e.target;
      if (!target || typeof target.closest !== 'function') return;
      var link = target.closest('a[href]');
      if (!link) return;
      if (link.target && link.target !== '_self') return;
      if (link.hasAttribute('download')) return;
      if (!isInternal(link.getAttribute('href'))) return;

      try {
        var url = new URL(link.href, window.location.href);
        if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      } catch (err) { /* ignore */ }

      e.preventDefault();
      var href = link.href;
      document.body.classList.add('page-leaving');
      setTimeout(function () { window.location.href = href; }, DURATION);
    });

    window.addEventListener('pageshow', function (e) {
      if (e.persisted) {
        document.body.classList.remove('page-leaving', 'page-entering');
        document.body.classList.add('page-entered');
      }
    });
  })();
})(window);(function () {
  'use strict';
  if (typeof KV7 === 'undefined') return;

  const BASE = 'assets/items/';

  const MAPS = {
    item: {
      'Обрез БМ-16': 'weapon_bm16.png',
      'АКС-74У': 'weapon_aks74u.png',
      'Плащ рейдера': 'armor_cloak.png',
      'Комбинезон «Заря»': 'armor_zarya.png',
      'Детектор «Отклик»': 'device_otklik.png',
      'Компас Сдвига': 'device_compass.png',
      'Бинт': 'heal_bandage.png',
      'Аптечка': 'heal_medkit.png',
      'Армейская аптечка': 'heal_army_medkit.png',
      'Автоаптечка': 'heal_auto_medkit.png',
      'Целебный сбор': 'heal_herb.png',
      'Патроны 5.45': 'atk_ammo.png',
      'Бронебойные 5.45': 'atk_ammo_ap.png',
      'Консервы': 'food_cans.png',
      'Вода': 'water_bottle.png',
      'Энергетик': 'energy_drink.png',
      'Армейский паёк': 'ration_army.png',
      'Осколок «Янтарь»': 'money_shard.png',
      'Ядро Сдвига': 'money_core.png',
      'Контейнер Сдвига': 'money_container.png',
      'Старые жетоны': 'money_tokens.png'
    },
    monster: {
      'Гончая Сдвига': 'monster_hound.png',
      'Падальщик': 'monster_scavenger.png',
      'Бронированный вепрь': 'monster_boar.png',
      'Прыгун': 'monster_leaper.png'
    },
    faction: {
      'Свободные': 'faction_free.png',
      'Контур': 'faction_kontur.png',
      'Искры': 'faction_iskry.png',
      'Тень': 'faction_ten.png'
    },
    biome: {
      'field': 'biome_field.png',
      'forest': 'biome_forest.png',
      'settlement': 'biome_settlement.png',
      'industrial': 'biome_industrial.png',
      'bunker': 'biome_bunker.png',
      'quarry': 'biome_quarry.png',
      'swamp': 'biome_swamp.png',
      'road': 'biome_road.png',
      'base': 'biome_base.png'
    },
    stat: {
      'energy': 'stat_energy.png',
      'hunger': 'stat_hunger.png',
      'thirst': 'stat_thirst.png',
      'money': 'stat_money.png'
    },
    talent: {
      'pathfinder': 'talent_pathfinder.png',
      'scavenger': 'talent_scavenger.png',
      'keenEye': 'talent_keen_eye.png'
    },
    radio: {
      'Пост-3': 'radio_post3.png',
      'Система': 'radio_system.png'
    }
  };

  const FALLBACKS = {
    item: function (name) {
      if (name && /Обрез|АКС|Оружие/.test(name)) return '⚔';
      if (name && /Плащ|Комбинезон|Броня/.test(name)) return '🛡';
      if (name && /Детектор|Компас|Прибор/.test(name)) return '📡';
      if (name && /Бинт|Аптеч|сбор/.test(name)) return '💊';
      if (name && /Патрон/.test(name)) return '🔫';
      if (name && /Консерв|паёк/.test(name)) return '🥫';
      if (name && /Вода/.test(name)) return '💧';
      if (name && /Энергет/.test(name)) return '⚡';
      if (name && /Осколок|Ядро|Контейнер|жетон/.test(name)) return '◈';
      return '•';
    },
    monster: function () { return '👹'; },
    faction: function () { return '◆'; },
    biome: function () { return '▦'; },
    stat: function (name) {
      if (name === 'energy') return '⚡';
      if (name === 'hunger') return '🍖';
      if (name === 'thirst') return '💧';
      if (name === 'money') return '◈';
      return '•';
    },
    talent: function () { return '★'; },
    radio: function () { return '📻'; }
  };

  function resolve(kind, name) {
    const map = MAPS[kind];
    if (!map) return '';
    const file = map[name];
    if (!file) return '';
    return BASE + file;
  }

  function fallbackChar(kind, name) {
    const fn = FALLBACKS[kind];
    return fn ? fn(name) : '•';
  }

  function itemImg(kind, name, cls, size) {
    const src = resolve(kind, name);
    const fb = fallbackChar(kind, name);
    const sz = size || 'md';
    const extra = cls ? ' ' + cls : '';
    if (!src) {
      return '<span class="kv7-icon kv7-icon-' + sz + ' kv7-fallback' + extra + '" aria-hidden="true">' + fb + '</span>';
    }
    return '<img class="kv7-icon kv7-icon-' + sz + ' kv7-img' + extra + '" src="' + src + '" alt="" loading="lazy" decoding="async" data-fallback="' + fb + '" data-size="' + sz + '" data-extra="' + extra + '">';
  }

  /* Глобальный fallback: если <img> не загрузилась — заменяем на эмодзи.
     capture=true, потому что событие 'error' не всплывает. */
  document.addEventListener('error', function (e) {
    const el = e.target;
    if (!el || el.tagName !== 'IMG' || !el.classList.contains('kv7-img')) return;
    const fb = el.getAttribute('data-fallback') || '•';
    const sz = el.getAttribute('data-size') || 'md';
    const extra = el.getAttribute('data-extra') || '';
    const span = document.createElement('span');
    span.className = 'kv7-icon kv7-icon-' + sz + ' kv7-fallback' + extra;
    span.setAttribute('aria-hidden', 'true');
    span.textContent = fb;
    if (el.parentNode) el.parentNode.replaceChild(span, el);
  }, true);

  KV7.images = {
    resolve: resolve,
    fallbackChar: fallbackChar,
    itemImg: itemImg,
    MAPS: MAPS
  };

  window.kv7Icon = function (kind, name, cls, size) {
    return KV7.images.itemImg(kind, name, cls, size);
  };
})();/* ============================================================
   КВАДРАТ-7 — ЗВУКИ (Web Audio API)
   Генерирует step/shot/loot прямо в браузере.
   ============================================================ */
(function () {
  'use strict';

  let audioCtx = null;

  function getCtx() {
    if (!audioCtx) {
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (_) {
        return null;
      }
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playStep() {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = ctx.sampleRate * 0.15;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.03));
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    source.connect(gain).connect(ctx.destination);
    source.start(now);
  }

  function playShot() {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = ctx.sampleRate * 0.4;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const t = i / ctx.sampleRate;
      data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 12) * 0.6
              + Math.sin(2 * Math.PI * 80 * t) * Math.exp(-t * 20) * 0.4;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.4, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    source.connect(gain).connect(ctx.destination);
    source.start(now);
  }

  function playLoot() {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(600, now);
    osc.frequency.exponentialRampToValueAtTime(1000, now + 0.15);
    osc.frequency.exponentialRampToValueAtTime(800, now + 0.3);
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  window.KV7_SOUNDS = {
    step: playStep,
    shot: playShot,
    loot: playLoot
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('constants.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};

  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const BAG_ITEM_PENALTY_MS = KV7.CONST.BAG_ITEM_PENALTY_MS;

  const SEARCH_BASE_BY_GROUP = {
    road: 1800,
    base: 2000,
    field: 2200,
    quarry: 2800,
    forest: 3200,
    settlement: 3500,
    swamp: 3800,
    industrial: 4000,
    bunker: 4400
  };

  const BIOME_GROUPS = (KV7.terrain && KV7.terrain.BIOME_GROUPS) || [];
  const MAX_TERRAIN_MS = BIOME_GROUPS.length
    ? Math.max.apply(null, BIOME_GROUPS.map(function (b) { return b.terrainMs; }))
    : 3600;

  const MAX_MOVE_DURATION_MS = MAX_TERRAIN_MS + BAG_CAPACITY * BAG_ITEM_PENALTY_MS;
  const MAX_SEARCH_DURATION_MS = KV7.CONST.MAX_SEARCH_DURATION_MS || 5000;

  const STALKER_ICON_SVG = [
    '<svg class="stalker-icon" viewBox="0 0 32 32" aria-label="Сталкер" role="img">',
    '<path d="M5 29 C5 22.5, 9.5 19.5, 16 19.5 C22.5 19.5, 27 22.5, 27 29 Z" fill="#353d2d" stroke="#d9b86c" stroke-width="1.2" stroke-linejoin="round"/>',
    '<path d="M16 3 C10.2 3, 7 7.5, 7 13.5 C7 17.5, 9.2 20.8, 12.2 22 L19.8 22 C22.8 20.8, 25 17.5, 25 13.5 C25 7.5, 21.8 3, 16 3 Z" fill="#46503a" stroke="#d9b86c" stroke-width="1.3" stroke-linejoin="round"/>',
    '<path d="M16 6.2 C11.8 6.2, 9.6 9.5, 9.6 13.8 C9.6 17.5, 12.2 20.2, 16 20.2 C19.8 20.2, 22.4 17.5, 22.4 13.8 C22.4 9.5, 20.2 6.2, 16 6.2 Z" fill="#171a15"/>',
    '<path d="M11.2 12.5 C11.2 10.5, 20.8 10.5, 20.8 12.5 L20.2 17.6 C19.5 19.3, 17.8 20.2, 16 20.2 C14.2 20.2, 12.5 19.3, 11.8 17.6 Z" fill="#262b23" stroke="#6f7764" stroke-width="0.8"/>',
    '<circle cx="13.1" cy="13.4" r="2.1" fill="#ebd07a" stroke="#111310" stroke-width="0.9"/>',
    '<circle cx="18.9" cy="13.4" r="2.1" fill="#ebd07a" stroke="#111310" stroke-width="0.9"/>',
    '<circle cx="12.5" cy="12.8" r="0.6" fill="#fff9e2"/>',
    '<circle cx="18.3" cy="12.8" r="0.6" fill="#fff9e2"/>',
    '<circle cx="16" cy="19.3" r="3.1" fill="#454c3d" stroke="#d9b86c" stroke-width="1"/>',
    '<circle cx="16" cy="19.3" r="1.4" fill="#1c1f1a"/>',
    '</svg>'
  ].join('');

  KV7.game.constants = {
    SEARCH_BASE_BY_GROUP: SEARCH_BASE_BY_GROUP,
    BAG_ITEM_PENALTY_MS: BAG_ITEM_PENALTY_MS,
    MAX_TERRAIN_MS: MAX_TERRAIN_MS,
    MAX_MOVE_DURATION_MS: MAX_MOVE_DURATION_MS,
    MAX_SEARCH_DURATION_MS: MAX_SEARCH_DURATION_MS,
    STALKER_ICON_SVG: STALKER_ICON_SVG
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('state.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};

  const KEYS = KV7.KEYS;
  const DEFAULT_CELL_MSG = KV7.CONST.DEFAULT_CELL_MSG;

  const state = {
    /* Координаты */
    x: 0,
    y: 0,
    baseX: 0,
    baseY: 0,

    /* Игрок */
    ctx: null,
    player: null,
    users: {},
    currentUsername: null,
    isGuestFallback: false,

    /* Клетки */
    cell: null,
    cells: KV7.readJson(KEYS.CELLS, {}),

    /* UI */
    currentLogMsg: DEFAULT_CELL_MSG,

    /* Таймеры */
    moveTimerId: null,
    searchTimerId: null,
    cooldownTimerId: null,

    /* Флаги */
    isRedirecting: false,

    /* Сеть */
    socket: null,
    socketReconnectTimer: null,
    socketConnected: false,
    reconnectAttempt: 0,
    pingTimer: null,
    remotePlayers: new Map(),
    myServerId: null,

    /* Троттлинг */
    lastMoveSendAt: 0,
    moveCompleting: false,
    searchCompleting: false,
    searchCompletingAt: 0,
    cooldownCellKey: ''
  };

  function getCellRecord(cx, cy) {
    const key = cx + ',' + cy;
    if (!state.cells[key] || typeof state.cells[key] !== 'object') {
      state.cells[key] = { lastSpawn: 0, monster: null, loot: null };
    }
    return state.cells[key];
  }

  function canSearchCell(c) {
    if (!c) return true;
    const last = Number(c.lastSpawn) || 0;
    return Date.now() - last >= KV7.CONST.SPAWN_INTERVAL_MS;
  }

  function getActiveMove() {
    if (!state.player || !state.player.pendingMove) return null;
    if (typeof state.player.pendingMove !== 'object') return null;
    return state.player.pendingMove;
  }

  function getActiveSearch() {
    if (!state.player || !state.player.pendingSearch) return null;
    if (typeof state.player.pendingSearch !== 'object') return null;
    return state.player.pendingSearch;
  }

  function clearMoveTimer() {
    if (state.moveTimerId !== null) {
      clearInterval(state.moveTimerId);
      state.moveTimerId = null;
    }
  }

  function clearSearchTimer() {
    if (state.searchTimerId !== null) {
      clearInterval(state.searchTimerId);
      state.searchTimerId = null;
    }
  }

  function clearCooldownTimer() {
    if (state.cooldownTimerId !== null) {
      clearInterval(state.cooldownTimerId);
      state.cooldownTimerId = null;
    }
  }

  function clearAllTimers() {
    clearMoveTimer();
    clearSearchTimer();
    clearCooldownTimer();
  }

  function resetRuntime() {
    clearAllTimers();
    state.lastMoveSendAt = 0;
    state.moveCompleting = false;
    state.searchCompleting = false;
    state.searchCompletingAt = 0;
    state.cooldownCellKey = '';
  }

  KV7.game.state = {
    get: function () { return state; },
    getCellRecord: getCellRecord,
    canSearchCell: canSearchCell,
    getActiveMove: getActiveMove,
    getActiveSearch: getActiveSearch,
    clearMoveTimer: clearMoveTimer,
    clearSearchTimer: clearSearchTimer,
    clearCooldownTimer: clearCooldownTimer,
    clearAllTimers: clearAllTimers,
    resetRuntime: resetRuntime
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('time.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};

  function getTimeOfDay() {
    const now = new Date();
    const hour = now.getHours() + now.getMinutes() / 60;
    if (hour >= 5 && hour < 8) {
      return { phase: 'dawn', sunAngle: (hour - 5) / 3 * Math.PI, intensity: 0.5 };
    }
    if (hour >= 8 && hour < 17) {
      return { phase: 'day', sunAngle: (hour - 8) / 9 * Math.PI, intensity: 1 };
    }
    if (hour >= 17 && hour < 20) {
      return { phase: 'dusk', sunAngle: (hour - 17) / 3 * Math.PI, intensity: 0.6 };
    }
    return { phase: 'night', sunAngle: Math.PI, intensity: 0 };
  }

  KV7.game.time = {
    getTimeOfDay: getTimeOfDay
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('weather.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};

  const WEATHER_TYPES = ['clear', 'rain', 'snow', 'hail', 'wind'];
  const WEATHER_CHANGE_MS = 300000; /* 5 минут */

  const weather = {
    current: 'clear',
    since: Date.now()
  };

  function getWeather() {
    return weather.current;
  }

  function updateWeather(now) {
    const t = Number.isFinite(now) ? now : Date.now();
    if (t - weather.since < WEATHER_CHANGE_MS) return weather.current;
    weather.since = t;
    const r = Math.random();
    if (r < 0.40) weather.current = 'clear';
    else if (r < 0.65) weather.current = 'rain';
    else if (r < 0.85) weather.current = 'snow';
    else if (r < 0.95) weather.current = 'hail';
    else weather.current = 'wind';
    return weather.current;
  }

  function setWeather(name) {
    if (WEATHER_TYPES.indexOf(name) === -1) return weather.current;
    weather.current = name;
    weather.since = Date.now();
    return weather.current;
  }

  KV7.game.weather = {
    WEATHER_TYPES: WEATHER_TYPES,
    getWeather: getWeather,
    updateWeather: updateWeather,
    setWeather: setWeather
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('terrain.js: KV7 не загружен');
    return;
  }

  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const REGION_STEP = KV7.CONST.REGION_STEP;

  /* === Шум === */
  function hash2D(a, b, salt = 0) {
    let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(salt, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  }
  function cellRand(mx, my, salt) { return (hash2D(mx, my, salt) % 10000) / 10000; }
  function smoothstep(t) { return t * t * (3 - 2 * t); }
  function valueNoise2D(px, py, scale, salt) {
    const gx = Math.floor(px / scale);
    const gy = Math.floor(py / scale);
    const fx = smoothstep((px - gx * scale) / scale);
    const fy = smoothstep((py - gy * scale) / scale);
    const v00 = (hash2D(gx, gy, salt) % 10000) / 10000;
    const v10 = (hash2D(gx + 1, gy, salt) % 10000) / 10000;
    const v01 = (hash2D(gx, gy + 1, salt) % 10000) / 10000;
    const v11 = (hash2D(gx + 1, gy + 1, salt) % 10000) / 10000;
    const top = v00 + (v10 - v00) * fx;
    const bot = v01 + (v11 - v01) * fx;
    return top + (bot - top) * fy;
  }

  /* === Биомы === */
  const BIOME_GROUPS = [
    { group: 'field', terrainMs: 1900, rgb: [52, 57, 34], names: ['Сухая степь', 'Заросшее поле', 'Пустошь у ЛЭП', 'Высокий луг', 'Выжженный пустырь', 'Старое пастбище'] },
    { group: 'forest', terrainMs: 2500, rgb: [28, 41, 24], names: ['Сосновый бор', 'Берёзовая роща', 'Густой ельник', 'Смешанный лес', 'Осиновая роща', 'Тёмный лесопарк'] },
    { group: 'settlement', terrainMs: 1800, rgb: [50, 53, 35], names: ['Посёлок «Заря»', 'Деревня «Дубки»', 'Дачный массив «Сокол»', 'Рабочий городок', 'Хутор «Дальний»', 'Станционный посёлок'] },
    { group: 'industrial', terrainMs: 2300, rgb: [46, 46, 43], names: ['Промзона «Азот»', 'Автобаза № 3', 'Кирпичный завод', 'Складские ангары', 'Заброшенная ТЭЦ', 'Старая нефтебаза'] },
    { group: 'bunker', terrainMs: 2600, rgb: [49, 53, 55], names: ['Бункерный узел «Скат»', 'Воинская часть', 'Запасной аэродром', 'Узел связи «Маяк»', 'Ракетная площадка'] },
    { group: 'quarry', terrainMs: 3200, rgb: [82, 69, 47], names: ['Песчаный карьер', 'Известняковый карьер', 'Угольный террикон', 'Глубокий овраг', 'Каменистая гряда'] },
    { group: 'swamp', terrainMs: 3600, rgb: [25, 37, 29], names: ['Гнилое болото', 'Торфяные топи', 'Камышовые плавни', 'Заболоченная пойма', 'Ржавое озеро'] }
  ];
  const BIOME_WEIGHTED_INDICES = [0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];

  /* === Регионы === */
  function getRegionAtFloat(wx, wy) {
    if (wx <= 3.6 && wy <= 3.6) {
      return {
        biome: { group: 'base', name: 'КПП «Периметр»', terrainMs: 1500, rgb: [56, 58, 50] },
        secondBiome: { group: 'field', rgb: [52, 57, 34] },
        blend: Math.max(0, Math.min(1, (3.6 - Math.max(wx, wy)) * 1.4))
      };
    }
    const warpX = wx + (valueNoise2D(wx, wy, 3.2, 811) - 0.5) * 1.8;
    const warpY = wy + (valueNoise2D(wx, wy, 3.2, 812) - 0.5) * 1.8;
    const gx0 = Math.floor(warpX / REGION_STEP);
    const gy0 = Math.floor(warpY / REGION_STEP);
    let d1 = Infinity, d2 = Infinity, tie1 = Infinity;
    let bestGx = gx0, bestGy = gy0, secGx = gx0, secGy = gy0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const gx = gx0 + dx;
        const gy = gy0 + dy;
        const cx = gx * REGION_STEP + 1 + (hash2D(gx, gy, 1) % (REGION_STEP - 2));
        const cy = gy * REGION_STEP + 1 + (hash2D(gx, gy, 2) % (REGION_STEP - 2));
        const dist = (warpX - cx) * (warpX - cx) + (warpY - cy) * (warpY - cy);
        const tie = hash2D(gx, gy, 3);
        if (dist < d1 || (dist === d1 && tie < tie1)) {
          d2 = d1; secGx = bestGx; secGy = bestGy;
          d1 = dist; tie1 = tie; bestGx = gx; bestGy = gy;
        } else if (dist < d2) {
          d2 = dist; secGx = gx; secGy = gy;
        }
      }
    }
    const pickBiome = (gx, gy) => {
      const gIdx = BIOME_WEIGHTED_INDICES[hash2D(gx, gy, 4) % BIOME_WEIGHTED_INDICES.length];
      const b = BIOME_GROUPS[gIdx];
      return { group: b.group, terrainMs: b.terrainMs, rgb: b.rgb, name: b.names[hash2D(gx, gy, 5) % b.names.length] };
    };
    const edgeDiff = Math.sqrt(d2) - Math.sqrt(d1);
    const blend = Math.max(0.5, Math.min(1, 0.5 + edgeDiff * 0.42));
    return { biome: pickBiome(bestGx, bestGy), secondBiome: pickBiome(secGx, secGy), blend };
  }

  function getBaseBiomeInfo(mx, my) {
    if (mx <= 3 && my <= 3) return { group: 'base', name: 'КПП «Периметр»', terrainMs: 1500, rgb: [56, 58, 50] };
    return getRegionAtFloat(mx + 0.5, my + 0.5).biome;
  }

  /* === Пути === */
  const highwayY = (px) => Math.max(1, Math.min(MAP_SIZE - 2, Math.round(2 + (px - 3) * 0.35 + Math.sin(px / 7) * 2)));
  const tractX = (py) => Math.max(1, Math.min(MAP_SIZE - 2, Math.round(2 + (py - 3) * 0.28 + Math.cos(py / 8) * 2)));
  const railY = (px) => Math.max(0, Math.min(MAP_SIZE - 1, Math.round(20 + Math.sin(px / 11) * 3)));

  function isOnHorizontalPath(mx, my, fn) {
    const yCurr = fn(mx);
    if (my === yCurr) return true;
    if (mx > 0) {
      const yPrev = fn(mx - 1);
      const minY = Math.min(yCurr, yPrev);
      const maxY = Math.max(yCurr, yPrev);
      if (my >= minY && my <= maxY && my !== yCurr) return true;
    }
    return false;
  }
  function isOnVerticalPath(mx, my, fn) {
    const xCurr = fn(my);
    if (mx === xCurr) return true;
    if (my > 0) {
      const xPrev = fn(my - 1);
      const minX = Math.min(xCurr, xPrev);
      const maxX = Math.max(xCurr, xPrev);
      if (mx >= minX && mx <= maxX && mx !== xCurr) return true;
    }
    return false;
  }

  function getSectorInfo(mx, my) {
    if (mx <= 3 && my <= 3) return { group: 'base', name: 'КПП «Периметр»', terrainMs: 1500 };
    if (mx >= 3 && isOnHorizontalPath(mx, my, highwayY)) return { group: 'road', name: 'Шоссе Р-14', terrainMs: 1300 };
    if (my >= 3 && isOnVerticalPath(mx, my, tractX)) return { group: 'road', name: 'Старый тракт', terrainMs: 1450 };
    if (isOnHorizontalPath(mx, my, railY)) return { group: 'road', name: 'Ж/д ветка «Северная»', terrainMs: 1900 };
    return getBaseBiomeInfo(mx, my);
  }

  /* === Кэш секторов === */
  let sectorCache = new Map();
  function clearSectorCache() { sectorCache = new Map(); }
  function getSectorCached(mx, my, getSectorInfoFn) {
    const k = mx + ',' + my;
    let v = sectorCache.get(k);
    if (v === undefined) { v = getSectorInfoFn(mx, my); sectorCache.set(k, v); }
    return v;
  }

  /* === Экспорт === */
  KV7.terrain = {
    hash2D, cellRand, smoothstep, valueNoise2D,
    BIOME_GROUPS, BIOME_WEIGHTED_INDICES,
    getRegionAtFloat, getBaseBiomeInfo, getSectorInfo,
    clearSectorCache, getSectorCached,
    highwayY, tractX, railY,
    isOnHorizontalPath, isOnVerticalPath
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('loot.js: KV7 не загружен');
    return;
  }

  const MONSTERS = [
    { name: 'Гончая Сдвига', hp: 38, atk: 12, reward: 12 },
    { name: 'Падальщик', hp: 54, atk: 15, reward: 18 },
    { name: 'Бронированный вепрь', hp: 72, atk: 19, reward: 26 },
    { name: 'Прыгун', hp: 88, atk: 24, reward: 36 }
  ];

  const EQUIP_DROPS = [
    { name: 'Обрез БМ-16', desc: 'Оружие (+5 к урону)', type: 'equip', slot: 'weapon', val: 5, rare: false },
    { name: 'АКС-74У', desc: 'Оружие (+10 к урону)', type: 'equip', slot: 'weapon', val: 10, rare: true },
    { name: 'Плащ рейдера', desc: 'Броня (+20 макс. HP)', type: 'equip', slot: 'armor', val: 20, rare: false },
    { name: 'Комбинезон «Заря»', desc: 'Броня (+40 макс. HP)', type: 'equip', slot: 'armor', val: 40, rare: true },
    { name: 'Детектор «Отклик»', desc: 'Прибор (-10% осмотра)', type: 'equip', slot: 'device', effect: 'searchSpeed', val: 10, rare: false },
    { name: 'Компас Сдвига', desc: 'Прибор (-10% перехода)', type: 'equip', slot: 'device', effect: 'moveSpeed', val: 10, rare: true }
  ];

  const LOOT_BY_GROUP = {
    nature: [
      { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
      { name: 'Целебный сбор', desc: '+30 HP', type: 'heal', val: 30, rare: false },
      { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
      { name: 'Консервы', desc: '+30 голода', type: 'food', val: 30, rare: false },
      { name: 'Вода', desc: '+40 жажды', type: 'water', val: 40, rare: false },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
      { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true }
    ],
    urban: [
      { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
      { name: 'Аптечка', desc: '+45 HP', type: 'heal', val: 45, rare: false },
      { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
      { name: 'Консервы', desc: '+30 голода', type: 'food', val: 30, rare: false },
      { name: 'Вода', desc: '+40 жажды', type: 'water', val: 40, rare: false },
      { name: 'Энергетик', desc: '+25 энергии', type: 'energy', val: 25, rare: false },
      { name: 'Старые жетоны', desc: 'обналичить +35 ◈', type: 'money', val: 35, rare: false },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true }
    ],
    highRisk: [
      { name: 'Армейская аптечка', desc: '+60 HP', type: 'heal', val: 60, rare: false },
      { name: 'Бронебойные 5.45', desc: '+3 к урону', type: 'atk', val: 3, rare: false },
      { name: 'Энергетик', desc: '+25 энергии', type: 'energy', val: 25, rare: false },
      { name: 'Армейский паёк', desc: '+50 голода, +30 жажды', type: 'ration', val: 50, rare: true },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
      { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true },
      { name: 'Контейнер Сдвига', desc: 'обналичить +120 ◈', type: 'money', val: 120, rare: true }
    ],
    road: [
      { name: 'Автоаптечка', desc: '+35 HP', type: 'heal', val: 35, rare: false },
      { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
      { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
      { name: 'Вода', desc: '+40 жажды', type: 'water', val: 40, rare: false },
      { name: 'Консервы', desc: '+30 голода', type: 'food', val: 30, rare: false },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true }
    ]
  };

  function rollSectorLoot(group, player) {
    const talents = (player && player.talents) || {};
    const faction = player && player.faction;
    const equipChance = talents.keenEye ? 0.28 : 0.2;
    if (Math.random() < equipChance) {
      return { ...EQUIP_DROPS[Math.floor(Math.random() * EQUIP_DROPS.length)] };
    }
    let pool = LOOT_BY_GROUP.road;
    if (group === 'forest' || group === 'field' || group === 'swamp') pool = LOOT_BY_GROUP.nature;
    else if (group === 'settlement' || group === 'base') pool = LOOT_BY_GROUP.urban;
    else if (group === 'industrial' || group === 'bunker' || group === 'quarry') pool = LOOT_BY_GROUP.highRisk;
    const rareBoost = (faction === 'Свободные' ? 1 : 0) + (talents.keenEye ? 1 : 0);
    let weightedPool = pool;
    for (let i = 0; i < rareBoost; i++) weightedPool = weightedPool.concat(pool.filter((item) => item.rare));
    return { ...weightedPool[Math.floor(Math.random() * weightedPool.length)] };
  }

  KV7.loot = { MONSTERS, EQUIP_DROPS, LOOT_BY_GROUP, rollSectorLoot };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('trees.js: KV7 не загружен');
    return;
  }
  if (!KV7.terrain) {
    console.error('trees.js: terrain.js не загружен');
    return;
  }

  const { cellRand } = KV7.terrain;

  function drawRealisticTree(ctx, cx, cy, radius, isPine, mx, my, idx) {
    const seed = cellRand(mx, my, 160 + idx) * 6.28;
    const shX = cx + radius * 0.55;
    const shY = cy + radius * 0.55;

    const shGrad = ctx.createRadialGradient(shX, shY, radius * 0.15, shX, shY, radius * 1.35);
    shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    shGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
    shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath(); ctx.ellipse(shX, shY, radius * 1.35, radius * 1.15, 0, 0, Math.PI * 2); ctx.fill();

    const lobes = isPine ? 14 : 11;
    for (let i = 0; i < lobes; i++) {
      const a = seed + (i / lobes) * Math.PI * 2;
      const dist = radius * (isPine ? 0.30 : 0.28);
      const lx = cx + Math.cos(a) * dist;
      const ly = cy + Math.sin(a) * dist;
      const lr = radius * (isPine ? 0.42 : 0.48) * (0.75 + cellRand(mx, my, 180 + idx * 10 + i) * 0.45);
      const lightFactor = (-Math.cos(a) - Math.sin(a)) * 0.5;
      if (isPine) ctx.fillStyle = lightFactor > 0.15 ? '#355a33' : lightFactor < -0.15 ? '#122416' : '#1e3620';
      else ctx.fillStyle = lightFactor > 0.15 ? '#55763c' : lightFactor < -0.15 ? '#24361b' : '#3a5528';
      ctx.beginPath(); ctx.arc(lx, ly, lr, 0, Math.PI * 2); ctx.fill();
    }

    for (let i = 0; i < 18; i++) {
      const a = cellRand(mx, my, 200 + idx * 20 + i) * Math.PI * 2;
      const r = cellRand(mx, my, 220 + idx * 20 + i) * radius * 0.6;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      const pr = radius * (0.05 + cellRand(mx, my, 240 + idx * 20 + i) * 0.08);
      ctx.fillStyle = isPine
        ? (i % 2 ? 'rgba(70, 110, 60, 0.35)' : 'rgba(15, 30, 18, 0.35)')
        : (i % 2 ? 'rgba(120, 160, 80, 0.35)' : 'rgba(40, 70, 30, 0.35)');
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    }

    const topGrad = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.35, radius * 0.05, cx, cy, radius * 0.7);
    if (isPine) {
      topGrad.addColorStop(0, 'rgba(120, 170, 100, 0.55)');
      topGrad.addColorStop(0.5, 'rgba(40, 80, 40, 0.15)');
      topGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
      topGrad.addColorStop(0, 'rgba(160, 200, 110, 0.55)');
      topGrad.addColorStop(0.5, 'rgba(60, 90, 40, 0.15)');
      topGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    }
    ctx.fillStyle = topGrad;
    ctx.beginPath(); ctx.arc(cx, cy, radius * 0.7, 0, Math.PI * 2); ctx.fill();
  }

  KV7.render = KV7.render || {};
  KV7.render.trees = { drawRealisticTree };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('roads.js: KV7 не загружен');
    return;
  }
  if (!KV7.terrain) {
    console.error('roads.js: terrain.js не загружен');
    return;
  }

  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const { cellRand, getSectorCached: terrainGetSectorCached, getSectorInfo } = KV7.terrain;

  function getSectorCached(mx, my) {
    return terrainGetSectorCached(mx, my, getSectorInfo);
  }

  function drawConnectedRoad(ctx, mx, my, tx, ty, tw, th, roadName) {
    const cx = tx + tw * 0.5, cy = ty + th * 0.5;
    const r1 = cellRand(mx, my, 71);
    const r2 = cellRand(mx, my, 72);
    const isConnected = (nx, ny) => {
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) return false;
      const info = getSectorCached(nx, ny);
      return info.name === roadName || info.group === 'road' || info.group === 'base';
    };
    const n = isConnected(mx, my - 1), s = isConnected(mx, my + 1);
    const w = isConnected(mx - 1, my), e = isConnected(mx + 1, my);

    ctx.save();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = Math.max(18, tw * 0.62);
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (n) { ctx.moveTo(cx + 2, cy + 2); ctx.lineTo(cx + 2, ty + 2); }
    if (s) { ctx.moveTo(cx + 2, cy + 2); ctx.lineTo(cx + 2, ty + th + 2); }
    if (w) { ctx.moveTo(cx + 2, cy + 2); ctx.lineTo(tx + 2, cy + 2); }
    if (e) { ctx.moveTo(cx + 2, cy + 2); ctx.lineTo(tx + tw + 2, cy + 2); }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = roadName === 'Ж/д ветка «Северная»' ? '#3a3530' : '#4a4238';
    ctx.lineWidth = Math.max(16, tw * 0.56);
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (n) { ctx.moveTo(cx, cy); ctx.lineTo(cx, ty); }
    if (s) { ctx.moveTo(cx, cy); ctx.lineTo(cx, ty + th); }
    if (w) { ctx.moveTo(cx, cy); ctx.lineTo(tx, cy); }
    if (e) { ctx.moveTo(cx, cy); ctx.lineTo(tx + tw, cy); }
    if (!n && !s && !w && !e) { ctx.moveTo(tx, cy); ctx.lineTo(tx + tw, cy); }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = roadName === 'Ж/д ветка «Северная»' ? '#2e2a26' : '#2b2a28';
    ctx.lineWidth = Math.max(12, tw * 0.42);
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (n) { ctx.moveTo(cx, cy); ctx.lineTo(cx, ty); }
    if (s) { ctx.moveTo(cx, cy); ctx.lineTo(cx, ty + th); }
    if (w) { ctx.moveTo(cx, cy); ctx.lineTo(tx, cy); }
    if (e) { ctx.moveTo(cx, cy); ctx.lineTo(tx + tw, cy); }
    if (!n && !s && !w && !e) { ctx.moveTo(tx, cy); ctx.lineTo(tx + tw, cy); }
    ctx.stroke();
    ctx.restore();

    if (roadName !== 'Ж/д ветка «Северная»') {
      ctx.save();
      ctx.strokeStyle = roadName === 'Шоссе Р-14' ? 'rgba(230, 220, 180, 0.55)' : 'rgba(180, 160, 120, 0.45)';
      ctx.lineWidth = Math.max(1.5, tw * 0.04);
      ctx.setLineDash([Math.max(4, tw * 0.12), Math.max(4, tw * 0.12)]);
      ctx.beginPath();
      if (n) { ctx.moveTo(cx, cy); ctx.lineTo(cx, ty); }
      if (s) { ctx.moveTo(cx, cy); ctx.lineTo(cx, ty + th); }
      if (w) { ctx.moveTo(cx, cy); ctx.lineTo(tx, cy); }
      if (e) { ctx.moveTo(cx, cy); ctx.lineTo(tx + tw, cy); }
      ctx.stroke();
      ctx.restore();
    }

    if (roadName === 'Шоссе Р-14' || roadName === 'Старый тракт') {
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.15)';
      ctx.lineWidth = Math.max(1, tw * 0.02);
      ctx.setLineDash([Math.max(3, tw * 0.08), Math.max(3, tw * 0.08)]);
      ctx.beginPath();
      if (w || e) {
        ctx.moveTo(tx, cy - tw * 0.06);
        ctx.lineTo(tx + tw, cy - tw * 0.06);
        ctx.moveTo(tx, cy + tw * 0.06);
        ctx.lineTo(tx + tw, cy + tw * 0.06);
      } else if (n || s) {
        ctx.moveTo(cx - tw * 0.06, ty);
        ctx.lineTo(cx - tw * 0.06, ty + th);
        ctx.moveTo(cx + tw * 0.06, ty);
        ctx.lineTo(cx + tw * 0.06, ty + th);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (roadName === 'Шоссе Р-14' && r1 > 0.5) {
      ctx.strokeStyle = 'rgba(20, 20, 18, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const crackX = tx + tw * (0.2 + r2 * 0.6);
      ctx.moveTo(crackX, cy - tw * 0.1);
      ctx.lineTo(crackX + tw * 0.05, cy + tw * 0.1);
      ctx.stroke();
    }

    if (cellRand(mx, my, 900) > 0.7) {
      const puddleX = tx + tw * (0.3 + cellRand(mx, my, 901) * 0.4);
      const puddleY = cy + (cellRand(mx, my, 902) - 0.5) * tw * 0.1;
      const puddleRx = tw * 0.08;
      const puddleRy = tw * 0.04;
      const pGrad = ctx.createRadialGradient(puddleX, puddleY, 0, puddleX, puddleY, puddleRx);
      pGrad.addColorStop(0, 'rgba(60, 80, 100, 0.45)');
      pGrad.addColorStop(1, 'rgba(60, 80, 100, 0)');
      ctx.fillStyle = pGrad;
      ctx.beginPath(); ctx.ellipse(puddleX, puddleY, puddleRx, puddleRy, 0, 0, Math.PI * 2); ctx.fill();
    }

    if (roadName === 'Ж/д ветка «Северная»') {
      ctx.save();
      ctx.strokeStyle = '#4a3a2c';
      ctx.lineWidth = Math.max(2, tw * 0.06);
      if (w || e || (!n && !s)) {
        for (let i = 0.1; i <= 0.92; i += 0.18) {
          const rx = tx + tw * i;
          ctx.beginPath(); ctx.moveTo(rx, cy - tw * 0.14); ctx.lineTo(rx, cy + tw * 0.14); ctx.stroke();
        }
        ctx.strokeStyle = '#8a8f94'; ctx.lineWidth = Math.max(1.5, tw * 0.04);
        ctx.beginPath();
        ctx.moveTo(tx, cy - tw * 0.09); ctx.lineTo(tx + tw, cy - tw * 0.09);
        ctx.moveTo(tx, cy + tw * 0.09); ctx.lineTo(tx + tw, cy + tw * 0.09);
        ctx.stroke();
      } else {
        for (let i = 0.1; i <= 0.92; i += 0.18) {
          const ry = ty + th * i;
          ctx.beginPath(); ctx.moveTo(cx - tw * 0.14, ry); ctx.lineTo(cx + tw * 0.14, ry); ctx.stroke();
        }
        ctx.strokeStyle = '#8a8f94'; ctx.lineWidth = Math.max(1.5, tw * 0.04);
        ctx.beginPath();
        ctx.moveTo(cx - tw * 0.09, ty); ctx.lineTo(cx - tw * 0.09, ty + th);
        ctx.moveTo(cx + tw * 0.09, ty); ctx.lineTo(cx + tw * 0.09, ty + th);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  KV7.render = KV7.render || {};
  KV7.render.roads = { drawConnectedRoad };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('ground.js: KV7 не загружен');
    return;
  }
  if (!KV7.terrain) {
    console.error('ground.js: terrain.js не загружен');
    return;
  }

  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const { hash2D, valueNoise2D, getRegionAtFloat } = KV7.terrain;

  const grainCanvas = (() => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const gctx = c.getContext('2d');
    if (!gctx) return c;
    const img = gctx.createImageData(256, 256);
    const data = img.data;
    for (let py = 0; py < 256; py++) {
      for (let px = 0; px < 256; px++) {
        const coarse = valueNoise2D(px, py, 24, 501);
        const med = valueNoise2D(px, py, 7, 502);
        const fine = ((hash2D(px, py, 503) % 1000) / 1000);
        const v = Math.round(92 + (coarse * 0.42 + med * 0.36 + fine * 0.22) * 72);
        const idx = (py * 256 + px) * 4;
        data[idx] = v; data[idx + 1] = v; data[idx + 2] = Math.max(0, v - 4); data[idx + 3] = 255;
      }
    }
    gctx.putImageData(img, 0, 0);
    return c;
  })();

  const groundBlendCanvas = document.createElement('canvas');
  groundBlendCanvas.width = 144; groundBlendCanvas.height = 144;

  function buildSmoothGroundBuffer(originTileX, originTileY) {
    const bctx = groundBlendCanvas.getContext('2d');
    if (!bctx) return;
    const w = 144, h = 144;
    const img = bctx.createImageData(w, h);
    const data = img.data;
    for (let py = 0; py < h; py++) {
      const wy = originTileY + (py / 16);
      for (let px = 0; px < w; px++) {
        const wx = originTileX + (px / 16);
        const idx = (py * w + px) * 4;
        if (wx < 0 || wy < 0 || wx >= MAP_SIZE || wy >= MAP_SIZE) {
          data[idx] = 0; data[idx + 1] = 0; data[idx + 2] = 0; data[idx + 3] = 0;
          continue;
        }
        const reg = getRegionAtFloat(wx, wy);
        const c1 = reg.biome.rgb; const c2 = reg.secondBiome.rgb; const t = reg.blend;
        const micro = (valueNoise2D(wx, wy, 0.85, 610) - 0.5) * 14;
        const macro = (valueNoise2D(wx, wy, 3.5, 611) - 0.5) * 12;
        let r = c1[0] * t + c2[0] * (1 - t) + micro + macro;
        let g = c1[1] * t + c2[1] * (1 - t) + micro + macro;
        let b = c1[2] * t + c2[2] * (1 - t) + micro * 0.8 + macro * 0.7;

        const soil1 = valueNoise2D(wx, wy, 0.45, 620);
        const soil2 = valueNoise2D(wx, wy, 0.25, 621);
        const soil3 = valueNoise2D(wx, wy, 0.12, 622);
        const soilShade = (soil1 - 0.5) * 18 + (soil2 - 0.5) * 12 + (soil3 - 0.5) * 8;
        r += soilShade; g += soilShade; b += soilShade * 0.9;
        const stripe = Math.sin(wx * 1.7 + wy * 0.9) * 4;
        r += stripe; g += stripe; b += stripe * 0.8;

        const edgeDist = Math.min(wx, wy, MAP_SIZE - wx, MAP_SIZE - wy);
        if (edgeDist < 0.35) {
          const fade = Math.max(0.25, edgeDist / 0.35);
          r *= fade; g *= fade; b *= fade;
        }
        data[idx] = Math.max(0, Math.min(255, Math.round(r)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
        data[idx + 3] = 255;
      }
    }
    bctx.putImageData(img, 0, 0);
  }

  KV7.render = KV7.render || {};
  KV7.render.ground = {
    grainCanvas,
    groundBlendCanvas,
    buildSmoothGroundBuffer
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('cells.js: KV7 не загружен');
    return;
  }
  if (!KV7.terrain) {
    console.error('cells.js: terrain.js не загружен');
    return;
  }
  if (!KV7.render || !KV7.render.trees) {
    console.error('cells.js: trees.js не загружен');
    return;
  }
  if (!KV7.render || !KV7.render.roads) {
    console.error('cells.js: roads.js не загружен');
    return;
  }

  const { cellRand } = KV7.terrain;
  const { drawRealisticTree } = KV7.render.trees;
  const { drawConnectedRoad } = KV7.render.roads;

  function drawBase(ctx, mx, my, tx, ty, tw, th) {
    ctx.strokeStyle = 'rgba(18, 20, 16, 0.42)'; ctx.lineWidth = 1;
    ctx.strokeRect(tx + 3, ty + 3, tw - 6, th - 6);
    ctx.beginPath();
    ctx.moveTo(tx + tw * 0.5, ty + 3); ctx.lineTo(tx + tw * 0.5, ty + th - 3);
    ctx.moveTo(tx + 3, ty + th * 0.5); ctx.lineTo(tx + tw - 3, ty + th * 0.5);
    ctx.stroke();
    ctx.strokeStyle = '#6c6655'; ctx.lineWidth = 3;
    if (mx === 3 && my !== 3) { ctx.beginPath(); ctx.moveTo(tx + tw - 2, ty); ctx.lineTo(tx + tw - 2, ty + th); ctx.stroke(); }
    if (my === 3 && mx !== 3) { ctx.beginPath(); ctx.moveTo(tx, ty + th - 2); ctx.lineTo(tx + tw, ty + th - 2); ctx.stroke(); }
    if (mx === 1 && my === 1) {
      ctx.strokeStyle = 'rgba(217, 184, 108, 0.45)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(tx + tw * 0.5, ty + th * 0.5, tw * 0.28, 0, Math.PI * 2); ctx.stroke();
    }
    if ((mx === 3 && my === 3) || (mx === 0 && my === 0)) {
      const bw = tw * 0.46, bh = th * 0.34, bx = tx + tw * 0.25, by = ty + th * 0.27;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)'; ctx.fillRect(bx + 4, by + 4, bw, bh);
      ctx.fillStyle = '#535852'; ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)'; ctx.fillRect(bx, by, bw, bh * 0.45);
      ctx.strokeStyle = '#7e847b'; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, bh);
    }
    if (mx === 2 && my === 2) {
      const fireX = tx + tw * 0.5;
      const fireY = ty + th * 0.5;
      const fGrad = ctx.createRadialGradient(fireX, fireY, 0, fireX, fireY, tw * 0.15);
      fGrad.addColorStop(0, 'rgba(255, 200, 100, 0.8)');
      fGrad.addColorStop(0.5, 'rgba(255, 120, 50, 0.4)');
      fGrad.addColorStop(1, 'rgba(255, 80, 30, 0)');
      ctx.fillStyle = fGrad;
      ctx.beginPath(); ctx.arc(fireX, fireY, tw * 0.15, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawSwamp(ctx, mx, my, tx, ty, tw, th, r1, r2, r3) {
    const pools = 1 + (r1 > 0.4 ? 1 : 0);
    for (let p = 0; p < pools; p++) {
      const px = tx + tw * (p === 0 ? 0.35 + r2 * 0.25 : 0.62 - r3 * 0.2);
      const py = ty + th * (p === 0 ? 0.38 + r3 * 0.22 : 0.64 - r2 * 0.2);
      const rx = tw * (0.26 + cellRand(mx, my, 220 + p) * 0.16);
      const ry = th * (0.18 + cellRand(mx, my, 230 + p) * 0.14);
      const wGrad = ctx.createRadialGradient(px - rx * 0.2, py - ry * 0.2, rx * 0.1, px, py, rx);
      wGrad.addColorStop(0, '#183636'); wGrad.addColorStop(0.65, '#132a29'); wGrad.addColorStop(1, 'rgba(24, 36, 28, 0)');
      ctx.fillStyle = wGrad; ctx.beginPath(); ctx.ellipse(px, py, rx, ry, r1 * Math.PI, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(155, 185, 175, 0.12)';
      ctx.beginPath(); ctx.ellipse(px - rx * 0.15, py - ry * 0.15, rx * 0.42, ry * 0.26, r1 * Math.PI, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(180, 220, 210, 0.15)';
      ctx.lineWidth = 1;
      for (let rr = 0; rr < 2; rr++) {
        ctx.beginPath();
        ctx.ellipse(px - rx * 0.1 + rr * rx * 0.2, py - ry * 0.1, rx * (0.3 - rr * 0.1), ry * (0.15 - rr * 0.05), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    for (let i = 0; i < 3; i++) {
      drawRealisticTree(ctx,
        tx + tw * (0.18 + cellRand(mx, my, 240 + i) * 0.64),
        ty + th * (0.18 + cellRand(mx, my, 250 + i) * 0.64),
        tw * 0.08, false, mx, my, i);
    }
    if (r2 > 0.6) {
      const rockCount = 1 + Math.floor(r2 * 2);
      for (let i = 0; i < rockCount; i++) {
        const rx = tx + tw * (0.2 + cellRand(mx, my, 1500 + i) * 0.6);
        const ry = ty + th * (0.2 + cellRand(mx, my, 1510 + i) * 0.6);
        const rr = tw * (0.03 + cellRand(mx, my, 1520 + i) * 0.02);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath(); ctx.arc(rx + rr * 0.4, ry + rr * 0.4, rr, 0, Math.PI * 2); ctx.fill();
        const rGrad = ctx.createRadialGradient(rx - rr * 0.3, ry - rr * 0.3, rr * 0.1, rx, ry, rr);
        rGrad.addColorStop(0, '#6a6a60'); rGrad.addColorStop(0.7, '#4a4a40'); rGrad.addColorStop(1, '#2e2e28');
        ctx.fillStyle = rGrad;
        ctx.beginPath(); ctx.arc(rx, ry, rr, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawQuarry(ctx, mx, my, tx, ty, tw, th, sector, r1, r2, r3) {
    const isDark = sector.name.includes('террикон') || sector.name.includes('гряда');
    for (let ring = 0; ring < 3; ring++) {
      const rx = tw * (0.42 - ring * 0.1), ry = th * (0.36 - ring * 0.09);
      const qx = tx + tw * (0.5 + (r2 - 0.5) * 0.08 * ring);
      const qy = ty + th * (0.5 + (r3 - 0.5) * 0.08 * ring);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)'; ctx.beginPath(); ctx.ellipse(qx + 2, qy + 2, rx, ry, r1 * 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = isDark
        ? (ring === 0 ? '#3a3833' : ring === 1 ? '#2d2c28' : '#21201d')
        : (ring === 0 ? '#69583c' : ring === 1 ? '#574830' : '#433724');
      ctx.beginPath(); ctx.ellipse(qx, qy, rx, ry, r1 * 2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 244, 210, 0.12)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(qx, qy, rx, ry, r1 * 2, Math.PI * 0.9, Math.PI * 1.7); ctx.stroke();
    }
    const rockCount = 1 + Math.floor(r2 * 3);
    for (let i = 0; i < rockCount; i++) {
      const rx = tx + tw * (0.2 + cellRand(mx, my, 500 + i) * 0.6);
      const ry = ty + th * (0.2 + cellRand(mx, my, 520 + i) * 0.6);
      const rr = tw * (0.03 + cellRand(mx, my, 540 + i) * 0.05);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.beginPath(); ctx.ellipse(rx + rr * 0.5, ry + rr * 0.5, rr * 1.1, rr * 0.7, 0, 0, Math.PI * 2); ctx.fill();
      const rGrad = ctx.createRadialGradient(rx - rr * 0.3, ry - rr * 0.3, rr * 0.1, rx, ry, rr);
      rGrad.addColorStop(0, '#8a8478'); rGrad.addColorStop(0.6, '#5a544a'); rGrad.addColorStop(1, '#2e2a26');
      ctx.fillStyle = rGrad;
      ctx.beginPath(); ctx.ellipse(rx, ry, rr, rr * 0.8, cellRand(mx, my, 560 + i) * Math.PI, 0, Math.PI * 2); ctx.fill();
    }
    if (r3 > 0.6) {
      const bushCount = 1 + Math.floor(r3 * 2);
      for (let i = 0; i < bushCount; i++) {
        const bx = tx + tw * (0.1 + cellRand(mx, my, 1600 + i) * 0.8);
        const by = ty + th * (0.1 + cellRand(mx, my, 1610 + i) * 0.8);
        const br = tw * (0.03 + cellRand(mx, my, 1620 + i) * 0.02);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.beginPath(); ctx.arc(bx + br * 0.4, by + br * 0.4, br, 0, Math.PI * 2); ctx.fill();
        const bGrad = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, br * 0.1, bx, by, br);
        bGrad.addColorStop(0, '#4a6a32'); bGrad.addColorStop(1, '#18280f');
        ctx.fillStyle = bGrad;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawForest(ctx, mx, my, tx, ty, tw, th, sector, r1, r2, r3) {
    const isPine = sector.name.includes('Сосновый') || sector.name.includes('ельник');
    const count = 5 + Math.floor(r1 * 4);
    for (let i = 0; i < count; i++) {
      const px = tx + tw * (0.14 + cellRand(mx, my, 100 + i) * 0.72);
      const py = ty + th * (0.14 + cellRand(mx, my, 120 + i) * 0.72);
      const rad = tw * (0.14 + cellRand(mx, my, 140 + i) * 0.09);
      drawRealisticTree(ctx, px, py, rad, isPine, mx, my, i);
    }
    if (cellRand(mx, my, 600) > 0.6) {
      ctx.strokeStyle = 'rgba(70, 60, 40, 0.35)';
      ctx.lineWidth = Math.max(1, tw * 0.02);
      ctx.setLineDash([Math.max(2, tw * 0.06), Math.max(2, tw * 0.06)]);
      ctx.beginPath();
      const x1 = tx + tw * 0.2, y1 = ty + th * 0.5;
      const x2 = tx + tw * 0.8, y2 = ty + th * 0.5 + (cellRand(mx, my, 601) - 0.5) * th * 0.4;
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const bushCount = 2 + Math.floor(r1 * 4);
    for (let i = 0; i < bushCount; i++) {
      const bx = tx + tw * (0.15 + cellRand(mx, my, 400 + i) * 0.7);
      const by = ty + th * (0.15 + cellRand(mx, my, 420 + i) * 0.7);
      const br = tw * (0.04 + cellRand(mx, my, 440 + i) * 0.04);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath(); ctx.arc(bx + br * 0.4, by + br * 0.4, br, 0, Math.PI * 2); ctx.fill();
      const bGrad = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, br * 0.1, bx, by, br);
      bGrad.addColorStop(0, '#5a7a3c'); bGrad.addColorStop(0.7, '#3a5528'); bGrad.addColorStop(1, '#1e3018');
      ctx.fillStyle = bGrad;
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    }
    if (r3 > 0.6) {
      const stumpCount = 1 + Math.floor(r3 * 2);
      for (let i = 0; i < stumpCount; i++) {
        const sx = tx + tw * (0.2 + cellRand(mx, my, 1000 + i) * 0.6);
        const sy = ty + th * (0.2 + cellRand(mx, my, 1010 + i) * 0.6);
        const sr = tw * (0.04 + cellRand(mx, my, 1020 + i) * 0.02);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.beginPath(); ctx.arc(sx + sr * 0.3, sy + sr * 0.3, sr, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5a4a3a';
        ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3a2e22';
        ctx.beginPath(); ctx.arc(sx, sy, sr * 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(60, 50, 40, 0.6)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(sx, sy, sr * 0.6, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }

  function drawSettlement(ctx, mx, my, tx, ty, tw, th, r1, r2, r3) {
    ctx.fillStyle = 'rgba(60, 55, 45, 0.35)';
    ctx.fillRect(tx + tw * 0.08, ty + th * 0.08, tw * 0.84, th * 0.84);

    const count = r1 > 0.35 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const hw = tw * (0.36 + cellRand(mx, my, 300 + i) * 0.1);
      const hh = th * (0.26 + cellRand(mx, my, 310 + i) * 0.08);
      const hx = tx + tw * (i === 0 ? 0.14 + r2 * 0.12 : 0.48 + r3 * 0.1);
      const hy = ty + th * (i === 0 ? 0.14 + r3 * 0.12 : 0.54 + r2 * 0.1);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(hx + hw * 0.08, hy + hh * 0.12, hw, hh);

      const roofLeft = ctx.createLinearGradient(hx, hy, hx + hw * 0.5, hy + hh);
      roofLeft.addColorStop(0, i % 2 === 0 ? '#7a5a42' : '#6a6f72');
      roofLeft.addColorStop(1, i % 2 === 0 ? '#553a2a' : '#484c4f');
      ctx.fillStyle = roofLeft;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx + hw * 0.5, hy);
      ctx.lineTo(hx + hw * 0.5, hy + hh);
      ctx.lineTo(hx, hy + hh);
      ctx.closePath();
      ctx.fill();

      const roofRight = ctx.createLinearGradient(hx + hw * 0.5, hy, hx + hw, hy + hh);
      roofRight.addColorStop(0, i % 2 === 0 ? '#4a3020' : '#3a3e40');
      roofRight.addColorStop(1, i % 2 === 0 ? '#2e1e12' : '#24282a');
      ctx.fillStyle = roofRight;
      ctx.beginPath();
      ctx.moveTo(hx + hw * 0.5, hy);
      ctx.lineTo(hx + hw, hy);
      ctx.lineTo(hx + hw, hy + hh);
      ctx.lineTo(hx + hw * 0.5, hy + hh);
      ctx.closePath();
      ctx.fill();

      const shineGrad = ctx.createLinearGradient(hx, hy, hx + hw, hy + hh);
      shineGrad.addColorStop(0, 'rgba(255, 240, 200, 0.18)');
      shineGrad.addColorStop(0.5, 'rgba(255, 240, 200, 0)');
      shineGrad.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
      ctx.fillStyle = shineGrad;
      ctx.fillRect(hx, hy, hw, hh);

      ctx.strokeStyle = 'rgba(255, 240, 210, 0.18)';
      ctx.lineWidth = Math.max(1, tw * 0.015);
      ctx.beginPath();
      ctx.moveTo(hx, hy + hh * 0.5);
      ctx.lineTo(hx + hw, hy + hh * 0.5);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
      ctx.lineWidth = 0.6;
      for (let ry = hy + hh * 0.15; ry < hy + hh * 0.85; ry += hh * 0.18) {
        ctx.beginPath(); ctx.moveTo(hx + 1, ry); ctx.lineTo(hx + hw - 1, ry); ctx.stroke();
      }

      ctx.fillStyle = 'rgba(255, 240, 200, 0.15)';
      for (let wx = 0; wx < 2; wx++) {
        for (let wy = 0; wy < 2; wy++) {
          ctx.fillRect(hx + hw * (0.15 + wx * 0.4), hy + hh * (0.2 + wy * 0.4), hw * 0.08, hh * 0.08);
        }
      }

      const chX = hx + hw * (0.65 + cellRand(mx, my, 320 + i) * 0.15);
      const chY = hy + hh * (0.18 + cellRand(mx, my, 330 + i) * 0.12);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(chX + 1.5, chY + 1.5, Math.max(3, tw * 0.06), Math.max(3, th * 0.05));
      ctx.fillStyle = '#3a3530';
      ctx.fillRect(chX, chY, Math.max(3, tw * 0.06), Math.max(3, th * 0.05));
    }
    if (r2 > 0.45) drawRealisticTree(ctx, tx + tw * 0.8, ty + th * 0.25, tw * 0.11, false, mx, my, 9);

    if (r1 > 0.5) {
      ctx.strokeStyle = 'rgba(90, 80, 60, 0.35)';
      ctx.lineWidth = Math.max(1, tw * 0.02);
      ctx.setLineDash([Math.max(2, tw * 0.05), Math.max(2, tw * 0.05)]);
      ctx.beginPath();
      ctx.moveTo(tx + tw * 0.1, ty + th * 0.5);
      ctx.lineTo(tx + tw * 0.9, ty + th * 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (r3 > 0.7) {
      const sx = tx + tw * 0.85;
      const sy = ty + th * 0.85;
      const sr = tw * 0.05;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.beginPath(); ctx.arc(sx + sr * 0.4, sy + sr * 0.4, sr, 0, Math.PI * 2); ctx.fill();
      const sGrad = ctx.createRadialGradient(sx - sr * 0.3, sy - sr * 0.3, sr * 0.1, sx, sy, sr);
      sGrad.addColorStop(0, '#d4b870'); sGrad.addColorStop(1, '#7a6838');
      ctx.fillStyle = sGrad;
      ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
    }
    if (r1 > 0.4) {
      ctx.strokeStyle = 'rgba(80, 70, 50, 0.6)';
      ctx.lineWidth = Math.max(1, tw * 0.015);
      ctx.beginPath();
      ctx.moveTo(tx + tw * 0.1, ty + th * 0.1);
      ctx.lineTo(tx + tw * 0.9, ty + th * 0.1);
      ctx.moveTo(tx + tw * 0.1, ty + th * 0.1);
      ctx.lineTo(tx + tw * 0.1, ty + th * 0.9);
      ctx.stroke();
    }
  }

  function drawIndustrial(ctx, mx, my, tx, ty, tw, th, r1, r2, r3) {
    ctx.fillStyle = 'rgba(50, 48, 44, 0.5)';
    ctx.fillRect(tx + 2, ty + 2, tw - 4, th - 4);

    if (r1 > 0.4) {
      const aw = tw * (0.5 + r2 * 0.16), ah = th * (0.34 + r3 * 0.12);
      const ax = tx + (tw - aw) * 0.5, ay = ty + (th - ah) * 0.5;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(ax + aw * 0.06, ay + ah * 0.1, aw, ah);

      const roofGrad = ctx.createLinearGradient(ax, ay, ax, ay + ah);
      roofGrad.addColorStop(0, '#5a5f62'); roofGrad.addColorStop(0.5, '#484c4f'); roofGrad.addColorStop(1, '#333638');
      ctx.fillStyle = roofGrad;
      ctx.fillRect(ax, ay, aw, ah);

      const shineGrad = ctx.createLinearGradient(ax, ay, ax + aw, ay + ah);
      shineGrad.addColorStop(0, 'rgba(255, 240, 200, 0.15)');
      shineGrad.addColorStop(0.5, 'rgba(255, 240, 200, 0)');
      shineGrad.addColorStop(1, 'rgba(0, 0, 0, 0.15)');
      ctx.fillStyle = shineGrad;
      ctx.fillRect(ax, ay, aw, ah);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = Math.max(1, tw * 0.012);
      for (let rx = ax + aw * 0.1; rx < ax + aw - aw * 0.1; rx += aw * 0.12) {
        ctx.beginPath(); ctx.moveTo(rx, ay + 2); ctx.lineTo(rx, ay + ah - 2); ctx.stroke();
      }

      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath(); ctx.arc(ax + aw * 0.3, ay + ah * 0.3, aw * 0.06, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(ax + aw * 0.7, ay + ah * 0.3, aw * 0.06, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = 'rgba(120, 70, 40, 0.3)';
      ctx.fillRect(ax + aw * 0.15, ay + ah * 0.55, aw * 0.3, ah * 0.2);

      if (r1 > 0.6) {
        const smokeX = ax + aw * 0.85;
        const smokeY = ay + ah * 0.1;
        for (let s = 0; s < 3; s++) {
          const sr = tw * (0.06 + s * 0.03);
          const sGrad = ctx.createRadialGradient(smokeX, smokeY - s * tw * 0.05, sr * 0.2, smokeX, smokeY - s * tw * 0.05, sr);
          sGrad.addColorStop(0, 'rgba(200, 200, 190, 0.25)');
          sGrad.addColorStop(1, 'rgba(200, 200, 190, 0)');
          ctx.fillStyle = sGrad;
          ctx.beginPath(); ctx.arc(smokeX, smokeY - s * tw * 0.05, sr, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else {
      for (let i = 0; i < 2; i++) {
        const cx2 = tx + tw * (0.32 + i * 0.36);
        const cy2 = ty + th * (0.38 + r2 * 0.24);
        const rad = tw * 0.15;

        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath(); ctx.arc(cx2 + rad * 0.3, cy2 + rad * 0.35, rad, 0, Math.PI * 2); ctx.fill();

        const tGrad = ctx.createRadialGradient(cx2 - rad * 0.4, cy2 - rad * 0.4, rad * 0.1, cx2, cy2, rad);
        tGrad.addColorStop(0, '#8a8478'); tGrad.addColorStop(0.6, '#5a544a'); tGrad.addColorStop(1, '#2e2a26');
        ctx.fillStyle = tGrad;
        ctx.beginPath(); ctx.arc(cx2, cy2, rad, 0, Math.PI * 2); ctx.fill();

        ctx.strokeStyle = 'rgba(20, 18, 16, 0.5)';
        ctx.lineWidth = Math.max(1, tw * 0.012);
        ctx.beginPath(); ctx.arc(cx2, cy2, rad * 0.7, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx2, cy2, rad * 0.4, 0, Math.PI * 2); ctx.stroke();

        ctx.fillStyle = 'rgba(255, 250, 230, 0.25)';
        ctx.beginPath(); ctx.arc(cx2 - rad * 0.35, cy2 - rad * 0.35, rad * 0.18, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (r2 > 0.6) {
      const bushCount = 1 + Math.floor(r2 * 2);
      for (let i = 0; i < bushCount; i++) {
        const bx = tx + tw * (0.1 + cellRand(mx, my, 700 + i) * 0.8);
        const by = ty + th * (0.1 + cellRand(mx, my, 720 + i) * 0.8);
        const br = tw * (0.03 + cellRand(mx, my, 740 + i) * 0.03);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath(); ctx.arc(bx + br * 0.4, by + br * 0.4, br, 0, Math.PI * 2); ctx.fill();
        const bGrad = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, br * 0.1, bx, by, br);
        bGrad.addColorStop(0, '#4a6a32'); bGrad.addColorStop(0.7, '#2e4420'); bGrad.addColorStop(1, '#18280f');
        ctx.fillStyle = bGrad;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (r2 > 0.6) {
      const debrisCount = 3 + Math.floor(r2 * 4);
      for (let i = 0; i < debrisCount; i++) {
        const dx = tx + tw * (0.1 + cellRand(mx, my, 950 + i) * 0.8);
        const dy = ty + th * (0.1 + cellRand(mx, my, 960 + i) * 0.8);
        const dr = tw * (0.02 + cellRand(mx, my, 970 + i) * 0.03);
        ctx.fillStyle = 'rgba(60, 55, 50, 0.5)';
        ctx.beginPath(); ctx.rect(dx, dy, dr, dr * 0.5); ctx.fill();
        ctx.fillStyle = 'rgba(120, 70, 40, 0.3)';
        ctx.beginPath(); ctx.rect(dx + dr * 0.2, dy + dr * 0.1, dr * 0.3, dr * 0.3); ctx.fill();
      }
    }
  }

  function drawBunker(ctx, mx, my, tx, ty, tw, th, sector, r1, r2, r3) {
    if (sector.name.includes('аэродром')) {
      ctx.fillStyle = '#3a3f42'; ctx.fillRect(tx, ty + th * 0.2, tw, th * 0.6);
      ctx.strokeStyle = 'rgba(225, 225, 215, 0.42)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(tx, ty + th * 0.5); ctx.lineTo(tx + tw, ty + th * 0.5); ctx.stroke();
      ctx.setLineDash([]);
    } else if (r1 > 0.32) {
      const cx = tx + tw * 0.5, cy = ty + th * 0.5, rad = tw * 0.24;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)'; ctx.beginPath(); ctx.arc(cx + 3.5, cy + 3.5, rad, 0, Math.PI * 2); ctx.fill();
      const bGrad = ctx.createRadialGradient(cx - rad * 0.3, cy - rad * 0.3, rad * 0.1, cx, cy, rad);
      bGrad.addColorStop(0, '#6a7278'); bGrad.addColorStop(0.75, '#484e53'); bGrad.addColorStop(1, '#32363a');
      ctx.fillStyle = bGrad; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#879096'; ctx.lineWidth = 1.1; ctx.stroke();
    }
    if (r1 > 0.5) {
      const bushCount = 1 + Math.floor(r1 * 2);
      for (let i = 0; i < bushCount; i++) {
        const bx = tx + tw * (0.1 + cellRand(mx, my, 700 + i) * 0.8);
        const by = ty + th * (0.1 + cellRand(mx, my, 720 + i) * 0.8);
        const br = tw * (0.03 + cellRand(mx, my, 740 + i) * 0.03);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath(); ctx.arc(bx + br * 0.4, by + br * 0.4, br, 0, Math.PI * 2); ctx.fill();
        const bGrad = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, br * 0.1, bx, by, br);
        bGrad.addColorStop(0, '#4a6a32'); bGrad.addColorStop(0.7, '#2e4420'); bGrad.addColorStop(1, '#18280f');
        ctx.fillStyle = bGrad;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (r2 > 0.5) {
      const craterX = tx + tw * (0.2 + cellRand(mx, my, 980) * 0.6);
      const craterY = ty + th * (0.2 + cellRand(mx, my, 981) * 0.6);
      const craterR = tw * (0.06 + cellRand(mx, my, 982) * 0.04);
      const cGrad = ctx.createRadialGradient(craterX, craterY, 0, craterX, craterY, craterR);
      cGrad.addColorStop(0, 'rgba(20, 18, 16, 0.6)');
      cGrad.addColorStop(1, 'rgba(20, 18, 16, 0)');
      ctx.fillStyle = cGrad;
      ctx.beginPath(); ctx.arc(craterX, craterY, craterR, 0, Math.PI * 2); ctx.fill();
    }
    if (r3 > 0.7) {
      const rw = tw * 0.2, rh = th * 0.15;
      const rx = tx + tw * 0.7, ry = ty + th * 0.7;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.fillRect(rx + 2, ry + 2, rw, rh);
      ctx.fillStyle = '#5a5550';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(rx, ry, rw, rh);
    }
  }

  function drawField(ctx, mx, my, tx, ty, tw, th, sector, r1, r2, r3) {
    const grassCount = 4 + Math.floor(r1 * 6);
    for (let i = 0; i < grassCount; i++) {
      const gx = tx + tw * (0.1 + cellRand(mx, my, 800 + i) * 0.8);
      const gy = ty + th * (0.1 + cellRand(mx, my, 820 + i) * 0.8);
      const gh = tw * (0.03 + cellRand(mx, my, 840 + i) * 0.04);
      ctx.strokeStyle = 'rgba(80, 120, 50, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + (cellRand(mx, my, 860 + i) - 0.5) * gh, gy - gh);
      ctx.stroke();
    }
    const bushCount = 2 + Math.floor(r1 * 4);
    for (let i = 0; i < bushCount; i++) {
      const bx = tx + tw * (0.15 + cellRand(mx, my, 400 + i) * 0.7);
      const by = ty + th * (0.15 + cellRand(mx, my, 420 + i) * 0.7);
      const br = tw * (0.04 + cellRand(mx, my, 440 + i) * 0.04);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath(); ctx.arc(bx + br * 0.4, by + br * 0.4, br, 0, Math.PI * 2); ctx.fill();
      const bGrad = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, br * 0.1, bx, by, br);
      bGrad.addColorStop(0, '#5a7a3c'); bGrad.addColorStop(0.7, '#3a5528'); bGrad.addColorStop(1, '#1e3018');
      ctx.fillStyle = bGrad;
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    }
    const rockCount = 1 + Math.floor(r2 * 3);
    for (let i = 0; i < rockCount; i++) {
      const rx = tx + tw * (0.2 + cellRand(mx, my, 500 + i) * 0.6);
      const ry = ty + th * (0.2 + cellRand(mx, my, 520 + i) * 0.6);
      const rr = tw * (0.03 + cellRand(mx, my, 540 + i) * 0.05);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.beginPath(); ctx.ellipse(rx + rr * 0.5, ry + rr * 0.5, rr * 1.1, rr * 0.7, 0, 0, Math.PI * 2); ctx.fill();
      const rGrad = ctx.createRadialGradient(rx - rr * 0.3, ry - rr * 0.3, rr * 0.1, rx, ry, rr);
      rGrad.addColorStop(0, '#8a8478'); rGrad.addColorStop(0.6, '#5a544a'); rGrad.addColorStop(1, '#2e2a26');
      ctx.fillStyle = rGrad;
      ctx.beginPath(); ctx.ellipse(rx, ry, rr, rr * 0.8, cellRand(mx, my, 560 + i) * Math.PI, 0, Math.PI * 2); ctx.fill();
    }
    if (cellRand(mx, my, 600) > 0.6) {
      ctx.strokeStyle = 'rgba(70, 60, 40, 0.35)';
      ctx.lineWidth = Math.max(1, tw * 0.02);
      ctx.setLineDash([Math.max(2, tw * 0.06), Math.max(2, tw * 0.06)]);
      ctx.beginPath();
      const x1 = tx + tw * 0.2, y1 = ty + th * 0.5;
      const x2 = tx + tw * 0.8, y2 = ty + th * 0.5 + (cellRand(mx, my, 601) - 0.5) * th * 0.4;
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const flowerCount = 2 + Math.floor(r3 * 4);
    for (let i = 0; i < flowerCount; i++) {
      const fx = tx + tw * (0.1 + cellRand(mx, my, 1030 + i) * 0.8);
      const fy = ty + th * (0.1 + cellRand(mx, my, 1040 + i) * 0.8);
      const fr = tw * 0.015;
      const colors = ['#e8d070', '#d08080', '#80a0d0', '#d0d0d0'];
      ctx.fillStyle = colors[Math.floor(cellRand(mx, my, 1050 + i) * colors.length)];
      ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI * 2); ctx.fill();
    }
    if (sector.name.includes('ЛЭП')) {
      const poleX = tx + tw * 0.5;
      const poleY = ty + th * 0.5;
      ctx.strokeStyle = 'rgba(60, 50, 40, 0.6)';
      ctx.lineWidth = Math.max(1.5, tw * 0.03);
      ctx.beginPath();
      ctx.moveTo(poleX, poleY - th * 0.15);
      ctx.lineTo(poleX, poleY + th * 0.15);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(30, 30, 30, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(poleX - tw * 0.1, poleY - th * 0.12);
      ctx.lineTo(poleX + tw * 0.1, poleY - th * 0.12);
      ctx.stroke();
    }
    if (r2 > 0.7) {
      const hayCount = 1 + Math.floor(r2 * 2);
      for (let i = 0; i < hayCount; i++) {
        const hx = tx + tw * (0.2 + cellRand(mx, my, 1300 + i) * 0.6);
        const hy = ty + th * (0.2 + cellRand(mx, my, 1310 + i) * 0.6);
        const hr = tw * (0.06 + cellRand(mx, my, 1320 + i) * 0.03);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.beginPath(); ctx.arc(hx + hr * 0.4, hy + hr * 0.4, hr, 0, Math.PI * 2); ctx.fill();
        const hGrad = ctx.createRadialGradient(hx - hr * 0.3, hy - hr * 0.3, hr * 0.1, hx, hy, hr);
        hGrad.addColorStop(0, '#d4b870');
        hGrad.addColorStop(0.7, '#a89050');
        hGrad.addColorStop(1, '#7a6838');
        ctx.fillStyle = hGrad;
        ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (cellRand(mx, my, 1400) > 0.7) {
      const poleX = tx + tw * 0.5;
      const poleY = ty + th * 0.5;
      ctx.strokeStyle = 'rgba(60, 50, 40, 0.7)';
      ctx.lineWidth = Math.max(1.5, tw * 0.02);
      ctx.beginPath();
      ctx.moveTo(poleX, poleY - th * 0.1);
      ctx.lineTo(poleX, poleY + th * 0.1);
      ctx.stroke();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.beginPath(); ctx.ellipse(poleX + tw * 0.02, poleY + th * 0.12, tw * 0.03, th * 0.015, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawRealisticCellDetails(ctx, mx, my, tx, ty, tw, th, sector) {
    if (sector.group === 'road') {
      drawConnectedRoad(ctx, mx, my, tx, ty, tw, th, sector.name);
      return;
    }
    const r1 = cellRand(mx, my, 71);
    const r2 = cellRand(mx, my, 72);
    const r3 = cellRand(mx, my, 73);

    if (sector.group === 'base') { drawBase(ctx, mx, my, tx, ty, tw, th); return; }
    if (sector.group === 'swamp') { drawSwamp(ctx, mx, my, tx, ty, tw, th, r1, r2, r3); return; }
    if (sector.group === 'quarry') { drawQuarry(ctx, mx, my, tx, ty, tw, th, sector, r1, r2, r3); return; }
    if (sector.group === 'forest') { drawForest(ctx, mx, my, tx, ty, tw, th, sector, r1, r2, r3); return; }
    if (sector.group === 'settlement') { drawSettlement(ctx, mx, my, tx, ty, tw, th, r1, r2, r3); return; }
    if (sector.group === 'industrial') { drawIndustrial(ctx, mx, my, tx, ty, tw, th, r1, r2, r3); return; }
    if (sector.group === 'bunker') { drawBunker(ctx, mx, my, tx, ty, tw, th, sector, r1, r2, r3); return; }
    if (sector.group === 'field') { drawField(ctx, mx, my, tx, ty, tw, th, sector, r1, r2, r3); return; }

    if (r1 > 0.52) drawRealisticTree(ctx, tx + tw * (0.25 + r2 * 0.5), ty + th * (0.25 + r3 * 0.5), tw * 0.11, false, mx, my, 0);
    if (sector.name.includes('ЛЭП')) {
      ctx.strokeStyle = 'rgba(20, 22, 18, 0.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(tx, ty + th * 0.25); ctx.lineTo(tx + tw, ty + th * 0.78); ctx.stroke();
      ctx.strokeStyle = 'rgba(170, 175, 165, 0.28)';
      ctx.beginPath(); ctx.moveTo(tx, ty + th * 0.2); ctx.lineTo(tx + tw, ty + th * 0.73); ctx.stroke();
    }
  }

  KV7.render = KV7.render || {};
  KV7.render.cells = { drawRealisticCellDetails };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('minimap.js: KV7 не загружен');
    return;
  }

  const RADAR_RADIUS = KV7.CONST.RADAR_RADIUS;
  const isAdjacentOrSame = KV7.isAdjacentOrSame;

  let mcellEls = null;
  let minimapEl = null;

  function ensureMinimapCells() {
    minimapEl = document.getElementById('minimap');
    if (!minimapEl) return;
    if (mcellEls && mcellEls.length === 25 && mcellEls[0].parentElement === minimapEl) return;
    minimapEl.innerHTML = '';
    mcellEls = [];
    for (let i = 0; i < 25; i++) {
      const s = document.createElement('span');
      s.setAttribute('aria-disabled', 'true');
      s.setAttribute('aria-hidden', 'true');
      minimapEl.appendChild(s);
      mcellEls.push(s);
    }
    minimapEl.addEventListener('mousemove', (e) => {
      const rect = minimapEl.getBoundingClientRect();
      const cellSize = rect.width / 5;
      const col = Math.floor((e.clientX - rect.left) / cellSize);
      const row = Math.floor((e.clientY - rect.top) / cellSize);
      mcellEls.forEach((el, idx) => {
        el.classList.toggle('hover', idx === row * 5 + col);
      });
    });
    minimapEl.addEventListener('mouseleave', () => {
      mcellEls.forEach((el) => el.classList.remove('hover'));
    });
    minimapEl.addEventListener('click', (e) => {
      const rect = minimapEl.getBoundingClientRect();
      const cellSize = rect.width / 5;
      const col = Math.floor((e.clientX - rect.left) / cellSize);
      const row = Math.floor((e.clientY - rect.top) / cellSize);
      const idx = row * 5 + col;
      const el = mcellEls[idx];
      if (el) {
        el.classList.add('clicked');
        setTimeout(() => el.classList.remove('clicked'), 300);
      }
    });
  }

  function getMinimapCells() {
    return mcellEls;
  }

  function renderRemotePlayers(params) {
    const { x, y, remotePlayers } = params || {};
    document.querySelectorAll('.other-dot, .other-name').forEach((el) => el.remove());
    const mapEl = document.getElementById('minimap');
    if (!mapEl || !remotePlayers) return;
    remotePlayers.forEach((rp) => {
      const dx = rp.x - x;
      const dy = rp.y - y;
      if (Math.abs(dx) > RADAR_RADIUS || Math.abs(dy) > RADAR_RADIUS) return;
      const gridX = dx + RADAR_RADIUS;
      const gridY = dy + RADAR_RADIUS;
      const cellIndex = gridY * (RADAR_RADIUS * 2 + 1) + gridX;
      const cellEl = mapEl.children[cellIndex];
      if (!cellEl) return;
      const dot = document.createElement('span');
      dot.className = 'other-dot';
      if (dx === 0 && dy === 0) dot.classList.add('self');
      cellEl.appendChild(dot);
      if (dx === 0 && dy === 0 && rp.name) {
        const nameEl = document.createElement('span');
        nameEl.className = 'other-name';
        nameEl.textContent = rp.name.slice(0, 10);
        cellEl.appendChild(nameEl);
      }
    });
  }

  KV7.render = KV7.render || {};
  KV7.render.minimap = {
    ensureMinimapCells,
    getMinimapCells,
    renderRemotePlayers
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('radar.js: KV7 не загружен');
    return;
  }
  if (!KV7.terrain) {
    console.error('radar.js: terrain.js не загружен');
    return;
  }
  if (!KV7.render || !KV7.render.ground) {
    console.error('radar.js: ground.js не загружен');
    return;
  }

  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const RADAR_RADIUS = KV7.CONST.RADAR_RADIUS;
  const { cellRand, clearSectorCache, getSectorCached: terrainGetSectorCached, getSectorInfo } = KV7.terrain;
  const { grainCanvas, groundBlendCanvas, buildSmoothGroundBuffer } = KV7.render.ground;

  function getSectorCached(mx, my) {
    return terrainGetSectorCached(mx, my, getSectorInfo);
  }

  const cachedMapCanvas = document.createElement('canvas');
  let cachedMapKey = '';
  let radarAnim = null;
  let radarAnimRaf = null;
  let lastDrawnX = null;
  let lastDrawnY = null;

  let deps = null;

  function initRadar(dependencies) {
    deps = dependencies || {};
  }

  function ensureMapBuffer(stepX, stepY, dpr) {
    const state = deps.getState();
    const x = state.x;
    const y = state.y;
    const currentWeather = state.currentWeather;
    const phase = state.timePhase;
    const key = `${x},${y},${MAP_SIZE},${RADAR_RADIUS},${stepX.toFixed(2)},${stepY.toFixed(2)},${dpr},${currentWeather},${phase}`;
    if (cachedMapKey === key) return;
    cachedMapKey = key;
    const bufW = Math.max(1, Math.round(9 * stepX));
    const bufH = Math.max(1, Math.round(9 * stepY));
    cachedMapCanvas.width = Math.round(bufW * dpr);
    cachedMapCanvas.height = Math.round(bufH * dpr);
    const cctx = cachedMapCanvas.getContext('2d');
    if (!cctx) return;
    cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const originTileX = x - RADAR_RADIUS - 2;
    const originTileY = y - RADAR_RADIUS - 2;
    buildSmoothGroundBuffer(originTileX, originTileY);
    cctx.imageSmoothingEnabled = true;
    cctx.drawImage(groundBlendCanvas, 0, 0, bufW, bufH);

    const lightGrad = cctx.createLinearGradient(0, 0, bufW, bufH);
    lightGrad.addColorStop(0, 'rgba(255, 240, 200, 0.05)');
    lightGrad.addColorStop(0.5, 'rgba(255, 240, 200, 0)');
    lightGrad.addColorStop(1, 'rgba(0, 0, 0, 0.05)');
    cctx.fillStyle = lightGrad;
    cctx.fillRect(0, 0, bufW, bufH);

    const timeOfDay = deps.getTimeOfDay();
    if (timeOfDay.phase === 'dawn' || timeOfDay.phase === 'dusk') {
      cctx.save();
      cctx.globalCompositeOperation = 'overlay';
      cctx.fillStyle = 'rgba(255, 180, 100, 0.08)';
      cctx.fillRect(0, 0, bufW, bufH);
      cctx.restore();
    } else if (timeOfDay.phase === 'night') {
      cctx.save();
      cctx.globalCompositeOperation = 'multiply';
      cctx.fillStyle = 'rgba(40, 50, 90, 0.35)';
      cctx.fillRect(0, 0, bufW, bufH);
      cctx.restore();
    }

    const pat = cctx.createPattern(grainCanvas, 'repeat');
    if (pat) {
      cctx.save(); cctx.globalCompositeOperation = 'overlay'; cctx.globalAlpha = 0.32;
      cctx.fillStyle = pat; cctx.fillRect(0, 0, bufW, bufH); cctx.restore();
    }

    const vig = cctx.createRadialGradient(bufW / 2, bufH / 2, Math.min(bufW, bufH) * 0.3, bufW / 2, bufH / 2, Math.max(bufW, bufH) * 0.75);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
    cctx.fillStyle = vig;
    cctx.fillRect(0, 0, bufW, bufH);

    const fogGrad = cctx.createRadialGradient(bufW / 2, bufH / 2, 0, bufW / 2, bufH / 2, Math.max(bufW, bufH) * 0.6);
    fogGrad.addColorStop(0, 'rgba(200, 210, 190, 0.08)');
    fogGrad.addColorStop(0.5, 'rgba(200, 210, 190, 0.03)');
    fogGrad.addColorStop(1, 'rgba(200, 210, 190, 0)');
    cctx.fillStyle = fogGrad;
    cctx.fillRect(0, 0, bufW, bufH);

    cctx.save();
    for (let i = 0; i < 60; i++) {
      const px = cellRand(i, 2, 1200) * bufW;
      const py = cellRand(i, 3, 1201) * bufH;
      const pr = 1 + cellRand(i, 4, 1202) * 2;
      cctx.fillStyle = `rgba(217, 184, 108, ${0.05 + cellRand(i, 5, 1203) * 0.1})`;
      cctx.beginPath();
      cctx.arc(px, py, pr, 0, Math.PI * 2);
      cctx.fill();
    }
    cctx.restore();

    const edgeGrad = cctx.createRadialGradient(bufW / 2, bufH / 2, Math.min(bufW, bufH) * 0.3, bufW / 2, bufH / 2, Math.max(bufW, bufH) * 0.8);
    edgeGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    edgeGrad.addColorStop(0.7, 'rgba(0, 0, 0, 0.15)');
    edgeGrad.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
    cctx.fillStyle = edgeGrad;
    cctx.fillRect(0, 0, bufW, bufH);

    clearSectorCache();
    for (let dy = -2; dy <= 6; dy++) {
      for (let dx = -2; dx <= 6; dx++) {
        const mx = x + (dx - RADAR_RADIUS);
        const my = y + (dy - RADAR_RADIUS);
        if (mx < 0 || my < 0 || mx >= MAP_SIZE || my >= MAP_SIZE) continue;
        const tx = (dx + 2) * stepX;
        const ty = (dy + 2) * stepY;
        const sector = getSectorCached(mx, my);
        deps.drawRealisticCellDetails(cctx, mx, my, tx, ty, stepX, stepY, sector);
      }
    }

    if (currentWeather === 'rain') {
      cctx.save();
      cctx.strokeStyle = 'rgba(180, 200, 220, 0.15)';
      cctx.lineWidth = 1;
      for (let i = 0; i < 80; i++) {
        const rx = cellRand(i, 10, 1300) * bufW;
        const ry = cellRand(i, 11, 1301) * bufH;
        cctx.beginPath();
        cctx.moveTo(rx, ry);
        cctx.lineTo(rx - 4, ry + 14);
        cctx.stroke();
      }
      cctx.restore();
    } else if (currentWeather === 'snow') {
      cctx.save();
      for (let i = 0; i < 100; i++) {
        const px = cellRand(i, 12, 1310) * bufW;
        const py = cellRand(i, 13, 1311) * bufH;
        const pr = 1 + cellRand(i, 14, 1312) * 2;
        cctx.fillStyle = `rgba(255, 255, 255, ${0.3 + cellRand(i, 15, 1313) * 0.5})`;
        cctx.beginPath();
        cctx.arc(px, py, pr, 0, Math.PI * 2);
        cctx.fill();
      }
      cctx.restore();
    } else if (currentWeather === 'hail') {
      cctx.save();
      for (let i = 0; i < 40; i++) {
        const px = cellRand(i, 16, 1320) * bufW;
        const py = cellRand(i, 17, 1321) * bufH;
        const pr = 2 + cellRand(i, 18, 1322) * 2;
        cctx.fillStyle = `rgba(220, 230, 240, ${0.5 + cellRand(i, 19, 1323) * 0.4})`;
        cctx.beginPath();
        cctx.arc(px, py, pr, 0, Math.PI * 2);
        cctx.fill();
      }
      cctx.restore();
    }
  }

  function drawRadarCanvasWithRects(frameRect, mapRect, offsetX, offsetY) {
    const canvas = document.getElementById('radar-canvas');
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(frameRect.width));
    const ch = Math.max(1, Math.round(frameRect.height));
    const targetW = Math.round(cw * dpr);
    const targetH = Math.round(ch * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW; canvas.height = targetH;
    }
    const gap = 4;
    const offsetLeft = mapRect.left - frameRect.left;
    const offsetTop = mapRect.top - frameRect.top;
    const cellW = (mapRect.width - gap * 4) / 5;
    const cellH = (mapRect.height - gap * 4) / 5;
    const stepX = cellW + gap;
    const stepY = cellH + gap;
    ensureMapBuffer(stepX, stepY, dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const srcX = (2 * stepX) * dpr;
    const srcY = (2 * stepY) * dpr;
    const srcW = (5 * stepX) * dpr;
    const srcH = (5 * stepY) * dpr;
    ctx.drawImage(
      cachedMapCanvas,
      srcX, srcY, srcW, srcH,
      offsetLeft + offsetX * stepX,
      offsetTop + offsetY * stepY,
      mapRect.width,
      mapRect.height
    );
  }

  function drawRadarCanvas(offsetX = 0, offsetY = 0) {
    const frame = document.getElementById('radar-frame');
    const minimap = document.getElementById('minimap');
    if (!frame || !minimap) return;
    const frameRect = frame.getBoundingClientRect();
    const mapRect = minimap.getBoundingClientRect();
    if (frameRect.width <= 0 || mapRect.width <= 0) return;
    drawRadarCanvasWithRects(frameRect, mapRect, offsetX, offsetY);
  }

  function triggerRadarGlide(fromDx, fromDy) {
    if (radarAnimRaf !== null) { cancelAnimationFrame(radarAnimRaf); radarAnimRaf = null; }
    const frame = document.getElementById('radar-frame');
    const minimap = document.getElementById('minimap');
    if (!frame || !minimap) { drawRadarCanvas(0, 0); return; }
    const frameRect = frame.getBoundingClientRect();
    const mapRect = minimap.getBoundingClientRect();
    if (frameRect.width <= 0 || mapRect.width <= 0) { drawRadarCanvas(0, 0); return; }
    radarAnim = { fromDx, fromDy, start: performance.now(), duration: 260 };
    const stepFrame = (now) => {
      if (!radarAnim) return;
      const p = Math.min(1, (now - radarAnim.start) / radarAnim.duration);
      const ease = 1 - Math.pow(1 - p, 3);
      const curOffX = radarAnim.fromDx * (1 - ease);
      const curOffY = radarAnim.fromDy * (1 - ease);
      drawRadarCanvasWithRects(frameRect, mapRect, curOffX, curOffY);
      if (p < 1) radarAnimRaf = requestAnimationFrame(stepFrame);
      else { radarAnim = null; radarAnimRaf = null; drawRadarCanvasWithRects(frameRect, mapRect, 0, 0); }
    };
    radarAnimRaf = requestAnimationFrame(stepFrame);
  }

  function invalidateCache() {
    cachedMapKey = '';
  }

  function getLastDrawn() {
    return { x: lastDrawnX, y: lastDrawnY };
  }
  function setLastDrawn(nx, ny) {
    lastDrawnX = nx;
    lastDrawnY = ny;
  }
  function isGliding() {
    return radarAnim !== null;
  }

  KV7.render = KV7.render || {};
  KV7.render.radar = {
    initRadar,
    ensureMapBuffer,
    drawRadarCanvasWithRects,
    drawRadarCanvas,
    triggerRadarGlide,
    invalidateCache,
    getLastDrawn,
    setLastDrawn,
    isGliding
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('durations.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.constants) {
    console.error('durations.js: constants.js не загружен');
    return;
  }
  if (!KV7.terrain) {
    console.error('durations.js: terrain.js не загружен');
    return;
  }

  KV7.game.logic = KV7.game.logic || {};

  const C = KV7.game.constants;
  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const getSectorInfo = KV7.terrain.getSectorInfo;

  function getMoveTimeDetails(targetX, targetY, bagCount) {
    const state = KV7.game.state.get();
    const player = state.player;
    const sector = getSectorInfo(targetX, targetY);
    const safeCount = Math.max(0, Math.min(BAG_CAPACITY, Number(bagCount) || 0));
    const bagMs = safeCount * C.BAG_ITEM_PENALTY_MS;
    const dev = player && player.equipment && player.equipment.device;
    const moveMult = (dev && dev.effect === 'moveSpeed')
      ? Math.max(0.7, 1 - (Number(dev.val) || 0) / 100)
      : 1;
    const terrainMs = Math.max(800, Math.round((sector.terrainMs * moveMult) / 50) * 50);
    const totalMs = terrainMs + bagMs;
    return { sector: sector, terrainMs: terrainMs, bagMs: bagMs, totalMs: totalMs };
  }

  function getSearchTimeDetails(mx, my) {
    const state = KV7.game.state.get();
    const player = state.player;
    const sector = getSectorInfo(mx, my);
    const baseMs = C.SEARCH_BASE_BY_GROUP[sector.group] != null
      ? C.SEARCH_BASE_BY_GROUP[sector.group]
      : 2600;
    const skills = (player && player.skills) || {};
    const searchLvl = Math.max(1, Math.min(10, Number(skills.search) || 1));
    const orientLvl = Math.max(1, Math.min(10, Number(skills.orient) || 1));
    const searchMult = Math.max(0.55, 1 - (searchLvl - 1) * 0.05);
    const orientMult = Math.max(0.64, 1 - (orientLvl - 1) * 0.04);
    const skillsMult = searchMult * orientMult;

    let talentMult = 1;
    const talents = (player && player.talents) || {};
    const natureGroups = { forest: 1, field: 1, swamp: 1, quarry: 1 };
    const urbanGroups = { settlement: 1, industrial: 1, bunker: 1, base: 1 };
    if (talents.pathfinder && natureGroups[sector.group]) talentMult *= 0.8;
    if (talents.scavenger && urbanGroups[sector.group]) talentMult *= 0.8;
    if (talents.keenEye) talentMult *= 0.85;

    const dev = player && player.equipment && player.equipment.device;
    if (dev && dev.effect === 'searchSpeed') {
      talentMult *= Math.max(0.7, 1 - (Number(dev.val) || 0) / 100);
    }

    const totalMs = Math.max(900, Math.round((baseMs * skillsMult * talentMult) / 100) * 100);
    return {
      sector: sector,
      baseMs: baseMs,
      skillsMult: skillsMult,
      talentMult: talentMult,
      totalMs: totalMs
    };
  }

  KV7.game.logic.durations = {
    getMoveTimeDetails: getMoveTimeDetails,
    getSearchTimeDetails: getSearchTimeDetails
  };
})();(function () {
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

    // Клиент НЕ завершает переход — ждёт player-move-complete от сервера.
  }

  function startMoveTimer() {
    const pm = KV7.game.state.getActiveMove();
    if (!pm) {
      KV7.game.state.clearMoveTimer();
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
    // Вызывается только из handlers.js при получении player-move-complete от сервера.
    if (state.moveCompleting) return;
    state.moveCompleting = true;
    KV7.game.state.clearMoveTimer();
    try {
      KV7.runWithStableScroll(function () {
        state.player.pendingMove = null;
        state.x = state.player.x;
        state.y = state.player.y;
        state.cell = KV7.game.state.getCellRecord(state.x, state.y);
        const sector = getSectorInfo(state.x, state.y);
        state.currentLogMsg = 'Прибыл в ' + sector.name + ' [' + state.x + ', ' + state.y + '].';
        if (KV7.game.net && KV7.game.net.actions && KV7.game.net.actions.persistOnly) {
          KV7.game.net.actions.persistOnly();
        }
        try { history.replaceState(null, '', KV7.buildSectorUrl(state.x, state.y)); } catch (_) {}
        if (KV7.game.ui && KV7.game.ui.panels && KV7.game.ui.panels.render) {
          KV7.game.ui.panels.render();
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
})();(function () {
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
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('ws.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.state) {
    console.error('ws.js: state.js не загружен');
    return;
  }

  KV7.game.net = KV7.game.net || {};
  const state = KV7.game.state.get();

  const SERVER_URL = window.KV7_WS_URL ||
    ((window.location.protocol === 'https:' ? 'wss://' : 'ws://') + window.location.host);

  function startHeartbeat() {
    stopHeartbeat();
    state.pingTimer = setInterval(function () {
      if (state.socket && state.socket.readyState === 1) {
        sendToServer({ type: 'ping', t: Date.now() });
      }
    }, 25000);
  }

  function stopHeartbeat() {
    if (state.pingTimer) {
      clearInterval(state.pingTimer);
      state.pingTimer = null;
    }
  }

  function sendToServer(obj) {
    if (!state.socket || state.socket.readyState !== 1) return false;
    try {
      state.socket.send(JSON.stringify(obj));
      return true;
    } catch (_) {
      return false;
    }
  }

  function scheduleReconnect() {
    if (state.socketReconnectTimer) return;
    state.reconnectAttempt++;
    const delay = Math.min(30000, 1000 * Math.pow(1.5, state.reconnectAttempt - 1));
    state.socketReconnectTimer = setTimeout(function () {
      state.socketReconnectTimer = null;
      connectToServer();
    }, delay);
  }

  function connectToServer() {
    if (state.socket && (state.socket.readyState === 0 || state.socket.readyState === 1)) return;
    try {
      state.socket = new WebSocket(SERVER_URL);
    } catch (e) {
      console.error('[ws] create error:', e);
      scheduleReconnect();
      return;
    }

    const connectTimeout = setTimeout(function () {
      if (state.socket && state.socket.readyState === 0) {
        try { state.socket.close(); } catch (_) {}
      }
    }, 10000);

    state.socket.onopen = async function () {
      clearTimeout(connectTimeout);
      state.socketConnected = true;
      state.reconnectAttempt = 0;
      if (state.socketReconnectTimer) {
        clearTimeout(state.socketReconnectTimer);
        state.socketReconnectTimer = null;
      }
      startHeartbeat();
      console.log('[ws] connected');
      try {
        const ticket = await Promise.race([
          KV7.apiGameTicket(),
          new Promise(function (_, rej) {
            setTimeout(function () { rej(new Error('ticket_timeout')); }, 5000);
          })
        ]);
        if (ticket === null) {
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          window.location.replace('auth.html?next=' + next + '&reason=expired');
          return;
        }
        if (!ticket) {
          console.warn('[ws] no ticket — retry');
          state.socketConnected = false;
          try { state.socket.close(); } catch (_) {}
          return;
        }
        const player = state.player;
        sendToServer({
          type: 'auth',
          ticket: ticket,
          name: player.username,
          x: player.x,
          y: player.y,
          atk: player.atk
        });
      } catch (e) {
        console.error('[ws] auth error:', e);
        state.socketConnected = false;
        try { state.socket.close(); } catch (_) {}
      }
    };

    state.socket.onmessage = function (event) {
      let msg;
      try { msg = JSON.parse(event.data); } catch (_) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (KV7.game.net.handlers && KV7.game.net.handlers.handleServerMessage) {
        KV7.game.net.handlers.handleServerMessage(msg);
      }
    };

    state.socket.onclose = function () {
      clearTimeout(connectTimeout);
      state.socketConnected = false;
      stopHeartbeat();
      console.log('[ws] disconnected');
      scheduleReconnect();
    };

    state.socket.onerror = function (e) {
      console.error('[ws] error:', e && e.message ? e.message : e);
    };
  }

  KV7.game.net.ws = {
    connectToServer: connectToServer,
    scheduleReconnect: scheduleReconnect,
    sendToServer: sendToServer,
    startHeartbeat: startHeartbeat,
    stopHeartbeat: stopHeartbeat,
    SERVER_URL: SERVER_URL
  };
})();(function () {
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
    KV7.savePlayer(ctx, { cells: cells });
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

    const nowMs = Date.now();
    if (nowMs - state.lastMoveSendAt < 220) return;
    state.lastMoveSendAt = nowMs;

    if (state.socketConnected && sendToServer({
      type: 'move-start',
      toX: targetX,
      toY: targetY,
      fromX: state.x,
      fromY: state.y
    })) {
      return;
    }

    applyAction('Нет соединения с сервером — переход недоступен.');
  }

  function startSearch() {
    const player = state.player;
    if (player.hp <= 0) return;
    if (KV7.game.state.getActiveMove() || KV7.game.state.getActiveSearch()) return;
    if (!KV7.game.state.canSearchCell(state.cell)) return;

    if (state.socketConnected && sendToServer({ type: 'search-start', x: state.x, y: state.y })) {
      return;
    }

    applyAction('Нет соединения с сервером — осмотр недоступен.');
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

      if (state.socketConnected) {
        sendToServer({
          type: 'vitals-sync',
          energy: player.energy,
          hunger: player.hunger,
          thirst: player.thirst
        });
      }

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

    if (state.socketConnected && sendToServer({ type: 'cell-attack', x: state.x, y: state.y, atk: player.atk })) {
      playSound('shot');
      return;
    }

    applyAction('Нет соединения с сервером — атака недоступна.');
  }

  function takeLoot() {
    const player = state.player;
    const cell = state.cell;
    if (!cell || !cell.loot) return;
    if (KV7.game.state.getActiveMove() || KV7.game.state.getActiveSearch()) return;

    if (player.bag.length >= BAG_CAPACITY) {
      applyAction('Рюкзак полон — освободите слот на странице инвентаря.');
      return;
    }

    if (state.socketConnected && sendToServer({ type: 'cell-take-loot', x: state.x, y: state.y })) {
      playSound('loot');
      return;
    }

    applyAction('Нет соединения с сервером — взять лут недоступно.');
  }

  function respawnPlayer() {
    const player = state.player;
    if (!state.socketConnected) {
      applyAction('Нет соединения с сервером — возрождение недоступно.');
      return;
    }
    sendToServer({ type: 'respawn' });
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
})();(function () {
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
          if (msg.hasMonster === false) targetCell.monster = null;
          if (msg.hasLoot === false) targetCell.loot = null;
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
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('radio.js: KV7 не загружен');
    return;
  }

  const RADIO_KEY = KV7.KEYS.RADIO;
  const readJson = KV7.readJson;
  const writeJson = KV7.writeJson;
  const nameSafe = KV7.escapeHtml;

  const DEFAULT_RADIO = [{ author: 'Пост-3', text: 'Сектор КВАДРАТ-7 открыт. Берегите Осколки.' }];

  function pushRadio(author, text) {
    const list = readJson(RADIO_KEY, DEFAULT_RADIO);
    list.push({ author, text });
    writeJson(RADIO_KEY, list.slice(-30));
  }

  let lastRadioSignature = '';
  function renderRadio() {
    const list = readJson(RADIO_KEY, DEFAULT_RADIO);
    const sig = list.map((e) => `${e.author}\u0000${e.text}`).join('\u0001');
    if (sig === lastRadioSignature) return;
    lastRadioSignature = sig;
    const box = document.getElementById('radio-log');
    if (!box) return;
    box.innerHTML = '';
    list.forEach((entry) => {
      const line = document.createElement('div');
      line.className = 'radio-line';
      const iconHtml = window.kv7Icon ? window.kv7Icon('radio', entry.author, '', 'sm') : '';
      line.innerHTML = iconHtml + '<b>' + nameSafe(entry.author) + ':</b> ' + nameSafe(entry.text);
      box.appendChild(line);
    });
    box.scrollTop = box.scrollHeight;
  }

  KV7.ui = KV7.ui || {};
  KV7.ui.radio = { pushRadio, renderRadio };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('progress.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};
  KV7.game.ui = KV7.game.ui || {};

  function updatePanelStatusBar(pct) {
    const fillEl = document.getElementById('travel-fill');
    if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
  }

  function updateSearchBar(pct) {
    const fillEl = document.getElementById('search-fill');
    if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
  }

  function resetSearchBar() {
    const fillEl = document.getElementById('search-fill');
    if (fillEl) fillEl.style.width = '0%';
  }

  KV7.game.ui.progress = {
    updatePanelStatusBar: updatePanelStatusBar,
    updateSearchBar: updateSearchBar,
    resetSearchBar: resetSearchBar
  };
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('nav.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.state) {
    console.error('nav.js: state.js не загружен');
    return;
  }
  if (!KV7.game.logic || !KV7.game.logic.durations) {
    console.error('nav.js: durations.js не загружен');
    return;
  }
  if (!KV7.game.net || !KV7.game.net.actions) {
    console.error('nav.js: actions.js не загружен');
    return;
  }

  KV7.game.ui = KV7.game.ui || {};

  const state = KV7.game.state.get();
  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const getMoveTimeDetails = KV7.game.logic.durations.getMoveTimeDetails;
  const moveTo = KV7.game.net.actions.moveTo;

  function bindNav(id, label, ariaLabel, nx, ny) {
    const el = document.getElementById(id);
    if (!el) return;

    el.setAttribute('aria-label', ariaLabel);

    const outOfBounds = nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE;
    const isBusy = Boolean(KV7.game.state.getActiveMove() || KV7.game.state.getActiveSearch());
    const disabled = outOfBounds || isBusy || state.player.hp <= 0;

    if (outOfBounds) {
      el.textContent = label;
      el.title = '';
    } else {
      const moveInfo = getMoveTimeDetails(nx, ny, state.player.bag.length);
      el.textContent = label + ' · ' + (moveInfo.totalMs / 1000).toFixed(1) + 'с';
      el.title = moveInfo.sector.name + ': рельеф ' +
        (moveInfo.terrainMs / 1000).toFixed(1) + 'с + рюкзак ' +
        (moveInfo.bagMs / 1000).toFixed(1) + 'с';
    }

    el.disabled = disabled;
    el.onclick = disabled ? null : function () { moveTo(nx, ny); };
  }

  function bindAllNav() {
    bindNav('btn-n', '▲ С', 'Север', state.x, state.y - 1);
    bindNav('btn-s', '▼ Ю', 'Юг', state.x, state.y + 1);
    bindNav('btn-w', '◀ З', 'Запад', state.x - 1, state.y);
    bindNav('btn-e', '▶ В', 'Восток', state.x + 1, state.y);
  }

  KV7.game.ui.nav = {
    bindNav: bindNav,
    bindAllNav: bindAllNav
  };
})();(function () {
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
})();(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    const fatal = document.createElement('div');
    fatal.className = 'fatal';
    fatal.setAttribute('role', 'alert');
    fatal.textContent = 'Ошибка: common.js не загружен. Обновите страницу.';
    document.body.appendChild(fatal);
    return;
  }

  const required = [
    ['terrain', 'terrain.js'],
    ['loot', 'loot.js'],
    ['render.trees', 'trees.js'],
    ['render.roads', 'roads.js'],
    ['render.ground', 'ground.js'],
    ['render.cells', 'cells.js'],
    ['render.minimap', 'minimap.js'],
    ['render.radar', 'radar.js'],
    ['ui.radio', 'radio.js'],
    ['game.constants', 'constants.js'],
    ['game.state', 'state.js'],
    ['game.time', 'time.js'],
    ['game.weather', 'weather.js'],
    ['game.logic.durations', 'durations.js'],
    ['game.logic.move', 'move.js'],
    ['game.logic.search', 'search.js'],
    ['game.net.ws', 'ws.js'],
    ['game.net.actions', 'actions.js'],
    ['game.net.handlers', 'handlers.js'],
    ['game.ui.progress', 'progress.js'],
    ['game.ui.nav', 'nav.js'],
    ['game.ui.panels', 'panels.js']
  ];

  function hasPath(obj, path) {
    const parts = path.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length; i++) {
      if (cur == null) return false;
      cur = cur[parts[i]];
    }
    return cur != null;
  }

  for (let i = 0; i < required.length; i++) {
    const path = required[i][0];
    const file = required[i][1];
    if (!hasPath(KV7, path)) {
      const fatal = document.createElement('div');
      fatal.className = 'fatal';
      fatal.setAttribute('role', 'alert');
      fatal.textContent = 'Ошибка: ' + file + ' не загружен. Обновите страницу.';
      document.body.appendChild(fatal);
      console.error('main.js: missing KV7.' + path + ' (' + file + ')');
      return;
    }
  }

  const state = KV7.game.state.get();
  const C = KV7.game.constants;
  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const DEFAULT_CELL_MSG = KV7.CONST.DEFAULT_CELL_MSG;
  const isAdjacentOrSame = KV7.isAdjacentOrSame;
  const buildPageUrl = KV7.buildSectorUrl;
  const saveScrollPosition = KV7.saveScrollPosition;
  const restoreScrollPosition = KV7.restoreScrollPosition;
  const consumeFlashMessage = KV7.consumeFlashMessage;
  const clearFlashMessage = KV7.clearFlashMessage;
  const setFlashMessage = KV7.setFlashMessage;
  const runWithStableScroll = KV7.runWithStableScroll;

  const getSectorInfo = KV7.terrain.getSectorInfo;
  const renderPanels = KV7.game.ui.panels.render;
  const renderRemotePlayers = KV7.game.ui.panels.renderRemotePlayers;
  const startMoveTimer = KV7.game.logic.move.startMoveTimer;
  const startSearchTimer = KV7.game.logic.search.startSearchTimer;
  const completePendingMove = KV7.game.logic.move.completePendingMove;
  const completePendingSearch = KV7.game.logic.search.completePendingSearch;
  const updateMoveProgressUI = KV7.game.logic.move.updateMoveProgressUI;
  const updateSearchProgressUI = KV7.game.logic.search.updateSearchProgressUI;
  const performSectorLootGeneration = KV7.game.logic.search.performSectorLootGeneration;
  const invalidateRadarCache = KV7.render.radar.invalidateCache;
  const drawRadarCanvas = KV7.render.radar.drawRadarCanvas;
  const isRadarGliding = KV7.render.radar.isGliding;
  const initRadar = KV7.render.radar.initRadar;
  const connectToServer = KV7.game.net.ws.connectToServer;
  const sendToServer = KV7.game.net.ws.sendToServer;
  const persistOnly = KV7.game.net.actions.persistOnly;
  const sendRadio = KV7.game.net.actions.sendRadio;
  const logout = KV7.game.net.actions.logout;

  initRadar({
    getState: function () {
      return {
        x: state.x,
        y: state.y,
        currentWeather: KV7.game.weather.getWeather(),
        timePhase: KV7.game.time.getTimeOfDay().phase
      };
    },
    getTimeOfDay: KV7.game.time.getTimeOfDay,
    drawRealisticCellDetails: KV7.render.cells.drawRealisticCellDetails
  });

  function restorePositionAndPending() {
    const player = state.player;

    state.x = state.baseX;
    state.y = state.baseY;

    const restoredMove = player.hp > 0 ? KV7.getValidPendingMove(player, state.baseX, state.baseY) : null;

    if (restoredMove && Date.now() >= restoredMove.endsAt) {
      const res = KV7.finalizeMoveIfDue(player, Date.now());
      state.baseX = player.x;
      state.baseY = player.y;
      state.x = state.baseX;
      state.y = state.baseY;
      player.pendingSearch = null;
      state.currentLogMsg = 'Прибыл в ' + getSectorInfo(state.x, state.y).name + ' [' + state.x + ', ' + state.y + '].' +
        (res.leveledOrient ? ' Ориентирование повышено до ур. ' + player.skills.orient + ' (+1 очко таланта)!' : '') +
        ' Нажмите «Осмотреться».';
      if (window.location.search !== '?x=' + state.x + '&y=' + state.y) {
        try { history.replaceState(null, '', buildPageUrl(state.x, state.y)); } catch (_) {}
      }
      return;
    }

    if (restoredMove) {
      player.pendingMove = restoredMove;
      player.pendingSearch = null;
      state.x = state.baseX;
      state.y = state.baseY;
      player.x = state.x;
      player.y = state.y;
      if (window.location.search !== '?x=' + state.x + '&y=' + state.y) {
        try { history.replaceState(null, '', buildPageUrl(state.x, state.y)); } catch (_) {}
      }
      return;
    }

    player.pendingMove = null;
    const params = new URLSearchParams(window.location.search);
    const hasParamX = params.has('x');
    const hasParamY = params.has('y');
    const rawX = parseInt(params.get('x') != null ? params.get('x') : String(state.baseX), 10);
    const rawY = parseInt(params.get('y') != null ? params.get('y') : String(state.baseY), 10);
    const clampedX = Math.max(0, Math.min(MAP_SIZE - 1, Number.isFinite(rawX) ? rawX : state.baseX));
    const clampedY = Math.max(0, Math.min(MAP_SIZE - 1, Number.isFinite(rawY) ? rawY : state.baseY));

    if ((hasParamX || hasParamY) && !isAdjacentOrSame(clampedX, clampedY, state.baseX, state.baseY)) {
      setFlashMessage('Переход в [' + clampedX + ', ' + clampedY +
        '] заблокирован: можно идти только на соседнюю клетку.');
      player.x = state.baseX;
      player.y = state.baseY;
      if (window.location.search !== '?x=' + state.baseX + '&y=' + state.baseY) {
        state.isRedirecting = true;
        window.location.replace(buildPageUrl(state.baseX, state.baseY));
      }
    } else {
      state.x = clampedX;
      state.y = clampedY;
      player.x = state.x;
      player.y = state.y;
      const flashNotice = consumeFlashMessage();
      if (flashNotice) state.currentLogMsg = flashNotice;
      if (window.location.search !== '?x=' + state.x + '&y=' + state.y) {
        try { history.replaceState(null, '', buildPageUrl(state.x, state.y)); } catch (_) {}
      }
    }
  }

  function restorePendingSearch() {
    const player = state.player;
    const restoredSearch = (!KV7.game.state.getActiveMove() && player.hp > 0)
      ? KV7.getValidPendingSearch(player, state.x, state.y)
      : null;

    if (restoredSearch && Date.now() >= restoredSearch.endsAt) {
      player.pendingSearch = null;
      const result = performSectorLootGeneration(state.x, state.y);
      state.cell = result.targetCell;
      state.currentLogMsg = 'Осмотр завершён: найдено «' +
        (result.targetCell.loot ? result.targetCell.loot.name : '—') + '».' +
        (result.targetCell.monster ? ' Замечен враг: ' + result.targetCell.monster.name + '!' : '') +
        (result.leveledSearch ? ' Поиск повышен до ур. ' + player.skills.search + '!' : '');
    } else if (restoredSearch) {
      player.pendingSearch = restoredSearch;
    } else {
      player.pendingSearch = null;
    }
  }

  function init() {
    if (!KV7.isOnline()) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next + '&reason=offline');
      return;
    }

    // player будет заполнен в checkAuth() из ответа сервера
    state.player = KV7.normalizePlayer(null, null);
    state.currentUsername = null;
    state.baseX = 0;
    state.baseY = 0;

    state.cell = KV7.game.state.getCellRecord(0, 0);
    renderPanels();
    requestAnimationFrame(function () {
      if (!isRadarGliding()) drawRadarCanvas(0, 0);
    });
  }

  function syncFromStorage() {
    // Прогресс на сервере; синхронизация между вкладками — только для cells/radio/settings.
    const freshCells = KV7.readJson(KV7.KEYS.CELLS, {});
    Object.keys(state.cells).forEach(function (k) { delete state.cells[k]; });
    Object.assign(state.cells, freshCells);
    renderPanels();
  }

  async function checkAuth() {
    if (!KV7.isOnline()) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next + '&reason=offline');
      return;
    }

    const me = await KV7.apiMe();
    if (me === null) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next);
      return;
    }
    if (me === undefined) {
      state.currentLogMsg = 'Проверка сессии…';
      renderPanels();
      setTimeout(checkAuth, 2000);
      return;
    }

    window.__KV7_AUTH_USER = me;

    const serverPlayer = await KV7.apiGetPlayer();
    if (serverPlayer === null) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next + '&reason=expired');
      return;
    }
    if (serverPlayer === undefined) {
      state.currentLogMsg = 'Проверка прогресса…';
      renderPanels();
      setTimeout(checkAuth, 2000);
      return;
    }

    const normalized = KV7.normalizePlayer(serverPlayer, me.displayName);
    normalized.username = me.displayName;
    state.player = normalized;
    state.currentUsername = me.displayName;
    state.baseX = state.player.x;
    state.baseY = state.player.y;

    restorePositionAndPending();
    state.cell = KV7.game.state.getCellRecord(state.x, state.y);
    restorePendingSearch();

    renderPanels();

    if (state.socketConnected && !KV7.game.state.getActiveMove() && !KV7.game.state.getActiveSearch()) {
      sendToServer({ type: 'move', x: state.x, y: state.y });
    }
  }

  function bindEvents() {
    KV7.onStateChange(function (payload) {
      if (payload && payload.type === 'logout') {
        window.location.replace('auth.html');
        return;
      }
      try { syncFromStorage(); }
      catch (e) { console.error('[game] sync error:', e); }
    });

    const saveBeforeLeave = function () {
      KV7.rememberSectorPage();
      persistOnly();
      saveScrollPosition();
    };
    const navBag = document.getElementById('nav-link-bag');
    if (navBag) navBag.addEventListener('click', saveBeforeLeave);
    const navPlayer = document.getElementById('nav-link-player');
    if (navPlayer) navPlayer.addEventListener('click', saveBeforeLeave);

    const btnLogout = document.getElementById('btn-logout');
    if (btnLogout) {
      btnLogout.addEventListener('click', function () { logout(); });
    }

    const radioForm = document.getElementById('radio-form');
    if (radioForm) {
      radioForm.addEventListener('submit', function (e) {
        e.preventDefault();
        const input = document.getElementById('radio-input');
        if (!input) return;
        const text = input.value.trim();
        if (!text) return;
        runWithStableScroll(function () {
          input.value = '';
          sendRadio(text);
        }, radioForm);
      });
    }

    let scrollSaveScheduled = false;
    window.addEventListener('scroll', function () {
      if (scrollSaveScheduled) return;
      scrollSaveScheduled = true;
      requestAnimationFrame(function () {
        scrollSaveScheduled = false;
        saveScrollPosition();
      });
    }, { passive: true });

    window.addEventListener('pagehide', function () {
      if (state.socket && state.socket.readyState === 1) {
        try { state.socket.send(JSON.stringify({ type: 'bye' })); } catch (_) {}
      }
      KV7.flushPendingSave();
      saveScrollPosition();
      persistOnly();
    });

    let resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        invalidateRadarCache();
        if (!isRadarGliding()) drawRadarCanvas(0, 0);
      }, 150);
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        if (!KV7.isOnline()) return;
        if (!state.socketConnected || !state.socket || state.socket.readyState > 1) {
          state.reconnectAttempt = 0;
          connectToServer();
        }
        if (KV7.game.state.getActiveMove()) updateMoveProgressUI();
        if (KV7.game.state.getActiveSearch()) updateSearchProgressUI();
      }
    });

    window.addEventListener('pageshow', function (e) {
      if (e.persisted) {
        clearFlashMessage();
        state.currentLogMsg = DEFAULT_CELL_MSG;
        const logEl = document.getElementById('search-log');
        if (logEl) logEl.textContent = DEFAULT_CELL_MSG;
        if (!KV7.isOnline()) return;
        if (!state.socketConnected || !state.socket || state.socket.readyState > 1) {
          state.reconnectAttempt = 0;
          connectToServer();
        }
        const pm = KV7.game.state.getActiveMove();
        if (pm && Date.now() >= pm.endsAt) completePendingMove();
        const ps = KV7.game.state.getActiveSearch();
        if (ps && Date.now() >= ps.endsAt) completePendingSearch();
      }
    });

    window.addEventListener('online', function () {
      if (!state.socketConnected) {
        state.reconnectAttempt = 0;
        connectToServer();
      }
    });

    if ('scrollRestoration' in history) {
      try { history.scrollRestoration = 'manual'; } catch (_) {}
    }
  }

  function setupNavHeight() {
    const nav = document.querySelector('.fixed-nav');
    if (!nav) return;
    let lastH = 0;
    const setH = function () {
      const h = nav.offsetHeight;
      if (Math.abs(h - lastH) < 2) return;
      lastH = h;
      document.body.style.setProperty('--nav-h', h + 'px');
    };
    setH();
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(setH);
      ro.observe(nav);
    } else {
      window.addEventListener('resize', setH);
    }
  }

  KV7.rememberSectorPage();
  init();
  bindEvents();
  setupNavHeight();
  connectToServer();
  checkAuth();
})();