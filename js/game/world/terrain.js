(function () {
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
})();