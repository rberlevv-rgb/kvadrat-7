(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('weather.js: KV7 не загружен');
    return;
  }

  KV7.game = KV7.game || {};

  const WEATHER_TYPES = ['clear', 'rain', 'snow', 'hail', 'wind'];
  const WEATHER_CHANGE_MS = 300000; /* 5 минут */

  const weather = {
    current: 'clear',
    since: Date.now()
  };

  function getWeather() {
    return weather.current;
  }

  function updateWeather(now) {
    const t = Number.isFinite(now) ? now : Date.now();
    if (t - weather.since < WEATHER_CHANGE_MS) return weather.current;
    weather.since = t;
    const r = Math.random();
    if (r < 0.40) weather.current = 'clear';
    else if (r < 0.65) weather.current = 'rain';
    else if (r < 0.85) weather.current = 'snow';
    else if (r < 0.95) weather.current = 'hail';
    else weather.current = 'wind';
    return weather.current;
  }

  function setWeather(name) {
    if (WEATHER_TYPES.indexOf(name) === -1) return weather.current;
    weather.current = name;
    weather.since = Date.now();
    return weather.current;
  }

  KV7.game.weather = {
    WEATHER_TYPES: WEATHER_TYPES,
    getWeather: getWeather,
    updateWeather: updateWeather,
    setWeather: setWeather
  };
})();