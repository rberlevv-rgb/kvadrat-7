(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('loot.js: KV7 не загружен');
    return;
  }

  const MONSTERS = [
    { name: 'Гончая Сдвига', hp: 38, atk: 12, reward: 12 },
    { name: 'Падальщик', hp: 54, atk: 15, reward: 18 },
    { name: 'Бронированный вепрь', hp: 72, atk: 19, reward: 26 },
    { name: 'Прыгун', hp: 88, atk: 24, reward: 36 }
  ];

  const EQUIP_DROPS = [
    { name: 'Обрез БМ-16', desc: 'Оружие (+5 к урону)', type: 'equip', slot: 'weapon', val: 5, rare: false },
    { name: 'АКС-74У', desc: 'Оружие (+10 к урону)', type: 'equip', slot: 'weapon', val: 10, rare: true },
    { name: 'Плащ рейдера', desc: 'Броня (+20 макс. HP)', type: 'equip', slot: 'armor', val: 20, rare: false },
    { name: 'Комбинезон «Заря»', desc: 'Броня (+40 макс. HP)', type: 'equip', slot: 'armor', val: 40, rare: true },
    { name: 'Детектор «Отклик»', desc: 'Прибор (-10% осмотра)', type: 'equip', slot: 'device', effect: 'searchSpeed', val: 10, rare: false },
    { name: 'Компас Сдвига', desc: 'Прибор (-10% перехода)', type: 'equip', slot: 'device', effect: 'moveSpeed', val: 10, rare: true }
  ];

  const LOOT_BY_GROUP = {
    nature: [
      { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
      { name: 'Целебный сбор', desc: '+30 HP', type: 'heal', val: 30, rare: false },
      { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
      { name: 'Консервы', desc: '+30 голода', type: 'food', val: 30, rare: false },
      { name: 'Вода', desc: '+40 жажды', type: 'water', val: 40, rare: false },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
      { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true }
    ],
    urban: [
      { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
      { name: 'Аптечка', desc: '+45 HP', type: 'heal', val: 45, rare: false },
      { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
      { name: 'Консервы', desc: '+30 голода', type: 'food', val: 30, rare: false },
      { name: 'Вода', desc: '+40 жажды', type: 'water', val: 40, rare: false },
      { name: 'Энергетик', desc: '+25 энергии', type: 'energy', val: 25, rare: false },
      { name: 'Старые жетоны', desc: 'обналичить +35 ◈', type: 'money', val: 35, rare: false },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true }
    ],
    highRisk: [
      { name: 'Армейская аптечка', desc: '+60 HP', type: 'heal', val: 60, rare: false },
      { name: 'Бронебойные 5.45', desc: '+3 к урону', type: 'atk', val: 3, rare: false },
      { name: 'Энергетик', desc: '+25 энергии', type: 'energy', val: 25, rare: false },
      { name: 'Армейский паёк', desc: '+50 голода, +30 жажды', type: 'ration', val: 50, rare: true },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true },
      { name: 'Ядро Сдвига', desc: 'обналичить +95 ◈', type: 'money', val: 95, rare: true },
      { name: 'Контейнер Сдвига', desc: 'обналичить +120 ◈', type: 'money', val: 120, rare: true }
    ],
    road: [
      { name: 'Автоаптечка', desc: '+35 HP', type: 'heal', val: 35, rare: false },
      { name: 'Бинт', desc: '+20 HP', type: 'heal', val: 20, rare: false },
      { name: 'Патроны 5.45', desc: '+2 к урону', type: 'atk', val: 2, rare: false },
      { name: 'Вода', desc: '+40 жажды', type: 'water', val: 40, rare: false },
      { name: 'Консервы', desc: '+30 голода', type: 'food', val: 30, rare: false },
      { name: 'Осколок «Янтарь»', desc: 'обналичить +55 ◈', type: 'money', val: 55, rare: true }
    ]
  };

  function rollSectorLoot(group, player) {
    const talents = (player && player.talents) || {};
    const faction = player && player.faction;
    const equipChance = talents.keenEye ? 0.28 : 0.2;
    if (Math.random() < equipChance) {
      return { ...EQUIP_DROPS[Math.floor(Math.random() * EQUIP_DROPS.length)] };
    }
    let pool = LOOT_BY_GROUP.road;
    if (group === 'forest' || group === 'field' || group === 'swamp') pool = LOOT_BY_GROUP.nature;
    else if (group === 'settlement' || group === 'base') pool = LOOT_BY_GROUP.urban;
    else if (group === 'industrial' || group === 'bunker' || group === 'quarry') pool = LOOT_BY_GROUP.highRisk;
    const rareBoost = (faction === 'Свободные' ? 1 : 0) + (talents.keenEye ? 1 : 0);
    let weightedPool = pool;
    for (let i = 0; i < rareBoost; i++) weightedPool = weightedPool.concat(pool.filter((item) => item.rare));
    return { ...weightedPool[Math.floor(Math.random() * weightedPool.length)] };
  }

  KV7.loot = { MONSTERS, EQUIP_DROPS, LOOT_BY_GROUP, rollSectorLoot };
})();