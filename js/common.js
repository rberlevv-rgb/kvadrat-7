/* ============================================================
   КВАДРАТ-7 — общий модуль
   ============================================================ */
(function (global) {
  'use strict';

  const KV7_VERSION = '2.1.0';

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
    try {
      const r = await fetch(`${API_BASE}/api/me`, { credentials: 'include' });
      if (r.status === 401 || r.status === 403) return null;
      if (!r.ok) throw new Error(`api_me_${r.status}`);
      return await r.json();
    } catch (e) { console.warn('[KV7] apiMe error:', e && e.message); return undefined; }
  }

  async function apiGetPlayer() {
    try {
      const r = await fetch(`${API_BASE}/api/player`, { credentials: 'include' });
      if (r.status === 401 || r.status === 403) return null;
      if (!r.ok) throw new Error(`api_player_${r.status}`);
      const data = await r.json();
      if (data.player === null || data.player === undefined) return undefined;
      return data.player;
    } catch (e) { console.warn('[KV7] apiGetPlayer error:', e && e.message); return undefined; }
  }

  let _savePlayerTimer = null;
  let _pendingSave = null;

  function apiSavePlayerDebounced(player) {
    if (player && typeof player === 'object') player.savedAt = Date.now();
    _pendingSave = player;
    if (_savePlayerTimer) clearTimeout(_savePlayerTimer);
    _savePlayerTimer = setTimeout(async () => {
      _pendingSave = null;
      try {
        const r = await fetch(`${API_BASE}/api/player`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ player }), credentials: 'include'
        });
        if (!r.ok) {
          const data = await r.json().catch(() => ({}));
          console.warn('[KV7] save failed:', r.status, data.error || '');
        }
      } catch (e) { console.warn('[KV7] save error:', e && e.message); }
    }, 1500);
  }

  function flushPendingSave() {
    if (!_pendingSave) return;
    const player = _pendingSave;
    _pendingSave = null;
    if (_savePlayerTimer) { clearTimeout(_savePlayerTimer); _savePlayerTimer = null; }
    if (player && typeof player === 'object') player.savedAt = Date.now();
    const body = JSON.stringify({ player });
    if (navigator.sendBeacon) {
      try {
        const blob = new Blob([body], { type: 'application/json' });
        navigator.sendBeacon(`${API_BASE}/api/player`, blob);
        return;
      } catch (_) {}
    }
    try {
      fetch(`${API_BASE}/api/player`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body, credentials: 'include', keepalive: true
      });
    } catch (_) {}
  }

  async function apiGameTicket() {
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
    let currentUsername = null;
    let users = {};
    let raw = null;

    try { currentUsername = readString(KEYS.CURRENT_USER); } catch (_) {}
    try { users = readJson(KEYS.USERS, {}); } catch (_) { users = {}; }
    if (!users || typeof users !== 'object') users = {};

    const hasRegisteredUser = Boolean(
      currentUsername && Object.prototype.hasOwnProperty.call(users, currentUsername) &&
      users[currentUsername] && typeof users[currentUsername] === 'object'
    );
    const isGuestFallback = !hasRegisteredUser;

    try {
      raw = hasRegisteredUser ? users[currentUsername] : readJson(KEYS.GUEST, null);
    } catch (_) { raw = null; }

    let cloned = null;
    if (raw && typeof raw === 'object') {
      try { cloned = JSON.parse(JSON.stringify(raw)); } catch (_) { cloned = null; }
    }

    const player = normalizePlayer(cloned, currentUsername);
    if (isGuestFallback) {
      player.username = currentUsername || player.username || 'Гость';
      player.faction = player.faction || 'Свободные';
    }
    return { player: player, users: users, currentUsername: currentUsername, isGuestFallback: isGuestFallback };
  }

  function safeLoadPlayer() {
    try {
      return loadPlayer();
    } catch (e) {
      console.error('[KV7] safeLoadPlayer error:', e);
      const p = createDefaultPlayer(null);
      return { player: p, users: {}, currentUsername: null, isGuestFallback: true };
    }
  }

  function savePlayer(ctx, extra) {
    if (!ctx || typeof ctx !== 'object') return;
    const { player, users, currentUsername, isGuestFallback } = ctx;
    if (!player || typeof player !== 'object') return;
    player.lastMsg = CONST.DEFAULT_CELL_MSG;
    player.savedAt = Date.now();
    if (!isGuestFallback && currentUsername && users && typeof users === 'object') {
      users[currentUsername] = player;
      writeJson(KEYS.USERS, users);
    } else {
      writeJson(KEYS.GUEST, player);
    }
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
      const keys = [KEYS.USERS, KEYS.GUEST, KEYS.CELLS, KEYS.RADIO, KEYS.SETTINGS];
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
    const isGameKey = e.key === KEYS.USERS || e.key === KEYS.GUEST ||
      e.key === KEYS.CELLS || e.key === KEYS.RADIO ||
      e.key === KEYS.SETTINGS || e.key === 'kvadrat7_sync_ping';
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

  console.log('[KV7] common.js v' + KV7_VERSION + ' loaded');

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
})(window);