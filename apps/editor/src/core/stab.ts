// 手ぶれ補正の計算（画面には触らない）
//   1. となり合うフレームの明るさの絵を比べて、画面全体の動き（横・縦・回転）を出す
//   2. 動きを足した道すじをなめらかにして、その差だけ絵を動かす。端が見えないように、少し拡大する
//   保存：c.stab = { v:1, a 最初のフレームの秒（素材）, fps 調べたフレームの細かさ, q 素材のフレームレート, ar 幅÷高さ, d 道すじ（圧縮した文字列）, k 強さ 1〜100, z 拡大の上限 %, fix 固定カメラのように, off 無効 }
//   長さの単位は絵の幅、角度はラジアン。補正はエフェクトの前に掛ける
export interface Stab { v: 1; a: number; fps: number; q?: number; ar: number; d: string; k?: number; z?: number; fix?: 1; off?: 1 }
export const STAB_W = 320, STAB_MAX = 180;
const U = 20000; /* 保存の細かさ */

/* ---------- 明るさの絵 ---------- */
export interface Gray { w: number; h: number; p: Float32Array; up?: Gray }
export function grayOf(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Gray {
  const p = new Float32Array(w * h);
  for (let i = 0, j = 0; i < p.length; i++, j += 4) p[i] = rgba[j] * 0.299 + rgba[j + 1] * 0.587 + rgba[j + 2] * 0.114;
  return pyr({ w, h, p });
}
function half(g: Gray): Gray {
  const w = g.w >> 1, h = g.h >> 1, p = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * 2 * g.w + x * 2; p[y * w + x] = (g.p[i] + g.p[i + 1] + g.p[i + g.w] + g.p[i + g.w + 1]) / 4; }
  return { w, h, p };
}
function pyr(g: Gray): Gray { g.up = half(g); g.up.up = half(g.up); return g; }

/** いちばん小さい絵で、全体のずれを探す（幅の 15% まで） */
function coarse(a: Gray, b: Gray): [number, number] {
  const R = Math.round(a.w * 0.15), Ry = Math.min(R, Math.round(a.h * 0.25)); let best = Infinity, bx = 0, by = 0;
  const ma = mean(a), mb = mean(b);
  for (let dy = -Ry; dy <= Ry; dy++) for (let dx = -R; dx <= R; dx++) {
    const x0 = Math.max(0, -dx), x1 = Math.min(a.w, a.w - dx), y0 = Math.max(0, -dy), y1 = Math.min(a.h, a.h - dy); let s = 0, n = 0;
    for (let y = y0 + ((dx + R) & 1); y < y1; y += 2) for (let x = x0; x < x1; x += 2) { s += Math.abs(a.p[y * a.w + x] - ma - b.p[(y + dy) * b.w + x + dx] + mb); n++; }
    const v = s / n + (Math.abs(dx) + Math.abs(dy)) * 1e-3; if (v < best) { best = v; bx = dx; by = dy; }
  }
  return [bx, by];
}
function mean(g: Gray) { let s = 0; for (const v of g.p) s += v; return s / g.p.length; }
/** 小さい窓の動きを、少しずつ合わせて求める。模様が足りない所は null */
function lk(a: Gray, b: Gray, cx: number, cy: number, dx: number, dy: number, r: number): [number, number, number] | null {
  const n = 2 * r + 1, gx = new Float32Array(n * n), gy = new Float32Array(n * n), ia = new Float32Array(n * n); let xx = 0, xy = 0, yy = 0, ma = 0;
  if (cx - r < 1 || cy - r < 1 || cx + r > a.w - 2 || cy + r > a.h - 2) return null;
  for (let y = -r, k = 0; y <= r; y++) for (let x = -r; x <= r; x++, k++) {
    const i = (cy + y) * a.w + cx + x, u = (a.p[i + 1] - a.p[i - 1]) / 2, v = (a.p[i + a.w] - a.p[i - a.w]) / 2;
    gx[k] = u; gy[k] = v; ia[k] = a.p[i]; ma += a.p[i]; xx += u * u; xy += u * v; yy += v * v;
  }
  ma /= n * n; const det = xx * yy - xy * xy, tr = xx + yy; if ((tr - Math.sqrt(Math.max(0, tr * tr - 4 * det))) / 2 < n * n * 2) return null;
  let err = 0; const ib = new Float32Array(n * n);
  for (let it = 0; it < 12; it++) {
    const px = cx + dx, py = cy + dy, fx = Math.floor(px), fy = Math.floor(py), ax = px - fx, ay = py - fy;
    if (fx - r < 0 || fy - r < 0 || fx + r + 1 >= b.w || fy + r + 1 >= b.h) return null;
    let mb = 0;
    for (let y = -r, k = 0; y <= r; y++) for (let x = -r; x <= r; x++, k++) { const i = (fy + y) * b.w + fx + x; mb += ib[k] = (b.p[i] * (1 - ax) + b.p[i + 1] * ax) * (1 - ay) + (b.p[i + b.w] * (1 - ax) + b.p[i + b.w + 1] * ax) * ay; }
    mb /= n * n; let ex = 0, ey = 0; err = 0;
    for (let k = 0; k < ib.length; k++) { const e = ia[k] - ma - ib[k] + mb; ex += e * gx[k]; ey += e * gy[k]; err += Math.abs(e); }
    const mx = (yy * ex - xy * ey) / det, my = (xx * ey - xy * ex) / det; dx += mx; dy += my;
    if (mx * mx + my * my < 1e-4) break;
  }
  return [dx, dy, err / (n * n)];
}
/** a から b への画面全体の動き [横, 縦（幅に対する割合）, 回転]。場面の切り替わりなど、求められないときは null */
export function motion(a: Gray, b: Gray): [number, number, number] | null {
  const a2 = a.up!, a4 = a2.up!, b2 = b.up!, b4 = b2.up!, [gx, gy] = coarse(a4, b4), L: number[][] = [], cx = a.w / 2, cy = a.h / 2;
  const NX = 11, NY = 7;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const x = Math.round((i + 0.5) / NX * a.w), y = Math.round((j + 0.5) / NY * a.h);
    const m = lk(a2, b2, x >> 1, y >> 1, gx * 2, gy * 2, 7); if (!m) continue;
    const q = lk(a, b, x, y, m[0] * 2, m[1] * 2, 7); if (!q || q[2] > 18) continue;
    L.push([x - cx, y - cy, q[0], q[1]]);
  }
  if (L.length < 6) return null;
  const md = (k: number) => { const v = L.map((q) => q[k]).sort((p, q) => p - q); return v[v.length >> 1]; };
  let tx = md(2), ty = md(3), r = 0, s = 0, ok = L, tol = 6;
  for (let it = 0; it < 8; it++) {
    ok = L.filter((q) => Math.hypot(q[2] - (tx + s * q[0] - r * q[1]), q[3] - (ty + r * q[0] + s * q[1])) < tol); if (ok.length < 6) return null;
    /* 最小二乗：u = tx + s x - r y、v = ty + r x + s y */
    let sx = 0, sy = 0, su = 0, sv = 0; for (const q of ok) { sx += q[0]; sy += q[1]; su += q[2]; sv += q[3]; } const n = ok.length; sx /= n; sy /= n; su /= n; sv /= n;
    let d = 0, cs = 0, cr = 0; for (const q of ok) { const x = q[0] - sx, y = q[1] - sy, u = q[2] - su, v = q[3] - sv; d += x * x + y * y; cs += x * u + y * v; cr += x * v - y * u; }
    s = cs / d; r = cr / d; tx = su - s * sx + r * sy; ty = sv - r * sx - s * sy; tol = Math.max(0.6, tol * 0.6);
  }
  if (ok.length < L.length * 0.3 || Math.abs(r) > 0.2 || Math.abs(s) > 0.2) return null;
  return [tx / a.w, ty / a.w, r];
}

