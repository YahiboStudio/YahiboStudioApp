// 3D の計算（画面・書き出しで共通。描画のしくみに頼らない）。
//
// 座標：1080p 基準の画素。画面の中央が原点で、X は右、Y は下、Z は奥。3D レイヤーを置かなければ、カメラは何も変えない
// （標準のカメラは、Z＝0 の面が画面にぴったり収まる位置にある）。
// 保存の形（クリップに項目を足すだけ）
//   3D レイヤー … d3:1、z・rx・ry（位置の奥行きと回転）。X・Y・大きさ・Z 回転は、これまでの x・y・scale・rot
//                  sxp・syp 横・縦だけの拡大（%）、apx・apy・apz 回転と拡大の中心、bbd カメラの方を向く、d3s 'f' 表だけ映す
//   ヌル       … 調整レイヤーに nul:1。映らない。ほかのクリップの親にする
//   親子付け   … par 親のクリップの id、pari 付けたときの親の置き方の逆（付けても見た目が変わらないように）
//                  parb 親のボーンの名前（キャラクターの手などに付ける。ボーンの位置と向きは、画面の側から setBoneMat で受け取る）
//   カメラ     … 調整レイヤー（type:'adj'）に cam:1。古い版では、何もしない調整レイヤーとして開ける
import { exprAt, interp, repTime, srcTime, type Kf, type KfClip } from './keyframes';

export type V3 = [number, number, number];
/** 3 行 4 列（右の列が位置） */
export type M34 = number[];

/** 35mm フィルムの幅（mm）。焦点距離と画角の換算に使う */
export const FILM = 36;
export const BASE_H = 1080;

/** 3D で足した項目の、はじめの値 */
export const D3_DEF: Record<string, number> = {
  x: 0, y: 0, z: 0, scale: 100, sxp: 100, syp: 100, apx: 0, apy: 0, apz: 0, rx: 0, ry: 0, rot: 0, op: 100,
  // カメラ：位置（cz はなければ標準の距離）・目標・傾き・焦点距離・平行投影
  cx: 0, cy: 0, tx: 0, ty: 0, tz: 0, cr: 0, fl: 50, co: 0, ca: 0, cb: 0,
};

/** 3D レイヤーの、置き方の項目（絵そのものは変えない） */
export const D3_KEYS = ['z', 'rx', 'ry', 'sxp', 'syp', 'apx', 'apy', 'apz'];
/** カメラの、動かせる項目 */
export const CAM_KEYS = ['cx', 'cy', 'cz', 'tx', 'ty', 'tz', 'ca', 'cb', 'cr', 'fl'];

type Clip3 = KfClip & Record<string, unknown>;

export function is3d(c: any): boolean {
  return !!c && (!!c.d3 || !!c.md) && (c.type === 'media' || c.type === 'title');
}
export function isCam(c: any): boolean {
  return !!c && c.type === 'adj' && !!c.cam;
}

export function isNull3(c: any): boolean {
  return !!c && c.type === 'adj' && !!c.nul;
}
/** 映らないもの（カメラ・ヌル・ライト。ライトの中身は light3.ts） */
export const isAux = (c: any): boolean => isCam(c) || isNull3(c) || (!!c && c.type === 'adj' && !!c.lgt);
/** カメラ・ヌルの、キーフレームを付けられる項目（ライトは light3.ts の lightKeys） */
export const aux3Keys = (c: any): string[] => (isCam(c) ? CAM_KEYS.filter((k) => (c.c1 ? !/^t/.test(k) : !/^c[ab]$/.test(k))) : ['x', 'y', 'z', 'rx', 'ry', 'rot', 'scale']);
/** 新しいヌル */
export function newNull(o: { id: string; tr: string; start: number; out: number }) {
  return { type: 'adj' as const, nul: 1, in: 0, label: 'ヌル', ccSat: 0, ...o };
}

/** 新しいカメラのクリップ。ccSat:0 は必ず入れる：色の項目がない調整レイヤーには、3D を知らない版（0.55.0 まで）が既定の色補正を掛けるため */
export function newCam(o: { id: string; tr: string; start: number; out: number }) {
  return { type: 'adj' as const, cam: 1, in: 0, label: 'カメラ', ccSat: 0, mb: 0, ...o };
}

