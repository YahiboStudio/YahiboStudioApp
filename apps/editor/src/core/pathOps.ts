/* ================================================================
   図形のパスの加工（エフェクトページの強化 FX3）。単位は px、中心が 0,0。
   Sub：1 本のパス。p は maskPath.ts と同じ並び（点 1 つにつき x, y, 入る手, 出る手）、o は開いたパスか。
   加工は、どれも Sub の並びを受け取って Sub の並びを返すので、好きな順に続けて掛けられる
   ================================================================ */
import { ptCount, rectPath, ellipsePath, padTo, type Path } from './maskPath';
export interface Sub { p: Path; o: boolean }
type Seg = number[]; // [x0, y0, x1, y1, x2, y2, x3, y3]
type V = [number, number];
const mixN = (a: number, b: number, t: number) => a + (b - a) * t;

export function segsOf(s: Sub): Seg[] {
  const p = s.p, n = ptCount(p), out: Seg[] = [];
  for (let i = 0; i < (s.o ? n - 1 : n); i++) { const a = i * 6, b = ((i + 1) % n) * 6; out.push([p[a], p[a + 1], p[a] + p[a + 4], p[a + 1] + p[a + 5], p[b] + p[b + 2], p[b + 1] + p[b + 3], p[b], p[b + 1]]); }
  return out;
}
export function fromSegs(L: Seg[], open: boolean): Sub {
  const p: Path = [], n = L.length;
  for (let i = 0; i < n; i++) { const s = L[i], q = i ? L[i - 1] : open ? null : L[n - 1]; p.push(s[0], s[1], q ? q[4] - s[0] : 0, q ? q[5] - s[1] : 0, s[2] - s[0], s[3] - s[1]); }
  if (open && n) { const e = L[n - 1]; p.push(e[6], e[7], e[4] - e[6], e[5] - e[7], 0, 0); }
  return { p, o: open };
}
const isLine = (s: Seg) => s[0] === s[2] && s[1] === s[3] && s[4] === s[6] && s[5] === s[7];
function pt(s: Seg, t: number): V {
  if (isLine(s)) return [mixN(s[0], s[6], t), mixN(s[1], s[7], t)];
  const r = 1 - t, a = r * r * r, b = 3 * r * r * t, c = 3 * r * t * t, d = t * t * t;
  return [a * s[0] + b * s[2] + c * s[4] + d * s[6], a * s[1] + b * s[3] + c * s[5] + d * s[7]];
}
/** 曲線の t0〜t1 の部分 */
function part(s: Seg, t0: number, t1: number): Seg {
  const a = pt(s, t0), b = pt(s, t1); if (isLine(s)) return [a[0], a[1], a[0], a[1], b[0], b[1], b[0], b[1]];
  const d = (t: number): V => { const r = 1 - t; return [0, 1].map((i) => 3 * (r * r * (s[2 + i] - s[i]) + 2 * r * t * (s[4 + i] - s[2 + i]) + t * t * (s[6 + i] - s[4 + i]))) as V; };
  const h = (t1 - t0) / 3, u = d(t0), v = d(t1); return [a[0], a[1], a[0] + u[0] * h, a[1] + u[1] * h, b[0] - v[0] * h, b[1] - v[1] * h, b[0], b[1]];
}
const N = 24;
/** 曲線の長さの表：t = k / N までの長さ */
function table(s: Seg): number[] { const o = [0]; let q = pt(s, 0); for (let k = 1; k <= N; k++) { const r = pt(s, k / N); o.push(o[k - 1] + Math.hypot(r[0] - q[0], r[1] - q[1])); q = r; } return o; }
function tAt(T: number[], l: number): number { if (l <= 0) return 0; if (l >= T[N]) return 1; let k = 1; while (T[k] < l) k++; return (k - 1 + (l - T[k - 1]) / Math.max(1e-9, T[k] - T[k - 1])) / N; }
export const subLen = (s: Sub): number => segsOf(s).reduce((a, q) => a + table(q)[N], 0);

