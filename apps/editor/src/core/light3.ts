// 3D のライトと影の計算（描画のしくみに頼らない。描くのは ui/three/render.ts）。
//
// 保存の形（クリップに項目を足すだけ。カメラと同じく調整レイヤーなので、古い版では何もしないものとして開ける）
//   ライト … type:'adj' に lgt：'amb' 環境光・'dir' 平行光・'spot' スポットライト・'point' 点光源
//            cx・cy・cz 位置、tx・ty・tz 目標点（カメラと同じ項目）
//            lgC 色・lgI 明るさ（%）・lgA 円すいの角度・lgF ふちのぼかし（%）
//            lgK 距離による減り方（'' なし・'s' なめらか・'q' 現実と同じ）・lgR その距離
//            lgS 影を落とす（1・0）・lgD 影の濃さ（%）・lgB 影のぼかし（1080p 基準の画素）
//   3D レイヤー … lgOn:0 ライトの影響を受けない、lgCs:0 影を落とさない、lgRs:0 影を受けない、lgSp つや（%）。なければ、どれも「する」・つやは 0
// ライトが 1 つもないときは、これまでどおり明るさを変えずに描く
import { isCam, num3, worldCam, type M34, type V3, apply } from './scene3';

export type LightKind = 'amb' | 'dir' | 'spot' | 'point';
export const LIGHTS: [LightKind, string][] = [['dir', '平行光'], ['spot', 'スポットライト'], ['point', '点光源'], ['amb', '環境光']];
export const FALLS: [string, string][] = [['', 'なし'], ['s', 'なめらか'], ['q', '現実と同じ']];
export const LGT_DEF: Record<string, number> = { lgI: 100, lgA: 60, lgF: 50, lgR: 2000, lgD: 60, lgB: 20, lgSp: 0 };
/** 環境光を置いていないときに入れる環境光（%） */
export const AMB_DEF = 30;
/** 影を描くライトの数の上限（絵を同時に読める数が限られるため） */
export const MAX_SHADOWS = 4;

export function isLight(c: any): boolean {
  return !!c && c.type === 'adj' && LIGHTS.some((x) => x[0] === c.lgt);
}
export const lightName = (c: any): string => (LIGHTS.find((x) => x[0] === c.lgt) || ['', 'ライト'])[1];
/** 位置を持つもの（カメラと、環境光のほかのライト） */
export const hasPos = (c: any): boolean => isCam(c) || (isLight(c) && c.lgt !== 'amb');
/** 目標点を持つもの */
export const hasAt = (c: any): boolean => (isCam(c) ? !c.c1 : isLight(c) && (c.lgt === 'dir' || c.lgt === 'spot'));

/** ライトの、キーフレームを付けられる項目 */
export function lightKeys(c: any): string[] {
  const k = c.lgt as LightKind, o = ['lgI'];
  if (k !== 'amb') o.unshift('cx', 'cy', 'cz');
  if (k === 'dir' || k === 'spot') o.splice(3, 0, 'tx', 'ty', 'tz');
  if (k === 'spot') o.push('lgA', 'lgF');
  if ((k === 'spot' || k === 'point') && c.lgK) o.push('lgR');
  if (k !== 'amb' && c.lgS) o.push('lgD', 'lgB');
  return o;
}
/** 種類ごとの、はじめの値 */
export function lightDef(k: LightKind): Record<string, any> {
  if (k === 'amb') return { lgI: AMB_DEF };
  const o = { lgS: 1, lgD: LGT_DEF.lgD, lgB: LGT_DEF.lgB, tx: 0, ty: 0, tz: 0 };
  if (k === 'dir') return { ...o, cx: -700, cy: -900, cz: -1400, lgI: 80 };
  if (k === 'spot') return { ...o, cx: -500, cy: -800, cz: -1500, lgI: 80, lgA: LGT_DEF.lgA, lgF: LGT_DEF.lgF };
  return { ...o, cx: 0, cy: -300, cz: -800, lgI: 70 };
}
/** 新しいライト。ccSat:0 はカメラと同じ理由で必ず入れる */
export function newLight(k: LightKind, o: { id: string; tr: string; start: number; out: number }) {
  return { type: 'adj' as const, lgt: k, in: 0, ccSat: 0, lgC: '#ffffff', ...lightDef(k), ...o };
}
/** 種類を変える。位置・色など、両方にある項目は残す */
export function setLightKind(c: any, k: LightKind): void {
  const d = lightDef(k);
  Object.keys(d).forEach((x) => { if (c[x] == null) c[x] = d[x]; });
  c.lgt = k;
}

