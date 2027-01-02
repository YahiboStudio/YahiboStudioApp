// @ts-nocheck
/* ================================================================
   3D の操作画面（docs/three-d-plan.md の段階 3）。編集ページ・エフェクトページのプレビューで使う
   - 道具の帯（bar3）：つまみの切り替え・カメラの操作・視点・2 画面・グリッド・簡易表示。3D のクリップかカメラがあるときだけ出す
   - 作業用の視点：プレビューの canvas（いつもカメラの映像）の上か左に、もう 1 枚の canvas（data-v3b）を置いて描く。
     書き出しには関係しない
   - つまみ：位置（3 本の矢印）・回転（3 つの輪）・拡大（3 つの四角）。計算は core/view3d.ts
   座標は、画面の中央が 0、縦 1080 の単位（1 画面を pane と呼び、cam・box（画面上の位置）・k（1 単位の px）を持つ）
   ================================================================ */
import { isModel, modelSize } from '../core/model3';
import { S } from './state';
import { M, C, P, T, cEnd, vTracks } from './project';
import { AFTER, E, contentBox, drawClip, drawTitleClip, redrawProg } from './engine';
import { changed, mark, saveP } from './store';
import { draw } from './render';
import { toast } from './menus';
import { t as tr } from './i18n';
import { A, h } from './util';
import { locked, selIds } from './editOps';
import { PROPS, propPct, propTxt, propVal } from './pages/edit';
import { boundsOf } from './canvasEdit';
import { keyOf } from './keys';
import { wheelPx } from './wheel';
import { paSim } from './fxMotion';
import { applyS, vecS } from '../core/link2';
import { kfIndex, kfList, kfTimes, setKf, setValue, srcTime } from '../core/keyframes';
import { BASE_H, aimOf, apply, camAt, camAxes, inv, is3d, isAux, isCam, isNull3, num3, parentMat, project, worldCam, worldMat } from '../core/scene3';
import { curved, focusDist, shotCam } from '../core/cam3';
import { VIEWS, anglesOf, axesOf, fitTo, hitPlane, moveBy, norm, onAxis, onPlane, orbit, rayAt, segment, turned, unitAt, viewCam, viewDef } from '../core/view3d';
import { hasAt, hasPos, isLight, lightAt } from '../core/light3';
import { camClip, flat3, scene3 } from './three/scene';
import { three } from './three/load';
import { drawPose, poseBtn, poseDrag, poseOn, posePart } from './poseUi';

var AXC = ['#ff5a4f', '#5fd35f', '#4c9dff'], POS = ['x', 'y', 'z'], CPOS = ['cx', 'cy', 'cz'], TPOS = ['tx', 'ty', 'tz'];
var CAMT = { orbit: 1, pan: 1, dolly: 1 };
export function v3s() { return S.v3 || (S.v3 = { tool: 'move', ax: 'local', view: 'cam', last: 'free', two: false, grid: false, wire: false, vs: {} }); }
/** 3D のクリップ・カメラ・ヌルがあるか */
export function has3() { return P.clips.some(function (c) { return is3d(c) || isAux(c); }); }
function on3() { return (S.page === 'edit' || S.page === 'fx') && has3(); }
/** 作業用の視点（出していなければ null） */
function workView() { var s = v3s(); if (!on3()) return null; return s.view !== 'cam' ? s.view : s.two ? s.last : null; }
function vst(v) { var s = v3s(); return s.vs[v] || (s.vs[v] = viewDef(v)); }
function aspect() { var c = document.querySelector('canvas[data-prog]'); return c ? c.width / c.height : 16 / 9; }

