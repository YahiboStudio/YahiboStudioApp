// @ts-nocheck
/* ================================================================
   プレビューの上での編集（編集ページ・エフェクトページ）
   - 押す：その位置にいちばん上に見えているクリップ（映像・画像・テロップ・図形）を選ぶ
   - ドラッグ：位置 X・Y を動かす（キーフレームがあれば、再生ヘッドの位置のキーフレームの値。Shift で縦か横だけ）
   - テロップをダブルクリック：プレビューの上で文字を直す（Ctrl／⌘＋Enter・Esc・外を押すと決める）
   - 選んでいるクリップの範囲を点線の枠で示す
   当たり判定は、クリップを 1 つだけ小さな絵に描いて、押した所が透明でないかで決める（形・回転・エフェクトに沿う）
   ================================================================ */
import { snapEnd, snapMove } from './guides';
import { hidden3 } from '../core/skin3';
import { S } from './state';
import { C, P, T, cEnd, vTracks } from './project';
import { hasPa, paSim, pathFlat } from './fxMotion';
import { vecS } from '../core/link2';
import { AFTER, E, GEOM, contentBox, cornerBase, drawClip, drawTitleClip, redrawProg } from './engine';
import { locked, selIds } from './editOps';
import { setProp, propVal } from './pages/edit';
import { changed, mark, saveP } from './store';
import { draw } from './render';
import { touchUi } from './phone';
import { titleFont } from './titleStyles';
import { relabel, runAt, setRun } from './richText';
import { rsScale } from './deco';
import { beforeOpen, closePicker } from './colorPicker';
import { is3d } from '../core/scene3';
import { body3, pick3, down3, hit3, move3, quad3 } from './view3';

var SW = 640, SC = null;
function scratch(w, h) { SC = SC || document.createElement('canvas'); if (SC.width !== w || SC.height !== h) { SC.width = w; SC.height = h; } var x = SC.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, w, h); return x; }
function onPage() { return S.page === 'edit' || S.page === 'fx'; }
function editable(c) { return c && (c.type === 'media' || c.type === 'title' && c.st !== 'credit') && !locked(c) && !(T(c.tr) || {}).hide; }

/** 時刻 t に見えているクリップ（上に重なっているものから） */
function layers(t) {
  var out = [], HD = hidden3(P.clips);
  vTracks().forEach(function (tr) { if (tr.hide) return; P.clips.forEach(function (c) { if (c.tr === tr.id && !HD[c.id] && t >= c.start - 1e-9 && t < cEnd(c) && (c.type === 'media' || c.type === 'title')) out.push(c); }); });
  return out;
}
/** クリップだけを小さな絵に描いて、不透明度（1 画素 1 バイト）を返す。
    同じ状態（クリップの値・時刻・画面の比）なら覚えておいた結果を使う（ポインターを動かすたび・描き直すたびに描かない） */
