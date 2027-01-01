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

  // ⚠️ Обработчик ошибки загрузки баннера — вынесен из HTML (строгий CSP)
  const bannerImg = document.querySelector('.banner-img');
  if (bannerImg) {
    bannerImg.addEventListener('error', () => { bannerImg.style.display = 'none'; });
  }

  const CURRENT_USER_KEY = KV7.KEYS.CURRENT_USER;
  const nameSafe = KV7.escapeHtml;

  const DOCS = {
    lore: {
      title: 'Лор — КВАДРАТ-7',
      html: `
        <p>В 2029 году на границе старого промышленного района после сбоя на геотермальной станции произошёл <b>Сдвиг</b>. Периметр накрыл серый туман, а внутри появились <b>Осколки</b> — аномальные кристаллы с высокой ценностью.</p>
        <p><b>Фракции сектора:</b></p>
        <ul>
          <li><b>Свободные</b> — нейтральные рейдеры, выше шанс редкой добычи.</li>
          <li><b>Контур</b> — бывшая охрана периметра (+20 к максимуму HP).</li>
          <li><b>Искры</b> — исследователи аномалий (+3 к базовому урону).</li>
          <li><b>Тень</b> — контрабандисты и мародёры (+100 ◈ на старте).</li>
        </ul>
      `
    },
    radio: {
      title: 'Радиоканал периметра — КВАДРАТ-7',
      html: `
        <p><b>Частота 141.8 МГц:</b> «Пост-3 на связи. После Сдвига у геотермальной станции снова фиксируем активность Осколков.»</p>
        <p><b>Сводка:</b> рейдеры сообщают о появлении мутантов и редких контейнеров на клетках с истёкшим таймером.</p>
        <p><b>Напоминание:</b> перед выходом в сектор проверь запас HP и свободные слоты рюкзака.</p>
      `
    },
    terms: {
      title: 'Соглашение',
      html: `
        <p>Прототип <b>КВАДРАТ-7</b> работает в браузере. Учётные записи и прогресс хранятся на сервере сектора (Turso) и синхронизируются между устройствами.</p>
        <p>При игре без аккаунта прогресс сохраняется только локально в вашем браузере.</p>
      `
    },
    rules: {
      title: 'Правила игры',
      html: `
        <ul>
          <li>Перемещение по клеткам обновляет состояние сектора и проверяет таймер спавна.</li>
          <li>Лут и мутанты появляются с интервалом — кто первый забрал или зачистил клетку, того трофеи.</li>
          <li>Запрещены автоматические кликеры и подмена локальных данных в общих рейтингах.</li>
          <li>Берегите HP и следите за вместимостью рюкзака.</li>
        </ul>
      `
    }
  };

  const docModal = document.getElementById('doc-modal');
  const docTitle = document.getElementById('doc-title');
  const docBody = document.getElementById('doc-body');

  function openDoc(key) {
    const doc = DOCS[key];
    if (!doc) return;
    docTitle.textContent = doc.title;
    docBody.innerHTML = doc.html;
    docModal.classList.remove('hidden');
  }

  document.querySelectorAll('[data-doc]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      openDoc(el.dataset.doc);
    });
  });

  document.getElementById('btn-close-doc').addEventListener('click', () => {
    docModal.classList.add('hidden');
  });

  docModal.addEventListener('click', (e) => {
    if (e.target === docModal) docModal.classList.add('hidden');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !docModal.classList.contains('hidden')) {
      docModal.classList.add('hidden');
    }
  });

  const authView = document.getElementById('auth-view');
  const profileView = document.getElementById('profile-view');
  const profileInfo = document.getElementById('profile-info');
  const btnEnterGame = document.getElementById('btn-enter-game');
  const btnLogout = document.getElementById('btn-logout');

  let isNavigating = false;

  // ⚠️ Профиль читается с сервера (apiMe + apiGetPlayer), а не из localStorage
  async function renderProfile() {
    const me = await KV7.apiMe();

    // 401/403 — точно не залогинен → показываем лендинг с кнопкой «Войти»
    if (me === null) {
      authView.classList.remove('hidden');
      profileView.classList.add('hidden');
      return;
    }
    // Сетевая ошибка — не показываем форму, но и не редиректим
    if (me === undefined) {
      authView.classList.remove('hidden');
      profileView.classList.add('hidden');
      return;
    }

    // Залогинен — показываем профиль
    authView.classList.add('hidden');
    profileView.classList.remove('hidden');

    const serverPlayer = await KV7.apiGetPlayer();
    if (serverPlayer && typeof serverPlayer === 'object') {
      profileInfo.innerHTML =
        `<div><b>Позывной:</b> <span class="pi-name">${nameSafe(me.displayName)}</span></div>` +
        `<div><b>Фракция:</b> ${nameSafe(serverPlayer.faction || 'Свободные')}</div>` +
        `<div><b>HP:</b> <span class="pi-hp">${Number(serverPlayer.hp) || 0}/${Number(serverPlayer.maxHp) || 0}</span> | <b>Урон:</b> <span class="pi-atk">${Number(serverPlayer.atk) || 0}</span> | <b>Осколки:</b> <span class="pi-money">${Number(serverPlayer.money) || 0} ◈</span></div>`;
    } else {
      profileInfo.innerHTML =
        `<div><b>Позывной:</b> <span class="pi-name">${nameSafe(me.displayName)}</span></div>` +
        `<div>Прогресс ещё не создан — войдите в игру.</div>`;
    }
  }

  btnEnterGame.addEventListener('click', (e) => {
    e.preventDefault();
    if (isNavigating) return;
    isNavigating = true;
    // ⚠️ Не передаём x, y — game.html сам восстановит позицию с сервера
    setTimeout(() => { isNavigating = false; }, 1500);
    window.location.assign('game.html');
  });

  btnLogout.addEventListener('click', async () => {
    await KV7.apiLogout();
    KV7.removeKey(CURRENT_USER_KEY);
    authView.classList.remove('hidden');
    profileView.classList.add('hidden');
  });

  // Синхронизация с другими вкладками
  KV7.onStateChange(() => {
    try { renderProfile(); } catch (_) {}
  });

  // Если уже залогинен на сервере — сразу показываем профиль
  renderProfile();
})();