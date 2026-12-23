// 3D の計算（画面・書き出しで共通。描画のしくみに頼らない）。
//
// 座標：1080p 基準の画素。画面の中央が原点で、X は右、Y は下、Z は奥。3D レイヤーを置かなければ、カメラは何も変えない
// （標準のカメラは、Z＝0 の面が画面にぴったり収まる位置にある）。
// 保存の形（クリップに項目を足すだけ）
//   3D レイヤー … d3:1、z・rx・ry（位置の奥行きと回転）。X・Y・大きさ・Z 回転は、これまでの x・y・scale・rot
//   カメラ     … 調整レイヤー（type:'adj'）に cam:1。古い版では、何もしない調整レイヤーとして開ける
import { interp, repTime, srcTime, type Kf, type KfClip } from './keyframes';

export type V3 = [number, number, number];
/** 3 行 4 列（右の列が位置） */
export type M34 = number[];

/** 35mm フィルムの幅（mm）。焦点距離と画角の換算に使う */
export const FILM = 36;
export const BASE_H = 1080;

/** 3D で足した項目の、はじめの値 */
export const D3_DEF: Record<string, number> = {
  x: 0, y: 0, z: 0, scale: 100, rx: 0, ry: 0, rot: 0, op: 100,
  // カメラ：位置（cz はなければ標準の距離）・目標・傾き・焦点距離・平行投影
  cx: 0, cy: 0, tx: 0, ty: 0, tz: 0, cr: 0, fl: 50, co: 0,
};

/** 3D レイヤーの、置き方の項目（絵そのものは変えない） */
export const D3_KEYS = ['z', 'rx', 'ry'];

type Clip3 = KfClip & Record<string, unknown>;

export function is3d(c: any): boolean {
  return !!c && !!c.d3 && (c.type === 'media' || c.type === 'title');
}
export function isCam(c: any): boolean {
  return !!c && c.type === 'adj' && !!c.cam;
}

/** 新しいカメラのクリップ。ccSat:0 は必ず入れる：色の項目がない調整レイヤーには、3D を知らない版（0.55.0 まで）が既定の色補正を掛けるため */
export function newCam(o: { id: string; tr: string; start: number; out: number }) {
  return { type: 'adj' as const, cam: 1, in: 0, label: 'カメラ', ccSat: 0, ...o };
}

/** 時刻 T の値（キーフレームがあれば、その動き） */
export function num3(c: Clip3, k: string, T: number, def = D3_DEF[k] ?? 0): number {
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
}

/** カメラ（なければ標準）。aspect は画面の横÷縦 */
export function camAt(c: Clip3 | null | undefined, T: number, aspect: number): Cam {
  const g = (k: string, d?: number) => (c ? num3(c, k, T, d) : d ?? D3_DEF[k]);
  const fl = Math.max(1, g('fl'));
  return {
    pos: [g('cx'), g('cy'), g('cz', -camDist(aspect))],
    at: [g('tx'), g('ty'), g('tz')],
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

/** カメラの向き：右・下・前（どれも長さ 1） */
export function camAxes(c: Cam): [V3, V3, V3] {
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
export function layerMat(c: Clip3, T: number, aspect: number): M34 {
  const sc = Math.max(0, num3(c, 'scale', T)) / 100;
  // 向きはエフェクトの「3D 回転」と同じ：Y は右側が奥へ、X は下側が手前へ
  const [a, b, g] = [-rad(num3(c, 'rx', T)), -rad(num3(c, 'ry', T)), rad(num3(c, 'rot', T))];
  const [ca, sa, cb, sb, cg, sg] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
  return [
    cb * cg * sc, -cb * sg * sc, sb * sc, (num3(c, 'x', T) / 100) * BASE_H * aspect,
    (ca * sg + sa * sb * cg) * sc, (ca * cg - sa * sb * sg) * sc, -sa * cb * sc, (num3(c, 'y', T) / 100) * BASE_H,
    (sa * sg - ca * sb * cg) * sc, (sa * cg + ca * sb * sg) * sc, ca * cb * sc, num3(c, 'z', T),
  ];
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
