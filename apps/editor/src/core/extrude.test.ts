// @ts-expect-error three.js には型の定義が付いていない
import { ShapeUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { area, buildSolid, contours, field, profile, regions, type Bevel, type Part } from './extrude';

const tri = (a: any, h: any) => ShapeUtils.triangulateShape(a, h);
const W = 80, H = 60;
/** 四角い輪（外 10〜70 × 10〜50、穴 30〜50 × 20〜40） */
const img = (() => {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 10; y < 50; y++) for (let x = 10; x < 70; x++) if (!(x >= 30 && x < 50 && y >= 20 && y < 40)) d[(y * W + x) * 4 + 3] = 255;
  return d;
})();
const f = field(img, W, H);
const opt = (bevel: Bevel, o = {}) => ({ ox: 40, oy: 30, k: 1, depth: 20, z0: -10, bevel, bw: 4, bh: 4, seg: 6, backBevel: false, ...o });
/** 三角形の面積の合計を Z に投影したもの・閉じているか・法線の向き */
function check(parts: Part[]) {
  let vol = 0; const E = new Map<string, number>(); let bad = 0;
  const key = (p: Part, i: number) => [0, 1, 2].map((k) => Math.round(p.pos[i * 3 + k] * 200)).join();
  for (const p of parts) for (let i = 0; i < p.idx.length; i += 3) {
    const [a, b, c] = [p.idx[i], p.idx[i + 1], p.idx[i + 2]], v = (n: number) => [p.pos[n * 3], p.pos[n * 3 + 1], p.pos[n * 3 + 2]];
    const [A, B, C] = [v(a), v(b), v(c)];
    vol += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
    const ks = [key(p, a), key(p, b), key(p, c)];
    for (let j = 0; j < 3; j++) { const s = ks[j], t = ks[(j + 1) % 3]; if (s === t) continue; E.set(s + '|' + t, (E.get(s + '|' + t) || 0) + 1); }
    for (const n of [a, b, c]) if (Math.abs(Math.hypot(p.nor[n * 3], p.nor[n * 3 + 1], p.nor[n * 3 + 2]) - 1) > 1e-3) bad++;
  }
  let open = 0;
  E.forEach((n, k) => { const [s, t] = k.split('|'); if ((E.get(t + '|' + s) || 0) !== n) open++; });
  return { vol, open, bad };
}

describe('立体化', () => {
  it('ふちからの距離と、内側へ寄せた線', () => {
    expect(f.d[30 * W + 20]).toBeGreaterThan(9);
    const L = contours(f.a, W, H, 0.5);
    expect(L.length).toBe(2);
    expect(L.reduce((s, p) => s + area(p), 0)).toBeCloseTo(60 * 40 - 20 * 20, -1.3);
    const R = regions(L);
    expect(R.length).toBe(1);
    expect(R[0].h.length).toBe(1);
    const M = contours(f.d, W, H, 4);
    expect(M.reduce((s, p) => s + area(p), 0)).toBeCloseTo(53 * 33 - 27 * 27 + 0.86 * 3.5 * 3.5, -1.5) /* くっきりした絵では、距離が 0.5 画素大きく出る */;
  });
  it('角の形は、ふちで一番下がり、中で 0 になる', () => {
    for (const k of ['cham', 'round', 'step', 'cove'] as Bevel[]) {
      const p = profile(k, 6);
      expect(p[0][0]).toBeCloseTo(0); expect(p[0][1]).toBeCloseTo(1);
      expect(p[p.length - 1][0]).toBeCloseTo(1); expect(p[p.length - 1][1]).toBeCloseTo(0);
    }
  });
  for (const k of ['none', 'cham', 'round', 'step', 'cove'] as Bevel[])
    for (const back of [false, true])
      it(`すき間がなく、表が外を向く（${k}${back ? '・背面も' : ''}）`, () => {
        const s = buildSolid(f, opt(k, { backBevel: back }), tri), r = check([s.front, s.bevel, s.side, s.back]);
        expect(r.open).toBe(0);
        expect(r.bad).toBe(0);
        expect(r.vol).toBeGreaterThan(2000 * 20 * 0.75);
        expect(r.vol).toBeLessThan(2000 * 20 * 1.01);
        if (k === 'none') expect(s.bevel.idx.length).toBe(0);
      });
  it('幅より細い線でも、角の幅を大きくしても崩れない', () => {
    const s = buildSolid(f, opt('round', { bw: 30, bh: 10 }), tri), r = check([s.front, s.bevel, s.side, s.back]);
    expect(r.open).toBe(0);
    expect(s.front.idx.length).toBe(0);
  });
  it('何もない絵では、空になる', () => {
    const s = buildSolid(field(new Uint8ClampedArray(W * H * 4), W, H), opt('cham'), tri);
    expect(s.front.idx.length + s.side.idx.length + s.back.idx.length).toBe(0);
  });
});