/** 時刻 T の値（キーフレームがあれば、その動き） */
export function num3(c: Clip3, k: string, T: number, def = D3_DEF[k] ?? 0): number {
  const x = exprAt(c, k, T, def); if (x != null) return x;
  const l = (c.kf as Record<string, Kf[]> | undefined)?.[k];
  if (l && l.length) return interp(l, repTime(c, l, srcTime(c, T)));
  const v = c[k];
  return v == null || v === '' || isNaN(+(v as number)) ? def : +(v as number);
}

/** 標準のカメラの距離：焦点距離 fl で、Z＝0 の面の幅が画面にぴったり収まる */
export function camDist(aspect: number, fl = 50): number {
  return ((BASE_H * aspect) / 2) * (fl / (FILM / 2));
}

export interface Cam {
  pos: V3;
  at: V3;
  roll: number;
  /** 縦の画角（度） */
  fov: number;
  ortho: boolean;
  /** 向き（親に合わせて回したとき） */
  ax?: [V3, V3, V3];
}

/** カメラ（なければ標準）。aspect は画面の横÷縦 */
export function camAt(c: Clip3 | null | undefined, T: number, aspect: number): Cam {
  const g = (k: string, d?: number) => (c ? num3(c, k, T, d) : d ?? D3_DEF[k]);
  const fl = Math.max(1, g('fl'));
  const pos: V3 = [g('cx'), g('cy'), g('cz', -camDist(aspect))];
  return {
    pos,
    // c1：目標点を使わず、向き（ca 上・cb 右）を直接決める
    at: c && c.c1 ? aim(pos, g('ca'), g('cb'), Math.max(1, Math.abs(pos[2]))) : [g('tx'), g('ty'), g('tz')],
    roll: g('cr'),
    fov: (2 * Math.atan(FILM / 2 / fl / aspect) * 180) / Math.PI,
    ortho: !!g('co'),
  };
}

const rad = (d: number) => (d * Math.PI) / 180;
const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 向き（度。a は上、b は右）で d だけ先の点 */
export function aim(p: V3, a: number, b: number, d: number): V3 {
  const [u, v] = [rad(a), rad(b)];
  return [p[0] + Math.sin(v) * Math.cos(u) * d, p[1] - Math.sin(u) * d, p[2] + Math.cos(v) * Math.cos(u) * d];
}
/** 目標点を見ている向き → [上, 右]（度） */
export function aimOf(p: V3, at: V3): [number, number] {
  const d = norm([at[0] - p[0], at[1] - p[1], at[2] - p[2]]);
  return [(-Math.asin(Math.max(-1, Math.min(1, d[1]))) * 180) / Math.PI, (Math.atan2(d[0], d[2]) * 180) / Math.PI];
}

/** カメラの向き：右・下・前（どれも長さ 1） */
export function camAxes(c: Cam): [V3, V3, V3] {
  if (c.ax) return c.ax;
  let f = norm([c.at[0] - c.pos[0], c.at[1] - c.pos[1], c.at[2] - c.pos[2]]);
  if (c.at.every((v, i) => Math.abs(v - c.pos[i]) < 1e-9)) f = [0, 0, 1];
  // 真上・真下を見るときは、奥を上にする
  const down: V3 = Math.abs(f[1]) > 0.99999 ? [0, 0, f[1] > 0 ? -1 : 1] : [0, 1, 0];
  const r = norm(cross(down, f));
  const d = cross(f, r);
  const a = rad(c.roll), co = Math.cos(a), s = Math.sin(a);
  const mix = (p: V3, q: V3, u: number, v: number): V3 => [p[0] * u + q[0] * v, p[1] * u + q[1] * v, p[2] * u + q[2] * v];
  return [mix(r, d, co, s), mix(d, r, co, -s), f];
}

