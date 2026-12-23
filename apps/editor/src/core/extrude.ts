// 文字と図形の立体化：描いた絵（不透明度）の輪郭をたどって、前面・角・側面・背面の三角形を作る。
// フォントのファイルを読まないので、どのフォントでも、縁取りや図形でも使える。描画のしくみ（three.js）には頼らない。
//
// 1. field：絵のふちからの距離（内側が正）
// 2. contours：距離が同じところを結んだ線（輪郭と、それを内側に寄せた線）
// 3. buildSolid：線と線の間を三角形で埋める。角の形は「どれだけ内側で、どれだけ下がるか」の並び（profile）で決まる
// 角を内側に寄せる計算を距離で行うので、細い線・とがった角・穴がつながるところでも形が崩れない。

export type Bevel = 'none' | 'cham' | 'round' | 'step' | 'cove';
export type Loop = Float32Array; // x0,y0,x1,y1,…（閉じた線。中が左側）
export interface Field { w: number; h: number; a: Float32Array; d: Float32Array }
/** 面を三角形に分ける関数（three.js の ShapeUtils.triangulateShape と同じ形） */
export type Tri = (outer: { x: number; y: number }[], holes: { x: number; y: number }[][]) => number[][];
/** s：角の面の傾き（ラジアン。まっすぐな壁・平らな面は -1）。画素ごとの光の計算に使う */
export interface Part { s: Float32Array; pos: Float32Array; nor: Float32Array; uv: Float32Array; g: Float32Array; idx: Uint32Array }
export interface Solid { front: Part; bevel: Part; side: Part; back: Part }

/* 1 列の距離の変換（Felzenszwalb・Huttenlocher の方法） */
function edt1(f: Float64Array, d: Float64Array, v: Int32Array, z: Float64Array, n: number) {
  let k = 0;
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s: number;
    do { const r = v[k]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  for (let q = 0, i = 0; q < n; q++) { while (z[i + 1] < q) i++; const r = v[i]; d[q] = (q - r) * (q - r) + f[r]; }
}
function edt(g: Float64Array, w: number, h: number) {
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = g[y * w + x]; edt1(f, d, v, z, h); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; edt1(f, d, v, z, w); for (let x = 0; x < w; x++) g[y * w + x] = d[x]; }
}
/** rgba の絵から距離を作る。th：どの濃さから中とみなすか（0〜1）。ふちの 2 画素は外にする */
export function field(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, th = 0.5): Field {
  const N = w * h, a = new Float32Array(N), o = new Float64Array(N), i = new Float64Array(N), d = new Float32Array(N), t = Math.max(0.01, Math.min(0.99, th));
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    let v = rgba[p * 4 + 3] / 255;
    if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) v = 0;
    v = v < t ? v / t / 2 : 0.5 + (v - t) / (1 - t) / 2;
    a[p] = v;
    const e = 0.5 - v;
    o[p] = v >= 1 ? 0 : v <= 0 ? 1e20 : Math.max(0, e) ** 2;
    i[p] = v >= 1 ? 1e20 : v <= 0 ? 0 : Math.max(0, -e) ** 2;
  }
  edt(o, w, h); edt(i, w, h);
  for (let p = 0; p < N; p++) d[p] = Math.min(1e5, Math.sqrt(i[p])) - Math.min(1e5, Math.sqrt(o[p]));
  return { w, h, a, d };
}

