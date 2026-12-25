// @ts-nocheck
/* ================================================================
   人型でないモデル（GLB・glTF）の骨を動かす。値の意味は core/pose3.ts（骨の名前は、ファイルの中の並び順で g0、g1、…）。
   回転は、骨がもとの形のときのモデルの軸で持つ。ファイルに入っている動きを使っているときは、その動きの姿勢を「もとの姿勢」にする
   ================================================================ */
import { humanOf } from './mots';
import { animAt } from '../../core/model3';
import { boneOf, poseKeys, qi, qm, qn, rot, sub } from '../../core/pose3';

function list(o) { var L = []; o.traverse(function (x) { if (x.isBone) L.push(x); }); return L.every(function (x) { return x.userData.mbi != null; }) ? L.sort(function (a, b) { return a.userData.mbi - b.userData.mbi; }) : L; /* 番号は、もとのファイルの並び（親を変えても同じ） */ }
/** 読み込んだときの用意。骨がなければ null */
export function prepBones(L, r) {
  var B = list(r.root); if (!B.length) return null; r.root.updateMatrixWorld(true); var q = new L.Quaternion(), p = new L.Vector3(), s = new L.Vector3();
  var wq = function (o) { o.matrixWorld.decompose(p, q, s); return qn(q.toArray()); };
  var b = B.map(function (o, i) { var a = o.parent; while (a && B.indexOf(a) < 0) a = a.parent; return { n: 'g' + i, l: o.name || 'ボーン ' + (i + 1), at: o.getWorldPosition(new L.Vector3()).toArray(), pw: o.parent ? new L.Matrix4().copy(o.parent.matrixWorld).invert() : new L.Matrix4(), p: a ? 'g' + B.indexOf(a) : '', w: wq(o), wp: o.parent ? wq(o.parent) : [0, 0, 0, 1], q: o.quaternion.toArray() }; });
  /* 計算する順（親が先） */
  var ord = [], in1 = {}, go = function (i) { if (in1[i]) return; in1[i] = 1; if (b[i].p) go(+b[i].p.slice(1)); ord.push(i); }; b.forEach(function (_, i) { go(i); }); return { b: b, ord: ord, one: null, hu: humanOf(b) };
}
/** 時刻 T の、ファイルの動きだけの姿勢（骨の位置と向き）。a：{ i 動きの番号, d 長さ } か null */
export function rigBones(L, r, c, T, a) {
  var g = r.gb, k = g.one; if (!k) { var o = L.cloneSkinned(r.root); k = g.one = { o: o, B: list(o), mix: r.clips.length ? new L.AnimationMixer(o) : null, i: -1, now: null, key: '', rig: null }; }
  var i = a ? a.i : -1, t = a ? Math.min(animAt(c, T, a.d), a.d - 1e-5) : 0, key = i + '|' + t.toFixed(4); if (k.key === key) return k.rig;
  if (k.i !== i) { if (k.mix) k.mix.stopAllAction(); k.B.forEach(function (b, j) { b.quaternion.fromArray(g.b[j].q); }); k.i = i; k.now = i >= 0 && r.clips[i] ? k.mix.clipAction(r.clips[i]).play() : null; }
  if (k.now) { k.now.time = t; k.mix.update(0); } k.o.updateMatrixWorld(true);
  var q = new L.Quaternion(), p = new L.Vector3(), s = new L.Vector3(), W = {}, R = { H: 1, j: {}, z: {}, std: {}, raw: null, list: [], g: 1, hu: g.hu };
  g.ord.forEach(function (j) { var b = g.b[j]; k.B[j].matrixWorld.decompose(p, q, s); var w = { p: p.toArray(), q: qn(qm(qn(q.toArray()), qi(b.w))) }, P = W[b.p]; W[b.n] = w;
    R.j[b.n] = { par: b.p, off: P ? rot(qi(P.q), sub(w.p, P.p)) : w.p }; R.std[b.n] = P ? qm(qi(P.q), w.q) : w.q; R.list.push([b.n, b.l, b.p]); });
  R.raw = R.std; k.key = key; return (k.rig = R);
}
/** 写し q（model.ts の node）の骨に、付けたポーズを入れる。step(f)：f はファイルの動きを進める処理 */
export function driveBones(q, r, c, f) {
  var g = r.gb; if (!g) return f(); if (!q.gb) q.gb = { B: list(q.obj), own: {} };
  /* 前に書き換えた骨を、ファイルの動きの値に戻してから進める（動きの側は、値が変わらない骨を書き直さないため） */
  Object.keys(q.gb.own).forEach(function (i) { q.gb.B[i].quaternion.copy(q.gb.own[i]); }); q.gb.own = {}; if (q.gb.hp) { q.gb.B[q.gb.hp[0]].position.copy(q.gb.hp[1]); q.gb.hp = null; } f();
  /* 動きのファイルの、腰の移動 */
  if (c._hp) { var hi = +c._hp.n.slice(1), hb = q.gb.B[hi], v = hb.position.clone(), M4 = g.b[hi].pw.elements, d = c._hp.v; q.gb.hp = [hi, v.clone()]; v.x += M4[0] * d[0] + M4[4] * d[1] + M4[8] * d[2]; v.y += M4[1] * d[0] + M4[5] * d[1] + M4[9] * d[2]; v.z += M4[2] * d[0] + M4[6] * d[1] + M4[10] * d[2]; hb.position.copy(v); }
  poseKeys(c).forEach(function (k) { var m = /^bq_g(\d+)$/.exec(k), i = m ? +m[1] : -1, b = g.b[i], o = q.gb.B[i]; if (!b || !o) return; q.gb.own[i] = o.quaternion.clone(); o.quaternion.fromArray(qm(qm(qi(b.wp), boneOf(c, { std: {}, raw: {} }, b.n)), b.w)); });
}