/** レイヤーの置き方：点 p を、大きさ → Z 回転 → Y 回転 → X 回転 → 位置 の順に動かす行列 */
export function layerMat(c: Clip3, T: number, aspect: number, face?: [V3, V3, V3]): M34 {
  const sc = Math.max(0, num3(c, 'scale', T)) / 100, kx = num3(c, 'sxp', T) / 100, ky = num3(c, 'syp', T) / 100;
  const m = turn(c, T, aspect, sc);
  // カメラの方を向く：X・Y の回転の代わりに、カメラの向きを使う（Z 回転は残る）
  if (face && c.bbd) {
    const g = rad(num3(c, 'rot', T)), [co, si] = [Math.cos(g) * sc, Math.sin(g) * sc], [r, d, f] = face;
    for (let i = 0; i < 3; i++) { m[i * 4] = r[i] * co + d[i] * si; m[i * 4 + 1] = d[i] * co - r[i] * si; m[i * 4 + 2] = f[i] * sc; }
  }
  // 回転と拡大の中心：そこを動かさずに回す
  const a: V3 = [num3(c, 'apx', T), num3(c, 'apy', T), num3(c, 'apz', T)];
  for (let i = 0; i < 12; i += 4) {
    m[i] *= kx; m[i + 1] *= ky;
    m[i + 3] += a[i / 4] - (m[i] * a[0] + m[i + 1] * a[1] + m[i + 2] * a[2]);
  }
  return m;
}
function turn(c: Clip3, T: number, aspect: number, sc: number): M34 {
  // 向きはエフェクトの「3D 回転」と同じ：Y は右側が奥へ、X は下側が手前へ
  const [a, b, g] = [-rad(num3(c, 'rx', T)), -rad(num3(c, 'ry', T)), rad(num3(c, 'rot', T))];
  const [ca, sa, cb, sb, cg, sg] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
  return [
    cb * cg * sc, -cb * sg * sc, sb * sc, (num3(c, 'x', T) / 100) * BASE_H * aspect,
    (ca * sg + sa * sb * cg) * sc, (ca * cg - sa * sb * sg) * sc, -sa * cb * sc, (num3(c, 'y', T) / 100) * BASE_H,
    (sa * sg - ca * sb * cg) * sc, (sa * cg + ca * sb * sg) * sc, ca * cb * sc, num3(c, 'z', T),
  ];
}

