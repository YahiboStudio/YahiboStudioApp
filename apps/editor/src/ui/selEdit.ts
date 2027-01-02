// @ts-nocheck
/* ================================================================
   選択範囲（エフェクトページのプレビュー）：範囲の枠・つまみを描き、ドラッグで動かす・大きさを変える・回す。
   - 枠の中をドラッグ：位置（slX・slY）
   - 四隅・辺の真ん中のつまみ：幅・高さ（slW・slH。中心はそのまま）
   - 上の丸いつまみ：回転（slR）
   値は数値の欄と同じ setProp で入れる（キーフレームがあれば、その時刻のキーフレームになる）。
   重ねる canvas（data-trov）はポインターを受けないので、ドキュメントで先に受けて、枠に当たったときだけ扱う
   ================================================================ */
import { C, M } from './project';
import { hostById } from './deco';
import { fromCanvas } from './tracking';
import { draw } from './render';
import { toast } from './menus';
import { S } from './state';
import { mark, changed } from './store';
import { fxEval } from './fxkf';
import { pathFlat } from './fxMotion';
import { dv } from './deco';
import { toCanvas, TRK } from './tracking';
import { valueAt } from '../core/keyframes';
import { setProp } from './pages/edit';
import { redrawProg, E, imgFor } from './engine';

var BLUE = '#3b8eea';

/** クリップの選択範囲：[{ key: 'sel' か 'sel~2'…, id: 値を入れる id, n: 番号 }] */
export function selList(c) {
  if (!c) return [];
  var L = [];
  if (c.slS) L.push({ key: 'sel', id: c.id, n: 1 });
  Object.keys(c.fxx || {}).forEach(function (k) {
    if (k.indexOf('sel~') === 0 && c.fxx[k] && c.fxx[k].slS) L.push({ key: k, id: c.id + '::' + k, n: +k.split('~')[1] || 2 });
  });
  return L;
}
/** その時刻の選択範囲の形（画面の px）：中心・半分の幅と高さ・回転（ラジアン） */
function geoOf(c, q, t, W, H) {
  var e = fxEval(c, t), p = q.key === 'sel' ? e : (e.fxx && e.fxx[q.key]) || {};
  var u = 0.5 + dv(p, 'slX') / 100, v = 0.5 + dv(p, 'slY') / 100, a = toCanvas(c, t, u, v, W, H);
  return { cx: a[0], cy: a[1], hw: Math.max(1, dv(p, 'slW') / 200 * a[2]), hh: Math.max(1, dv(p, 'slH') / 200 * a[3]), r: (dv(p, 'slR') + valueAt(pathFlat(c, t), 'rot', t)) * Math.PI / 180, auto: dv(p, 'slS') === 'auto', ell: dv(p, 'slS') === 'ellipse', path: dv(p, 'slS') === 'path' && Array.isArray(p.slP) && p.slP.length >= 3 ? p.slP : null, dw: a[2], dh: a[3] };
}
/** 追跡中：届いた点のうち、その時刻にいちばん近いもので枠を動かす（中心・大きさ・回転） */
function liveGeo(c, q, t, W, H, g) {
  var j = TRK.job; if (!j || j.cid !== c.id || !j.sel || j.sel.key !== q.key || !j.sl || !j.sl.length) return;
  var s = c.in + (t - c.start), best = null, bd = 1e9;
  j.sl.forEach(function (a) { var d = Math.abs(a[0] - s); if (d < bd) { bd = d; best = a; } });
  if (!best || bd > 0.2) return;
  var k = j.sel.pose && best.length > 3 ? best[3] : 1, a = toCanvas(c, t, best[1], best[2], W, H);
  g.cx = a[0]; g.cy = a[1]; g.hw = Math.max(1, j.sel.w * k / 200 * a[2]); g.hh = Math.max(1, j.sel.h * k / 200 * a[3]);
  g.r = (j.sel.r + (j.sel.pose && best.length > 4 ? best[4] : 0) + valueAt(pathFlat(c, t), 'rot', t)) * Math.PI / 180;
}
/** つまみ：[名前, 横（-1〜1）, 縦（-1〜1）] */
var HANDLES = [['nw', -1, -1], ['n', 0, -1], ['ne', 1, -1], ['w', -1, 0], ['e', 1, 0], ['sw', -1, 1], ['s', 0, 1], ['se', 1, 1]];

