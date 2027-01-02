// @ts-nocheck
/* ================================================================
   3D レイヤーのまとまりを描く（プレビュー）。engine.ts の drawTracks から使う。
   クリップの絵は、これまでと同じ描き方（色補正・エフェクト・テロップ）で、画面の大きさの透明な絵にしてから 3D に置く
   ================================================================ */
import { holdRedraw } from './hold';
import { newPace, pace } from '../../core/pace';
import { C, M, P, cEnd, vTracks } from '../project';
import { apply, camAxes, facing, isCam, moves3, num3, worldMat, BASE_H, D3_KEYS } from '../../core/scene3';
import { hasMotionFx, layerClip, motionLayers } from '../fxMotion';
import { E, DRAFT, MB_SUB } from '../engine';
import { blurAt, charMoves, diskAt, isChar3, lensOf, shotCam } from '../../core/cam3';
import { charItems } from './chars';
import { frameSec } from '../projectSettings';
import { three } from './load';
import { toast } from '../menus';
import { passMs, render3 } from './render';
import { solidItems } from './solid';
import { isSolid } from '../../core/solid';
import { modelItems } from './model';
import { isModel, modelMoves } from '../../core/model3';
import { vrmMoves } from './vrm';
import { canSkin } from '../../core/skin3';
import { isLight, lightAt, litOf } from '../../core/light3';

var MOVE = ['x', 'y', 'scale', 'rot', 'op'];
/** 位置・大きさ・回転・不透明度を除いたクリップ（それらは 3D の側で掛ける） */
export function flat3(c) {
  var o = Object.assign({}, c, { x: 0, y: 0, scale: 100, rot: 0, op: 100, bm: null });
  if (c.kf) { o.kf = Object.assign({}, c.kf); MOVE.forEach(function (k) { delete o.kf[k]; }); }
  if (c.xpr) { o.xpr = Object.assign({}, c.xpr); MOVE.concat('@pos').forEach(function (k) { delete o.xpr[k]; }); } delete o.pa; delete o.pam;
  return o;
}
/** 時刻 t のカメラ（いちばん上のトラックのもの）。なければ null。view：トランジションのオブジェクトの A・B の形 */
export function camClip(t, view) {
  var L = vTracks();
  for (var i = 0; i < L.length; i++) { if (L[i].hide) continue; for (var j = 0; j < P.clips.length; j++) { var c = P.clips[j]; if (c.tr !== L[i].id || !isCam(c)) continue; if (view) c = view(c); if (c && t >= c.start - 1e-9 && t < cEnd(c)) return c; } }
  return null;
}
/** 時刻 t に効いているライト（映らないトラックのものは除く） */
export function lights3(t, asp, view) {
  var o = []; vTracks().forEach(function (tr) { if (!tr.hide) P.clips.forEach(function (c) { if (c.tr !== tr.id || !isLight(c)) return; if (view) c = view(c); if (c && t >= c.start - 1e-9 && t < cEnd(c)) o.push(lightAt(c, t, asp, C)); }); }); return o;
}
/* 被写界深度の、レンズの上の点。いちばん大きくぼけるものに合わせて数を決める（j：モーションブラーの何枚目か。全部で n 枚） */
function lensPts(cc, cam, items, t, W, H, j, n, pre) {
  var l = cc && lensOf(cc, cam, t, W / H, C); if (!l) return null; var f = camAxes(cam)[2], big = 0;
  items.forEach(function (it) { var b = it.box, w = b ? b[0] : it.w, h = b ? b[1] : it.h; (b ? [b[2], b[3]] : [0]).forEach(function (z) { [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (s) { var p = apply(it.mat, [s[0] * w / 2, s[1] * h / 2, z]), d = (p[0] - cam.pos[0]) * f[0] + (p[1] - cam.pos[1]) * f[1] + (p[2] - cam.pos[2]) * f[2]; big = Math.max(big, blurAt(cam, l, Math.max(d, 60))); }); }); });
  big *= H / BASE_H; if (big < 0.35) return null;
  /* プレビューは、遅い環境でも待たせないように、1 コマの時間に収まる数まで（書き出しは、いつも同じ数） */
  var fine = pre[0] === 'x' || E.hq, live = E.playing || DRAFT.on, max = fine ? 160 : Math.max(8, Math.min(live ? 24 : 96, Math.floor((live ? 24 : 260) / passMs()))), all = Math.max(fine ? n * 4 : n, Math.min(max, Math.max(12, Math.ceil(big * big * 0.5)))), k = Math.ceil(all / n), o = [];
  for (var i = 0; i < k; i++) o.push(diskAt(i * n + j, k * n)); return { r: l.r, d: l.d, pts: o, time: !fine };
}
/** 1 つのものの置き方。cam があれば「カメラの方を向く」も入れる */
export function place3(c, t, W, H, tex, key, cam) { return { key: key || c.id, tex: tex, w: BASE_H * W / H, h: BASE_H, mat: worldMat(c, t, W / H, C, cam ? camAxes(cam) : null), op: Math.max(0, Math.min(1, num3(c, 'op', t) / 100)) }; }
/* 3D でないクリップを、同じ空間の描き方で 2D のまま置くとき（トランジションの相手） */
function plain2(c) { if (isModel(c)) return c; var o = Object.assign({}, c); D3_KEYS.concat(['bbd', 'd3s', 'par', 'pari', 'ch3']).forEach(function (k) { delete o[k]; }); return o; }

