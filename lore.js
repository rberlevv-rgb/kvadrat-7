/* ============================================================
   КВАДРАТ-7 — ЛОР
   Логика вкладок: клик, клавиатура, индикатор, hash, localStorage.
   ============================================================ */
(function () {
  'use strict';

  var STORAGE_KEY = 'kv7:lore:tab';
  var DEFAULT_TAB = 'story';

  var tabsWrap = document.getElementById('tabsWrap');
  var tabsEl = document.getElementById('tabs');
  var indicator = document.getElementById('tabIndicator');
  if (!tabsWrap || !tabsEl || !indicator) return;

  var tabs = Array.prototype.slice.call(tabsEl.querySelectorAll('.tab[data-tab]'));
  if (!tabs.length) return;

  var panels = {};
  tabs.forEach(function (tab) {
    var id = tab.getAttribute('aria-controls');
    var panel = id ? document.getElementById(id) : null;
    if (panel) panels[tab.dataset.tab] = panel;
  });

  var activeTab = null;

  /* ---------- УТИЛИТЫ ---------- */
  function safeGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function safeSet(key, val) {
    try { window.localStorage.setItem(key, val); } catch (e) { /* ignore */ }
  }
  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /* ---------- ИНДИКАТОР ---------- */
  function moveIndicator(tab, animate) {
    if (!tab) return;
    var wrapRect = tabsWrap.getBoundingClientRect();
    var tabRect = tab.getBoundingClientRect();
    var left = tabRect.left - wrapRect.left;
    var width = tabRect.width;
    var pad = 5; // padding .tabs-wrap

    if (prefersReducedMotion() || animate === false) {
      indicator.style.transition = 'none';
    } else {
      indicator.style.transition = '';
    }

    indicator.style.transform = 'translateX(' + (left - pad) + 'px)';
    indicator.style.width = width + 'px';

    if (prefersReducedMotion() || animate === false) {
      indicator.style.transition = '';
    }
  }

  /* ---------- АКТИВАЦИЯ ВКЛАДКИ ---------- */
  function activate(name, opts) {
    opts = opts || {};
    var tab = tabs.find(function (t) { return t.dataset.tab === name; });
    if (!tab) return;
    if (activeTab === tab && !opts.force) return;

    var savedScrollY = window.scrollY;

    // вкладки
    tabs.forEach(function (t) {
      var isActive = t === tab;
      t.classList.toggle('active', isActive);
      t.setAttribute('aria-selected', isActive ? 'true' : 'false');
      t.setAttribute('tabindex', isActive ? '0' : '-1');
    });

    // панели
    Object.keys(panels).forEach(function (key) {
      var p = panels[key];
      var show = key === tab.dataset.tab;
      p.classList.toggle('hidden', !show);
      if (show) {
        // перезапуск анимации panelIn без форс-рефлоу
        p.style.animation = 'none';
        p.style.animation = '';
      }
    });

    activeTab = tab;
    moveIndicator(tab, opts.animate !== false);

    // hash
    if (opts.updateHash !== false) {
      var hash = '#' + tab.dataset.tab;
      if (window.location.hash !== hash) {
        try {
          history.replaceState(null, '', hash);
        } catch (e) {
          // fallback отключён: location.hash вызывает скролл к якорю
        }
      }
    }

    // localStorage
    if (opts.save !== false) safeSet(STORAGE_KEY, tab.dataset.tab);

    // фокус на панель при клавиатурном переключении
    if (opts.focusPanel) {
      var panel = panels[tab.dataset.tab];
      if (panel) {
        panel.focus({ preventScroll: true });
      }
    }

    // восстановить скролл, если это программное переключение (hashchange/init)
    if (opts.preserveScroll) {
      window.scrollTo(0, savedScrollY);
    }
  }

  /* ---------- КЛИК ---------- */
  tabsEl.addEventListener('click', function (e) {
    var tab = e.target.closest ? e.target.closest('.tab[data-tab]') : null;
    if (!tab || !tabsEl.contains(tab)) return;
    var beforeTop = tabsWrap.getBoundingClientRect().top;
    activate(tab.dataset.tab, { animate: true });
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        var afterTop = tabsWrap.getBoundingClientRect().top;
        var delta = afterTop - beforeTop;
        if (Math.abs(delta) >= 1) window.scrollBy(0, delta);
      });
    });
  });

  /* ---------- КЛАВИАТУРА ---------- */
  tabsEl.addEventListener('keydown', function (e) {
    var current = e.target.closest ? e.target.closest('.tab[data-tab]') : null;
    if (!current) return;

    var idx = tabs.indexOf(current);
    if (idx === -1) return;

    var next = null;
    var handled = true;
    var scrollY = window.scrollY;

    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = tabs[(idx + 1) % tabs.length];
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = tabs[(idx - 1 + tabs.length) % tabs.length];
        break;
      case 'Home':
        next = tabs[0];
        break;
      case 'End':
        next = tabs[tabs.length - 1];
        break;
      case 'Enter':
      case ' ':
      case 'Spacebar':
        var beforeTopEnter = tabsWrap.getBoundingClientRect().top;
        activate(current.dataset.tab, { animate: true });
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            var afterTopEnter = tabsWrap.getBoundingClientRect().top;
            var deltaEnter = afterTopEnter - beforeTopEnter;
            if (Math.abs(deltaEnter) >= 1) window.scrollBy(0, deltaEnter);
          });
        });
        break;
      default:
        handled = false;
    }

    if (!handled) return;
    e.preventDefault();

    if (next && next !== current) {
      var beforeTopNext = tabsWrap.getBoundingClientRect().top;
      activate(next.dataset.tab, { animate: true });
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          var afterTopNext = tabsWrap.getBoundingClientRect().top;
          var deltaNext = afterTopNext - beforeTopNext;
          if (Math.abs(deltaNext) >= 1) window.scrollBy(0, deltaNext);
        });
      });
      next.focus({ preventScroll: true });
    }
  });

  /* ---------- HASHCHANGE ---------- */
  window.addEventListener('hashchange', function () {
    var name = (window.location.hash || '').replace(/^#/, '');
    if (name && tabs.some(function (t) { return t.dataset.tab === name; })) {
      activate(name, { animate: true, updateHash: false, preserveScroll: true });
    }
  });

  /* ---------- RESIZE ---------- */
  var resizeRaf = null;
  function onResize() {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(function () {
      if (activeTab) moveIndicator(activeTab, false);
    });
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  if (window.ResizeObserver) {
    var ro = new ResizeObserver(onResize);
    ro.observe(tabsWrap);
  }

  /* ---------- СТАРТ ---------- */
  function init() {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }

    var hashName = (window.location.hash || '').replace(/^#/, '');
    var stored = safeGet(STORAGE_KEY);
    var initial = DEFAULT_TAB;

    if (hashName && tabs.some(function (t) { return t.dataset.tab === hashName; })) {
      initial = hashName;
    } else if (stored && tabs.some(function (t) { return t.dataset.tab === stored; })) {
      initial = stored;
    }

    activate(initial, { animate: false, updateHash: false, save: false, force: true });

    // после шрифтов/лейаута — пересчитать индикатор,
    // но только если пользователь ещё наверху (не проскроллил)
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        if (activeTab && window.scrollY < 10) moveIndicator(activeTab, false);
      });
    } else {
      window.addEventListener('load', function () {
        if (activeTab && window.scrollY < 10) moveIndicator(activeTab, false);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();