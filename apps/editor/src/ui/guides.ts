// @ts-nocheck
/* ================================================================
   プレビューの補助線（編集・エフェクトのページ）：セーフエリア・中央の十字・三分割・グリッド・切り抜きの枠・定規・自由なガイド。
   見るためだけのもので、書き出しには入らない。表示の設定はこの端末に、自由なガイドの位置はプロジェクト（settings.guides、％）に保存する。
   表示している線には、プレビューでのドラッグが吸い付く（Ctrl・⌘ を押している間は吸い付かない）
   ================================================================ */
import { P } from './project';
import { S } from './state';
import { A, ic } from './util';
import { AFTER, contentBox, redrawProg } from './engine';
import { seqWH } from './projectSettings';
import { saveP } from './store';
import { openCx, toast } from './menus';
import { niceStep } from '../core/kfEdit';

var KEY = 'matsuko.guides', O = { snap: 1, n: 8, mask: '' }, HOT = null;
try { Object.assign(O, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
function keep() { try { localStorage.setItem(KEY, JSON.stringify(O)); } catch (e) {} redrawProg(); }
function lines() { var g = (P.settings || {}).guides || {}; return { x: (Array.isArray(g.x) ? g.x : []).filter(isFinite), y: (Array.isArray(g.y) ? g.y : []).filter(isFinite) }; }
function setLines(g) { var s = P.settings = Object.assign({}, P.settings || {}); if (g.x.length || g.y.length) s.guides = g; else delete s.guides; }
function onPage() { return (S.page === 'edit' || S.page === 'fx') && !document.documentElement.classList.contains('phone'); }
function any() { return !!(O.safe || O.cross || O.third || O.grid || O.mask || O.line); }

/* ---------- メニュー ---------- */
export function guideBtn() { return '<button class="ib gdb' + (any() || O.rule ? ' on' : '') + '" aria-label="ガイドとグリッド" title="ガイドとグリッド"' + A('gdMenu') + '>' + ic('guide', 16) + '</button>'; }
function items() {
  var t = function (l, k) { return [l, 'gdTog@' + k, '', !!O[k]]; }, L = lines(), none = !L.x.length && !L.y.length;
  return [{ h: '表示' }, t('セーフエリア', 'safe'), t('中央の十字', 'cross'), t('三分割', 'third'), t('グリッド', 'grid'), t('定規', 'rule'), t('ガイド', 'line')]
    .concat([{ h: 'グリッドの分割' }], [4, 8, 16].map(function (n) { return [n + ' 分割', 'gdN@' + n, '', +O.n === n]; }), [{ h: '切り抜きの枠' }], [['なし', ''], ['縦長 9:16', '9:16'], ['正方形 1:1', '1:1'], ['標準 4:3', '4:3'], ['シネマ 2.39:1', '2.39:1']].map(function (m) { return [m[0], 'gdMask@' + m[1], '', O.mask === m[1]]; }),
      ['-', t('スナップ', 'snap'), t('ガイドをロック', 'lock'), ['ガイドを数値で追加…', 'gdAdd'], ['ガイドをすべて削除', 'gdClr', '', '', none]]);
}
export var GD_ACT = {
  gdMenu: function () { var b = document.querySelector('.gdb'); if (!b) return; var r = b.getBoundingClientRect(); setTimeout(function () { openCx(r.left, r.bottom + 2, items()); }, 0); },
  gdTog: function (k) { O[k] = O[k] ? 0 : 1; if (k === 'rule' && O.rule) O.line = 1; keep(); sync(); },
  gdN: function (n) { O.n = +n; O.grid = 1; keep(); sync(); }, gdMask: function (m) { O.mask = m; keep(); sync(); },
  gdClr: function () { setLines({ x: [], y: [] }); saveP(); redrawProg(); },
  gdAdd: function () {
    import('./myTemplates').then(function (m) { m.nameDlg('ガイドを数値で追加（例：x960 y540、単位は px）', '', '追加', function (s) {
      var wh = seqWH(), g = lines(), n = 0; s.replace(/([xy])\s*(-?[\d.]+)\s*(%?)/gi, function (_, a, v, pc) { var k = a.toLowerCase(), f = pc ? +v : +v / wh[k === 'x' ? 0 : 1] * 100; if (f >= 0 && f <= 100) { g[k].push(+f.toFixed(4)); n++; } return ''; });
      if (!n) return toast('x または y のあとに、画面の中の位置を入力してください'); setLines(g); O.line = 1; saveP(); keep(); sync();
    }); });
  },
};
function sync() { var b = document.querySelector('.gdb'); if (b) b.classList.toggle('on', any() || !!O.rule); }

/* ---------- 描く ---------- */
function maskBox() { var m = O.mask.split(':'), r = +m[0] / +m[1], wh = seqWH(), ar = wh[0] / wh[1]; return r < ar ? [(1 - r / ar) / 2, 0, r / ar, 1] : [0, (1 - ar / r) / 2, 1, ar / r]; }
function paint() {
  rulers(); if (!onPage() || !any() && !HOT) return;
  [].forEach.call(document.querySelectorAll('canvas[data-progtop]'), function (o) {
    var x = o.getContext('2d'), W = o.width, H = o.height, base = o.previousElementSibling, k = W / Math.max(1, (base || o).getBoundingClientRect().width * (base ? contentBox(base)[2] / Math.max(1, base.offsetWidth) : 1)), i;
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    var seg = function (L, c, w) { [['rgba(0,0,0,.45)', w + 1.4], [c, w]].forEach(function (s) { x.beginPath(); L.forEach(function (q) { x.moveTo(q[0] * W, q[1] * H); x.lineTo(q[2] * W, q[3] * H); }); x.strokeStyle = s[0]; x.lineWidth = s[1] * k; x.stroke(); }); };
    var box = function (b) { return [[b[0], b[1], b[0] + b[2], b[1]], [b[0] + b[2], b[1], b[0] + b[2], b[1] + b[3]], [b[0] + b[2], b[1] + b[3], b[0], b[1] + b[3]], [b[0], b[1] + b[3], b[0], b[1]]]; };
    if (O.mask) { var b = maskBox(); x.fillStyle = 'rgba(0,0,0,.55)'; x.beginPath(); x.rect(0, 0, W, H); x.rect(b[0] * W, b[1] * H, b[2] * W, b[3] * H); x.fill('evenodd'); seg(box(b), 'rgba(255,255,255,.8)', 1); }
    if (O.grid) { var n = +O.n || 8, G = [], ny = Math.max(1, Math.round(n * H / W)); for (i = 1; i < n; i++) G.push([i / n, 0, i / n, 1]); for (i = 1; i < ny; i++) G.push([0, i / ny, 1, i / ny]); x.globalAlpha = 0.4; seg(G, '#fff', 0.8); x.globalAlpha = 1; }
    if (O.third) seg([[1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 2 / 3, 1], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 2 / 3]], 'rgba(255,255,255,.75)', 1);
    /* アクション 90%・タイトル 80% */
    if (O.safe) { seg(box([0.05, 0.05, 0.9, 0.9]).concat(box([0.1, 0.1, 0.8, 0.8])), 'rgba(255,255,255,.85)', 1); }
    if (O.cross) { var a = 0.03, ay = a * W / H; seg([[0.5 - a, 0.5, 0.5 + a, 0.5], [0.5, 0.5 - ay, 0.5, 0.5 + ay], [0.5, 0, 0.5, ay], [0.5, 1 - ay, 0.5, 1], [0, 0.5, a, 0.5], [1 - a, 0.5, 1, 0.5]], '#fff', 1); }
    if (O.line) { var g = lines(); seg(g.x.map(function (v) { return [v / 100, 0, v / 100, 1]; }).concat(g.y.map(function (v) { return [0, v / 100, 1, v / 100]; })), '#29c5ff', 1); }
    if (HOT) seg((HOT.x != null ? [[HOT.x, 0, HOT.x, 1]] : []).concat(HOT.y != null ? [[0, HOT.y, 1, HOT.y]] : []), '#ff4fb0', 1.4);
    x.restore();
  });
}
/* 絵の映っている範囲（画面の px） */
function area(mon) { var cv = mon.querySelector('canvas[data-prog]'); if (!cv) return null; var b = contentBox(cv), r = cv.getBoundingClientRect(), k = r.width / Math.max(1, cv.offsetWidth); return { l: r.left + (b[0] - cv.offsetLeft) * k, t: r.top + (b[1] - cv.offsetTop) * k, w: b[2] * k, h: b[3] * k }; }
function rulers() {
  [].forEach.call(document.querySelectorAll('.mon'), function (m) {
    var on = onPage() && O.rule && m.querySelector('canvas[data-prog]'), T = m.querySelector('.grt'), L = m.querySelector('.grl');
    if (!on) { if (T) { T.remove(); L.remove(); } return; }
    if (!T) { T = document.createElement('canvas'); T.className = 'grt'; L = document.createElement('canvas'); L.className = 'grl'; T.title = L.title = 'ドラッグでガイドを追加'; m.appendChild(T); m.appendChild(L); }
    var a = area(m), mr = m.getBoundingClientRect(), z = mr.width / Math.max(1, m.offsetWidth), d = (window.devicePixelRatio || 1) * z, wh = seqWH(), cs = getComputedStyle(m), fg = cs.getPropertyValue('--tx2') || '#888', bg = cs.getPropertyValue('--bg2') || '#222';
    [[T, 0], [L, 1]].forEach(function (q) {
      var c = q[0], v = q[1], len = v ? m.offsetHeight : m.offsetWidth, w = Math.round((v ? 16 : len) * d), hh = Math.round((v ? len : 16) * d); if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
      var sig = [a.l - mr.left, a.t - mr.top, a.w, fg, w, hh, wh].join(); if (c._s === sig) return; c._s = sig;
      var x = c.getContext('2d'), px = (v ? a.h : a.w) / z / wh[v], o = (v ? a.t - mr.top : a.l - mr.left) / z, st = niceStep(len / px, len / 60), sub = st / 5; x.setTransform(d, 0, 0, d, 0, 0); x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); x.strokeStyle = x.fillStyle = fg; x.lineWidth = 1 / d; x.font = '8px sans-serif'; x.textBaseline = 'top'; x.beginPath();
      for (var i = Math.ceil(-o / px / sub), e = (len - o) / px / sub, n = 0; i <= e && n < 2000; i++, n++) { var at = o + i * sub * px, big = i % 5 === 0; if (v) { x.moveTo(16, at); x.lineTo(big ? 0 : 11, at); } else { x.moveTo(at, 16); x.lineTo(at, big ? 0 : 11); } if (big) { x.save(); if (v) { x.translate(1, at - 2); x.rotate(-Math.PI / 2); x.fillText(String(+(i * sub).toFixed(3)), 0, 0); } else x.fillText(String(+(i * sub).toFixed(3)), at + 2, 1); x.restore(); } }
      x.stroke();
    });
  });
}

