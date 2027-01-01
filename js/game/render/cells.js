(function () {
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
})();