/* ---------- 基本の形をパスに ---------- */
export function polySub(pts: V[]): Sub { return { p: pts.flatMap((q) => [q[0], q[1], 0, 0, 0, 0]), o: false }; }
export const ellipseSub = (w: number, h: number): Sub => ({ p: ellipsePath(-w / 2, -h / 2, w / 2, h / 2), o: false });
export const rectSub = (w: number, h: number): Sub => ({ p: rectPath(-w / 2, -h / 2, w / 2, h / 2), o: false });

/* ---------- 加工 ---------- */
/** 角を丸くする（手のない角だけ）。r：丸みの半径 */
export function roundCorners(s: Sub, r: number): Sub {
  const p = s.p, n = ptCount(p); if (!(r > 0) || n < 3) return s; const out: Path = [];
  for (let i = 0; i < n; i++) {
    const a = i * 6, b = ((i + n - 1) % n) * 6, c = ((i + 1) % n) * 6, end = s.o && (i === 0 || i === n - 1);
    /* 前後の辺がまっすぐなときだけ（曲線につながる角は、そのまま） */
    if (end || p[a + 2] || p[a + 3] || p[a + 4] || p[a + 5] || p[b + 4] || p[b + 5] || p[c + 2] || p[c + 3]) { out.push(...p.slice(a, a + 6)); continue; }
    const u: V = [p[b] - p[a], p[b + 1] - p[a + 1]], v: V = [p[c] - p[a], p[c + 1] - p[a + 1]], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
    const cs = lu && lv ? Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / lu / lv)) : -1, th = Math.acos(cs); if (!lu || !lv || Math.PI - th < 1e-3 || th < 1e-3) { out.push(...p.slice(a, a + 6)); continue; }
    const tn = Math.tan(th / 2), d = Math.min(r / tn, lu / 2, lv / 2), rr = d * tn, k = (4 / 3) * Math.tan((Math.PI - th) / 4) * rr, U: V = [u[0] / lu, u[1] / lu], W: V = [v[0] / lv, v[1] / lv];
    out.push(p[a] + U[0] * d, p[a + 1] + U[1] * d, 0, 0, -U[0] * k, -U[1] * k, p[a] + W[0] * d, p[a + 1] + W[1] * d, -W[0] * k, -W[1] * k, 0, 0);
  }
  return { p: out, o: s.o };
}
function centre(L: Sub[]): V { const b = boundsOf(L); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
/** パンク（マイナス：角が外へ、辺が内へ）・膨張（プラス）。a：−1〜1 */
export function pucker(L: Sub[], a: number): Sub[] {
  if (!a) return L; const c = centre(L), vt = (x: number, y: number, k: number): V => [mixN(x, c[0], k), mixN(y, c[1], k)];
  return L.map((s) => fromSegs(segsOf(s).map((q) => {
    const h = isLine(q) ? [mixN(q[0], q[6], 1 / 3), mixN(q[1], q[7], 1 / 3), mixN(q[0], q[6], 2 / 3), mixN(q[1], q[7], 2 / 3)] : [q[2], q[3], q[4], q[5]];
    return [...vt(q[0], q[1], a), ...vt(h[0], h[1], -a), ...vt(h[2], h[3], -a), ...vt(q[6], q[7], a)];
  }), s.o));
}
/** 辺ごとに、長さで等分した位置・向きを取り出す */
function along(q: Seg, ts: number[]): { x: number; y: number; nx: number; ny: number }[] {
  const T = table(q); return ts.map((u) => { const t = tAt(T, u * T[N]), a = pt(q, t), b = pt(q, Math.max(0, t - 0.01)), c = pt(q, Math.min(1, t + 0.01)), l = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1; return { x: a[0], y: a[1], nx: (c[1] - b[1]) / l, ny: -(c[0] - b[0]) / l }; });
}
/** 点を滑らかにつなぐ（前後の点を結ぶ向きに手を出す） */
function curve(pts: V[], open: boolean, smooth: boolean): Sub {
  const n = pts.length, p: Path = [];
  pts.forEach((q, i) => { const a = pts[open ? Math.max(0, i - 1) : (i + n - 1) % n], b = pts[open ? Math.min(n - 1, i + 1) : (i + 1) % n], x = smooth ? (b[0] - a[0]) / 6 : 0, y = smooth ? (b[1] - a[1]) / 6 : 0; p.push(q[0], q[1], -x, -y, x, y); });
  return { p, o: open };
}
/** ジグザグ。size：山の高さ、n：辺ごとの山の数 */
export function zigzag(s: Sub, size: number, n: number, smooth: boolean): Sub {
  n = Math.max(1, Math.round(n)); if (!size) return s; const pts: V[] = [], S = segsOf(s), m = n * 2, ts = Array.from({ length: m }, (_, j) => (j + 0.5) / m);
  S.forEach((q) => along(q, ts).forEach((a, j) => { const k = j % 2 ? -size : size; pts.push([a.x + a.nx * k, a.y + a.ny * k]); }));
  if (s.o && S.length) { pts.unshift([S[0][0], S[0][1]]); const e = S[S.length - 1]; pts.push([e[6], e[7]]); }
  return curve(pts, s.o, smooth);
}
const divide = (q: Seg, n: number): Seg[] => Array.from({ length: n }, (_, i) => part(q, i / n, (i + 1) / n));
/** 旋回：中心に近いほど大きく回す。deg：中心の角度、cx・cy：中心（パスの中心からの px） */
export function twist(L: Sub[], deg: number, cx: number, cy: number): Sub[] {
  if (!deg) return L; const b = boundsOf(L), c = centre(L), ox = c[0] + cx, oy = c[1] + cy, R = Math.max(1, Math.hypot(b[2] - b[0], b[3] - b[1]) / 2), m = Math.min(24, Math.max(6, Math.ceil(Math.abs(deg) / 45)));
  const f = (x: number, y: number): V => { const dx = x - ox, dy = y - oy, a = (deg * Math.PI / 180) * Math.max(0, 1 - Math.hypot(dx, dy) / R), ca = Math.cos(a), sa = Math.sin(a); return [ox + dx * ca - dy * sa, oy + dx * sa + dy * ca]; };
  return L.map((s) => { const S = segsOf(s), pts: V[] = []; S.forEach((q) => { for (let i = 0; i < m * 2; i++) { const a = pt(q, i / (m * 2)); pts.push(f(a[0], a[1])); } }); if (s.o && S.length) { const e = S[S.length - 1]; pts.push(f(e[6], e[7])); } return curve(pts, s.o, true); });
}
/* なめらかな乱数（−1〜1） */
function noise(i: number, t: number, seed: number): number { const h = (k: number) => { const v = Math.sin(i * 127.1 + seed * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); }; return Math.sin((t * (0.7 + 0.6 * h(1)) + h(2)) * 6.2832) * 0.6 + Math.sin((t * (1.3 + 0.8 * h(3)) + h(4)) * 6.2832) * 0.4; }
/** ゆらぎ：辺を分けて、点を不規則に動かす。t：動きの進み */
export function wiggle(L: Sub[], size: number, detail: number, t: number, seed: number, smooth: boolean): Sub[] {
  if (!size) return L; let k = 0; const d = Math.max(1, Math.round(detail));
  return L.map((s) => { const S = segsOf(s), pts: V[] = [], put = (x: number, y: number) => { k++; pts.push([x + noise(k, t, seed) * size, y + noise(k + 977, t, seed) * size]); }; S.forEach((q) => along(q, Array.from({ length: d }, (_, i) => i / d)).forEach((a) => put(a.x, a.y))); if (s.o && S.length) { const e = S[S.length - 1]; put(e[6], e[7]); } return curve(pts, s.o, smooth); });
}
/** 折れ線にする。まっすぐな辺は端だけ */
export function flatten(s: Sub, step = 12): V[] {
  const S = segsOf(s), o: V[] = []; S.forEach((q) => { if (isLine(q)) { o.push([q[0], q[1]]); return; } const n = Math.max(4, Math.min(40, Math.ceil(table(q)[N] / step))); for (let i = 0; i < n; i++) o.push(pt(q, i / n)); });
  if (s.o && S.length) { const e = S[S.length - 1]; o.push([e[6], e[7]]); }
  return o.filter((a, i) => !i || Math.hypot(a[0] - o[i - 1][0], a[1] - o[i - 1][1]) > 1e-6);
}
const area = (P: V[]) => P.reduce((a, q, i) => { const r = P[(i + 1) % P.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0) / 2;
function distTo(P: V[], x: number, y: number): number { let m = Infinity; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0; m = Math.min(m, Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y)); } return m; }
/** 外へ（マイナスは内へ）広げる。join：miter・round・bevel。内へ縮めてなくなった部分は消える */
export function offset(s: Sub, d: number, join: string): Sub[] {
  if (!d) return [s]; const P = flatten(s), n = P.length; if (n < 2 || !s.o && n < 3) return [s];
  const sg = s.o || area(P) > 0 ? 1 : -1, R: V[] = [], E = (i: number) => { const a = P[i % n], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l * d * sg, -(b[0] - a[0]) / l * d * sg] as V; };
  for (let i = 0; i < n; i++) {
    const q = P[i]; if (s.o && (i === 0 || i === n - 1)) { const e = E(i ? n - 2 : 0); R.push([q[0] + e[0], q[1] + e[1]]); continue; }
    const a = E(i + n - 1), b = E(i), cr = (a[0] * b[1] - a[1] * b[0]) * sg * Math.sign(d), dot = (a[0] * b[0] + a[1] * b[1]) / (d * d);
    const A: V = [q[0] + a[0], q[1] + a[1]], B: V = [q[0] + b[0], q[1] + b[1]];
    if (dot > 0.9999) { R.push(B); continue; }
    /* くぼむ側の角：もとの点を通ってつなぐ（余分な輪は、あとで取り除く） */
    if (cr <= 0) { R.push(A, q, B); continue; }
    if (join === 'round') { const a0 = Math.atan2(a[1], a[0]); let da = Math.atan2(b[1], b[0]) - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; const m = Math.max(1, Math.ceil(Math.abs(da) / 0.2)); for (let j = 0; j <= m; j++) R.push([q[0] + Math.cos(a0 + da * j / m) * Math.abs(d), q[1] + Math.sin(a0 + da * j / m) * Math.abs(d)]); }
    else if (join === 'miter' && dot > -0.92) { const f = 1 / (1 + dot); R.push([q[0] + (a[0] + b[0]) * f, q[1] + (a[1] + b[1]) * f]); } else R.push(A, B);
  }
  if (s.o) return [{ ...polySub(R), o: true }];
  return loops(R).filter((l) => { const a = area(l) * sg; if (a < 0.5) return false; const g = l.reduce((m, q, i) => { const r = l[(i + 1) % l.length]; return Math.max(m, distTo(P, (q[0] + r[0]) / 2, (q[1] + r[1]) / 2)); }, 0); return g > Math.abs(d) * 0.93; }).map(polySub);
}
/* 自分と交わる折れ線を、交わらない輪に分ける */
function loops(R: V[]): V[][] {
  const todo = [R], out: V[][] = []; let guard = 0;
  while (todo.length && guard++ < 400) {
    const L = todo.pop() as V[], n = L.length; if (n < 3) continue; let cut: [number, number, V] | null = null;
    for (let i = 0; i < n && !cut; i++) { const a = L[i], b = L[(i + 1) % n];
      for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; const c = L[j], e = L[(j + 1) % n];
        if (Math.max(a[0], b[0]) < Math.min(c[0], e[0]) || Math.max(c[0], e[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c[1], e[1]) || Math.max(c[1], e[1]) < Math.min(a[1], b[1])) continue;
        const ux = b[0] - a[0], uy = b[1] - a[1], vx = e[0] - c[0], vy = e[1] - c[1], z = ux * vy - uy * vx; if (Math.abs(z) < 1e-9) continue;
        const t = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / z, u = ((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) / z; if (t > 1e-7 && t < 1 - 1e-7 && u > 1e-7 && u < 1 - 1e-7) { cut = [i, j, [a[0] + ux * t, a[1] + uy * t]]; break; } } }
    if (!cut) { out.push(L); continue; }
    const [i, j, x] = cut; todo.push([x, ...L.slice(i + 1, j + 1)], [x, ...L.slice(j + 1), ...L.slice(0, i + 1)]);
  }
  return out.concat(todo);
}
/** 長さ a〜b の部分を取り出す（開いたパスになる） */
function cutLen(s: Sub, a: number, b: number): Seg[] { const o: Seg[] = []; let l = 0; segsOf(s).forEach((q) => { const T = table(q), L = T[N], x = Math.max(a, l) - l, y = Math.min(b, l + L) - l; if (y - x > 1e-6) o.push(x <= 0 && y >= L ? q : part(q, tAt(T, x), tAt(T, y))); l += L; }); return o; }
/** トリミング。a・b：開始・終了（0〜1）、off：ずらす量（1 で 1 周）、all：複数のパスをひと続きとして数える */
export function trim(L: Sub[], a: number, b: number, off: number, all: boolean): Sub[] {
  if (a > b) [a, b] = [b, a]; a = Math.max(0, a); b = Math.min(1, b); const w = b - a; if (w >= 1 - 1e-9) return L; if (w <= 1e-9) return [];
  const st = (((a + off) % 1) + 1) % 1, R: [number, number][] = st + w > 1 + 1e-9 ? [[st, 1], [0, st + w - 1]] : [[st, st + w]], out: Sub[] = [], len = L.map(subLen), tot = len.reduce((x, y) => x + y, 0); let base = 0;
  L.forEach((s, i) => { const u = all ? tot : len[i], o0 = all ? base : 0; base += len[i]; const C = R.map((r) => cutLen(s, r[0] * u - o0, r[1] * u - o0));
    /* 閉じたパスの継ぎ目をまたぐときは、1 本につなぐ */
    if (!s.o && C.length === 2 && C[0].length && C[1].length && (!all || L.length === 1)) out.push(fromSegs(C[0].concat(C[1]), true)); else C.forEach((c) => { if (c.length) out.push(fromSegs(c, true)); }); });
  return out;
}

/* ---------- 長さ・範囲 ---------- */
export function boundsOf(L: Sub[]): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity], put = (q: V) => { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); };
  L.forEach((s) => { segsOf(s).forEach((q) => { put([q[0], q[1]]); put([q[6], q[7]]); if (!isLine(q)) for (let k = 1; k < 16; k++) put(pt(q, k / 16)); }); });
  return b[0] === Infinity ? [0, 0, 0, 0] : b;
}
export interface Ruler { L: number; closed: boolean; at: (l: number) => { x: number; y: number; a: number } }
/** パスの上の位置を長さで引く。開いたパスの外は、端の向きにまっすぐ延ばす。a：進む向き（ラジアン） */
export function ruler(s: Sub): Ruler {
  const S = segsOf(s), T = S.map(table), E: number[] = []; let L = 0; T.forEach((t) => { E.push(L); L += t[N]; });
  const dir = (q: Seg, t: number) => { const a = pt(q, Math.max(0, t - 0.002)), b = pt(q, Math.min(1, t + 0.002)); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
  return { L, closed: !s.o, at: (l) => {
    if (!S.length) return { x: s.p[0] || 0, y: s.p[1] || 0, a: 0 }; let ex = 0; if (!s.o && L > 0) l = ((l % L) + L) % L; else if (l < 0) { ex = l; l = 0; } else if (l > L) { ex = l - L; l = L; }
    let i = S.length - 1; while (i > 0 && E[i] > l) i--; const t = tAt(T[i], l - E[i]), q = pt(S[i], t), a = dir(S[i], t); return { x: q[0] + Math.cos(a) * ex, y: q[1] + Math.sin(a) * ex, a };
  } };
}
/** パスの向きを逆にする（閉じたパスは、始まりの点を変えない） */
export function reverse(s: Sub): Sub { const p: Path = [], n = ptCount(s.p); for (let k = 0; k < n; k++) { const a = (s.o ? n - 1 - k : (n - k) % n) * 6; p.push(s.p[a], s.p[a + 1], s.p[a + 4], s.p[a + 5], s.p[a + 2], s.p[a + 3]); } return { p, o: s.o }; }
/** 形を変えるアニメーションのために、b の点の数・始まり・向きを a に合わせる。[a, b]（どちらも形は変わらない） */
export function matchPts(a: Path, b: Path, open = false): [Path, Path] {
  const n = Math.max(ptCount(a), ptCount(b)), A = padTo(a, n, open), C = [padTo(b, n, open)]; let best = C[0], bd = Infinity; C.push(reverse({ p: C[0], o: open }).p);
  C.forEach((q) => { for (let k = 0; k < (open ? 1 : n); k++) { let d = 0; for (let i = 0; i < n && d < bd; i++) { const j = ((i + k) % n) * 6; d += (q[j] - A[i * 6]) ** 2 + (q[j + 1] - A[i * 6 + 1]) ** 2; } if (d < bd - 1e-9) { bd = d; best = q.slice(k * 6).concat(q.slice(0, k * 6)); } } });
  return [A, best];
}
/* 文字を並べる決まった形 */
export function arcSub(w: number, bend: number): Sub {
  const a = Math.max(-1, Math.min(1, bend)) * Math.PI * 0.95; if (Math.abs(a) < 0.01) return { p: [-w / 2, 0, 0, 0, 0, 0, w / 2, 0, 0, 0, 0, 0], o: true };
  /* 長さ w の円弧。a：全体の開き（ラジアン、プラスで上に膨らむ） */
  const r = w / a, n = 4, h = (4 / 3) * Math.tan(a / n / 4) * r, p: Path = [], sag = (r * (1 - Math.cos(a / 2))) / 2;
  for (let i = 0; i <= n; i++) { const t = -a / 2 + (a * i) / n, x = Math.sin(t) * r, y = r - Math.cos(t) * r - sag, dx = Math.cos(t) * h, dy = Math.sin(t) * h; p.push(x, y, i ? -dx : 0, i ? -dy : 0, i < n ? dx : 0, i < n ? dy : 0); }
  return { p, o: true };
}
export function waveSub(w: number, h: number, n: number): Sub {
  const m = Math.max(1, Math.round(n * 2)), s = w / m, p: Path = [], k = 0.3642; /* 正弦に近い曲線：節と山を点にする */
  for (let i = 0; i <= m * 2; i++) { const x = -w / 2 + (s * i) / 2, pk = i % 2 === 1, y = pk ? (i % 4 === 1 ? -h : h) : 0, d = s / 2, up = i % 4 === 0 ? -1 : 1, dx = pk ? d * k * 1.35 : d / 3, dy = pk ? 0 : up * (Math.PI / 2) * (h / 3); p.push(x, y, i ? -dx : 0, i ? -dy : 0, i < m * 2 ? dx : 0, i < m * 2 ? dy : 0); }
  return { p, o: true };
}
