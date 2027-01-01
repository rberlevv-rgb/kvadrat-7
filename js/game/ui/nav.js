(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('nav.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.state) {
    console.error('nav.js: state.js не загружен');
    return;
  }
  if (!KV7.game.logic || !KV7.game.logic.durations) {
    console.error('nav.js: durations.js не загружен');
    return;
  }
  if (!KV7.game.net || !KV7.game.net.actions) {
    console.error('nav.js: actions.js не загружен');
    return;
  }

  KV7.game.ui = KV7.game.ui || {};

  const state = KV7.game.state.get();
  const MAP_SIZE = KV7.CONST.MAP_SIZE;
  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const getMoveTimeDetails = KV7.game.logic.durations.getMoveTimeDetails;
  const moveTo = KV7.game.net.actions.moveTo;

  function bindNav(id, label, ariaLabel, nx, ny) {
    const el = document.getElementById(id);
    if (!el) return;

    el.setAttribute('aria-label', ariaLabel);

    const outOfBounds = nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE;
    const isBusy = Boolean(KV7.game.state.getActiveMove() || KV7.game.state.getActiveSearch());
    const disabled = outOfBounds || isBusy || state.player.hp <= 0;

    if (outOfBounds) {
      el.textContent = label;
      el.title = '';
    } else {
      const moveInfo = getMoveTimeDetails(nx, ny, state.player.bag.length);
      el.textContent = label + ' · ' + (moveInfo.totalMs / 1000).toFixed(1) + 'с';
      el.title = moveInfo.sector.name + ': рельеф ' +
        (moveInfo.terrainMs / 1000).toFixed(1) + 'с + рюкзак ' +
        (moveInfo.bagMs / 1000).toFixed(1) + 'с';
    }

    el.disabled = disabled;
    el.onclick = disabled ? null : function () { moveTo(nx, ny); };
  }

  function bindAllNav() {
    bindNav('btn-n', '▲ С', 'Север', state.x, state.y - 1);
    bindNav('btn-s', '▼ Ю', 'Юг', state.x, state.y + 1);
    bindNav('btn-w', '◀ З', 'Запад', state.x - 1, state.y);
    bindNav('btn-e', '▶ В', 'Восток', state.x + 1, state.y);
  }

  KV7.game.ui.nav = {
    bindNav: bindNav,
    bindAllNav: bindAllNav
  };
})();