/** 値が l になるところを結んだ線。tol：これより小さい凹凸はまとめる（画素） */
export function contours(v: Float32Array, w: number, h: number, l: number, tol = 0.22): Loop[] {
  const N = w * h, next = new Int32Array(N * 2).fill(-1), starts: number[] = [];
  // 辺の番号：横の辺（x,y)-(x+1,y) は y*w+x、縦の辺（x,y)-(x,y+1) は N+y*w+x
  for (let y = 0; y < h - 1; y++) for (let x = 0, p = y * w; x < w - 1; x++, p++) {
    const A = v[p] > l, B = v[p + 1] > l, C = v[p + w + 1] > l, D = v[p + w] > l;
    if (A === B && B === C && C === D) continue;
    const T = p, R = N + p + 1, U = p + w, L = N + p; // 上・右・下・左
    const put = (e: number, s: number) => { next[s] = e; starts.push(s); };
    const m = (A ? 8 : 0) | (B ? 4 : 0) | (C ? 2 : 0) | (D ? 1 : 0);
    switch (m) {
      case 8: put(L, T); break; case 7: put(T, L); break;
      case 4: put(T, R); break; case 11: put(R, T); break;
      case 2: put(R, U); break; case 13: put(U, R); break;
      case 1: put(U, L); break; case 14: put(L, U); break;
      case 12: put(L, R); break; case 3: put(R, L); break;
      case 6: put(T, U); break; case 9: put(U, T); break;
      default: {
        const mid = (v[p] + v[p + 1] + v[p + w] + v[p + w + 1]) / 4 > l;
        if (m === 10) { if (mid) { put(L, U); put(R, T); } else { put(L, T); put(R, U); } } // A・C が中
        else if (mid) { put(T, L); put(U, R); } else { put(T, R); put(U, L); }
      }
    }
  }
  const out: Loop[] = [];
  for (const s of starts) {
    if (next[s] < 0) continue;
    const pts: number[] = [];
    for (let e = s; next[e] >= 0; ) {
      const q = e < N ? e : e - N, r = e < N ? q + 1 : q + w, u = (l - v[q]) / (v[r] - v[q]);
      const x = q % w, y = (q / w) | 0;
      pts.push(e < N ? x + u : x, e < N ? y : y + u);
      const n = next[e]; next[e] = -1; e = n;
    }
    const lp = simplify(pts, tol);
    if (lp.length >= 6 && Math.abs(area(lp)) > 0.6) out.push(lp);
  }
  return out;
}
/** ふちからの距離が増える向き（なめらかにしたもの）。x,y は絵の画素 */
export function slopeAt(f: Field, x: number, y: number): [number, number] {
  const { w, h, d } = f, R = 4, X = Math.max(R, Math.min(w - 1 - R, Math.round(x))), Y = Math.max(R, Math.min(h - 1 - R, Math.round(y))), p = Y * w + X;
  let a = 0, b = 0;
  for (let k = -4; k <= 4; k += 2) { a += d[p + k * w + R] - d[p + k * w - R]; b += d[p + R * w + k] - d[p - R * w + k]; }
  return [a / (R * 10), b / (R * 10)];
}
/** 向きを、縦横半分の大きさの表にする（x,y の順。描画で画素ごとに読む） */
export function slopeMap(f: Field): { w: number; h: number; v: Float32Array } {
  const w = Math.ceil(f.w / 2), h = Math.ceil(f.h / 2), v = new Float32Array(w * h * 2);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 2) { const s = slopeAt(f, x * 2 + 0.5, y * 2 + 0.5); v[i] = s[0]; v[i + 1] = s[1]; }
  return { w, h, v };
}
export function area(p: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + 2) % n; s += p[i] * p[j + 1] - p[j] * p[i + 1]; }
  return s / 2;
}
/* 閉じた線の点を減らす（Douglas-Peucker） */
function simplify(p: number[], tol: number): Loop {
  const n = p.length / 2;
  if (n < 5) return new Float32Array(p);
  let far = 0, fd = -1;
  for (let i = 1; i < n; i++) { const d = (p[i * 2] - p[0]) ** 2 + (p[i * 2 + 1] - p[1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n); keep[0] = keep[far] = 1;
  const st: [number, number][] = [[0, far], [far, n]];
  while (st.length) {
    const [a, b] = st.pop()!; if (b - a < 2) continue;
    const ax = p[a * 2], ay = p[a * 2 + 1], e = b % n, dx = p[e * 2] - ax, dy = p[e * 2 + 1] - ay, L = Math.hypot(dx, dy) || 1e-9;
    let m = -1, md = tol;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i * 2] - ax) * dy - (p[i * 2 + 1] - ay) * dx) / L; if (d > md) { md = d; m = i; } }
    if (m >= 0) { keep[m] = 1; st.push([a, m], [m, b]); }
  }
  const o: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) o.push(p[i * 2], p[i * 2 + 1]);
  // なぞり始めの点が直線の途中なら省く（三角形分割がその点を飛ばして、となりの面と合わなくなるため）
  const m = o.length;
  if (m > 6) { const dx = o[2] - o[m - 2], dy = o[3] - o[m - 1]; if (Math.abs((o[0] - o[m - 2]) * dy - (o[1] - o[m - 1]) * dx) / (Math.hypot(dx, dy) || 1e-9) < tol) o.splice(0, 2); }
  return new Float32Array(o);
}

