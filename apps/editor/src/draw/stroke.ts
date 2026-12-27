// 絵コンテを描く部品：線のデータと、線を描く計算（画面には触らない）
/** 1 点は 4 つの数：x・y（0.1 px 単位）、筆圧（0〜255）、傾き（0〜90 度） */
export type Kind = 'pen' | 'pencil' | 'era' | 'clr' | 'fill' | 'line' | 'arrow' | 'rect' | 'oval' | 'text' | 'xf';
/** 1 回の操作。レイヤーごとに順番に足していき、最初から描き直すと同じ絵になる
 *  - fill：d が塗る形の輪郭 / line・arrow：p は 2 点 / rect・oval：p は四隅 / text：x が文字、p は左上と、そこから右へ 100 px の点
 *  - xf：p で囲んだ所を切り取り、m で動かして貼る。m がなければ削除、u があれば元を残す（複製） */
export interface Stroke { t: Kind; c?: string; s?: number; o?: number; p?: number[]; d?: number[][]; x?: string; m?: number[]; u?: 1 }
/** o：レイヤーの濃さ、h：非表示。並びは下から上 */
export interface Layer { id: string; n: string; s: Stroke[]; o?: number; h?: 1 }
export interface Doc { v: 1; w: number; h: number; bg?: string; L: Layer[] }
export const MAXL = 6;

export const newDoc = (w = 1280, h = 720, bg = ''): Doc => ({ v: 1, w, h, ...(bg ? { bg } : {}), L: [{ id: 'r', n: '下描き', s: [] }, { id: 'f', n: '塗り', s: [] }, { id: 'a', n: '線', s: [] }] });
const nums = (a: any, k = 1) => Array.isArray(a) && a.length % k === 0 && a.every(Number.isFinite);
/** ファイルやほかの端末から来たデータを確かめる。描けない形のものは null */
export function okDoc(d: any): Doc | null {
  if (!d || d.v !== 1 || !(d.w > 0 && d.w <= 8000) || !(d.h > 0 && d.h <= 8000) || !Array.isArray(d.L) || !d.L.length || d.L.length > 20) return null;
  if (d.bg !== undefined && !/^data:image\/(png|jpeg|webp);base64,/.test(String(d.bg))) return null;
  const min: Record<string, number> = { line: 8, arrow: 8, rect: 16, oval: 16, text: 8, xf: 12 };
  for (const l of d.L) {
    if (!l || !Array.isArray(l.s) || (l.o !== undefined && !Number.isFinite(l.o))) return null;
    for (const s of l.s) {
      if (!s || (s.t !== 'clr' && !nums(s.p, 4)) || (min[s.t] && s.p.length < min[s.t])) return null;
      if ((s.t === 'fill' && !(Array.isArray(s.d) && s.d.every((q: any) => nums(q, 2)))) || (s.t === 'text' && typeof s.x !== 'string') || (s.t === 'xf' && s.m !== undefined && !(nums(s.m) && s.m.length === 6))) return null;
    }
  }
  return d as Doc;
}
/** 筆圧の感度（1 やわらかい … 3 標準 … 5 かたい）を筆圧に当てる */
export const curve = (p: number, k: number) => Math.pow(Math.min(1, Math.max(0, p)), [0.45, 0.7, 1, 1.5, 2.2][Math.min(5, Math.max(1, Math.round(k))) - 1]);
/** 筆圧の届かない入力（マウス・指・一部のペンタブ）：ゆっくりは太く、速いと細く。v は px/ms、dt は前からの ms */
export const bySpeed = (v: number, prev: number, dt = 16) => prev + (0.85 - Math.min(0.5, v * 0.16) - prev) * (1 - Math.exp(-Math.min(60, Math.max(1, dt)) / 90));
/** ペンの筆圧が本物かどうか：0・0.5・1 しか来ないものは、筆圧の届かないペン */
export const realPressure = (p: number) => p > 0 && p !== 0.5 && p !== 1;
export const penWidth = (size: number, pr: number) => Math.max(0.4, size * (0.12 + 0.88 * pr));
export const pencilWidth = (size: number, pr: number, tilt: number) => Math.max(0.6, size * (0.55 + 0.45 * pr) * (1 + Math.max(0, tilt - 30) / 60 * 3));

