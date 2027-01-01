(function () {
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
})();