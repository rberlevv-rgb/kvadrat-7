(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('time.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};

  function getTimeOfDay() {
    const now = new Date();
    const hour = now.getHours() + now.getMinutes() / 60;
    if (hour >= 5 && hour < 8) {
      return { phase: 'dawn', sunAngle: (hour - 5) / 3 * Math.PI, intensity: 0.5 };
    }
    if (hour >= 8 && hour < 17) {
      return { phase: 'day', sunAngle: (hour - 8) / 9 * Math.PI, intensity: 1 };
    }
    if (hour >= 17 && hour < 20) {
      return { phase: 'dusk', sunAngle: (hour - 17) / 3 * Math.PI, intensity: 0.6 };
    }
    return { phase: 'night', sunAngle: Math.PI, intensity: 0 };
  }

  KV7.game.time = {
    getTimeOfDay: getTimeOfDay
  };
})();