/** 重ねる canvas に、選択範囲の枠・つまみ・名前を描く（tracking.ts の drawOverlay から） */
export function drawSel(x, c, W, H, t) {
  var L = selList(c); if (!L.length || S.page !== 'fx') return;
  var lw = Math.max(1.5, W / 640), hs = Math.max(4, W / 160);
  x.save(); x.font = Math.max(11, Math.round(W / 64)) + 'px sans-serif'; x.textBaseline = 'middle';
  L.forEach(function (q) {
    var g = geoOf(c, q, t, W, H);
    liveGeo(c, q, t, W, H, g);
    /* 自動選択は枠がない。パスを描いている間は、前の形（四角形・楕円）の枠を出さない */
    if (g.auto || (S.selDraw && S.selDraw.id === q.id)) return;
    x.save(); x.translate(g.cx, g.cy); x.rotate(g.r);
    x.lineWidth = lw; x.strokeStyle = 'rgba(0,0,0,.45)'; x.beginPath();
    if (g.path) { g.path.forEach(function (q, n) { if (n) x.lineTo(q[0] * g.hw, q[1] * g.hh); else x.moveTo(q[0] * g.hw, q[1] * g.hh); }); x.closePath(); }
    else if (g.ell) x.ellipse(0, 0, g.hw, g.hh, 0, 0, Math.PI * 2); else x.rect(-g.hw, -g.hh, g.hw * 2, g.hh * 2);
    x.lineWidth = lw * 3; x.stroke();
    x.lineWidth = lw; x.strokeStyle = BLUE; x.stroke();
    /* パスの点（ドラッグで動かす） */
    if (g.path) g.path.forEach(function (q) { x.beginPath(); x.arc(q[0] * g.hw, q[1] * g.hh, hs * 0.6, 0, Math.PI * 2); x.fillStyle = BLUE; x.fill(); x.strokeStyle = '#fff'; x.lineWidth = lw; x.stroke(); x.strokeStyle = BLUE; });
    /* 楕円・パスは、外側の四角を点線で（つまみの位置が分かるように） */
    if (g.ell || g.path) { x.globalAlpha = 0.6; x.strokeRect(-g.hw, -g.hh, g.hw * 2, g.hh * 2); x.globalAlpha = 1; }
    HANDLES.forEach(function (hd) { x.fillStyle = '#fff'; x.fillRect(hd[1] * g.hw - hs / 2, hd[2] * g.hh - hs / 2, hs, hs); x.strokeRect(hd[1] * g.hw - hs / 2, hd[2] * g.hh - hs / 2, hs, hs); });
    var ry = -g.hh - hs * 4; x.beginPath(); x.moveTo(0, -g.hh); x.lineTo(0, ry); x.stroke(); x.beginPath(); x.arc(0, ry, hs * 0.65, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill(); x.stroke();
    /* 名前（枠の左上） */
    var lab = '選択範囲 ' + q.n, tw = x.measureText(lab).width + 10, th = Math.max(16, Math.round(W / 42));
    x.fillStyle = BLUE; x.fillRect(-g.hw - lw / 2, -g.hh - th - hs * 0.8, tw, th); x.fillStyle = '#fff'; x.fillText(lab, -g.hw + 5 - lw / 2, -g.hh - th / 2 - hs * 0.8);
    x.restore();
  });
  x.restore();
  /* パスを描いているところ：置いた点と、ポインターまでの線 */
  var D = S.selDraw; if (D && D.cid === c.id) {
    x.save(); x.strokeStyle = BLUE; x.lineWidth = lw; x.fillStyle = BLUE; x.beginPath();
    D.pts.forEach(function (q, n) { if (n) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); }); if (D.hov && D.pts.length) x.lineTo(D.hov[0], D.hov[1]); x.stroke();
    D.pts.forEach(function (q, n) { x.beginPath(); x.arc(q[0], q[1], n ? hs * 0.6 : hs, 0, Math.PI * 2); if (n) x.fill(); else { x.fillStyle = '#fff'; x.fill(); x.stroke(); x.fillStyle = BLUE; } });
    x.restore();
  }
}

