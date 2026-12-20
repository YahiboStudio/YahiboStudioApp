/* デスクトップ版：タイトルバーと画面の上の帯を一体にする（Matsuko Editor・Scenario Writer・Yahibo Studio で共通）
   - Mac：OS の信号（閉じる・しまう・拡大）は帯の左に重ねて出る（Rust の apps.rs）。帯の左をあける
   - Windows・Linux：OS の枠はない。帯の右に「最小化・最大化・閉じる」を出す。
     見た目はテーマ（html の data-skin）に合わせる。テーマ「ガラス」では、macOS と同じく左に丸い信号を出す
   - 帯のボタン・入力欄でないところをドラッグするとウインドウが動き、ダブルクリックで最大化する
   ブラウザ版では何もしない。使い方：MTB.init(帯の要素) を、帯を描き直すたびに呼ぶ（何度呼んでもよい） */
(function () {
  var T = window.__TAURI_INTERNALS__;
  var ua = navigator.userAgent || '';
  var OS = /Mac OS X|Macintosh/.test(ua) ? 'mac' : /Windows/.test(ua) ? 'win' : 'linux';
  function label() { try { return T.metadata.currentWindow.label; } catch (e) { return 'main'; } }
  function win(cmd) { return T.invoke('plugin:window|' + cmd, { label: label() }); }
  var ICON = {
    min: '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M0 5.5h10" stroke="currentColor" stroke-width="1"/></svg>',
    max: '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><rect x=".5" y=".5" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
    res: '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2.5 2.5V.5h7v7h-2" fill="none" stroke="currentColor" stroke-width="1"/><rect x=".5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
    close: '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M.5 .5l9 9M9.5 .5l-9 9" stroke="currentColor" stroke-width="1.1"/></svg>'
  };
  /* テーマ「ガラス」の信号の中の印（macOS と同じ形） */
  var GLY = {
    close: '<svg class="mtb-g" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.4 3.4l5.2 5.2M8.6 3.4l-5.2 5.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
    min: '<svg class="mtb-g" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.8 6h6.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
    max: '<svg class="mtb-g" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.2 8.8V4.4l4.4 4.4zM8.8 3.2v4.4L4.4 3.2z" fill="currentColor"/></svg>',
    res: '<svg class="mtb-g" viewBox="0 0 12 12" aria-hidden="true"><path d="M5.6 5.6H1.9l3.7 3.7zM6.4 6.4h3.7L6.4 2.7z" fill="currentColor"/></svg>'
  };
  var CSS = '.mtb-mac{padding-left:calc(84px / var(--mtbz,1))!important}.mtb-mac.mtb-fs{padding-left:20px!important}' +
    '.mtb-ctl{display:flex;align-self:stretch;margin-left:8px;flex:none}' +
    '.mtb-ctl button{width:calc(46px / var(--mtbz,1));height:100%;padding:0;border:0;border-radius:0;background:none;color:inherit;display:flex;align-items:center;justify-content:center;cursor:default}.mtb-ctl svg{width:calc(10px / var(--mtbz,1));height:calc(10px / var(--mtbz,1))}' +
    '.mtb-ctl button:hover{background:rgba(128,128,128,.22)}.mtb-ctl button.mtb-x:hover{background:#c42b1c;color:#fff}' +
    '.mtb-bar{-webkit-user-select:none;user-select:none}.mtb-has{padding-right:0!important;flex-wrap:nowrap!important}' +
    /* テーマ（Matsuko Editor の環境設定。html の data-skin）に合わせた見た目。Windows・Linux だけ（Mac は OS の信号） */
    /* ガラス：macOS と同じく左に、閉じる・最小化・最大化の丸い信号。帯に乗せると 3 つとも印が出る（ふわっと）。押すと暗く、ウインドウが選ばれていないときは灰色 */
    '.mtb-g{display:none}' +
    ':root[data-skin="mac"] .mtb-has{padding-right:20px!important}' +
    ':root[data-skin="mac"] .mtb-ctl{order:-1;margin:0 calc(10px / var(--mtbz,1)) 0 calc(8px / var(--mtbz,1))!important;align-self:center;gap:calc(9px / var(--mtbz,1));padding:6px 0}' +
    ':root[data-skin="mac"] .mtb-ctl button{position:relative;width:calc(14px / var(--mtbz,1));height:calc(14px / var(--mtbz,1));border-radius:50%;box-shadow:inset 0 0 0 .5px rgba(0,0,0,.14);transition:filter .12s,background-color .2s}' +
    ':root[data-skin="mac"] .mtb-ctl button>svg:not(.mtb-g){display:none}' +
    ':root[data-skin="mac"] .mtb-ctl .mtb-g{display:block;width:calc(12px / var(--mtbz,1));height:calc(12px / var(--mtbz,1));opacity:0;transition:opacity .12s ease-out}' +
    ':root[data-skin="mac"] .mtb-ctl:hover .mtb-g,:root[data-skin="mac"] .mtb-ctl:has(:focus-visible) .mtb-g{opacity:1}' +
    ':root[data-skin="mac"] .mtb-ctl [data-mtb="close"],:root[data-skin="mac"] .mtb-ctl [data-mtb="close"]:hover{order:0;background:var(--ac,#595959);color:#fff}' +
    ':root[data-skin="mac"] .mtb-ctl [data-mtb="min"],:root[data-skin="mac"] .mtb-ctl [data-mtb="min"]:hover{order:1;background:var(--ac,#595959);color:#fff}' +
    ':root[data-skin="mac"] .mtb-ctl [data-mtb="max"],:root[data-skin="mac"] .mtb-ctl [data-mtb="max"]:hover{order:2;background:var(--ac,#595959);color:#fff}' +
    ':root[data-skin="mac"] .mtb-ctl button:active{filter:brightness(.82)}' +
    ':root[data-skin="mac"] .mtb-ctl button:focus-visible{outline:2px solid var(--ac,#007aff);outline-offset:2px}' +
    ':root[data-skin="mac"] .mtb-blur .mtb-ctl:not(:hover) button{background:#dcdcdc;box-shadow:inset 0 0 0 .5px rgba(0,0,0,.12)}' +
    ':root[data-skin="mac"][data-theme="dark"] .mtb-blur .mtb-ctl:not(:hover) button{background:#4a4a4a;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.08)}' +
    '@media (prefers-reduced-motion:reduce){:root[data-skin="mac"] .mtb-ctl .mtb-g,:root[data-skin="mac"] .mtb-ctl button{transition:none}}' +
    /* レトロ：98.css のタイトルバーのボタン（16×14 の絵と印）を、ちょうど 2 倍にして並べる（閉じるだけ少し離す）。印は 98.css の絵そのもの */
    ':root[data-skin="win95"] .mtb-ctl{align-self:center;gap:0;margin:0 calc(4px / var(--mtbz,1)) 0 8px!important}' +
    ':root[data-skin="win95"] .mtb-ctl button{width:calc(16px / var(--mtbz,1));height:calc(14px / var(--mtbz,1));min-width:0;padding:0;flex:none;background-color:silver;background-repeat:no-repeat;image-rendering:pixelated;color:#000;box-shadow:inset -1px -1px #0a0a0a,inset 1px 1px #fff,inset -2px -2px grey,inset 2px 2px #dfdfdf}' +
    ':root[data-skin="win95"] .mtb-ctl button>svg{display:none}' +
    ':root[data-skin="win95"] .mtb-ctl button:active{box-shadow:inset -1px -1px #fff,inset 1px 1px #0a0a0a,inset -2px -2px #dfdfdf,inset 2px 2px grey}' +
    ':root[data-skin="win95"] .mtb-ctl button:hover,:root[data-skin="win95"] .mtb-ctl button.mtb-x:hover{background-color:silver;color:#000}' +
    ':root[data-skin="win95"] .mtb-ctl [data-mtb="min"]{background-image:url("data:image/svg+xml;charset=utf-8,%3Csvg width=%276%27 height=%272%27 fill=%27none%27 xmlns=%27http://www.w3.org/2000/svg%27%3E%3Cpath fill=%27%23000%27 d=%27M0 0h6v2H0z%27/%3E%3C/svg%3E");background-size:calc(6px / var(--mtbz,1)) calc(2px / var(--mtbz,1));background-position:left calc(4px / var(--mtbz,1)) bottom calc(3px / var(--mtbz,1))}' +
    ':root[data-skin="win95"] .mtb-ctl [data-mtb="max"]{background-image:url("data:image/svg+xml;charset=utf-8,%3Csvg width=%279%27 height=%279%27 fill=%27none%27 xmlns=%27http://www.w3.org/2000/svg%27%3E%3Cpath fill-rule=%27evenodd%27 clip-rule=%27evenodd%27 d=%27M9 0H0v9h9V0zM8 2H1v6h7V2z%27 fill=%27%23000%27/%3E%3C/svg%3E");background-size:calc(9px / var(--mtbz,1)) calc(9px / var(--mtbz,1));background-position:left calc(3px / var(--mtbz,1)) top calc(2px / var(--mtbz,1))}' +
    ':root[data-skin="win95"] .mtb-ctl [data-mtb="max"].mtb-r{background-image:url("data:image/svg+xml;charset=utf-8,%3Csvg width=%278%27 height=%279%27 fill=%27none%27 xmlns=%27http://www.w3.org/2000/svg%27%3E%3Cpath fill=%27%23000%27 d=%27M2 0h6v2H2zM7 2h1v4H7zM2 2h1v1H2zM6 5h1v1H6zM0 3h6v2H0zM5 5h1v4H5zM0 5h1v4H0zM1 8h4v1H1z%27/%3E%3C/svg%3E");background-size:calc(8px / var(--mtbz,1)) calc(9px / var(--mtbz,1))}' +
    ':root[data-skin="win95"] .mtb-ctl [data-mtb="close"]{margin-left:calc(2px / var(--mtbz,1));background-image:url("data:image/svg+xml;charset=utf-8,%3Csvg width=%278%27 height=%277%27 fill=%27none%27 xmlns=%27http://www.w3.org/2000/svg%27%3E%3Cpath fill-rule=%27evenodd%27 clip-rule=%27evenodd%27 d=%27M0 0h2v1h1v1h2V1h1V0h2v1H7v1H6v1H5v1h1v1h1v1h1v1H6V6H5V5H3v1H2v1H0V6h1V5h1V4h1V3H2V2H1V1H0V0z%27 fill=%27%23000%27/%3E%3C/svg%3E");background-size:calc(8px / var(--mtbz,1)) calc(7px / var(--mtbz,1));background-position:left calc(4px / var(--mtbz,1)) top calc(3px / var(--mtbz,1))}' +
    ':root[data-skin="win95"] .mtb-ctl button:focus-visible{outline:1px dotted #000;outline-offset:-4px}' +
    /* モダン：Spectrum のように、角の丸いボタンを少し内側に（閉じるは赤） */
    ':root[data-skin="adobe"] .mtb-ctl{align-self:center;gap:4px;margin:0 8px 0 8px!important}' +
    ':root[data-skin="adobe"] .mtb-ctl button{width:calc(32px / var(--mtbz,1));height:calc(28px / var(--mtbz,1));border-radius:calc(8px / var(--mtbz,1))}' +
    ':root[data-skin="adobe"] .mtb-ctl button:hover{background:var(--bg3,rgba(128,128,128,.22))}:root[data-skin="adobe"] .mtb-ctl button.mtb-x:hover{background:#d31510;color:#fff}' +
    /* ハイコントラスト：白い線で囲み、上に乗せたら黄色 */
    ':root[data-skin="hc"] .mtb-ctl button:hover{background:#ff0;color:#000}:root[data-skin="hc"] .mtb-ctl button.mtb-x:hover{background:#ff0;color:#000}' +
    ':root[data-skin="hc"] .mtb-ctl button:focus-visible{outline:2px solid #0ff;outline-offset:-2px}';
  var maxed = false, bars = [], fs = false;
  function sync() {
    win('is_maximized').then(function (m) { maxed = !!m; bars.forEach(paint); }).catch(function () {});
    if (OS === 'mac') win('is_fullscreen').then(function (f) { fs = !!f; bars.forEach(function (b) { b.classList.toggle('mtb-fs', fs); }); }).catch(function () {});
  }
  function paint(bar) {
    var b = bar.querySelector('.mtb-ctl [data-mtb="max"]');
    if (!b) return;
    var t = maxed ? '元のサイズに戻す' : '最大化';
    b.innerHTML = (maxed ? ICON.res : ICON.max) + (maxed ? GLY.res : GLY.max); b.title = t; b.setAttribute('aria-label', t);
  }
  function btn(k, t, cls) { return '<button type="button" data-mtb="' + k + '"' + (cls ? ' class="' + cls + '"' : '') + ' title="' + t + '" aria-label="' + t + '">' + ICON[k] + GLY[k] + '</button>'; }
  /* ボタン・入力欄・リンクなど、押して使うもの（ここからはドラッグしない） */
  var LIVE = 'button,a,input,select,textarea,label,[role=button],[role=menuitem],[contenteditable=true],[data-nodrag],.mtb-ctl';
  function init(bar) {
    if (!T || !bar) return;
    if (!init.css) { var st = document.createElement('style'); var nc = document.querySelector('style[nonce],script[nonce]'); if (nc && nc.nonce) st.nonce = nc.nonce; st.textContent = CSS; document.head.appendChild(st); init.css = 1; addEventListener('resize', function () { clearTimeout(init.t); init.t = setTimeout(sync, 120); }); }
    bar.classList.add('mtb-bar');
    if (OS === 'mac') { bar.classList.add('mtb-mac'); bar.classList.toggle('mtb-fs', fs); }
    else if (!bar.querySelector('.mtb-ctl')) {
      var c = document.createElement('span'); c.className = 'mtb-ctl';
      c.innerHTML = btn('min', '最小化') + btn('max', '最大化') + btn('close', '閉じる', 'mtb-x');
      var cs = getComputedStyle(bar);
      c.style.margin = '-' + cs.paddingTop + ' 0 -' + cs.paddingBottom + ' 8px';
      bar.classList.add('mtb-has'); bar.appendChild(c); paint(bar);
    }
    if (bars.indexOf(bar) < 0) {
      bars = bars.filter(function (b) { return b.isConnected; });
      bars.push(bar);
      bar.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-mtb]'); if (!b) return;
        var k = b.getAttribute('data-mtb');
        if (k === 'min') win('minimize'); else if (k === 'max') win('toggle_maximize').then(sync); else win('close');
      });
      bar.addEventListener('mousedown', function (e) {
        if (e.button !== 0 || (e.target.closest && e.target.closest(LIVE))) return;
        e.preventDefault();
        if (e.detail === 2) win('toggle_maximize').then(sync); else win('start_dragging');
      });
      sync();
    }
    bar.classList.toggle('mtb-blur', !document.hasFocus());
    if (!init.focus) { init.focus = 1; var fo = function () { var f = document.hasFocus(); bars.forEach(function (b) { b.classList.toggle('mtb-blur', !f); }); }; addEventListener('focus', fo); addEventListener('blur', fo); }
  }
  /* WebView の表示倍率（Matsuko Editor の ui/fit.ts）：OS の信号の幅とボタンの大きさを、倍率によらず同じにする */
  function zoom(z) { document.documentElement.style.setProperty('--mtbz', String(z || 1)); }
  window.MTB = { init: init, zoom: zoom, os: OS, on: !!T };
})();
