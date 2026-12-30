/* ============================================================
   КВАДРАТ-7 — общий модуль
   Подключать ПЕРЕД основным скриптом на всех страницах:
     <script src="common.js"></script>
   Экспортирует глобальный объект KV7.
   ============================================================ */
(function (global) {
  'use strict';
  /* ---------- API ---------- */
  // Если фронт и API на одном домене — оставь пустую строку.
  // Если API на другом — укажи 'https://kvadrat-7.onrender.com'.
  const API_BASE = '';

  async function apiRegister(email, password, displayName) {
    const r = await fetch(`${API_BASE}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName }),
      credentials: 'include'
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'register_failed');
    return data;
  }

  async function apiLogin(email, password) {
    const r = await fetch(`${API_BASE}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      credentials: 'include'
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'login_failed');
    return data;
  }

  async function apiLogout() {
    try {
      await fetch(`${API_BASE}/api/logout`, { method: 'POST', credentials: 'include' });
    } catch (_) {}
  }

  async function apiMe() {
    try {
      const r = await fetch(`${API_BASE}/api/me`, { credentials: 'include' });
      if (!r.ok) return null;
      return await r.json();
    } catch (_) {
      return null;
    }
  }
  /* ---------- Ключи хранилища ---------- */
  const KEYS = {
    USERS: 'kvadrat7_users_v1',
    CURRENT_USER: 'kvadrat7_current_user_v1',
    GUEST: 'kvadrat7_guest_v1',
    CELLS: 'kvadrat7_cells_v1',
    RADIO: 'kvadrat7_radio_v1',
    FLASH: 'kvadrat7_flash_v1',
    FLASH_SEEN: 'kvadrat7_flash_seen_v1',
    SCROLL: 'kvadrat7_scroll_v1',
    SECTOR_PAGE: 'kvadrat7_sector_page_v1'
  };

  /* ---------- Константы игры ---------- */
  const CONST = {
    MAP_SIZE: 100,
    RADAR_RADIUS: 2,
    BAG_CAPACITY: 12,
    BAG_ITEM_PENALTY_MS: 150,
    SPAWN_INTERVAL_MS: 30000,
    MOVE_TICK_MS: 80,
    REGION_STEP: 6,
    MAX_SKILL_LEVEL: 10,
    MAX_TERRAIN_MS: 3600,
    MAX_MOVE_DURATION_MS: 3600 + 12 * 150,
    MAX_SEARCH_DURATION_MS: 5000,
    DEFAULT_CELL_MSG: 'Сектор не осмотрен. Нажмите «Осмотреться», чтобы найти добычу.'
  };

  /* ---------- Хранилище (localStorage с fallback на sessionStorage) ---------- */
  let storageAvailable = true;
  const primaryStorage = (() => {
    try {
      const k = '__kv7_test__';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return localStorage;
    } catch (_) {
      storageAvailable = false;
    }
    try {
      const k = '__kv7_test__';
      sessionStorage.setItem(k, '1');
      sessionStorage.removeItem(k);
      return sessionStorage;
    } catch (_) {
      return null;
    }
  })();

  function isStorageAvailable() {
    return storageAvailable;
  }

  function readJson(key, fallback) {
    if (!primaryStorage) return fallback;
    try {
      const raw = primaryStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch (_) {
      storageAvailable = false;
      return fallback;
    }
  }

  function writeJson(key, value) {
    if (!primaryStorage) return;
    try {
      primaryStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      storageAvailable = false;
    }
  }

  function readString(key) {
    if (!primaryStorage) return null;
    try {
      return primaryStorage.getItem(key);
    } catch (_) {
      storageAvailable = false;
      return null;
    }
  }

  function writeString(key, value) {
    if (!primaryStorage) return;
    try {
      primaryStorage.setItem(key, String(value));
    } catch (_) {
      storageAvailable = false;
    }
  }

  function removeKey(key) {
    if (!primaryStorage) return;
    try {
      primaryStorage.removeItem(key);
    } catch (_) {
      storageAvailable = false;
    }
  }

  /* ---------- Безопасный HTML ---------- */
  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const nameSafe = escapeHtml;

  /* ---------- Утилиты ---------- */
  function isAdjacentOrSame(nx, ny, cx, cy) {
    return Math.abs(nx - cx) + Math.abs(ny - cy) <= 1;
  }

  /* ---------- Игрок: загрузка/сохранение ---------- */
  function createDefaultPlayer(username, faction) {
    const f = faction || 'Свободные';
    let maxHp = 100, atk = 15, money = 20;
    if (f === 'Контур') maxHp = 120;
    if (f === 'Искры') atk = 18;
    if (f === 'Тень') money = 100;
    return {
      username: username || 'Гость',
      faction: f,
      hp: maxHp,
      maxHp,
      atk,
      money,
      x: 0,
      y: 0,
      bag: [],
      equipment: { weapon: null, armor: null, device: null },
      skills: { search: 1, searchXp: 0, orient: 1, orientXp: 0 },
      talents: { pathfinder: false, scavenger: false, keenEye: false },
      talentPoints: 1,
      pendingMove: null,
      pendingSearch: null,
      lastMsg: CONST.DEFAULT_CELL_MSG
    };
  }

  function normalizePlayer(player, username) {
    const p = player && typeof player === 'object' ? player : createDefaultPlayer(username);

    p.username = p.username || username || 'Гость';
    p.faction = p.faction || 'Свободные';

    p.bag = Array.isArray(p.bag) ? p.bag.slice(0, CONST.BAG_CAPACITY) : [];
    p.maxHp = Number(p.maxHp) || 100;
    p.hp = Number.isFinite(Number(p.hp)) ? Number(p.hp) : p.maxHp;
    p.atk = Number(p.atk) || 15;
    p.money = Number(p.money) || 0;
    p.x = Math.max(0, Math.min(CONST.MAP_SIZE - 1, Number.isFinite(Number(p.x)) ? Number(p.x) : 0));
    p.y = Math.max(0, Math.min(CONST.MAP_SIZE - 1, Number.isFinite(Number(p.y)) ? Number(p.y) : 0));

    if (!p.equipment || typeof p.equipment !== 'object') p.equipment = {};
    if (!('weapon' in p.equipment)) p.equipment.weapon = null;
    if (!('armor' in p.equipment)) p.equipment.armor = null;
    if (!('device' in p.equipment)) p.equipment.device = null;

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

    return p;
  }

  function loadPlayer() {
    const currentUsername = readString(KEYS.CURRENT_USER);
    const users = readJson(KEYS.USERS, {});
    const hasRegisteredUser = Boolean(
      currentUsername &&
      Object.prototype.hasOwnProperty.call(users, currentUsername) &&
      users[currentUsername] &&
      typeof users[currentUsername] === 'object'
    );
    const isGuestFallback = !hasRegisteredUser;
    let raw = hasRegisteredUser
      ? users[currentUsername]
      : readJson(KEYS.GUEST, null);

    const player = normalizePlayer(raw, currentUsername);
    if (isGuestFallback) {
      player.username = currentUsername || player.username || 'Гость';
      player.faction = player.faction || 'Свободные';
    }
    return { player, users, currentUsername, isGuestFallback };
  }

  function savePlayer(ctx, extra) {
    const { player, users, currentUsername, isGuestFallback } = ctx;
    player.lastMsg = CONST.DEFAULT_CELL_MSG;
    if (!isGuestFallback && currentUsername) {
      users[currentUsername] = player;
      writeJson(KEYS.USERS, users);
    } else {
      writeJson(KEYS.GUEST, player);
    }
    if (extra && extra.cells) {
      writeJson(KEYS.CELLS, extra.cells);
    }
  }

  /* ---------- Навыки ---------- */
  function grantSkillXp(player, kind, amount) {
    if (kind === 'search') {
      if (player.skills.search >= CONST.MAX_SKILL_LEVEL) return false;
      player.skills.searchXp += amount;
      const req = player.skills.search * 3;
      if (player.skills.searchXp >= req) {
        player.skills.searchXp -= req;
        player.skills.search += 1;
        player.talentPoints += 1;
        return true;
      }
      return false;
    }
    if (kind === 'orient') {
      if (player.skills.orient >= CONST.MAX_SKILL_LEVEL) return false;
      player.skills.orientXp += amount;
      const req = player.skills.orient * 5;
      if (player.skills.orientXp >= req) {
        player.skills.orientXp -= req;
        player.skills.orient += 1;
        player.talentPoints += 1;
        return true;
      }
      return false;
    }
    return false;
  }

  /* ---------- pendingMove / pendingSearch ---------- */
  function getValidPendingMove(player, originX, originY) {
    const pm = player.pendingMove;
    if (!pm || typeof pm !== 'object') return null;
    const toX = Number(pm.toX);
    const toY = Number(pm.toY);
    const startedAt = Number(pm.startedAt);
    const endsAt = Number(pm.endsAt);
    if (
      !Number.isInteger(toX) || !Number.isInteger(toY) ||
      toX < 0 || toY < 0 || toX >= CONST.MAP_SIZE || toY >= CONST.MAP_SIZE ||
      !Number.isFinite(startedAt) || !Number.isFinite(endsAt) ||
      endsAt <= startedAt ||
      endsAt - startedAt > CONST.MAX_MOVE_DURATION_MS + 1000 ||
      endsAt - Date.now() > CONST.MAX_MOVE_DURATION_MS + 1000
    ) return null;
    if (!isAdjacentOrSame(toX, toY, originX, originY)) return null;
    if (toX === originX && toY === originY) return null;
    return { toX, toY, startedAt, endsAt };
  }

  function getValidPendingSearch(player, curX, curY) {
    const ps = player.pendingSearch;
    if (!ps || typeof ps !== 'object') return null;
    const sx = Number(ps.x);
    const sy = Number(ps.y);
    const startedAt = Number(ps.startedAt);
    const endsAt = Number(ps.endsAt);
    if (
      sx !== curX || sy !== curY ||
      !Number.isFinite(startedAt) || !Number.isFinite(endsAt) ||
      endsAt <= startedAt ||
      endsAt - startedAt > CONST.MAX_SEARCH_DURATION_MS + 1000 ||
      endsAt - Date.now() > CONST.MAX_SEARCH_DURATION_MS + 1000
    ) return null;
    return { x: sx, y: sy, startedAt, endsAt };
  }

  function finalizeMoveIfDue(player, now) {
    const pm = player.pendingMove;
    if (!pm || typeof pm !== 'object') return { moved: false, leveledOrient: false, x: player.x, y: player.y };
    if ((now ?? Date.now()) < Number(pm.endsAt)) {
      return { moved: false, leveledOrient: false, x: player.x, y: player.y };
    }
    const toX = Number(pm.toX);
    const toY = Number(pm.toY);
    player.pendingMove = null;
    player.x = toX;
    player.y = toY;
    const leveledOrient = grantSkillXp(player, 'orient', 1);
    return { moved: true, leveledOrient, x: toX, y: toY };
  }

  /* ---------- URL / навигация ---------- */
  function buildSectorUrl(tx, ty) {
    let base = 'game.html';
    try {
      const saved = sessionStorage.getItem(KEYS.SECTOR_PAGE);
      if (saved) base = saved;
    } catch (_) {}
    try {
      const url = new URL(base, window.location.href);
      url.search = `?x=${tx}&y=${ty}`;
      url.hash = '';
      return url.toString();
    } catch (_) {
      return `game.html?x=${tx}&y=${ty}`;
    }
  }

  function rememberSectorPage() {
    try {
      const base = window.location.href.split('?')[0].split('#')[0];
      sessionStorage.setItem(KEYS.SECTOR_PAGE, base);
    } catch (_) {}
  }

  /* ---------- Скролл ---------- */
  function saveScrollPosition() {
    try {
      sessionStorage.setItem(KEYS.SCROLL, String(Math.round(window.scrollY || 0)));
    } catch (_) {}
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
    for (const box of boxes) {
      const r = box.getBoundingClientRect();
      if (r.top >= 0 && r.top < window.innerHeight) return box;
    }
    for (const box of boxes) {
      const r = box.getBoundingClientRect();
      if (r.bottom > 24 && r.top < window.innerHeight) return box;
    }
    return null;
  }

  function runWithStableScroll(fn, preferredAnchor) {
    const startScrollY = window.scrollY;
    if (startScrollY <= 2) {
      fn();
      if (window.scrollY !== startScrollY) window.scrollTo(0, startScrollY);
      saveScrollPosition();
      return;
    }
    const anchor = findVisibleAnchor(preferredAnchor);
    const beforeTop = anchor ? anchor.getBoundingClientRect().top : null;
    fn();
    if (anchor && beforeTop !== null && document.contains(anchor)) {
      const delta = anchor.getBoundingClientRect().top - beforeTop;
      if (Math.abs(delta) >= 1) window.scrollBy(0, delta);
    } else if (Math.abs(window.scrollY - startScrollY) >= 1) {
      window.scrollTo(0, startScrollY);
    }
    saveScrollPosition();
  }

  /* ---------- Flash-сообщения между страницами ---------- */
  function makeFlashId() {
    return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function setFlashMessage(text) {
    if (!text) return;
    try {
      sessionStorage.setItem(KEYS.FLASH, JSON.stringify({ id: makeFlashId(), text }));
    } catch (_) {}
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
    } catch (_) {
      return '';
    }
  }

  function clearFlashMessage() {
    try {
      sessionStorage.removeItem(KEYS.FLASH);
      sessionStorage.removeItem(KEYS.FLASH_SEEN);
    } catch (_) {}
  }

  /* ============================================================
     СИНХРОНИЗАЦИЯ ВКЛАДОК
     ============================================================ */

  // Уникальный идентификатор вкладки (чтобы не реагировать на свои же сообщения)
  const TAB_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // Источник (страница), от которой пришло последнее сообщение
  let currentSource = 'unknown';

  // BroadcastChannel — основной канал
  const channel = (typeof BroadcastChannel !== 'undefined')
    ? new BroadcastChannel('kvadrat7_sync')
    : null;

  // Подписчики на изменения состояния
  const stateListeners = new Set();

  // Последняя известная сигнатура состояния (чтобы не рендерить дважды)
  let lastStateSignature = '';

  function computeStateSignature() {
    // Сигнатура = хэш от users/guest/cells/radio в localStorage.
    // Простое сравнение строк — достаточно для нашей задачи.
    try {
      const users = primaryStorage ? (primaryStorage.getItem(KEYS.USERS) || '') : '';
      const guest = primaryStorage ? (primaryStorage.getItem(KEYS.GUEST) || '') : '';
      const cells = primaryStorage ? (primaryStorage.getItem(KEYS.CELLS) || '') : '';
      const radio = primaryStorage ? (primaryStorage.getItem(KEYS.RADIO) || '') : '';
      return `${users.length}:${users.slice(-80)}|${guest.length}:${guest.slice(-80)}|${cells.length}:${cells.slice(-80)}|${radio.length}:${radio.slice(-80)}`;
    } catch (_) {
      return '';
    }
  }

  /**
   * Отправляет сигнал «состояние изменилось» другим вкладкам.
   * @param {string} source — идентификатор страницы: 'game' | 'inventory' | 'player' | ...
   */
  function broadcastStateChange(source) {
    const src = source || 'unknown';
    currentSource = src;
    const payload = { type: 'state-changed', source: src, tabId: TAB_ID, ts: Date.now() };

    // 1) BroadcastChannel
    if (channel) {
      try { channel.postMessage(payload); } catch (_) {}
    }

    // 2) Fallback: storage event (если BroadcastChannel недоступен).
    //    Пишем в специальный ключ — другие вкладки получат storage event.
    //    Но только если BroadcastChannel нет, иначе будет дубль.
    if (!channel && primaryStorage) {
      try {
        primaryStorage.setItem('kvadrat7_sync_ping', JSON.stringify(payload));
        primaryStorage.removeItem('kvadrat7_sync_ping');
      } catch (_) {}
    }
  }

  /**
   * Подписка на изменения состояния из других вкладок.
   * @param {function} handler — вызывается без аргументов (или с payload)
   * @returns {function} — функция отписки
   */
  function onStateChange(handler) {
    if (typeof handler !== 'function') return () => {};
    stateListeners.add(handler);
    return () => stateListeners.delete(handler);
  }

  function notifyStateListeners(payload) {
    const sig = computeStateSignature();
    if (sig === lastStateSignature) return; // состояние не изменилось — не дёргаем
    lastStateSignature = sig;
    stateListeners.forEach((fn) => {
      try { fn(payload); } catch (e) {
        // Не даём одному слушателю сломать остальных
        console.error('[KV7 sync] listener error:', e);
      }
    });
  }

  // Подписка на BroadcastChannel
  if (channel) {
    channel.addEventListener('message', (e) => {
      const data = e.data;
      if (!data || data.type !== 'state-changed') return;
      if (data.tabId === TAB_ID) return; // своё же сообщение — игнорируем
      currentSource = data.source || 'unknown';
      notifyStateListeners(data);
    });
  }

  // Fallback: storage event
  window.addEventListener('storage', (e) => {
    if (!e.key) return;
    // Реагируем на изменения игровых ключей или на ping
    const isGameKey = e.key === KEYS.USERS || e.key === KEYS.GUEST ||
      e.key === KEYS.CELLS || e.key === KEYS.RADIO ||
      e.key === 'kvadrat7_sync_ping';
    if (!isGameKey) return;
    // Если BroadcastChannel работает — он уже обработал сообщение,
    // но storage event всё равно прилетит. Проверим: если это ping,
    // и BroadcastChannel есть — игнорируем (дубль).
    if (channel && e.key === 'kvadrat7_sync_ping') return;
    if (channel && e.key !== 'kvadrat7_sync_ping') {
      // Сообщение от BroadcastChannel уже пришло (или придёт) — не дублируем.
      // Но если BroadcastChannel по какой-то причине не сработал, storage event — страховка.
      // Компромисс: обрабатываем, но notifyStateListeners сам отфильтрует по сигнатуре.
    }
    notifyStateListeners({ type: 'state-changed', source: 'storage', via: 'storage' });
  });

  /* ---------- Экспорт ---------- */
  global.KV7 = {
    KEYS,
    CONST,
    API_BASE,
    apiRegister, apiLogin, apiLogout, apiMe,
    // storage
    isStorageAvailable,
    readJson, writeJson, readString, writeString, removeKey,
    // html
    escapeHtml, nameSafe,
    // utils
    isAdjacentOrSame,
    // player
    createDefaultPlayer, normalizePlayer, loadPlayer, savePlayer,
    grantSkillXp,
    getValidPendingMove, getValidPendingSearch, finalizeMoveIfDue,
    // url
    buildSectorUrl, rememberSectorPage,
    // scroll
    saveScrollPosition, restoreScrollPosition, findVisibleAnchor, runWithStableScroll,
    // flash
    setFlashMessage, consumeFlashMessage, clearFlashMessage,
    // sync
    TAB_ID,
    broadcastStateChange,
    onStateChange,
    computeStateSignature,
    getCurrentSource: () => currentSource
  };
})(window);
