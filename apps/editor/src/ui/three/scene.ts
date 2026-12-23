// @ts-nocheck
/* ================================================================
   3D レイヤーのまとまりを描く（プレビュー）。engine.ts の drawTracks から使う。
   クリップの絵は、これまでと同じ描き方（色補正・エフェクト・テロップ）で、画面の大きさの透明な絵にしてから 3D に置く
   ================================================================ */
import { C, P, cEnd, vTracks } from '../project';
import { camAxes, facing, isCam, moves3, num3, worldCam, worldMat, BASE_H, D3_KEYS } from '../../core/scene3';
import { hasMotionFx, layerClip, motionLayers } from '../fxMotion';
import { MB_SUB } from '../engine';
import { frameSec } from '../projectSettings';
import { three } from './load';
import { render3 } from './render';
import { solidItems } from './solid';
import { isSolid } from '../../core/solid';
import { isLight, lightAt, litOf } from '../../core/light3';

var MOVE = ['x', 'y', 'scale', 'rot', 'op'];
/** 位置・大きさ・回転・不透明度を除いたクリップ（それらは 3D の側で掛ける） */
export function flat3(c) {
  var o = Object.assign({}, c, { x: 0, y: 0, scale: 100, rot: 0, op: 100, bm: null });
  if (c.kf) { o.kf = Object.assign({}, c.kf); MOVE.forEach(function (k) { delete o.kf[k]; }); }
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
/** 1 つのものの置き方。cam があれば「カメラの方を向く」も入れる */
export function place3(c, t, W, H, tex, key, cam) { return { key: key || c.id, tex: tex, w: BASE_H * W / H, h: BASE_H, mat: worldMat(c, t, W / H, C, cam ? camAxes(cam) : null), op: Math.max(0, Math.min(1, num3(c, 'op', t) / 100)) }; }
/* 3D でないクリップを、同じ空間の描き方で 2D のまま置くとき（トランジションの相手） */
function plain2(c) { var o = Object.assign({}, c); D3_KEYS.concat(['bbd', 'd3s', 'par', 'pari']).forEach(function (k) { delete o[k]; }); return o; }

/* モーションブラーの枚数（mbCount と同じ決め方に、奥行き・回転・親・カメラの動きを足したもの） */
function subs(c) { return c && +c.mb > 0 && (hasMotionFx(c) || moves3(c, C)) ? Math.max(1, Math.min(MB_SUB, Math.round(MB_SUB * Math.min(360, +c.mb) / 360))) : 1; }
var ACC = null, POOLC = [];
/**
 * まとまり list（下から上へ）を描いて canvas を返す（次に描くまで使える）。描けないときは null。プレビューと書き出しで共通
 *   src(c, i)：そのクリップの絵（位置・大きさなどを掛ける前）。drawFlat：立体の文字の絵を描くとき
 *   o：{ pre 絵の置き場所の名前, view カメラの選び方（トランジションの A・B）, std カメラを使わない, cam 作業用の視点, size その画面の大きさ }
 */
export function scene3(L, list, t, W, H, src, drawFlat, o) {
  var cc = o.std ? null : camClip(t, o.view), n = o.cam ? 1 : subs(cc), fr = frameSec(), tex = [], out = null, LT = o.std ? [] : lights3(t, W / H, o.view);
  if (o.std) list = list.map(plain2); if (!o.cam) list.forEach(function (c) { n = Math.max(n, subs(c)); });
  var at = function (c, j) { return n < 2 ? t : t + ((j + 0.5) / n - 0.5) * subs(c) * fr / MB_SUB; };
  if (n > 1) { ACC = ACC || document.createElement('canvas'); if (ACC.width !== W || ACC.height !== H) { ACC.width = W; ACC.height = H; } var ax = ACC.getContext('2d'); ax.globalAlpha = 1; ax.globalCompositeOperation = 'source-over'; ax.clearRect(0, 0, W, H); ax.globalCompositeOperation = 'lighter'; ax.globalAlpha = 1 / n; }
  for (var j = 0; j < n; j++) {
    var cam = worldCam(cc, cc ? at(cc, j) : t, W / H, C), items = [];
    list.forEach(function (c, i) {
      var tt = n > 1 && subs(c) > 1 ? at(c, j) : t, q = hasMotionFx(c) ? motionLayers(c, tt, W / H).map(function (m) { return layerClip(c, m); }).reverse() : [c];
      if (isSolid(c)) { q.forEach(function (p, k) { items = items.concat(solidItems(L, c, t, W, H, drawFlat, { c: p, t: tt, cam: cam, lit: LT.length ? litOf(c, t) : null, key: o.pre + c.id + (k ? '.' + k : '') })); }); return; }
      var first = null; if (!j) tex[i] = src(c, i); if (!tex[i]) return;
      q.forEach(function (p, k) { var it = place3(p, tt, W, H, tex[i], o.pre + i + (k ? '.' + k : ''), cam); if (it.op <= 0 || c.d3s === 'f' && !facing(it.mat, o.cam || cam)) return; if (first) it.from = first; else { first = it.key; it.keep = j > 0 && tex[i]._k === it.key; tex[i]._k = it.key; } if (LT.length) Object.assign(it, litOf(c, t)); items.push(it); });
    });
    out = render3(L, items, o.cam || cam, o.size ? o.size[0] : W, o.size ? o.size[1] : H, LT); if (!out) return null;
    if (n > 1) ax.drawImage(out, 0, 0);
  }
  return n > 1 ? ACC : out;
}

function sheet(i, W, H) { var v = POOLC[i] || (POOLC[i] = document.createElement('canvas')), x; if (v.width !== W || v.height !== H) { v.width = W; v.height = H; } x = v.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H); return v; }
/** まとまり list を cx に重ねる。描けないとき（読み込み中・WebGL が使えない）は false */
export function draw3(cx, W, H, t, list, drawFlat, redraw, view) {
  var L = three(redraw); if (!L) return false;
  var out = scene3(L, list, t, W, H, function (c, i) { var v = sheet(i, W, H); drawFlat(v.getContext('2d'), W, H, flat3(c), t); return v; }, drawFlat, { pre: 'p', view: view }); if (!out) return false;
  cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; cx.drawImage(out, 0, 0, W, H); cx.restore(); return true;
}
