(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    const fatal = document.createElement('div');
    fatal.className = 'fatal';
    fatal.setAttribute('role', 'alert');
    fatal.textContent = 'Ошибка: common.js не загружен. Обновите страницу.';
    document.body.appendChild(fatal);
    return;
  }

  const USERS_KEY = KV7.KEYS.USERS;
  const CURRENT_USER_KEY = KV7.KEYS.CURRENT_USER;
  const GUEST_KEY = KV7.KEYS.GUEST;
  const CELLS_KEY = KV7.KEYS.CELLS;
  const RADIO_KEY = KV7.KEYS.RADIO;
  const FLASH_KEY = KV7.KEYS.FLASH;
  const FLASH_SEEN_KEY = KV7.KEYS.FLASH_SEEN;
  const SCROLL_KEY = KV7.KEYS.SCROLL;
  const SECTOR_PAGE_KEY = KV7.KEYS.SECTOR_PAGE;
  const DEFAULT_CELL_MSG = KV7.CONST.DEFAULT_CELL_MSG;

  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const RADAR_RADIUS = KV7.CONST.RADAR_RADIUS;
  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const SPAWN_INTERVAL_MS = KV7.CONST.SPAWN_INTERVAL_MS;
  const MOVE_TICK_MS = KV7.CONST.MOVE_TICK_MS;
  const REGION_STEP = KV7.CONST.REGION_STEP;
  const MAX_SKILL_LEVEL = KV7.CONST.MAX_SKILL_LEVEL;

  const readJson = KV7.readJson;
  const writeJson = KV7.writeJson;
  const readString = KV7.readString;

  const nameSafe = KV7.escapeHtml;
  const isAdjacentOrSame = KV7.isAdjacentOrSame;

  const buildPageUrl = KV7.buildSectorUrl;
  const saveScrollPosition = KV7.saveScrollPosition;
  const restoreScrollPosition = KV7.restoreScrollPosition;
  const findVisibleAnchor = KV7.findVisibleAnchor;
  const runWithStableScroll = KV7.runWithStableScroll;

  const setFlashMessage = KV7.setFlashMessage;
  const consumeFlashMessage = KV7.consumeFlashMessage;
  const clearFlashMessage = KV7.clearFlashMessage;

  KV7.rememberSectorPage();

  let x, y, baseX, baseY;
  let ctx, player, users, currentUsername, isGuestFallback;
  let cell = null;
  const cells = readJson(CELLS_KEY, {});
  let currentLogMsg = DEFAULT_CELL_MSG;
  let moveTimerId = null;
  let searchTimerId = null;
  let cooldownTimerId = null;
  let isRedirecting = false;
  let render = () => {};
  let getCellRecord = () => null;

  /* === Звуки (опционально) === */
  function playSound(name, volume) {
    try {
      const audio = new Audio('sounds/' + name);
      audio.volume = volume || 0.3;
      audio.play().catch(() => {});
    } catch (_) {}
  }

  /* === WebSocket === */
  const SERVER_URL = window.KV7_WS_URL ||
    ((window.location.protocol === 'https:' ? 'wss://' : 'ws://') + window.location.host);

  let socket = null;
  let socketReconnectTimer = null;
  let socketConnected = false;
  let reconnectAttempt = 0;
  let pingTimer = null;
  const remotePlayers = new Map();
  let myServerId = null;

  function startHeartbeat() {
    stopHeartbeat();
    pingTimer = setInterval(() => {
      if (socket && socket.readyState === 1) {
        sendToServer({ type: 'ping', t: Date.now() });
      }
    }, 25000);
  }
  function stopHeartbeat() {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
  }

  const STALKER_ICON_SVG = `
    <svg class="stalker-icon" viewBox="0 0 32 32" aria-label="Сталкер" role="img">
      <path d="M5 29 C5 22.5, 9.5 19.5, 16 19.5 C22.5 19.5, 27 22.5, 27 29 Z" fill="#353d2d" stroke="#d9b86c" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M16 3 C10.2 3, 7 7.5, 7 13.5 C7 17.5, 9.2 20.8, 12.2 22 L19.8 22 C22.8 20.8, 25 17.5, 25 13.5 C25 7.5, 21.8 3, 16 3 Z" fill="#46503a" stroke="#d9b86c" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M16 6.2 C11.8 6.2, 9.6 9.5, 9.6 13.8 C9.6 17.5, 12.2 20.2, 16 20.2 C19.8 20.2, 22.4 17.5, 22.4 13.8 C22.4 9.5, 20.2 6.2, 16 6.2 Z" fill="#171a15"/>
      <path d="M11.2 12.5 C11.2 10.5, 20.8 10.5, 20.8 12.5 L20.2 17.6 C19.5 19.3, 17.8 20.2, 16 20.2 C14.2 20.2, 12.5 19.3, 11.8 17.6 Z" fill="#262b23" stroke="#6f7764" stroke-width="0.8"/>
      <circle cx="13.1" cy="13.4" r="2.1" fill="#ebd07a" stroke="#111310" stroke-width="0.9"/>
      <circle cx="18.9" cy="13.4" r="2.1" fill="#ebd07a" stroke="#111310" stroke-width="0.9"/>
      <circle cx="12.5" cy="12.8" r="0.6" fill="#fff9e2"/>
      <circle cx="18.3" cy="12.8" r="0.6" fill="#fff9e2"/>
      <circle cx="16" cy="19.3" r="3.1" fill="#454c3d" stroke="#d9b86c" stroke-width="1"/>
      <circle cx="16" cy="19.3" r="1.4" fill="#1c1f1a"/>
    </svg>
  `;

  const BIOME_GROUPS = [
    { group: 'field', terrainMs: 1900, rgb: [52, 57, 34], names: ['Сухая степь', 'Заросшее поле', 'Пустошь у ЛЭП', 'Высокий луг', 'Выжженный пустырь', 'Старое пастбище'] },
    { group: 'forest', terrainMs: 2500, rgb: [28, 41, 24], names: ['Сосновый бор', 'Берёзовая роща', 'Густой ельник', 'Смешанный лес', 'Осиновая роща', 'Тёмный лесопарк'] },
    { group: 'settlement', terrainMs: 1800, rgb: [50, 53, 35], names: ['Посёлок «Заря»', 'Деревня «Дубки»', 'Дачный массив «Сокол»', 'Рабочий городок', 'Хутор «Дальний»', 'Станционный посёлок'] },
    { group: 'industrial', terrainMs: 2300, rgb: [46, 46, 43], names: ['Промзона «Азот»', 'Автобаза № 3', 'Кирпичный завод', 'Складские ангары', 'Заброшенная ТЭЦ', 'Старая нефтебаза'] },
    { group: 'bunker', terrainMs: 2600, rgb: [49, 53, 55], names: ['Бункерный узел «Скат»', 'Воинская часть', 'Запасной аэродром', 'Узел связи «Маяк»', 'Ракетная площадка'] },
    { group: 'quarry', terrainMs: 3200, rgb: [82, 69, 47], names: ['Песчаный карьер', 'Известняковый карьер', 'Угольный террикон', 'Глубокий овраг', 'Каменистая гряда'] },
    { group: 'swamp', terrainMs: 3600, rgb: [25, 37, 29], names: ['Гнилое болото', 'Торфяные топи', 'Камышовые плавни', 'Заболоченная пойма', 'Ржавое озеро'] }
  ];

  const SEARCH_BASE_BY_GROUP = { road: 1800, base: 2000, field: 2200, quarry: 2800, forest: 3200, settlement: 3500, swamp: 3800, industrial: 4000, bunker: 4400 };
  const BIOME_WEIGHTED_INDICES = [0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
  const BAG_ITEM_PENALTY_MS = KV7.CONST.BAG_ITEM_PENALTY_MS;
  const MAX_TERRAIN_MS = Math.max(...BIOME_GROUPS.map((b) => b.terrainMs));
  const MAX_MOVE_DURATION_MS = MAX_TERRAIN_MS + BAG_CAPACITY * BAG_ITEM_PENALTY_MS;
  const MAX_SEARCH_DURATION_MS = KV7.CONST.MAX_SEARCH_DURATION_MS;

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

  const highwayY = (px) => Math.max(1, Math.min(MAP_SIZE - 2, Math.round(2 + (px - 3) * 0.35 + Math.sin(px / 7) * 2)));
  const tractX = (py) => Math.max(1, Math.min(MAP_SIZE - 2, Math.round(2 + (py - 3) * 0.28 + Math.cos(py / 8) * 2)));
  const railY = (px) => Math.max(0, Math.min(MAP_SIZE - 1, Math.round(20 + Math.sin(px / 11) * 3)));

  let sectorCache = new Map();
  function clearSectorCache() { sectorCache = new Map(); }
  function getSectorCached(mx, my) {
    const k = mx + ',' + my;
    let v = sectorCache.get(k);
    if (v === undefined) { v = getSectorInfo(mx, my); sectorCache.set(k, v); }
    return v;
  }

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

  function getSectorInfo(mx, my) {
    if (mx <= 3 && my <= 3) return { group: 'base', name: 'КПП «Периметр»', terrainMs: 1500 };
    if (mx >= 3 && isOnHorizontalPath(mx, my, highwayY)) return { group: 'road', name: 'Шоссе Р-14', terrainMs: 1300 };
    if (my >= 3 && isOnVerticalPath(mx, my, tractX)) return { group: 'road', name: 'Старый тракт', terrainMs: 1450 };
    if (isOnHorizontalPath(mx, my, railY)) return { group: 'road', name: 'Ж/д ветка «Северная»', terrainMs: 1900 };
    return getBaseBiomeInfo(mx, my);
  }

  function getMoveTimeDetails(targetX, targetY, bagCount) {
    const sector = getSectorInfo(targetX, targetY);
    const safeCount = Math.max(0, Math.min(BAG_CAPACITY, Number(bagCount) || 0));
    const bagMs = safeCount * BAG_ITEM_PENALTY_MS;
    const dev = player.equipment && player.equipment.device;
    const moveMult = (dev && dev.effect === 'moveSpeed') ? Math.max(0.7, 1 - (Number(dev.val) || 0) / 100) : 1;
    const terrainMs = Math.max(800, Math.round((sector.terrainMs * moveMult) / 50) * 50);
    const totalMs = terrainMs + bagMs;
    return { sector, terrainMs, bagMs, totalMs };
  }

  function getSearchTimeDetails(mx, my) {
    const sector = getSectorInfo(mx, my);
    const baseMs = SEARCH_BASE_BY_GROUP[sector.group] ?? 2600;
    const searchLvl = player.skills.search;
    const orientLvl = player.skills.orient;
    const searchMult = Math.max(0.55, 1 - (searchLvl - 1) * 0.05);
    const orientMult = Math.max(0.64, 1 - (orientLvl - 1) * 0.04);
    const skillsMult = searchMult * orientMult;
    let talentMult = 1;
    const natureGroups = new Set(['forest', 'field', 'swamp', 'quarry']);
    const urbanGroups = new Set(['settlement', 'industrial', 'bunker', 'base']);
    if (player.talents.pathfinder && natureGroups.has(sector.group)) talentMult *= 0.8;
    if (player.talents.scavenger && urbanGroups.has(sector.group)) talentMult *= 0.8;
    if (player.talents.keenEye) talentMult *= 0.85;
    const dev = player.equipment && player.equipment.device;
    if (dev && dev.effect === 'searchSpeed') talentMult *= Math.max(0.7, 1 - (Number(dev.val) || 0) / 100);
    const totalMs = Math.max(900, Math.round((baseMs * skillsMult * talentMult) / 100) * 100);
    return { sector, baseMs, skillsMult, talentMult, totalMs };
  }

  /* ============================================================
     ГРАФИКА: ЗЕРНО, ЗЕМЛЯ, ДЕРЕВЬЯ, ДОРОГИ, ЗДАНИЯ
     ============================================================ */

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
    if (isPine) { topGrad.addColorStop(0, 'rgba(120, 170, 100, 0.55)'); topGrad.addColorStop(0.5, 'rgba(40, 80, 40, 0.15)'); topGrad.addColorStop(1, 'rgba(0, 0, 0, 0)'); }
    else { topGrad.addColorStop(0, 'rgba(160, 200, 110, 0.55)'); topGrad.addColorStop(0.5, 'rgba(60, 90, 40, 0.15)'); topGrad.addColorStop(1, 'rgba(0, 0, 0, 0)'); }
    ctx.fillStyle = topGrad;
    ctx.beginPath(); ctx.arc(cx, cy, radius * 0.7, 0, Math.PI * 2); ctx.fill();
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

    // следы от колёс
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

    // трещины
    if (roadName === 'Шоссе Р-14' && r1 > 0.5) {
      ctx.strokeStyle = 'rgba(20, 20, 18, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const crackX = tx + tw * (0.2 + r2 * 0.6);
      ctx.moveTo(crackX, cy - tw * 0.1);
      ctx.lineTo(crackX + tw * 0.05, cy + tw * 0.1);
      ctx.stroke();
    }

    // лужи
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

  function drawRealisticCellDetails(ctx, mx, my, tx, ty, tw, th, sector) {
    if (sector.group === 'road') {
      drawConnectedRoad(ctx, mx, my, tx, ty, tw, th, sector.name);
      return;
    }
    const r1 = cellRand(mx, my, 71);
    const r2 = cellRand(mx, my, 72);
    const r3 = cellRand(mx, my, 73);

    if (sector.group === 'base') {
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
      return;
    }

    if (sector.group === 'swamp') {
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
        drawRealisticTree(ctx, tx + tw * (0.18 + cellRand(mx, my, 240 + i) * 0.64), ty + th * (0.18 + cellRand(mx, my, 250 + i) * 0.64), tw * 0.08, false, mx, my, i);
      }
      return;
    }

    if (sector.group === 'quarry') {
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
      return;
    }

    if (sector.group === 'forest') {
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
      return;
    }

    if (sector.group === 'settlement') {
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
      return;
    }

    if (sector.group === 'industrial') {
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
      return;
    }

    if (sector.group === 'bunker') {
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
      return;
    }

    if (r1 > 0.52) drawRealisticTree(ctx, tx + tw * (0.25 + r2 * 0.5), ty + th * (0.25 + r3 * 0.5), tw * 0.11, false, mx, my, 0);
    if (sector.name.includes('ЛЭП')) {
      ctx.strokeStyle = 'rgba(20, 22, 18, 0.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(tx, ty + th * 0.25); ctx.lineTo(tx + tw, ty + th * 0.78); ctx.stroke();
      ctx.strokeStyle = 'rgba(170, 175, 165, 0.28)';
      ctx.beginPath(); ctx.moveTo(tx, ty + th * 0.2); ctx.lineTo(tx + tw, ty + th * 0.73); ctx.stroke();
    }

    if (sector.group === 'field') {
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
    }
  }

  const cachedMapCanvas = document.createElement('canvas');
  let cachedMapKey = '';
  let radarAnim = null;
  let radarAnimRaf = null;
  let lastDrawnX = null;
  let lastDrawnY = null;

  function ensureMapBuffer(stepX, stepY, dpr) {
    const key = `${x},${y},${MAP_SIZE},${RADAR_RADIUS},${stepX.toFixed(2)},${stepY.toFixed(2)},${dpr}`;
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
    clearSectorCache();
    for (let dy = -2; dy <= 6; dy++) {
      for (let dx = -2; dx <= 6; dx++) {
        const mx = x + (dx - RADAR_RADIUS);
        const my = y + (dy - RADAR_RADIUS);
        if (mx < 0 || my < 0 || mx >= MAP_SIZE || my >= MAP_SIZE) continue;
        const tx = (dx + 2) * stepX;
        const ty = (dy + 2) * stepY;
        const sector = getSectorCached(mx, my);
        drawRealisticCellDetails(cctx, mx, my, tx, ty, stepX, stepY, sector);
      }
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

  const MONSTERS = [
    { name: 'Гончая Сдвига', hp: 26, atk: 7, reward: 25 },
    { name: 'Падальщик', hp: 36, atk: 9, reward: 35 },
    { name: 'Бронированный вепрь', hp: 46, atk: 12, reward: 50 },
    { name: 'Прыгун', hp: 56, atk: 15, reward: 70 }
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
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
      { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true }
    ],
    urban: [
      { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
      { name: 'Аптечка', desc: '+45 HP', type: 'heal', val: 45, rare: false },
      { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
      { name: 'Старые жетоны', desc: 'обналичить +35 ◈', type: 'money', val: 35, rare: false },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true }
    ],
    highRisk: [
      { name: 'Армейская аптечка', desc: '+60 HP', type: 'heal', val: 60, rare: false },
      { name: 'Бронебойные 5.45', desc: '+3 к урону', type: 'atk', val: 3, rare: false },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
      { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true },
      { name: 'Контейнер Сдвига', desc: 'обналичить +120 ◈', type: 'money', val: 120, rare: true }
    ],
    road: [
      { name: 'Автоаптечка', desc: '+35 HP', type: 'heal', val: 35, rare: false },
      { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
      { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true }
    ]
  };

  function rollSectorLoot(group) {
    const equipChance = player.talents.keenEye ? 0.28 : 0.2;
    if (Math.random() < equipChance) {
      const eqPool = EQUIP_DROPS;
      return { ...eqPool[Math.floor(Math.random() * eqPool.length)] };
    }
    let pool = LOOT_BY_GROUP.road;
    if (group === 'forest' || group === 'field' || group === 'swamp') pool = LOOT_BY_GROUP.nature;
    else if (group === 'settlement' || group === 'base') pool = LOOT_BY_GROUP.urban;
    else if (group === 'industrial' || group === 'bunker' || group === 'quarry') pool = LOOT_BY_GROUP.highRisk;
    const rareBoost = (player.faction === 'Свободные' ? 1 : 0) + (player.talents.keenEye ? 1 : 0);
    let weightedPool = pool;
    for (let i = 0; i < rareBoost; i++) weightedPool = weightedPool.concat(pool.filter((item) => item.rare));
    return { ...weightedPool[Math.floor(Math.random() * weightedPool.length)] };
  }

  ctx = KV7.loadPlayer();
  player = ctx.player;
  users = ctx.users;
  currentUsername = ctx.currentUsername;
  isGuestFallback = ctx.isGuestFallback;

  if (window.__KV7_AUTH_USER && window.__KV7_AUTH_USER.displayName) {
    player.username = window.__KV7_AUTH_USER.displayName;
  }

  baseX = player.x;
  baseY = player.y;

  function getValidPendingMove(originX, originY) { return KV7.getValidPendingMove(player, originX, originY); }
  function getValidPendingSearch(curX, curY) { return KV7.getValidPendingSearch(player, curX, curY); }
  function grantSkillXp(kind, amount) { return KV7.grantSkillXp(player, kind, amount); }

  function persistOnly() {
    const snapshot = { ...player };
    if (player.pendingMove && typeof player.pendingMove === 'object') {
      snapshot.x = player.pendingMove.toX;
      snapshot.y = player.pendingMove.toY;
    }
    KV7.savePlayer(ctx, { cells });
    KV7.apiSavePlayerDebounced(snapshot);
    KV7.broadcastStateChange('game');
  }

  x = baseX;
  y = baseY;

  const restoredMove = player.hp > 0 ? getValidPendingMove(baseX, baseY) : null;

  if (restoredMove && Date.now() >= restoredMove.endsAt) {
    const res = KV7.finalizeMoveIfDue(player, Date.now());
    baseX = player.x; baseY = player.y; x = baseX; y = baseY;
    player.pendingSearch = null;
    currentLogMsg = `Прибыл в ${getSectorInfo(x, y).name} [${x}, ${y}].` +
      (res.leveledOrient ? ` Ориентирование повышено до ур. ${player.skills.orient} (+1 очко таланта)!` : '') +
      ` Нажмите «Осмотреться».`;
    if (window.location.search !== `?x=${x}&y=${y}`) { try { history.replaceState(null, '', buildPageUrl(x, y)); } catch (_) {} }
  } else if (restoredMove) {
    player.pendingMove = restoredMove;
    player.pendingSearch = null;
    x = baseX; y = baseY;
    player.x = x; player.y = y;
    if (window.location.search !== `?x=${x}&y=${y}`) { try { history.replaceState(null, '', buildPageUrl(x, y)); } catch (_) {} }
  } else {
    player.pendingMove = null;
    const params = new URLSearchParams(window.location.search);
    const hasParamX = params.has('x');
    const hasParamY = params.has('y');
    const rawX = parseInt(params.get('x') ?? String(baseX), 10);
    const rawY = parseInt(params.get('y') ?? String(baseY), 10);
    const clampedX = Math.max(0, Math.min(MAP_SIZE - 1, Number.isFinite(rawX) ? rawX : baseX));
    const clampedY = Math.max(0, Math.min(MAP_SIZE - 1, Number.isFinite(rawY) ? rawY : baseY));
    if ((hasParamX || hasParamY) && !isAdjacentOrSame(clampedX, clampedY, baseX, baseY)) {
      setFlashMessage(`Переход в [${clampedX}, ${clampedY}] заблокирован: можно идти только на соседнюю клетку.`);
      player.x = baseX; player.y = baseY;
      if (!isGuestFallback && currentUsername) { users[currentUsername] = player; writeJson(USERS_KEY, users); }
      else { writeJson(GUEST_KEY, player); }
      if (window.location.search !== `?x=${baseX}&y=${baseY}`) { isRedirecting = true; window.location.replace(buildPageUrl(baseX, baseY)); }
    } else {
      x = clampedX; y = clampedY;
      player.x = x; player.y = y;
      const flashNotice = consumeFlashMessage();
      if (flashNotice) currentLogMsg = flashNotice;
      if (window.location.search !== `?x=${x}&y=${y}`) { try { history.replaceState(null, '', buildPageUrl(x, y)); } catch (_) {} }
    }
  }

  getCellRecord = function (cx, cy) {
    const key = `${cx},${cy}`;
    if (!cells[key] || typeof cells[key] !== 'object') cells[key] = { lastSpawn: 0, monster: null, loot: null };
    return cells[key];
  };

  function canSearchCell(c) {
    if (!c) return true;
    const last = Number(c.lastSpawn) || 0;
    return Date.now() - last >= SPAWN_INTERVAL_MS;
  }
  function applyAction(msg, preferredAnchor) {
    runWithStableScroll(() => { currentLogMsg = msg || DEFAULT_CELL_MSG; persistOnly(); render(); }, preferredAnchor);
  }
  function getActiveMove() {
    if (!player.pendingMove || typeof player.pendingMove !== 'object') return null;
    return player.pendingMove;
  }
  function getActiveSearch() {
    if (!player.pendingSearch || typeof player.pendingSearch !== 'object') return null;
    return player.pendingSearch;
  }
  function clearMoveTimer() { if (moveTimerId !== null) { clearInterval(moveTimerId); moveTimerId = null; } }
  function clearSearchTimer() { if (searchTimerId !== null) { clearInterval(searchTimerId); searchTimerId = null; } }
  function updatePanelStatusBar(pct) {
    const fillEl = document.getElementById('travel-fill');
    if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
  }

  function updateMoveProgressUI() {
    const pm = getActiveMove();
    const ps = getActiveSearch();
    const statusEl = document.getElementById('nav-status');
    if (!pm) {
      if (!ps) {
        updatePanelStatusBar(0);
        if (statusEl) statusEl.innerHTML = `Координаты: <b id="nav-coords">[${x}, ${y}]</b>`;
      }
      return;
    }
    const now = Date.now();
    const total = Math.max(1, pm.endsAt - pm.startedAt);
    const elapsed = Math.max(0, Math.min(total, now - pm.startedAt));
    const leftMs = Math.max(0, pm.endsAt - now);
    const leftSec = (leftMs / 1000).toFixed(1);
    const pct = Math.min(100, (elapsed / total) * 100);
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
      if (moveTo) moveTo.textContent = `[${pm.toX}, ${pm.toY}]`;
      if (moveSec) moveSec.textContent = leftSec;
    }
    if (leftMs <= 0) {
      completePendingMove();
      return;
    }
  }

  function startMoveTimer() {
    const pm = getActiveMove();
    if (!pm) { clearMoveTimer(); return; }
    if (Date.now() >= pm.endsAt) { clearMoveTimer(); completePendingMove(); return; }

    if (moveTimerId !== null) {
      updateMoveProgressUI();
      return;
    }
    updateMoveProgressUI();
    if (!getActiveMove()) return;
    if (window.KV7_SOUNDS && window.KV7_SOUNDS.step) window.KV7_SOUNDS.step();
    moveTimerId = setInterval(updateMoveProgressUI, MOVE_TICK_MS);
  }

  let moveCompleting = false;
  function completePendingMove() {
    if (moveCompleting) return;
    const pm = getActiveMove();
    if (!pm) { clearMoveTimer(); return; }
    if (Date.now() < pm.endsAt) return;
    moveCompleting = true;
    clearMoveTimer();
    try {
      runWithStableScroll(() => {
        const res = KV7.finalizeMoveIfDue(player, Date.now());
        x = player.x; y = player.y;
        cell = getCellRecord(x, y);
        const sector = getSectorInfo(x, y);
        currentLogMsg = `Прибыл в ${sector.name} [${x}, ${y}].` +
          (res.leveledOrient ? ` Ориентирование повышено до ур. ${player.skills.orient} (+1 очко таланта)!` : '');
        persistOnly();
        try { history.replaceState(null, '', buildPageUrl(x, y)); } catch (_) {}
        render();
        if (socketConnected) {
          sendToServer({ type: 'move', x, y });
        }
      });
    } finally {
      moveCompleting = false;
    }
  }

  function updateSearchProgressUI() {
    const ps = getActiveSearch();
    const fillEl = document.getElementById('search-fill');
    const statusEl = document.getElementById('nav-status');
    if (!ps) {
      if (fillEl) fillEl.style.width = '0%';
      if (!getActiveMove()) updatePanelStatusBar(0);
      return;
    }
    const now = Date.now();
    const total = Math.max(1, ps.endsAt - ps.startedAt);
    const elapsed = Math.max(0, Math.min(total, now - ps.startedAt));
    const leftMs = Math.max(0, ps.endsAt - now);
    const leftSec = (leftMs / 1000).toFixed(1);
    const pct = Math.min(100, (elapsed / total) * 100);
    if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
    updatePanelStatusBar(pct);
    const secEl = document.getElementById('search-sec');
    if (secEl) secEl.textContent = leftSec;
    const btnSecEl = document.getElementById('btn-search-sec');
    if (btnSecEl) btnSecEl.textContent = leftSec;
    const navSearchSecEl = document.getElementById('nav-search-sec');
    if (navSearchSecEl) navSearchSecEl.textContent = leftSec;
    if (statusEl && !getActiveMove()) {
      let topSec = document.getElementById('nav-search-top-sec');
      if (!topSec) {
        statusEl.innerHTML = `Осмотр [${x}, ${y}] (<b><span id="nav-search-top-sec"></span> с</b>)`;
        topSec = document.getElementById('nav-search-top-sec');
      }
      if (topSec) topSec.textContent = leftSec;
    }
    if (leftMs <= 0) completePendingSearch();
  }

  function startSearchTimer() {
    const ps = getActiveSearch();
    if (!ps) { clearSearchTimer(); return; }
    if (Date.now() >= ps.endsAt) { clearSearchTimer(); completePendingSearch(); return; }

    if (searchTimerId !== null) {
      updateSearchProgressUI();
      return;
    }
    updateSearchProgressUI();
    if (!getActiveSearch()) return;
    searchTimerId = setInterval(updateSearchProgressUI, MOVE_TICK_MS);
  }

  let searchCompleting = false;

  function performSectorLootGeneration(cx, cy) {
    const targetCell = getCellRecord(cx, cy);
    const sector = getSectorInfo(cx, cy);
    const leveledSearch = grantSkillXp('search', 1);
    return { targetCell, sector, leveledSearch };
  }

  function completePendingSearch() {
    if (searchCompleting) return;
    const ps = getActiveSearch();
    if (!ps) { clearSearchTimer(); return; }
    searchCompleting = true;
    clearSearchTimer();
    player.pendingSearch = null;
    try {
      runWithStableScroll(() => {
        const { targetCell, sector, leveledSearch } = performSectorLootGeneration(x, y);
        cell = targetCell;
        if (!socketConnected && !targetCell.loot) {
          targetCell.loot = rollSectorLoot(sector.group);
          if (Math.random() < 0.35) {
            const m = MONSTERS[Math.floor(Math.random() * MONSTERS.length)];
            targetCell.monster = { ...m, maxHp: m.hp };
          }
          targetCell.lastSpawn = Date.now();
        }
        let msg;
        if (targetCell.loot) {
          msg = `Осмотр завершён: найдено «${targetCell.loot.name}» (${targetCell.loot.desc}).`;
          if (targetCell.monster) msg += ` Замечен враг: ${targetCell.monster.name}!`;
        } else {
          msg = 'Осмотр завершён. Сервер ещё не прислал данные — подождите…';
        }
        if (leveledSearch) msg += ` Поиск повышен до ур. ${player.skills.search} (+1 очко таланта)!`;
        currentLogMsg = msg;
        persistOnly();
        render();
      }, document.getElementById('btn-search').closest('fieldset.box'));
    } finally {
      searchCompleting = false;
    }
  }

  function startSearch() {
    if (player.hp <= 0 || getActiveMove() || getActiveSearch()) return;
    if (!canSearchCell(cell)) return;
    if (socketConnected && sendToServer({ type: 'search-start', x, y })) {
      return;
    }
    const details = getSearchTimeDetails(x, y);
    const now = Date.now();
    runWithStableScroll(() => {
      player.pendingSearch = { x, y, startedAt: now, endsAt: now + details.totalMs };
      persistOnly();
      render();
    }, document.getElementById('btn-search').closest('fieldset.box'));
    startSearchTimer();
  }

  let lastMoveSendAt = 0;
  function moveTo(targetX, targetY) {
    if (player.hp <= 0 || getActiveMove() || getActiveSearch()) return;
    if (targetX < 0 || targetY < 0 || targetX >= MAP_SIZE || targetY >= MAP_SIZE) return;
    if (!isAdjacentOrSame(targetX, targetY, x, y) || (targetX === x && targetY === y)) return;
    const nowMs = Date.now();
    if (nowMs - lastMoveSendAt < 220) return;
    lastMoveSendAt = nowMs;
    if (socketConnected && sendToServer({
      type: 'move-start',
      toX: targetX,
      toY: targetY,
      fromX: x,
      fromY: y
    })) {
      return;
    }
    const moveInfo = getMoveTimeDetails(targetX, targetY, player.bag.length);
    const now = Date.now();
    runWithStableScroll(() => {
      clearFlashMessage();
      player.pendingMove = {
        toX: targetX,
        toY: targetY,
        startedAt: now,
        endsAt: now + moveInfo.totalMs
      };
      persistOnly();
      render();
    });
    startMoveTimer();
  }

  function stayAndRefresh() {
    if (getActiveMove() || getActiveSearch()) return;
    runWithStableScroll(() => {
      clearFlashMessage();
      player.x = x; player.y = y;
      cell = getCellRecord(x, y);
      currentLogMsg = canSearchCell(cell) ? DEFAULT_CELL_MSG : 'Сектор недавно осмотрен. Подождите обновления.';
      persistOnly();
      render();
    });
  }

  function pushRadio(author, text) {
    const list = readJson(RADIO_KEY, [{ author: 'Пост-3', text: 'Сектор КВАДРАТ-7 открыт. Берегите Осколки.' }]);
    list.push({ author, text });
    writeJson(RADIO_KEY, list.slice(-30));
  }

  let lastRadioSignature = '';
  function renderRadio() {
    const list = readJson(RADIO_KEY, [{ author: 'Пост-3', text: 'Сектор КВАДРАТ-7 открыт. Берегите Осколки.' }]);
    const sig = list.map((e) => `${e.author}\u0000${e.text}`).join('\u0001');
    if (sig === lastRadioSignature) return;
    lastRadioSignature = sig;
    const box = document.getElementById('radio-log');
    box.innerHTML = '';
    list.forEach((entry) => {
      const line = document.createElement('div');
      line.className = 'radio-line';
      line.innerHTML = `<b>${nameSafe(entry.author)}:</b> ${nameSafe(entry.text)}`;
      box.appendChild(line);
    });
    box.scrollTop = box.scrollHeight;
  }

  let cooldownCellKey = '';
  function ensureCooldownWatcher() {
    const cellKey = cell ? `${x},${y}` : '';
    const needWatcher = cell && !canSearchCell(cell) && !getActiveSearch() && !getActiveMove();
    if (!needWatcher) {
      if (cooldownTimerId !== null) { clearInterval(cooldownTimerId); cooldownTimerId = null; }
      cooldownCellKey = '';
      return;
    }
    if (cooldownTimerId !== null && cooldownCellKey === cellKey) return;
    if (cooldownTimerId !== null) { clearInterval(cooldownTimerId); cooldownTimerId = null; }
    cooldownCellKey = cellKey;
    cooldownTimerId = setInterval(() => {
      if (!cell || getActiveSearch() || getActiveMove()) {
        clearInterval(cooldownTimerId); cooldownTimerId = null; cooldownCellKey = '';
        return;
      }
      const leftSec = Math.max(0, Math.ceil((SPAWN_INTERVAL_MS - (Date.now() - cell.lastSpawn)) / 1000));
      const timerEl = document.getElementById('spawn-timer');
      if (leftSec <= 0) { clearInterval(cooldownTimerId); cooldownTimerId = null; cooldownCellKey = ''; render(); }
      else if (timerEl) timerEl.textContent = `Повторный осмотр сектора через ${leftSec} сек.`;
    }, 1000);
  }

  function renderRemotePlayers() {
    document.querySelectorAll('.other-dot, .other-name').forEach((el) => el.remove());
    const mapEl = document.getElementById('minimap');
    if (!mapEl) return;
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
  }

  render = function () {
    ensureMinimapCells();
    const pm = getActiveMove();
    const ps = getActiveSearch();
    const isMoving = Boolean(pm);
    const isSearching = Boolean(ps);
    const isBusy = isMoving || isSearching;
    const sector = getSectorInfo(x, y);
    const terrainSec = (sector.terrainMs / 1000).toFixed(1);
    const searchDetails = getSearchTimeDetails(x, y);
    const searchSecText = (searchDetails.totalMs / 1000).toFixed(1);
    const storageNote = !KV7.isStorageAvailable() ? ' • локальное хранилище ограничено' : '';
    document.getElementById('nav-link-bag').textContent = `🎒 Рюкзак ${player.bag.length}/${BAG_CAPACITY}`;
    document.getElementById('sector-legend').textContent = `${sector.name} [${x}, ${y}]`;
    document.getElementById('loc-info').textContent = `Рельеф перехода: ${terrainSec} с${storageNote}`;
    const dotEl = document.getElementById('nav-dot');
    dotEl.className = 'nav-dot' + (player.hp <= 0 ? ' dead' : isBusy ? ' busy' : '');
    const hpEl = document.getElementById('nav-hp');
    hpEl.textContent = `♥ ${player.hp}/${player.maxHp}`;
    hpEl.className = 'nav-hp-pill' + (player.hp / Math.max(1, player.maxHp) <= 0.35 ? ' low' : '');
    const radarFrame = document.getElementById('radar-frame');
    if (radarFrame) {
      radarFrame.classList.toggle('moving', isMoving);
      radarFrame.classList.toggle('low-hp', player.hp / Math.max(1, player.maxHp) <= 0.35);
    }
    const btnSearch = document.getElementById('btn-search');
    const navSearchBtn = document.getElementById('nav-btn-search');
    const searchReady = canSearchCell(cell);
    if (isSearching) {
      const leftSec = Math.max(0, (ps.endsAt - Date.now()) / 1000).toFixed(1);
      btnSearch.innerHTML = `🔍 Осматриваюсь... (<span id="btn-search-sec">${leftSec}</span> с)`;
      btnSearch.disabled = true;
      navSearchBtn.innerHTML = `🔍 <span id="nav-search-sec">${leftSec}</span>с`;
      navSearchBtn.disabled = true;
    } else if (player.hp <= 0 || isMoving || !searchReady) {
      btnSearch.textContent = searchReady ? `🔍 Осмотреться · ${searchSecText} с` : `🔍 Сектор уже осмотрен`;
      btnSearch.disabled = true;
      navSearchBtn.textContent = searchReady ? `🔍 ${searchSecText}с` : '🔍 Осмотрен';
      navSearchBtn.disabled = true;
    } else {
      btnSearch.textContent = `🔍 Осмотреться · ${searchSecText} с`;
      btnSearch.disabled = false;
      navSearchBtn.textContent = `🔍 ${searchSecText}с`;
      navSearchBtn.disabled = false;
    }
    btnSearch.title = `База ${(searchDetails.baseMs / 1000).toFixed(1)}с × навыки ${searchDetails.skillsMult.toFixed(2)} × таланты ${searchDetails.talentMult.toFixed(2)}`;
    btnSearch.onclick = startSearch;
    navSearchBtn.onclick = startSearch;
    const logEl = document.getElementById('search-log');
    if (pm) {
      const targetSector = getSectorInfo(pm.toX, pm.toY);
      const leftSec = Math.max(0, (pm.endsAt - Date.now()) / 1000).toFixed(1);
      logEl.innerHTML = `Переход в ${nameSafe(targetSector.name)} [${pm.toX}, ${pm.toY}]... Осталось: <b id="travel-log-sec">${leftSec}</b> сек.`;
    } else if (ps) {
      const leftSec = Math.max(0, (ps.endsAt - Date.now()) / 1000).toFixed(1);
      logEl.innerHTML = `Осмотр местности (${nameSafe(sector.name)})... Осталось: <b id="search-sec">${leftSec}</b> сек.`;
    } else {
      logEl.textContent = currentLogMsg || DEFAULT_CELL_MSG;
    }
    const box = document.getElementById('cell-content');
    box.innerHTML = '';
    if (player.hp <= 0) {
      const dead = document.createElement('div');
      dead.className = 'entity';
      dead.innerHTML = `<div class="entity-title entity-title-error">Сигнал прерван — вы пали в секторе</div>`;
      const btnRevive = document.createElement('button');
      btnRevive.className = 'btn btn-danger';
      btnRevive.textContent = 'Возродиться на периметре [0,0]';
      btnRevive.onclick = () => {
        const anchor = dead.closest('fieldset.box');
        clearMoveTimer(); clearSearchTimer();
        runWithStableScroll(() => {
          player.hp = player.maxHp; player.pendingMove = null; player.pendingSearch = null;
          x = 0; y = 0; player.x = 0; player.y = 0;
          currentLogMsg = 'Медики периметра вернули вас в строй.';
          cell = getCellRecord(0, 0);
          persistOnly();
          try { history.replaceState(null, '', buildPageUrl(0, 0)); } catch (_) {}
          render();
          if (socketConnected) sendToServer({ type: 'respawn' });
        }, anchor);
      };
      dead.appendChild(btnRevive);
      box.appendChild(dead);
    } else {
      if (cell.monster) {
        const m = cell.monster;
        const div = document.createElement('div');
        div.className = 'entity';
        div.innerHTML = `<div class="entity-title">Цель: ${nameSafe(m.name)} (HP ${m.hp}/${m.maxHp}, урон ${m.atk})</div>`;
        const btnAtk = document.createElement('button');
        btnAtk.className = 'btn btn-danger';
        btnAtk.textContent = 'Атаковать';
        btnAtk.disabled = isBusy;
        btnAtk.onclick = () => {
          if (getActiveMove() || getActiveSearch()) return;
          const anchor = div.closest('fieldset.box');
          if (socketConnected && sendToServer({ type: 'cell-attack', x, y, atk: player.atk })) {
            if (window.KV7_SOUNDS && window.KV7_SOUNDS.shot) window.KV7_SOUNDS.shot();
            return;
          }
          if (window.KV7_SOUNDS && window.KV7_SOUNDS.shot) window.KV7_SOUNDS.shot();
          m.hp -= player.atk;
          if (m.hp <= 0) {
            const name = m.name; const reward = m.reward;
            cell.monster = null; player.money += reward;
            pushRadio('Система', `${player.username} зачистил клетку [${x},${y}] от «${name}».`);
            applyAction(`Цель устранена: ${name} (+${reward} ◈).`, anchor);
          } else {
            player.hp = Math.max(0, player.hp - m.atk);
            applyAction(`Удар по ${nameSafe(m.name)} (-${player.atk}). В ответ получено -${m.atk} HP.`, anchor);
          }
        };
        div.appendChild(btnAtk);
        box.appendChild(div);
      }
      if (cell.loot) {
        const l = cell.loot;
        const div = document.createElement('div');
        div.className = 'entity';
        div.innerHTML = `<div class="entity-title">Находка: ${nameSafe(l.name)} (${nameSafe(l.desc || '')})</div>`;
        const btnTake = document.createElement('button');
        btnTake.className = 'btn btn-loot';
        btnTake.textContent = 'В рюкзак';
        btnTake.disabled = isBusy;
        btnTake.onclick = () => {
          if (getActiveMove() || getActiveSearch()) return;
          const anchor = div.closest('fieldset.box');
          if (player.bag.length >= BAG_CAPACITY) {
            applyAction('Рюкзак полон — освободите слот на странице инвентаря.', anchor);
            return;
          }
          if (socketConnected && sendToServer({ type: 'cell-take-loot', x, y })) {
            if (window.KV7_SOUNDS && window.KV7_SOUNDS.loot) window.KV7_SOUNDS.loot();
            return;
          }
          if (window.KV7_SOUNDS && window.KV7_SOUNDS.loot) window.KV7_SOUNDS.loot();
          const name = l.name;
          player.bag.push({ ...l });
          cell.loot = null;
          applyAction(`Положил в рюкзак: ${name}.`, anchor);
        };
        div.appendChild(btnTake);
        box.appendChild(div);
      }
    }
    const leftSec = Math.max(0, Math.ceil((SPAWN_INTERVAL_MS - (Date.now() - (Number(cell.lastSpawn) || 0))) / 1000));
    document.getElementById('spawn-timer').textContent = searchReady
      ? 'Сектор готов к осмотру.'
      : `Повторный осмотр сектора через ${leftSec} сек.`;
    ensureCooldownWatcher();
    renderRadio();

    const bindNav = (id, label, ariaLabel, nx, ny) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.setAttribute('aria-label', ariaLabel);
      const outOfBounds = nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE;
      const disabled = outOfBounds || isBusy || player.hp <= 0;
      if (outOfBounds) { el.textContent = label; el.title = ''; }
      else {
        const moveInfo = getMoveTimeDetails(nx, ny, player.bag.length);
        el.textContent = `${label} · ${(moveInfo.totalMs / 1000).toFixed(1)}с`;
        el.title = `${moveInfo.sector.name}: рельеф ${(moveInfo.terrainMs / 1000).toFixed(1)}с + рюкзак ${(moveInfo.bagMs / 1000).toFixed(1)}с`;
      }
      el.disabled = disabled;
      el.onclick = disabled ? null : () => moveTo(nx, ny);
    };
    bindNav('btn-n', '▲ С', 'Север', x, y - 1);
    bindNav('btn-s', '▼ Ю', 'Юг', x, y + 1);
    bindNav('btn-w', '◀ З', 'Запад', x - 1, y);
    bindNav('btn-e', '▶ В', 'Восток', x + 1, y);
    const stayBtn = document.getElementById('btn-stay');
    stayBtn.disabled = isBusy;
    stayBtn.onclick = isBusy ? null : stayAndRefresh;
    const remoteCount = remotePlayers.size;
    document.getElementById('radar-caption').textContent =
      `Радар 5×5 • сектор ${MAP_SIZE}×${MAP_SIZE}` +
      (remoteCount > 0 ? ` • в секторе: ${remoteCount}` : '');
    document.getElementById('radar-coords').textContent = `[${x}, ${y}]`;
    const minimapNow = document.getElementById('minimap');
    if (minimapNow) minimapNow.setAttribute('aria-label', `Мини-карта 5×5, вы в [${x}, ${y}]`);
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
      document.getElementById('search-fill').style.width = '0%';
    }

    if (mcellEls) {
      let idx = 0;
      for (let dy = -RADAR_RADIUS; dy <= RADAR_RADIUS; dy++) {
        for (let dx = -RADAR_RADIUS; dx <= RADAR_RADIUS; dx++) {
          const mx = x + dx;
          const my = y + dy;
          const span = mcellEls[idx++];
          if (mx < 0 || my < 0 || mx >= MAP_SIZE || my >= MAP_SIZE) {
            span.className = 'mcell oob';
            span.textContent = '';
            continue;
          }
          const isCurrent = mx === x && my === y;
          const isTarget = pm && mx === pm.toX && my === pm.toY;
          const isAdj = !isCurrent && isAdjacentOrSame(mx, my, x, y);
          span.className = 'mcell' + (isCurrent ? ' active' + (isMoving ? ' moving' : '') : isTarget ? ' moving-to' : isAdj ? ' adj' : ' locked');
          if (isCurrent) span.innerHTML = STALKER_ICON_SVG;
          else span.textContent = isTarget ? '◎' : '';
        }
      }
    }

    const prevX = lastDrawnX;
    const prevY = lastDrawnY;
    lastDrawnX = x;
    lastDrawnY = y;
    if (prevX !== null && prevY !== null && Math.abs(x - prevX) + Math.abs(y - prevY) === 1) {
      triggerRadarGlide(x - prevX, y - prevY);
    } else if (!radarAnim) {
      drawRadarCanvas(0, 0);
    }
    renderRemotePlayers();
  };

  function connectToServer() {
    if (socket && (socket.readyState === 0 || socket.readyState === 1)) return;
    try { socket = new WebSocket(SERVER_URL); }
    catch (e) { console.error('[ws] create error:', e); scheduleReconnect(); return; }
    const connectTimeout = setTimeout(() => {
      if (socket && socket.readyState === 0) {
        try { socket.close(); } catch (_) {}
      }
    }, 10000);
    socket.onopen = async () => {
      clearTimeout(connectTimeout);
      socketConnected = true;
      reconnectAttempt = 0;
      if (socketReconnectTimer) { clearTimeout(socketReconnectTimer); socketReconnectTimer = null; }
      startHeartbeat();
      console.log('[ws] connected');
      try {
        const ticket = await Promise.race([
          KV7.apiGameTicket(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('ticket_timeout')), 5000))
        ]);
        if (ticket === null) {
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          window.location.replace('auth.html?next=' + next + '&reason=expired');
          return;
        }
        if (!ticket) {
          console.warn('[ws] no ticket — retry');
          socketConnected = false;
          try { socket.close(); } catch (_) {}
          return;
        }
        sendToServer({
          type: 'auth',
          ticket,
          name: player.username,
          x: player.x,
          y: player.y,
          atk: player.atk
        });
      } catch (e) {
        console.error('[ws] auth error:', e);
        socketConnected = false;
        try { socket.close(); } catch (_) {}
      }
    };
    socket.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch (_) { return; }
      if (!msg || typeof msg !== 'object') return;
      handleServerMessage(msg);
    };
    socket.onclose = () => {
      clearTimeout(connectTimeout);
      socketConnected = false;
      stopHeartbeat();
      console.log('[ws] disconnected');
      scheduleReconnect();
    };
    socket.onerror = (e) => { console.error('[ws] error:', e && e.message ? e.message : e); };
  }

  function scheduleReconnect() {
    if (socketReconnectTimer) return;
    reconnectAttempt++;
    const delay = Math.min(30000, 1000 * Math.pow(1.5, reconnectAttempt - 1));
    socketReconnectTimer = setTimeout(() => {
      socketReconnectTimer = null;
      connectToServer();
    }, delay);
  }

  function sendToServer(obj) {
    if (!socket || socket.readyState !== 1) return false;
    try { socket.send(JSON.stringify(obj)); return true; }
    catch (_) { return false; }
  }

  function handleServerMessage(msg) {
    switch (msg.type) {
      case 'auth-ok': {
        if (msg.id) myServerId = msg.id;
        console.log('[ws] authenticated as', msg.id);
        break;
      }
      case 'auth-error': {
        console.warn('[ws] auth error:', msg.reason);
        socketConnected = false;
        try { socket.close(); } catch (_) {}
        break;
      }
      case 'welcome': {
        myServerId = msg.id;
        remotePlayers.clear();
        if (Array.isArray(msg.players)) {
          msg.players.forEach((p) => {
            if (p && p.id && p.id !== msg.id) {
              remotePlayers.set(p.id, { name: p.name, x: p.x, y: p.y });
            }
          });
        }
        if (Array.isArray(msg.cells)) {
          msg.cells.forEach((c) => {
            if (!c || !c.key) return;
            const [cx, cy] = c.key.split(',').map(Number);
            const targetCell = getCellRecord(cx, cy);
            targetCell.lastSpawn = Number(c.lastSpawn) || 0;
            targetCell.loot = c.loot || null;
            targetCell.monster = c.monster || null;
          });
          cell = getCellRecord(x, y);
        }
        render();
        break;
      }
      case 'player-joined': {
        remotePlayers.set(msg.id, { name: msg.name, x: msg.x, y: msg.y });
        pushRadio('Система', `Игрок ${msg.name || 'Гость'} вошёл в сектор [${msg.x}, ${msg.y}].`);
        renderRadio();
        renderRemotePlayers();
        break;
      }
      case 'player-left': {
        const left = remotePlayers.get(msg.id);
        remotePlayers.delete(msg.id);
        if (left) {
          pushRadio('Система', `Игрок ${left.name || 'Гость'} покинул сектор.`);
          renderRadio();
        }
        renderRemotePlayers();
        break;
      }
      case 'player-moved': {
        const existing = remotePlayers.get(msg.id);
        if (existing) { existing.x = msg.x; existing.y = msg.y; }
        else remotePlayers.set(msg.id, { name: 'Игрок', x: msg.x, y: msg.y });
        renderRemotePlayers();
        if (msg.id === myServerId) {
          const now = Date.now();
          const endsAt = Number(msg.endsAt) || now;
          const durationMs = Number(msg.durationMs) || Math.max(0, endsAt - now);

          if (player.pendingMove &&
              player.pendingMove.toX === msg.x &&
              player.pendingMove.toY === msg.y &&
              player.pendingMove.endsAt === endsAt) {
            break;
          }

          if (endsAt <= now) {
            player.x = msg.x; player.y = msg.y;
            x = player.x; y = player.y;
            player.pendingMove = null;
            clearMoveTimer();
            cell = getCellRecord(x, y);
            const sector = getSectorInfo(x, y);
            currentLogMsg = `Прибыл в ${sector.name} [${x}, ${y}].`;
            persistOnly();
            try { history.replaceState(null, '', buildPageUrl(x, y)); } catch (_) {}
            render();
            break;
          }

          const startedAt = endsAt - durationMs;

          if (player.pendingMove && player.pendingMove.endsAt === endsAt) {
            break;
          }

          runWithStableScroll(() => {
            player.x = msg.x;
            player.y = msg.y;
            player.pendingMove = {
              toX: msg.x,
              toY: msg.y,
              startedAt,
              endsAt
            };
            persistOnly();
            render();
          });
          if (moveTimerId === null) startMoveTimer();
        }
        break;
      }
      case 'player-renamed': {
        const existing = remotePlayers.get(msg.id);
        if (existing) existing.name = msg.name;
        renderRemotePlayers();
        break;
      }
      case 'radio': {
        const list = readJson(RADIO_KEY, [{ author: 'Пост-3', text: 'Сектор КВАДРАТ-7 открыт. Берегите Осколки.' }]);
        list.push({ author: msg.from || 'Гость', text: msg.text || '' });
        writeJson(RADIO_KEY, list.slice(-30));
        renderRadio();
        break;
      }
      case 'player-move-complete': {
        if (msg.id === myServerId) {
          if (msg.x != null && msg.y != null) {
            player.x = msg.x; player.y = msg.y;
            x = player.x; y = player.y;
            cell = getCellRecord(x, y);
          }
          const pm = getActiveMove();
          if (pm && Date.now() >= pm.endsAt) {
            completePendingMove();
          } else {
            render();
          }
        }
        break;
      }
      case 'player-search-started': {
        if (msg.id === myServerId) {
          const now = Date.now();
          const endsAt = Number(msg.endsAt) || now;
          const startedAt = Math.max(now - 1000, Math.min(now, endsAt - 1000));
          runWithStableScroll(() => {
            player.pendingSearch = {
              x: msg.x,
              y: msg.y,
              startedAt,
              endsAt
            };
            persistOnly();
            render();
          });
          startSearchTimer();
        }
        break;
      }
      case 'player-search-complete': {
        if (msg.id === myServerId) {
          completePendingSearch();
        }
        break;
      }
      case 'cell-updated': {
        const key = msg.key;
        const [cx, cy] = key.split(',').map(Number);
        const targetCell = getCellRecord(cx, cy);
        targetCell.lastSpawn = Number(msg.lastSpawn) || 0;
        targetCell.loot = msg.loot || null;
        targetCell.monster = msg.monster || null;
        if (cx === x && cy === y) {
          cell = targetCell;
          render();
        }
        break;
      }
      case 'loot-taken': {
        const item = msg.item;
        if (item && typeof item === 'object' && player.bag.length < BAG_CAPACITY) {
          player.bag.push({ ...item });
          currentLogMsg = `Положил в рюкзак: ${item.name}.`;
          persistOnly();
          render();
        } else if (item && typeof item === 'object') {
          currentLogMsg = 'Рюкзак полон — предмет остался на клетке.';
          render();
        }
        break;
      }
      case 'monster-damaged': {
        player.hp = Math.max(0, player.hp - (Number(msg.monsterAtk) || 0));
        currentLogMsg = `Удар по монстру (-${msg.atk}). В ответ получено -${msg.monsterAtk} HP.`;
        persistOnly();
        render();
        break;
      }
      case 'monster-killed': {
        player.money += Number(msg.reward) || 0;
        currentLogMsg = `Цель устранена: ${msg.name} (+${msg.reward} ◈).`;
        pushRadio('Система', `${player.username} зачистил клетку [${x},${y}] от «${msg.name}».`);
        persistOnly();
        render();
        break;
      }
      case 'action-rejected': {
        const reason = msg.reason || 'unknown';
        const reasonText = reason === 'not-on-cell' ? 'Вы не на этой клетке.'
          : reason === 'no-loot' ? 'Лута уже нет — кто-то забрал.'
          : reason === 'no-monster' ? 'Монстра уже нет — кто-то убил.'
          : 'Действие отклонено сервером.';
        currentLogMsg = reasonText;
        render();
        break;
      }
      case 'move-rejected': {
        const reason = msg.reason || 'unknown';
        const reasonText = reason === 'busy' ? 'Вы уже в пути.'
          : reason === 'not-adjacent' ? 'Слишком далеко — только соседняя клетка.'
          : reason === 'same-cell' ? 'Вы уже здесь.'
          : reason === 'searching' ? 'Сначала завершите осмотр.'
          : 'Переход отклонён сервером.';
        currentLogMsg = reasonText;
        render();
        break;
      }
      case 'search-rejected': {
        const reason = msg.reason || 'unknown';
        const reasonText = reason === 'busy' ? 'Осмотр уже идёт.'
          : reason === 'moving' ? 'Сначала завершите переход.'
          : reason === 'wrong-cell' ? 'Клетка не совпадает с вашей позицией.'
          : reason === 'cooldown' ? 'Сектор недавно осмотрен. Подождите обновления.'
          : 'Осмотр отклонён сервером.';
        currentLogMsg = reasonText;
        render();
        break;
      }
      default:
        if (location.search.includes('debug')) console.debug('[ws] unknown msg:', msg.type, msg);
        break;
    }
  }

  connectToServer();

  function syncFromStorage(payload) {
    const freshCtx = KV7.loadPlayer();
    const freshPlayer = freshCtx.player;
    const keepMove = player.pendingMove;
    const keepSearch = player.pendingSearch;
    const keepSavedAt = player.savedAt;
    Object.assign(player, freshPlayer);
    if (keepMove && freshPlayer.savedAt <= keepSavedAt && !player.pendingMove) player.pendingMove = keepMove;
    if (keepSearch && freshPlayer.savedAt <= keepSavedAt && !player.pendingSearch) player.pendingSearch = keepSearch;
    ctx.users = freshCtx.users;
    ctx.isGuestFallback = freshCtx.isGuestFallback;
    ctx.currentUsername = freshCtx.currentUsername;
    const freshCells = readJson(CELLS_KEY, {});
    Object.keys(cells).forEach((k) => { delete cells[k]; });
    Object.assign(cells, freshCells);
    x = player.x;
    y = player.y;
    cell = getCellRecord(x, y);
    if (getActiveMove()) { if (moveTimerId === null) startMoveTimer(); }
    else clearMoveTimer();
    if (getActiveSearch()) { if (searchTimerId === null) startSearchTimer(); }
    else clearSearchTimer();
    render();
  }
  KV7.onStateChange((payload) => {
    if (payload && payload.type === 'logout') {
      window.location.replace('auth.html');
      return;
    }
    try { syncFromStorage(payload); }
    catch (e) { console.error('[game] sync error:', e); }
  });

  const saveBeforeLeave = () => {
    KV7.rememberSectorPage();
    persistOnly();
    KV7.saveScrollPosition();
  };
  document.getElementById('nav-link-bag').addEventListener('click', saveBeforeLeave);
  document.getElementById('nav-link-player').addEventListener('click', saveBeforeLeave);
  document.getElementById('btn-logout').addEventListener('click', async () => {
    if (socket && socket.readyState === 1) {
      try { socket.send(JSON.stringify({ type: 'bye' })); } catch (_) {}
    }
    KV7.flushPendingSave();
    persistOnly();
    await KV7.apiLogout();
    window.location.replace('auth.html');
  });
  document.getElementById('radio-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('radio-input');
    const text = input.value.trim();
    if (!text) return;
    runWithStableScroll(() => {
      input.value = '';
      const sent = socketConnected && sendToServer({ type: 'radio', from: player.username, text });
      if (!sent) {
        pushRadio(player.username, text);
        renderRadio();
        KV7.broadcastStateChange('game');
      }
    }, document.getElementById('radio-form'));
  });

  let scrollSaveScheduled = false;
  window.addEventListener('scroll', () => {
    if (scrollSaveScheduled) return;
    scrollSaveScheduled = true;
    requestAnimationFrame(() => { scrollSaveScheduled = false; KV7.saveScrollPosition(); });
  }, { passive: true });

  window.addEventListener('pagehide', () => {
    if (socket && socket.readyState === 1) {
      try { socket.send(JSON.stringify({ type: 'bye' })); } catch (_) {}
    }
    KV7.flushPendingSave();
    KV7.saveScrollPosition();
    persistOnly();
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      cachedMapKey = '';
      if (!radarAnim) drawRadarCanvas(0, 0);
    }, 150);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      if (!socketConnected || !socket || socket.readyState > 1) {
        reconnectAttempt = 0;
        connectToServer();
      }
      if (getActiveMove()) updateMoveProgressUI();
      if (getActiveSearch()) updateSearchProgressUI();
    }
  });

  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      clearFlashMessage();
      currentLogMsg = DEFAULT_CELL_MSG;
      document.getElementById('search-log').textContent = DEFAULT_CELL_MSG;
      if (!socketConnected || !socket || socket.readyState > 1) {
        reconnectAttempt = 0;
        connectToServer();
      }
      const pm = getActiveMove();
      if (pm && Date.now() >= pm.endsAt) completePendingMove();
      const ps = getActiveSearch();
      if (ps && Date.now() >= ps.endsAt) completePendingSearch();
    }
  });
  if ('scrollRestoration' in history) { try { history.scrollRestoration = 'manual'; } catch (_) {} }

  (function setupNavHeight() {
    const nav = document.querySelector('.fixed-nav');
    if (!nav) return;
    const setH = () => {
      document.body.style.setProperty('--nav-h', nav.offsetHeight + 'px');
    };
    setH();
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(setH);
      ro.observe(nav);
    } else {
      window.addEventListener('resize', setH);
    }
  })();

  if (!isRedirecting) {
    try {
      cell = getCellRecord(x, y);
      const restoredSearch = (!getActiveMove() && player.hp > 0) ? getValidPendingSearch(x, y) : null;
      if (restoredSearch && Date.now() >= restoredSearch.endsAt) {
        player.pendingSearch = null;
        const { targetCell, leveledSearch } = performSectorLootGeneration(x, y);
        cell = targetCell;
        currentLogMsg = `Осмотр завершён: найдено «${targetCell.loot ? targetCell.loot.name : '—'}».` +
          (targetCell.monster ? ` Замечен враг: ${targetCell.monster.name}!` : '') +
          (leveledSearch ? ` Поиск повышен до ур. ${player.skills.search}!` : '');
      } else if (restoredSearch) {
        player.pendingSearch = restoredSearch;
      } else {
        player.pendingSearch = null;
      }
      persistOnly();
      if (window.scrollY < 10) restoreScrollPosition();
      render();
      if (getActiveMove()) startMoveTimer();
      else if (getActiveSearch()) startSearchTimer();
      requestAnimationFrame(() => { if (!radarAnim) drawRadarCanvas(0, 0); });
    } catch (err) {
      document.getElementById('loc-info').textContent = `Ошибка инициализации: ${err && err.message ? err.message : err}`;
    }
  }

  (async function checkAuth() {
    const me = await KV7.apiMe();
    if (me === null) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next);
      return;
    }
    if (me === undefined) {
      currentLogMsg = 'Нет связи с сервером — играем локально.';
      render();
      return;
    }
    window.__KV7_AUTH_USER = me;
    const serverPlayer = await KV7.apiGetPlayer();
    if (serverPlayer === null) {
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace('auth.html?next=' + next + '&reason=expired');
      return;
    }
    if (serverPlayer && typeof serverPlayer === 'object') {
      serverPlayer.username = me.displayName;
      const usersMap = KV7.readJson(KV7.KEYS.USERS, {});
      usersMap[me.displayName] = serverPlayer;
      KV7.writeJson(KV7.KEYS.USERS, usersMap);
      KV7.writeString(KV7.KEYS.CURRENT_USER, me.displayName);
      const fresh = KV7.loadPlayer();
      Object.assign(player, fresh.player);
      ctx.users = fresh.users;
      ctx.isGuestFallback = fresh.isGuestFallback;
      ctx.currentUsername = fresh.currentUsername;
      player.username = me.displayName;
      x = player.x; y = player.y;
      cell = getCellRecord(x, y);
      render();
      if (socketConnected) sendToServer({ type: 'move', x, y });
    }
  })();
})();