/** 角の形：[内側へ寄せる割合, 下がる割合] の並び（ふちから中へ）。同じ寄せ方が続くところは、まっすぐな壁になる */
export function profile(k: Bevel, n: number): [number, number][] {
  if (k === 'none') return [[0, 0]];
  const o: [number, number][] = [];
  if (k === 'step') {
    const s = Math.max(1, Math.min(6, Math.round(n / 2)));
    for (let i = 0; i <= s; i++) { o.push([i / s, 1 - i / s]); if (i < s) o.push([(i + 1) / s, 1 - i / s]); }
    return o;
  }
  for (let i = 0; i <= n; i++) {
    // 丸・くぼみは、急なところほど細かく刻む
    const a = ((i / n) * Math.PI) / 2;
    if (k === 'round') o.push([1 - Math.cos(a), 1 - Math.sin(a)]);
    else if (k === 'cove') o.push([Math.sin(a), Math.cos(a)]);
    else o.push([i / n, 1 - i / n]);
  }
  return o;
}

/* 線の間が 0.8 画素より狭くなる刻みを省く（始めと終わりは残す） */
function thin(p: [number, number][], bw: number): [number, number][] {
  const o = [p[0]], e = p[p.length - 1];
  for (let i = 1; i < p.length; i++) {
    const l = o[o.length - 1], g = (p[i][0] - l[0]) * bw;
    if (g < 1e-9 ? p[i][1] !== l[1] : g >= 0.8 && (p[i] === e || (e[0] - p[i][0]) * bw >= 0.8 || e[0] === p[i][0])) o.push(p[i]);
    else if (p[i] === e) o.push(e);
  }
  return o;
}
/* three.js の三角形分割は、点どうしを equals で比べる */
class Pt {
  constructor(public x: number, public y: number) {}
  equals(o: Pt) { return this.x === o.x && this.y === o.y; }
}
class Buf {
  p: number[] = []; n: number[] = []; u: number[] = []; g: number[] = []; s: number[] = []; i: number[] = [];
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, g: number, s = -1) {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.p.push(x, y, z); this.n.push(nx / l, ny / l, nz / l); this.u.push(u, w); this.g.push(g); this.s.push(s);
    return this.p.length / 3 - 1;
  }
  /* 頂点の法線と同じ側が表になる向きに並べる */
  t(a: number, b: number, c: number) {
    const p = this.p, n = this.n, A = a * 3, B = b * 3, C = c * 3;
    const ux = p[B] - p[A], uy = p[B + 1] - p[A + 1], uz = p[B + 2] - p[A + 2], vx = p[C] - p[A], vy = p[C + 1] - p[A + 1], vz = p[C + 2] - p[A + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const s = cx * (n[A] + n[B] + n[C]) + cy * (n[A + 1] + n[B + 1] + n[C + 1]) + cz * (n[A + 2] + n[B + 2] + n[C + 2]);
    if (s < 0) this.i.push(a, c, b); else this.i.push(a, b, c);
  }
  done(): Part { return { s: new Float32Array(this.s), pos: new Float32Array(this.p), nor: new Float32Array(this.n), uv: new Float32Array(this.u), g: new Float32Array(this.g), idx: new Uint32Array(this.i) }; }
}
const inside = (p: Loop, x: number, y: number) => {
  let r = false;
  for (let i = 0, n = p.length, j = n - 2; i < n; j = i, i += 2) if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) r = !r;
  return r;
};
/** 線の間の面：outer（中が左）と、その中で抜くところ（逆回り）に分ける */
export function regions(loops: Loop[]): { o: Loop; h: Loop[] }[] {
  const q = loops.map((p) => {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
    return { p, a: area(p), x0, y0, x1, y1, h: [] as Loop[] };
  });
  const O = q.filter((r) => r.a > 0).sort((a, b) => a.a - b.a);
  q.filter((r) => r.a < 0).forEach((r) => {
    // 線の上の点は外側の線と重なることがあるので、多数決で決める
    const k = O.find((o) => {
      if (o.a < -r.a - 0.01 || r.x0 < o.x0 - 0.01 || r.x1 > o.x1 + 0.01 || r.y0 < o.y0 - 0.01 || r.y1 > o.y1 + 0.01) return false;
      let c = 0; const n = r.p.length / 2, s = Math.max(1, Math.floor(n / 5)); let m = 0;
      for (let i = 0; i < n; i += s) { m++; if (inside(o.p, r.p[i * 2], r.p[i * 2 + 1])) c++; }
      return c * 2 > m;
    });
    if (k) k.h.push(r.p);
  });
  return O.map((o) => ({ o: o.p, h: o.h }));
}
const rev = (p: Loop): Loop => { const n = p.length, o = new Float32Array(n); for (let i = 0; i < n; i += 2) { o[i] = p[n - 2 - i]; o[i + 1] = p[n - 1 - i]; } return o; };

