// 3D の操作画面の計算（docs/three-d-plan.md の段階 3）：作業用の視点、つまみ（位置・回転・拡大）を動かしたときの値。
// 画面の座標は、中央が 0、右と下が正、縦 1080 の単位
import { BASE_H, apply, camAxes, inv, layerMat, mul, orthoDist, parentMat, project, unmat, type Cam, type M34, type V3 } from './scene3';

export type View = 'cam' | 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'free';
export const VIEWS: [View, string][] = [['cam', 'カメラ'], ['front', '正面'], ['back', '背面'], ['left', '左面'], ['right', '右面'], ['top', '上面'], ['bottom', '底面'], ['free', '自由な視点']];
/** 平行な視点の向き：[右, 下, 奥] */
const DIR: Record<string, [V3, V3, V3]> = {
  front: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], back: [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
  left: [[0, 0, -1], [0, 1, 0], [1, 0, 0]], right: [[0, 0, 1], [0, 1, 0], [-1, 0, 0]],
  top: [[1, 0, 0], [0, 0, -1], [0, 1, 0]], bottom: [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
};
/** 視点の状態：見ている点と、そこまでの距離。自由な視点は向き（度。a 上、b 右）も持つ */
export interface ViewState { at: V3; d: number; a?: number; b?: number }
export const FOV = 22.9;
const rad = (v: number) => (v * Math.PI) / 180;
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => add(a, b, -1);
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function viewDef(v: View): ViewState {
  if (v === 'free') return { at: [0, 0, -400], d: 6200, a: -20, b: -32 };
  return { at: v === 'front' || v === 'back' ? [0, 0, 0] : [0, 0, -900], d: 7400 };
}
/** 作業用の視点のカメラ */
export function viewCam(v: View, s: ViewState): Cam {
  if (v !== 'free') { const ax = DIR[v]; return { pos: add(s.at, ax[2], -s.d), at: s.at, roll: 0, fov: FOV, ortho: true, ax }; }
  const [a, b] = [rad(s.a || 0), rad(s.b || 0)];
  const f: V3 = [Math.sin(b) * Math.cos(a), -Math.sin(a), Math.cos(b) * Math.cos(a)];
  return { pos: add(s.at, f, -s.d), at: s.at, roll: 0, fov: FOV, ortho: false };
}
/** その点で、画面の 1 単位が空間のいくつ分か（カメラの後ろなら 0） */
export function unitAt(cam: Cam, p: V3): number {
  const half = Math.tan(rad(cam.fov) / 2) / (BASE_H / 2);
  if (cam.ortho) return half * orthoDist(cam);
  return Math.max(0, dot(sub(p, cam.pos), camAxes(cam)[2])) * half;
}
/** 画面の点を通る線 */
export function rayAt(cam: Cam, x: number, y: number): { o: V3; d: V3 } {
  const [r, d, f] = camAxes(cam), half = Math.tan(rad(cam.fov) / 2) / (BASE_H / 2);
  if (cam.ortho) { const k = half * orthoDist(cam); return { o: add(add(cam.pos, r, x * k), d, y * k), d: f }; }
  return { o: cam.pos, d: norm(add(add(f, r, x * half), d, y * half)) };
}
/** 線 ray に最も近い、O を通る軸 a の上の位置（O から）。ほとんど平行なら null */
export function onAxis(ray: { o: V3; d: V3 }, O: V3, a: V3): number | null {
  const w = sub(ray.o, O), b = dot(a, ray.d), den = 1 - b * b;
  if (den < 1e-3) return null;
  return (dot(w, a) - b * dot(w, ray.d)) / den;
}
/** 線と、O を通り n に垂直な面の交わる点。平行・後ろ側なら null */
export function onPlane(ray: { o: V3; d: V3 }, O: V3, n: V3, back = false): V3 | null {
  const k = dot(ray.d, n);
  if (Math.abs(k) < 1e-4) return null;
  const t = dot(sub(O, ray.o), n) / k;
  return t < 0 && !back ? null : add(ray.o, ray.d, t);
}
/** 線分を画面に写す（カメラの後ろに回る部分は切る）。映らなければ null */
export function segment(cam: Cam, a: V3, b: V3): [number, number, number, number] | null {
  if (!cam.ortho) {
    const f = camAxes(cam)[2], za = dot(sub(a, cam.pos), f), zb = dot(sub(b, cam.pos), f), N = 20;
    if (za < N && zb < N) return null;
    if (za < N) a = add(a, sub(b, a), (N - za) / (zb - za));
    else if (zb < N) b = add(b, sub(a, b), (N - zb) / (za - zb));
  }
  const p = project(cam, a), q = project(cam, b);
  return p && q ? [p[0], p[1], q[0], q[1]] : null;
}
/** つまみの軸の向き：local クリップの向き、world 空間の向き、view 画面の向き */
export function axesOf(mode: string, m: M34, cam: Cam): [V3, V3, V3] {
  if (mode === 'view') return camAxes(cam);
  if (mode === 'world') return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const x = norm([m[0], m[4], m[8]]), z0 = norm([m[2], m[6], m[10]]), y = norm(cross(z0, x));
  return [x, y, cross(x, y)];
}
type Get = (id: string) => any;
/** 空間で d だけ動かすときの、位置 X・Y（%）と Z の増え方（親の向き・大きさを戻す） */
export function moveBy(c: any, T: number, aspect: number, get: Get, d: V3): V3 {
  const p = parentMat(c, T, aspect, get), q = p && inv(p);
  const l: V3 = q ? sub(apply(q, d), apply(q, [0, 0, 0])) : d;
  return [(l[0] / (BASE_H * aspect)) * 100, (l[1] / BASE_H) * 100, l[2]];
}
/** M を、点 O を中心に軸 a のまわりで deg 度回す */
export function turned(M: M34, O: V3, a: V3, deg: number): M34 {
  const g = rad(deg), c = Math.cos(g), s = Math.sin(g), k = 1 - c, [x, y, z] = a;
  const R: M34 = [c + x * x * k, x * y * k - z * s, x * z * k + y * s, 0, y * x * k + z * s, c + y * y * k, y * z * k - x * s, 0, z * x * k - y * s, z * y * k + x * s, c + z * z * k, 0];
  const o = apply(R, O);
  [3, 7, 11].forEach((i, j) => { R[i] = O[j] - o[j]; });
  return mul(R, M);
}
/** 空間での置き方 W になる、回転 X・Y・Z。was（いまの値）に近い表し方を選ぶ（180° を超えても値が飛ばない） */
export function anglesOf(c: any, T: number, aspect: number, get: Get, W: M34, was: V3): V3 {
  const p = parentMat(c, T, aspect, get), q = p && inv(p), v = unmat(q ? mul(q, W) : W, c, T, aspect);
  const near = (a: number, b: number) => a + Math.round((b - a) / 360) * 360;
  const L = [[v.rx, v.ry, v.rot], [v.rx + 180, 180 - v.ry, v.rot + 180]].map((e) => e.map((a, i) => +near(a, was[i]).toFixed(2)) as V3);
  const far = (e: V3) => e.reduce((n, a, i) => n + Math.abs(a - was[i]), 0);
  return far(L[1]) < far(L[0]) - 1e-6 ? L[1] : L[0];
}
/** 回り込み：目標のまわりを回す（度。a 上、b 右）。真上・真下は越えない */
export function orbit(pos: V3, at: V3, da: number, db: number): V3 {
  const v = sub(pos, at), d = Math.hypot(...v) || 1;
  const a = Math.max(-89.5, Math.min(89.5, (Math.asin(Math.max(-1, Math.min(1, v[1] / d))) * 180) / Math.PI + da)), b = (Math.atan2(v[0], v[2]) * 180) / Math.PI + db;
  return [at[0] + Math.sin(rad(b)) * Math.cos(rad(a)) * d, at[1] + Math.sin(rad(a)) * d, at[2] + Math.cos(rad(b)) * Math.cos(rad(a)) * d];
}
/** 平らな面に線が当たる所：[横, 縦]（クリップの中の座標、中央が 0）と、カメラからの遠さ */
export function hitPlane(ray: { o: V3; d: V3 }, W: M34): { p: [number, number]; far: number } | null {
  const q = inv(W);
  if (!q) return null;
  const n = norm(cross([W[0], W[4], W[8]], [W[1], W[5], W[9]])), O: V3 = [W[3], W[7], W[11]], h = onPlane(ray, O, n);
  if (!h) return null;
  const l = apply(q, h);
  return { p: [l[0], l[1]], far: dot(sub(h, ray.o), ray.d) };
}
/** すべての点が入るように、見る点と距離を決める */
export function fitTo(v: View, s: ViewState, pts: V3[], aspect: number): ViewState {
  if (!pts.length) return viewDef(v);
  const [r, d, f] = camAxes(viewCam(v, s)), box = [r, d, f].map((a) => { const L = pts.map((p) => dot(p, a)); return [Math.min(...L), Math.max(...L)]; });
  const mid = box.map((b) => (b[0] + b[1]) / 2), at = add(add(add([0, 0, 0], r, mid[0]), d, mid[1]), f, mid[2]);
  const h = Math.max(box[1][1] - box[1][0], (box[0][1] - box[0][0]) / aspect, 300) * 1.25;
  return { ...s, at, d: h / 2 / Math.tan(rad(FOV) / 2) + (v === 'free' ? (box[2][1] - box[2][0]) / 2 : 0) };
}
export { layerMat };
