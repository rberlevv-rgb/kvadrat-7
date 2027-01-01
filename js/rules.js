/* ============================================================
   КВАДРАТ-7 — ПРАВИЛА ИГРЫ
   Лёгкий скрипт: scrollRestoration + сброс hash.
   ============================================================ */
(function () {
  'use strict';

  if ('scrollRestoration' in history) {
    try { history.scrollRestoration = 'manual'; } catch (_) {}
  }

  if (window.location.hash) {
    try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (_) {}
  }
})();