export interface SolidOpt {
  /** 絵の画素 → 立体の座標：x = (px - ox) / k */
  ox: number; oy: number; k: number;
  depth: number;
  /** 手前の面の Z */
  z0: number;
  bevel: Bevel; bw: number; bh: number; seg: number; backBevel: boolean;
}
/** 立体を作る。手前は Z のマイナス側 */
export function buildSolid(f: Field, o: SolidOpt, tri: Tri): Solid {
  const F = new Buf(), V = new Buf(), S = new Buf(), K = new Buf(), { w, h, d } = f;
  const D = Math.max(0, o.depth), two = o.backBevel && o.bevel !== 'none';
  const bhF = Math.min(Math.max(0, o.bh), two ? D / 2 : D), bwP = Math.max(0, o.bw) * o.k;
  const on = o.bevel !== 'none' && bhF > 0.01 && bwP > 0.3;
  // 線の間が 1 画素より細かくならない範囲で刻む
  const seg = o.bevel === 'cham' ? Math.max(6, Math.min(24, Math.round(bwP / 5))) : Math.max(1, Math.min(16, Math.round(o.seg)));
  const pr = on ? thin(profile(o.bevel, seg), bwP) : [[0, 0] as [number, number]];
  const memo = new Map<number, Loop[]>();
  const at = (u: number) => { let r = memo.get(u); if (!r) memo.set(u, (r = u <= 0 ? contours(f.a, w, h, 0.5) : contours(d, w, h, u * bwP))); return r; };
  const L0 = at(0);
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
  L0.forEach((p) => { for (let i = 0; i < p.length; i += 2) { bx0 = Math.min(bx0, p[i]); bx1 = Math.max(bx1, p[i]); by0 = Math.min(by0, p[i + 1]); by1 = Math.max(by1, p[i + 1]); } });
  const bh = Math.max(1, by1 - by0);
  const X = (x: number) => (x + 0.5 - o.ox) / o.k, Y = (y: number) => (y + 0.5 - o.oy) / o.k, gy = (y: number) => (y - by0) / bh;
  /* 平らな面 */
  const flat = (B: Buf, loops: Loop[], z: number, nz: number) => regions(loops).forEach((r) => {
    const id: number[] = [], c = (p: Loop) => { const q: { x: number; y: number }[] = []; for (let i = 0; i < p.length; i += 2) { q.push(new Pt(p[i], p[i + 1])); id.push(B.v(X(p[i]), Y(p[i + 1]), z, 0, 0, nz, (p[i] + 0.5) / w, (p[i + 1] + 0.5) / h, gy(p[i + 1]))); } return q; };
    const a = c(r.o), hs = r.h.map(c);
    tri(a, hs).forEach((t) => B.t(id[t[0]], id[t[1]], id[t[2]]));
  });
  /* 傾いた帯：線 A（外）と線 B（中）の間。法線は、三角形ごとにふちからの向きを調べて決める（とがった角が丸く見えないように） */
  const band = (A: Loop[], C: Loop[], za: number, zc: number, sa: number, sc: number, dir: number) => {
    const R = C.map(rev), set = new Map<Loop, 1>(); R.forEach((p) => set.set(p, 1));
    regions(A.concat(R)).forEach((r) => {
      const q: { x: number; y: number }[] = [], inn: number[] = [], c = (p: Loop) => { const e: { x: number; y: number }[] = []; for (let i = 0; i < p.length; i += 2) { const v = new Pt(p[i], p[i + 1]), j = q.length; e.push(new Pt(v.x + ((j * 37) % 101) * 2e-5, v.y + ((j * 53) % 97) * 2e-5)); /* 一直線に並ぶ点も飛ばされないように、分割のときだけごくわずかにずらす */ q.push(v); inn.push(set.has(p) ? 1 : 0); } return e; };
      const a = c(r.o), hs = r.h.map(c);
      tri(a, hs).forEach((t) => {
        const P = t.map((i) => q[i]), mx = (P[0].x + P[1].x + P[2].x) / 3, my = (P[0].y + P[1].y + P[2].y) / 3;
        const id = t.map((i, j) => {
          const v = P[j], ln = Math.hypot(mx - v.x, my - v.y) || 1, s = Math.min(0.5, 1.2 / ln), x = v.x + (mx - v.x) * s, y = v.y + (my - v.y) * s;
          const gr = slopeAt(f, x, y); let nx = -gr[0], ny = -gr[1]; const nl = Math.hypot(nx, ny) || 1; nx /= Math.max(nl, 0.5); ny /= Math.max(nl, 0.5);
          const sl = inn[i] ? sc : sa, z = inn[i] ? zc : za;
          return V.v(X(v.x), Y(v.y), z, nx * sl, ny * sl, -dir, (v.x + 0.5) / w, (v.y + 0.5) / h, gy(v.y), Math.atan(sl));
        });
        V.t(id[0], id[1], id[2]);
      });
    });
  };
  /* まっすぐな壁。曲がりがゆるいところは法線をなめらかにつなぐ */
  const wall = (B: Buf, loops: Loop[], za: number, zb: number, isSide: boolean) => loops.forEach((p) => {
    const n = p.length / 2, nx = new Float32Array(n), ny = new Float32Array(n), ln = new Float32Array(n);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dy = p[j * 2 + 1] - p[i * 2 + 1], l = Math.hypot(dx, dy) || 1e-9; nx[i] = dy / l; ny[i] = -dx / l; ln[i] = l; }
    let u = 0;
    const vn = (i: number, s: number) => { const q = (s + n) % n, c = nx[i] * nx[q] + ny[i] * ny[q]; if (c <= 0.8) return [nx[i], ny[i]]; const e = s < i ? i : (i + 1) % n, g = slopeAt(f, p[e * 2], p[e * 2 + 1]), l = Math.hypot(g[0], g[1]); return l > 0.6 && -(g[0] * nx[i] + g[1] * ny[i]) / l > 0.8 ? [-g[0] / l, -g[1] / l] : [nx[i] * ln[i] + nx[q] * ln[q], ny[i] * ln[i] + ny[q] * ln[q]]; };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = vn(i, i - 1), b = vn(i, i + 1), x0 = X(p[i * 2]), y0 = Y(p[i * 2 + 1]), x1 = X(p[j * 2]), y1 = Y(p[j * 2 + 1]), u1 = u + ln[i] / bh;
      const v0 = 0, w1 = Math.abs(zb - za) / (bh / o.k);
      const A = B.v(x0, y0, za, a[0], a[1], 0, u, v0, isSide ? 0 : gy(p[i * 2 + 1])), C = B.v(x0, y0, zb, a[0], a[1], 0, u, w1, isSide ? 1 : gy(p[i * 2 + 1]));
      const E = B.v(x1, y1, za, b[0], b[1], 0, u1, v0, isSide ? 0 : gy(p[j * 2 + 1])), G = B.v(x1, y1, zb, b[0], b[1], 0, u1, w1, isSide ? 1 : gy(p[j * 2 + 1]));
      B.t(A, C, E); B.t(E, C, G); u = u1;
    }
  });
  const half = (z: number, dir: number, bev: boolean, cap: Buf) => {
    const q = bev ? pr : [[0, 0] as [number, number]], H = bev && on ? bhF : 0;
    /* 傾き（下がる量 ÷ 寄せる量）。丸・くぼみは、その場所の傾き */
    const bwU = bwP / o.k, slope = (i: number, j: number) => {
      const lin = Math.abs(((q[j][1] - q[i][1]) * H) / (((q[j][0] - q[i][0]) * bwU) || 1e-6));
      return (k: number) => {
        if (o.bevel === 'round') return ((1 - q[k][0]) / Math.max(0.05, 1 - q[k][1])) * (H / bwU);
        if (o.bevel === 'cove') return (q[k][0] / Math.max(0.05, q[k][1])) * (H / bwU);
        return lin;
      };
    };
    for (let i = 0; i + 1 < q.length; i++) {
      const za = z + dir * q[i][1] * H, zb = z + dir * q[i + 1][1] * H;
      if (Math.abs(q[i + 1][0] - q[i][0]) < 1e-9) wall(V, at(q[i][0]), za, zb, false);
      else { const s = slope(i, i + 1); band(at(q[i][0]), at(q[i + 1][0]), za, zb, s(i), s(i + 1), dir); }
    }
    flat(cap, at(q[q.length - 1][0]), z, -dir);
    return z + dir * q[0][1] * H;
  };
  const z1 = o.z0 + D, zf = half(o.z0, 1, true, F), zb = half(z1, -1, two, K);
  if (zb - zf > 1e-4) wall(S, L0, zf, zb, true);
  return { front: F.done(), bevel: V.done(), side: S.done(), back: K.done() };
}
