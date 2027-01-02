import { describe, expect, it } from 'vitest';
import { amounts, ranks, swapChar, wordIndex } from './textAnim';
const V = { ztaS: 0, ztaE: 100, ztaO: 0, ztaF: 'sq', ztaM: 100, ztaL: 0, ztaH: 0, ztaI: 'n', ztaA: 100, ztaR: 'fwd', ztaQ: 1, ztaV: 0, ztaW: 0, ztaZ: 2, ztaC: 0 };
const A = (o: object, n = 4, t = 0) => amounts(n, { ...V, ...o }, t).map((x) => +x.toFixed(3));
describe('テキストアニメーター', () => {
  it('四角：開始を進めると、前から順に 0 になる', () => { expect(A({})).toEqual([1, 1, 1, 1]); expect(A({ ztaS: 37.5 })).toEqual([0, 0.5, 1, 1]); expect(A({ ztaS: 37.5, ztaM: 0 })[2]).toBe(1); expect(A({ ztaS: 100 })).toEqual([0, 0, 0, 0]); });
  it('傾斜：オフセット -100 で全部、100 で何もなし', () => { expect(A({ ztaF: 'up', ztaO: -100 })).toEqual([1, 1, 1, 1]); expect(A({ ztaF: 'up', ztaO: 100 })).toEqual([0, 0, 0, 0]); const m = A({ ztaF: 'up' }); expect(m[0]).toBeLessThan(m[3]); });
  it('開始と終了が逆でも同じ', () => expect(A({ ztaS: 60, ztaE: 20 })).toEqual(A({ ztaS: 20, ztaE: 60 })));
  it('順番', () => { expect(ranks(4, 'rev', 1)).toEqual([3, 2, 1, 0]); expect(ranks(3, 'center', 1)).toEqual([2, 0, 2]); expect(ranks(3, 'edge', 1)).toEqual([0, 2, 0]); expect(ranks(9, 'random', 3).slice().sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]); expect(ranks(1, 'center', 1)).toEqual([0]); });
  it('緩急・動き方は両端を変えない', () => ['n', 'back', 'ela', 'bnc'].forEach((i) => { expect(A({ ztaI: i, ztaL: 80, ztaH: 80 })).toEqual([1, 1, 1, 1]); expect(A({ ztaI: i, ztaS: 100 })).toEqual([0, 0, 0, 0]); }));
  it('行き過ぎて戻る：途中で逆向きになる', () => expect(Math.min(...amounts(40, { ...V, ztaF: 'up', ztaI: 'back' }, 0))).toBeLessThan(-0.05));
  it('くり返しは 1 周で元に戻る', () => expect(A({ ztaF: 'smo', ztaV: 0.5 }, 5, 2)).toEqual(A({ ztaF: 'smo', ztaV: 0.5 }, 5, 0)));
  it('ゆらぎ：まとまり 100 なら全部同じ', () => { const a = A({ ztaW: 100, ztaC: 100 }, 5, 1.3); expect(new Set(a).size).toBe(1); expect(new Set(A({ ztaW: 100 }, 5, 1.3)).size).toBe(5); });
  it('単語・置き換え', () => { expect(wordIndex('ab cd.')).toEqual([0, 0, 0, 1, 1, 1]); expect(swapChar('、', 1, 0, 0)).toBe('、'); expect(swapChar('A', 1, 0, 3)).toMatch(/[A-Z]/); expect(swapChar('字', 1, 0, 3)).toBe(swapChar('字', 1, 0, 3)); });
});
