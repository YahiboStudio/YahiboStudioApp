/* ================================================================
   キーフレームの編集の計算（エフェクトページ）：イージーイーズ・時間反転・伸縮・グラフのハンドル。
   ハンドルは、区間（k → 次のキーフレーム）のベジェ [x1, y1, x2, y2] で表す
   ================================================================ */
import { KF_EPS, bzEase, type Ease, type Kf } from './keyframes';
export type Bz = [number, number, number, number];
/** [プロパティ, 素材の秒] */
export type KfRef = [string, number];
type KfAll = Record<string, Kf[] | undefined>;
const at = (L: Kf[] | undefined, t: number) => (L || []).findIndex((k) => Math.abs(k.t - t) < 1e-4);

/** イージーイーズ：選んだキーフレームに入る側（in）・出る側（out）をゆっくりにする。of：今の変わり方をベジェで返す（停止は null） */
export function easyEase(kf: KfAll, refs: KfRef[], side: 'both' | 'in' | 'out', of: (e?: string) => Bz | null): number {
  let n = 0;
  const q0: Bz = [1 / 3, 1 / 3, 2 / 3, 2 / 3];
  for (const [p, t] of refs) {
    const L = kf[p], j = at(L, t);
    if (!L || j < 0) continue;
    if (side !== 'in' && L[j + 1]) { const q = of(L[j].e) || q0; L[j].e = bzEase(1 / 3, 0, q[2], q[3]); n++; }
    if (side !== 'out' && j > 0) { const q = of(L[j - 1].e) || q0; L[j - 1].e = bzEase(q[0], q[1], 2 / 3, 1); n++; }
  }
  return n;
}
/** 変わり方を時間の向きに裏返す */
export function flipEase(e: Ease | undefined): Ease | undefined {
  if (!e || e === 'linear' || e === 'ease' || e === 'hold') return e;
  if (e === 'in') return 'out';
  if (e === 'out') return 'in';
  const m = /^n(\d+)$/.exec(e);
  if (m) { const n = +m[1], s = (n - 2) % 4; return n < 2 || s > 1 ? e : (('n' + (s ? n - 1 : n + 1)) as Ease); }
  if (e.startsWith('bz:')) { const a = e.slice(3).split(',').map(Number); return bzEase(1 - a[2], 1 - a[3], 1 - a[0], 1 - a[1]); }
  return e;
}
/** 選んだキーフレームの時間を反転する（プロパティごとではなく、選んだ全体の範囲で）。選び直す並びを返す */
export function reverseKeys(kf: KfAll, refs: KfRef[]): KfRef[] {
  const ts = refs.map((r) => r[1]), sum = Math.min(...ts) + Math.max(...ts);
  return move(kf, refs, (t) => sum - t, true);
}
/** 選んだキーフレームの間隔を、o を動かさずに f 倍する */
export function scaleKeys(kf: KfAll, refs: KfRef[], o: number, f: number): KfRef[] { return move(kf, refs, (t) => Math.max(0, o + (t - o) * f), f < 0); }
function move(kf: KfAll, refs: KfRef[], g: (t: number) => number, flip: boolean): KfRef[] {
  const out: KfRef[] = [], by: Record<string, number[]> = {};
  for (const [p, t] of refs) (by[p] = by[p] || []).push(t);
  for (const p of Object.keys(by)) {
    const L = kf[p]; if (!L) continue;
    const sel = by[p].map((t) => at(L, t)).filter((i) => i >= 0).sort((a, b) => a - b), ks = sel.map((i) => L[i]);
    /* 裏返すときは、区間の変わり方（と通り道の手）を、区間といっしょに移す。選んだ範囲の外へ出る区間はそのまま */
    if (flip) {
      const e = ks.map((k) => k.e), last = e[e.length - 1];
      ks.forEach((k, i) => { const v = i > 0 ? flipEase(e[i - 1]) : last; if (v) k.e = v; else delete k.e; const a = k.i, b = k.o; if (b != null) k.i = b; else delete k.i; if (a != null) k.o = a; else delete k.o; });
    }
    ks.forEach((k) => { k.t = +g(k.t).toFixed(4); out.push([p, k.t]); });
    kf[p] = mergeMoved(L, ks);
  }
  return out;
}
/** 動かしたキーフレームが、動かしていないものと同じ時刻なら、動かしたほうを残して並べ直す */
export function mergeMoved(L: Kf[], moved: Kf[]): Kf[] {
  return L.filter((k) => moved.indexOf(k) >= 0 || !moved.some((m) => Math.abs(m.t - k.t) < KF_EPS)).sort((a, b) => a.t - b.t);
}

/* ---------- 速度グラフ ---------- */
/** 区間の両端の速度（1 秒あたりの値の変化） */
export function endSpeeds(q: Bz, span: number, dv: number): [number, number] {
  const k = dv / Math.max(1e-6, span);
  return [(q[1] / Math.max(0.001, q[0])) * k, ((1 - q[3]) / Math.max(0.001, 1 - q[2])) * k];
}
/** 速度グラフのハンドルを動かす。inf：影響の長さ（0〜1）、v：速度 */
export function setSpeed(q: Bz, side: 1 | 2, inf: number, v: number, span: number, dv: number): Bz {
  const i = Math.max(0.001, Math.min(1, inf)), s = Math.abs(dv) < 1e-9 ? 0 : ((v * span) / dv) * i;
  return side === 1 ? [i, s, q[2], q[3]] : [q[0], q[1], 1 - i, 1 - s];
}
/** 手前の区間と次の区間のハンドルが、まっすぐつながっているか（値の傾きが同じ） */
export function isSmooth(a: number, b: number): boolean { return Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(a), Math.abs(b)) * 5; }
/** 目盛りの間隔（1・2・5 の並び） */
export function niceStep(range: number, n: number): number {
  const r = Math.max(1e-9, range / Math.max(1, n)), p = 10 ** Math.floor(Math.log10(r)), m = r / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}
