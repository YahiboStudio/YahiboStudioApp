// 再生が追いつかないときに、3D の細かさ（描く画素の数）を下げる。停止中と書き出しでは使わない。
//   コマの間隔をならした値が SLOW を超えたら 1 段下げ、速くならなければ元に戻して、その再生の間は変えない（遅い理由が 3D の画素ではないため）
export const SLOW = 42;
const STEP = [1, 0.75, 0.5], NEED = 14;
export interface Pace { i: number; last: number; avg: number; n: number; was: number; stay: boolean }
export const newPace = (): Pace => ({ i: 0, last: 0, avg: 0, n: 0, was: 0, stay: false });
/** コマを描くたびに呼ぶ。now：今の時刻（ミリ秒）。返り値：縦横に掛ける倍率 */
export function pace(p: Pace, now: number): number {
  const d = now - p.last; p.last = now;
  // 同じコマの中の 2 つ目のまとまりと、間の空いたコマ（読み込みなど）は数えない
  if (d < 4 || d > 500) return STEP[p.i];
  p.avg = p.n ? p.avg * 0.85 + d * 0.15 : d; p.n++;
  if (p.stay || p.n < NEED) return STEP[p.i];
  if (p.was && p.avg > p.was * 0.92) { p.i--; p.stay = true; p.was = 0; return STEP[p.i]; }
  p.was = 0;
  if (p.avg > SLOW && p.i < STEP.length - 1) { p.was = p.avg; p.i++; p.n = 0; }
  return STEP[p.i];
}
