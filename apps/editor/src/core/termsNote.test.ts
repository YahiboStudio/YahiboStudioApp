import { describe, expect, it } from 'vitest';
import { countKw, KW, pageId, pageKey, splitKey, splitKw } from './termsNote';
describe('規約の言葉とページ', () => {
  it('言葉で分けても、つなげると元の文', () => {
    const t = '商用利用できます。再配布は禁止です。Commercial use OK';
    const L = splitKw(t);
    expect(L.map((x) => x.t).join('')).toBe(t);
    expect(L.filter((x) => x.k >= 0).map((x) => KW[x.k].label)).toEqual(['商用', '再配布', '禁止', '商用']);
    expect(countKw(t)[0]).toBe(2);
    expect(splitKw('')).toEqual([]);
  });
  it('ページの ID は URL で決まり、サイトの ID に戻せる', () => {
    const a = pageId('https://a.jp/faq'), b = pageId('https://a.jp/faq#x'), c = pageId('https://a.jp/faq2');
    expect(a).toBe(b); expect(a).not.toBe(c); expect(a).toMatch(/^[a-z0-9]{12}$/);
    expect(splitKey(pageKey('s12', a))).toEqual({ site: 's12', pid: a });
    expect(splitKey('dova')).toEqual({ site: 'dova', pid: '' });
    const s = new Set<string>(); for (let i = 0; i < 20000; i++) s.add(pageId('https://dova-s.jp/bgm/play' + i + '.html')); expect(s.size).toBe(20000);
  });
});
