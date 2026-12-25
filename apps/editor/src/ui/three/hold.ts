// @ts-nocheck
/* キャラクターの手などに物を付ける（クリップの parb）。骨の位置と向きは、ポーズと動きのファイルから計算する（core/pose3.ts の solve）。
   手首の骨には、手のひらの真ん中を使う */
import { M } from '../project';
import { setBoneMat } from '../../core/scene3';
import { modelSize } from '../../core/model3';
import { evalPose } from '../../core/boneKf';
import { motsOf } from '../../core/motion';
import { add, boneLabel, isExtra, isFinger, listOf, rot, solve } from '../../core/pose3';
import { modelRig } from './model';
import { withMot } from './mots';
import { three } from './load';

var REDO = null;
function rigOf(p, T) { var m = M(p.m), L = m && m.glb && three(REDO); return L ? modelRig(L, m, REDO, p, T) : null; }
function boneMat(p, n, T) {
  T = Math.max(p.start, Math.min(p.start + p.out - p.in - 1e-3, T)); var r = rigOf(p, T), g0 = function (x) { return r.hu && r.hu.o[x] != null ? 'g' + r.hu.o[x] : x; }, hand = /^(left|right)Hand$/.test(n); if (!r) return null; var md = g0(n.replace('Hand', 'MiddleProximal')); n = g0(n); if (!r.j[n]) return null; var m = M(p.m), c = evalPose(p, T); if (motsOf(p).length) c = withMot(c, T, r, REDO);
  var B = solve(c, r)[n], g = m.glb, s = modelSize(evalPose(p, T), T, g), k = s[0] / g.x || s[1] / g.y || s[2] / g.z || 1, q = B.q, at = B.p, mid = hand && r.j[md] && r.j[md].par === n && r.j[md];
  if (mid) at = add(at, rot(q, mid.off), 0.8);
  /* three.js の向き（Y は上、Z は手前）から、計算の座標（Y は下、Z は奥）へ */
  var X = rot(q, [1, 0, 0]), Y = rot(q, [0, 1, 0]), Z = rot(q, [0, 0, 1]);
  return [X[0], -Y[0], -Z[0], at[0] * k, -X[1], Y[1], Z[1], -at[1] * k, -X[2], Y[2], Z[2], -at[2] * k];
}
setBoneMat(boneMat);
/** 骨組みを読み終えたときに呼ぶ、描き直し */
export function holdRedraw(f) { REDO = f; }
/** 物を付けられるボーン：[名前, 表示名][]。骨がないモデル・読み終えていないときは空 */
export function holdBones(p, T) { var r = p && p.type === 'media' && p.md ? rigOf(p, T) : null; if (!r) return []; var L = listOf(r).filter(function (x) { return r.j[x[0]] && !isFinger(x[0]) && !isExtra(x[0]); }).map(function (x) { return [x[0], r.list ? x[1] : boneLabel(x[0])]; }), top = ['rightHand', 'leftHand', 'head']; if (r.hu) L = top.filter(function (n) { return r.hu.o[n] != null; }).map(function (n) { return [n, boneLabel(n)]; }).concat(L.filter(function (x) { return top.every(function (n) { return 'g' + r.hu.o[n] !== x[0]; }); })); return L.sort(function (a, b) { var i = top.indexOf(a[0]), j = top.indexOf(b[0]); return (i < 0 ? 9 : i) - (j < 0 ? 9 : j); }); }
