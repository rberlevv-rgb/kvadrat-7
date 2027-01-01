(function () {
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
})();