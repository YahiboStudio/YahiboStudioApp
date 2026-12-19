import { describe, expect, it } from 'vitest';
import { simplify, thinTrack } from './selThin';

describe('選択範囲の追跡：キーフレームを減らす', () => {
  it('まっすぐ動く区間は、両端だけにする', () => {
    const L = Array.from({ length: 31 }, (_, i) => [i / 30, i]);
    expect(simplify(L, 0.5)).toEqual([[0, 0], [1, 30]]);
  });
  it('向きが変わるところは残す', () => {
    const L = Array.from({ length: 41 }, (_, i) => [i / 40, i <= 20 ? i : 40 - i]);
    const S = simplify(L, 0.5);
    expect(S.map((a) => a[1])).toEqual([0, 20, 0]);
  });
  it('細かいほど、キーフレームが多い', () => {
    const pts = Array.from({ length: 81 }, (_, i) => { const t = i / 30; return [t, Math.sin(t * 3) * 20, Math.cos(t * 2) * 10, 30, 30, 0]; });
    const n = (tol: number) => { const r = thinTrack(pts, tol, tol); return r.kf.slX.length + r.kf.slY.length; };
    expect(n(1)).toBeLessThan(n(0.5));
    expect(n(0.5)).toBeLessThan(n(0.2));
    expect(n(1)).toBeLessThan(81);
  });
  it('動かない値（大きさ・回転を追わなかったとき）は、キーフレームにしない', () => {
    const pts = Array.from({ length: 10 }, (_, i) => [i / 30, i, 0, 30, 40, 5]);
    const r = thinTrack(pts, 0.5, 0.5);
    expect(Object.keys(r.kf)).toEqual(['slX']);
    expect(r.still).toEqual({ slY: 0, slW: 30, slH: 40, slR: 5 });
  });
  it('許容のずれより大きくずれない', () => {
    const pts = Array.from({ length: 61 }, (_, i) => { const t = i / 30; return [t, Math.sin(t * 4) * 25, 0, 30, 30, 0]; });
    const kf = thinTrack(pts, 0.5, 0.5).kf.slX;
    pts.forEach((p) => {
      const j = kf.findIndex((k) => k.t >= p[0] - 1e-6);
      if (j <= 0) return;
      const a = kf[j - 1], b = kf[j], v = a.v + (b.v - a.v) * (p[0] - a.t) / (b.t - a.t);
      expect(Math.abs(v - p[1])).toBeLessThanOrEqual(0.5 + 1e-3);
    });
  });
});
