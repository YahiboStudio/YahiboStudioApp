// @ts-nocheck
/* ================================================================
   文字ごとの 3D（項目の意味は core/cam3.ts）：テロップを 1 文字ずつの絵（立体化しているときは 1 文字ずつの形）にして、
   文字の中心を軸に置く。絵は、文字と見た目が同じなら使い回す
   ================================================================ */
import { charCells, drawKey } from '../engine';
import { fxEval } from '../fxkf';
import { fadeOp } from '../fxExtra';
import { BASE_H, facing, mul } from '../../core/scene3';
import { charAt, charMat } from '../../core/cam3';
import { ev, isSolid } from '../../core/solid';
import { flat3, place3 } from './scene';
import { manySolids, solidItems } from './solid';

var PIC = new Map(), PX = 0;
function pic(k, make) {
  var v = PIC.get(k); if (v) { PIC.delete(k); PIC.set(k, v); return v; }
  v = make(); PIC.set(k, v); PX += v.width * v.height;
  while (PX > 40e6 && PIC.size > 1) { var k0 = PIC.keys().next().value, q = PIC.get(k0); PX -= q.width * q.height; PIC.delete(k0); }
  return v;
}
/** c：クリップ、p：動きのエフェクトを掛けた写し、t：絵の時刻、tt：置き方の時刻（モーションブラー） */
export function charItems(L, c, p, ci, t, tt, W, H, drawFlat, o) {
  var f = flat3(c), solid = isSolid(c); ['d3', 'ch3', 'chX', 'chY', 'chZ', 'chA', 'chB', 'chC', 'chO', 'chD', 'chN'].forEach(function (k) { delete f[k]; if (f.kf) delete f.kf[k]; if (f.xpr) delete f.xpr[k]; });
  var e = fxEval(f, t), Q = charCells(e, W, H, t), N = Q.list.length, k = BASE_H / H, asp = W / H, base = place3(p, tt, W, H, null, o.key, o.cam), key = null, out = [], D = solid ? Math.max(0, +ev(c, 'exD')) : 0; if (base.op <= 0) return out; if (solid) manySolids(N);
  var fade = fadeOp(c, t - c.start, c.out - c.in);
  /* 平らな絵：文字の範囲に、ふち・影・光の分の余白を付けて切り出す */
  var flat = function (i, r, m, op, push) {
    var x0 = Math.floor(r[0]), y0 = Math.floor(r[1]), w = Math.ceil(r[0] + r[2]) - x0, h = Math.ceil(r[1] + r[3]) - y0; if (w < 1 || h < 1 || op <= 0) return;
    if (!key) key = drawKey(Object.assign({}, f, { fin: 0, fout: 0 }), t).key + '|' + W + 'x' + H + '|';
    var cv = pic(key + i + '|' + [x0, y0, w, h].join(), function () { var v = document.createElement('canvas'); v.width = w; v.height = h; var x = v.getContext('2d'); x.setTransform(1, 0, 0, 1, -x0, -y0); drawFlat(x, W, H, Object.assign({}, f, { _ch: i, fin: 0, fout: 0 }), t); return v; });
    var cx = (x0 + w / 2 - W / 2) * k, cy = (y0 + h / 2 - H / 2) * k, n = mul(m, [1, 0, 0, cx, 0, 1, 0, cy, 0, 0, 1, 0]); if (c.d3s === 'f' && !facing(n, o.see)) return;
    out.push(Object.assign({ key: o.key + '#' + i, tex: cv, same: 1, w: w * k, h: h * k, mat: n, op: op, push: push || 0 }, o.lit || {}));
  };
  /* 背景は、回った文字や奥へ動いた文字より後ろにあるものとして扱う */
  var V = Q.list.map(function (r, i) { return charAt(c, i, N, tt); }), back = Q.bg ? Q.list.reduce(function (a, r, i) { return Math.max(a, Math.hypot(r[2], r[3]) * k * 0.75 + D + Math.max(0, V[i].p[2])); }, 0) : 0;
  if (Q.bg) flat(-1, [0, 0, W, H], solid ? mul(base.mat, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, D / 2 + 2]) : base.mat, base.op * fade, back);
  Q.list.forEach(function (r, i) {
    if (!String(r[4]).trim()) return; var v = V[i], m = charMat(v, [(r[0] + r[2] / 2 - W / 2) * k, (r[1] + r[3] / 2 - H / 2) * k], asp); if (v.op <= 0) return;
    if (solid) { out = out.concat(solidItems(L, Object.assign({}, c, { ch3: 0, _ch: i }), t, W, H, drawFlat, { c: p, t: tt, cam: o.cam, lit: o.lit, skin: o.skin, key: o.key + '#' + i, post: m, op: v.op })); return; }
    var g = r[3] * 0.5 + 48 / k; flat(i, [r[0] - g, r[1] - g, r[2] + g * 2, r[3] + g * 2], mul(base.mat, m), base.op * v.op * fade);
  });
  if (Q.bg && out[0] && out[0].push) out[0].under = out.length - 1;
  return out;
}
