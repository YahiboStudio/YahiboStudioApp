import { describe, expect, it } from 'vitest';
import { aligned, at, blurMask, bounds, ellipsePath, inside, mapPath, mixMask, nearest, padTo, ptCount, rectPath, removePts, smooth, splitAt, startsFull, thinPaths, trackPath } from './maskPath';
import { setKf, valueAt } from './keyframes';
const R = rectPath(-20, -10, 20, 10), E = ellipsePath(-20, -10, 20, 10);
describe('パスマスク', () => {
  it('点を足しても形は変わらない', () => {
    const s = splitAt(E, 1, 0.3); expect(ptCount(s)).toBe(5);
    for (let k = 0; k <= 10; k++) { const a = at(E, 1, 0.3 * k / 10), b = at(s, 1, k / 10); expect(a[0]).toBeCloseTo(b[0], 6); expect(a[1]).toBeCloseTo(b[1], 6); }
    const c = at(E, 3, 0.5), d = at(splitAt(E, 3, 0.5), 4, 0); expect(c[0]).toBeCloseTo(d[0], 6);
    expect(bounds(padTo(R, 11))).toEqual([-20, -10, 20, 10]); expect(ptCount(padTo(R, 11))).toBe(11);
  });
  it('範囲・内側・近い辺', () => {
    const b = bounds(E); expect(b[0]).toBeCloseTo(-20, 1); expect(b[3]).toBeCloseTo(10, 1);
    expect(inside(E, 0, 0)).toBe(true); expect(inside(E, 19, 9)).toBe(false); expect(inside(R, 19, 9)).toBe(true);
    const n = nearest(R, 5, -12, 10, 5); expect(n.i).toBe(0); expect(n.t).toBeCloseTo(0.625, 2); expect(n.d).toBeCloseTo(10, 2);
    expect(ptCount(removePts(R, [1]))).toBe(3);
  });
  it('滑らかにすると手が一直線になる', () => { const s = smooth(R, 0, 16, 9); expect(aligned(s, 0, 16, 9)).toBe(true); expect(aligned(R, 0)).toBe(false); });
  it('形のキーフレームは点ごとに混ざる', () => {
    const c: any = { start: 0, in: 0, out: 4 }; setKf(c, 'pmP' as any, 0, R); setKf(c, 'pmP' as any, 2, mapPath(R, (x, y) => [x + 10, y]));
    expect((valueAt(c, 'pmP' as any, 1) as any)[0]).toBeCloseTo(-15, 6);
  });
  it('追跡：位置・倍率・回転', () => {
    const p = trackPath(R, [0.5, 0.5], 16 / 9, [0, 0.6, 0.5, 2, 0], true); expect(p[0]).toBeCloseTo(-30, 6); expect(p[1]).toBeCloseTo(-20, 6);
    const q = trackPath(R, [0.5, 0.5], 1, [0, 0.5, 0.5, 1, 90], true); expect(q[0]).toBeCloseTo(10, 6); expect(q[1]).toBeCloseTo(-20, 6);
    expect(trackPath(R, [0.5, 0.5], 1, [0, 0.5, 0.5, 2, 90], false)[0]).toBeCloseTo(-20, 6);
    const L = [0, 1, 2, 3, 4].map((t) => ({ t, v: 0, q: mapPath(R, (x, y) => [x + (t < 3 ? t : 2), y]) })); expect(thinPaths(L, 0.1).map((k) => k.t)).toEqual([0, 2, 4]);
  });
  it('重ね方', () => { expect(mixMask('add', 0.5, 0.5)).toBe(0.75); expect(mixMask('sub', 1, 0.25)).toBe(0.75); expect(mixMask('dif', 1, 1)).toBe(0); expect(startsFull('sub')).toBe(true); expect(startsFull('add')).toBe(false); });
  it('ぼかしは全体の量と左右の対称を保つ', () => {
    const a = new Float32Array(61 * 41); a[20 * 61 + 30] = 100; const b = blurMask(a, 61, 41, 4, 2); let s = 0, vx = 0; b.forEach((v, i) => { s += v; vx += v * ((i % 61) - 30) ** 2; });
    expect(s).toBeCloseTo(100, 1); expect(Math.sqrt(vx / s)).toBeCloseTo(4, 0); expect(b[20 * 61 + 25]).toBeCloseTo(b[20 * 61 + 35], 4); expect(a[20 * 61 + 30]).toBe(100);
  });
});