/** 鉛筆の濃さの補正（1 = そのまま）。線の上で 40 px 以内の近くを、すぐになぞり直している所は、その回数で割る。
 *  まとめて届いた点に前の回の点が混ざる端末（iPad）があり、そのまま重ねると、点々と濃くなるため。離れてから重ねた線は、これまでどおり濃くなる */
export function evenInk(q: number[][], step: number): number[] {
  const m = Math.round(40 / step), r = (step * 1.6) ** 2, n = q.length;
  return q.map((z, i) => { let k = 0; const a = Math.max(0, i - m), b = Math.min(n - 1, i + m); for (let j = a; j <= b; j++) { const x = q[j][0] - z[0], y = q[j][1] - z[1]; if (x * x + y * y < r) k++; } return Math.min(1, Math.min(3, 2 + Math.min(i, n - 1 - i, 1)) / k); });
}
/** 詰まりすぎた点を間引き、周りと同じくらいの間隔にする（詰まった所とまばらな所が混ざると、角に見える）。ゆっくり描いて細かく並んだ点は、手の揺れを軽くならす */
function even(p: number[]): number[][] {
  const P: number[][] = []; for (let k = 0; k + 3 < p.length; k += 4) P.push([p[k] / 10, p[k + 1] / 10, p[k + 2] / 255, p[k + 3]]);
  const n = P.length; if (n < 4) return P;
  const s = [0]; for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const K = [0]; for (let i = 1; i < n - 1; i++) { const a = Math.max(0, i - 4), b = Math.min(n - 1, i + 4); if (s[i] - s[K[K.length - 1]] >= (s[b] - s[a]) / (b - a) * 0.9) K.push(i); }
  if (K.length > 1 && s[n - 1] - s[K[K.length - 1]] < (s[n - 1] - s[Math.max(0, n - 5)]) / Math.min(4, n - 1) * 0.5) K.pop();
  K.push(n - 1);
  return K.map((i, j) => { const a = K[j - 1], b = K[j + 1]; if (a === undefined || b === undefined || s[b] - s[a] > 12) return P[i]; return P[i].map((v, c) => v / 2 + (P[a][c] + P[b][c]) / 4); });
}
/** 点の間をなめらかな曲線で埋め、step px ごとの等しい間隔に並べ直す。返すのは [x, y, 筆圧 0〜1, 傾き]
 *  - 届く点の間隔はばらばら（iPad はまとめて届く）なので、間隔をそろえないと、鉛筆が詰まった所だけ濃くなる
 *  - 曲がり方は点どうしの距離で計算し、そのあと、点がまばらな所（速く描いた所）ほど広くならして角をなくす
 *  - 筆圧は、前後 soft px くらいでならす（太さの段や、濃さのまだらを防ぐ） */
