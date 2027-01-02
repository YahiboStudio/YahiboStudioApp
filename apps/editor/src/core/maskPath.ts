/* ================================================================
   パスマスクの形の計算（エフェクトページの強化 FX2）。
   形は数の並び [x, y, 入る手 x, 入る手 y, 出る手 x, 出る手 y, …]（点 1 つにつき 6 個）。
   x・y は絵の中心からの割合（%。-50〜50 が絵の端）、手は点からのずれ（同じ単位）。最後の点は最初の点につながる（閉じた形）。
   キーフレームは形をまるごと 1 つの値（Kf.q）として持つ。点の数は、どのキーフレームでも同じにそろえる
   ================================================================ */
import type { Kf } from './keyframes';
export type Path = number[];
export type Pt = [number, number];

export const ptCount = (p: unknown): number => (Array.isArray(p) ? Math.floor(p.length / 6) : 0);
/** 形として描けるか（曲線なら 2 点から） */
export const isPath = (p: unknown): p is Path => ptCount(p) >= 2 && (p as Path).every((v) => typeof v === 'number' && isFinite(v));
export const MAX_PTS = 200;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const seg = (p: Path, i: number) => { const n = ptCount(p), a = i * 6, b = ((i + 1) % n) * 6; return [p[a], p[a + 1], p[a] + p[a + 4], p[a + 1] + p[a + 5], p[b] + p[b + 2], p[b + 1] + p[b + 3], p[b], p[b + 1]]; };
const straight = (p: Path, i: number) => { const a = i * 6, b = ((i + 1) % ptCount(p)) * 6; return !p[a + 4] && !p[a + 5] && !p[b + 2] && !p[b + 3]; };
/** 辺 i の途中（t：0〜1）の位置 */
export function at(p: Path, i: number, t: number): Pt {
  const s = seg(p, i), r = 1 - t;
  if (straight(p, i)) return [lerp(s[0], s[6], t), lerp(s[1], s[7], t)];
  const f = (k: number) => r * r * r * s[k] + 3 * r * r * t * s[k + 2] + 3 * r * t * t * s[k + 4] + t * t * t * s[k + 6];
  return [f(0), f(1)];
}
/** 辺 i の途中に点を足す（形は変わらない）。足した点の番号は i + 1 */
export function splitAt(p: Path, i: number, t: number): Path {
  const o = p.slice(), n = ptCount(p), s = seg(p, i);
  if (straight(p, i)) { o.splice((i + 1) * 6, 0, lerp(s[0], s[6], t), lerp(s[1], s[7], t), 0, 0, 0, 0); return o; }
  const m = (a: number[], b: number[]) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  const A = [s[0], s[1]], B = [s[2], s[3]], C = [s[4], s[5]], D = [s[6], s[7]];
  const ab = m(A, B), bc = m(B, C), cd = m(C, D), l = m(ab, bc), r = m(bc, cd), x = m(l, r), a = i * 6, b = ((i + 1) % n) * 6;
  o[a + 4] = ab[0] - A[0]; o[a + 5] = ab[1] - A[1];
  o[b + 2] = cd[0] - D[0]; o[b + 3] = cd[1] - D[1];
  o.splice((i + 1) * 6, 0, x[0], x[1], l[0] - x[0], l[1] - x[1], r[0] - x[0], r[1] - x[1]);
  return o;
}
export function removePts(p: Path, idx: number[]): Path { return p.filter((_, k) => idx.indexOf(Math.floor(k / 6)) < 0); }
/** (x, y) にいちばん近い辺の位置。ax・ay は 1 % の長さ（px）で、d は px */
export function nearest(p: Path, x: number, y: number, ax: number, ay: number, open = false): { i: number; t: number; d: number } {
  const best = { i: 0, t: 0, d: Infinity }, N = 24;
  const dist = (i: number, t: number) => { const q = at(p, i, t); return Math.hypot((q[0] - x) * ax, (q[1] - y) * ay); };
  for (let i = 0; i < ptCount(p) - (open ? 1 : 0); i++) for (let k = 0; k <= N; k++) { const d = dist(i, k / N); if (d < best.d) { best.i = i; best.t = k / N; best.d = d; } }
  for (let w = 1 / N; w > 1e-5; w /= 2) for (const t of [best.t - w / 2, best.t + w / 2]) if (t >= 0 && t <= 1) { const d = dist(best.i, t); if (d < best.d) { best.t = t; best.d = d; } }
  return best;
}
/** 点の数を n にそろえる（いちばん長い辺を半分に分けていく。形は変わらない） */
export function padTo(p: Path, n: number, open = false): Path {
  let o = p.slice();
  while (ptCount(o) < n) {
    let b = 0, bl = -1;
    for (let i = 0; i < ptCount(o) - (open ? 1 : 0); i++) { let l = 0, q = at(o, i, 0); for (let k = 1; k <= 8; k++) { const r = at(o, i, k / 8); l += Math.hypot(r[0] - q[0], r[1] - q[1]); q = r; } if (l > bl) { bl = l; b = i; } }
    o = splitAt(o, b, 0.5);
  }
  return o;
}
/** 曲線も含めた範囲 [左, 上, 右, 下] */
export function bounds(p: Path, open = false): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ptCount(p); i++) for (let k = 0; k < (straight(p, i) || (open && i === ptCount(p) - 1) ? 1 : 24); k++) { const q = at(p, i, k / 24); b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); }
  return b;
}
/** 形の中か（奇数・偶数ではなく、巻いた数で見る。描くときの塗り方と同じ） */
export function inside(p: Path, x: number, y: number): boolean {
  let w = 0;
  for (let i = 0; i < ptCount(p); i++) { let a = at(p, i, 0); for (let k = 1; k <= 24; k++) { const b = at(p, i, k / 24), s = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]); if (a[1] <= y && b[1] > y && s > 0) w++; else if (a[1] > y && b[1] <= y && s < 0) w--; a = b; } }
  return w !== 0;
}
/** 点の位置を f で移す（手は、点からのずれを保って一緒に移す） */
export function mapPath(p: Path, f: (x: number, y: number) => Pt, idx?: number[]): Path {
  const o = p.slice();
  for (let i = 0; i < ptCount(p); i++) {
    if (idx && idx.indexOf(i) < 0) continue;
    const a = i * 6, c = f(p[a], p[a + 1]), l = f(p[a] + p[a + 2], p[a + 1] + p[a + 3]), r = f(p[a] + p[a + 4], p[a + 1] + p[a + 5]);
    o[a] = c[0]; o[a + 1] = c[1];
    o[a + 2] = p[a + 2] || p[a + 3] ? l[0] - c[0] : 0; o[a + 3] = p[a + 2] || p[a + 3] ? l[1] - c[1] : 0;
    o[a + 4] = p[a + 4] || p[a + 5] ? r[0] - c[0] : 0; o[a + 5] = p[a + 4] || p[a + 5] ? r[1] - c[1] : 0;
  }
  return o;
}
/** 点 i の手をなくして角にする */
export function corner(p: Path, i: number): Path { const o = p.slice(); for (let k = 2; k < 6; k++) o[i * 6 + k] = 0; return o; }
export const isCorner = (p: Path, i: number): boolean => { const a = i * 6; return !p[a + 2] && !p[a + 3] && !p[a + 4] && !p[a + 5]; };
/** 点 i を滑らかにする：手を前後の点を結ぶ向きに、それぞれの辺の長さの 1/3 で出す。ax・ay は 1 % の長さ（px） */
export function smooth(p: Path, i: number, ax = 1, ay = 1, open = false): Path {
  const n = ptCount(p), o = p.slice(), a = i * 6, b = (open && i === 0 ? 0 : (i + n - 1) % n) * 6, c = (open && i === n - 1 ? i : (i + 1) % n) * 6;
  let dx = (p[c] - p[b]) * ax, dy = (p[c + 1] - p[b + 1]) * ay; const l = Math.hypot(dx, dy);
  if (l < 1e-9) { dx = -(p[c + 1] - p[a + 1]) * ay; dy = (p[c] - p[a]) * ax; }
  const L = Math.hypot(dx, dy) || 1, A = Math.hypot((p[b] - p[a]) * ax, (p[b + 1] - p[a + 1]) * ay) / 3, B = Math.hypot((p[c] - p[a]) * ax, (p[c + 1] - p[a + 1]) * ay) / 3;
  o[a + 2] = (-dx / L) * A / ax; o[a + 3] = (-dy / L) * A / ay; o[a + 4] = (dx / L) * B / ax; o[a + 5] = (dy / L) * B / ay;
  return o;
}
/** 手が一直線か（一方を動かしたら、もう一方も向きを合わせる点） */
export function aligned(p: Path, i: number, ax = 1, ay = 1): boolean {
  const a = i * 6, x1 = p[a + 2] * ax, y1 = p[a + 3] * ay, x2 = p[a + 4] * ax, y2 = p[a + 5] * ay, l = Math.hypot(x1, y1) * Math.hypot(x2, y2);
  return l > 1e-9 && Math.abs(x1 * y2 - y1 * x2) / l < 0.03 && x1 * x2 + y1 * y2 < 0;
}
/** 手を動かす。side：2 入る手、4 出る手。pair なら反対側の手も向きを合わせる（長さは保つ） */
export function setHandle(p: Path, i: number, side: 2 | 4, hx: number, hy: number, pair: boolean, ax = 1, ay = 1): Path {
  const o = p.slice(), a = i * 6, q = side === 2 ? 4 : 2; o[a + side] = hx; o[a + side + 1] = hy;
  if (pair) { const l = Math.hypot(hx * ax, hy * ay); if (l > 1e-9) { const m = Math.hypot(p[a + q] * ax, p[a + q + 1] * ay); o[a + q] = (-hx * ax / l) * m / ax; o[a + q + 1] = (-hy * ay / l) * m / ay; } }
  return o;
}
export function rectPath(l: number, t: number, r: number, b: number): Path { return [l, t, 0, 0, 0, 0, r, t, 0, 0, 0, 0, r, b, 0, 0, 0, 0, l, b, 0, 0, 0, 0]; }
export function ellipsePath(l: number, t: number, r: number, b: number): Path {
  const x = (l + r) / 2, y = (t + b) / 2, k = 0.5522848, hx = ((r - l) / 2) * k, hy = ((b - t) / 2) * k;
  return [x, t, -hx, 0, hx, 0, r, y, 0, -hy, 0, hy, x, b, hx, 0, -hx, 0, l, y, 0, hy, 0, -hy];
}
export const clean = (p: Path): Path => p.map((v) => +v.toFixed(3) || 0);