/* ---------- パスを描く：プレビューを押して点を置き、最初の点を押す（またはダブルクリック・Enter）と閉じる。Esc でやめる、Backspace で 1 つ戻す ---------- */
var PATH_MAX = 64;
export function selPathStart(id) {
  var i = String(id).indexOf('::'), cid = i < 0 ? id : id.slice(0, i);
  S.selDraw = { id: id, cid: cid, pts: [] }; draw();
  toast('プレビュー上で頂点を配置し、最初の点をクリックすると閉じます（Esc でやめる）');
}
function selPathFinish() {
  var D = S.selDraw, c = D && C(D.cid), ov = document.querySelector('canvas[data-trov]'); S.selDraw = null;
  if (!c || !ov || D.pts.length < 3) { if (D && D.pts.length) toast('点を 3 つ以上置いてください'); draw(); return; }
  var t = S.t.edit, W = ov.width, H = ov.height;
  /* 画面の px → クリップの絵の中の割合（u, v）。外側の四角の中心・大きさと、その中の点の割合にする */
  var L = D.pts.map(function (q) { return fromCanvas(c, t, q[0], q[1], W, H); });
  var u0 = Math.min.apply(null, L.map(function (q) { return q[0]; })), u1 = Math.max.apply(null, L.map(function (q) { return q[0]; }));
  var v0 = Math.min.apply(null, L.map(function (q) { return q[1]; })), v1 = Math.max.apply(null, L.map(function (q) { return q[1]; }));
  var hu = Math.max(1e-4, (u1 - u0) / 2), hv = Math.max(1e-4, (v1 - v0) / 2), mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
  var host = hostById(D.id); if (!host) { draw(); return; }
  mark();
  host.slS = 'path'; host.slR = 0;
  host.slP = L.map(function (q) { return [+((q[0] - mu) / hu).toFixed(4), +((q[1] - mv) / hv).toFixed(4)]; });
  ['slX', 'slY', 'slW', 'slH'].forEach(function (k) { if (c.kf) delete c.kf[D.id === c.id ? k : D.id.split('::')[1] + '/' + k]; });
  setProp(D.id, 'slX', (mu - 0.5) * 100); setProp(D.id, 'slY', (mv - 0.5) * 100); setProp(D.id, 'slW', hu * 200); setProp(D.id, 'slH', hv * 200);
  changed();
}
function drawDown(e, ov) {
  var D = S.selDraw, r = ov.getBoundingClientRect(), k = ov.width / Math.max(1, r.width), p = [(e.clientX - r.left) * k, (e.clientY - r.top) * k];
  e.preventDefault(); e.stopPropagation();
  var f = D.pts[0], near = Math.max(8, ov.width / 90);
  if (f && D.pts.length >= 3 && Math.hypot(p[0] - f[0], p[1] - f[1]) < near) return selPathFinish();
  if (e.detail >= 2 && D.pts.length >= 3) return selPathFinish();
  if (D.pts.length >= PATH_MAX) return toast('点は 64 個までです');
  D.pts.push(p); redrawProg();
}

