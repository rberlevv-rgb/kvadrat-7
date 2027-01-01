(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('constants.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};

  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const BAG_ITEM_PENALTY_MS = KV7.CONST.BAG_ITEM_PENALTY_MS;

  const SEARCH_BASE_BY_GROUP = {
    road: 1800,
    base: 2000,
    field: 2200,
    quarry: 2800,
    forest: 3200,
    settlement: 3500,
    swamp: 3800,
    industrial: 4000,
    bunker: 4400
  };

  const BIOME_GROUPS = (KV7.terrain && KV7.terrain.BIOME_GROUPS) || [];
  const MAX_TERRAIN_MS = BIOME_GROUPS.length
    ? Math.max.apply(null, BIOME_GROUPS.map(function (b) { return b.terrainMs; }))
    : 3600;

  const MAX_MOVE_DURATION_MS = MAX_TERRAIN_MS + BAG_CAPACITY * BAG_ITEM_PENALTY_MS;
  const MAX_SEARCH_DURATION_MS = KV7.CONST.MAX_SEARCH_DURATION_MS || 5000;

  const STALKER_ICON_SVG = [
    '<svg class="stalker-icon" viewBox="0 0 32 32" aria-label="Сталкер" role="img">',
    '<path d="M5 29 C5 22.5, 9.5 19.5, 16 19.5 C22.5 19.5, 27 22.5, 27 29 Z" fill="#353d2d" stroke="#d9b86c" stroke-width="1.2" stroke-linejoin="round"/>',
    '<path d="M16 3 C10.2 3, 7 7.5, 7 13.5 C7 17.5, 9.2 20.8, 12.2 22 L19.8 22 C22.8 20.8, 25 17.5, 25 13.5 C25 7.5, 21.8 3, 16 3 Z" fill="#46503a" stroke="#d9b86c" stroke-width="1.3" stroke-linejoin="round"/>',
    '<path d="M16 6.2 C11.8 6.2, 9.6 9.5, 9.6 13.8 C9.6 17.5, 12.2 20.2, 16 20.2 C19.8 20.2, 22.4 17.5, 22.4 13.8 C22.4 9.5, 20.2 6.2, 16 6.2 Z" fill="#171a15"/>',
    '<path d="M11.2 12.5 C11.2 10.5, 20.8 10.5, 20.8 12.5 L20.2 17.6 C19.5 19.3, 17.8 20.2, 16 20.2 C14.2 20.2, 12.5 19.3, 11.8 17.6 Z" fill="#262b23" stroke="#6f7764" stroke-width="0.8"/>',
    '<circle cx="13.1" cy="13.4" r="2.1" fill="#ebd07a" stroke="#111310" stroke-width="0.9"/>',
    '<circle cx="18.9" cy="13.4" r="2.1" fill="#ebd07a" stroke="#111310" stroke-width="0.9"/>',
    '<circle cx="12.5" cy="12.8" r="0.6" fill="#fff9e2"/>',
    '<circle cx="18.3" cy="12.8" r="0.6" fill="#fff9e2"/>',
    '<circle cx="16" cy="19.3" r="3.1" fill="#454c3d" stroke="#d9b86c" stroke-width="1"/>',
    '<circle cx="16" cy="19.3" r="1.4" fill="#1c1f1a"/>',
    '</svg>'
  ].join('');

  KV7.game.constants = {
    SEARCH_BASE_BY_GROUP: SEARCH_BASE_BY_GROUP,
    BAG_ITEM_PENALTY_MS: BAG_ITEM_PENALTY_MS,
    MAX_TERRAIN_MS: MAX_TERRAIN_MS,
    MAX_MOVE_DURATION_MS: MAX_MOVE_DURATION_MS,
    MAX_SEARCH_DURATION_MS: MAX_SEARCH_DURATION_MS,
    STALKER_ICON_SVG: STALKER_ICON_SVG
  };
})();