/* ---------- 追跡 ---------- */
/** 追跡の結果を形に当てる。c0：追い始めの中心（割合 0〜1）、ar：絵の横÷縦、pt：[秒, 横, 縦, 倍率, 回転（度）] */
export function trackPath(p: Path, c0: Pt, ar: number, pt: number[], pose: boolean): Path {
  const k = pose && pt.length > 3 ? pt[3] : 1, a = ((pose && pt.length > 4 ? pt[4] : 0) * Math.PI) / 180, ca = Math.cos(a) * k, sa = Math.sin(a) * k, x0 = (c0[0] - 0.5) * 100, y0 = (c0[1] - 0.5) * 100, x1 = (pt[1] - 0.5) * 100, y1 = (pt[2] - 0.5) * 100;
  return mapPath(p, (x, y) => { const dx = (x - x0) * ar, dy = y - y0; return [x1 + (dx * ca - dy * sa) / ar, y1 + dx * sa + dy * ca]; });
}
/** 形のキーフレームを減らす：前後から直線でつないだ形とのずれが tol（%）以下の点を省く */
export function thinPaths(L: Kf[], tol: number): Kf[] {
  if (L.length <= 2) return L.slice();
  const keep = L.map((_, i) => i === 0 || i === L.length - 1);
  const rec = (a: number, b: number): void => {
    let best = -1, bi = -1; const A = L[a].q || [], B = L[b].q || [];
    for (let i = a + 1; i < b; i++) { const w = (L[i].t - L[a].t) / Math.max(1e-9, L[b].t - L[a].t), q = L[i].q || []; let d = 0; for (let k = 0; k < q.length; k++) d = Math.max(d, Math.abs(q[k] - lerp(A[k], B[k], w))); if (d > best) { best = d; bi = i; } }
    if (best > tol) { keep[bi] = true; rec(a, bi); rec(bi, b); }
  };
  rec(0, L.length - 1);
  return L.filter((_, i) => keep[i]);
}

