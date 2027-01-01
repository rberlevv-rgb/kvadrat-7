(function () {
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
})();