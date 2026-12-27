import { describe, expect, it } from 'vitest';
import { bounds, bySpeed, curve, firstOf, hasInk, newDoc, okDoc, pencilWidth, penWidth, realPressure, smooth, type Stroke } from './stroke';

const pen = (p: number[]): Stroke => ({ t: 'pen', c: '#000000', s: 6, o: 1, p });
describe('絵コンテを描く計算', () => {
  it('筆圧の感度は、やわらかいほど弱い力で太くなる', () => { expect(curve(.3, 1)).toBeGreaterThan(curve(.3, 3)); expect(curve(.3, 5)).toBeLessThan(.3); expect(curve(1, 5)).toBe(1); expect(curve(-1, 3)).toBe(0); });
  it('筆圧の届かないペンを見分ける', () => { expect([0, .5, 1].some(realPressure)).toBe(false); expect(realPressure(.31)).toBe(true); });
  it('速いと細くなる', () => { let a = .7, b = .7; for (let i = 0; i < 20; i++) { a = bySpeed(.1, a); b = bySpeed(4, b); } expect(a).toBeGreaterThan(b); expect(b).toBeGreaterThan(.3); });
  it('太さは筆圧と傾きで変わる', () => { expect(penWidth(10, 1)).toBe(10); expect(penWidth(10, 0)).toBeLessThan(2); expect(pencilWidth(4, .5, 70)).toBeGreaterThan(pencilWidth(4, .5, 0) * 2); });
  it('曲線は両端の点を通り、間を埋める', () => { const q = smooth([0, 0, 255, 0, 1000, 0, 0, 0]); expect(q[0]).toEqual([0, 0, 1, 0]); expect(q[q.length - 1].map(Math.round)).toEqual([100, 0, 0, 0]); expect(q.length).toBeGreaterThan(30); expect(smooth([50, 60, 255, 0])).toEqual([[5, 6, 1, 0]]); expect(smooth([])).toEqual([]); });
  it('範囲は太さを含む', () => { expect(bounds([[10, 10, 1, 0]], () => 8)).toEqual([5, 5, 15, 15]); });
  it('すべて消したあとは、線がない', () => { const d = newDoc(); d.L[0].s.push(pen([0, 0, 9, 0])); expect(hasInk(d)).toBe(true); d.L[0].s.push({ t: 'clr' }); expect(hasInk(d)).toBe(false); expect(firstOf(d.L[0].s)).toBe(2); });
  it('壊れたデータは使わない', () => { expect(okDoc(newDoc(1280, 720, 'data:image/jpeg;base64,AA'))).toBeTruthy(); for (const x of [null, {}, { ...newDoc(), w: 1e9 }, { ...newDoc(), bg: 'https://x.test/a.png' }, { ...newDoc(), L: [{ s: [pen([1, 2, 3])] }] }, { ...newDoc(), L: [{ s: [pen([1, 2, NaN, 0])] }] }]) expect(okDoc(x)).toBeNull(); });
});