var AC = new Map();
function alphaOf(c, ar, t, sw) {
  sw = sw || SW; var key = sw + '|' + ar.toFixed(4) + '|' + t.toFixed(3) + '|' + JSON.stringify(c);
  var hit = AC.get(key); if (hit) return hit;
  var w = sw, h = Math.max(1, Math.round(sw / ar)), x = scratch(w, h);
  /* 形だけを描く（色補正・ぼかしなど、形を変えないエフェクトは掛けない） */
  GEOM.on = true;
  try { if (c.type === 'title') drawTitleClip(x, w, h, c, t); else drawClip(x, w, h, c, t); } finally { GEOM.on = false; }
  var d = x.getImageData(0, 0, w, h).data, a = new Uint8Array(w * h);
  for (var i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  var r = { w: w, h: h, a: a, b: null };
  AC.set(key, r); if (AC.size > 24) AC.delete(AC.keys().next().value);
  return r;
}
/** 押した所（0〜1 の割合）にいちばん上に見えているクリップ。
    テロップ・図形は選択の枠の中ならどこでも当たる（文字のすき間も）。映像・画像は透明でない所 */
export function hitAt(fx, fy, ar, cw, ch) {
  /* ロックしているクリップは素通りして、その下のものを選べるようにする（非表示のトラックは layers で除いてある） */
  var t = S.t.edit, L = layers(t).filter(editable);
  for (var i = 0; i < L.length; i++) {
    /* 3D のクリップは、続けて並んだまとまりの中で、いちばん手前に見えるもの */
    if (is3d(L[i])) { var G3 = []; while (i < L.length && is3d(L[i])) G3.unshift(L[i++]); i--; var c3 = hit3(G3, fx, fy, ar); if (c3) return c3; continue; }
    if (L[i].type === 'title') { var g = geomOf(L[i], ar, cw || 640, ch || 360); if (g && inPoly(fx, fy, [0, 2, 4, 6].map(function (k) { return g.pts[k]; }), ar)) return L[i]; continue; }
    var r = alphaOf(L[i], ar, t), px = Math.floor(fx * r.w), py = Math.floor(fy * r.h);
    if (px < 0 || py < 0 || px >= r.w || py >= r.h) continue;
    if (r.a[py * r.w + px] > 12) return L[i];
  }
  return null;
}
/** 点が多角形（回した枠）の中か（横は ar 倍して比べる） */
function inPoly(fx, fy, P, ar) {
  var inside = false, x = fx * ar, y = fy;
  for (var i = 0, j = P.length - 1; i < P.length; j = i++) {
    var xi = P[i][0] * ar, yi = P[i][1], xj = P[j][0] * ar, yj = P[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** クリップの見えている範囲（0〜1 の割合：[左, 上, 幅, 高さ]）。見えなければ null（覚えておく） */
/* sw：調べるときの横のピクセル数（細かく調べたいとき） */
export function boundsOf(c, ar, sw) {
  var r = alphaOf(c, ar, S.t.edit, sw); if (r.b !== null) return r.b || null;
  var x0 = r.w, y0 = r.h, x1 = -1, y1 = -1;
  for (var j = 0; j < r.h; j++) { var row = j * r.w; for (var i = 0; i < r.w; i++) if (r.a[row + i] > 12) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; } }
  r.b = x1 < 0 ? 0 : [x0 / r.w, y0 / r.h, (x1 - x0 + 1) / r.w, (y1 - y0 + 1) / r.h];
  return r.b || null;
}
function selClip() { var c = C(S.sel[0]); return editable(c) && S.t.edit >= c.start - 1e-9 && S.t.edit < cEnd(c) ? c : null; }
/** 押した位置を、絵の映っている範囲の中の割合に */
export function fracOf(cv, e) { var b = contentBox(cv), r = cv.getBoundingClientRect(), k = r.width / Math.max(1, cv.offsetWidth), ox = (b[0] - cv.offsetLeft) * k, oy = (b[1] - cv.offsetTop) * k; return { fx: (e.clientX - r.left - ox) / (b[2] * k), fy: (e.clientY - r.top - oy) / (b[3] * k), bw: b[2] * k, bh: b[3] * k, left: r.left + ox, top: r.top + oy }; }

/* ---------- 選んでいるクリップの枠とつまみ ----------
   枠は回転する前の形の範囲を、クリップの回転に合わせて回したもの。四隅と辺の真ん中のつまみで拡大・縮小、
   上へ伸びた線の先のつまみで回転、真ん中の丸で移動。座標は絵の映っている範囲の割合（横は ar 倍して回す） */
var GEO = null, ALT = false;
function geomOf(c, ar, cw, ch) {
  c = pathFlat(c, S.t.edit); var t = S.t.edit, kf = c.kf ? Object.assign({}, c.kf) : null; if (kf) delete kf.rot;
  var flat = Object.assign({}, c, { rot: 0, kf: kf });
  var b = boundsOf(flat, ar), tiny = propVal(c, 'scale') < 5; if (!b && !tiny) return null;
  var px = 0.5 + propVal(c, 'x') / 100, py = 0.5 + propVal(c, 'y') / 100, a = propVal(c, 'rot') * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
  /* 見えないほど縮めたものは、位置の点に小さな枠を出す（プレビューの上でまた広げられるように） */
  if (!b) b = [px, py, 0, 0];
  var rot = function (fx, fy) { var ux = (fx - px) * ar, uy = fy - py; return [px + (ux * co - uy * si) / ar, py + ux * si + uy * co]; };
  /* 枠は絵から 6px 離す（画面の大きさ cw×ch で） */
  var gx = Math.max(6 / Math.max(1, cw), tiny ? 18 / Math.max(1, cw) - b[2] / 2 : 0), gy = Math.max(6 / Math.max(1, ch), tiny ? 18 / Math.max(1, ch) - b[3] / 2 : 0), x0 = b[0] - gx, y0 = b[1] - gy, x1 = b[0] + b[2] + gx, y1 = b[1] + b[3] + gy, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  var pts = [[x0, y0], [mx, y0], [x1, y0], [x1, my], [x1, y1], [mx, y1], [x0, y1], [x0, my]].map(function (q) { return rot(q[0], q[1]); });
  /* 回転のつまみ：真ん中から上へ、枠の高さの 3 分の 1（少なくとも 48px。回転に合わせて回す） */
  var rh = rot(mx, my - Math.max((y1 - y0) / 3, 48 / Math.max(1, ch)));
  return { id: c.id, ar: ar, piv: [px, py], ctr: rot(mx, my), pts: pts, rh: rh, a: a };
}
/* 四隅の変形（zcp）のつまみ：左上・右上・左下・右下の角の位置（絵の範囲の割合）と、動かした量を値に直す向き */
var CORNER = [[0, 0], [1, 0], [0, 1], [1, 1]];
function cornersOf(c, ar) {
  c = pathFlat(c, S.t.edit);
  if (!+c.zcpOn) return null;
  var W = 1080 * ar, H = 1080, b = cornerBase(c, W, H), k = propVal(c, 'scale') / 100, rs = rsScale(c), kx = k * rs[0], ky = k * rs[1], a = propVal(c, 'rot') * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
  if (Math.abs(kx * b[2]) < 1 || Math.abs(ky * b[3]) < 1) return null;
  var px = W * (0.5 + propVal(c, 'x') / 100), py = H * (0.5 + propVal(c, 'y') / 100);
  return { pts: CORNER.map(function (q, i) {
    var x = (b[0] + b[2] * (q[0] + propVal(c, 'zcp' + (i + 1) + 'x') / 100)) * kx, y = (b[1] + b[3] * (q[1] + propVal(c, 'zcp' + (i + 1) + 'y') / 100)) * ky;
    return [(px + x * co - y * si) / W, (py + x * si + y * co) / H]; }),
    inv: function (dx, dy) { return [(dx * co + dy * si) / (kx * b[2]) * 100, (dy * co - dx * si) / (ky * b[3]) * 100]; } };
}
function dragCorner(c, i, f, e) {
  var kx = 'zcp' + (i + 1) + 'x', ky = 'zcp' + (i + 1) + 'y', x0 = propVal(c, kx), y0 = propVal(c, ky), g = GEO.cor, sx = e.clientX, sy = e.clientY, k = 1080 / f.bh, moved = false;
  var mv = function (ev) {
    if (!moved) { moved = true; mark(); document.body.style.cursor = 'crosshair'; }
    var dx = (ev.clientX - sx) * k, dy = (ev.clientY - sy) * k; if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    var d = g.inv(dx, dy); setProp(c.id, kx, x0 + d[0]); setProp(c.id, ky, y0 + d[1]);
  };
  var up = function () { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); document.body.style.cursor = ''; if (moved) changed(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
function toPx(q, o) { return [q[0] * o.width, q[1] * o.height]; }
function drawSel() {
  GEO = null;
  if (!onPage() || E.playing || S.selDraw) return; /* 選択範囲のパスを描いている間は、モーションのつまみも出さない */
  /* スポイトでプレビューの色を取っている間は、選択の枠を描かない（枠の色を取らないように） */
  if (document.body.classList.contains('cpkpicking')) return;
  var c = selClip(); if (!c) return;
  /* 3D のクリップの枠とつまみは view3.ts が描く。ここではピンチの当たり判定に使う形だけ */
  if (is3d(c)) { var bc = document.querySelector('canvas[data-prog]'), ar3 = bc && bc.width / bc.height, q3 = bc && quad3(c, ar3); if (q3) GEO = { id: c.id, ar: ar3, pts: q3, d3: 1 }; return; }
  [].forEach.call(document.querySelectorAll('canvas[data-progtop]'), function (o) {
    var base = o.previousElementSibling; if (!base || !base.hasAttribute('data-prog')) return;
    /* 画面の拡大（CSS の zoom）を含めた、実際の大きさ（px） */
    var cb = contentBox(base), zk = base.getBoundingClientRect().width / Math.max(1, base.offsetWidth), g = geomOf(c, base.width / base.height, cb[2] * zk, cb[3] * zk); if (!g) return; GEO = g; g.cor = cornersOf(c, base.width / base.height);
    var x = o.getContext('2d'), d = window.devicePixelRatio || 1, P = g.pts.map(function (q) { return toPx(q, o); }), C0 = toPx(g.ctr, o), R = toPx(g.rh, o);
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0);
    /* Alt を押している間、図形の枠は黄色（つまみで幅・高さを変える状態） */
    var col = ALT && c.type === 'title' && c.st === 'shape' ? '#ffd21f' : '#fff';
    var line = function (fn) { x.beginPath(); fn(); x.lineWidth = 3 * d; x.strokeStyle = 'rgba(0,0,0,.35)'; x.stroke(); x.lineWidth = 1.25 * d; x.strokeStyle = col; x.stroke(); };
    line(function () { [0, 2, 4, 6].forEach(function (i, k) { if (k) x.lineTo(P[i][0], P[i][1]); else x.moveTo(P[i][0], P[i][1]); }); x.closePath(); });
    line(function () { x.moveTo(C0[0], C0[1]); x.lineTo(R[0], R[1]); });
    var dot = function (q, r) { x.beginPath(); x.arc(q[0], q[1], r * d, 0, Math.PI * 2); x.fillStyle = col; x.fill(); x.lineWidth = d; x.strokeStyle = '#2f6f73'; x.stroke(); };
    P.forEach(function (q) { dot(q, 3.5); }); dot(R, 3.5); dot(C0, 4);
    /* 四隅の変形のつまみ（黄色い四角） */
    if (g.cor) g.cor.pts.forEach(function (q) { q = toPx(q, o); var r = 4.5 * d; x.fillStyle = '#ffd21f'; x.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r); x.lineWidth = 1.5 * d; x.strokeStyle = '#222'; x.strokeRect(q[0] - r, q[1] - r, 2 * r, 2 * r); });
    x.restore();
  });
}
/** 押した所にあるつまみ：'s0'〜's7'（拡大・縮小）、'r'（回転）、'm'（真ん中の丸：移動）。なければ null */
function handleAt(f) {
  var g = GEO; if (!g || g.d3) return null;
  var near = function (q, r) { return Math.hypot((f.fx - q[0]) * f.bw, (f.fy - q[1]) * f.bh) <= r * (touchUi() ? 1.8 : 1); };
  if (g.cor) for (var j = 0; j < 4; j++) if (near(g.cor.pts[j], 10)) return 'c' + j;
  if (near(g.rh, 9)) return 'r';
  for (var i = 0; i < 8; i++) if (near(g.pts[i], 9)) return 's' + i;
  if (near(g.ctr, 10)) return 'm';
  return null;
}
var CURS = ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize'];

/* ---------- テロップの文字をプレビューの上で直す ---------- */
var ED = null;
function closeEditor(keep) {
  if (!ED) return; var e = ED; ED = null; removeEventListener('pointerdown', e.out, true); closePicker();
  if (!keep) { e.c.label = e.old; if (e.oldRuns) e.c.runs = e.oldRuns; else delete e.c.runs; }
  e.ta.remove(); changed();
}
/* 画面の文字をそのまま直す：見えない入力欄（文字は透明、カーソルと選択の色だけ見える）を、
   プレビューの文字と同じフォント・大きさ・行の高さ・揃えで重ね、打った文字はプレビューの描き直しで見せる */
function openEditor(c, cv, e) {
  closeEditor(true);
  var f = fracOf(cv, e), ar = cv.width / cv.height;
  var kf = c.kf ? Object.assign({}, c.kf) : null; if (kf) delete kf.rot;
  var b = boundsOf(Object.assign({}, c, { rot: 0, kf: kf }), ar) || [0.4, 0.45, 0.2, 0.1];
  mark();
  var sc = Math.max(0.01, propVal(c, 'scale') / 100), rot = propVal(c, 'rot');
  var fsz = c.fsz || { '小': .042, '中': .055, '大': .075 }[c.sz || '中'] * 1080 || 59, k = f.bh / 1080 * sc;
  var fs = fsz * k, lh = fs * ((c.lh || 135) / 100), lines = String(c.label || '').split('\n').length;
  var al = c.align || (c.st === 'credit' || c.st === 'sub' || c.st === 'center' ? 'center' : 'left');
  /* 揃えの基準：左揃えは文字の左端、右揃えは右端、中央は真ん中。縦は文字のまとまりの真ん中 */
  var bx = f.left + b[0] * f.bw, bw = b[2] * f.bw, cyy = f.top + (b[1] + b[3] / 2) * f.bh, W = Math.max(bw + 4 * fs, f.bw * 1.2);
  var left = al === 'left' ? bx : al === 'right' ? bx + bw - W : bx + bw / 2 - W / 2, top = cyy - lh * lines / 2;
  /* 縦書き：入力欄も縦書きにして、文字のまとまりの右端・上端（揃えに合わせて）に重ねる */
  var ver = +c.vert && c.st !== 'credit', VH = Math.max(b[3] * f.bh + 4 * fs, f.bh * 1.2), cxx = f.left + (b[0] + b[2] / 2) * f.bw;
  if (ver) { left = cxx - lh * lines / 2; top = al === 'left' ? f.top + b[1] * f.bh : al === 'right' ? f.top + (b[1] + b[3]) * f.bh - VH : cyy - VH / 2; }
  var px = f.left + (0.5 + propVal(c, 'x') / 100) * f.bw, py = f.top + (0.5 + propVal(c, 'y') / 100) * f.bh;
  var ta = document.createElement('textarea'); ta.className = 'cvted'; ta.value = c.label || ''; ta.setAttribute('aria-label', 'テロップの文字'); ta.spellcheck = false; ta.wrap = 'off'; ta.dataset.imeLive = '1'; /* 変換中の文字もプレビューにすぐ出す（imeGuard.ts） */
  ta.style.cssText = 'left:' + left + 'px;top:' + top + 'px;width:' + (ver ? lh * lines : W) + 'px;height:' + (ver ? VH : lh * lines) + 'px;' + (ver ? 'writing-mode:vertical-rl;' : '') + 'font:' + titleFont(c.font, c.weight, fs) + ';line-height:' + lh + 'px;text-align:' + al +
    ';letter-spacing:' + ((c.ls || 0) * k) + 'px;' + (+c.bold ? 'font-weight:900;' : '') + (+c.italic ? 'font-style:italic;' : '') + 'transform-origin:' + (px - left) + 'px ' + (py - top) + 'px;transform:rotate(' + rot + 'deg);caret-color:' + (c.look && typeof c.look.fill === 'string' && c.look.fill.toLowerCase() !== '#ffffff' ? c.look.fill : '#4aa3ff');
  document.body.appendChild(ta);
  ED = { c: c, ta: ta, old: c.label || '', oldRuns: c.runs ? JSON.parse(JSON.stringify(c.runs)) : null, sel: null };
  ta.addEventListener('input', function () { relabel(c, ta.value); if (ver) { var nw = lh * ta.value.split('\n').length; ta.style.width = nw + 'px'; ta.style.left = cxx - nw / 2 + 'px'; } else ta.style.height = lh * ta.value.split('\n').length + 'px'; saveP(); redrawProg(); trackSel(); });
  /* 選んだ範囲を覚えておく（テロップタブのスタイルや「文字の色」を押すと、入力欄から離れるため） */
  ['select', 'keyup', 'mouseup'].forEach(function (ev) { ta.addEventListener(ev, function () { setTimeout(trackSel, 0); }); });
  ta.addEventListener('keydown', function (ev) {
    ev.stopPropagation();
    if (ev.key === 'Escape') { ev.preventDefault(); closeEditor(false); }
    else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); closeEditor(true); }
  });
  ED.out = function (ev) { if (ev.target !== ta && !(ev.target.closest && ev.target.closest('.cpkpop,[data-a="tLook"],[data-a="tcat"],[data-a="etab"],[data-in="tlook"],[data-cpk][data-k="look.fill"]'))) closeEditor(true); };
  addEventListener('pointerdown', ED.out, true);
  redrawProg();
  ta.focus(); ta.select();
}

/* ---------- 文字の一部の見た目 ----------
   文字を直しているときに一部を選んでから、テロップタブのスタイルを押すと、選んだ部分だけにそのスタイルを付ける。
   インスペクタの「文字の色」も、選んだ部分だけの色になる */
function trackSel() { if (!ED) return; var ta = ED.ta; if (document.activeElement === ta) ED.sel = ta.selectionStart !== ta.selectionEnd ? [ta.selectionStart, ta.selectionEnd] : null; }
function reselect() { if (!ED) return; ED.ta.focus(); if (ED.sel) ED.ta.setSelectionRange(ED.sel[0], ED.sel[1]); }
/** 選んだ部分にスタイルを付ける（付けたら true。選んでいなければ false で、ふつうにテロップ全体に付ける） */
export function styleSelection(pr) {
  if (!ED || !ED.sel) return false;
  setRun(ED.c, ED.sel[0], ED.sel[1], { look: JSON.parse(JSON.stringify(pr.look)), lookId: pr.id, fill: null, font: pr.font || null });
  saveP(); redrawProg(); setTimeout(reselect, 0); return true;
}
/** 選んだ部分のスタイルを外す（テロップ全体のスタイルに戻す） */
export function unstyleSelection() {
  if (!ED || !ED.sel) return false;
  setRun(ED.c, ED.sel[0], ED.sel[1], { look: null, lookId: null, fill: null, font: null }); saveP(); redrawProg(); setTimeout(reselect, 0); return true;
}
/* 「文字の色」のボタン：選んだ部分があれば、その部分の色を読み書きする */
function onColorBtn(e) {
  var b = e.target.closest && e.target.closest('[data-cpk][data-k="look.fill"]'); if (!b) return;
  if (ED && ED.sel && b.dataset.cid === ED.c.id) {
    var c = ED.c, s0 = ED.sel[0], e0 = ED.sel[1], base = c.look && typeof c.look.fill === 'string' ? c.look.fill : '#ffffff';
    b._get = function () { return runAt(c, s0).fill || base; };
    b._set = function (v) { setRun(c, s0, e0, { fill: v }); saveP(); redrawProg(); };
  } else { delete b._get; delete b._set; }
}

/* ---------- 押す・ドラッグ ---------- */
var LAST = { id: null, t: 0 };
function dragHandle(c, hd, f, e) {
  var g = GEO, piv = [f.left + g.piv[0] * f.bw, f.top + g.piv[1] * f.bh], s0 = propVal(c, 'scale'), r0 = propVal(c, 'rot');
  /* Alt を押しながら図形のつまみをつかむと、幅・高さを変える（角は両方、辺の真ん中はその向きだけ）。
     つまみの位置を、回転を戻した図形の向きで見て、真ん中からの距離の 2 倍を幅・高さにする（1080p の px） */
  var txt = c.type === 'title' && c.st !== 'shape' && propVal(c, 'scale') >= 1, fz0 = txt ? propVal(c, 'fsz') : 0;
  var shapeMode = e.altKey && hd !== 'r' && c.type === 'title' && c.st === 'shape';
  if (shapeMode) {
    var hi = +hd.slice(1), useW = hi !== 1 && hi !== 5, useH = hi !== 3 && hi !== 7, k = f.bh / 1080 * Math.max(0.01, s0 / 100), a = -r0 * Math.PI / 180, moved2 = false;
    var mv2 = function (ev) {
      if (!moved2) { moved2 = true; mark(); document.body.style.cursor = CURS[hi]; }
      var dx = ev.clientX - piv[0], dy = ev.clientY - piv[1], lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
      if (useW) setProp(c.id, 'spW', Math.max(1, Math.round(Math.abs(lx) * 2 / k)));
      if (useH) setProp(c.id, 'spH', Math.max(1, Math.round(Math.abs(ly) * 2 / k)));
    };
    var up2 = function () { removeEventListener('pointermove', mv2); removeEventListener('pointerup', up2); document.body.style.cursor = ''; if (moved2) changed(); };
    addEventListener('pointermove', mv2); addEventListener('pointerup', up2);
    return;
  }
  var d0 = Math.max(1, Math.hypot(e.clientX - piv[0], e.clientY - piv[1])), a0 = Math.atan2(e.clientY - piv[1], e.clientX - piv[0]), moved = false;
  var mv = function (ev) {
    if (!moved) { moved = true; mark(); document.body.style.cursor = hd === 'r' ? 'grabbing' : CURS[+hd.slice(1)]; }
    if (hd === 'r') {
      var da = (Math.atan2(ev.clientY - piv[1], ev.clientX - piv[0]) - a0) * 180 / Math.PI, r = r0 + da;
      r = ((r + 180) % 360 + 360) % 360 - 180; if (ev.shiftKey) r = Math.round(r / 15) * 15;
      setProp(c.id, 'rot', +r.toFixed(1));
    } else {
      var k = Math.hypot(ev.clientX - piv[0], ev.clientY - piv[1]) / d0;
      /* テロップ（図形以外）は拡大率ではなく文字サイズを変える */
      if (txt) { var fz = fz0 * k; if (ev.shiftKey) fz = Math.round(fz / 5) * 5; setProp(c.id, 'fsz', Math.max(1, Math.round(fz))); return; }
      /* 中心の近くまで縮めると 0%（見えない）。ほぼ 0% から始めたときは、倍率では増えないので、引いた長さで決める */
      var dn = k * d0, sc = s0 < 1 ? s0 + (dn - d0) / f.bw * 200 : d0 > 24 ? s0 * Math.max(0, dn - 6) / (d0 - 6) : s0 * k; if (ev.shiftKey) sc = Math.round(sc / 5) * 5;
      setProp(c.id, 'scale', +Math.max(0, sc).toFixed(2));
    }
  };
  var up = function () { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); document.body.style.cursor = ''; if (moved) changed(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
var P3 = { x: 0, y: 0, t: 0 };
function hitAt3(cv, e) { var f = fracOf(cv, e); return hitAt(f.fx, f.fy, cv.width / cv.height, f.bw, f.bh); }
function onDown(e) {
  /* 3D のテロップを続けて 2 回押したら、つまみの上でも文字を直す */
  var p3 = P3, s3 = selClip(), cv3 = e.target.closest && e.target.closest('canvas[data-prog]'); P3 = { x: e.clientX, y: e.clientY, t: Date.now() };
  if (onPage() && !ED && !S.trSel && e.button === 0 && cv3 && s3 && is3d(s3) && s3.type === 'title' && s3.st !== 'shape' && P3.t - p3.t < 450 && Math.hypot(P3.x - p3.x, P3.y - p3.y) < 6 && hitAt3(cv3, e) === s3) { e.preventDefault(); P3.t = 0; openEditor(s3, cv3, e); return; }
  if (onPage() && !ED && down3(e)) return;
  if (!onPage() || e.button !== 0 || S.trSel || ED) return;
  var cv = e.target.closest && e.target.closest('canvas[data-prog]'); if (!cv) return;
  var f = fracOf(cv, e);
  /* つまみ：拡大・縮小と回転 */
  var hd = handleAt(f), sc0 = selClip();
  if (hd && sc0 && hd[0] === 'c') { e.preventDefault(); return dragCorner(sc0, +hd[1], f, e); }
  if (hd && sc0 && hd !== 'm') { e.preventDefault(); return dragHandle(sc0, hd, f, e); }
  /* 何もない所（絵の外の余白も）を押したら、選択を解除する。指は 2 本指の操作の始まりかもしれないので、離したときに */
  var none = function () {
    if (!S.sel.length || e.shiftKey || e.ctrlKey || e.metaKey) return;
    if (e.pointerType !== 'touch') { S.sel = []; draw(); return; }
    var X0 = e.clientX, Y0 = e.clientY, n = 1, more = function () { n++; }, end = function (ev) { removeEventListener('pointerdown', more, true); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); if (ev.type === 'pointerup' && n === 1 && Math.hypot(ev.clientX - X0, ev.clientY - Y0) < 8) { S.sel = []; draw(); } };
    setTimeout(function () { addEventListener('pointerdown', more, true); }, 0); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  };
  if (f.fx < 0 || f.fy < 0 || f.fx > 1 || f.fy > 1) return none();
  /* 上に重なっているものを先に選ぶ（選んでいるものの真ん中の丸が下にあっても） */
  var c = hitAt(f.fx, f.fy, cv.width / cv.height, f.bw, f.bh) || (hd === 'm' ? sc0 : null);
  if (!c || !editable(c)) return none();
  e.preventDefault();
  /* 同じテロップを続けて 2 回押したら、文字を直す（1 回目で画面を描き直すので dblclick は使わない） */
  var now = Date.now(), dbl = LAST.id === c.id && now - LAST.t < 450; LAST = { id: c.id, t: now };
  if (dbl && c.type === 'title' && c.st !== 'shape') { LAST = { id: null, t: 0 }; openEditor(c, document.querySelector('canvas[data-prog]') || cv, e); return; }
  if (is3d(c)) { body3(c, e); return; }
  pick3();
  /* グループ（リンク）は一緒に選ぶ。Alt を押しながらなら、そのものだけ */
  if (S.sel.indexOf(c.id) < 0 || (e.altKey && S.sel.length > 1)) { S.sel = selIds(c.id, e.altKey); draw(); }
  /* 選んでいるもののうち、いま見えていて動かせるものを、同じだけ動かす */
  var grp = S.sel.map(C).filter(function (x) { return x && editable(x) && S.t.edit >= x.start - 1e-9 && S.t.edit < cEnd(x); });
  if (grp.indexOf(c) < 0) grp = [c];
  /* 親もいっしょに動かすときは、子は親に付いて動くので除く */
  grp = grp.filter(function (x) { for (var q = x, n = 0; q && q.pa && n < 32; n++) { q = C(q.pa); if (q && grp.indexOf(q) >= 0) return false; } return true; }); if (grp.indexOf(c) < 0) c = grp[0];
  /* 親に付いているクリップ：画面での動きを、親の中での動きに直す（横・縦とも %） */
  var inPa = function (x, mx, my) { if (!hasPa(x)) return [mx, my]; var r = f.bw / f.bh, v = vecS(paSim(x, S.t.edit), mx * r, my); return [v[0] / r, v[1]]; };
  var p0 = grp.map(function (x) { return [propVal(x, 'x'), propVal(x, 'y')]; }), sx = e.clientX, sy = e.clientY, moved = false, sb0 = null;
  var mv = function (ev) {
    var dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (!moved) { if (Math.abs(dx) + Math.abs(dy) < 4) return; moved = true; mark(); document.body.classList.add('cvmove'); }
    if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    /* 表示しているガイドに合わせる（Ctrl・⌘ で無効） */
    if (!sb0) { if (GEO && GEO.pts && GEO.id === c.id) { var gx = GEO.pts.map(function (q) { return q[0]; }), gy = GEO.pts.map(function (q) { return q[1]; }), ml = Math.min.apply(null, gx), mt0 = Math.min.apply(null, gy); sb0 = [ml, mt0, Math.max.apply(null, gx) - ml, Math.max.apply(null, gy) - mt0]; var px0 = (propVal(c, 'x') - p0[grp.indexOf(c)][0]) / 100, py0 = (propVal(c, 'y') - p0[grp.indexOf(c)][1]) / 100; sb0[0] -= px0; sb0[1] -= py0; } else sb0 = null; }
    var sn = snapMove(sb0, dx / f.bw, dy / f.bh, f.bw, f.bh, ev.ctrlKey || ev.metaKey); dx = sn[0] * f.bw; dy = sn[1] * f.bh;
    if (grp.length < 2) { var d1 = inPa(c, dx / f.bw * 100, dy / f.bh * 100); setProp(c.id, 'x', +(p0[0][0] + d1[0]).toFixed(2)); setProp(c.id, 'y', +(p0[0][1] + d1[1]).toFixed(2)); return; }
    /* グループ：動かす量を 0.1% 単位にそろえ、それぞれの位置に足す（1 つずつ丸めると、文字の間がずれるため） */
    var mx = Math.round(dx / f.bw * 1000) / 10, my = Math.round(dy / f.bh * 1000) / 10;
    grp.forEach(function (x, i) {
      var dp = inPa(x, mx, my), nx = +(p0[i][0] + dp[0]).toFixed(2), ny = +(p0[i][1] + dp[1]).toFixed(2);
      if (x.kf && ((x.kf.x && x.kf.x.length) || (x.kf.y && x.kf.y.length))) { setProp(x.id, 'x', nx); setProp(x.id, 'y', ny); } else { x.x = nx; x.y = ny; }
    });
    redrawProg();
  };
  var up = function () { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); document.body.classList.remove('cvmove'); snapEnd(); if (moved) changed(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
/* 上に乗ったら、動かせるものの上では手の形のカーソル */
var HOV = 0;
function onMove(e) {
  if (!onPage() || e.buttons || ED) return;
  var cv = e.target.closest && e.target.closest('canvas[data-prog],canvas[data-v3b]'); if (!cv) return;
  if (HOV) return; HOV = requestAnimationFrame(function () {
    HOV = 0; if (!cv.isConnected) return; var c3 = move3(e); if (c3) { cv.style.cursor = c3; return; } if (cv.hasAttribute('data-v3b')) { cv.style.cursor = ''; return; }
    var f = fracOf(cv, e), hd = !S.trSel && handleAt(f);
    if (hd) { cv.style.cursor = hd === 'r' ? 'grab' : hd === 'm' ? 'move' : hd[0] === 'c' ? 'crosshair' : CURS[+hd.slice(1)]; return; }
    var c = f.fx >= 0 && f.fy >= 0 && f.fx <= 1 && f.fy <= 1 ? hitAt(f.fx, f.fy, cv.width / cv.height, f.bw, f.bh) : null;
    cv.style.cursor = c && editable(c) && !S.trSel ? 'move' : '';
  });
}

export function init() {
  AFTER.push(drawSel);
  /* Alt を押した・離したら、枠の色を描き直す */
  var setAlt = function (v) { if (ALT === v) return; ALT = v; if (onPage() && selClip()) redrawProg(); };
  addEventListener('keydown', function (e) { if (e.key === 'Alt') setAlt(true); }, true);
  addEventListener('keyup', function (e) { if (e.key === 'Alt') setAlt(false); }, true);
  addEventListener('blur', function () { setAlt(false); });
  addEventListener('pointermove', function (e) { setAlt(!!e.altKey); }, true);
  document.addEventListener('click', onColorBtn, true);
  beforeOpen(onColorBtn);
  document.addEventListener('pointerdown', onDown);
  document.addEventListener('pointermove', onMove);
}

/** Mac のトラックパッドの 2 本指の回転（trackpad.ts から）：'start' で選んでいるクリップを覚え（なければ false）、'move' で回した角度だけ回転、'end' で決める */
var RG = null;
export function rotGesture(phase, deg) {
  if (phase === 'start') { if (!onPage() || ED) return false; var c = selClip(); if (!c) return false; RG = { c: c, r0: propVal(c, 'rot'), moved: false }; return true; }
  if (!RG) return false;
  if (phase === 'move') {
    if (!RG.moved) { RG.moved = true; mark(); }
    var r = RG.r0 + (deg || 0); r = ((r + 180) % 360 + 360) % 360 - 180;
    setProp(RG.c.id, 'rot', +r.toFixed(1)); return true;
  }
  if (RG.moved) changed(); RG = null; return true;
}

/* ---------- スクロール・ピンチで、選んでいるクリップの大きさを変える ----------
   選んでいるクリップの枠の上でホイールを回す・ピンチすると、拡大率（テロップは文字サイズ）を変える。
   枠の外では、今までどおりプレビューの表示の拡大・移動 */
/** 画面の位置（clientX・Y）が、プレビュー mon の中の、選んでいるクリップの枠の上か */
export function overSel(mon, x, y) {
  if (!onPage() || ED || E.playing || S.trSel || S.selDraw || !GEO) return false;
  var c = selClip(); if (!c || c.id !== GEO.id) return false;
  var cv = mon && mon.querySelector('canvas[data-prog]'); if (!cv) return false;
  var f = fracOf(cv, { clientX: x, clientY: y });
  return inPoly(f.fx, f.fy, [0, 2, 4, 6].map(function (k) { return GEO.pts[k]; }), GEO.ar);
}
var SG = null;
/** 'start'：選んでいるクリップを覚える（なければ false）、'move'：始めた時から k 倍、'end'：決める */
export function scaleGesture(phase, k) {
  if (phase === 'start') {
    if (!onPage() || ED) return false; var c = selClip(); if (!c) return false;
    var txt = c.type === 'title' && c.st !== 'shape' && propVal(c, 'scale') >= 1;
    SG = { c: c, txt: txt, v0: propVal(c, txt ? 'fsz' : 'scale'), moved: false }; return true;
  }
  if (!SG) return false;
  if (phase === 'move') {
    if (!SG.moved) { SG.moved = true; mark(); }
    if (SG.txt) setProp(SG.c.id, 'fsz', Math.max(1, Math.round(SG.v0 * k)));
    else { var sv = Math.max(1, SG.v0) * k; setProp(SG.c.id, 'scale', sv < 0.5 || !SG.v0 && k <= 1 ? 0 : +sv.toFixed(2)); };
    return true;
  }
  if (SG.moved) changed(); SG = null; return true;
}
/* ホイール：続けて回している間は 1 回の操作にまとめる（止めて 0.4 秒で決める） */
var WS = null;
export function wheelScale(f) {
  if (!WS) { if (!scaleGesture('start')) return; WS = { k: 1, tm: 0 }; }
  WS.k *= f; scaleGesture('move', WS.k);
  clearTimeout(WS.tm); WS.tm = setTimeout(function () { WS = null; scaleGesture('end'); }, 400);
}