/* ---------- 道具の帯 ---------- */
var IC = {
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  rot: '<path d="M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5"/>',
  scale: '<path d="M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7"/>',
  orbit: '<circle cx="12" cy="12" r="3.5"/><path d="M4.5 9C2 11 2 14 6 15.700c4 1.6 10 1.3 13.5-.7M19.5 15c2.5-2 2-5-2-6.7-3.5-1.5-8-1.5-11.5-.3M8 5.500L5.5 8 8 10.5"/>',
  pan: '<path d="M8 12V6a1.5 1.5 0 0 1 3 0v5V4.500a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v8c0 4-2 7-6 7-3 0-4.5-2-6-5l-1.5-3a1.5 1.5 0 0 1 2.5-1.500z"/>',
  dolly: '<path d="M12 21V9M12 9l-4 4M12 9l4 4M5 5h14"/>',
  two: '<rect x="3" y="5" width="18" height="14"/><path d="M12 5v14"/>',
  grid: '<path d="M8 6h8l5 13H3zM6.5 10.500h11M5 15h14M12 6v13"/>',
  wire: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.5 8-4.500M12 12v9"/>',
  fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><rect x="9" y="9" width="6" height="6"/>',
};
function b3(k, lb, act, v, on, key) { var n = lb + (key && keyOf(key) ? '（' + keyOf(key) + ' キー）' : ''); return '<button class="v3i" aria-label="' + lb + '" title="' + n + '"' + (on == null ? '' : ' aria-pressed="' + !!on + '"') + A(act, v) + '><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[k] + '</svg></button>'; }
export function bar3() {
  if (!has3()) return '';
  var s = v3s(), tb = function (k, lb, key) { return b3(k, lb, 'v3tool', k, s.tool === k, key); }, sp = '<span class="vsep"></span>';
  return '<div class="v3bar" role="toolbar" aria-label="3D の操作">' + poseBtn() + tb('move', '位置を動かす', 'v3Move') + tb('rot', '回転する', 'v3Rot') + tb('scale', '拡大・縮小する', 'v3Scl') +
    '<select class="inp" data-in="v3ax" aria-label="つまみの向き" title="つまみの向き">' + [['local', 'クリップの向き'], ['world', '空間の向き'], ['view', '画面の向き']].map(function (x) { return '<option value="' + x[0] + '"' + (s.ax === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>' + sp +
    tb('orbit', 'カメラを回り込ませる', 'v3Cam') + tb('pan', 'カメラを上下左右に動かす', 'v3Cam') + tb('dolly', 'カメラを前後に動かす', 'v3Cam') + (P.clips.some(isCam) ? '' : '<button class="b s"' + A('shapeAdd', 'cam3') + '>カメラを追加</button>') + sp +
    '<select class="inp" data-in="v3view" aria-label="視点" title="視点">' + VIEWS.map(function (x) { return '<option value="' + x[0] + '"' + (s.view === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>' +
    b3('two', '2 画面で表示', 'v3two', undefined, s.two, 'v3Two') + b3('grid', 'グリッドを表示', 'v3grid', undefined, s.grid, 'v3Grid') + b3('wire', '簡易表示（枠だけ）', 'v3wire', undefined, s.wire) + b3('fit', '全体が入る視点にする', 'v3fit', undefined, null, 'v3Fit') + '</div>';
}
/** 作業用の視点の canvas（プレビューの .mon の中に置く） */
export function canvas3() { var v = workView(); return v ? '<canvas data-v3b class="v3b' + (v3s().two ? ' half' : '') + '"></canvas>' : ''; }
export function monCls3() { return workView() && v3s().two ? ' v3two' : ''; }

export var ACT3 = {
  v3tool: function (v) { v3s().tool = v; draw(); },
  v3two: function () { var s = v3s(); s.two = !s.two; if (s.two && s.view !== 'cam') { s.last = s.view; } draw(); },
  v3grid: function () { var s = v3s(); s.grid = !s.grid; draw(); },
  v3wire: function () { var s = v3s(); s.wire = !s.wire; if (s.wire && !workView()) toast('簡易表示は、カメラ以外の視点で使えます'); draw(); },
  v3fit: function () { var v = workView(); if (!v) return toast('カメラ以外の視点を選ぶと、全体を表示できます'); v3s().vs[v] = fitTo(v, vst(v), allPts(), viewAspect()); redrawProg(); },
  v3Move: function () { ACT3.v3tool('move'); }, v3Rot: function () { ACT3.v3tool('rot'); }, v3Scl: function () { ACT3.v3tool('scale'); },
  v3Cam: function () { var L = ['orbit', 'pan', 'dolly']; ACT3.v3tool(L[(L.indexOf(v3s().tool) + 1) % 3]); },
  v3View: function () { var s = v3s(); setView(s.view === 'cam' ? s.last : 'cam'); },
  v3Two: function () { ACT3.v3two(); }, v3Grid: function () { ACT3.v3grid(); }, v3Fit: function () { ACT3.v3fit(); },
};
export function setView(v) { var s = v3s(); s.view = v; if (v !== 'cam') s.last = v; draw(); }
/** キーの動作（3D のものがないときは何もしない） */
export function key3(a) { if (!has3()) return; if (ACT3[a]) ACT3[a](); }

/* ---------- 画面（pane） ---------- */
function live(c) { var k = T(c.tr), x = S.t.edit; return k && !k.hide && x >= c.start - 1e-9 && x < cEnd(c); }
/** いま映っている 3D のクリップ（下のトラックから） */
function clips3() { var o = []; vTracks().slice().reverse().forEach(function (k) { P.clips.forEach(function (c) { if (c.tr === k.id && is3d(c) && live(c)) o.push(c); }); }); return o; }
function viewAspect() { var v = document.querySelector('canvas[data-v3b]'); return v && v.offsetHeight ? v.offsetWidth / v.offsetHeight : aspect(); }
function mk(cv, cam, work, b) { return { cv: cv, cam: cam, work: work, x: b[0], y: b[1], w: b[2], h: b[3], k: b[3] / BASE_H }; }
function camPane(cv) { var b = contentBox(cv), r = cv.getBoundingClientRect(), k = r.width / Math.max(1, cv.offsetWidth); return mk(cv, shotCam(camClip(S.t.edit), S.t.edit, aspect(), C), false, [r.left + (b[0] - cv.offsetLeft) * k, r.top + (b[1] - cv.offsetTop) * k, b[2] * k, b[3] * k]); }
function workPane(cv) { var v = workView(), r = cv.getBoundingClientRect(); return mk(cv, viewCam(v, vst(v)), v, [r.left, r.top, r.width, r.height]); }
function paneAt(el) { var cv = el && el.closest && el.closest('canvas[data-prog],canvas[data-v3b]'); if (!cv || !on3()) return null; return cv.hasAttribute('data-v3b') ? workPane(cv) : camPane(cv); }
function ptOf(p, e) { return [(e.clientX - p.x - p.w / 2) / p.k, (e.clientY - p.y - p.h / 2) / p.k]; }
var add = function (a, b, k) { return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]; }, sub = function (a, b) { return add(a, b, -1); }, dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
var cross = function (a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; };

/** 選んでいるもの（いま動かせるもの） */
function sel3() { var c = C(S.sel[0]); return c && (is3d(c) || isAux(c)) && !(isLight(c) && !hasPos(c)) && live(c) && !locked(c) ? c : null; }
/* 3D でないクリップ（映像・画像・テロップ）：動きの通り道と点だけを、いつものプレビューに出す（z = 0 の面） */
function is2(c) { return !is3d(c) && !isAux(c); }
function sel2() { if (S.page !== 'edit' && S.page !== 'fx') return null; var c = C(S.sel[0]); return c && is2(c) && (c.type === 'media' || c.type === 'title' && c.st !== 'credit') && live(c) && !locked(c) && picked() && pathOf(c).length > 1 ? c : null; }
function pane2(cv) { var p = camPane(cv); p.cam = shotCam(null, S.t.edit, aspect(), C); return p; }
export function wm(c, t, cam) { return worldMat(c, t == null ? S.t.edit : t, aspect(), C, cam ? camAxes(cam) : null); }
/** 回転の中心（つまみを出す所）。カメラは、カメラの位置 */
function pivot(c, t) { t = t == null ? S.t.edit : t; if (is2(c)) { var q2 = applyS(paSim(c, t), num3(c, 'x', t) * aspect(), num3(c, 'y', t)); return [q2[0] / 100 * BASE_H, q2[1] / 100 * BASE_H, 0]; } if (hasPos(c)) return worldCam(c, t, aspect(), C).pos; return apply(wm(c, t), [num3(c, 'apx', t), num3(c, 'apy', t), num3(c, 'apz', t)]); }
export function sizeOf(c) { return modelSize(c, S.t.edit, c.m && (M(c.m) || {}).glb); }
/* 3D の物の、箱の角 8 つ */
function box8(c, cam) { var s = sizeOf(c), m = wm(c, null, cam), o = []; [-1, 1].forEach(function (z) { [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (p) { o.push(apply(m, [p[0] * s[0] / 2, p[1] * s[1] / 2, z * s[2] / 2])); }); }); return o; }
/** クリップの絵の四隅（空間の座標） */
/* つまみ用：拡大率が 1% 未満のものは、少し大きく（映像などは 10%、文字は 60%）あるとみなす（一点に潰れて触れなくならないように。絵は変えない） */
function gripOf(c) { return c.type === 'title' ? 60 : 10; }
function grip(c) {
  if (hasPos(c) || !(num3(c, 'scale', S.t.edit) < 1)) return c; var kf = c.kf ? Object.assign({}, c.kf) : null; if (kf) delete kf.scale;
  return Object.assign({}, c, { scale: gripOf(c), kf: kf });
}
function corners(c, cam) {
  if (isModel(c)) { var s3 = sizeOf(c), m3 = wm(c, null, cam); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (p) { return apply(m3, [p[0] * s3[0] / 2, p[1] * s3[1] / 2, 0]); }); }
  var ar = aspect(), W = BASE_H * ar, b = isNull3(c) ? null : boundsOf(flat3(c), ar), m = wm(c, null, cam);
  var q = isNull3(c) ? [-50, -50, 50, 50] : b ? [(b[0] - .5) * W, (b[1] - .5) * BASE_H, (b[0] + b[2] - .5) * W, (b[1] + b[3] - .5) * BASE_H] : null;
  return q && [[q[0], q[1], 0], [q[2], q[1], 0], [q[2], q[3], 0], [q[0], q[3], 0]].map(function (p) { return apply(m, p); });
}
function allPts() {
  var W = BASE_H * aspect() / 2, H = BASE_H / 2, L = [[-W, -H, 0], [W, H, 0]], t = S.t.edit; clips3().forEach(function (c) { L = L.concat(corners(c) || []); });
  P.clips.forEach(function (c) { if (!live(c)) return; if (isNull3(c)) L.push(pivot(c)); if (hasPos(c)) { var k = worldCam(c, t, aspect(), C); L.push(k.pos); if (hasAt(c)) L.push(k.at); } });
  return L;
}

/* ---------- 描く ---------- */
function pen(x, p, kx) { /* 画面の px で線の太さをそろえて描く。kx：1 単位の canvas の px */
  var W = x.canvas.width / 2, H = x.canvas.height / 2, d = kx / p.k, at = function (q) { return [W + q[0] * kx, H + q[1] * kx]; };
  var o = { d: d, at: at,
    seg: function (a, b, col, w) { var s = segment(p.cam, a, b); if (!s) return; var u = at([s[0], s[1]]), v = at([s[2], s[3]]); x.beginPath(); x.moveTo(u[0], u[1]); x.lineTo(v[0], v[1]); x.lineWidth = (w || 1) * d; x.strokeStyle = col; x.stroke(); },
    loop: function (L, col, w) { L.forEach(function (q, i) { o.seg(q, L[(i + 1) % L.length], col, w); }); },
    dot: function (q, r, fill, sq, edge) { var u = project(p.cam, q); if (!u) return null; u = at(u); x.beginPath(); if (sq) x.rect(u[0] - r * d, u[1] - r * d, 2 * r * d, 2 * r * d); else x.arc(u[0], u[1], r * d, 0, Math.PI * 2); if (fill) { x.fillStyle = fill; x.fill(); } x.lineWidth = 1.25 * d; x.strokeStyle = edge || 'rgba(0,0,0,.6)'; x.stroke(); return u; } };
  return o;
}
function gridOf(o, v, dark) {
  /* 床（画面の下端の高さ）の格子。平行な視点では、その面の格子 */
  var pl = v === 'front' || v === 'back' ? [0, 1, 2, 0] : v === 'left' || v === 'right' ? [2, 1, 0, 0] : [0, 2, 1, v === 'top' || v === 'bottom' ? 0 : BASE_H / 2], N = 5000, st = 500;
  var pt = function (a, b) { var q = [0, 0, 0]; q[pl[0]] = a; q[pl[1]] = b; q[pl[2]] = pl[3]; return q; }, c = dark ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.3)';
  for (var i = -N; i <= N; i += st) { o.seg(pt(i, -N), pt(i, N), i ? c : AXC[pl[1]], i ? 1 : 1.25); o.seg(pt(-N, i), pt(N, i), i ? c : AXC[pl[0]], i ? 1 : 1.25); }
}
export function pathKeys(c) { return hasPos(c) ? CPOS : POS; }
export function pathOf(c) { return timesOf(c, pathKeys(c)); }
function timesOf(c, K) { var L = []; K.forEach(function (k) { if ((kfList(c, k) || []).length > 1) kfTimes(c, k).forEach(function (t) { if (!L.some(function (u) { return Math.abs(u - t) < 1e-3; })) L.push(t); }); }); return L.sort(function (a, b) { return a - b; }); }
/* 曲線の手（core/cam3.ts の o・i）。{ t 時刻, s 'o'・'i', O キーフレームの点, p 手の先 } */
function kfAt3(c, k, t) { var i = kfIndex(c, k, srcTime(c, t)); return i < 0 ? null : { i: i, q: c.kf[k][i] }; }
function linear3(c, t, l) { var v = hasPos(c) ? l : [l[0] / 100 * BASE_H * aspect(), l[1] / 100 * BASE_H, l[2]], m = is2(c) ? null : parentMat(c, t, aspect(), C); return m ? sub(apply(m, v), apply(m, [0, 0, 0])) : v; }
function handles(c) {
  var K = pathKeys(c), L = curved(c, K) ? pathOf(c) : [], out = [];
  L.forEach(function (t, j) { ['i', 'o'].forEach(function (s) { if (s === 'i' ? !j : j === L.length - 1) return; var v = K.map(function (k) { var a = kfAt3(c, k, t); return a && a.q[s] || 0; }), O = pivot(c, t); out.push({ t: t, s: s, O: O, p: add(O, linear3(c, t, v), 1) }); }); }); return out;
}
/* 空間での動き d を、クリップの値での動きに直す */
function inner(c, t, d) { if (is2(c)) { var v2 = vecS(paSim(c, t), d[0], d[1]); return [v2[0] / (BASE_H * aspect()) * 100, v2[1] / BASE_H * 100, 0]; } if (!hasPos(c)) return moveBy(c, t, aspect(), C, d); var m = parentMat(c, t, aspect(), C), q = m && inv(m); return q ? sub(apply(q, d), apply(q, [0, 0, 0])) : d; }
/* 手を、空間での向き d に向ける */
function setHandle(c, t, s, d) { var l = inner(c, t, d); pathKeys(c).forEach(function (k, i) { var a = kfAt3(c, k, t); if (!a) return; var n = c.kf[k].slice(), o = Object.assign({}, a.q); o[s] = +l[i].toFixed(4); n[a.i] = o; c.kf[k] = n; }); }
/* 通り道の形（空間の座標）。再生中は毎フレーム計算し直さず、0.5 秒ごとに作り直す */
var PC = null;
/* 通り道を出すのは、自分で選んだクリップだけ。エフェクトページで何も選んでいないときに、画面が代わりに選んだものには出さない */
var AUTO = null;
export function autoSel3(a) { AUTO = a; }
/** すでに選ばれているクリップを、あらためて押した */
export function pick3() { if (AUTO && AUTO === S.sel) { AUTO = null; redrawProg(); } }
/* 3D のクリップ・カメラなどは、つまみが出ているので、いつでも通り道も出す */
function picked() { return !(S.page === 'fx' && AUTO && AUTO === S.sel) || !!sel3(); }
/* 目標点の通り道（カメラ・ライト）：動く線と、キーフレームの時刻の小さな点。目標点はつまみで動かす */
var PT = null;
function drawAim(o, c) {
  if (!hasPos(c) || !hasAt(c)) return; var now = Date.now();
  if (!(E.playing && PT && PT.id === c.id && now - PT.at < 500)) {
    var L = timesOf(c, TPOS), f = function (t) { return worldCam(c, t, aspect(), C).at; }, n = Math.min(120, L.length * 24), l = [];
    if (L.length > 1) for (var i = 0; i <= n; i++) l.push(f(L[0] + (L[L.length - 1] - L[0]) * i / n));
    PT = { id: c.id, at: now, l: l, p: L.length > 1 ? L.map(f) : [] };
  }
  PT.l.forEach(function (q, i) { if (i) o.seg(PT.l[i - 1], q, '#ffd21f', 1.25); }); PT.p.forEach(function (q) { o.dot(q, 3, '#ffd21f'); });
}
function pathShape(c) {
  var now = Date.now(); if (E.playing && PC && PC.id === c.id && now - PC.at < 500) return PC;
  var L = pathOf(c), a = L[0], b = L[L.length - 1], n = Math.min(120, L.length * 24), l = []; if (L.length < 2) return null;
  for (var i = 0; i <= n; i++) l.push(pivot(c, a + (b - a) * i / n));
  return (PC = { id: c.id, at: now, l: l, pts: L.map(function (t) { return { t: t, p: pivot(c, t) }; }) });
}
function drawPath(o, c) {
  if (!picked()) return; drawAim(o, c); var s = pathShape(c), near = E.playing ? 0.08 : 0.02; if (!s) return;
  s.l.forEach(function (q, i) { if (i) o.seg(s.l[i - 1], q, '#ffd21f', 1.25); });
  if (!E.playing) handles(c).forEach(function (q) { o.seg(q.O, q.p, '#fff', 1); o.dot(q.p, 3.5, HOT === 'h' + q.t + q.s ? '#ffd21f' : '#4c9dff'); });
  s.pts.forEach(function (q) { var h = HOT === 'kf' + q.t; o.dot(q.p, h ? 5 : 3.5, h || Math.abs(q.t - S.t.edit) < near ? '#ffd21f' : '#fff', 1); });
}
/* 押した所にいちばん近い点。重なっているときは、再生ヘッドに近い時刻のもの */
function keyAt(p, c, near) {
  var best = null, bd = 1e9; if (!picked()) return null; pathOf(c).forEach(function (t, i, L) { if (L.length < 2 || !near(pivot(c, t))) return; var d = Math.abs(t - S.t.edit); if (d < bd) { bd = d; best = { k: 'kf', c: c, t: t }; } }); return best;
}
function handleAt3(c, near) { var L = picked() ? handles(c) : []; for (var i = 0; i < L.length; i++) if (near(L[i].p)) return { k: 'h', c: c, t: L[i].t, s: L[i].s, O: L[i].O, p: L[i].p }; return null; }
function camShape(o, c, sel) {
  var ar = aspect(), k = worldCam(c, S.t.edit, ar, C), ax = camAxes(k), D = Math.max(200, dot(sub(k.at, k.pos), ax[2])), hh = Math.tan(k.fov * Math.PI / 360), col = sel ? '#ffd21f' : '#b9b9b9';
  var rect = function (z, hz) { return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (s) { return add(add(add(k.pos, ax[2], z), ax[0], s[0] * hz * ar), ax[1], s[1] * hz); }); };
  var far = rect(D, hh * D), box = rect(-160, 60), bx2 = rect(0, 60); o.loop(far, col, 1);
  if (k.ortho) rect(0, hh * D).forEach(function (q, i) { o.seg(q, far[i], col, 1); }); else far.forEach(function (q) { o.seg(k.pos, q, col, 1); });
  o.loop(box, col, 1.25); o.loop(bx2, col, 1.25); box.forEach(function (q, i) { o.seg(q, bx2[i], col, 1.25); });
  /* ピントの面（被写界深度） */
  if (sel && c.df && !k.ortho) { var fd = focusDist(c, k, S.t.edit, ar, C), fp = rect(fd, hh * fd); o.loop(fp, '#4fc3f7', 1.5); o.seg(fp[0], fp[2], 'rgba(79,195,247,.45)', 1); o.seg(fp[1], fp[3], 'rgba(79,195,247,.45)', 1); }
  if (!c.c1) { o.seg(k.pos, k.at, col, 1); o.dot(k.at, 5, sel ? '#ffd21f' : '#777'); }
  o.dot(k.pos, 5, col, 1);
}
/* ライトの形：平行光は向きの線、スポットライトは円すい、点光源は光の筋 */
function lightShape(o, c, sel) {
  var l = lightAt(c, S.t.edit, aspect(), C), col = sel ? '#ffd21f' : '#d9c27a', k = { pos: l.pos, at: l.at, roll: 0, fov: 50, ortho: false }, ax = camAxes(k), r = 45, D = Math.hypot.apply(null, sub(l.at, l.pos));
  var circ = function (O, rad, n) { var L = []; for (var i = 0; i < n; i++) { var w = i / n * Math.PI * 2; L.push(add(add(O, ax[0], Math.cos(w) * rad), ax[1], Math.sin(w) * rad)); } return L; };
  if (l.k === 'point') { for (var i = 0; i < 3; i++) { var a = [0, 0, 0]; a[i] = 1; o.seg(add(l.pos, a, -r * 1.6), add(l.pos, a, r * 1.6), col, 1.25); } }
  if (l.k === 'dir') { circ(l.pos, r, 4).forEach(function (q) { o.seg(q, add(q, ax[2], Math.min(D, 260)), col, 1.25); }); o.loop(circ(l.pos, r, 20), col, 1.25); }
  if (l.k === 'spot') { var e = circ(l.at, Math.tan(Math.min(1.35, l.ang)) * D, 32); if (sel) o.loop(e, col, 1); else o.loop(e = circ(add(l.pos, ax[2], 200), Math.tan(Math.min(1.35, l.ang)) * 200, 20), col, 1); [0, e.length / 4, e.length / 2, e.length * 3 / 4].forEach(function (i) { o.seg(l.pos, e[i], col, 1); }); }
  if (l.k !== 'point' && sel) { o.seg(l.pos, l.at, col, 1); o.dot(l.at, 5, '#ffd21f'); }
  o.dot(l.pos, 6, l.col, 0, col);
}
/** つまみの形：軸の先・輪（空間の座標）。見えないときは null */
function gizmo(p, c) {
  if (isCam(c) && !p.work && camClip(S.t.edit) === c) return null;
  var O = pivot(c), q = project(p.cam, O); if (!q) return null;
  var tool = v3s().tool; if (CAMT[tool] || hasPos(c)) tool = 'move';
  var u = unitAt(p.cam, O) / p.k, ax = axesOf(hasPos(c) && v3s().ax === 'local' ? 'world' : tool === 'scale' ? 'local' : v3s().ax, hasPos(c) ? null : wm(grip(c)), p.cam), R = 74 * u;
  return { tool: tool, O: O, ax: ax, R: R, tips: ax.map(function (a) { return add(O, a, R); }), see: ax.map(function (a) { var e = project(p.cam, add(O, a, R)); return !!e && Math.hypot(e[0] - q[0], e[1] - q[1]) * p.k > 12; }), scr: q };
}
function ring(g, i) { var a = g.ax[(i + 1) % 3], b = g.ax[(i + 2) % 3], L = []; for (var j = 0; j < 48; j++) { var w = j / 24 * Math.PI; L.push(add(add(g.O, a, Math.cos(w) * g.R), b, Math.sin(w) * g.R)); } return L; }
var HOT = null;
function drawGizmo(x, o, p, c) {
  var g = gizmo(p, c); if (!g) return; var col = function (i) { return HOT === 'g' + i ? '#fff' : AXC[i]; }, eye = camAxes(p.cam)[2];
  if (g.tool === 'rot') { [0, 1, 2].forEach(function (i) { var L = ring(g, i); L.forEach(function (q, j) { var back = dot(sub(q, g.O), p.cam.ortho ? eye : norm(sub(g.O, p.cam.pos))) > g.R * 0.02; x.globalAlpha = back ? 0.3 : 1; o.seg(q, L[(j + 1) % 48], col(i), HOT === 'g' + i ? 3 : 2); }); }); x.globalAlpha = 1; o.dot(g.O, 3, '#fff'); return; }
  [0, 1, 2].forEach(function (i) {
    if (!g.see[i] || g.tool === 'scale' && i === 2) return; o.seg(g.O, g.tips[i], 'rgba(0,0,0,.45)', 4); o.seg(g.O, g.tips[i], col(i), 2);
    if (g.tool === 'scale') { o.dot(g.tips[i], 4, col(i), 1); return; }
    var a = o.at(project(p.cam, g.tips[i])), b = o.at(g.scr), l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, ux = (a[0] - b[0]) / l * o.d, uy = (a[1] - b[1]) / l * o.d;
    x.beginPath(); x.moveTo(a[0] + ux * 7, a[1] + uy * 7); x.lineTo(a[0] - ux * 5 - uy * 5, a[1] - uy * 5 + ux * 5); x.lineTo(a[0] - ux * 5 + uy * 5, a[1] - uy * 5 - ux * 5); x.closePath(); x.fillStyle = col(i); x.fill();
  });
  o.dot(g.O, 4, HOT === 'gc' ? '#ffd21f' : '#fff', 1);
}
function drawSel3(x, o, p, c) {
  if (poseOn(c)) return drawPose(x, o, p, c, HOT);
  if (!hasPos(c)) { var L = corners(grip(c), shotCam(camClip(S.t.edit), S.t.edit, aspect(), C)); if (L) { o.loop(L, 'rgba(0,0,0,.45)', 3); o.loop(L, '#fff', 1.25); if (!isNull3(c)) L.forEach(function (q) { o.dot(q, 3, '#fff', 0, '#2f6f73'); }); } }
  drawPath(o, c); drawGizmo(x, o, p, c);
}
function label(x, d, s) { x.font = 500 + ' ' + 11 * d + 'px sans-serif'; var w = x.measureText(s).width; x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(8 * d, 8 * d, w + 12 * d, 20 * d); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(s, 14 * d, 18.5 * d); }
function drawWork(cv) {
  var d = window.devicePixelRatio || 1, r = cv.getBoundingClientRect(), W = Math.round(r.width * d), H = Math.round(r.height * d); if (W < 4 || H < 4) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  var x = cv.getContext('2d'), p = workPane(cv), o = pen(x, p, H / BASE_H), s = v3s(), L = clips3(), sc = sel3(), real = shotCam(camClip(S.t.edit), S.t.edit, aspect(), C);
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.fillStyle = '#2a2a2a'; x.fillRect(0, 0, W, H);
  if (s.grid) gridOf(o, p.work, true);
  var fw = BASE_H * aspect() / 2, fh = BASE_H / 2; o.loop([[-fw, -fh, 0], [fw, -fh, 0], [fw, fh, 0], [-fw, fh, 0]], 'rgba(255,255,255,.35)', 1);
  if (!s.wire && L.length) {
    var lib = three(function () { if (!E.playing) redrawProg(); });
    if (lib) { var k = Math.min(1, 1280 / Math.max(W, H)), iw = 960, ih = Math.round(960 / aspect());
      var out = scene3(lib, L, S.t.edit, iw, ih, function (c, i) { var v = SH[i] || (SH[i] = document.createElement('canvas')); v.width = iw; v.height = ih; (c.type === 'title' ? drawTitleClip : drawClip)(v.getContext('2d'), iw, ih, flat3(c), S.t.edit); return v; }, function (x2, w2, h2, c2, t2) { (c2.type === 'title' ? drawTitleClip : drawClip)(x2, w2, h2, c2, t2); }, { pre: 'v', cam: p.cam, size: [Math.round(W * k), Math.round(H * k)] });
      if (out) x.drawImage(out, 0, 0, W, H); }
  }
  L.forEach(function (c) { if (c !== sc) { var q = corners(c, real); if (q) o.loop(q, s.wire ? '#9fb7ba' : 'rgba(255,255,255,.28)', 1); } });
  marks(o, sc, true); if (sc) { if (E.playing) drawPath(o, sc); else drawSel3(x, o, p, sc); }
  var nm = VIEWS.filter(function (v) { return v[0] === p.work; })[0]; label(x, d, tr(nm[1]));
}
var SH = [];
/* ヌルとカメラの目印 */
function marks(o, sc, work) {
  P.clips.forEach(function (c) { if (!live(c)) return; if (isCam(c) && work) camShape(o, c, c === sc); else if (isLight(c)) { if (hasPos(c)) lightShape(o, c, c === sc); } else if (isNull3(c) && c !== sc) { var q = corners(c); if (q) o.loop(q, '#e0a84a', 1.25); } });
}
export function draw3ui() {
  if (!E.playing) PC = PT = null;
  var c2 = sel2(); if (!on3() && !c2) return;
  if (on3()) [].forEach.call(document.querySelectorAll('canvas[data-v3b]'), drawWork);
  if (S.selDraw || document.body.classList.contains('cpkpicking')) return;
  if (on3() && v3s().view !== 'cam' && !v3s().two) return;
  [].forEach.call(document.querySelectorAll('canvas[data-progtop]'), function (t2) {
    var base = t2.previousElementSibling; if (!base || !base.hasAttribute('data-prog')) return;
    var p = c2 ? pane2(base) : camPane(base), x = t2.getContext('2d'); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); var o = pen(x, p, t2.height / BASE_H), sc = sel3();
    if (c2) drawPath(o, c2); if (E.playing || !on3()) { if (sc) drawPath(o, sc); x.restore(); return; } if (c2) p = camPane(base), o = pen(x, p, t2.height / BASE_H);
    if (v3s().grid) gridOf(o, 'free', false); if (sc || v3s().grid) marks(o, sc, false); if (sc) drawSel3(x, o, p, sc); x.restore();
  });
}
/** 3D のクリップの枠（画面の割合。四隅の並びは canvasEdit の枠と同じ 0・2・4・6） */
export function quad3(c, ar, cam) {
  var L = corners(c, cam || shotCam(camClip(S.t.edit), S.t.edit, ar, C)); if (!L) return null; cam = shotCam(camClip(S.t.edit), S.t.edit, ar, C);
  var q = L.map(function (v) { var u = project(cam, v); return u && [0.5 + u[0] / (BASE_H * ar), 0.5 + u[1] / BASE_H]; }); if (!q.every(Boolean)) return null;
  return [q[0], q[0], q[1], q[1], q[2], q[2], q[3], q[3]];
}

/* ---------- 当たり判定 ---------- */
/* 点を囲む凸の形（時計回り） */
function hull(P2) { var p = P2.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), half = function (L) { var o = []; L.forEach(function (q) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (q[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (q[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(q); }); o.pop(); return o; }; return half(p).concat(half(p.reverse())); }
/** 3D のクリップの絵に当たるか（当たれば、カメラからの遠さ） */
function hitClip(cam, pt, c) {
  if (isModel(c)) { var q8 = box8(c, shotCam(camClip(S.t.edit), S.t.edit, aspect(), C)).map(function (v) { return project(cam, v); }); if (!q8.every(Boolean)) return null; var h8 = hull(q8); return h8.every(function (a, i) { var b = h8[(i + 1) % h8.length]; return (b[0] - a[0]) * (pt[1] - a[1]) - (b[1] - a[1]) * (pt[0] - a[0]) >= -1e-6; }) ? Math.min.apply(0, q8.map(function (v) { return v[2]; })) : null; }
  var ar = aspect(), W = BASE_H * ar, h3 = hitPlane(rayAt(cam, pt[0], pt[1]), wm(c, null, shotCam(camClip(S.t.edit), S.t.edit, ar, C))); if (!h3) return null;
  var b = boundsOf(flat3(c), ar), fx = h3.p[0] / W + .5, fy = h3.p[1] / BASE_H + .5;
  return b && fx >= b[0] && fy >= b[1] && fx <= b[0] + b[2] && fy <= b[1] + b[3] ? h3.far : null;
}
/** list の中で、いちばん手前に当たるもの。fx・fy：カメラの画面の割合 */
export function hit3(list, fx, fy, ar) { return nearest(shotCam(camClip(S.t.edit), S.t.edit, ar, C), [(fx - .5) * BASE_H * ar, (fy - .5) * BASE_H], list); }
function nearest(cam, pt, list) { var best = null, d = 1e12; list.forEach(function (c) { var f = hitClip(cam, pt, c); if (f != null && f <= d + 1e-6) { d = f; best = c; } }); return best; }
function toSeg(q, a, b) { var dx = b[0] - a[0], dy = b[1] - a[1], u = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(q[0] - a[0] - dx * u, q[1] - a[1] - dy * u); }
/** つまみ・経路の点・目標点など。{ k 種類, … } か null */
function partAt(p, pt, slack) {
  var c = sel3(); if (!c) return null; var tol = (slack || 8) / p.k, near = function (v, r) { var q = project(p.cam, v); return q && Math.hypot(q[0] - pt[0], q[1] - pt[1]) <= tol * (r || 1); };
  if (poseOn(c)) return E.playing ? null : posePart(p, pt, slack || 8, c);
  var cam = hasPos(c);
  /* 再生中と、映しているカメラそのもの（カメラの映像の上）では、通り道の点だけ */
  if (E.playing || isCam(c) && !p.work && camClip(S.t.edit) === c) return (E.playing ? null : handleAt3(c, near)) || keyAt(p, c, near);
  if (hasAt(c) && near(worldCam(c, S.t.edit, aspect(), C).at)) return { k: 'at', c: c };
  var g = gizmo(p, c);
  if (g) {
    /* 再生ヘッドがキーフレームの上にあるときは、まん中のつまみで、その点だけを動かす */
    var on = g.tool === 'move' && group(c).length < 2 && near(g.O) && picked() ? pathOf(c) : [], at0 = on.length > 1 ? on.filter(function (t) { return Math.abs(t - S.t.edit) < 1e-3; }) : [];
    if (at0.length) return { k: 'kf', c: c, t: at0[0] };
    if (g.tool !== 'rot' && near(g.O)) return { k: 'gc', c: c, g: g };
    if (g.tool === 'rot') { var bi = -1, bd = tol; [0, 1, 2].forEach(function (i) { var L = ring(g, i).map(function (v) { return project(p.cam, v); }); L.forEach(function (a, j) { var b = L[(j + 1) % 48]; if (!a || !b) return; var e = toSeg(pt, a, b) + (a[2] > g.scr[2] ? tol * .4 : 0); if (e < bd) { bd = e; bi = i; } }); }); if (bi >= 0) return { k: 'g' + bi, i: bi, c: c, g: g }; }
    else for (var i = 0; i < 3; i++) { if (!g.see[i] || g.tool === 'scale' && i === 2) continue; var e2 = project(p.cam, g.tips[i]); if (e2 && toSeg(pt, g.scr, e2) < tol) return { k: 'g' + i, i: i, c: c, g: g }; }
  }
  var hk = handleAt3(c, near) || keyAt(p, c, near); if (hk) return hk;
  if (!cam && !isNull3(c)) { var q4 = corners(grip(c), shotCam(camClip(S.t.edit), S.t.edit, aspect(), C)); if (q4 && q4.some(function (v) { return near(v); })) return { k: 'cn', c: c }; }
  return null;
}
function iconAt(p, pt, slack) {
  var tol = (slack || 10) / p.k, r = null; P.clips.forEach(function (c) { if (!live(c) || locked(c) || !(isNull3(c) || isLight(c) && hasPos(c) || p.work && isCam(c))) return; var L = isNull3(c) ? (corners(c) || []).map(function (v) { return project(p.cam, v); }) : [], q = project(p.cam, pivot(c)); if (q && Math.hypot(q[0] - pt[0], q[1] - pt[1]) <= tol) r = c; if (L.length && L.every(Boolean)) L.forEach(function (a, i) { if (toSeg(pt, a, L[(i + 1) % 4]) < tol * .6) r = c; }); });
  return r;
}

/* ---------- 値を変える ---------- */
function put(c, k, v) {
  if (['rot', 'rx', 'ry'].indexOf(k) >= 0 && !kfList(c, k)) v = ((v + 180) % 360 + 360) % 360 - 180;
  setValue(c, k, S.t.edit, +v.toFixed(2)); if (!PROPS[k]) return; var n = propVal(c, k);
  [].forEach.call(document.querySelectorAll('[data-k="' + k + '"][data-cid="' + c.id + '"]'), function (e) { if (e.tagName === 'INPUT' && e.type === 'range') { e.value = n; e.style.setProperty('--p', propPct(k, n) + '%'); } else if (e.hasAttribute('data-hot')) { e.firstChild.nodeValue = propTxt(k, n); e.setAttribute('aria-valuenow', n); } });
}
/** 親の中での動き */
function localD(c, d) { var m = parentMat(c, S.t.edit, aspect(), C), q = m && inv(m); return q ? sub(apply(q, d), apply(q, [0, 0, 0])) : d; }
function starts(L) { return L.map(function (c) { return { c: c, v: (hasPos(c) ? CPOS.concat(TPOS) : POS).map(function (k) { return hasPos(c) ? camVal(c, k) : num3(c, k, S.t.edit); }) }; }); }
function camVal(c, k) { var q = camAt(c, S.t.edit, aspect()), i = CPOS.indexOf(k); return i >= 0 ? q.pos[i] : num3(c, k, S.t.edit); }
/** 始めの値から d だけ動かす。only：カメラの 'at' 目標点だけ */
function shift(L, d, only) {
  L.forEach(function (o) {
    var l = hasPos(o.c) ? localD(o.c, d) : moveBy(o.c, S.t.edit, aspect(), C, d);
    if (only === 'at') { TPOS.forEach(function (k, i) { if (Math.abs(l[i]) > 1e-6) put(o.c, k, o.v[3 + i] + l[i]); }); return; }
    (hasPos(o.c) ? CPOS : POS).forEach(function (k, i) { if (Math.abs(l[i]) > 1e-6 || kfList(o.c, k)) put(o.c, k, o.v[i] + l[i]); });
  });
}
/** 一緒に動かすもの（親も選んでいるものは、親に付いて動くので除く） */
function group(c) { var L = S.sel.map(C).filter(function (x) { return x && (is3d(x) || isNull3(x)) && live(x) && !locked(x); }); if (hasPos(c) || L.indexOf(c) < 0) return [c]; return L.filter(function (x) { for (var q = x.par && C(x.par), n = 0; q && n < 32; q = q.par && C(q.par), n++) if (L.indexOf(q) >= 0) return false; return true; }); }

/** ドラッグ。mv(点, イベント, 動かした px)。1 コマに 1 回だけ計算する */
function drag(p, e, cur, mv, o) {
  o = o || {}; var sx = e.clientX, sy = e.clientY, moved = false, last = null, raf = 0, id = e.pointerId;
  var run = function () { raf = 0; if (!last) return; var ev = last; last = null; if (!o.view) saveP(); mv(ptOf(p, ev), ev, [ev.clientX - sx, ev.clientY - sy]); PC = null; redrawProg(); };
  var m = function (ev) { if (ev.pointerId !== id) return; if (!moved) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return; moved = true; if (!o.view) mark(); document.body.style.cursor = cur; } last = ev; if (!raf) raf = requestAnimationFrame(run); };
  var end = function (ev) { if (ev && ev.pointerId !== id && ev.pointerId !== -1) return; /* -1：2 本目の指が触れたとき（touch.ts の endDrags） */ removeEventListener('pointermove', m); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); if (raf) cancelAnimationFrame(raf); if (last) run(); document.body.style.cursor = ''; if (moved && !o.view) changed(); else if (!moved && o.click && ev && ev.pointerId === id) o.click(); };
  addEventListener('pointermove', m); addEventListener('pointerup', end); addEventListener('pointercancel', end);
}
/** 画面に平行な面の上で動かす */
export function dragPlane(p, e, O, fn, cur, o) {
  var n = camAxes(p.cam)[2], h0 = onPlane(rayAt(p.cam, ptOf(p, e)[0], ptOf(p, e)[1]), O, n, p.cam.ortho); if (!h0) return;
  drag(p, e, cur || 'move', function (q, ev, px) { var a = q; if (ev.shiftKey) a = Math.abs(px[0]) > Math.abs(px[1]) ? [q[0], q[1] - px[1] / p.k] : [q[0] - px[0] / p.k, q[1]]; var h1 = onPlane(rayAt(p.cam, a[0], a[1]), O, n, p.cam.ortho); if (h1) fn(sub(h1, h0), ev); }, o);
}
function dragPart(p, e, a) {
  if (a.pose) return poseDrag(p, e, a);
  var c = a.c, g = a.g, pt = ptOf(p, e), T0 = S.t.edit, ray = function (q) { return rayAt(p.cam, q[0], q[1]); };
  if (a.k === 'at') { var L0 = starts([c]); return dragPlane(p, e, worldCam(c, T0, aspect(), C).at, function (d) { shift(L0, d, 'at'); }); }
  if (a.k === 'h') {
    /* 反対側の手は、長さを保ったまま、まっすぐになるように向ける。Alt を押している間は、つかんだ手だけ */
    var os = a.s === 'o' ? 'i' : 'o', opp = handles(c).filter(function (q) { return q.t === a.t && q.s === os; })[0], v0h = sub(a.p, a.O), lo = opp ? Math.hypot.apply(null, sub(opp.p, opp.O)) : 0;
    return dragPlane(p, e, a.p, function (d, ev) { var v = add(v0h, d, 1); setHandle(c, a.t, a.s, v); if (opp && !(ev && ev.altKey)) setHandle(c, a.t, os, norm(v).map(function (x) { return -x * lo; })); });
  }
  if (a.k === 'kf') {
    /* キーフレームのない向きへ動かしたときは、通り道のほかの点を今の値のまま残して、その向きにもキーフレームを付ける */
    var K = pathKeys(c), ts = pathOf(c), v0 = K.map(function (k) { return num3(c, k, a.t); }), had = K.map(function (k) { return !!kfList(c, k); }), eas = K.map(function (k) { return ts.map(function (t) { var q = K.map(function (n) { return kfAt3(c, n, t); }).filter(Boolean)[0]; return q && q.q.e; }); });
    return dragPlane(p, e, pivot(c, a.t), function (d) {
      var l = inner(c, a.t, d); K.forEach(function (k, i) {
        if (!had[i]) { if (Math.abs(l[i]) < (is2(c) || !hasPos(c) && i < 2 ? 0.05 : 0.5)) return; had[i] = true; ts.forEach(function (t, n) { setKf(c, k, t, +v0[i].toFixed(4), eas[i][n]); }); }
        setKf(c, k, a.t, +(v0[i] + l[i]).toFixed(2));
      });
    });
  }
  if (a.k === 'cn' || a.k === 'gc' && g.tool === 'scale') {
    var q0 = project(p.cam, pivot(c)), r0 = Math.hypot(pt[0] - q0[0], pt[1] - q0[1]), s0 = num3(c, 'scale', T0);
    return drag(p, e, 'nwse-resize', function (q, ev, px) { var k = a.k === 'cn' ? Math.hypot(q[0] - q0[0], q[1] - q0[1]) / Math.max(1, r0) : Math.exp((px[0] - px[1]) / 200), v = s0 < 1 ? s0 + gripOf(c) * (k - 1) : s0 * k; if (v < 1) v = 0; put(c, 'scale', ev.shiftKey ? Math.round(v / 5) * 5 : v); });
  }
  if (g.tool === 'move') {
    var L = starts(group(c)); if (a.k === 'gc') return dragPlane(p, e, g.O, function (d) { shift(L, d); });
    var ax = g.ax[a.i], u0 = onAxis(ray(pt), g.O, ax); if (u0 == null) return;
    return drag(p, e, 'move', function (q, ev) { var u = onAxis(ray(q), g.O, ax); if (u == null) return; var d = u - u0; if (ev.shiftKey) d = Math.round(d / 50) * 50; shift(L, ax.map(function (v) { return v * d; })); });
  }
  if (g.tool === 'scale') {
    var x2 = g.ax[a.i], w0 = onAxis(ray(pt), g.O, x2), key = ['sxp', 'syp'][a.i], b0 = num3(c, key, T0); if (w0 == null || Math.abs(w0) < 1e-3) return;
    return drag(p, e, 'nwse-resize', function (q, ev) { var u = onAxis(ray(q), g.O, x2); if (u == null) return; var v = Math.max(0, Math.min(400, b0 * u / w0)); put(c, key, ev.shiftKey ? Math.round(v / 5) * 5 : v); });
  }
  /* 回転：輪の面の上での角度。輪をほとんど真横から見ているときは、輪に沿った動きの長さから */
  var M0 = wm(c), was = [num3(c, 'rx', T0), num3(c, 'ry', T0), num3(c, 'rot', T0)];
  spin(p, e, g.O, g.ax[a.i], g.R, function (d2) { var r = anglesOf(c, S.t.edit, aspect(), C, turned(M0, g.O, g.ax[a.i], d2), was); was = r; put(c, 'rx', r[0]); put(c, 'ry', r[1]); put(c, 'rot', r[2]); });
}
/** 輪をドラッグして回す。fn(始めからの角度)。輪の半径は、画面で 74 px 前後 */
export function spin(p, e, O, axis, R, fn) {
  var pt = ptOf(p, e), g = { O: O, R: R }, ray = function (q) { return rayAt(p.cam, q[0], q[1]); }, eye = p.cam.ortho ? camAxes(p.cam)[2] : norm(sub(O, p.cam.pos)), flat = Math.abs(dot(eye, axis)) < 0.2, deg = 0, v1 = null, dir = null;
  if (flat) { var tn = cross(axis, eye.map(function (v) { return -v; })), a0 = project(p.cam, g.O), a1 = project(p.cam, add(g.O, norm(tn), g.R)); dir = [a1[0] - a0[0], a1[1] - a0[1]]; var dl = Math.hypot(dir[0], dir[1]) || 1; dir = [dir[0] / dl, dir[1] / dl]; }
  else { var s1 = onPlane(ray(pt), g.O, axis, true); if (!s1) return; v1 = norm(sub(s1, g.O)); }
  drag(p, e, 'grabbing', function (q, ev, px) {
    if (flat) deg = (px[0] * dir[0] + px[1] * dir[1]) / 74 * 180 / Math.PI;
    else { var s2 = onPlane(ray(q), g.O, axis, true); if (!s2) return; var v2 = norm(sub(s2, g.O)); deg += Math.atan2(dot(axis, cross(v1, v2)), dot(v1, v2)) * 180 / Math.PI; v1 = v2; }
    fn(ev.shiftKey ? Math.round(deg / 15) * 15 : deg);
  });
}

/* ---------- カメラ・視点の操作 ---------- */
/** start：いまの状態を覚える。返す関数に、始めからの動き（px）を渡す。op：orbit・pan・dolly */
function nav(p, op) {
  if (p.work) {
    var v = p.work, s = vst(v), cam0 = p.cam, A0 = camAxes(cam0), u = unitAt(cam0, s.at) / p.k; if (op === 'orbit' && v !== 'free') op = 'pan';
    return { view: true, go: function (dx, dy, z) { var n = Object.assign({}, s); if (op === 'orbit') { n.a = Math.max(-89, Math.min(89, s.a - dy * .3)); n.b = s.b + dx * .3; } if (op === 'pan') n.at = add(add(s.at, A0[0], -dx * u), A0[1], -dy * u); if (op === 'dolly') n.d = s.d * Math.exp(-(dy - dx) / 300); if (z) n.d = n.d / z; n.d = Math.max(50, Math.min(2e5, n.d)); v3s().vs[v] = n; } };
  }
  var c = camClip(S.t.edit); if (!c) { toast('カメラがありません。「カメラを追加」を押すと追加できます'); return null; } if (locked(c)) { toast('ロックされたトラックです'); return null; }
  var q = camAt(c, S.t.edit, aspect()), ax = camAxes(q), un = unitAt(q, q.at) / p.k, D = Math.hypot.apply(null, sub(q.at, q.pos));
  var set = function (K, w) { K.forEach(function (k, i) { put(c, k, w[i]); }); };
  return { go: function (dx, dy, z) {
    if (op === 'orbit') { var n = orbit(q.pos, q.at, -dy * .3, dx * .3); set(CPOS, n); if (c.c1) { var r = aimOf(n, q.at); put(c, 'ca', r[0]); put(c, 'cb', r[1]); } }
    if (op === 'pan') { var d = add(ax[0].map(function (w) { return -w * dx * un; }), ax[1], -dy * un); set(CPOS, add(q.pos, d, 1)); if (!c.c1) set(TPOS, add(q.at, d, 1)); }
    if (op === 'dolly' || z) { var f = z ? 1 / z : Math.exp(-(dx - dy) / 300); f = Math.max(10 / Math.max(10, D), f); set(CPOS, c.c1 ? add(q.pos, ax[2], D * (1 - f)) : add(q.at, sub(q.pos, q.at), f)); }
  } };
}
function dragNav(p, e, op, click) { var n = nav(p, op); if (!n) return; drag(p, e, 'grabbing', function (_, ev, px) { n.go(px[0], px[1]); }, { view: n.view, click: click }); }

/* ---------- 入力 ---------- */
/* 3D でないクリップの、通り道の点と手。いまの位置と重なっている点は、いつものつまみ（クリップを動かす）に任せる */
function part2(e) {
  var c = e.button > 0 ? null : sel2(), cv = c && e.target.closest && e.target.closest('canvas[data-prog]'); if (!cv) return null;
  var p = pane2(cv), pt = ptOf(p, e), tol = (e.pointerType === 'touch' ? 18 : 8) / p.k, near = function (v) { return Math.hypot(v[0] - pt[0], v[1] - pt[1]) <= tol; };
  if (!E.playing && near(pivot(c))) return null; var a = (E.playing ? null : handleAt3(c, near)) || keyAt(p, c, near); return a && { p: p, a: a };
}
/** プレビューで押したとき（canvasEdit.ts の onDown から）。扱ったら true。false：3D でないものとして続ける */
export function down3(e) {
  if (S.trSel || S.selDraw) return false; var k2 = part2(e); if (k2) { e.preventDefault(); dragPart(k2.p, e, k2.a); return true; }
  var p = paneAt(e.target); if (!p) return false; var tool = v3s().tool, pt = ptOf(p, e), fat = e.pointerType === 'touch' ? 18 : 8;
  if (e.button === 1 || p.work && e.button === 0 && e.altKey) { e.preventDefault(); dragNav(p, e, e.button === 1 ? 'pan' : 'orbit'); return true; }
  if (e.button !== 0) return false;
  if (CAMT[tool]) { e.preventDefault(); dragNav(p, e, tool); return true; }
  var a = partAt(p, pt, fat); if (a) { e.preventDefault(); dragPart(p, e, a); return true; }
  var i = iconAt(p, pt, fat + 2); if (i) { e.preventDefault(); pick3(); if (S.sel.indexOf(i.id) < 0) { S.sel = [i.id]; draw(); } var L = starts(group(i)); dragPlane(paneAt(document.querySelector(p.work ? 'canvas[data-v3b]' : 'canvas[data-prog]')) || p, e, pivot(i), function (d) { shift(L, d); }); return true; }
  if (!p.work) return false;
  var c = nearest(p.cam, pt, clips3().filter(function (x) { return !locked(x); })); e.preventDefault();
  if (c) { body3(c, e); return true; }
  dragNav(p, e, 'orbit', function () { if (S.sel.length) { S.sel = []; draw(); } }); return true;
}
/** クリップの本体をつかんで動かす（選んでいなければ選ぶ） */
export function body3(c, e) {
  pick3(); var wk = e.target.hasAttribute('data-v3b'); if (S.sel.indexOf(c.id) < 0 || e.altKey && S.sel.length > 1) { S.sel = selIds(c.id, e.altKey); draw(); } else if (S.sel[0] !== c.id) { S.sel = [c.id].concat(S.sel.filter(function (x) { return x !== c.id; })); draw(); }
  var cv = document.querySelector(wk ? 'canvas[data-v3b]' : 'canvas[data-prog]'), p = cv && paneAt(cv); if (!p || poseOn(c)) return; /* ポーズを付けている間は、体をつかんでも場所を動かさない */
  var L = starts(group(c)); dragPlane(p, e, pivot(c), function (d) { shift(L, d); });
}
/** 上に乗ったとき（canvasEdit.ts から）。つまみの上ならカーソルを返す */
export function move3(e) {
  var k2 = S.trSel || S.selDraw ? null : part2(e), p = k2 ? k2.p : paneAt(e.target), a = k2 && k2.a, cur = k2 ? 'move' : null; if (!p || S.trSel || S.selDraw) { hot(null); return null; }
  if (k2) ; else if (CAMT[v3s().tool]) cur = 'grab'; else { a = partAt(p, ptOf(p, e)); if (a) cur = a.pose ? a.cur || 'grab' : a.k === 'cn' ? 'nwse-resize' : a.k[0] === 'g' && a.g.tool === 'rot' ? 'grab' : 'move'; else if (iconAt(p, ptOf(p, e))) cur = 'move'; else if (p.work) cur = nearest(p.cam, ptOf(p, e), clips3()) ? 'move' : 'grab'; }
  hot(a ? a.k + (a.k === 'h' ? a.t + a.s : a.k === 'kf' ? a.t : '') : null); return cur;
}
function hot(k) { if (k !== HOT) { HOT = k; if (!E.playing) redrawProg(); } }
/** 2 本の指・ピンチの対象（trackpad.ts）：作業用の視点の上か、カメラの道具を選んでいるとき */
export function pinch3(el) { var p = paneAt(el); return p && (p.work || CAMT[v3s().tool] && camClip(S.t.edit)) ? { k: 'v3', el: p.cv } : null; }
var WG = null;
/** 続けて動かす操作（ホイール・ピンチ）：f 倍に近づき、dx・dy だけ動かす。0.4 秒止まったら決める */
export function glide3(g, f, dx, dy) {
  var p = paneAt(g.el.isConnected ? g.el : document.querySelector(g.el.hasAttribute('data-v3b') ? 'canvas[data-v3b]' : 'canvas[data-prog]')); if (!p) return;
  if (!WG) WG = { moved: false, tm: 0 }; if (!p.work && !WG.moved) mark(); WG.moved = true; WG.work = p.work;
  var n; if (dx || dy) { n = nav(p, 'pan'); if (n) n.go(dx, dy); p = paneAt(p.cv); } if (f && f !== 1) { n = nav(p, 'zoom'); if (n) n.go(0, 0, f); }
  if (!p.work) saveP(); if (!WG.raf) WG.raf = requestAnimationFrame(function () { if (WG) WG.raf = 0; redrawProg(); });
  clearTimeout(WG.tm); WG.tm = setTimeout(function () { var w = WG; WG = null; if (!w.work) changed(); }, 400);
}
/** ホイール（trackpad.ts）。扱ったら true */
export function wheel3(e) {
  var g = pinch3(e.target); if (!g) return false; var dy = wheelPx(e, e.deltaY), dx = wheelPx(e, e.deltaX);
  if (e.shiftKey) glide3(g, 1, -(dx || dy), 0); else glide3(g, Math.exp(-dy / (e.ctrlKey && Math.abs(dy) < 50 ? 100 : 700)), 0, 0);
  return true;
}
export function init() {
  AFTER.push(draw3ui);
  addEventListener('pointermove', function (e) { if (HOT && !e.buttons && !(e.target.closest && e.target.closest('canvas[data-prog],canvas[data-v3b]'))) hot(null); });
  /* エフェクトページで代わりに選ばれたクリップも、値やキーフレームを操作したら、自分で選んだものとする */
  addEventListener('pointerdown', function (e) { if (S.page === 'fx' && e.target.closest && e.target.closest('.pn.r,.kfwrap,.kfrail,[data-fxtl]')) pick3(); }, true);
  /* 画面の大きさが変わったら、作業用の視点を描き直す */
  addEventListener('resize', function () { if (workView()) redrawProg(); });
}
