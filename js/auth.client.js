(function () {
  'use strict';

  /* ============================================================
     ПРОВЕРКА common.js — мягкая деградация
     ============================================================ */
  if (typeof KV7 === 'undefined') {
    console.error('[auth] KV7 не определён. Проверьте, что common.js загружен ДО auth.client.js и выставляет window.KV7.');
    const fatal = document.createElement('div');
    fatal.className = 'fatal';
    fatal.setAttribute('role', 'alert');
    fatal.textContent = 'Ошибка: common.js не загружен. Обновите страницу.';
    document.body.appendChild(fatal);
  }

  /* ============================================================
     КОНФИГ
     ============================================================ */
  const TIMEOUTS = {
    login: 10000,
    me: 5000,
    captcha: 8000,
    twofa: 12000,
    redirectDelay: 800,
    redirectFallback: 5000,
    resendCooldown: 30,
    cardInFallback: 700,
    fadeDuration: 280,
  };
  const ERROR_MESSAGES = {
    bad_email: 'Некорректный email.',
    weak_password: 'Пароль минимум 8 символов.',
    email_taken: 'Такой email уже зарегистрирован.',
    invalid_credentials: 'Неверный email или пароль.',
    server_error: 'Сервер вернул ошибку. Попробуйте позже.',
    unauthorized: 'Сессия истекла. Войдите снова.',
    captcha_invalid: 'Неверный ответ на пример.',
    captcha_required: 'Требуется проверка. Обновите пример.',
    captcha_expired: 'Проверка устарела. Обновите пример.',
    invalid_code: 'Неверный код.',
    rate_limited: 'Слишком много попыток. Подождите.',
    network_error: 'Нет соединения. Проверьте сеть и попробуйте позже.'
  };
  const REMEMBER_KEY = 'kv7_remember_email';

  const MSG_ICONS = {
    err: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>'
  };

  /* ============================================================
     УТИЛИТЫ
     ============================================================ */
  const $ = (id) => document.getElementById(id);
  const storage = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
    remove(k) { try { localStorage.removeItem(k); } catch (_) {} }
  };
  function randomInt(max) {
    if (max <= 0) return 0;
    if (max > 0xFFFFFFFF) return Math.floor(Math.random() * max);
    if (window.crypto && window.crypto.getRandomValues) {
      const arr = new Uint32Array(1);
      const limit = Math.floor(0xFFFFFFFF / max) * max;
      let x;
      do { window.crypto.getRandomValues(arr); x = arr[0]; } while (x >= limit);
      return x % max;
    }
    return Math.floor(Math.random() * max);
  }
  function restartAnim(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => el.classList.add(cls));
    });
  }
  function isAbort(err) { return err && err.name === 'AbortError'; }

  /* ============================================================
     FADE-РЕДИРЕКТ
     ============================================================ */
  function fadeRedirect(url, delay) {
    var d = typeof delay === 'number' ? delay : 0;
    var go = function () {
      document.body.classList.add('page-leaving');
      setTimeout(function () { window.location.replace(url); }, TIMEOUTS.fadeDuration);
    };
    if (d > 0) setTimeout(go, d);
    else go();
  }

  /* ============================================================
     СОСТОЯНИЕ
     ============================================================ */
  const state = {
    mode: 'login',
    submitting: false,
    redirecting: false,
    ctrl: null,
    twofaCtrl: null,
    captchaCtrl: null,
    pendingEmail: '',
    resendTimer: null,
    resendTotal: TIMEOUTS.resendCooldown,
    redirectTimer: null,
    redirectFallbackTimer: null,
    captchaId: null,
    captchaAnswer: null,
    captchaLoading: false,
    lastStrength: '',
    lastCaps: false,
    cardInFallbackTimer: null,
    rememberTouched: false,
    autoSubmitTimer: null
  };

  /* ============================================================
     DOM-ССЫЛКИ
     ============================================================ */
  const form = $('form'), msg = $('msg'), btn = $('submitBtn');
  const regNameField = $('reg-name-field');
  const passwordInput = $('password'), displayNameInput = $('displayName'), emailInput = $('email');
  const togglePass = $('togglePass'), strength = $('strength'), strengthLabel = $('strengthLabel'), forgotLink = $('forgotLink');
  const formPanel = $('formPanel'), checking = $('checking'), card = $('card'), shine = $('shine');
  const dust1 = document.querySelector('.bg-dust'), dust2 = document.querySelector('.bg-dust-2'), dust3 = document.querySelector('.bg-dust-3');
  const captchaField = $('captcha-field'), captchaQ = $('captchaQ'), captchaQText = $('captchaQText'), captchaInput = $('captchaInput');
  const rememberWrap = $('rememberWrap'), rememberMe = $('rememberMe');
  const oauthGoogle = $('oauthGoogle'), oauthGithub = $('oauthGithub');
  const capslock = $('capslock'), capslockSr = $('capslockSr');
  const twofaPanel = $('twofaPanel'), twofaCode = $('twofaCode'), twofaSubmit = $('twofaSubmit'), twofaBack = $('twofaBack'), twofaResend = $('twofaResend');
  const errTwofa = $('err-twofa');
  const dividerOr = $('dividerOr'), oauthRow = $('oauthRow'), tabIndicator = $('tabIndicator');
  const tabsWrap = $('tabsWrap');
  const tabsWrapEl = $('tabs');
  const tabButtons = Array.from(document.querySelectorAll('.tab'));
  const resendProgress = document.querySelector('.resend-progress');
  const resendBar = $('resendBar');
  const fieldErrors = {
    email: $('err-email'),
    password: $('err-password'),
    displayName: $('err-displayName'),
    captcha: $('err-captcha')
  };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canHover = window.matchMedia('(hover: hover)').matches;
  const hasGyro = 'DeviceOrientationEvent' in window;

  /* ============================================================
     ВКЛАДКИ
     ============================================================ */
  tabButtons.forEach((t) => t.addEventListener('click', () => switchMode(t.dataset.tab)));
  if (tabsWrapEl) {
    tabsWrapEl.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const idx = tabButtons.indexOf(document.activeElement);
      if (idx === -1) return;
      e.preventDefault();
      const next = e.key === 'ArrowRight' ? tabButtons[(idx + 1) % tabButtons.length] : tabButtons[(idx - 1 + tabButtons.length) % tabButtons.length];
      next.focus(); next.click();
    });
  }

  /* ============================================================
     RETURN_TO
     ============================================================ */
  function getReturnTo() {
    try {
      const params = new URLSearchParams(window.location.search);
      const next = params.get('next');
      if (!next) return 'game.html';
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(next) || next.startsWith('//') || next.startsWith('/\\')) {
        return 'game.html';
      }
      const url = new URL(next, window.location.origin);
      if (url.origin !== window.location.origin) return 'game.html';
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'game.html';
      return url.pathname + url.search + url.hash;
    } catch (_) { return 'game.html'; }
  }
  const RETURN_TO = getReturnTo();

  /* ============================================================
     АВТО-РЕДИРЕКТ ПРИ ЖИВОЙ СЕССИИ + ?reason=expired/offline + ?error=
     ============================================================ */
  (function handleQueryAndSession() {
    try {
      const params = new URLSearchParams(window.location.search);
      const reason = params.get('reason');
      if (reason === 'expired') {
        setMsg('Сессия истекла. Войдите снова.', 'err');
        params.delete('reason');
        const rest = params.toString();
        try { history.replaceState(null, '', window.location.pathname + (rest ? '?' + rest : '') + window.location.hash); } catch (_) {}
      }
      if (reason === 'offline') {
        setMsg('Нет соединения с интернетом. Подключитесь и войдите снова.', 'err');
        params.delete('reason');
        const rest = params.toString();
        try { history.replaceState(null, '', window.location.pathname + (rest ? '?' + rest : '') + window.location.hash); } catch (_) {}
      }
      const oauthErr = params.get('error');
      if (oauthErr) {
        const map = {
          oauth_failed: 'Не удалось войти через провайдера.',
          access_denied: 'Доступ запрещён.',
          state_mismatch: 'Ошибка безопасности. Попробуйте снова.'
        };
        setMsg(map[oauthErr] || 'Ошибка входа.', 'err');
        params.delete('error');
        const rest = params.toString();
        try { history.replaceState(null, '', window.location.pathname + (rest ? '?' + rest : '') + window.location.hash); } catch (_) {}
      }
    } catch (_) {}

    (async function autoRedirect() {
      let showChecking = false;
      try {
        if (!KV7 || typeof KV7.apiMe !== 'function') {
          return;
        }
        if (checking) {
          checking.classList.add('show');
          showChecking = true;
        }
        const me = await Promise.race([
          KV7.apiMe(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUTS.me))
        ]);
        if (me && me.displayName) {
          fadeRedirect(RETURN_TO);
          return;
        }
      } catch (_) {
        // таймаут/ошибка — просто скрываем оверлей
      } finally {
        if (showChecking && checking) {
          checking.classList.remove('show');
        }
      }
    })();
  })();

  /* ============================================================
     АНИМАЦИЯ КАРТОЧКИ
     ============================================================ */
  function finishCardIn() {
    clearTimeout(state.cardInFallbackTimer); state.cardInFallbackTimer = null;
    if (!card) return;
    card.style.animation = 'none';
    card.classList.add('card-animated-done');
    card.removeEventListener('animationend', onCardInEnd);
  }
  function onCardInEnd(e) { if (e.animationName === 'cardIn') finishCardIn(); }
  if (card) {
    if (reduceMotion) {
      card.style.animation = 'none';
      card.classList.add('card-animated-done');
    } else {
      state.cardInFallbackTimer = setTimeout(finishCardIn, TIMEOUTS.cardInFallback);
      card.addEventListener('animationend', onCardInEnd);
    }
  }

  /* ============================================================
     TILT-ЭФФЕКТ
     ============================================================ */
  if (card && !reduceMotion && canHover) {
    let cardRect = null, rafId = null;
    card.addEventListener('mouseenter', () => {
      if (!card.classList.contains('card-animated-done')) return;
      cardRect = card.getBoundingClientRect();
      card.style.willChange = 'transform';
    });
    card.addEventListener('mousemove', (e) => {
      if (rafId || !cardRect) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const x = (e.clientX - cardRect.left) / cardRect.width - .5;
        const y = (e.clientY - cardRect.top) / cardRect.height - .5;
        card.style.transform = `perspective(1000px) rotateX(${-y * 5}deg) rotateY(${x * 5}deg)`;
        if (shine) {
          shine.style.setProperty('--mx', ((e.clientX - cardRect.left) / cardRect.width * 100) + '%');
          shine.style.setProperty('--my', ((e.clientY - cardRect.top) / cardRect.height * 100) + '%');
        }
      });
    });
    card.addEventListener('mouseleave', () => {
      cardRect = null; card.style.willChange = ''; card.style.transform = '';
      if (shine) { shine.style.removeProperty('--mx'); shine.style.removeProperty('--my'); }
    });
    window.addEventListener('resize', () => { cardRect = null; });
    window.addEventListener('scroll', () => { cardRect = null; }, { passive: true });
    let dustRaf = null;
    window.addEventListener('mousemove', (e) => {
      if (dustRaf) return;
      dustRaf = requestAnimationFrame(() => {
        dustRaf = null;
        const px = (e.clientX / window.innerWidth - .5) * 2, py = (e.clientY / window.innerHeight - .5) * 2;
        if (dust1) dust1.style.transform = `translate(${px * 8}px,${py * 8}px)`;
        if (dust2) dust2.style.transform = `translate(${px * -5}px,${py * -5}px)`;
        if (dust3) dust3.style.transform = `translate(${px * 3}px,${py * 3}px)`;
      });
    });
  }

  /* ============================================================
     TOUCH + GYRO
     ============================================================ */
  if (card && !reduceMotion && !canHover) {
    let touchRect = null, gyroEnabled = false, gyroAttempts = 0, gyroFallbackTimer = null, gyroRetryTimer = null, gyroRaf = null, lastGyroAt = 0, onOrientation = null;
    const MAX_GYRO_ATTEMPTS = 3;
    const isInteractive = (target) => target && typeof target.closest === 'function' && target.closest('button, input, a, label, select, textarea');
    card.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || isInteractive(e.target)) return;
      if (!card.classList.contains('card-animated-done')) return;
      touchRect = card.getBoundingClientRect(); card.classList.add('touch-active');
      const t = e.touches[0];
      const x = (t.clientX - touchRect.left) / touchRect.width - .5, y = (t.clientY - touchRect.top) / touchRect.height - .5;
      card.style.transform = `perspective(1000px) rotateX(${-y * 4}deg) rotateY(${x * 4}deg)`;
      if (shine) {
        shine.style.setProperty('--mx', ((t.clientX - touchRect.left) / touchRect.width * 100) + '%');
        shine.style.setProperty('--my', ((t.clientY - touchRect.top) / touchRect.height * 100) + '%');
      }
    }, { passive: true });
    card.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 1 || !touchRect) return;
      const t = e.touches[0];
      const x = (t.clientX - touchRect.left) / touchRect.width - .5, y = (t.clientY - touchRect.top) / touchRect.height - .5;
      card.style.transform = `perspective(1000px) rotateX(${-y * 4}deg) rotateY(${x * 4}deg)`;
      if (shine) {
        shine.style.setProperty('--mx', ((t.clientX - touchRect.left) / touchRect.width * 100) + '%');
        shine.style.setProperty('--my', ((t.clientY - touchRect.top) / touchRect.height * 100) + '%');
      }
    }, { passive: true });
    const endTouch = () => {
      touchRect = null; card.classList.remove('touch-active'); card.style.transform = '';
      if (shine) { shine.style.removeProperty('--mx'); shine.style.removeProperty('--my'); }
    };
    card.addEventListener('touchend', endTouch, { passive: true });
    card.addEventListener('touchcancel', endTouch, { passive: true });

    const enableGyro = () => {
      if (gyroEnabled) return;
      gyroEnabled = true; gyroAttempts++; card.classList.add('gyro-active'); lastGyroAt = 0;
      onOrientation = (e) => {
        if (gyroRaf) return;
        gyroRaf = requestAnimationFrame(() => {
          gyroRaf = null;
          if (e.beta == null || e.gamma == null) return;
          const beta = Math.max(-45, Math.min(45, e.beta)), gamma = Math.max(-45, Math.min(45, e.gamma));
          if (!touchRect) card.style.transform = `perspective(1000px) rotateX(${-beta * .08}deg) rotateY(${gamma * .08}deg)`;
          if (shine) { shine.style.setProperty('--mx', (50 + gamma * 1.1) + '%'); shine.style.setProperty('--my', (50 + beta * 1.1) + '%'); }
          if (dust1) dust1.style.transform = `translate(${gamma * .4}px,${beta * .4}px)`;
          if (dust2) dust2.style.transform = `translate(${gamma * -.25}px,${beta * -.25}px)`;
          if (dust3) dust3.style.transform = `translate(${gamma * .15}px,${beta * .15}px)`;
          lastGyroAt = Date.now();
        });
      };
      window.addEventListener('deviceorientation', onOrientation, { passive: true });
      clearTimeout(gyroFallbackTimer);
      gyroFallbackTimer = setTimeout(() => {
        if (Date.now() - lastGyroAt > 3000) {
          gyroEnabled = false; card.classList.remove('gyro-active'); card.style.transform = '';
          if (shine) { shine.style.removeProperty('--mx'); shine.style.removeProperty('--my'); }
          if (onOrientation) { window.removeEventListener('deviceorientation', onOrientation); onOrientation = null; }
          if (gyroAttempts < MAX_GYRO_ATTEMPTS) {
            gyroRetryTimer = setTimeout(() => { gyroRetryTimer = null; if (!gyroEnabled) enableGyro(); }, 5000);
          }
        }
      }, 3500);
    };
    const needsPermission = typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
    try {
      if (hasGyro && !needsPermission) enableGyro();
      else if (hasGyro && needsPermission) {
        const askOnce = () => {
          try {
            const p = DeviceOrientationEvent.requestPermission();
            if (p && typeof p.then === 'function') p.then((res) => { if (res === 'granted') enableGyro(); }).catch(() => {});
          } catch (_) {}
        };
        card.addEventListener('touchstart', askOnce, { once: true, passive: true });
      }
    } catch (_) {}
    window.addEventListener('pagehide', () => {
      clearTimeout(gyroFallbackTimer); clearTimeout(gyroRetryTimer);
      gyroFallbackTimer = null; gyroRetryTimer = null;
      if (onOrientation) { window.removeEventListener('deviceorientation', onOrientation); onOrientation = null; }
      if (gyroRaf) { cancelAnimationFrame(gyroRaf); gyroRaf = null; }
    });
  }

  /* ============================================================
     CAPS LOCK
     ============================================================ */
  function updateCaps(e) {
    if (!e || !e.getModifierState) return;
    const on = e.getModifierState('CapsLock');
    if (on === state.lastCaps) return;
    state.lastCaps = on;
    if (capslock) capslock.classList.toggle('show', on);
    if (capslockSr) capslockSr.textContent = on ? 'Caps Lock включён' : 'Caps Lock выключен';
  }
  function resetCaps() {
    if (!state.lastCaps) return;
    state.lastCaps = false;
    if (capslock) capslock.classList.remove('show');
  }
  if (passwordInput) {
    passwordInput.addEventListener('keydown', updateCaps);
    passwordInput.addEventListener('keyup', updateCaps);
    passwordInput.addEventListener('blur', resetCaps);
  }

  function resetPasswordView() {
    if (passwordInput && passwordInput.type === 'text') {
      passwordInput.type = 'password';
      if (togglePass) {
        togglePass.setAttribute('aria-pressed', 'false');
        togglePass.setAttribute('aria-label', 'Показать пароль');
        togglePass.title = 'Показать пароль';
      }
    }
    resetCaps();
  }
  let _hiddenTimer = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      resetPasswordView(); resetCaps();
      clearTimeout(_hiddenTimer);
      _hiddenTimer = setTimeout(() => {
        if (document.hidden && twofaCode && twofaCode.value) {
          twofaCode.value = '';
          clearFieldError(errTwofa);
          markInvalid(twofaCode, false);
          updateTwofaSubmitState();
        }
      }, 3000);
    } else {
      clearTimeout(_hiddenTimer);
      if (twofaPanel && !twofaPanel.classList.contains('hidden') && twofaCode) twofaCode.focus();
    }
  });

  /* ============================================================
     ВОССТАНОВЛЕНИЕ СОХРАНЁННОГО EMAIL
     ============================================================ */
  (function restoreRememberedEmail() {
    if (!emailInput || !rememberMe) return;
    const saved = storage.get(REMEMBER_KEY);
    if (saved) { emailInput.value = saved; rememberMe.checked = true; }
  })();
  if (rememberMe) rememberMe.addEventListener('change', () => { state.rememberTouched = true; });
  if (emailInput) {
    emailInput.addEventListener('input', () => {
      if (state.mode !== 'login' || state.rememberTouched) return;
      const saved = storage.get(REMEMBER_KEY);
      if (!saved) return;
      if (rememberMe) rememberMe.checked = emailInput.value.trim() === saved;
    });
  }

  /* ============================================================
     КАПЧА
     ============================================================ */
  function setCaptchaQuestion(text, ariaText) {
    if (!captchaQText || !captchaQ) return;
    captchaQText.textContent = text;
    captchaQ.setAttribute('aria-label', ariaText);
    captchaQ.title = ariaText;
  }
  function generateLocalCaptcha() {
    if (!captchaInput) return;
    let a, b, op, q, ans;
    do {
      a = randomInt(9) + 1; b = randomInt(9) + 1;
      const ops = ['+', '-', '×']; op = ops[randomInt(ops.length)];
      if (op === '+') { q = a + ' + ' + b; ans = a + b; }
      else if (op === '-') {
        const big = Math.max(a, b), small = Math.min(a, b);
        q = big + ' − ' + small; ans = big - small;
      }
      else { const x = randomInt(5) + 2, y = randomInt(5) + 2; q = x + ' × ' + y; ans = x * y; }
    } while (op === '-' && ans === 0);
    state.captchaId = null; state.captchaAnswer = ans;
    setCaptchaQuestion(q + ' = ?', 'Пример: ' + q + '. Нажмите, чтобы обновить');
    captchaInput.value = '';
    markInvalid(captchaInput, false); clearFieldError(fieldErrors.captcha);
    restartAnim(captchaQ, 'flash');
  }
  async function loadCaptcha(showInfoAfter) {
    if (!captchaQ || !captchaInput) return;
    if (state.captchaLoading) return;
    state.captchaLoading = true; captchaQ.disabled = true;
    captchaQ.setAttribute('aria-busy', 'true');
    if (state.captchaCtrl) { try { state.captchaCtrl.abort(); } catch (_) {} }
    const ctrl = new AbortController();
    state.captchaCtrl = ctrl;
    const timer = setTimeout(() => ctrl.abort(), TIMEOUTS.captcha);
    try {
      const r = await fetch('/api/captcha', { credentials: 'include', signal: ctrl.signal });
      if (!r.ok) throw new Error('captcha_http_' + r.status);
      const data = await r.json();
      if (!data || !data.id || !data.question) throw new Error('captcha_bad');
      state.captchaId = data.id; state.captchaAnswer = null;
      setCaptchaQuestion(data.question + ' = ?', 'Пример: ' + data.question + '. Нажмите, чтобы обновить');
      captchaInput.value = ''; markInvalid(captchaInput, false); clearFieldError(fieldErrors.captcha);
      restartAnim(captchaQ, 'flash');
      if (showInfoAfter) setMsg('Пример обновлён. Введите новый ответ.', 'info');
    } catch (err) {
      if (window.KV7_DEBUG) console.error('[auth] captcha load failed:', err);
      if (!isAbort(err)) generateLocalCaptcha();
    } finally {
      clearTimeout(timer); state.captchaLoading = false;
      if (state.captchaCtrl === ctrl) state.captchaCtrl = null;
      if (captchaQ) {
        captchaQ.disabled = false;
        captchaQ.removeAttribute('aria-busy');
      }
      updateSubmitState();
    }
  }
  if (captchaQ) captchaQ.addEventListener('click', () => loadCaptcha(true));

  /* ============================================================
     ВАЛИДАЦИЯ / СОСТОЯНИЕ КНОПКИ
     ============================================================ */
  function updateSubmitState() {
    if (!btn || !emailInput || !passwordInput || !displayNameInput || !captchaInput) return;
    const emailOk = emailInput.value.trim().length > 0 && emailInput.checkValidity();
    const passOk = passwordInput.value.length > 0 && passwordInput.checkValidity();
    const nameOk = state.mode !== 'register' || (displayNameInput.value.trim().length > 0 && displayNameInput.checkValidity());
    const captchaReady = state.captchaId !== null || state.captchaAnswer !== null;
    const captchaOk = state.mode !== 'register' || (captchaInput.value.trim().length > 0 && captchaReady && captchaInput.checkValidity());
    btn.disabled = !(emailOk && passOk && nameOk && captchaOk) || state.submitting || state.redirecting;
  }
  let submitStatePending = false;
  function scheduleSubmitState() {
    if (submitStatePending) return;
    submitStatePending = true;
    const run = () => { submitStatePending = false; updateSubmitState(); };
    if (document.hidden) setTimeout(run, 0);
    else requestAnimationFrame(run);
  }
  function updateSubmitButtonText() {
    if (!btn) return;
    btn.textContent = state.mode === 'register' ? 'Создать аккаунт' : 'Войти в Сектор';
  }
  function updateTwofaSubmitState() {
    if (!twofaSubmit || !twofaCode) return;
    const busy = twofaSubmit.getAttribute('aria-busy') === 'true';
    twofaSubmit.disabled = twofaCode.value.length !== 6 || busy;
  }

  /* ============================================================
     ПОКАЗ ПАРОЛЯ
     ============================================================ */
  if (togglePass && passwordInput) {
    togglePass.addEventListener('click', () => {
      const shown = passwordInput.type === 'text';
      const start = passwordInput.selectionStart, end = passwordInput.selectionEnd;
      passwordInput.type = shown ? 'password' : 'text';
      togglePass.setAttribute('aria-pressed', String(!shown));
      const label = shown ? 'Показать пароль' : 'Скрыть пароль';
      togglePass.setAttribute('aria-label', label);
      togglePass.title = label;
      passwordInput.focus();
      try { passwordInput.setSelectionRange(start, end); } catch (_) {}
    });
  }

  /* ============================================================
     СООБЩЕНИЯ И ОШИБКИ ПОЛЕЙ
     ============================================================ */
  function setMsg(text, kind) {
    if (!msg) return;
    if (!text) {
      msg.replaceChildren(); msg.className = 'msg';
      msg.setAttribute('role', 'status');
      return;
    }
    const k = kind || 'ok';
    msg.className = 'msg ' + k;
    msg.setAttribute('role', k === 'err' ? 'alert' : 'status');

    msg.replaceChildren();
    const wrap = document.createElement('span');
    wrap.style.display = 'inline-flex';
    wrap.style.alignItems = 'center';
    wrap.style.gap = '8px';

    const tpl = document.createElement('template');
    tpl.innerHTML = MSG_ICONS[k];
    wrap.appendChild(tpl.content.firstChild);

    const span = document.createElement('span');
    span.textContent = text;
    wrap.appendChild(span);
    msg.appendChild(wrap);

    if (k === 'err') {
      const rect = msg.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight) {
        msg.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
      }
    }
  }
  function markInvalid(input, invalid) {
    if (!input) return;
    if (invalid) { input.classList.add('invalid'); input.setAttribute('aria-invalid', 'true'); }
    else { input.classList.remove('invalid'); input.removeAttribute('aria-invalid'); }
  }
  function setFieldError(el, text) {
    if (!el) return;
    if (text) { el.textContent = text; el.classList.add('show'); }
    else { el.textContent = ''; el.classList.remove('show'); }
  }
  function clearFieldError(el) { setFieldError(el, ''); }
  function setFieldInvalid(input, errEl, message) {
    markInvalid(input, Boolean(message)); setFieldError(errEl, message || '');
  }

  /* ============================================================
     ИНДИКАТОР НАДЁЖНОСТИ ПАРОЛЯ
     ============================================================ */
  function updateStrength() {
    if (!strength || !strengthLabel || !passwordInput) return;
    const val = passwordInput.value;
    if (state.mode !== 'register' || !val) {
      strength.classList.remove('show', 'weak', 'medium', 'strong');
      strengthLabel.classList.remove('show', 'weak', 'medium', 'strong');
      strengthLabel.textContent = '';
      state.lastStrength = ''; return;
    }
    let score = 0;
    if (val.length >= 8) score++; if (val.length >= 12) score++;
    if (/[a-z]/.test(val) && /[A-Z]/.test(val)) score++;
    if (/\d/.test(val)) score++; if (/[^a-zA-Z0-9]/.test(val)) score++;
    if (/(.)\1{2,}/.test(val)) score = Math.max(0, score - 1);
    let cls = 'weak', label = 'Слабый';
    if (score >= 4) { cls = 'strong'; label = 'Надёжный'; }
    else if (score >= 2) { cls = 'medium'; label = 'Средний'; }
    strength.classList.remove('weak', 'medium', 'strong');
    strength.classList.add('show', cls);
    if (cls !== state.lastStrength) {
      strengthLabel.textContent = 'Надёжность пароля: ' + label;
      strengthLabel.classList.remove('weak', 'medium', 'strong');
      strengthLabel.classList.add('show', cls); state.lastStrength = cls;
    }
  }

  /* ============================================================
     ОБРАБОТЧИКИ ПОЛЕЙ
     ============================================================ */
  [emailInput, passwordInput, displayNameInput].forEach((el) => {
    if (!el) return;
    el.addEventListener('input', () => {
      markInvalid(el, false);
      if (el === emailInput) clearFieldError(fieldErrors.email);
      if (el === passwordInput) { clearFieldError(fieldErrors.password); updateStrength(); }
      if (el === displayNameInput) clearFieldError(fieldErrors.displayName);
      scheduleSubmitState();
    });
    el.addEventListener('paste', () => setTimeout(() => {
      markInvalid(el, false);
      if (el === passwordInput) updateStrength();
      scheduleSubmitState();
    }, 0));
  });
  if (captchaInput) {
    captchaInput.addEventListener('input', () => {
      const pos = captchaInput.selectionStart;
      captchaInput.value = captchaInput.value.replace(/\D/g, '');
      const p = Math.min(pos, captchaInput.value.length);
      try { captchaInput.setSelectionRange(p, p); } catch (_) {}
      markInvalid(captchaInput, false); clearFieldError(fieldErrors.captcha); scheduleSubmitState();
    });
  }

  /* ============================================================
     ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК
     ============================================================ */
  function moveTabIndicator() {
    if (!tabIndicator) return;
    tabIndicator.style.transform = state.mode === 'register' ? 'translateX(calc(100% + 6px))' : 'translateX(0)';
  }
  function updateTabIndexes() {
    tabButtons.forEach((t) => { t.tabIndex = t.classList.contains('active') ? 0 : -1; });
  }
  function setAriaDescribedBy(input, id, enabled) {
    if (!input) return;
    if (enabled) input.setAttribute('aria-describedby', id); else input.removeAttribute('aria-describedby');
  }
  function applyModeToTabs() {
    let activeTabId = null;
    tabButtons.forEach((x) => {
      const active = x.dataset.tab === state.mode;
      x.classList.toggle('active', active);
      x.setAttribute('aria-selected', String(active));
      if (active) activeTabId = x.id;
    });
    updateTabIndexes();
    if (activeTabId && formPanel) formPanel.setAttribute('aria-labelledby', activeTabId);
    moveTabIndicator();
  }
  function applyModeToFields() {
    if (regNameField) regNameField.classList.toggle('hidden', state.mode !== 'register');
    if (captchaField) captchaField.classList.toggle('hidden', state.mode !== 'register');
    if (forgotLink) forgotLink.classList.toggle('hidden', state.mode !== 'login');
    if (rememberWrap) rememberWrap.classList.toggle('hidden', state.mode !== 'login');
    if (passwordInput) passwordInput.autocomplete = state.mode === 'register' ? 'new-password' : 'current-password';
  }
  function applyModeToAria() {
    setAriaDescribedBy(displayNameInput, 'err-displayName', state.mode === 'register');
    setAriaDescribedBy(captchaInput, 'err-captcha', state.mode === 'register');
  }
  function applyModeToRemember() {
    if (!rememberMe || !emailInput) return;
    if (state.mode === 'login') {
      const saved = storage.get(REMEMBER_KEY);
      if (!state.rememberTouched) rememberMe.checked = Boolean(saved && saved === emailInput.value);
    } else {
      rememberMe.checked = false;
    }
  }
  function resetFormState() {
    state.submitting = false;
    updateSubmitButtonText();
    if (passwordInput) passwordInput.value = '';
    resetPasswordView();
    if (captchaInput) captchaInput.value = '';
    if (state.mode === 'login' && displayNameInput) displayNameInput.value = '';
    markInvalid(emailInput, false); markInvalid(passwordInput, false);
    markInvalid(displayNameInput, false); markInvalid(captchaInput, false);
    clearFieldError(fieldErrors.email); clearFieldError(fieldErrors.password);
    clearFieldError(fieldErrors.displayName); clearFieldError(fieldErrors.captcha);
    state.lastStrength = ''; updateStrength();
    setMsg('');
  }
  function switchMode(newMode) {
    if (newMode === state.mode) return;
    clearTimeout(state.redirectTimer); state.redirectTimer = null;
    clearTimeout(state.redirectFallbackTimer); state.redirectFallbackTimer = null;
    if (twofaPanel && !twofaPanel.classList.contains('hidden')) reset2faState();
    if (card) card.classList.remove('success');
    abortPending(true);
    if (state.mode === 'register') { state.captchaId = null; state.captchaAnswer = null; }
    state.mode = newMode;
    state.rememberTouched = false;
    applyModeToTabs();
    applyModeToFields();
    applyModeToAria();
    applyModeToRemember();
    resetFormState();
    if (state.mode === 'register' && !state.captchaLoading) loadCaptcha();
    updateSubmitState();
    if (state.mode === 'register') { if (displayNameInput) displayNameInput.focus(); }
    else { if (emailInput) emailInput.focus(); }
  }
  if (forgotLink) {
    forgotLink.addEventListener('click', (e) => {
      e.preventDefault();
      if (forgotLink.getAttribute('aria-disabled') === 'true') {
        setMsg('Восстановление пароля пока недоступно.', 'err');
      }
    });
  }

  /* ============================================================
     OAUTH
     ============================================================ */
  function goOAuth(provider, buttonEl) {
    const next = encodeURIComponent(RETURN_TO);
    if (buttonEl) buttonEl.setAttribute('aria-busy', 'true');
    setMsg('Перенаправление…', 'info');
    try {
      window.location.href = `/api/oauth/${provider}?next=${next}`;
    } catch (_) {
      if (buttonEl) buttonEl.removeAttribute('aria-busy');
      setMsg('Не удалось перенаправить. Попробуйте снова.', 'err');
    }
  }
  if (oauthGoogle) oauthGoogle.addEventListener('click', () => goOAuth('google', oauthGoogle));
  if (oauthGithub) oauthGithub.addEventListener('click', () => goOAuth('github', oauthGithub));

  /* ============================================================
     2FA
     ============================================================ */
  function resetResendButton() {
    if (!twofaResend) return;
    clearInterval(state.resendTimer); state.resendTimer = null;
    const busy = twofaResend.getAttribute('aria-busy') === 'true';
    if (!busy) {
      twofaResend.disabled = false;
      twofaResend.textContent = 'Отправить код повторно';
    }
    if (resendBar) {
      resendBar.style.transition = 'none';
      resendBar.style.transform = 'scaleX(0)';
    }
    if (resendProgress) {
      resendProgress.setAttribute('aria-valuenow', '0');
      resendProgress.setAttribute('aria-valuetext', 'Таймер неактивен');
    }
  }
  function startResendCooldown(seconds) {
    if (!twofaResend) return;
    clearInterval(state.resendTimer); state.resendTimer = null;
    twofaResend.disabled = true; state.resendTotal = seconds;
    let left = seconds;
    twofaResend.textContent = 'Повторить через ' + left + ' с…';
    if (resendBar) {
      resendBar.style.transition = 'none';
      resendBar.style.transform = 'scaleX(1)';
      void resendBar.offsetWidth;
      resendBar.style.transition = 'transform 1s linear';
    }
    if (resendProgress) {
      resendProgress.setAttribute('aria-valuenow', String(seconds));
      resendProgress.setAttribute('aria-valuetext', 'Осталось ' + seconds + ' секунд');
    }
    state.resendTimer = setInterval(() => {
      left--;
      if (left <= 0) {
        clearInterval(state.resendTimer); state.resendTimer = null;
        resetResendButton();
      } else {
        twofaResend.textContent = 'Повторить через ' + left + ' с…';
        if (resendProgress) {
          resendProgress.setAttribute('aria-valuenow', String(left));
          resendProgress.setAttribute('aria-valuetext', 'Осталось ' + left + ' секунд');
        }
        if (resendBar) resendBar.style.transform = 'scaleX(' + (left / state.resendTotal) + ')';
      }
    }, 1000);
  }
  function reset2faState() {
    state.pendingEmail = '';
    state.submitting = false;
    state.redirecting = false;
    if (twofaCode) twofaCode.value = '';
    clearFieldError(errTwofa);
    markInvalid(twofaCode, false);
    resetResendButton();
    if (twofaSubmit) {
      twofaSubmit.textContent = 'Подтвердить';
      twofaSubmit.removeAttribute('aria-busy');
      twofaSubmit.disabled = false;
      updateTwofaSubmitState();
    }
    if (twofaBack) twofaBack.disabled = false;
    if (twofaPanel) {
      twofaPanel.classList.add('hidden');
      twofaPanel.setAttribute('aria-hidden', 'true');
    }
    if (form) {
      form.classList.remove('hidden');
      form.removeAttribute('aria-hidden');
    }
    if (formPanel) formPanel.removeAttribute('aria-hidden');
    if (dividerOr) dividerOr.classList.remove('hidden');
    if (oauthRow) oauthRow.classList.remove('hidden');
    if (tabsWrap) tabsWrap.classList.remove('hidden');
    updateSubmitButtonText();
    setMsg('');
    updateSubmitState();
  }
  function show2fa(email) {
    state.pendingEmail = email;
    state.submitting = false;
    state.rememberTouched = false;
    if (form) {
      form.classList.add('hidden');
      form.setAttribute('aria-hidden', 'true');
    }
    if (formPanel) formPanel.setAttribute('aria-hidden', 'true');
    if (dividerOr) dividerOr.classList.add('hidden');
    if (oauthRow) oauthRow.classList.add('hidden');
    if (tabsWrap) tabsWrap.classList.add('hidden');
    if (twofaPanel) {
      twofaPanel.classList.remove('hidden');
      twofaPanel.setAttribute('aria-hidden', 'false');
    }
    if (twofaBack) twofaBack.disabled = false;
    if (twofaCode) twofaCode.value = '';
    setMsg(''); resetResendButton();
    clearFieldError(errTwofa); markInvalid(twofaCode, false);
    updateTwofaSubmitState();
    startResendCooldown(TIMEOUTS.resendCooldown);
    if (twofaCode) twofaCode.focus();
  }
  function hide2fa() {
    clearTimeout(state.redirectTimer); state.redirectTimer = null;
    clearTimeout(state.redirectFallbackTimer); state.redirectFallbackTimer = null;
    state.redirecting = false;
    if (card) card.classList.remove('success');
    if (btn) {
      btn.removeAttribute('aria-busy');
    }
    reset2faState();
    if (state.mode === 'register') { if (displayNameInput) displayNameInput.focus(); }
    else { if (emailInput) emailInput.focus(); }
  }
  if (twofaBack) twofaBack.addEventListener('click', hide2fa);
  if (twofaCode) twofaCode.addEventListener('input', () => {
    const pos = twofaCode.selectionStart;
    twofaCode.value = twofaCode.value.replace(/\D/g, '').slice(0, 6);
    const p = Math.min(pos, twofaCode.value.length);
    try { twofaCode.setSelectionRange(p, p); } catch (_) {}
    markInvalid(twofaCode, false); clearFieldError(errTwofa);
    updateTwofaSubmitState();
    clearTimeout(state.autoSubmitTimer);
    if (twofaCode.value.length === 6 && twofaSubmit && !twofaSubmit.disabled && twofaSubmit.getAttribute('aria-busy') !== 'true') {
      state.autoSubmitTimer = setTimeout(() => {
        if (twofaCode.value.length === 6 && twofaSubmit && !twofaSubmit.disabled) twofaSubmit.click();
      }, 400);
    }
  });
  if (twofaCode) twofaCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && twofaSubmit && !twofaSubmit.disabled) { e.preventDefault(); twofaSubmit.click(); }
  });

  async function twofaRequest(url, body) {
    if (state.twofaCtrl) state.twofaCtrl.abort();
    const ctrl = new AbortController();
    state.twofaCtrl = ctrl;
    const timer = setTimeout(() => ctrl.abort(), TIMEOUTS.twofa);
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'include',
        signal: ctrl.signal
      });
      const data = await r.json().catch(() => ({}));
      return { r, data };
    } finally {
      clearTimeout(timer);
      if (state.twofaCtrl === ctrl) state.twofaCtrl = null;
    }
  }
  if (twofaSubmit) twofaSubmit.addEventListener('click', async () => {
    if (!twofaCode) return;
    const code = twofaCode.value.trim();
    if (code.length !== 6) {
      setFieldInvalid(twofaCode, errTwofa, 'Введите 6-значный код.');
      twofaCode.focus();
      return;
    }
    twofaSubmit.disabled = true;
    twofaSubmit.setAttribute('aria-busy', 'true');
    const original = twofaSubmit.textContent;
    twofaSubmit.textContent = 'Проверка…';
    let success = false;
    try {
      const { r, data } = await twofaRequest('/api/2fa/verify', { email: state.pendingEmail, code });
      if (!r.ok) {
        const m = ERROR_MESSAGES[data.error] || 'Ошибка проверки. Попробуйте снова.';
        setFieldInvalid(twofaCode, errTwofa, m);
        twofaCode.focus();
        return;
      }
      success = true;
      if (twofaBack) twofaBack.disabled = true;
      if (twofaResend) twofaResend.disabled = true;
      setMsg('Вход выполнен. Переходим…', 'ok');
      if (card) card.classList.add('success');
      state.redirecting = true;
      clearTimeout(state.redirectTimer);
      clearTimeout(state.redirectFallbackTimer);
      state.redirectTimer = setTimeout(() => { fadeRedirect(RETURN_TO); }, TIMEOUTS.redirectDelay);
      state.redirectFallbackTimer = setTimeout(() => {
        state.redirectFallbackTimer = null;
        if (document.hidden) return;
        if (document.body.classList.contains('page-leaving')) return;
        state.redirecting = false;
        if (card) card.classList.remove('success');
        twofaSubmit.textContent = original;
        twofaSubmit.removeAttribute('aria-busy');
        twofaSubmit.disabled = false;
        updateTwofaSubmitState();
        setMsg('Не удалось перейти. Попробуйте снова.', 'err');
      }, TIMEOUTS.redirectFallback);
    } catch (err) {
      if (isAbort(err)) setMsg('Сервер не отвечает. Попробуйте позже.', 'err');
      else setMsg('Нет соединения. Проверьте сеть и попробуйте позже.', 'err');
    } finally {
      if (!success) {
        twofaSubmit.textContent = original;
        twofaSubmit.removeAttribute('aria-busy');
        twofaSubmit.disabled = false;
        updateTwofaSubmitState();
      }
    }
  });

  if (twofaResend) twofaResend.addEventListener('click', async () => {
    if (twofaResend.disabled) return;
    twofaResend.disabled = true;
    twofaResend.setAttribute('aria-busy', 'true');
    const original = twofaResend.textContent;
    twofaResend.textContent = 'Отправка…';
    try {
      const { r, data } = await twofaRequest('/api/2fa/resend', { email: state.pendingEmail });
      if (!r.ok) {
        setMsg(ERROR_MESSAGES[data.error] || 'Не удалось отправить код.', 'err');
        return;
      }
      setMsg('Код отправлен повторно.', 'ok');
      startResendCooldown(TIMEOUTS.resendCooldown);
    } catch (err) {
      if (isAbort(err)) setMsg('Сервер не отвечает. Попробуйте позже.', 'err');
      else setMsg('Нет соединения. Проверьте сеть и попробуйте позже.', 'err');
    } finally {
      twofaResend.removeAttribute('aria-busy');
      if (!state.resendTimer) {
        twofaResend.disabled = false;
        twofaResend.textContent = original;
      }
    }
  });

  /* ============================================================
     ABORT PENDING
     ============================================================ */
  function abortPending(showMsgFlag) {
    if (state.ctrl) { try { state.ctrl.abort(); } catch (_) {} state.ctrl = null; }
    if (state.twofaCtrl) { try { state.twofaCtrl.abort(); } catch (_) {} state.twofaCtrl = null; }
    if (state.captchaCtrl) { try { state.captchaCtrl.abort(); } catch (_) {} state.captchaCtrl = null; }
    state.submitting = false;
    state.redirecting = false;
    if (showMsgFlag) setMsg('');
  }

  /* ============================================================
     ОТПРАВКА ФОРМЫ
     ============================================================ */
  if (form) form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.submitting || state.redirecting) return;
    if (!emailInput || !passwordInput || !displayNameInput || !captchaInput) return;

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const displayName = displayNameInput.value.trim();

    let firstInvalid = null;
    if (!email || !emailInput.checkValidity()) {
      setFieldInvalid(emailInput, fieldErrors.email, ERROR_MESSAGES.bad_email);
      firstInvalid = firstInvalid || emailInput;
    }
    if (!password || !passwordInput.checkValidity()) {
      setFieldInvalid(passwordInput, fieldErrors.password, ERROR_MESSAGES.weak_password);
      firstInvalid = firstInvalid || passwordInput;
    }
    if (state.mode === 'register') {
      if (!displayName || !displayNameInput.checkValidity()) {
        setFieldInvalid(displayNameInput, fieldErrors.displayName, 'Позывной: от 2 до 32 символов.');
        firstInvalid = firstInvalid || displayNameInput;
      }
      if (!captchaInput.value.trim()) {
        setFieldInvalid(captchaInput, fieldErrors.captcha, ERROR_MESSAGES.captcha_required);
        firstInvalid = firstInvalid || captchaInput;
      }
    }
    if (firstInvalid) { firstInvalid.focus(); return; }

    state.submitting = true;
    const originalBtnText = btn ? btn.textContent : '';
    if (btn) {
      btn.setAttribute('aria-busy', 'true');
      btn.textContent = state.mode === 'register' ? 'Создание…' : 'Вход…';
    }
    setMsg('');
    updateSubmitState();

    if (state.ctrl) { try { state.ctrl.abort(); } catch (_) {} }
    const ctrl = new AbortController();
    state.ctrl = ctrl;
    const timer = setTimeout(() => ctrl.abort(), TIMEOUTS.login);

    const endpoint = state.mode === 'register' ? '/api/register' : '/api/login';
    const payload = { email, password };
    if (state.mode === 'register') {
      payload.displayName = displayName;
      if (state.captchaId !== null) payload.captchaId = state.captchaId;
      else payload.captchaAnswer = state.captchaAnswer;
    } else {
      payload.remember = rememberMe ? rememberMe.checked : false;
    }

    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
        signal: ctrl.signal
      });
      const data = await r.json().catch(() => ({}));

      if (state.ctrl !== ctrl) return;

      if (!r.ok) {
        const errKey = data.error || 'server_error';
        const m = ERROR_MESSAGES[errKey] || ERROR_MESSAGES.server_error;

        if (errKey === 'bad_email') setFieldInvalid(emailInput, fieldErrors.email, m);
        else if (errKey === 'weak_password') setFieldInvalid(passwordInput, fieldErrors.password, m);
        else if (errKey === 'email_taken') setFieldInvalid(emailInput, fieldErrors.email, m);
        else if (errKey === 'captcha_invalid' || errKey === 'captcha_required' || errKey === 'captcha_expired') {
          setFieldInvalid(captchaInput, fieldErrors.captcha, m);
          loadCaptcha();
        } else if (errKey === 'invalid_credentials') {
          setFieldInvalid(emailInput, fieldErrors.email, '');
          setFieldInvalid(passwordInput, fieldErrors.password, m);
        } else {
          setMsg(m, 'err');
        }
        return;
      }

      if (state.mode === 'login' && data && data.requires2fa === true) {
        show2fa(email);
        return;
      }

      if (state.mode === 'login') {
        if (rememberMe && rememberMe.checked) storage.set(REMEMBER_KEY, email);
        else storage.remove(REMEMBER_KEY);
      } else {
        storage.remove(REMEMBER_KEY);
      }

      setMsg(state.mode === 'register' ? 'Аккаунт создан. Переходим…' : 'Вход выполнен. Переходим…', 'ok');
      if (card) card.classList.add('success');
      state.redirecting = true;
      clearTimeout(state.redirectTimer);
      clearTimeout(state.redirectFallbackTimer);
      state.redirectTimer = setTimeout(() => { fadeRedirect(RETURN_TO); }, TIMEOUTS.redirectDelay);
      state.redirectFallbackTimer = setTimeout(() => {
        state.redirectFallbackTimer = null;
        if (document.hidden) return;
        if (document.body.classList.contains('page-leaving')) return;
        state.redirecting = false;
        if (card) card.classList.remove('success');
        if (btn) {
          btn.removeAttribute('aria-busy');
          btn.textContent = originalBtnText;
        }
        state.submitting = false;
        updateSubmitState();
        setMsg('Не удалось перейти. Попробуйте снова.', 'err');
      }, TIMEOUTS.redirectFallback);
    } catch (err) {
      if (state.ctrl !== ctrl) return;
      if (isAbort(err)) setMsg('Сервер не отвечает. Попробуйте позже.', 'err');
      else setMsg('Нет соединения. Проверьте сеть и попробуйте позже.', 'err');
    } finally {
      clearTimeout(timer);
      if (state.ctrl === ctrl) state.ctrl = null;
      if (!state.redirecting && btn) {
        btn.removeAttribute('aria-busy');
        btn.textContent = originalBtnText;
        state.submitting = false;
        updateSubmitState();
      }
    }
  });

  /* ============================================================
     ОЧИСТКА ТАЙМЕРОВ ПРИ УХОДЕ
     ============================================================ */
  window.addEventListener('pagehide', () => {
    clearTimeout(state.redirectTimer);
    clearTimeout(state.redirectFallbackTimer);
    clearTimeout(state.cardInFallbackTimer);
    clearTimeout(state.autoSubmitTimer);
    clearInterval(state.resendTimer);
    abortPending(false);
  });

  /* ============================================================
     СТАРТОВАЯ ИНИЦИАЛИЗАЦИЯ
     ============================================================ */
  updateSubmitButtonText();
  updateSubmitState();
  moveTabIndicator();
  if (state.mode === 'login' && emailInput) emailInput.focus();
})();