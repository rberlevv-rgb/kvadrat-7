(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('progress.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};
  KV7.game.ui = KV7.game.ui || {};

  function updatePanelStatusBar(pct) {
    const fillEl = document.getElementById('travel-fill');
    if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
  }

  function updateSearchBar(pct) {
    const fillEl = document.getElementById('search-fill');
    if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
  }

  function resetSearchBar() {
    const fillEl = document.getElementById('search-fill');
    if (fillEl) fillEl.style.width = '0%';
  }

  KV7.game.ui.progress = {
    updatePanelStatusBar: updatePanelStatusBar,
    updateSearchBar: updateSearchBar,
    resetSearchBar: resetSearchBar
  };
})();