/* ---------- 保存の形 ---------- */
/** フレームごとの動き（長さ n-1）→ 文字列。丸めた分は次のフレームに回し、ずれをためない */
export function packMoves(m: ([number, number, number] | null)[]): string {
  const o = new Uint8Array(m.length * 6), v = new DataView(o.buffer), sum = [0, 0, 0], put = [0, 0, 0];
  m.forEach((q, i) => { for (let k = 0; k < 3; k++) { sum[k] += q ? q[k] * U : 0; const d = Math.max(-32767, Math.min(32767, Math.round(sum[k] - put[k]))); put[k] += d; v.setInt16(i * 6 + k * 2, d, true); } });
  let s = ''; for (let i = 0; i < o.length; i += 4096) s += String.fromCharCode(...o.subarray(i, i + 4096)); return btoa(s);
}
/** 文字列 → 道すじ（フレームごとの、足した動き） */
export function pathFrom(d: string): Float64Array[] {
  const s = atob(d), n = Math.floor(s.length / 6), b = new Uint8Array(n * 6); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i);
  const v = new DataView(b.buffer), o = [0, 1, 2].map(() => new Float64Array(n + 1));
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) o[k][i + 1] = o[k][i] + v.getInt16(i * 6 + k * 2, true) / U; return o;
}