/* ---------- ガイドの追加・移動（画面の外へ出すと削除） ---------- */
function near(a, e) { if (!O.line || O.lock) return null; var g = lines(), b = null, d = 5; ['x', 'y'].forEach(function (k) { g[k].forEach(function (v, i) { var q = k === 'x' ? Math.abs(a.l + a.w * v / 100 - e.clientX) : Math.abs(a.t + a.h * v / 100 - e.clientY); if (q < d) { d = q; b = { k: k, i: i }; } }); }); return b; }
function inside(a, e) { return e.clientX >= a.l - 2 && e.clientX <= a.l + a.w + 2 && e.clientY >= a.t - 2 && e.clientY <= a.t + a.h + 2; }
function onDown(e) {
  if (!onPage() || e.button !== 0 || !e.target.closest) return; var m = e.target.closest('.mon'); if (!m || !(O.rule || O.line)) return;
  var a = area(m); if (!a) return; var hit = null, rl = e.target.closest('.grt,.grl');
  if (rl) hit = { k: rl.classList.contains('grt') ? 'y' : 'x', i: -1 }; else if (e.target.closest('canvas[data-prog],canvas[data-progtop]') && inside(a, e)) hit = near(a, e);
  if (!hit) return; e.preventDefault(); e.stopImmediatePropagation();
  var g0 = lines(), g = { x: g0.x.slice(), y: g0.y.slice() }, wh = seqWH(), A0 = g[hit.k]; if (hit.i < 0) { A0.push(-1); hit.i = A0.length - 1; O.line = 1; }
  var mv = function (ev) {
    var px = hit.k === 'x' ? (ev.clientX - a.l) / a.w * wh[0] : (ev.clientY - a.t) / a.h * wh[1], n = wh[hit.k === 'x' ? 0 : 1]; px = Math.round(ev.shiftKey ? px / 10 : px) * (ev.shiftKey ? 10 : 1); A0[hit.i] = +(px / n * 100).toFixed(4);
    var out = px < 0 || px > n; setLines({ x: g.x.filter(inR), y: g.y.filter(inR) }); HOT = out ? null : hit.k === 'x' ? { x: A0[hit.i] / 100 } : { y: A0[hit.i] / 100 }; tip(ev, out ? '離すと削除' : hit.k.toUpperCase() + ' ' + px + ' px'); redrawProg();
  }, up = function () { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); HOT = null; tip(); setLines({ x: g.x.filter(inR), y: g.y.filter(inR) }); saveP(); keep(); sync(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
function inR(v) { return v >= 0 && v <= 100; }
function tip(ev, s) { var t = document.getElementById('gftip'); if (!ev) { if (t) t.remove(); return; } if (!t) { t = document.createElement('div'); t.id = 'gftip'; t.className = 'gftip'; document.body.appendChild(t); } t.textContent = s; t.style.left = ev.clientX + 14 + 'px'; t.style.top = ev.clientY + 12 + 'px'; }

/* ---------- 吸い付き ---------- */
/** 動かすものの枠 b [左, 上, 幅, 高さ]（0〜1）を dx・dy だけ動かしたとき、線に合う位置へ直した量を返す。w・h：絵の大きさ（画面の px） */
export function snapMove(b, dx, dy, w, h, off) {
  HOT = null; if (!O.snap || off || !b || !any()) return [dx, dy];
  var X = [], Y = [], g = lines(), i;
  if (O.line) { g.x.forEach(function (v) { X.push(v / 100); }); g.y.forEach(function (v) { Y.push(v / 100); }); }
  if (O.safe) { X.push(0.05, 0.1, 0.9, 0.95); Y.push(0.05, 0.1, 0.9, 0.95); } if (O.third) { X.push(1 / 3, 2 / 3); Y.push(1 / 3, 2 / 3); } if (O.cross) { X.push(0.5); Y.push(0.5); }
  if (O.grid) { var n = +O.n || 8, wh = seqWH(), ny = Math.max(1, Math.round(n * wh[1] / wh[0])); for (i = 0; i <= n; i++) X.push(i / n); for (i = 0; i <= ny; i++) Y.push(i / ny); } if (O.mask) { var m = maskBox(); X.push(m[0], m[0] + m[2]); Y.push(m[1], m[1] + m[3]); }
  var best = function (L, p, s, d, px) { var r = null, lim = 6 / px; [p, p + s / 2, p + s].forEach(function (q) { L.forEach(function (v) { var e = v - (q + d); if (Math.abs(e) < lim) { lim = Math.abs(e); r = { d: d + e, v: v }; } }); }); return r; };
  var rx = best(X, b[0], b[2], dx, w), ry = best(Y, b[1], b[3], dy, h); if (rx || ry) HOT = { x: rx ? rx.v : null, y: ry ? ry.v : null };
  return [rx ? rx.d : dx, ry ? ry.d : dy];
}
export function snapEnd() { if (HOT) { HOT = null; redrawProg(); } }
export function init() {
  AFTER.push(paint); document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('pointermove', function (e) { if (e.buttons || !O.line || O.lock || !onPage() || !e.target.closest) return; var m = e.target.closest('.mon'), a = m && area(m), n = a && inside(a, e) && near(a, e); if (m) m.classList.toggle('gdx', !!n && n.k === 'x'); if (m) m.classList.toggle('gdy', !!n && n.k === 'y'); });
}
