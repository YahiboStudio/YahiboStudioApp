// @ts-nocheck
/* ================================================================
   選択範囲（エフェクトページのプレビュー）：範囲の枠・つまみを描き、ドラッグで動かす・大きさを変える・回す。
   - 枠の中をドラッグ：位置（slX・slY）
   - 四隅・辺の真ん中のつまみ：幅・高さ（slW・slH。中心はそのまま）
   - 上の丸いつまみ：回転（slR）
   値は数値の欄と同じ setProp で入れる（キーフレームがあれば、その時刻のキーフレームになる）。
   重ねる canvas（data-trov）はポインターを受けないので、ドキュメントで先に受けて、枠に当たったときだけ扱う
   ================================================================ */
import { C } from './project';
import { S } from './state';
import { mark, changed } from './store';
import { fxEval } from './fxkf';
import { dv } from './deco';
import { toCanvas } from './tracking';
import { valueAt } from '../core/keyframes';
import { setProp } from './pages/edit';
import { redrawProg } from './engine';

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
  return { cx: a[0], cy: a[1], hw: Math.max(1, dv(p, 'slW') / 200 * a[2]), hh: Math.max(1, dv(p, 'slH') / 200 * a[3]), r: (dv(p, 'slR') + valueAt(c, 'rot', t)) * Math.PI / 180, ell: dv(p, 'slS') === 'ellipse', dw: a[2], dh: a[3] };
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
    x.save(); x.translate(g.cx, g.cy); x.rotate(g.r);
    x.lineWidth = lw; x.strokeStyle = 'rgba(0,0,0,.45)'; x.beginPath(); if (g.ell) x.ellipse(0, 0, g.hw, g.hh, 0, 0, Math.PI * 2); else x.rect(-g.hw, -g.hh, g.hw * 2, g.hh * 2); x.lineWidth = lw * 3; x.stroke();
    x.lineWidth = lw; x.strokeStyle = BLUE; x.stroke();
    /* 楕円は、外側の四角を点線で（つまみの位置が分かるように） */
    if (g.ell) { x.setLineDash([4, 4]); x.globalAlpha = 0.6; x.strokeRect(-g.hw, -g.hh, g.hw * 2, g.hh * 2); x.setLineDash([]); x.globalAlpha = 1; }
    HANDLES.forEach(function (hd) { x.fillStyle = '#fff'; x.fillRect(hd[1] * g.hw - hs / 2, hd[2] * g.hh - hs / 2, hs, hs); x.strokeRect(hd[1] * g.hw - hs / 2, hd[2] * g.hh - hs / 2, hs, hs); });
    var ry = -g.hh - hs * 4; x.beginPath(); x.moveTo(0, -g.hh); x.lineTo(0, ry); x.stroke(); x.beginPath(); x.arc(0, ry, hs * 0.65, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill(); x.stroke();
    /* 名前（枠の左上） */
    var lab = '選択範囲 ' + q.n, tw = x.measureText(lab).width + 10, th = Math.max(16, Math.round(W / 42));
    x.fillStyle = BLUE; x.fillRect(-g.hw - lw / 2, -g.hh - th - hs * 0.8, tw, th); x.fillStyle = '#fff'; x.fillText(lab, -g.hw + 5 - lw / 2, -g.hh - th / 2 - hs * 0.8);
    x.restore();
  });
  x.restore();
}

/** 押した位置で当たるもの：{ q, what: 'move'|'rot'|つまみの名前, g } */
function hitAt(c, px, py, W, H, t) {
  var L = selList(c), hs = Math.max(4, W / 160) * 1.8;
  for (var i = L.length - 1; i >= 0; i--) {
    var g = geoOf(c, L[i], t, W, H), dx = px - g.cx, dy = py - g.cy, ca = Math.cos(-g.r), sa = Math.sin(-g.r), lx = dx * ca - dy * sa, ly = dx * sa + dy * ca;
    if (Math.hypot(lx, ly - (-g.hh - Math.max(4, W / 160) * 4)) < hs) return { q: L[i], what: 'rot', g: g };
    for (var j = 0; j < HANDLES.length; j++) { var hd = HANDLES[j]; if (Math.abs(lx - hd[1] * g.hw) < hs && Math.abs(ly - hd[2] * g.hh) < hs) return { q: L[i], what: hd[0], g: g }; }
    if (Math.abs(lx) <= g.hw && Math.abs(ly) <= g.hh) return { q: L[i], what: 'move', g: g };
  }
  return null;
}

function onDown(e) {
  if (S.page !== 'fx' || e.button !== 0 || S.trSel || S.pDraw) return;
  var ov = document.querySelector('canvas[data-trov]'); if (!ov) return;
  var c = C(ov.dataset.trov); if (!c || !selList(c).length) return;
  var r = ov.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  var k = ov.width / Math.max(1, r.width), W = ov.width, H = ov.height, t = S.t.edit, at = function (ev) { return [(ev.clientX - r.left) * k, (ev.clientY - r.top) * k]; };
  var p0 = at(e), hit = hitAt(c, p0[0], p0[1], W, H, t); if (!hit) return;
  e.preventDefault(); e.stopPropagation();
  var g = hit.g, id = hit.q.id, cr = valueAt(c, 'rot', t) * Math.PI / 180, r0 = g.r * 180 / Math.PI - valueAt(c, 'rot', t);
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
      var a = Math.atan2(p[0] - g.cx, -(p[1] - g.cy)) * 180 / Math.PI - valueAt(c, 'rot', t);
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
  var c = C(ov.dataset.trov); if (!c || !selList(c).length) { if (mon.style.cursor) mon.style.cursor = ''; return; }
  var r = ov.getBoundingClientRect(), k = ov.width / Math.max(1, r.width);
  var hit = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom ? hitAt(c, (e.clientX - r.left) * k, (e.clientY - r.top) * k, ov.width, ov.height, S.t.edit) : null;
  var cur = !hit ? '' : hit.what === 'move' ? 'move' : hit.what === 'rot' ? 'grab' : /^(n|s)$/.test(hit.what) ? 'ns-resize' : /^(w|e)$/.test(hit.what) ? 'ew-resize' : /^(nw|se)$/.test(hit.what) ? 'nwse-resize' : 'nesw-resize';
  mon.querySelectorAll('canvas').forEach(function (cv) { cv.style.cursor = cur; });
}

export function init() {
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('pointermove', onHover);
}