/* ---------- 補正 ---------- */
function smooth(p: Float64Array, sig: number): Float64Array {
  const R = Math.ceil(sig * 3), g = Array.from({ length: R + 1 }, (_, i) => Math.exp(-i * i / (2 * sig * sig))), o = new Float64Array(p.length), n = p.length - 1;
  /* 端は折り返して（点対称に）延ばす：始めと終わりで、絵が片側に寄らないように */
  const at = (i: number) => i < 0 ? 2 * p[0] - p[Math.min(n, -i)] : i > n ? 2 * p[n] - p[Math.max(0, 2 * n - i)] : p[i];
  for (let i = 0; i <= n; i++) { let s = p[i], w = 1; for (let k = 1; k <= R; k++) { s += (at(i - k) + at(i + k)) * g[k]; w += 2 * g[k]; } o[i] = s / w; }
  return o;
}
/** この補正で端が見えないために要る拡大率。ar は幅÷高さ */
export function needZoom(x: number, y: number, r: number, ar: number): number {
  const hw = 0.5, hh = 0.5 / ar, c = Math.cos(r), s = Math.sin(r); let z = 1;
  for (const [qx, qy] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) { const u = qx - x, v = qy - y; z = Math.max(z, Math.abs(c * u + s * v) / hw, Math.abs(-s * u + c * v) / hh); }
  return z;
}
export interface Fix { x: Float64Array; y: Float64Array; r: Float64Array; z: number }
const MEMO = new Map<string, Fix>();
/** フレームごとの補正と、拡大率（全体で 1 つ）。上限を超えるフレームは、補正を弱める（急に変わらないように、前後もなめらかに） */
export function fixes(st: Stab): Fix {
  const k = Math.max(1, Math.min(100, st.k ?? 50)), lim = 1 + Math.max(0, Math.min(50, st.z ?? 15)) / 100, key = [st.d, st.fps, st.ar, k, lim, st.fix ? 1 : 0].join('|'), hit = MEMO.get(key); if (hit) return hit;
  const p = pathFrom(st.d), n = p[0].length, sig = Math.max(0.5, 0.08 * Math.pow(25, k / 100) * st.fps);
  const o = p.map((v) => { let t: Float64Array; if (st.fix) { const m = Float64Array.from(v).sort()[n >> 1]; t = new Float64Array(n).fill(m); } else t = smooth(v, sig); return t.map((q, i) => q - v[i]); });
  const f = new Float64Array(n).fill(1); let over = false;
  for (let i = 0; i < n; i++) if (needZoom(o[0][i], o[1][i], o[2][i], st.ar) > lim) { over = true; let a = 0, b = 1; for (let q = 0; q < 12; q++) { const m = (a + b) / 2; if (needZoom(o[0][i] * m, o[1][i] * m, o[2][i] * m, st.ar) > lim) b = m; else a = m; } f[i] = a; }
  if (over) { /* 前後 w フレームの最小 → 平均：どのフレームも f を超えない */
    const w = Math.max(1, Math.round(st.fps * 0.4)), mn = f.map((_, i) => { let m = 1; for (let q = Math.max(0, i - w); q <= Math.min(n - 1, i + w); q++) m = Math.min(m, f[q]); return m; });
    for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let q = Math.max(0, i - w); q <= Math.min(n - 1, i + w); q++) { s += mn[q]; c++; } const a = s / c; for (const v of o) v[i] *= a; }
  }
  let z = 1; for (let i = 0; i < n; i++) z = Math.max(z, needZoom(o[0][i], o[1][i], o[2][i], st.ar));
  const r = { x: o[0], y: o[1], r: o[2], z: Math.min(lim, z) }; if (MEMO.size > 40) MEMO.delete(MEMO.keys().next().value!); MEMO.set(key, r); return r;
}
/** 素材の秒 m の補正（m は、そのとき映っているフレームの始まりにそろえる） [横, 縦（幅に対する割合）, 回転, 拡大率] */
export function stabAt(st: Stab, m: number): [number, number, number, number] {
  const F = fixes(st), n = F.x.length, t = st.q ? Math.floor((m - st.a) * st.q + 0.02) / st.q : m - st.a, p = Math.max(0, Math.min(n - 1, t * st.fps)), i = Math.min(n - 1, Math.floor(p)), j = Math.min(n - 1, i + 1), u = p - i, at = (v: Float64Array) => v[i] + (v[j] - v[i]) * u;
  return [at(F.x), at(F.y), at(F.r), F.z];
}
/** 解析した範囲（素材の秒） */
export const stabSpan = (st: Stab): [number, number] => [st.a, st.a + (Math.floor(atob(st.d).length / 6) + 1) / st.fps];
export const stabOn = (c: { stab?: Stab; sg?: unknown; fc?: unknown }): boolean => !!(c.stab && c.stab.d && !c.stab.off && !c.sg && !c.fc);
/** 書き出しに渡す形：クリップの秒 t0 から dt ごとの [横, 縦, 回転]。k0〜k1 はフレームの番号（at はその素材の秒を映すクリップの秒） */
export function stabTrack(st: Stab, m0: number, m1: number, at: (m: number) => number): { t0: number; dt: number; z: number; v: [number, number, number][] } {
  const F = fixes(st), n = F.x.length, c = (i: number) => Math.max(0, Math.min(n - 1, i)), k0 = c(Math.floor((m0 - st.a) * st.fps)), k1 = Math.max(k0, c(Math.ceil((m1 - st.a) * st.fps))), e = (x: number) => +x.toFixed(6), v: [number, number, number][] = [];
  for (let i = k0; i <= k1; i++) v.push([e(F.x[i]), e(F.y[i]), e(F.r[i])]);
  const t0 = at(st.a + k0 / st.fps); return { t0, dt: at(st.a + (k0 + 1) / st.fps) - t0, z: F.z, v };
}