/* ---------- 重ね方とぼかし ---------- */
export const MASK_MODES: [string, string][] = [['add', '加算'], ['sub', '減算'], ['int', '交差'], ['lig', '比較（明）'], ['dar', '比較（暗）'], ['dif', '差'], ['none', 'なし']];
/** 最初のマスクの前の下地：減らす・重なりから始まるときは全部見えるところから */
export const startsFull = (mode: string): boolean => mode === 'sub' || mode === 'int' || mode === 'dar';
/** 見える量 a（これまで）に b（このマスク）を重ねる。0〜1 */
export function mixMask(mode: string, a: number, b: number): number {
  return mode === 'sub' ? a * (1 - b) : mode === 'int' ? a * b : mode === 'lig' ? Math.max(a, b) : mode === 'dar' ? Math.min(a, b) : mode === 'dif' ? Math.abs(a - b) : mode === 'none' ? a : a + b - a * b;
}
/* 3 回の移動平均でガウスぼかしに近づける。canvas の filter は Safari（iPad）で使えないので、自分で計算する */
function boxes(s: number): number[] { const w = Math.sqrt(4 * s * s + 1); let l = Math.floor(w); if (l % 2 === 0) l--; const m = Math.round((12 * s * s - 3 * l * l - 12 * l - 9) / (-4 * l - 4)); return [0, 1, 2].map((i) => ((i < m ? l : l + 2) - 1) / 2); }
function pass(a: Float32Array, o: Float32Array, n: number, lines: number, step: number, lst: number, r: number): void {
  const d = 1 / (2 * r + 1);
  for (let j = 0; j < lines; j++) {
    const b = j * lst; let s = a[b] * (r + 1);
    for (let i = 0; i < r; i++) s += a[b + Math.min(i, n - 1) * step];
    for (let i = 0; i < n; i++) { s += a[b + Math.min(i + r, n - 1) * step]; o[b + i * step] = s * d; s -= a[b + Math.max(i - r, 0) * step]; }
  }
}
/** a（w×h）を横 sx・縦 sy（標準偏差、px）でぼかす */
export function blurMask(a: Float32Array, w: number, h: number, sx: number, sy: number): Float32Array {
  let p: Float32Array = a, q: Float32Array = new Float32Array(a.length);
  const run = (s: number, hor: boolean) => { if (s < 0.3) return; for (const r of boxes(s)) { if (r < 1) continue; if (hor) pass(p, q, w, h, 1, w, r); else pass(p, q, h, w, w, 1, r); const t = p === a ? new Float32Array(a.length) : p; p = q; q = t; } };
  run(sx, true); run(sy, false);
  return p;
}
