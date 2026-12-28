import { describe, expect, it } from 'vitest';
import { units, words, inOrder, apply, area, chain, clone, curveOf, group, hitCurve, seqOf, within, ends, fitTo, hit, ink, inside, okBoard, shape, shapeP, wrap, type Item, type Items, rebased } from './model';

const st = { c: '#000', s: 4, o: 1 }, W = (s: string) => [...s].reduce((n, c) => n + (c.charCodeAt(0) < 256 ? 5 : 10), 0);
describe('ボード', () => {
  it('線の向きを保つ', () => { const l = { ...shape('arrow', 100, 80, 20, 10, st), z: 1 }; expect(ends(l)).toEqual([100, 80, 20, 10]); expect(shapeP(l).slice(0, 2)).toEqual([800, 700]); });
  it('当たり判定：四角は線の上だけ、付箋は中も', () => {
    const r = { ...shape('rect', 0, 0, 100, 100, st), z: 1 }; expect(hit(r, 50, 50, 5)).toBe(false); expect(hit(r, 1, 50, 5)).toBe(true);
    expect(hit({ k: 'note', t: '', x: 0, y: 0, w: 100, h: 100, z: 1 }, 50, 50, 0)).toBe(true);
  });
  it('手描きの線は、負の位置でも元の場所に戻る', () => {
    const p = [-500, -300, 255, 0, -400, -300, 255, 0, -300, -200, 255, 0], i = ink({ t: 'pencil', p, ...st })!;
    expect(i.p![0] / 10 + i.x).toBeCloseTo(-50); expect(i.x).toBeLessThan(-50); expect(i.g!.every((v) => v >= 0 && v < 96)).toBe(true);
    expect(hit({ ...i, z: 1 }, -40, -30, 1)).toBe(true); expect(hit({ ...i, z: 1 }, -40, 0, 1)).toBe(false);
  });
  it('大きさを変えると、文字も同じ比で変わる', () => { const t: Item = { k: 'text', t: 'a', x: 10, y: 10, w: 20, h: 10, z: 1, ...st, s: 10 }, u = fitTo(t, [0, 0, 100, 100], [0, 0, 200, 200]); expect([u.x, u.w, u.s]).toEqual([20, 40, 20]); });
  it('折り返し', () => {
    expect(wrap('あいうえお', 30, W).map((x) => x.t)).toEqual(['あいう', 'えお']);
    expect(wrap('あいう。え', 30, W).map((x) => x.t)).toEqual(['あいう。', 'え']);
    expect(wrap('abc defgh', 30, W).map((x) => x.t)).toEqual(['abc ', 'defgh']);
    expect(wrap('abcdefghij', 25, W).map((x) => x.t)).toEqual(['abcde', 'fghij']);
    expect(wrap('題\n\n文', 30, W).map((x) => [x.t, x.b])).toEqual([['題', true], ['', false], ['文', false]]);
  });
  it('壊れたものだけを取り除き、知らない種類は残す', () => {
    const o = okBoard({ v: 1, items: { aaaa: { k: 'note', t: 'x', x: 0, y: 0, w: 1, h: 1, z: 1 }, bbbb: { k: 'ink', x: 0, y: 0, w: 1, h: 1, z: 1 }, cccc: { k: 'future', x: 0, y: 0, w: 1, h: 1, z: 1 }, dddd: { k: 'note', t: 'x', x: NaN, y: 0, w: 1, h: 1, z: 1 } } })!;
    expect(Object.keys(o.items)).toEqual(['aaaa', 'cccc']); expect(okBoard({ v: 2, items: {} })).toBe(null); expect(okBoard([])).toBe(null);
  });
  it('元に戻す', () => { const a: Item = { k: 'note', t: 'a', x: 0, y: 0, w: 1, h: 1, z: 1 }, L: Items = {}; apply(L, [['x', null, a]]); expect(L.x).toBe(a); apply(L, [['x', null, a]], true); expect(L.x).toBeUndefined(); });
  it('変換する文と順番', () => {
    const c = (k: any, t: any, x: number, y: number, o = {}): Item => ({ k, t, x, y, w: 100, h: 60, z: 1, ...o });
    const I: Items = { aaaa: c('note', '題\n\n内容\n続き', 0, 0, { q: 2 }), bbbb: c('note', '', 0, 100), iiii: { ...c('img', undefined, 300, 0, { q: 1 }), f: 'gaaaaaaaa.jpg' }, tttt: c('text', '外観', 310, 10, { z: 5, w: 40, h: 20 }), ffff: c('frame', '導入', -10, -10, { z: 0, w: 120, h: 200 }) };
    expect(words(I, 'aaaa')).toEqual({ t: '題', x: '内容\n続き' }); expect(words(I, 'bbbb')).toEqual({ t: '', x: '' }); expect(words(I, 'iiii')).toEqual({ t: '外観', x: '' }); expect(words(I, 'ffff').t).toBe('導入'); expect(words(I, 'ffff').x).toContain('内容');
    expect(units(I, ['iiii', 'tttt', 'aaaa', 'ffff'])).toEqual(['iiii', 'aaaa']); expect(units(I, ['ffff'])).toEqual(['ffff']); expect(units(I, ['tttt'])).toEqual(['tttt']);
    expect(inOrder(I, ['bbbb', 'aaaa', 'iiii'])).toEqual(['iiii', 'aaaa', 'bbbb']);
    expect(okBoard({ v: 1, items: I, to: { aaaa: { s: 'scn_1', z: 3 }, zzzz: { r: 'x' }, bbbb: { c: 5 } } })!.to).toEqual({ aaaa: { s: 'scn_1' } }); expect(okBoard({ v: 1, items: I })).not.toHaveProperty('to');
  });
  it('つなぐ線・枠・順番', () => {
    const c = (x: number, y: number, o = {}): Item => ({ k: 'note', t: '', x, y, w: 100, h: 60, z: 1, ...o }), l = (a: string, b: string): Item => ({ k: 'link', a, b, x: 0, y: 0, w: 0, h: 0, z: 0 });
    expect(curveOf(c(0, 0), c(200, 0))).toEqual([100, 30, 150, 30, 150, 30, 200, 30]); expect(curveOf(c(0, 200), c(0, 0)).slice(0, 2)).toEqual([50, 200]); expect(hitCurve(curveOf(c(0, 0), c(200, 0)), 150, 33, 5)).toBe(true);
    const I: Items = { aaaa: c(0, 0), bbbb: c(200, 0), cccc: c(400, 0), dddd: c(200, 100), l1xx: l('bbbb', 'cccc'), l2xx: l('aaaa', 'bbbb'), l3xx: l('aaaa', 'dddd') };
    expect(chain(I)).toEqual(['aaaa', 'bbbb', 'cccc', 'dddd']); I.l4xx = l('cccc', 'aaaa'); expect(chain(I)).toHaveLength(4);
    const f: Item = { k: 'frame', t: '枠', x: 190, y: -10, w: 120, h: 300, z: 0 }; I.ffff = f; expect(within(I, f, 'ffff')).toEqual(['bbbb', 'dddd']); expect(group(I, 'ffff')).toHaveLength(3); expect(hit(f, 250, 200, 5)).toBe(false); expect(hit(f, 200, -20, 0)).toBe(true);
    let n = 0; const o = clone({ ...I, aaaa: c(0, 0, { q: 1 }) }, ['aaaa', 'bbbb'], () => 'new' + n++, 10, 10, 5); expect(Object.keys(o)).toEqual(['new0', 'new1', 'new2']); expect(o.new2.a).toBe('new0'); expect(o.new0.q).toBeUndefined();
    expect(seqOf({ aaaa: c(0, 0, { q: 2 }), bbbb: c(0, 0, { q: 1 }), cccc: c(0, 0) })).toEqual(['bbbb', 'aaaa']);
    expect(Object.keys(okBoard({ v: 1, items: { aaaa: c(0, 0), l1xx: l('aaaa', 'zzzz'), iiii: { ...c(0, 0), k: 'img', f: '../x' } } })!.items)).toEqual(['aaaa']);
  });
  it('囲んだ範囲と、描く範囲', () => { expect(inside([[0, 0], [10, 0], [10, 10], [0, 10]], 5, 5)).toBe(true); expect(inside([[0, 0], [10, 0], [10, 10]], 1, 9)).toBe(false); expect(area({ ...shape('arrow', 0, 0, 10, 10, st), z: 1 })[0]).toBeLessThan(-14); });
});
it('元に戻す：ほかのメンバーが変えた欄は残し、自分が変えた欄だけを戻す', () => {
  const a = { k: 'note', t: 'あ', x: 0, y: 0, w: 200, h: 120, z: 1, c: 'y' }, b = { ...a, x: 50 }, P: any = [['aaaa', a, b]];
  expect(rebased({ aaaa: b }, P, true)).toEqual([['aaaa', b, a]]); // 誰も変えていない
  const c = { ...b, c: 'g' }; expect(rebased({ aaaa: c }, P, true)[0][2]).toEqual({ ...a, c: 'g' }); // 色を変えられた
  expect(rebased({}, P, true)).toEqual([]); // 削除された：戻さない
  expect(rebased({ aaaa: c }, [['aaaa', null, a]] as any, true)[0][2]).toBeNull(); // 自分が置いたもの
  expect(rebased({}, [['aaaa', a, null]] as any, true)[0][2]).toEqual(a); // 自分が削除したもの
});
