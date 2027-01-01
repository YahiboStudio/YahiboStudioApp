// @ts-nocheck
/* ================================================================
   VRM のキャラクター。計算役（master）は素材ごとに 1 体だけ。姿勢・視線・表情・揺れを計算し、クリップごとの写し（model.ts の node）へ移す。
   揺れは、クリップの頭から 1/60 秒の刻みで計算し、途中の状態を控える。同じ時刻なら、シークしても書き出しでも同じ形になる
   ================================================================ */
import { C } from '../project';
import { exWeights, swaySig } from '../../core/modelEdit';
import { blinkAt, exKey, exList, licOf, vr, vrNum, windAt } from '../../core/vrm3';
import { prepCols, putCols } from './hits';
import { worldMat } from '../../core/scene3';
import { BONES, I, STAND, boneOf, hipsOf, isExtra, isPk, parentIn, poseKeys, poseSig, qi, qm, qn, rot, sub } from '../../core/pose3';
import { boneKeys, evalPose } from '../../core/boneKf';
import { motsOf } from '../../core/motion';
import { withLip } from './lip';
import { blinks, faceOf, motSig, withMot } from './mots';

/** glTF の JSON が VRM か */
export function hasVrm(js) { var e = js.extensions || {}; return !!(e.VRMC_vrm || e.VRM); }

