import { describe, expect, it } from 'vitest';
import { ID, about, at, flood, isId, mul, outline, snap } from './geo';
const page = (w: number, h: number, ink: (x: number, y: number) => boolean) => { const d = new Uint8Array(w * h * 4).fill(255); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink(x, y)) d.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3); return d; };
const area = (L: number[][]) => Math.abs(L.reduce((t, p) => { let a = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return t + a / 200; }, 0));
const ring = (x: number, y: number) => { const r = Math.hypot(x - 100, y - 100); return r > 50 && r < 55; };
describe('絵コンテの塗りつぶしと変形', () => {
  it('円の中だけを塗る', () => { const m = flood(page(200, 200, ring), 200, 200, 100, 100)!, a = area(outline(m, 200, 200)); expect(a).toBeGreaterThan(Math.PI * 49 * 49); expect(a).toBeLessThan(Math.PI * 55 * 55); });
  it('円の外を塗ると、中が穴になる', () => { const L = outline(flood(page(200, 200, ring), 200, 200, 5, 5)!, 200, 200); expect(L.length).toBe(2); expect(area(L)).toBeGreaterThan(40000 - Math.PI * 56 * 56); expect(area(L)).toBeLessThan(40000 - Math.PI * 52 * 52); });
  it('線のすき間からもれない', () => { const cut = (x: number, y: number) => ring(x, y) && !(x > 100 && Math.abs(y - 100) < 4), d = page(200, 200, cut); expect(area(outline(flood(d, 200, 200, 100, 100, 0)!, 200, 200))).toBeGreaterThan(20000); const a = area(outline(flood(d, 200, 200, 100, 100, 12)!, 200, 200)); expect(a).toBeLessThan(Math.PI * 56 * 56); expect(a).toBeGreaterThan(Math.PI * 47 * 47); });
  it('すき間を大きくしても、線のすぐ内側まで塗る', () => { const d = page(200, 200, (x, y) => x === 40 || x === 160 || y === 40 || y === 160), a = area(outline(flood(d, 200, 200, 100, 100, 20)!, 200, 200)); expect(a).toBeGreaterThan(119 * 119 - 30); });
  it('狭い所を押しても止まらない。用紙の外は塗らない', () => { const d = page(60, 60, (x) => x === 20 || x === 24); expect(flood(d, 60, 60, 22, 30, 20)).toBeTruthy(); expect(flood(d, 60, 60, -1, 30)).toBe(null); });
  it('角で触れ合う形でも、輪が閉じる', () => { const m = new Uint8Array(400); for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) if ((x < 10) === (y < 10)) m[y * 20 + x] = 1; const L = outline(m, 20, 20); expect(area(L)).toBeGreaterThan(170); expect(area(L)).toBeLessThan(205); });
  it('用紙全体でも速い', () => { const d = page(1280, 720, (x, y) => x % 97 === 0 && y > 20), t = performance.now(); outline(flood(d, 1280, 720, 5, 5, 4)!, 1280, 720); expect(performance.now() - t).toBeLessThan(1500); });
  it('変形', () => { const m = about(10, 10, 2, 2, Math.PI / 2); expect(at(m, 10, 10)[0]).toBeCloseTo(10); expect(at(m, 11, 10)[1]).toBeCloseTo(12); expect(isId(mul(m, about(10, 10, .5, .5, -Math.PI / 2)))).toBe(true); expect(isId(ID)).toBe(true); });
  it('Shift でそろえる', () => { expect(snap('line', 0, 0, 100, 8)[1]).toBeCloseTo(0); expect(snap('rect', 0, 0, 50, -20)).toEqual([50, -50]); });
});
