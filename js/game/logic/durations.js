(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('durations.js: KV7 не загружен');
    return;
  }
  if (!KV7.game || !KV7.game.constants) {
    console.error('durations.js: constants.js не загружен');
    return;
  }
  if (!KV7.terrain) {
    console.error('durations.js: terrain.js не загружен');
    return;
  }

  KV7.game.logic = KV7.game.logic || {};

  const C = KV7.game.constants;
  const BAG_CAPACITY = KV7.CONST.BAG_CAPACITY;
  const getSectorInfo = KV7.terrain.getSectorInfo;

  function getMoveTimeDetails(targetX, targetY, bagCount) {
    const state = KV7.game.state.get();
    const player = state.player;
    const sector = getSectorInfo(targetX, targetY);
    const safeCount = Math.max(0, Math.min(BAG_CAPACITY, Number(bagCount) || 0));
    const bagMs = safeCount * C.BAG_ITEM_PENALTY_MS;
    const dev = player && player.equipment && player.equipment.device;
    const moveMult = (dev && dev.effect === 'moveSpeed')
      ? Math.max(0.7, 1 - (Number(dev.val) || 0) / 100)
      : 1;
    const terrainMs = Math.max(800, Math.round((sector.terrainMs * moveMult) / 50) * 50);
    const totalMs = terrainMs + bagMs;
    return { sector: sector, terrainMs: terrainMs, bagMs: bagMs, totalMs: totalMs };
  }

  function getSearchTimeDetails(mx, my) {
    const state = KV7.game.state.get();
    const player = state.player;
    const sector = getSectorInfo(mx, my);
    const baseMs = C.SEARCH_BASE_BY_GROUP[sector.group] != null
      ? C.SEARCH_BASE_BY_GROUP[sector.group]
      : 2600;
    const skills = (player && player.skills) || {};
    const searchLvl = Math.max(1, Math.min(10, Number(skills.search) || 1));
    const orientLvl = Math.max(1, Math.min(10, Number(skills.orient) || 1));
    const searchMult = Math.max(0.55, 1 - (searchLvl - 1) * 0.05);
    const orientMult = Math.max(0.64, 1 - (orientLvl - 1) * 0.04);
    const skillsMult = searchMult * orientMult;

    let talentMult = 1;
    const talents = (player && player.talents) || {};
    const natureGroups = { forest: 1, field: 1, swamp: 1, quarry: 1 };
    const urbanGroups = { settlement: 1, industrial: 1, bunker: 1, base: 1 };
    if (talents.pathfinder && natureGroups[sector.group]) talentMult *= 0.8;
    if (talents.scavenger && urbanGroups[sector.group]) talentMult *= 0.8;
    if (talents.keenEye) talentMult *= 0.85;

    const dev = player && player.equipment && player.equipment.device;
    if (dev && dev.effect === 'searchSpeed') {
      talentMult *= Math.max(0.7, 1 - (Number(dev.val) || 0) / 100);
    }

    const totalMs = Math.max(900, Math.round((baseMs * skillsMult * talentMult) / 100) * 100);
    return {
      sector: sector,
      baseMs: baseMs,
      skillsMult: skillsMult,
      talentMult: talentMult,
      totalMs: totalMs
    };
  }

  KV7.game.logic.durations = {
    getMoveTimeDetails: getMoveTimeDetails,
    getSearchTimeDetails: getSearchTimeDetails
  };
})();