/** 押した位置で当たるもの：{ q, what: 'move'|'rot'|つまみの名前, g } */
function hitAt(c, px, py, W, H, t) {
  var L = selList(c), hs = Math.max(4, W / 160) * 1.8;
  for (var i = L.length - 1; i >= 0; i--) {
    var g = geoOf(c, L[i], t, W, H); if (g.auto) continue;
    var dx = px - g.cx, dy = py - g.cy, ca = Math.cos(-g.r), sa = Math.sin(-g.r), lx = dx * ca - dy * sa, ly = dx * sa + dy * ca;
    if (g.path) for (var pi = 0; pi < g.path.length; pi++) if (Math.hypot(lx - g.path[pi][0] * g.hw, ly - g.path[pi][1] * g.hh) < hs) return { q: L[i], what: 'pt', pi: pi, g: g };
    if (Math.hypot(lx, ly - (-g.hh - Math.max(4, W / 160) * 4)) < hs) return { q: L[i], what: 'rot', g: g };
    for (var j = 0; j < HANDLES.length; j++) { var hd = HANDLES[j]; if (Math.abs(lx - hd[1] * g.hw) < hs && Math.abs(ly - hd[2] * g.hh) < hs) return { q: L[i], what: hd[0], g: g }; }
    if (Math.abs(lx) <= g.hw && Math.abs(ly) <= g.hh) return { q: L[i], what: 'move', g: g };
  }
  return null;
}

