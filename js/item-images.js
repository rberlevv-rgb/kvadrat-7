(function () {
  'use strict';
  if (typeof KV7 === 'undefined') return;

  const BASE = 'assets/items/';

  const MAPS = {
    item: {
      'Обрез БМ-16': 'weapon_bm16.png',
      'АКС-74У': 'weapon_aks74u.png',
      'Плащ рейдера': 'armor_cloak.png',
      'Комбинезон «Заря»': 'armor_zarya.png',
      'Детектор «Отклик»': 'device_otklik.png',
      'Компас Сдвига': 'device_compass.png',
      'Бинт': 'heal_bandage.png',
      'Аптечка': 'heal_medkit.png',
      'Армейская аптечка': 'heal_army_medkit.png',
      'Автоаптечка': 'heal_auto_medkit.png',
      'Целебный сбор': 'heal_herb.png',
      'Патроны 5.45': 'atk_ammo.png',
      'Бронебойные 5.45': 'atk_ammo_ap.png',
      'Консервы': 'food_cans.png',
      'Вода': 'water_bottle.png',
      'Энергетик': 'energy_drink.png',
      'Армейский паёк': 'ration_army.png',
      'Осколок «Янтарь»': 'money_shard.png',
      'Ядро Сдвига': 'money_core.png',
      'Контейнер Сдвига': 'money_container.png',
      'Старые жетоны': 'money_tokens.png'
    },
    monster: {
      'Гончая Сдвига': 'monster_hound.png',
      'Падальщик': 'monster_scavenger.png',
      'Бронированный вепрь': 'monster_boar.png',
      'Прыгун': 'monster_leaper.png'
    },
    faction: {
      'Свободные': 'faction_free.png',
      'Контур': 'faction_kontur.png',
      'Искры': 'faction_iskry.png',
      'Тень': 'faction_ten.png'
    },
    biome: {
      'field': 'biome_field.png',
      'forest': 'biome_forest.png',
      'settlement': 'biome_settlement.png',
      'industrial': 'biome_industrial.png',
      'bunker': 'biome_bunker.png',
      'quarry': 'biome_quarry.png',
      'swamp': 'biome_swamp.png',
      'road': 'biome_road.png',
      'base': 'biome_base.png'
    },
    stat: {
      'energy': 'stat_energy.png',
      'hunger': 'stat_hunger.png',
      'thirst': 'stat_thirst.png',
      'money': 'stat_money.png'
    },
    talent: {
      'pathfinder': 'talent_pathfinder.png',
      'scavenger': 'talent_scavenger.png',
      'keenEye': 'talent_keen_eye.png'
    },
    radio: {
      'Пост-3': 'radio_post3.png',
      'Система': 'radio_system.png'
    }
  };

  const FALLBACKS = {
    item: function (name) {
      if (name && /Обрез|АКС|Оружие/.test(name)) return '⚔';
      if (name && /Плащ|Комбинезон|Броня/.test(name)) return '🛡';
      if (name && /Детектор|Компас|Прибор/.test(name)) return '📡';
      if (name && /Бинт|Аптеч|сбор/.test(name)) return '💊';
      if (name && /Патрон/.test(name)) return '🔫';
      if (name && /Консерв|паёк/.test(name)) return '🥫';
      if (name && /Вода/.test(name)) return '💧';
      if (name && /Энергет/.test(name)) return '⚡';
      if (name && /Осколок|Ядро|Контейнер|жетон/.test(name)) return '◈';
      return '•';
    },
    monster: function () { return '👹'; },
    faction: function () { return '◆'; },
    biome: function () { return '▦'; },
    stat: function (name) {
      if (name === 'energy') return '⚡';
      if (name === 'hunger') return '🍖';
      if (name === 'thirst') return '💧';
      if (name === 'money') return '◈';
      return '•';
    },
    talent: function () { return '★'; },
    radio: function () { return '📻'; }
  };

  function resolve(kind, name) {
    const map = MAPS[kind];
    if (!map) return '';
    const file = map[name];
    if (!file) return '';
    return BASE + file;
  }

  function fallbackChar(kind, name) {
    const fn = FALLBACKS[kind];
    return fn ? fn(name) : '•';
  }

  function itemImg(kind, name, cls, size) {
    const src = resolve(kind, name);
    const fb = fallbackChar(kind, name);
    const sz = size || 'md';
    const extra = cls ? ' ' + cls : '';
    if (!src) {
      return '<span class="kv7-icon kv7-icon-' + sz + ' kv7-fallback' + extra + '" aria-hidden="true">' + fb + '</span>';
    }
    return '<img class="kv7-icon kv7-icon-' + sz + ' kv7-img' + extra + '" src="' + src + '" alt="" loading="lazy" decoding="async" data-fallback="' + fb + '" data-size="' + sz + '" data-extra="' + extra + '">';
  }

  /* Глобальный fallback: если <img> не загрузилась — заменяем на эмодзи.
     capture=true, потому что событие 'error' не всплывает. */
  document.addEventListener('error', function (e) {
    const el = e.target;
    if (!el || el.tagName !== 'IMG' || !el.classList.contains('kv7-img')) return;
    const fb = el.getAttribute('data-fallback') || '•';
    const sz = el.getAttribute('data-size') || 'md';
    const extra = el.getAttribute('data-extra') || '';
    const span = document.createElement('span');
    span.className = 'kv7-icon kv7-icon-' + sz + ' kv7-fallback' + extra;
    span.setAttribute('aria-hidden', 'true');
    span.textContent = fb;
    if (el.parentNode) el.parentNode.replaceChild(span, el);
  }, true);

  KV7.images = {
    resolve: resolve,
    fallbackChar: fallbackChar,
    itemImg: itemImg,
    MAPS: MAPS
  };

  window.kv7Icon = function (kind, name, cls, size) {
    return KV7.images.itemImg(kind, name, cls, size);
  };
})();