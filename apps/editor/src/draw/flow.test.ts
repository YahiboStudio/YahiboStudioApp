import { describe, expect, it } from 'vitest';
import { CAMS, camAt, camName, camOf, clock, secOf, spot } from './flow';
import { at, shift } from './geo';
describe('絵コンテのコマの流れ', () => {
  it('秒数：決めていないものは 3 秒。範囲に収める', () => { expect([undefined, '', 0, -1, 'a', null].map(secOf)).toEqual([3, 3, 3, 3, 3, 3]); expect(secOf('2.54')).toBe(2.5); expect(secOf(9999)).toBe(600); });
  it('合計の表示', () => { expect(clock(0)).toBe('0:00'); expect(clock(9.5)).toBe('0:09.5'); expect(clock(60)).toBe('1:00'); expect(clock(59.96)).toBe('1:00'); expect(clock(125)).toBe('2:05'); });
  it('カメラワークの名前は、見本と合う', () => { for (const [, n, c] of CAMS) expect(camName(c)).toBe(n); expect(camName([0, 0, 1000, 0, 0, 1000])).toBe('固定'); expect(camName('x')).toBe(''); });
  it('枠は用紙からはみ出さない。壊れた値は使わない', () => { expect(camOf([900, -50, 500, 0, 0, 5000])).toEqual([500, 0, 500, 0, 0, 1000]); expect(camOf([1, 2])).toBe(null); expect(camOf([0, 0, NaN, 0, 0, 1])).toBe(null); });
  it('動きは開始から終了まで。途中もはみ出さない', () => { for (const [, , c] of CAMS) { expect(camAt(c, 0).map(Math.round)).toEqual(c.slice(0, 3)); expect(camAt(c, 1).map(Math.round)).toEqual(c.slice(3)); for (let t = 0; t <= 1; t += .1) { const [x, y, w] = camAt(c, t); expect(Math.min(x, y)).toBeGreaterThanOrEqual(-1e-6); expect(Math.max(x, y) + w).toBeLessThanOrEqual(1000.001); } } expect(camAt(null, .5)).toEqual([0, 0, 1000]); });
  it('時間から、コマを見つける', () => { const L = [2, 3, 1]; expect(spot(L, 0)).toEqual([0, 0]); expect(spot(L, 2)).toEqual([1, 0]); expect(spot(L, 4.5)[0]).toBe(1); expect(spot(L, 99)).toEqual([2, 1]); });
  it('用紙の大きさを変えても、動かす操作は同じ所に当たる', () => { const s = shift({ t: 'xf', p: [100, 100, 7, 8], m: [2, 0, 0, 2, 5, 5], d: [[10, 20]] }, 30, 40); expect(s.p).toEqual([400, 500, 7, 8]); expect(s.d).toEqual([[310, 420]]); expect(at(s.m as any, 40, 50)).toEqual([25 + 30, 25 + 40]); });
});