/* 姿勢：もとの姿勢（自然に立つ・T ポーズ）に、クリップのポーズ（core/pose3.ts）を重ねる。VRM 0.x の骨は後ろ向きに作られているので、X・Z を裏返す */
function stand(v, rig, c) {
  var h = v.humanoid; if (!h) return; h.resetNormalizedPose(); var s = v.meta && v.meta.metaVersion === '0' ? -1 : 1;
  Object.keys(rig.j).forEach(function (n) { var b = h.getNormalizedBoneNode(n), q; if (!b) return; q = boneOf(c, rig, n); b.quaternion.set(q[0] * s, q[1], q[2] * s, q[3]); });
  var p = hipsOf(c), b = h.getNormalizedBoneNode('hips'); if (b) { b.position.x += p[0] * rig.H * s; b.position.y += p[1] * rig.H; b.position.z += p[2] * rig.H * s; }
  tie(v);
}
/* 骨組み：T ポーズのときの、骨どうしの位置 */
function rigVrm(L, v) {
  var h = v.humanoid, at = {}, r = { H: 1, j: {}, z: {}, std: {}, raw: {} }; if (!h) return r; h.resetNormalizedPose(); v.scene.updateMatrixWorld(true);
  BONES.forEach(function (b) { var o = h.getNormalizedBoneNode(b[0]); if (o) at[b[0]] = o.getWorldPosition(new L.Vector3()).toArray(); });
  return rigFrom(at, r);
}
/** 揺れるボーン（髪・スカートなど）を、骨組みに足す。hum：人型のボーン [名前, 骨]。今の形を、もとの形とする */
export function addExtras(L, r, J, hum, label) {
  var by = new Map(hum), q = new L.Quaternion(), p = new L.Vector3(), s = new L.Vector3(), bones = J.map(function (j) { return j.bone; }), E = [], W = {}; r.x = {};
  var set = new Set(bones.filter(function (b) { return b.userData.mbi != null && !by.has(b); })), wq = function (o) { if (!o) return I; o.matrixWorld.decompose(p, q, s); return qn(q.toArray()); }, at = function (o) { return o.getWorldPosition(new L.Vector3()).toArray(); };
  var go = function (b) { var n = 'x' + b.userData.mbi, a = b.parent, pn = ''; if (r.j[n]) return n; while (a && !by.has(a) && !set.has(a)) a = a.parent; if (a) pn = set.has(a) ? go(a) : by.get(a); if (!pn || !r.j[pn]) return ''; W[n] = at(b);
    var z = r.z[pn], o = sub(W[n], at(a)); r.j[n] = { par: pn, off: z ? rot(z, o) : o }; if (z) r.z[n] = z; r.x[n] = { wp: wq(b.parent), w: wq(b), z: z || I }; E.push([n, String(label(b) || '').replace(/-[0-9a-f]{8}-[0-9a-f-]{27}$/i, '') === (label(b) || '') ? label(b) || 'ボーン ' + (b.userData.mbi + 1) : label(b).slice(0, -37) + ' ' + (E.length + 1), pn]); if (r.ix) r.ix[n] = b.userData.mbi; return n; };
  set.forEach(go); if (E.length) r.list = BONES.concat(E); return r;
}
/** 手で付けた向きを、揺れるボーンの「もとの向き」にする（そこから揺れる） */
export function restExtras(ms, r, c) {
  if (!r || !r.x) return; var K = poseKeys(c).filter(function (k) { return isExtra(k.slice(3)); }); if (!K.length && !ms.xr) return; ms.xr = K.length;
  ms.J.forEach(function (j) { var n = 'x' + j.bone.userData.mbi, e = r.x[n]; if (!e) return; if (!j._q0) j._q0 = j._initialLocalRotation.clone(); if (c['bq_' + n]) j._initialLocalRotation.fromArray(qm(qm(qi(qm(e.z, e.wp)), boneOf(c, r, n)), qm(e.z, e.w))); else j._initialLocalRotation.copy(j._q0); j._initialLocalMatrix.compose(j.bone.position, j._initialLocalRotation, j.bone.scale); });
}
/** 骨の位置（T ポーズ）から骨組みを作る */
export function rigFrom(at, r) {
  Object.keys(at).forEach(function (n) { var p = parentIn(function (x) { return !!at[x]; }, n); r.j[n] = { par: p, off: p ? sub(at[n], at[p]) : at[n] }; if (STAND[n] && !r.std[n]) r.std[n] = STAND[n]; }); return r;
}
/* 人型の骨をもとの骨へ移し、骨どうしの連動（袖・ひねりなど）も合わせる。揺れはこの形をもとに計算する */
function tie(v) { v.humanoid.update(); v.scene.updateMatrixWorld(true); if (v.nodeConstraintManager) v.nodeConstraintManager.update(); }
/** 読み込んだあとの用意。大きさを測る前に呼ぶ。返す値は m.glb.vrm */
export function prepVrm(L, gltf, hum) {
  var v = gltf.userData.vrm; if (!v) throw new Error('VRM の情報を読み込めませんでした');
  L.VRMUtils.rotateVRM0(v); L.VRMUtils.removeUnnecessaryVertices(v.scene); L.VRMUtils.combineSkeletons(v.scene);
  if (v.lookAt) v.lookAt.autoUpdate = false; gltf.rig = rigVrm(L, v); if (v.humanoid) { gltf.rig.H = Math.max(1e-3, gltf.rig.j.hips ? gltf.rig.j.hips.off[1] : 1); } gltf.rig.ix = Object.assign({}, hum); if (v.humanoid && v.springBoneManager) { v.humanoid.resetNormalizedPose(); tie(v); addExtras(L, gltf.rig, Array.from(v.springBoneManager.joints), BONES.map(function (b) { return [v.humanoid.getRawBoneNode(b[0]), b[0]]; }).filter(function (x) { return x[0]; }), function (b) { return b.name; }); gltf.cols = prepCols(L, v.scene, v.springBoneManager.colliders.map(function (o, i) { return [i, o]; })); } stand(v, gltf.rig, {}); v.scene.updateMatrixWorld(true);
  var ex = v.expressionManager, sb = v.springBoneManager;
  return { v: v.meta && v.meta.metaVersion === '0' ? '0' : '1', ex: exList(ex ? ex.expressions.map(function (e) { return e.expressionName; }) : []), look: v.lookAt ? 1 : 0, sp: sb ? sb.joints.size : 0, lic: licOf(v.meta) };
}
/** 計算役を作る（model.ts の root の外側に、空間での置き方を持つ箱を付ける） */
function master(L, r) {
  if (r.ms) return r.ms; var v = r.vrm, out = new L.Group(), J = v.springBoneManager ? Array.from(v.springBoneManager.joints) : [], all = [];
  out.matrixAutoUpdate = false; out.add(r.root); r.root.traverse(function (o) { all.push(o); });
  /* 当たり判定の球と、その親（刻みごとに置き場所を合わせる。合わせないと、刻みのまとめ方で揺れが変わる） */
  var hit = new Set(); if (v.springBoneManager) v.springBoneManager.colliders.forEach(function (o) { for (; o && o !== out; o = o.parent) hit.add(o); });
  return (r.ms = { L: L, cols: r.cols, v: v, out: out, J: J, all: all, hit: all.filter(function (o) { return hit.has(o); }), set: J.map(function (j) { var s = j.settings; return { k: s.stiffness, g: s.gravityDir.clone().multiplyScalar(s.gravityPower), d: s.dragForce, r: s.hitRadius }; }), ch: chainsOf(J), sim: {}, pose: null, q: new L.Vector3(), M: new L.Matrix4() });
}
/** 揺れの束：つながって揺れる骨を 1 つにまとめる。[始まりの骨の番号, …]（骨の番号は userData.mbi） */
export function chainsOf(J) { var S = new Set(J.map(function (j) { return j.bone; })); return J.map(function (j) { var b = j.bone; while (b.parent && S.has(b.parent)) b = b.parent; return b.userData.mbi == null ? -1 : b.userData.mbi; }); }
/** 揺れの変更（core/modelEdit.ts の ms_〜）を入れる */
export function swayEdits(ms, m) { var s = swaySig(m); if (ms.sw === s) return; ms.sw = s; putCols(ms.L, ms, m); ms.se = ms.ch.map(function (i) { return m && m['ms_' + i] || null; });
  ms.J.forEach(function (j, i) { var e = ms.se[i] || {}, b = ms.set[i]; j.settings.dragForce = Math.max(0, Math.min(1, b.d * (e.msD == null ? 100 : e.msD) / 100)); j.settings.hitRadius = b.r * (e.msR == null ? 100 : e.msR) / 100; }); }
