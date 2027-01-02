import { describe, expect, it } from 'vitest';
import { arcSub, boundsOf, ellipseSub, matchPts, offset, polySub, pucker, rectSub, reverse, roundCorners, ruler, subLen, trim, twist, waveSub, wiggle, zigzag } from './pathOps';
import { ptCount } from './maskPath';
const near = (a: number[], b: number[], d = 0.5) => a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(d));
const R = rectSub(200, 100);
describe('図形のパスの加工', () => {
  it('長さと範囲', () => { expect(subLen(R)).toBeCloseTo(600); expect(Math.abs(subLen(ellipseSub(200, 200)) - 628.3)).toBeLessThan(1.5); near(boundsOf([ellipseSub(200, 100)]), [-100, -50, 100, 50]); });
  it('トリミング', () => {
    expect(subLen(trim([R], 0, 0.5, 0, false)[0])).toBeCloseTo(300, 1); expect(trim([R], 0, 1, 0.3, false)[0]).toBe(R); expect(trim([R], 0.5, 0.5, 0, false)).toEqual([]);
    const w = trim([R], 0, 0.5, 0.75, false); expect(w.length).toBe(1); expect(w[0].o).toBe(true); expect(subLen(w[0])).toBeCloseTo(300, 1);
    const two = trim([R, R], 0, 0.5, 0, true); expect(two.length).toBe(1); expect(subLen(two[0])).toBeCloseTo(600, 1); expect(trim([R, R], 0, 0.5, 0, false).length).toBe(2);
    expect(Math.abs(subLen(trim([ellipseSub(200, 200)], 0.1, 0.35, 0, false)[0]) - 157)).toBeLessThan(1);
  });
  it('角を丸くする', () => { const q = roundCorners(R, 20); expect(ptCount(q.p)).toBe(8); expect(Math.abs(subLen(q) - (600 - 160 + 2 * Math.PI * 20))).toBeLessThan(0.5); near(boundsOf([roundCorners(R, 999)]), [-100, -50, 100, 50]); });
  it('オフセット', () => {
    near(boundsOf(offset(R, 10, 'miter')), [-110, -60, 110, 60], 0.01); near(boundsOf(offset(R, -10, 'miter')), [-90, -40, 90, 40], 0.01); expect(offset(R, -60, 'miter')).toEqual([]);
    near(boundsOf(offset(reverse(R), 10, 'round')), [-110, -60, 110, 60], 0.01);
    /* くぼんだ形（星）を縮めても、裏返った輪が残らない */
    const star = polySub(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 45 : 100; return [Math.cos(a) * r, Math.sin(a) * r] as [number, number]; }));
    const s = offset(star, -12, 'miter'); expect(s.length).toBe(1); expect(subLen(s[0])).toBeLessThan(subLen(star)); const o = offset(star, 15, 'round'); expect(o.length).toBe(1); near(boundsOf(o).slice(1, 2), [-115], 0.3);
  });
  it('加工しても、閉じたパスは閉じたまま', () => { expect(ptCount(zigzag(R, 10, 3, false).p)).toBe(24); expect(zigzag(R, 10, 3, true).o).toBe(false); expect(twist([R], 90, 0, 0)[0].o).toBe(false); expect(wiggle([R], 10, 4, 0.2, 1, true)).toEqual(wiggle([R], 10, 4, 0.2, 1, true)); near(boundsOf(pucker([R], 0)), [-100, -50, 100, 50]); expect(boundsOf(pucker([R], -0.5))[2]).toBeCloseTo(150); });
  it('パスの上の位置', () => {
    const r = ruler(R), a = r.at(50); near([a.x, a.y, a.a], [-50, -50, 0], 0.01); near([r.at(-50).x, r.at(-50).y], [-100, 0], 0.01);
    const s = ruler(arcSub(400, 0.5)); expect(Math.abs(s.L - 400)).toBeLessThan(1); expect(s.at(200).a).toBeCloseTo(0, 2); expect(s.at(200).y).toBeLessThan(s.at(0).y); expect(s.at(-10).x).toBeLessThan(s.at(0).x);
    near(boundsOf([waveSub(400, 30, 2)]), [-200, -30, 200, 30], 0.5);
  });
  it('形の点を合わせる', () => { const e = ellipseSub(200, 100).p, [a, b] = matchPts(R.p, reverse({ p: e, o: false }).p); expect(ptCount(a)).toBe(ptCount(b)); const five = polySub([[0, -50], [50, 0], [30, 50], [-30, 50], [-50, 0]]).p; const [c, d] = matchPts(R.p, five); expect(ptCount(c)).toBe(5); expect(ptCount(d)).toBe(5); });
});
