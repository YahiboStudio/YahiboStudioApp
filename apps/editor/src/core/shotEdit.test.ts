import { describe, expect, it } from 'vitest';
import { cleanEd, scrollYs, slices, toBox } from './shotEdit';
describe('規約の画像の編集', () => {
  it('四角は向きによらず、はみ出さない', () => { expect(toBox([0.6, 0.5], [0.2, 1.4])).toEqual([0.2, 0.5, 0.4, 0.5]); expect(toBox([0.2, 0.2], [0.2, 0.2])).toBeNull(); });
  it('ページ全体のスクロール', () => {
    expect(scrollYs(500, 800, 80)).toEqual([0]); expect(scrollYs(800, 800, 80)).toEqual([0]);
    expect(scrollYs(2000, 800, 80)).toEqual([0, 800, 1200]); expect(scrollYs(1600, 800, 80)).toEqual([0, 800]); expect(scrollYs(1e9, 800, 80).length).toBe(80);
  });
  it('空の編集はなし', () => { expect(cleanEd({ b: [], c: [0, 0, 1, 1] })).toBeNull(); expect(cleanEd({ r: [[0, 0, 0.5, 0.5]] })).toEqual({ r: [[0, 0, 0.5, 0.5]] }); });
  it('長い画像を分ける', () => {
    expect(slices(1000, 1500, 1000, 1500)).toEqual([[0, 1500]]);
    const L = slices(1000, 5000, 1000, 1500); expect(L[0]).toEqual([0, 1500]); expect(L[L.length - 1][0] + L[L.length - 1][1]).toBe(5000);
    L.slice(1).forEach((x, i) => expect(x[0]).toBeLessThan(L[i][0] + L[i][1]));
  });
});