/* 空間での置き方：向きと、モデルの大きさを 1 としたときの位置（拡大・縮小は入れない。揺れの計算は m が基準） */
export function setOut(L, ms, m, k) {
  var n = function (i) { return Math.hypot(m[i], m[i + 4], m[i + 8]) || 1; }, a = n(0), b = n(1), c = n(2);
  /* 計算の座標（Y は下、Z は奥）から three.js の座標へ（両側から Y・Z を裏返す） */
  ms.out.matrix.set(m[0] / a, -m[1] / b, -m[2] / c, m[3] / k, -m[4] / a, m[5] / b, m[6] / c, -m[7] / k, -m[8] / a, m[9] / b, m[10] / c, -m[11] / k, 0, 0, 0, 1);
}

/* ---------- 揺れ ---------- */
var DT = 1 / 60, SETTLE = 60, CP = 30, NEAR = 180;
function save(ms) { var o = new Float64Array(ms.J.length * 10); ms.J.forEach(function (j, i) { var p = i * 10; j._currentTail.toArray(o, p); j._prevTail.toArray(o, p + 3); j.bone.quaternion.toArray(o, p + 6); }); return o; }
function load(ms, a) { ms.J.forEach(function (j, i) { var p = i * 10; j._currentTail.fromArray(a, p); j._prevTail.fromArray(a, p + 3); j.bone.quaternion.fromArray(a, p + 6); j.bone.updateMatrix(); }); }
var SIG = ['id', 'start', 'in', 'out', 'x', 'y', 'z', 'rot', 'rx', 'ry', 'scale', 'sxp', 'syp', 'apx', 'apy', 'apz', 'par', 'pari', 'parb', 'kfRep', 'mdS', 'vrP', 'vrK', 'vrW', 'vrD', 'spd', 'mos'];
function sigOf(c, k, sw) {
  var s = [k, poseSig(c), sw, motSig(c)], n = 0; for (var q = c; q && n < 20; q = q.par ? C(q.par) : null, n++) { SIG.forEach(function (x) { s.push(q[x]); }); if (n && q.md) s.push(poseSig(q), motSig(q)); if (q.kf) Object.keys(q.kf).forEach(function (x) { if (SIG.indexOf(x) >= 0 || n || isPk(x)) s.push(x, q.kf[x]); }); } return JSON.stringify(s);
}
/* 刻みの時刻。分割した後ろのクリップは、切った所より前から計算して、揺れをつなげる */
function tOf(c, n) { return c.start + Math.max(-(c.in || 0), n * DT); }
/* n 番目の刻みまで進める。k：モデルの 1 の長さ（px） */
function step(L, ms, c, k, asp, n) {
  var T = tOf(c, n); if (ms.bk) ms.bk(T); var w = windAt(c, T), kk = Math.max(0, vrNum(c, 'vrK', T)) / 100;
  setOut(L, ms, worldMat(c, T, asp, C, null), k);
  ms.J.forEach(function (j, i) { var b = ms.set[i], e = ms.se && ms.se[i] || {}, g = ms.q.copy(b.g), wt = (+e.msG || 0) / 100; if (wt < 0) g.multiplyScalar(Math.max(0, 1 + wt)); else g.y -= wt * (ms.wk || 1); if (w) { var wk = ms.wk || 1; g.x += w[0] * wk; g.y += w[1] * wk; g.z += w[2] * wk; } var l = g.length(); j.settings.stiffness = b.k * (e.msK == null ? 1 : e.msK / 100) * kk + (ms.k2 ? ms.k2 * Math.max(0, kk - 1) : 0); j.settings.gravityPower = l; if (l > 0) j.settings.gravityDir.copy(g).divideScalar(l); });
  ms.out.matrixWorld.copy(ms.out.matrix); ms.hit.forEach(function (o) { o.updateWorldMatrix(false, false); });
  ms.v.springBoneManager.update(DT);
  if (ms.se) ms.J.forEach(function (j, i) { if (ms.se[i] && +ms.se[i].msO) { j.bone.quaternion.copy(j._initialLocalRotation); j.bone.updateMatrix(); } }); /* 揺らさない束 */
}
/* ボーンのアニメーションがあるときは、刻みごとにその時刻の姿勢にする（髪や服が、体の動きに付いてくる） */
export function sway(L, ms, c, k, asp, T, exact, put) {
  ms.bk = put && (boneKeys(c).length || motsOf(c).length) ? function (t) { put(evalPose(c, t), t); } : null;
  if (!ms.J.length) return; var n = Math.max(0, Math.floor((T - c.start) / DT + 1e-3)), s = ms.sim[c.id], sig = sigOf(c, k, ms.sw);
  if (!s || s.sig !== sig || exact && s.rough) { s = ms.sim[c.id] = { sig: sig, cp: {}, n: -1e9, a: null, rough: false }; var ids = Object.keys(ms.sim); if (ids.length > 24) delete ms.sim[ids[0]]; }
  var from = null, at = -1e9, first = -SETTLE - Math.round(Math.min(3, c.in || 0) * 60); if (s.a && s.n <= n) { from = s.a; at = s.n; }
  for (var i = Math.floor(n / CP) * CP; i > at && i >= 0; i -= CP) if (s.cp[i]) { from = s.cp[i]; at = i; break; }
  /* プレビューで遠くへシークしたときは、少し手前から始める（揺れは数秒で落ち着くので、見た目はほとんど変わらない） */
  if (!exact && n - Math.max(at, first) > NEAR * 2) { from = null; at = n - NEAR; s.rough = true; s.cp = {}; } else if (!from) at = first;
  /* 前のコマの続きなら、姿勢は刻みを進めるときに計算するので、ここでは省く */
  var go = from && from === s.a && at < n; if (ms.bk && !go) ms.bk(tOf(c, at)); setOut(L, ms, worldMat(c, tOf(c, at), asp, C, null), k);
  if (from) load(ms, from); ms.out.updateMatrixWorld(true); if (!from) { ms.v.springBoneManager.reset(); ms.out.updateMatrixWorld(true); }
  for (var m = at + 1; m <= n; m++) { step(L, ms, c, k, asp, m); if (m >= 0 && m % CP === 0 && !s.cp[m]) s.cp[m] = save(ms); }
  if (at < n || !s.a) { s.n = n; s.a = save(ms); }
}

