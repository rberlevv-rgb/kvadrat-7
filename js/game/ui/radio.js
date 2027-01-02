(function () {
  'use strict';

  if (typeof KV7 === 'undefined') {
    console.error('radio.js: KV7 не загружен');
    return;
  }

  const RADIO_KEY = KV7.KEYS.RADIO;
  const readJson = KV7.readJson;
  const writeJson = KV7.writeJson;
  const nameSafe = KV7.escapeHtml;

  const DEFAULT_RADIO = [{ author: 'Пост-3', text: 'Сектор КВАДРАТ-7 открыт. Берегите Осколки.' }];

  function pushRadio(author, text) {
    const list = readJson(RADIO_KEY, DEFAULT_RADIO);
    list.push({ author, text });
    writeJson(RADIO_KEY, list.slice(-30));
  }

  let lastRadioSignature = '';
  function renderRadio() {
    const list = readJson(RADIO_KEY, DEFAULT_RADIO);
    const sig = list.map((e) => `${e.author}\u0000${e.text}`).join('\u0001');
    if (sig === lastRadioSignature) return;
    lastRadioSignature = sig;
    const box = document.getElementById('radio-log');
    if (!box) return;
    box.innerHTML = '';
    list.forEach((entry) => {
      const line = document.createElement('div');
      line.className = 'radio-line';
      const iconHtml = window.kv7Icon ? window.kv7Icon('radio', entry.author, '', 'sm') : '';
      line.innerHTML = iconHtml + '<b>' + nameSafe(entry.author) + ':</b> ' + nameSafe(entry.text);
      box.appendChild(line);
    });
    box.scrollTop = box.scrollHeight;
  }

  KV7.ui = KV7.ui || {};
  KV7.ui.radio = { pushRadio, renderRadio };
})();