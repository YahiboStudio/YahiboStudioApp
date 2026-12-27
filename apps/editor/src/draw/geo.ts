// 絵コンテを描く部品：塗りつぶし・選択・変形の計算（画面には触らない）
/** 平行移動・拡大・回転。x' = a x + c y + e、y' = b x + d y + f */
export type Mat = [number, number, number, number, number, number];
export const ID: Mat = [1, 0, 0, 1, 0, 0];
export const mul = (m: Mat, n: Mat): Mat => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const at = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** (x, y) を中心に、sx・sy 倍にして r（ラジアン）回す */
export const about = (x: number, y: number, sx: number, sy: number, r: number): Mat => { const c = Math.cos(r), s = Math.sin(r), m: Mat = [c * sx, s * sx, -s * sy, c * sy, 0, 0], o = at(m, x, y); m[4] = x - o[0]; m[5] = y - o[1]; return m; };
export const isId = (m: Mat) => m.every((v, i) => Math.abs(v - ID[i]) < 1e-4);

/** 印のついた所を r だけ太らせる（縦横に広げる） */
function grow(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return src;
  const a = new Uint8Array(w * h), b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { let n = -1e9; for (let x = 0; x < w; x++) { const i = y * w + x; if (src[i]) n = x; if (x - n <= r) a[i] = 1; } n = 1e9; for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (src[i]) n = x; if (n - x <= r) a[i] = 1; } }
  for (let x = 0; x < w; x++) { let n = -1e9; for (let y = 0; y < h; y++) { const i = y * w + x; if (a[i]) n = y; if (y - n <= r) b[i] = 1; } n = 1e9; for (let y = h - 1; y >= 0; y--) { const i = y * w + x; if (a[i]) n = y; if (n - y <= r) b[i] = 1; } }
  return b;
}
/** 押した所とつながっている、同じような色の範囲。gap は、線のすき間をこの幅までふさいでいると見なす（px）。塗る所がなければ null */
export function flood(px: Uint8ClampedArray | Uint8Array, w: number, h: number, sx: number, sy: number, gap = 0, tol = 48): Uint8Array | null {
  sx = Math.floor(sx); sy = Math.floor(sy); if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
  const s = (sy * w + sx) * 4, R = px[s], G = px[s + 1], B = px[s + 2], wall = new Uint8Array(w * h);
  for (let i = 0, k = 0; i < wall.length; i++, k += 4) if (Math.abs(px[k] - R) + Math.abs(px[k + 1] - G) + Math.abs(px[k + 2] - B) > tol * 2) wall[i] = 1;
  const Q = new Int32Array(w * h), run = (block: Uint8Array, seed: number) => {
    const out = new Uint8Array(w * h); let a = 0, b = 0; Q[b++] = seed; out[seed] = 1;
    while (a < b) { const i = Q[a++], x = i % w; if (x > 0 && !out[i - 1] && !block[i - 1]) { out[i - 1] = 1; Q[b++] = i - 1; } if (x < w - 1 && !out[i + 1] && !block[i + 1]) { out[i + 1] = 1; Q[b++] = i + 1; } if (i >= w && !out[i - w] && !block[i - w]) { out[i - w] = 1; Q[b++] = i - w; } if (i < w * (h - 1) && !out[i + w] && !block[i + w]) { out[i + w] = 1; Q[b++] = i + w; } }
    return out;
  };
  // 線を太らせてすき間をふさぎ、塗ったあとで、線の手前まで戻す。押した所が狭くて入れないときは、すき間を小さくしていく
  for (let r = Math.ceil(gap / 2); ; r = r >> 1) {
    const fat = grow(wall, w, h, r), seed = sy * w + sx; if (r && fat[seed]) continue;
    let m: Uint8Array = run(fat, seed);
    if (r) { const g = grow(m, w, h, r + 1); for (let i = 0; i < g.length; i++) if (wall[i]) g[i] = 0; m = g; }
    return grow(m, w, h, 1); // 線の縁のぼけた所まで塗る
  }
}
/** 印のついた範囲の輪郭（0.1 px 単位の x, y, x, y, …）。穴も 1 つの輪になる。偶奇で塗る */
export function outline(m: Uint8Array, w: number, h: number, eps = 0.75): number[][] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1, W = w + 1;
  // 向きのある辺：印を右に見て進む。1 つの角から出る辺は最大 2 本
  const next = new Map<number, number[]>(), add = (a: number, b: number) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (m[y * w + x] !== 1) continue; const a = y * W + x;
    if (!on(x, y - 1)) add(a, a + 1); if (!on(x + 1, y)) add(a + 1, a + 1 + W); if (!on(x, y + 1)) add(a + 1 + W, a + W); if (!on(x - 1, y)) add(a + W, a);
  }
  const out: number[][] = [];
  for (const [st, L] of next) while (L.length) {
    const P: [number, number][] = []; let c = st, d = 0;
    do { P.push([c % W, Math.floor(c / W)]); const l = next.get(c)!; let k = 0; if (l.length > 1 && d) { const right = d === 1 ? W : d === W ? -1 : d === -1 ? -W : 1; k = Math.max(0, l.indexOf(c + right)); } const n = l.splice(k, 1)[0]; d = n - c; c = n; } while (c !== st);
    if (P.length < 8) continue; // 1〜数 px のごみ
    // 階段の角を、辺の真ん中を通る線にならしてから、点を減らす
    const M = P.map((p, i) => { const q = P[(i + 1) % P.length]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as [number, number]; });
    const S = thin(M, eps); if (S.length > 2) out.push(S.flatMap((p) => [Math.round(p[0] * 10), Math.round(p[1] * 10)]));
  }
  return out;
}
/** 形をほとんど変えずに点を減らす（閉じた輪） */
function thin(P: [number, number][], eps: number): [number, number][] {
  const n = P.length; let far = 0, fd = -1; for (let i = 1; i < n; i++) { const d = Math.hypot(P[i][0] - P[0][0], P[i][1] - P[0][1]); if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n + 1), T = [...P, P[0]], st: [number, number][] = [[0, far], [far, n]]; keep[0] = keep[far] = 1;
  while (st.length) {
    const [a, b] = st.pop()!, dx = T[b][0] - T[a][0], dy = T[b][1] - T[a][1], l = Math.hypot(dx, dy); let k = -1, m = eps;
    for (let i = a + 1; i < b; i++) { const x = T[i][0] - T[a][0], y = T[i][1] - T[a][1], d = l < 1e-6 ? Math.hypot(x, y) : Math.abs(x * dy - y * dx) / l; if (d > m) { m = d; k = i; } }
    if (k > 0) { keep[k] = 1; st.push([a, k], [k, b]); }
  }
  return P.filter((_, i) => keep[i]);
}
/** 直線は 45 度ごと、四角と円は縦横を同じ長さにそろえる（Shift） */
export function snap(k: string, x0: number, y0: number, x: number, y: number): [number, number] {
  const dx = x - x0, dy = y - y0;
  if (k === 'line' || k === 'arrow') { const l = Math.hypot(dx, dy), a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4); return [x0 + Math.cos(a) * l, y0 + Math.sin(a) * l]; }
  const l = Math.max(Math.abs(dx), Math.abs(dy)); return [x0 + (dx < 0 ? -l : l), y0 + (dy < 0 ? -l : l)];
}
/** 操作 1 つを動かす（用紙の大きさを変えるとき、絵を真ん中に保つ） */
export function shift<T extends { p?: number[]; d?: number[][]; m?: number[] }>(s: T, dx: number, dy: number): T {
  const f = (a: number[], n: number) => a.map((v, i) => (i % n === 0 ? v + Math.round(dx * 10) : i % n === 1 ? v + Math.round(dy * 10) : v)), o = { ...s };
  if (s.p) o.p = f(s.p, 4); if (s.d) o.d = s.d.map((q) => f(q, 2)); if (s.m) o.m = mul([1, 0, 0, 1, dx, dy], mul(s.m as Mat, [1, 0, 0, 1, -dx, -dy]));
  return o;
}
