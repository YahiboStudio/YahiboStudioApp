import { describe, expect, it } from 'vitest';
import { setKf, valueAt, type KfClip } from './keyframes';

const clip = (e?: string): KfClip =>
  ({ start: 0, in: 0, out: 4, kf: { x: [{ t: 0, v: 0, o: 40, ...(e ? { e } : {}) }, { t: 4, v: 10, i: 30 }] } }) as KfClip;

describe('曲線の途中に足すキーフレーム', () => {
  it('値を変えなければ、動きが変わらない', () => {
    const a = clip(), b = clip();
    setKf(b, 'x', 1.5, valueAt(b, 'x', 1.5));
    expect(b.kf!.x!.length).toBe(3);
    for (let t = 0; t <= 4; t += 0.1) expect(valueAt(b, 'x', t)).toBeCloseTo(valueAt(a, 'x', t), 2);
  });
  it('緩急があっても、通る所の形は同じ（横と縦が同じ割合で分かれる）', () => {
    const c = clip('ease');
    c.kf!.y = [{ t: 0, v: 0, o: 80, e: 'ease' }, { t: 4, v: 20, i: 60 }];
    for (const p of ['x', 'y'] as const) setKf(c, p, 1, valueAt(c, p, 1));
    for (let t = 0; t <= 4; t += 0.25) expect(valueAt(c, 'y', t)).toBeCloseTo(valueAt(c, 'x', t) * 2, 2);
  });
  it('直線のときは、手を付けない', () => {
    const c = { start: 0, in: 0, out: 4, kf: { x: [{ t: 0, v: 0 }, { t: 4, v: 10 }] } } as KfClip;
    setKf(c, 'x', 2, 9);
    expect(c.kf!.x![1]).toEqual({ t: 2, v: 9 });
  });
});
