// @ts-nocheck
/* ================================================================
   3D レイヤーのまとまりを描く（プレビュー）。engine.ts の drawTracks から使う。
   クリップの絵は、これまでと同じ描き方（色補正・エフェクト・テロップ）で、画面の大きさの透明な絵にしてから 3D に置く
   ================================================================ */
import { P, cEnd, vTracks } from '../project';
import { camAt, isCam, layerMat, num3, BASE_H } from '../../core/scene3';
import { three } from './load';
import { render3 } from './render';
import { solidItems } from './solid';
import { isSolid } from '../../core/solid';

var MOVE = ['x', 'y', 'scale', 'rot', 'op'];
/** 位置・大きさ・回転・不透明度を除いたクリップ（それらは 3D の側で掛ける） */
export function flat3(c) {
  var o = Object.assign({}, c, { x: 0, y: 0, scale: 100, rot: 0, op: 100, bm: null });
  if (c.kf) { o.kf = Object.assign({}, c.kf); MOVE.forEach(function (k) { delete o.kf[k]; }); }
  return o;
}
/** 時刻 t のカメラ（いちばん上のトラックのもの）。なければ null */
export function camClip(t) {
  var L = vTracks();
  for (var i = 0; i < L.length; i++) { if (L[i].hide) continue; var c = P.clips.filter(function (x) { return x.tr === L[i].id && isCam(x) && t >= x.start - 1e-9 && t < cEnd(x); })[0]; if (c) return c; }
  return null;
}
export function place3(c, t, W, H, tex, key) { return { key: key || c.id, tex: tex, w: BASE_H * W / H, h: BASE_H, mat: layerMat(c, t, W / H), op: Math.max(0, Math.min(1, num3(c, 'op', t) / 100)) }; }

var CVS = [];
function sheet(i, W, H) { var v = CVS[i] || (CVS[i] = document.createElement('canvas')), x; if (v.width !== W || v.height !== H) { v.width = W; v.height = H; } x = v.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H); return v; }
/** まとまり list（下から上へ）を cx に描く。描けないとき（読み込み中・WebGL が使えない）は false */
export function draw3(cx, W, H, t, list, drawFlat, redraw) {
  var L = three(redraw); if (!L) return false;
  var items = []; list.forEach(function (c, i) { if (isSolid(c)) { items = items.concat(solidItems(L, c, t, W, H, drawFlat)); return; } var v = sheet(i, W, H); drawFlat(v.getContext('2d'), W, H, flat3(c), t); items.push(place3(c, t, W, H, v, 'p' + i)); });
  var out = render3(L, items, camAt(camClip(t), t, W / H), W, H); if (!out) return false;
  cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; cx.drawImage(out, 0, 0, W, H); cx.restore(); return true;
}