function onDown(e) {
  if (S.page !== 'fx' || e.button !== 0 || S.trSel || S.pDraw) return;
  var ov = document.querySelector('canvas[data-trov]'); if (!ov) return;
  var c = C(ov.dataset.trov); if (!c) return;
  var r = ov.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  if (S.selDraw && S.selDraw.cid === c.id) return drawDown(e, ov);
  if (S.selPick && String(S.selPick).split('::')[0] === c.id) return pickDown(e, ov, c);
  if (!selList(c).length) return;
  var k = ov.width / Math.max(1, r.width), W = ov.width, H = ov.height, t = S.t.edit, at = function (ev) { return [(ev.clientX - r.left) * k, (ev.clientY - r.top) * k]; };
  var p0 = at(e), hit = hitAt(c, p0[0], p0[1], W, H, t); if (!hit) return;
  e.preventDefault(); e.stopPropagation();
  /* パスの点：Alt＋クリックで消す（3 つは残す）、ドラッグで動かす */
  if (hit.what === 'pt') {
    var host = hostById(hit.q.id); if (!host) return;
    if (e.altKey) { if (host.slP.length <= 3) return toast('点は 3 つ以上必要です'); mark(); host.slP = host.slP.filter(function (q, n) { return n !== hit.pi; }); changed(); return; }
    var mvd = false, g1 = hit.g;
    var mvp = function (ev) {
      var p = at(ev); if (!mvd) { if (Math.hypot(p[0] - p0[0], p[1] - p0[1]) < 2) return; mvd = true; mark(); }
      var dx = p[0] - g1.cx, dy = p[1] - g1.cy, ca = Math.cos(-g1.r), sa = Math.sin(-g1.r);
      var L2 = host.slP.slice(); L2[hit.pi] = [+((dx * ca - dy * sa) / g1.hw).toFixed(4), +((dx * sa + dy * ca) / g1.hh).toFixed(4)]; host.slP = L2; redrawProg();
    };
    var upp = function () { removeEventListener('pointermove', mvp, true); removeEventListener('pointerup', upp, true); if (mvd) changed(); };
    addEventListener('pointermove', mvp, true); addEventListener('pointerup', upp, true);
    return;
  }
  var g = hit.g, id = hit.q.id, cr = valueAt(pathFlat(c, t), 'rot', t) * Math.PI / 180, r0 = g.r * 180 / Math.PI - valueAt(pathFlat(c, t), 'rot', t);
  var hp = HANDLES.filter(function (q) { return q[0] === hit.what; })[0];
  /* 押した位置から中心までのずれ（動かしたときに、つかんだ所がずれないように） */
  var ox = p0[0] - g.cx, oy = p0[1] - g.cy, moved = false;
  var mv = function (ev) {
    var p = at(ev); if (!moved) { if (Math.hypot(p[0] - p0[0], p[1] - p0[1]) < 2) return; moved = true; mark(); }
    if (hit.what === 'move') {
      /* 画面の px → クリップの絵の中の割合（クリップの回転を戻す） */
      var nx = p[0] - ox, ny = p[1] - oy, c0 = toCanvas(c, t, 0.5, 0.5, W, H), dx = nx - c0[0], dy = ny - c0[1], ca = Math.cos(-cr), sa = Math.sin(-cr);
      setProp(id, 'slX', (dx * ca - dy * sa) / Math.max(1e-6, g.dw) * 100); setProp(id, 'slY', (dx * sa + dy * ca) / Math.max(1e-6, g.dh) * 100);
    } else if (hit.what === 'rot') {
      var a = Math.atan2(p[0] - g.cx, -(p[1] - g.cy)) * 180 / Math.PI - valueAt(pathFlat(c, t), 'rot', t);
      if (ev.shiftKey) a = Math.round(a / 15) * 15;
      a = ((a + 180) % 360 + 360) % 360 - 180; setProp(id, 'slR', a);
    } else if (hp) {
      var dx2 = p[0] - g.cx, dy2 = p[1] - g.cy, ca2 = Math.cos(-g.r), sa2 = Math.sin(-g.r), lx = dx2 * ca2 - dy2 * sa2, ly = dx2 * sa2 + dy2 * ca2;
      if (hp[1]) setProp(id, 'slW', Math.abs(lx) * 2 / Math.max(1e-6, g.dw) * 100);
      if (hp[2]) setProp(id, 'slH', Math.abs(ly) * 2 / Math.max(1e-6, g.dh) * 100);
    }
    redrawProg();
  };
  var up = function () { removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); if (moved) changed(); };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true);
  void r0;
}
/** ポインターを乗せたとき：当たるものに合わせてカーソルを変える */
function onHover(e) {
  if (S.page !== 'fx' || e.buttons) return;
  var ov = document.querySelector('canvas[data-trov]'), mon = ov && ov.parentElement; if (!ov || !mon) return;
  if (S.selPick) { mon.querySelectorAll('canvas').forEach(function (cv) { cv.style.cursor = 'crosshair'; }); return; }
  if (S.selDraw) {
    var rr = ov.getBoundingClientRect(), kk = ov.width / Math.max(1, rr.width); S.selDraw.hov = [(e.clientX - rr.left) * kk, (e.clientY - rr.top) * kk];
    mon.querySelectorAll('canvas').forEach(function (cv) { cv.style.cursor = 'crosshair'; }); redrawProg(); return;
  }
  var c = C(ov.dataset.trov); if (!c || !selList(c).length) { if (mon.style.cursor) mon.style.cursor = ''; return; }
  var r = ov.getBoundingClientRect(), k = ov.width / Math.max(1, r.width);
  var hit = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom ? hitAt(c, (e.clientX - r.left) * k, (e.clientY - r.top) * k, ov.width, ov.height, S.t.edit) : null;
  var cur = !hit ? '' : hit.what === 'pt' ? 'pointer' : hit.what === 'move' ? 'move' : hit.what === 'rot' ? 'grab' : /^(n|s)$/.test(hit.what) ? 'ns-resize' : /^(w|e)$/.test(hit.what) ? 'ew-resize' : /^(nw|se)$/.test(hit.what) ? 'nwse-resize' : 'nesw-resize';
  mon.querySelectorAll('canvas').forEach(function (cv) { cv.style.cursor = cur; });
}