export function smooth(p: number[], step = 2.5, soft = 10): number[][] {
  const K = even(p), n = K.length; if (n < 2) return K;
  const h: number[] = []; for (let i = 0; i < n - 1; i++) h.push(Math.max(0.01, Math.hypot(K[i + 1][0] - K[i][0], K[i + 1][1] - K[i][1])));
  const sl = (i: number, c: number) => (K[i + 1][c] - K[i][c]) / h[i];
  const tan = (i: number, c: number): number => (i === 0 ? (n > 2 ? 1.5 * sl(0, c) - 0.5 * tan(1, c) : sl(0, c)) : i === n - 1 ? (n > 2 ? 1.5 * sl(n - 2, c) - 0.5 * tan(n - 2, c) : sl(n - 2, c)) : (sl(i - 1, c) * h[i] + sl(i, c) * h[i - 1]) / (h[i - 1] + h[i]));
  // 等しい間隔に並べる。g は、その場所の元の点の間隔
  let q = K[0].slice(), left = step; const out = [q], g = [h[0]];
  for (let i = 0; i < n - 1; i++) {
    const m = Math.min(400, Math.max(1, Math.ceil(h[i] / Math.min(step, 1.5)))), T = [0, 1].map((c) => [tan(i, c) * h[i], tan(i + 1, c) * h[i]]), G = Math.max(h[i], h[i - 1] || 0, h[i + 1] || 0);
    for (let k = 1; k <= m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t, xy = [0, 1].map((c) => (2 * t3 - 3 * t2 + 1) * K[i][c] + (t3 - 2 * t2 + t) * T[c][0] + (3 * t2 - 2 * t3) * K[i + 1][c] + (t3 - t2) * T[c][1]), z = [xy[0], xy[1], K[i][2] + (K[i + 1][2] - K[i][2]) * t, K[i][3] + (K[i + 1][3] - K[i][3]) * t];
      let l = Math.hypot(z[0] - q[0], z[1] - q[1]);
      while (l >= left) { const r = left / l; q = q.map((v, j) => v + (z[j] - v) * r); out.push(q); g.push(G); l -= left; left = step; }
      left -= l; q = z;
    }
  }
  const e = K[n - 1], o = out[out.length - 1]; if (Math.hypot(e[0] - o[0], e[1] - o[1]) > step * 0.3) { out.push(e.slice()); g.push(h[n - 2]); }
  // 位置をならす：累積の和を使い、幅の違う平均を 2 回（線の長さに比例した手間で済む）。両端は動かさない
  const N = out.length;
  for (let r = 0; r < 2; r++) {
    const X = [0], Y = [0]; for (const z of out) { X.push(X[X.length - 1] + z[0]); Y.push(Y[Y.length - 1] + z[1]); }
    for (let i = 1; i < N - 1; i++) { const w = Math.min(i, N - 1 - i, Math.round(Math.min(12, Math.max(1.5, g[i] * 0.6)) / step)); if (w > 0) { out[i][0] = (X[i + w + 1] - X[i - w]) / (2 * w + 1); out[i][1] = (Y[i + w + 1] - Y[i - w]) / (2 * w + 1); } }
  }
  const f = 1 - Math.exp(-step / soft);
  for (let i = 1; i < N; i++) out[i][2] = out[i - 1][2] + (out[i][2] - out[i - 1][2]) * f;
  for (let i = N - 2; i >= 0; i--) out[i][2] = out[i + 1][2] + (out[i][2] - out[i + 1][2]) * f;
  // 傾きは、ゆっくりしか変わらない。1 点だけ抜けて届く端末（iPad）があり、そのまま使うと濃い点が並ぶので、広くならす
  const F = 1 - Math.exp(-step / 40); let mean = 0; for (const z of out) mean += z[3] / N;
  let t = mean; for (let i = 0; i < N; i++) out[i][3] = t += (out[i][3] - t) * F; t = out[N - 1][3]; for (let i = N - 1; i >= 0; i--) out[i][3] = t += (out[i][3] - t) * F;
  return out;
}
/** 線の太さを含めた範囲 [左, 上, 右, 下] */
export function bounds(q: number[][], w: (a: number[]) => number): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const z of q) { const r = w(z) / 2 + 1; a = Math.min(a, z[0] - r); b = Math.min(b, z[1] - r); c = Math.max(c, z[0] + r); d = Math.max(d, z[1] + r); }
  return [a, b, c, d];
}
/** 今見えている線の始まり（最後の「すべて消す」の次） */
export const firstOf = (s: Stroke[], n = s.length) => { for (let i = n - 1; i >= 0; i--) if (s[i].t === 'clr') return i + 1; return 0; };
export const hasInk = (d: Doc) => d.L.some((l) => l.s.slice(firstOf(l.s)).some((s) => s.t !== 'era' && s.t !== 'xf'));
