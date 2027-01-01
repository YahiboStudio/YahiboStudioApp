import { describe, expect, it } from 'vitest';
import { dvdRect, menuPages } from './dvdMenu';
const W = { play: '再生', chapters: 'チャプター', prev: '前へ', next: '次へ', top: 'メニュー' };
const ch = (n: number) => Array.from({ length: n }, (_, i) => ({ t: i * 10, name: 'c' + i }));
describe('DVD のメニュー', () => {
  it('チャプターが 1 つなら、1 ページだけ', () => { const p = menuPages('題', ch(1), true, W); expect(p.length).toBe(1); expect(p[0].items.map((i) => i.play)).toEqual([0]); });
  it('6 つずつのページに分け、前後とメニューへ移動できる', () => {
    const p = menuPages('題', ch(14), true, W);
    expect(p.length).toBe(4);
    expect(p[2].items.slice(6).map((i) => i.page)).toEqual([1, 0, 3]);
    expect(p[3].items.length).toBe(4);
    expect(menuPages('題', ch(99), false, W).length).toBeLessThanOrEqual(20);
  });
  it('画面の中に収まり、重ならない。縦は 2 の倍数', () => {
    for (const wide of [true, false]) for (const pal of [true, false]) for (const p of menuPages('題', ch(18), wide, W)) {
      const R = p.items.map((i) => dvdRect(i.box, wide, pal));
      R.forEach(([x, y, w, h], i) => {
        expect([y % 2, h % 2]).toEqual([0, 0]); expect(x >= 36 && x + w <= 684 && y + h <= (pal ? 547 : 456)).toBe(true);
        R.slice(i + 1).forEach(([a, b, c, d]) => expect(x < a + c && a < x + w && y < b + d && b < y + h).toBe(false));
      });
    }
  });
});