/* モーションブラーの枚数（mbCount と同じ決め方に、奥行き・回転・親・カメラの動きを足したもの） */
function subs(c) { return c && +c.mb > 0 && (hasMotionFx(c) || moves3(c, C) || charMoves(c) || modelMoves(c, c.m && (M(c.m) || {}).glb) || isModel(c) && vrmMoves(c, c.m && (M(c.m) || {}).glb)) ? Math.max(1, Math.min(MB_SUB, Math.round(MB_SUB * Math.min(360, +c.mb) / 360))) : 1; }
function modelFail(m, e) { toast('3D モデル「' + m.n + '」を読み込めませんでした：' + (e && e.message || e)); }
/** 時刻 t に、面に貼る絵として使えるクリップ（なければ null） */
export function skinAt(id, t) { var c = id && C(id), tr = c && vTracks().filter(function (x) { return x.id === c.tr; })[0]; return c && tr && !tr.hide && t >= c.start - 1e-9 && t < cEnd(c) && canSkin(c, M) ? c : null; }
var SKIN = new Map(), SN = 0;
/* 面に貼るクリップの絵。透明なところは、面の色で埋める。1 回の描画（モーションブラーの何枚分か）で 1 度だけ描く */
function skinOf(t, W, H, pre, src) {
  var made = {}; return function (id, col) {
    var k = pre + id + col; if (k in made) return made[k]; var c = skinAt(id, t), e = c && src(c, 'sk' + id); if (!e) return (made[k] = null);
    var q = SKIN.get(k); if (!q) q = { k: k, v: document.createElement('canvas') }; SKIN.delete(k); SKIN.set(k, q); while (SKIN.size > 12) SKIN.delete(SKIN.keys().next().value);
    if (q.v.width !== W || q.v.height !== H) { q.v.width = W; q.v.height = H; } var x = q.v.getContext('2d'); x.globalCompositeOperation = 'copy'; x.fillStyle = col; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'source-over';
    if (e.data) { var b = tmpOf(e); x.drawImage(b, 0, 0, W, H); } else x.drawImage(e, 0, 0, W, H);
    q.n = ++SN; return (made[k] = q);
  };
}
var TMP = null;
function tmpOf(e) { TMP = TMP || document.createElement('canvas'); if (TMP.width !== e.width || TMP.height !== e.height) { TMP.width = e.width; TMP.height = e.height; } TMP.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(e.data.buffer || e.data, e.data.byteOffset || 0, e.width * e.height * 4), e.width, e.height), 0, 0); return TMP; }
var ACC = null, POOLC = {};
/**
 * まとまり list（下から上へ）を描いて canvas を返す（次に描くまで使える）。描けないときは null。プレビューと書き出しで共通
 *   src(c, i)：そのクリップの絵（位置・大きさなどを掛ける前）。drawFlat：立体の文字の絵を描くとき
 *   o：{ pre 絵の置き場所の名前, view カメラの選び方（トランジションの A・B）, std カメラを使わない, cam 作業用の視点, size その画面の大きさ }
 */
