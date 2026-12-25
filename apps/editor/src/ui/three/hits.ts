// @ts-nocheck
/* 体の当たり（揺れる髪や服が、体に入り込まないようにする球とカプセル）。VRM は当たり判定、MMD は剛体から作ったもの。
   変更（core/modelEdit.ts の mc_〜）は、揺れの計算役（ms）にだけ入れる */
import { colOff, newCols } from '../../core/modelEdit';

/** もとの形のときに、当たりとボーンの向きを控える。L0：[番号, 当たり] */
export function prepCols(L, root, L0) {
  root.updateMatrixWorld(true); var by = {}, q = {}, p = new L.Vector3(), s = new L.Vector3(), inv = function (o) { var r = new L.Quaternion(); o.matrixWorld.decompose(p, r, s); return r.invert(); };
  root.traverse(function (o) { if (o.userData.mbi != null) { by[o.userData.mbi] = o; q[o.userData.mbi] = inv(o); } });
  var list = L0.filter(function (x) { return x[1].shape && x[1].shape.offset && x[1].shape.radius != null && !x[1].shape.normal; }).map(function (x) {
    var o = x[1], h = o.shape, b = o.parent; while (b && b.userData.mbi == null) b = b.parent;
    return { k: 'mc_' + x[0], o: o, shape: h, b: b ? b.userData.mbi : -1, r: h.radius, a: h.offset.clone(), c: h.tail ? h.tail.clone() : null, p: o.position.clone(), q: o.parent ? inv(o.parent) : new L.Quaternion() }; });
  return { list: list, by: by, q: q };
}
function off(h) { return { offset: h.offset, calculateCollision: function () { return 1; } }; }
/** 変更を入れる。返す値は、使う当たり */
export function putCols(L, ms, m) {
  var Z = ms.cols; if (!Z || !ms.J.length) return; var H = m && m.glb ? m.glb.y : 1;
  Z.list.forEach(function (x) {
    var e = m && m[x.k] || {}, r = e.mcR == null ? 1 : e.mcR / 100, l = e.mcH == null ? 1 : e.mcH / 100, h = x.shape, d = colOff(e, H); x.on = !+e.mcO; h.radius = x.r * r;
    if (x.c) { var mid = x.a.clone().add(x.c).multiplyScalar(0.5); h.offset.copy(x.a).sub(mid).multiplyScalar(l).add(mid); h.tail.copy(x.c).sub(mid).multiplyScalar(l).add(mid); }
    x.o.position.copy(x.p).add(new L.Vector3().fromArray(d).applyQuaternion(x.q)); x.o.updateMatrix(); x.o.shape = x.on ? h : off(h);
  });
  var add = newCols(m).map(function (k) {
    var e = m[k], b = Z.by[e.mcB]; if (!b) return null; var h = Math.max(0, +e.mcL || 0) / 200 * H, r = Math.max(0, e.mcV == null ? 4 : +e.mcV) / 100 * H, o = new L.VRMSpringBoneCollider(h ? new L.VRMSpringBoneColliderShapeCapsule({ offset: new L.Vector3(0, -h, 0), tail: new L.Vector3(0, h, 0), radius: r }) : new L.VRMSpringBoneColliderShapeSphere({ radius: r })), q = Z.q[e.mcB];
    var M4 = new L.Matrix4().compose(new L.Vector3().fromArray(colOff(e, H)).applyQuaternion(q), q, new L.Vector3(1, 1, 1));
    /* 骨組みには入れない（写しと、骨の並びがずれるため）。置き場所は、付けた骨から毎回計算する */
    o.updateWorldMatrix = function () { o.matrixWorld.multiplyMatrices(b.matrixWorld, M4); var f = o.shape.offset, t = o.matrixWorld.elements; o.colliderMatrix.copy(o.matrixWorld); [0, 1, 2].forEach(function (i) { o.colliderMatrix.elements[12 + i] += t[i] * f.x + t[4 + i] * f.y + t[8 + i] * f.z; }); };
    return { k: k, o: o, shape: o.shape, b: +e.mcB, on: true, bone: b };
  }).filter(Boolean);
  if (add.length || ms.addg) {
    if (!ms.addg) { ms.addg = { colliders: [] }; ms.J.forEach(function (j) { j.colliderGroups = j.colliderGroups.concat([ms.addg]); }); } ms.addg.colliders = add.map(function (x) { return x.o; });
    var hit = new Set(); (ms.hit0 = ms.hit0 || ms.hit).forEach(function (o) { hit.add(o); }); add.forEach(function (x) { for (var o = x.bone; o && o !== ms.out; o = o.parent) hit.add(o); }); ms.hit = ms.all.filter(function (o) { return hit.has(o); }).concat(add.map(function (x) { return x.o; }));
  }
  ms.now = Z.list.concat(add);
}
/** 今の当たりの場所（画面に重ねる線のため）：[{ k 鍵, b ボーンの番号, a・c 端の位置（球は c が null）, r 半径, on }] */
export function colsAt(L, ms, I) {
  return (ms && ms.now || []).map(function (x) {
    x.o.updateWorldMatrix(true, false); var at = function (v) { return v.clone().applyMatrix4(x.o.matrixWorld).applyMatrix4(I).toArray(); }; return { k: x.k, b: x.b, a: at(x.shape.offset), c: x.shape.tail ? at(x.shape.tail) : null, r: x.shape.radius, on: x.on };
  });
}
