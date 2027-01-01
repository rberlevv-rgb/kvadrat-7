(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    document.body.innerHTML = '<p style="padding:20px;color:#f3a6a2;font-family:sans-serif;">Ошибка: common.js не загружен.</p>';
    throw new Error('KV7 missing');
  }

  const settings = KV7.loadSettings();

  const setSound = document.getElementById('set-sound');
  const setVibration = document.getElementById('set-vibration');
  const setDust = document.getElementById('set-dust');
  const setCoords = document.getElementById('set-coords');
  const setAutoCenter = document.getElementById('set-autocenter');
  const msg = document.getElementById('msg');

  setSound.checked = settings.sound;
  setVibration.checked = settings.vibration;
  setDust.checked = settings.dust;
  setCoords.checked = settings.showCoords;
  setAutoCenter.checked = settings.autoCenter;

  function persist() {
    KV7.saveSettings({
      sound: setSound.checked,
      vibration: setVibration.checked,
      dust: setDust.checked,
      showCoords: setCoords.checked,
      autoCenter: setAutoCenter.checked
    });
    KV7.broadcastStateChange('settings');
    showMsg('Сохранено', 'ok');
  }

  let msgTimer = null;
  function showMsg(text, kind) {
    msg.textContent = text;
    msg.className = 'msg' + (kind ? ' ' + kind : '');
    if (msgTimer) clearTimeout(msgTimer);
    msgTimer = setTimeout(() => {
      msg.textContent = '';
      msg.className = 'msg';
    }, 1500);
  }

  [setSound, setVibration, setDust, setCoords, setAutoCenter].forEach((el) => {
    el.addEventListener('change', persist);
  });

  document.getElementById('btn-reset').addEventListener('click', () => {
    if (!confirm('Сбросить локальный прогресс? Аккаунт на сервере останется.')) return;
    try {
      KV7.removeKey(KV7.KEYS.USERS);
      KV7.removeKey(KV7.KEYS.GUEST);
      KV7.removeKey(KV7.KEYS.CELLS);
      KV7.removeKey(KV7.KEYS.RADIO);
      KV7.removeKey(KV7.KEYS.FLASH);
      KV7.removeKey(KV7.KEYS.FLASH_SEEN);
      KV7.removeKey(KV7.KEYS.SCROLL);
      KV7.removeKey(KV7.KEYS.SETTINGS);
    } catch (_) {}
    showMsg('Локальный прогресс сброшен', 'ok');
    setTimeout(() => { window.location.reload(); }, 700);
  });

  (async () => {
    try {
      const me = await KV7.apiMe();
      if (me && me.displayName) {
        document.getElementById('user-badge').textContent = me.displayName;
      }
    } catch (_) {}
  })();
})();