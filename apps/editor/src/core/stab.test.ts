import { describe, expect, it } from 'vitest';
import { fixes, grayOf, motion, needZoom, packMoves, pathFrom, stabAt, stabTrack, type Stab } from './stab';
const W = 320, H = 180;
/* 模様のある絵を、x・y（px）ずらし、r だけ回して描く */
const tex = (x: number, y: number) => 128 + 40 * Math.sin(x * 0.11 + Math.sin(y * 0.05) * 2) + 35 * Math.cos(y * 0.13 + x * 0.03) + 25 * Math.sin((x + y) * 0.31) * Math.cos(x * 0.021);
const frame = (dx: number, dy: number, r: number) => { const o = new Uint8ClampedArray(W * H * 4), c = Math.cos(r), s = Math.sin(r); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = x - W / 2 - dx, v = y - H / 2 - dy, k = tex(c * u + s * v + 500, -s * u + c * v + 500), i = (y * W + x) * 4; o[i] = o[i + 1] = o[i + 2] = k; } return grayOf(o, W, H); };
describe('手ぶれ補正', () => {
  it('動きを 0.1px・0.03 度の細かさで出す', () => {
    for (const [dx, dy, r] of [[3.4, -2.2, 0.01], [0, 0, 0], [22, 9, -0.02], [-0.6, 0.3, 0]]) { const m = motion(frame(0, 0, 0), frame(dx, dy, r))!; expect(Math.abs(m[0] * W - dx)).toBeLessThan(0.1); expect(Math.abs(m[1] * W - dy)).toBeLessThan(0.1); expect(Math.abs(m[2] - r)).toBeLessThan(0.0006); }
  });
  it('模様のない絵・別の場面は求めない', () => { const f = grayOf(new Uint8ClampedArray(W * H * 4).fill(90), W, H); expect(motion(f, f)).toBeNull(); });
  const n = 150, sh = (i: number) => [0.008 * Math.sin(i * 1.3) + 0.002 * i, 0.006 * Math.cos(i * 1.7), 0.006 * Math.sin(i * 0.9)], mv = Array.from({ length: n }, (_, i) => { const a = sh(i), b = sh(i + 1); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as [number, number, number]; });
  const st: Stab = { v: 1, a: 2, fps: 30, ar: 16 / 9, d: packMoves(mv) };
  it('保存しても、ずれがたまらない', () => { const p = pathFrom(st.d); expect(p[0].length).toBe(n + 1); expect(Math.abs(p[0][n] - (sh(n)[0] - sh(0)[0]))).toBeLessThan(1e-4); });
  it('細かい揺れは消え、ゆっくりした動き（パン）は残る。端は見えない', () => {
    const p = pathFrom(st.d), F = fixes(st); let j0 = 0, j1 = 0;
    for (let i = 20; i < n - 20; i++) { const a = p[0][i + 1] - 2 * p[0][i] + p[0][i - 1], q = (k: number) => p[0][k] + F.x[k]; j0 += a * a; j1 += (q(i + 1) - 2 * q(i) + q(i - 1)) ** 2; expect(Math.abs(q(i + 1) - q(i) - 0.002)).toBeLessThan(0.0006); expect(needZoom(F.x[i], F.y[i], F.r[i], st.ar)).toBeLessThanOrEqual(F.z + 1e-9); }
    expect(j1).toBeLessThan(j0 * 0.001); expect(F.z).toBeGreaterThan(1); expect(F.z).toBeLessThan(1.1);
  });
  it('拡大の上限を守る', () => { const F = fixes({ ...st, z: 2, fix: 1 }); expect(F.z).toBeLessThanOrEqual(1.02 + 1e-9); for (let i = 0; i <= n; i++) expect(needZoom(F.x[i], F.y[i], F.r[i], st.ar)).toBeLessThanOrEqual(F.z + 1e-6); });
  it('時刻から補正を出す（範囲の外は端の値）', () => { const F = fixes(st); expect(stabAt({ ...st, q: 30 }, 2 + 10.5 / 30)[0]).toBeCloseTo(F.x[10], 9); expect(stabAt(st, 0)[0]).toBe(F.x[0]); expect(stabAt(st, 99)[0]).toBe(F.x[n]); });
  it('書き出しに渡す形', () => { const t = stabTrack(st, 3, 4, (m) => m / 2); expect(t.t0).toBeCloseTo(1.5); expect(t.dt).toBeCloseTo(1 / 60); expect(t.v.length).toBe(31); });
});
