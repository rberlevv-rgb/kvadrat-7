(function () {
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
})();