export function scene3(L, list, t, W, H, src, drawFlat, o) {
  var cc = o.std ? null : camClip(t, o.view), n = o.cam ? 1 : subs(cc), fr = frameSec(), tex = [], out = null, LT = o.std ? [] : lights3(t, W / H, o.view);
  var skin = skinOf(t, W, H, o.pre, src);
  if (o.std) list = list.map(plain2); if (!o.cam) list.forEach(function (c) { n = Math.max(n, subs(c)); });
  var at = function (c, j) { return n < 2 ? t : t + ((j + 0.5) / n - 0.5) * subs(c) * fr / MB_SUB; };
  if (n > 1) { ACC = ACC || document.createElement('canvas'); if (ACC.width !== W || ACC.height !== H) { ACC.width = W; ACC.height = H; } var ax = ACC.getContext('2d'); ax.globalAlpha = 1; ax.globalCompositeOperation = 'source-over'; ax.clearRect(0, 0, W, H); ax.globalCompositeOperation = 'lighter'; ax.globalAlpha = 1 / n; }
  for (var j = 0; j < n; j++) {
    var cam = shotCam(cc, cc ? at(cc, j) : t, W / H, C), items = [];
    list.forEach(function (c, i) {
      var tt = n > 1 && subs(c) > 1 ? at(c, j) : t, q = hasMotionFx(c) ? motionLayers(c, tt, W / H).map(function (m) { return layerClip(c, m); }).reverse() : [c];
      if (isModel(c)) { q.forEach(function (p, k) { items = items.concat(modelItems(L, c, t, W, H, { c: p, t: tt, cam: cam, lit: LT.length ? litOf(c, t) : null, skin: skin, key: o.pre + c.id + (k ? '.' + k : ''), redraw: o.redraw, fail: modelFail })); }); return; }
      if (isChar3(c)) { q.forEach(function (p, k) { items = items.concat(charItems(L, c, p, i, t, tt, W, H, drawFlat, { cam: cam, see: o.cam || cam, lit: LT.length ? litOf(c, t) : null, skin: skin, key: o.pre + c.id + (k ? '.' + k : '') })); }); return; }
      if (isSolid(c)) { q.forEach(function (p, k) { items = items.concat(solidItems(L, c, t, W, H, drawFlat, { c: p, t: tt, cam: cam, lit: LT.length ? litOf(c, t) : null, skin: skin, key: o.pre + c.id + (k ? '.' + k : '') })); }); return; }
      var first = null; if (!j) tex[i] = src(c, i); if (!tex[i]) return;
      q.forEach(function (p, k) { var it = place3(p, tt, W, H, tex[i], o.pre + i + (k ? '.' + k : ''), cam); if (it.op <= 0 || c.d3s === 'f' && !facing(it.mat, o.cam || cam)) return; if (first) it.from = first; else { first = it.key; it.keep = j > 0 && tex[i]._k === it.key; tex[i]._k = it.key; } if (LT.length) Object.assign(it, litOf(c, t)); items.push(it); });
    });
    out = render3(L, items, o.cam || cam, o.size ? o.size[0] : W, o.size ? o.size[1] : H, LT, o.cam ? null : lensPts(cc, cam, items, cc ? at(cc, j) : t, W, H, j, n, o.pre)); if (!out) return null;
    if (n > 1) ax.drawImage(out, 0, 0, W, H);
  }
  return n > 1 ? ACC : out;
}

function sheet(i, W, H) { var v = POOLC[i] || (POOLC[i] = document.createElement('canvas')), x; if (v.width !== W || v.height !== H) { v.width = W; v.height = H; } x = v.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H); return v; }
/** まとまり list を cx に重ねる。描けないとき（読み込み中・WebGL が使えない）は false */
var PACE = newPace();
/* 再生中で、3D モデルがあるときだけ、遅ければ細かさを下げる */
function sizeNow(W, H, list) { if (!E.playing || E.hq || !list.some(isModel)) { if (PACE.n || PACE.i) PACE = newPace(); return null; } var k = pace(PACE, performance.now()); return k < 1 ? [Math.round(W * k), Math.round(H * k)] : null; }
export function draw3(cx, W, H, t, list, drawFlat, redraw, view) {
  var L = three(redraw); if (!L) return false;
  holdRedraw(redraw);
  var out = scene3(L, list, t, W, H, function (c, i) { var v = sheet(i, W, H); drawFlat(v.getContext('2d'), W, H, flat3(c), t); return v; }, drawFlat, { pre: 'p', view: view, redraw: redraw, size: sizeNow(W, H, list) }); if (!out) return false;
  cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; cx.drawImage(out, 0, 0, W, H); cx.restore(); return true;
}
