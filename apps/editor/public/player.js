/* デスクトップ版の素材の再生ウィンドウ（Rust の player.rs が開く）。
   window.playerLoad({ url, name, audio }) で素材を読み込む。スペースで再生／一時停止、Esc で閉じる */
(function () {
  var cur = null;
  function el() { return document.body.classList.contains('aud') ? document.getElementById('au') : document.getElementById('v'); }
  window.playerLoad = function (o) {
    if (!o || !o.url) return;
    ['v', 'au'].forEach(function (id) { var m = document.getElementById(id); m.pause(); m.removeAttribute('src'); m.load(); });
    document.body.classList.toggle('aud', !!o.audio);
    document.getElementById('n').textContent = '♪ ' + (o.name || '');
    document.title = o.name || '再生';
    cur = el(); cur.src = o.url; cur.play().catch(function () {});
  };
  window.playerToggle = function () { var m = el(); if (!m) return; if (m.paused) m.play().catch(function () {}); else m.pause(); };
  addEventListener('keydown', function (e) {
    if (e.key === ' ') { e.preventDefault(); window.playerToggle(); }
    else if (e.key === 'Escape') {
      e.preventDefault();
      var t = window.__TAURI_INTERNALS__;
      if (t) t.invoke('plugin:window|close', { label: 'player' }).catch(function () {});
    }
  });
  if (window.__PLAYER) window.playerLoad(window.__PLAYER);
})();

/* 操作部（再生・一時停止、時間、シーク、音量）とテーマ。画面側の src/ui/playerCtl.ts と同じ形 */
(function () {
  var r = document.documentElement, ls = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
  function theme() { var t = ls('mtheme') || 'system'; if (t === 'system') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; r.dataset.theme = t; r.dataset.skin = ls('mskin') || 'default'; }
  theme(); addEventListener('storage', theme); addEventListener('focus', theme);
  var IC = {
    play: '<svg viewBox="0 0 16 16"><path d="M4.5 2.8v10.4L13 8z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 16 16"><path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor"/></svg>',
    vol: '<svg viewBox="0 0 16 16"><path d="M2.5 6h2.5L8.5 3v10L5 10H2.5z" fill="currentColor"/><path d="M10.5 5.5a3.5 3.5 0 010 5M12.2 3.8a6 6 0 010 8.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    mute: '<svg viewBox="0 0 16 16"><path d="M2.5 6h2.5L8.5 3v10L5 10H2.5z" fill="currentColor"/><path d="M10.5 6l4 4M14.5 6l-4 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'
  };
  var q = function (s) { return document.querySelector(s); }, pb = q('.mpcp'), sk = q('.mpcs'), tc = q('.mpct'), td = q('.mpcd'), mb = q('.mpcm'), vb = q('.mpcv'), drag = false;
  function el() { return document.body.classList.contains('aud') ? q('#au') : q('#v'); }
  function fmt(s) { if (!isFinite(s)) s = 0; s = Math.max(0, Math.floor(s)); var m = Math.floor(s / 60), x = s % 60; return m + ':' + (x < 10 ? '0' : '') + x; }
  function fill(x) { x.style.setProperty('--pcf', (x.value - x.min) / (x.max - x.min) * 100 + '%'); }
  function upd() {
    var m = el(), d = m.duration || 0;
    pb.innerHTML = m.paused ? IC.play : IC.pause; pb.setAttribute('aria-label', m.paused ? '再生' : '一時停止'); pb.title = (m.paused ? '再生' : '一時停止') + '（Space）';
    tc.textContent = fmt(m.currentTime); td.textContent = fmt(d);
    if (!drag) sk.value = d ? Math.round(m.currentTime / d * 1000) : 0; fill(sk);
    mb.innerHTML = m.muted || m.volume === 0 ? IC.mute : IC.vol; vb.value = m.muted ? 0 : Math.round(m.volume * 100); fill(vb);
  }
  ['v', 'au'].forEach(function (id) { var m = q('#' + id); ['play', 'pause', 'timeupdate', 'durationchange', 'loadedmetadata', 'volumechange', 'ended', 'emptied', 'seeked'].forEach(function (ev) { m.addEventListener(ev, upd); }); });
  q('#v').addEventListener('click', function () { window.playerToggle(); });
  pb.addEventListener('click', function () { window.playerToggle(); });
  sk.addEventListener('input', function () { var m = el(); drag = true; if (m.duration) m.currentTime = sk.value / 1000 * m.duration; fill(sk); tc.textContent = fmt(m.currentTime); });
  sk.addEventListener('change', function () { drag = false; });
  mb.addEventListener('click', function () { var m = el(); m.muted = !m.muted; });
  vb.addEventListener('input', function () { var m = el(); m.volume = vb.value / 100; m.muted = +vb.value === 0; });
  upd();
})();
