// ボーンのアニメーション（docs/character-3d-plan.md の C4）。計算だけ。画面は ui/poseUi.ts と ui/pages/fx.ts
//   キーフレームは、ほかの値と同じ c.kf に置く：c.kf.bq_〜 = [{ t 素材の秒, v: 0, q: [x, y, z, w], e 変わり方 }]、c.kf.bp_hips も同じ（q は 3 つ）。
//   v は使わない（前のバージョンで開いたときに、数として読めるようにしておくだけ）
import { KF_EPS, interpQ, kfList, repTime, setKf, srcTime, valueAt, type Kf } from './keyframes';
import { isExtra, isFinger, isPk, poseKeys } from './pose3';

/** キーフレームのあるボーンの鍵 */
export const boneKeys = (c: any): string[] => (c && c.kf ? Object.keys(c.kf).filter((k) => isPk(k) && c.kf[k] && c.kf[k].length).sort() : []);
/** 時刻 T の値を入れたクリップの写し（ポーズの値だけ） */
export function evalPose(c: any, T: number): any { const o = { ...c }; boneKeys(c).forEach((k) => { o[k] = valueAt(c, k as any, T); }); return o; }
/** 控え：動かしている間、毎回もとの形から計算するため */
export interface Snap { s: Record<string, any>; kf: any; p: any; }
export function snap(c: any): Snap { const s: Record<string, any> = {}; poseKeys(c).forEach((k) => { s[k] = c[k]; }); return { s, kf: c.kf ? { ...c.kf } : null, p: c.vrP }; }
export function restore(c: any, a: Snap): void {
  poseKeys(c).forEach((k) => { if (!(k in a.s)) delete c[k]; }); Object.assign(c, a.s); if (a.kf) c.kf = { ...a.kf }; else delete c.kf; if (a.p == null) delete c.vrP; else c.vrP = a.p;
}
const eq = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
function times(c: any, keys: string[]): number[] { const o: number[] = []; keys.forEach((k) => (kfList(c, k as any) || []).forEach((q) => { if (!o.some((x) => Math.abs(x - q.t) < KF_EPS)) o.push(q.t); })); return o.sort((a, b) => a - b); }
/**
 * 時刻 T の姿勢を was から now へ変えた結果を、クリップに入れる。
 *   キーフレームのあるボーン：T にキーフレームを置く。
 *   ポーズのキーフレームが 1 つもないクリップ：クリップの値にする。
 *   ほかのボーンにだけキーフレームがあるとき：そのボーンにもキーフレームを付ける。前後のポーズが変わらないように、前と次のキーフレームの時刻に、もとの値を置く
 * base(k)：値がないときの向き（もとの姿勢）
 */
export function commitPose(c: any, was: any, now: any, T: number, base: (k: string) => number[]): void {
  const all = boneKeys(c), ts = times(c, all), s = srcTime(c, T);
  new Set([...poseKeys(was), ...poseKeys(now)]).forEach((k) => {
    if (eq(was[k], now[k])) return;
    if (kfList(c, k as any)) return setKf(c, k as any, T, now[k] || base(k));
    if (!all.length) { if (now[k]) c[k] = now[k]; else delete c[k]; return; }
    const old = was[k] || base(k), p = ts.filter((t) => t < s - KF_EPS).pop(), n = ts.filter((t) => t > s + KF_EPS)[0];
    for (const t of [p, n]) if (t != null) setKf(c, k as any, c.start + (t - c.in), old);
    setKf(c, k as any, T, now[k] || base(k)); delete c[k];
  });
}

/* ---------- 体の部分ごとのまとまり ---------- */
export const POSE_ALL = '@pose';
export const GROUPS: [string, string][] = [['@body', '体・頭'], ['@la', '左腕全体'], ['@ra', '右腕全体'], ['@lf', '左手の指'], ['@rf', '右手の指'], ['@ll', '左足全体'], ['@rl', '右足全体'], ['@x', '髪・服'], ['@bone', 'ボーン']];
export const isGroup = (p: any): boolean => typeof p === 'string' && p[0] === '@';
/** 鍵の入るまとまり */
export function groupOf(k: string): string {
  const n = k.slice(3), s = n.slice(0, 4) === 'left' ? 'l' : n.slice(0, 5) === 'right' ? 'r' : ''; if (/^g\d+$/.test(n)) return '@bone'; if (isExtra(n)) return '@x';
  return !s ? '@body' : isFinger(n) ? '@' + s + 'f' : /Leg|Foot|Toes/.test(n) ? '@' + s + 'l' : '@' + s + 'a';
}
/** まとまりに入る、キーフレームのあるボーン */
export const groupKeys = (c: any, g: string): string[] => (isGroup(g) ? boneKeys(c).filter((k) => g === POSE_ALL || groupOf(k) === g) : kfList(c, g as any) ? [g] : []);
/** まとまり（または 1 つの値）の、キーフレームの時刻（素材の秒） */
export const groupTimes = (c: any, g: string): number[] => times(c, groupKeys(c, g));
/** 素材の秒 t にあるキーフレーム：[鍵, t] の並び */
export const keysAt = (c: any, g: string, t: number): [string, number][] => groupKeys(c, g).flatMap((k) => (kfList(c, k as any) || []).filter((q) => Math.abs(q.t - t) < KF_EPS).map((q) => [k, q.t] as [string, number]));

/** グラフの高さ：いちばん大きく動く向きへ、どれだけ回ったか（度）。腰の移動は、動いた量（%） */
export function graphOf(l: Kf[]): (v: number[]) => number {
  const a = l[0].q || [0, 0, 0, 1], turn = (q: number[]): number[] => {
    if (a.length !== 4) return a.map((v, i) => (q[i] - v) * 100);
    const [x, y, z, w] = a, r = [w * q[0] - x * q[3] - y * q[2] + z * q[1], w * q[1] + x * q[2] - y * q[3] - z * q[0], w * q[2] - x * q[1] + y * q[0] - z * q[3]], c = w * q[3] + x * q[0] + y * q[1] + z * q[2], s = Math.hypot(...r), g = c < 0 ? -1 : 1;
    const deg = (2 * Math.atan2(s, Math.abs(c)) * 180) / Math.PI; return s > 1e-9 ? r.map((v) => ((v * g) / s) * deg) : [0, 0, 0];
  };
  let m = [1, 0, 0], d = 1e-6; l.forEach((k) => { const v = turn(k.q || a), e = Math.hypot(...v); if (e > d) { d = e; m = v.map((x) => x / e); } });
  return (v) => { const t = turn(v); return t[0] * m[0] + t[1] * m[1] + t[2] * m[2]; };
}
export { interpQ, repTime };