export interface Light {
  k: LightKind;
  col: string;
  /** 明るさ（1 で、正面から当てた白がもとの色になる） */
  I: number;
  pos: V3;
  at: V3;
  /** 円すいの半分の角度（ラジアン） */
  ang: number;
  pen: number;
  fall: string;
  R: number;
  cast: boolean;
  dark: number;
  blur: number;
}
/** 時刻 T のライト（親まで入れた位置） */
export function lightAt(c: any, T: number, aspect: number, get: (id: string) => any): Light {
  const g = (k: string) => num3(c, k, T, LGT_DEF[k]), cam = c.lgt === 'amb' ? null : worldCam(c, T, aspect, get);
  return {
    k: c.lgt, col: c.lgC || '#ffffff', I: Math.max(0, g('lgI')) / 100, pos: cam ? cam.pos : [0, 0, 0], at: cam ? cam.at : [0, 0, 0],
    ang: (Math.max(1, Math.min(160, g('lgA'))) * Math.PI) / 360, pen: Math.max(0, Math.min(100, g('lgF'))) / 100,
    fall: c.lgK || '', R: Math.max(1, g('lgR')), cast: c.lgt !== 'amb' && !!c.lgS, dark: Math.max(0, Math.min(100, g('lgD'))) / 100, blur: Math.max(0, g('lgB')),
  };
}
/** 3D レイヤーの、ライトの受け方 */
export function litOf(c: any, T: number) {
  return { lit: c.lgOn !== 0, cast: c.lgCs !== 0, recv: c.lgRs !== 0, gloss: Math.max(0, Math.min(100, num3(c, 'lgSp', T, 0))) / 100 };
}
/** 平らな板（幅 w・高さ h）か、奥行きのある箱（z0〜z1）の、角の点 */
export function boxPts(m: M34, w: number, h: number, z0 = 0, z1 = 0): V3[] {
  const o: V3[] = [];
  (z0 === z1 ? [z0] : [z0, z1]).forEach((z) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => o.push(apply(m, [(a * w) / 2, (b * h) / 2, z]))));
  return o;
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 大きさを段階にそろえる（少し動いただけで影の細かさが変わると、ふちがちらつくため） */
export const stepUp = (v: number): number => 2 ** (Math.ceil(Math.log2(Math.max(1, v)) * 2 - 1e-9) / 2);
/**
 * ぼかしに合わせた影の絵の大きさ。reach：影の絵が写す幅、wide：調べられる半径（画素）。戻り値 [画素数, ぼかしの半径（画素）]
 * 大きくぼかすときは、絵のほうを粗くして、半径を wide の 0.84〜1 倍に保つ（半透明の影の点の並びが残らないように）
 */
export function mapSize(reach: number, blur: number, max = 2048, wide = 6): [number, number] {
  let n = max;
  if ((blur / reach) * n > wide) n = Math.max(32, 2 ** (Math.floor(Math.log2((wide * reach) / blur) * 4) / 4));
  n = Math.floor(n / 4) * 4;
  return [n, Math.max(1.5, Math.min(wide, (blur / reach) * n))];
}
/**
 * 平行光の影を写す範囲。casters：影を落とすものの点、all：影を受けるものも含めた点。
 * 戻り値：光の置き場所 pos・向く先 at・半分の幅 hx と高さ hy・写す深さ far。範囲は絵の 1 画素ずつ動かす（ちらつかないように）
 */
export function dirBox(L: Light, casters: V3[], all: V3[], blur = L.blur) {
  const f = unit([L.at[0] - L.pos[0], L.at[1] - L.pos[1], L.at[2] - L.pos[2]]), F: V3 = Math.hypot(...f) < 0.5 ? [0, 0, 1] : f;
  // 上の決め方は、描画側（three.js の lookAt。上は Y のマイナス）と同じにする
  let r = cross(F, [0, -1, 0]);
  r = Math.hypot(...r) < 1e-4 ? [1, 0, 0] : unit(r);
  const d = cross(F, r), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  casters.forEach((p) => [dot(p, r), dot(p, d)].forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); }));
  all.concat(casters).forEach((p) => { const v = dot(p, F); lo[2] = Math.min(lo[2], v); hi[2] = Math.max(hi[2], v); });
  if (!casters.length) return null;
  const pad = blur * 1.5 + 4, h = stepUp(Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 2 + pad), [size, rad] = mapSize(h * 2, blur), px = (h * 2) / size;
  const u = Math.round((lo[0] + hi[0]) / 2 / px) * px, v = Math.round((lo[1] + hi[1]) / 2 / px) * px, z0 = lo[2] - 100;
  const at = (z: number): V3 => [0, 1, 2].map((i) => r[i] * u + d[i] * v + F[i] * z) as V3;
  return { pos: at(z0), at: at(z0 + 1000), h, far: stepUp(hi[2] - z0 + 100), size, rad };
}
/** スポットライト・点光源の影を写す深さ [near, far] */
export function depthRange(pos: V3, pts: V3[]): [number, number] {
  let far = 100;
  pts.forEach((p) => { far = Math.max(far, Math.hypot(p[0] - pos[0], p[1] - pos[1], p[2] - pos[2])); });
  far = stepUp(far * 1.05);
  return [Math.max(2, far / 2000), far];
}

