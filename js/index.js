(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    const fatal = document.createElement('div');
    fatal.className = 'fatal';
    fatal.setAttribute('role', 'alert');
    fatal.textContent = 'Ошибка: common.js не загружен. Обновите страницу.';
    document.body.appendChild(fatal);
    return;
  }

  const bannerImg = document.querySelector('.banner-img');
  if (bannerImg) {
    bannerImg.addEventListener('error', () => { bannerImg.style.display = 'none'; });
  }

  const CURRENT_USER_KEY = KV7.KEYS.CURRENT_USER;
  const nameSafe = KV7.escapeHtml;

  const authView = document.getElementById('auth-view');
  const offlineView = document.getElementById('offline-view');
  const profileView = document.getElementById('profile-view');
  const profileInfo = document.getElementById('profile-info');
  const btnEnterGame = document.getElementById('btn-enter-game');
  const btnLogout = document.getElementById('btn-logout');
  const btnRetry = document.getElementById('btn-retry');

  if (btnRetry) {
    btnRetry.addEventListener('click', () => window.location.reload());
  }

  let isNavigating = false;

  function showView(view) {
    if (authView) authView.classList.toggle('hidden', view !== 'auth');
    if (offlineView) offlineView.classList.toggle('hidden', view !== 'offline');
    if (profileView) profileView.classList.toggle('hidden', view !== 'profile');
  }

  function safeInt(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round(v) : 0;
  }

  async function renderProfile() {
    if (!KV7.isOnline()) {
      showView('offline');
      return;
    }

    const me = await KV7.apiMe();

    if (me === null) {
      showView('auth');
      return;
    }
    if (me === undefined) {
      showView(KV7.isOnline() ? 'auth' : 'offline');
      return;
    }

    showView('profile');

    const serverPlayer = await KV7.apiGetPlayer();
    if (serverPlayer && typeof serverPlayer === 'object') {
      profileInfo.innerHTML =
        `<div><b>Позывной:</b> <span class="pi-name">${nameSafe(me.displayName)}</span></div>` +
        `<div><b>Фракция:</b> ${nameSafe(serverPlayer.faction || 'Свободные')}</div>` +
        `<div><b>HP:</b> <span class="pi-hp">${safeInt(serverPlayer.hp)}/${safeInt(serverPlayer.maxHp)}</span>` +
        ` | <b>Урон:</b> <span class="pi-atk">${safeInt(serverPlayer.atk)}</span>` +
        ` | <b>Осколки:</b> <span class="pi-money">${safeInt(serverPlayer.money)} ◈</span></div>`;
    } else {
      profileInfo.innerHTML =
        `<div><b>Позывной:</b> <span class="pi-name">${nameSafe(me.displayName)}</span></div>` +
        `<div>Прогресс ещё не создан — войдите в игру.</div>`;
    }
  }

  if (btnEnterGame) {
    btnEnterGame.addEventListener('click', (e) => {
      e.preventDefault();
      if (isNavigating) return;
      isNavigating = true;
      setTimeout(() => { isNavigating = false; }, 1500);
      window.location.assign('game.html');
    });
  }

  if (btnLogout) {
    btnLogout.addEventListener('click', async () => {
      await KV7.apiLogout();
      KV7.removeKey(CURRENT_USER_KEY);
      showView('auth');
    });
  }

  KV7.onStateChange(() => {
    try { renderProfile(); } catch (_) {}
  });

  renderProfile();
})();