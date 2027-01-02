import { describe, expect, it } from 'vitest';
import { addRemap, clipAt, dropRemap, freezeRemap, hasSpeed, holdSec, mediaAt, rateAt, reverseRemap, speedSegments } from './speed';
import type { SpdClip } from './speed';
const C = (o: Partial<SpdClip> = {}): SpdClip => ({ start: 5, in: 2, out: 6, ...o });
const fit = (c: SpdClip, fps = 30) => {
  const g = speedSegments(c, fps);
  for (let i = 0; i < Math.round((c.out - c.in) * fps); i++) {
    const s = c.in + i / fps,
      q = g.find((x) => s >= x[0] - 1e-6 && s < x[1] - 1e-6)!;
    expect(Math.abs(q[2] + (s - q[0]) * q[3] - mediaAt(c, s))).toBeLessThan(1.05 / fps);
  }
  return g;
};
describe('タイムリマップ', () => {
  it('付けても見え方は変わらず、解除すると元に戻る', () => {
    const c = C({ spd: 50, sa: [2, 2] }), d = C({ kf: { spd: [{ t: 2, v: 100, e: 'ease' }, { t: 5, v: 300 }] } });
    for (const x of [c, d]) {
      const j = JSON.stringify(x), at = [2, 3, 4.3, 5.9].map((s) => mediaAt(x, s));
      addRemap(x);
      [2, 3, 4.3, 5.9].forEach((s, i) => expect(Math.abs(mediaAt(x, s) - at[i])).toBeLessThan(0.02));
      dropRemap(x);
      expect(JSON.stringify(x)).toBe(j);
    }
  });
  it('逆再生・2 回で元どおり・静止', () => {
    const c = C({ kf: { trm: [{ t: 2, v: 0, e: 'in' }, { t: 4, v: 3, e: 'bz:0.2,0.1,0.7,0.4' }, { t: 6, v: 4 }] } }), at = [2, 2.7, 4.5, 6].map((s) => mediaAt(c, s));
    reverseRemap(c);
    [2, 2.7, 4.5, 6].forEach((s, i) => expect(mediaAt(c, 8 - s)).toBeCloseTo(at[i], 2));
    expect(rateAt(c, 3)).toBeLessThan(0);
    expect(Math.min(...fit(c).map((q) => (q[1] - q[0]) * q[3]))).toBeGreaterThan(-0.6);
    reverseRemap(c);
    [2, 2.7, 4.5, 6].forEach((s, i) => expect(mediaAt(c, s)).toBeCloseTo(at[i], 2));
    freezeRemap(c, 3);
    expect(hasSpeed(c)).toBe(true);
    expect(speedSegments(c, 30).length).toBe(1);
    expect(speedSegments(c, 30)[0][3]).toBe(0);
  });
  it('静止をはさんだ動きを、少ない区間でずれなく分ける', () => {
    const c = C({ kf: { trm: [{ t: 2, v: 1 }, { t: 3, v: 2 }, { t: 4, v: 2 }, { t: 6, v: 4 }] } });
    expect(fit(c).length).toBeLessThan(6);
    fit(C({ out: 30, kf: { trm: [{ t: 2, v: 1, e: 'ease' }, { t: 12, v: 20, e: 'n31' }, { t: 28, v: 3 }] } }));
    expect(clipAt(c, 3)).toBeCloseTo(5, 2);
    expect(clipAt(c, 99)).toBeCloseTo(6, 2);
  });
  it('コマ落としの区切り', () => {
    expect(holdSec(1.24, 8)).toBe(1.125);
    expect(holdSec(1.25, 8)).toBe(1.25);
  });
});