/** a のあとに b（a∘b） */
export function mul(a: M34, b: M34): M34 {
  const o: M34 = [];
  for (let r = 0; r < 12; r += 4) for (let k = 0; k < 4; k++) o.push(a[r] * b[k] + a[r + 1] * b[k + 4] + a[r + 2] * b[k + 8] + (k === 3 ? a[r + 3] : 0));
  return o;
}
/** 逆。つぶれていて求められないときは null */
export function inv(m: M34): M34 | null {
  const [a, b, c, x, d, e, f, y, g, h, i, z] = m, D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!(Math.abs(D) > 1e-12)) return null;
  const n = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / D);
  return [0, 3, 6].flatMap((k) => [n[k], n[k + 1], n[k + 2], -(n[k] * x + n[k + 1] * y + n[k + 2] * z)]);
}
type Get = (id: string) => any;
/** 親 p の中での、ボーン b の位置と向き（モデルを読み終えていなければ null） */
type BoneMat = (p: any, b: string, T: number) => M34 | null;
let boneMat: BoneMat | null = null;
export function setBoneMat(f: BoneMat | null): void { boneMat = f; }
function baseMat(p: any, b: string | undefined, T: number, aspect: number, get: Get): M34 {
  const m = worldMat(p, T, aspect, get), q = b && boneMat ? boneMat(p, b, T) : null;
  return q ? mul(m, q) : m;
}
/** 親（あれば）。自分をたどって戻るものと、親にできないものは、ないものとして扱う */
export function parentOf(c: any, get: Get): any {
  const p = c && c.par ? get(c.par) : null;
  return p && canParent(p) && !loops(p, c.id, get) ? p : null;
}
export function canParent(p: any): boolean {
  return !!p && (p.type === 'media' || p.type === 'title' || isNull3(p));
}
/** p から親をたどると id に着くか */
export function loops(p: any, id: string, get: Get): boolean {
  for (let q = p, n = 0; q; q = q.par ? get(q.par) : null) if (q.id === id || ++n > 32) return true;
  return false;
}
/** 親の動き（親がなければ null）。親を解除したものは、解除したときの動きを pari に持つことがある */
export function parentMat(c: any, T: number, aspect: number, get: Get): M34 | null {
  const p = parentOf(c, get);
  if (!p) return c && !c.par && Array.isArray(c.pari) && c.pari.length === 12 ? c.pari : null;
  const m = baseMat(p, c.parb, T, aspect, get);
  return Array.isArray(c.pari) && c.pari.length === 12 ? mul(m, c.pari) : m;
}
/** 親を付ける（見た目は変えない）。bone：親のボーンに付けるとき。付けられないときは false */
export function bind3(c: any, id: string, T: number, aspect: number, get: Get, bone = ''): boolean {
  const p = get(id);
  if (!p || !canParent(p) || loops(p, c.id, get)) return false;
  release3(c, T, aspect, get);
  const back = inv(baseMat(p, bone, T, aspect, get));
  if (!back) return false;
  c.pari = Array.isArray(c.pari) ? mul(back, c.pari) : back;
  c.par = id;
  if (bone) c.parb = bone;
  return true;
}
/** 付けた所（ボーン）の位置と向きに合わせる。大きさの見た目は変えない。rx：そろえたあとの X の回転 */
export function snap3(c: any, T: number, aspect: number, get: Get, rx = 0): boolean {
  if (!parentOf(c, get)) return false;
  const k = Math.cbrt(Math.abs(det(worldMat(c, T, aspect, get)))), kf = c.kf || {}, moving = ['x', 'y', 'scale', 'rot', ...D3_KEYS].some((q) => kf[q] && kf[q].length);
  const t = { ...c, x: 0, y: 0, z: 0, rx, ry: 0, rot: 0, apx: c.apx, apy: c.apy, apz: c.apz }; delete t.kf; delete t.pari;
  const k1 = Math.cbrt(Math.abs(det(worldMat(t, T, aspect, get)))), s = num3(t, 'scale', T); if (!(k > 1e-9) || !(k1 > 1e-9)) return false;
  t.scale = +((s * k) / k1).toFixed(3);
  // 動きが付いているときは、その動きを残し、今の時刻でぴったり合うように土台だけを変える
  if (moving) { const own = inv(layerMat(c, T, aspect)); if (!own) return false; c.pari = mul(layerMat(t, T, aspect), own); return true; }
  delete c.pari; ['x', 'y', 'z', 'rx', 'ry', 'rot', 'scale'].forEach((q) => { c[q] = t[q]; });
  return true;
}
/** 親を解除する（見た目は変えない）。値で表せるときは位置・回転・拡大率に直し、表せないとき（キーフレームがあるなど）は動きのまま残す */
export function release3(c: any, T: number, aspect: number, get: Get): void {
  const base = parentMat(c, T, aspect, get);
  delete c.par; delete c.pari; delete c.parb;
  if (!base) return;
  if (!isCam(c)) {
    const was = mul(base, layerMat(c, T, aspect)), kf = c.kf || {};
    if (!['x', 'y', 'scale', 'rot', ...D3_KEYS].some((k) => kf[k] && kf[k].length)) {
      const v = unmat(was, c, T, aspect), t = { ...c, ...v }, now = layerMat(t, T, aspect);
      if (now.every((q, i) => Math.abs(q - was[i]) < (i % 4 === 3 ? 0.6 : 0.002))) { Object.assign(c, v); return; }
    }
  }
  c.pari = base;
}
/* 置き方から、位置・回転・拡大率を求める（turn の逆） */
export function unmat(m: M34, c: Clip3, T: number, aspect: number) {
  const len = (i: number) => Math.hypot(m[i], m[i + 4], m[i + 8]), sz = len(2) || 1e-9, sx = len(0) || 1e-9, sy = len(1) || 1e-9;
  const deg = (v: number) => +((v * 180) / Math.PI).toFixed(3), b = Math.asin(Math.max(-1, Math.min(1, m[2] / sz)));
  const a: V3 = [num3(c, 'apx', T), num3(c, 'apy', T), num3(c, 'apz', T)];
  const at = [0, 4, 8].map((i) => m[i + 3] - a[i / 4] + m[i] * a[0] + m[i + 1] * a[1] + m[i + 2] * a[2]), r = (v: number) => +v.toFixed(3);
  return {
    x: +((at[0] / (BASE_H * aspect)) * 100).toFixed(4), y: +((at[1] / BASE_H) * 100).toFixed(4), z: r(at[2]),
    rx: deg(-Math.atan2(-m[6], m[10])), ry: deg(-b), rot: deg(Math.atan2(-m[1] / sy, m[0] / sx)),
    scale: r(sz * 100), sxp: r((sx / sz) * 100), syp: r((sy / sz) * 100),
  };
}
/** 親まで入れた置き方。face はカメラの向き（「カメラの方を向く」に使う） */
export function worldMat(c: any, T: number, aspect: number, get: Get, face?: [V3, V3, V3]): M34 {
  const p = parentMat(c, T, aspect, get);
  if (!p) return layerMat(c, T, aspect, face);
  const m = mul(p, layerMat(c, T, aspect));
  if (!face || !c.bbd) return m;
  // 位置だけ親に付いていき、向きはカメラに合わせる
  const l = layerMat(c, T, aspect, face), k = Math.cbrt(Math.abs(det(p)));
  const a: V3 = [num3(c, 'apx', T), num3(c, 'apy', T), num3(c, 'apz', T)], to = apply(m, a), o = l.map((v) => v * k);
  const at = [0, 4, 8].map((i) => o[i] * a[0] + o[i + 1] * a[1] + o[i + 2] * a[2]);
  [3, 7, 11].forEach((i, j) => { o[i] = to[j] - at[j]; });
  return o;
}
function det(m: M34): number { return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]); }
/** 親まで入れたカメラ */
export function worldCam(c: any, T: number, aspect: number, get: Get): Cam {
  const cam = camAt(c, T, aspect), p = c ? parentMat(c, T, aspect, get) : null;
  if (!p) return cam;
  const [, d, f] = camAxes(cam), rot = (v: V3): V3 => [0, 4, 8].map((i) => p[i] * v[0] + p[i + 1] * v[1] + p[i + 2] * v[2]) as V3;
  // 親がゆがんでいても、向きは直交させる
  const F = norm(rot(f)), d0 = rot(d), R = norm(cross(d0, F)), D = cross(F, R);
  return { ...cam, pos: apply(p, cam.pos), at: apply(p, cam.at), ax: [R, D, F] };
}
/** 平らな面の表（手前）が、カメラに見えているか */
export function facing(m: M34, cam: Cam): boolean {
  const n = cross([m[0], m[4], m[8]], [m[1], m[5], m[9]]), f = camAxes(cam)[2];
  const v: V3 = cam.ortho ? f : [m[3] - cam.pos[0], m[7] - cam.pos[1], m[11] - cam.pos[2]];
  return n[0] * v[0] + n[1] * v[1] + n[2] * v[2] > 0;
}
/** 動きのある項目があるか（モーションブラーを掛けるかどうか） */
export function moves3(c: any, get: Get, n = 0): boolean {
  if (!c || n > 32) return false;
  const kf = c.kf || {}, keys = isCam(c) ? CAM_KEYS : ['x', 'y', 'scale', 'rot', ...D3_KEYS];
  return keys.some((k) => (kf[k] && kf[k].length > 1) || (c.xpr && (c.xpr[k] || c.xpr['@pos']))) || !!c.pa || (isCam(c) && !!c.sk) || !!c.parb || moves3(parentOf(c, get), get, n + 1);
}

