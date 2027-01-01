(function () {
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
})();