/** パスの辺をダブルクリック：そこに点を足す */
function onDbl(e) {
  if (S.page !== 'fx' || S.selDraw) return;
  var ov = document.querySelector('canvas[data-trov]'), c = ov && C(ov.dataset.trov); if (!c) return;
  var r = ov.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  var k = ov.width / Math.max(1, r.width), px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k, W = ov.width, H = ov.height, t = S.t.edit, near = Math.max(6, W / 120);
  selList(c).some(function (q) {
    var g = geoOf(c, q, t, W, H); if (!g.path) return false;
    var dx = px - g.cx, dy = py - g.cy, ca = Math.cos(-g.r), sa = Math.sin(-g.r), lx = dx * ca - dy * sa, ly = dx * sa + dy * ca;
    var P = g.path.map(function (p) { return [p[0] * g.hw, p[1] * g.hh]; }), best = -1, bd = near;
    for (var i = 0; i < P.length; i++) {
      var a = P[i], b = P[(i + 1) % P.length], vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1, tt = Math.max(0, Math.min(1, ((lx - a[0]) * vx + (ly - a[1]) * vy) / L2));
      var d = Math.hypot(lx - a[0] - vx * tt, ly - a[1] - vy * tt); if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) return false;
    var host = hostById(q.id); if (!host) return false;
    if (host.slP.length >= PATH_MAX) { toast('点は 64 個までです'); return true; }
    e.preventDefault(); e.stopPropagation(); mark();
    var L3 = host.slP.slice(); L3.splice(best + 1, 0, [+(lx / g.hw).toFixed(4), +(ly / g.hh).toFixed(4)]); host.slP = L3; changed();
    return true;
  });
}
/* スポイト：押した所の、エフェクトを掛ける前の素材の色（5×5 の平均）を、自動選択の色にする */
function pickDown(e, ov, c) {
  e.preventDefault(); e.stopPropagation();
  var r = ov.getBoundingClientRect(), k = ov.width / Math.max(1, r.width), id = S.selPick;
  var uv = fromCanvas(c, S.t.edit, (e.clientX - r.left) * k, (e.clientY - r.top) * k, ov.width, ov.height);
  /* 素材の絵：画像・映像のフレーム。映像がまだ出ないときは、最後に描けた絵かサムネイル（画面に出ているものと同じ） */
  var m = M(c.m), el = m && m.k === '画像' ? imgFor(m) : E.els[c.id];
  if (m && m.k === '映像' && !(el && el.readyState >= 2)) el = E.last[c.id] || E.thumbs[m.id];
  var w = el && (el.videoWidth || el.naturalWidth || el.width), h = el && (el.videoHeight || el.naturalHeight || el.height);
  S.selPick = null;
  if (!w || uv[0] < 0 || uv[0] > 1 || uv[1] < 0 || uv[1] > 1) { draw(); return; }
  try {
    var cv = document.createElement('canvas'); cv.width = cv.height = 5; var x = cv.getContext('2d', { willReadFrequently: true });
    x.drawImage(el, Math.max(0, Math.min(w - 5, uv[0] * w - 2.5)), Math.max(0, Math.min(h - 5, uv[1] * h - 2.5)), 5, 5, 0, 0, 5, 5);
    var d = x.getImageData(0, 0, 5, 5).data, s3 = [0, 0, 0];
    for (var i = 0; i < d.length; i += 4) { s3[0] += d[i]; s3[1] += d[i + 1]; s3[2] += d[i + 2]; }
    var hex = '#' + s3.map(function (v) { return ('0' + Math.round(v / 25).toString(16)).slice(-2); }).join('');
    var host = hostById(id); if (host) { mark(); host.slC = hex; changed(); return; }
  } catch (er) {}
  draw();
}
function onKey(e) {
  if (S.selPick && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); S.selPick = null; draw(); return; }
  if (!S.selDraw) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); S.selDraw = null; draw(); }
  else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); selPathFinish(); }
  else if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); S.selDraw.pts.pop(); redrawProg(); }
}
export function init() {
  document.addEventListener('dblclick', onDbl, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('pointermove', onHover);
}
