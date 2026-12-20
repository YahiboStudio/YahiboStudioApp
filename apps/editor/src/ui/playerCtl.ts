// @ts-nocheck
/* 素材の再生の操作部（再生・一時停止、時間、シーク、音量）。ブラウザの標準の操作部の代わりに、テーマの色・形で表示する。
   デスクトップ版の再生ウィンドウ（public/player.html）にも同じ形の操作部がある */
export const PC_IC = {
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.8v10.4L13 8z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor"/></svg>',
  vol: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6h2.5L8.5 3v10L5 10H2.5z" fill="currentColor"/><path d="M10.5 5.5a3.5 3.5 0 010 5M12.2 3.8a6 6 0 010 8.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6h2.5L8.5 3v10L5 10H2.5z" fill="currentColor"/><path d="M10.5 6l4 4M14.5 6l-4 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
};
function fmt(s) { if (!isFinite(s)) s = 0; s = Math.max(0, Math.floor(s)); var m = Math.floor(s / 60), x = s % 60; return m + ':' + (x < 10 ? '0' : '') + x; }
/** 操作部の HTML */
export function playerCtlHtml() {
  return '<div class="mpc"><button class="ib mpcp" aria-label="再生" title="再生（Space）">' + PC_IC.play + '</button>' +
    '<span class="mpct">0:00</span><input class="mpcs" type="range" min="0" max="1000" value="0" step="1" aria-label="再生位置"><span class="mpct mpcd">0:00</span>' +
    '<button class="ib mpcm" aria-label="消音" title="消音">' + PC_IC.vol + '</button><input class="mpcv" type="range" min="0" max="100" value="100" aria-label="音量"></div>';
}
/** 操作部を media（video・audio）につなぐ */
export function bindPlayerCtl(root, el) {
  var q = function (s) { return root.querySelector(s); }, pb = q('.mpcp'), sk = q('.mpcs'), tc = q('.mpct'), td = q('.mpcd'), mb = q('.mpcm'), vb = q('.mpcv'), drag = false;
  var fill = function (r) { r.style.setProperty('--pcf', (r.value - r.min) / (r.max - r.min) * 100 + '%'); };
  var upd = function () {
    var d = el.duration || 0;
    pb.innerHTML = el.paused ? PC_IC.play : PC_IC.pause; pb.setAttribute('aria-label', el.paused ? '再生' : '一時停止'); pb.title = (el.paused ? '再生' : '一時停止') + '（Space）';
    tc.textContent = fmt(el.currentTime); td.textContent = fmt(d);
    if (!drag) sk.value = d ? Math.round(el.currentTime / d * 1000) : 0; fill(sk);
    mb.innerHTML = el.muted || el.volume === 0 ? PC_IC.mute : PC_IC.vol; vb.value = el.muted ? 0 : Math.round(el.volume * 100); fill(vb);
  };
  ['play', 'pause', 'timeupdate', 'durationchange', 'loadedmetadata', 'volumechange', 'ended', 'seeked'].forEach(function (ev) { el.addEventListener(ev, upd); });
  pb.addEventListener('click', function () { if (el.paused) el.play().catch(function () {}); else el.pause(); });
  sk.addEventListener('input', function () { drag = true; if (el.duration) el.currentTime = sk.value / 1000 * el.duration; fill(sk); tc.textContent = fmt(el.currentTime); });
  sk.addEventListener('change', function () { drag = false; });
  mb.addEventListener('click', function () { el.muted = !el.muted; });
  vb.addEventListener('input', function () { el.volume = vb.value / 100; el.muted = +vb.value === 0; });
  if (el.tagName === 'VIDEO') el.addEventListener('click', function () { if (el.paused) el.play().catch(function () {}); else el.pause(); });
  upd();
}