export function apply(m: M34, p: V3): V3 {
  return [0, 4, 8].map((i) => m[i] * p[0] + m[i + 1] * p[1] + m[i + 2] * p[2] + m[i + 3]) as V3;
}

/** 点を画面の位置（中央が 0、1080p 基準の画素）へ。後ろにあれば null */
export function project(cam: Cam, p: V3): [number, number, number] | null {
  const [r, d, f] = camAxes(cam);
  const v: V3 = [p[0] - cam.pos[0], p[1] - cam.pos[1], p[2] - cam.pos[2]];
  const dot = (q: V3) => v[0] * q[0] + v[1] * q[1] + v[2] * q[2];
  const z = dot(f);
  const half = Math.tan(rad(cam.fov) / 2);
  if (cam.ortho) {
    const k = BASE_H / 2 / (half * orthoDist(cam));
    return [dot(r) * k, dot(d) * k, z];
  }
  if (z <= 0) return null;
  const k = BASE_H / 2 / half / z;
  return [dot(r) * k, dot(d) * k, z];
}

/** 平行投影の大きさ：目標までの距離で、遠近のあるときと同じ大きさに見えるようにする */
export function orthoDist(cam: Cam): number {
  return Math.max(1, Math.hypot(cam.at[0] - cam.pos[0], cam.at[1] - cam.pos[1], cam.at[2] - cam.pos[2]));
}

/** 時刻 T に映るもの（下から上へ）を、3D のまとまりに分ける。間に 3D でないクリップがあれば、そこで切れる */
export function groups3<T extends { id: string }>(shown: T[], is: (c: T) => boolean): T[][] {
  const out: T[][] = [];
  let cur: T[] | null = null;
  shown.forEach((c) => {
    if (!is(c)) { cur = null; return; }
    if (!cur) out.push((cur = []));
    cur.push(c);
  });
  return out;
}