/** 時刻 T の姿勢・視線・表情・揺れを計算し、写し q（model.ts の node）へ移す。
    c0：クリップ、c：その時刻の値、o：{ mat 置き方, cam カメラ, k 1 の長さ（px）, asp, exact 書き出し } */
export function driveVrm(L, q, r, c0, c, T, o) {
  var ms = master(L, r), v = ms.v, p = vr(c, 'vrP') + poseSig(c), s = T - (c0.start || 0) + (c0.in || 0);
  /* 動きのファイルがあるときは、時刻ごとに姿勢が変わる */
  var mo = motsOf(c).length, cm = mo ? withMot(c, T, r.rig, o.redraw) : c; swayEdits(ms, o.md); if (mo || ms.pose !== p) { stand(v, r.rig, cm); restExtras(ms, r.rig, cm); ms.pose = mo ? null : p; }
  if (vr(c, 'vrS') !== 'off' && c0.id) { sway(L, ms, c0, o.k, o.asp, T, o.exact, function (w, t) { var g = withMot(w, t, r.rig); stand(v, r.rig, g); restExtras(ms, r.rig, g); }); if (ms.bk) { stand(v, r.rig, cm); restExtras(ms, r.rig, cm); } } else if (ms.J.length) { ms.out.matrix.identity(); v.springBoneManager.reset(); }
  var ex = v.expressionManager;
  if (ex) { ex.resetValues(); var mw = faceOf(cm, r.vx.ex), V = exWeights(o.md, r.vx.ex, withLip(c, T, r.vx.ex, function (n) { return Math.max(+c[exKey(n)] || 0, (mw[n] || 0) * 100); })); Object.keys(V).forEach(function (n) { ex.setValue(n, V[n]); if (V[n] > 1) ex.getExpression(n).weight = V[n]; });
    if (vr(c, 'vrB') !== 'off' && !blinks(cm) && ex.getExpression('blink')) ex.setValue('blink', Math.max(ex.getValue('blink') || 0, blinkAt(String(c0.id || ''), s))); }
  if (v.lookAt) { var l = vr(c, 'vrL'), la = v.lookAt;
    if (l === 'cam' && o.cam) { setOut(L, ms, o.mat, o.k); ms.out.updateMatrixWorld(true); la.lookAt(ms.q.set(o.cam.pos[0] / o.k, -o.cam.pos[1] / o.k, -o.cam.pos[2] / o.k)); }
    else { la.yaw = l === 'man' ? vrNum(c, 'vrX', T) : 0; la.pitch = l === 'man' ? -vrNum(c, 'vrY', T) : 0; }
    la.update(0); }
  /* 視線は人型の骨に入るので、もとの骨へ移してから、骨どうしの連動を計算する */
  if (v.humanoid) v.humanoid.update(); if (ex) ex.update(); if (v.nodeConstraintManager) v.nodeConstraintManager.update();
  if (!q.pairs) { q.pairs = []; var i = 0; q.obj.traverse(function (x) { if (x.userData.pre) return; q.pairs.push([ms.all[i++], x]); x.matrixAutoUpdate = true; }); }
  q.pairs.forEach(function (x) { var a = x[0], b = x[1]; b.position.copy(a.position); b.quaternion.copy(a.quaternion); b.scale.copy(a.scale); if (a.morphTargetInfluences) for (var j = 0; j < a.morphTargetInfluences.length; j++) b.morphTargetInfluences[j] = a.morphTargetInfluences[j]; });
  /* 表情で変わる色と、時間で流れる絵 */
  q.list.forEach(function (x) { x.own.forEach(function (m, j) { var a = x.src[j];
    if (m.isMToonMaterial) { Object.keys(a.uniforms).forEach(function (u) { var y = a.uniforms[u].value; if (y && y.isColor) m.uniforms[u].value.copy(y); }); m.uniforms.uvAnimationScrollXOffset.value = s * m.uvAnimationScrollXSpeedFactor; m.uniforms.uvAnimationScrollYOffset.value = s * m.uvAnimationScrollYSpeedFactor; m.uniforms.uvAnimationRotationPhase.value = s * m.uvAnimationRotationSpeedFactor; }
    else { if (a.color) m.color.copy(a.color); if (a.emissive) m.emissive.copy(a.emissive); } }); });
}
/** 動いて見えるか（モーションブラーを掛けるか） */
export function vrmMoves(c, g) { return !!(g && g.vrm && (boneKeys(c).length || motsOf(c).length)) || !!(g && g.vrm && g.vrm.sp && vr(c, 'vrS') !== 'off' && (+vr(c, 'vrW') > 0 || c.kf)); }
