import { expect, test } from 'vitest';
import { RamCache, hash, ramLimit } from './ramCache';
test('内容が変わったコマだけ使えなくなり、元に戻すとまた使える', () => {
  const r = new RamCache(1000); for (let f = 0; f < 6; f++) r.put(f, 'k' + f, f, 10, [0, 6]);
  expect(r.spans()).toEqual([[0, 6]]); r.check((f) => (f === 2 || f === 3 ? 'x' : 'k' + f)); expect(r.spans()).toEqual([[0, 2], [4, 6]]); expect(r.get(2)).toBe(null);
  r.check((f) => 'k' + f); expect(r.spans()).toEqual([[0, 6]]);
});
test('上限を超えたら、範囲の外から空け、空けられなければ入れない', () => {
  const gone: unknown[] = [], r = new RamCache(30, (i) => gone.push(i));
  for (const f of [100, 0, 1]) expect(r.put(f, 'k', f, 10, [0, 10])).toBe(true);
  expect(r.put(2, 'k', 2, 10, [0, 10])).toBe(true); expect(gone).toEqual([100]); expect(r.put(3, 'k', 3, 10, [0, 10])).toBe(false); expect(r.px).toBe(30); r.clear(); expect(r.px).toBe(0);
});
test('鍵と上限', () => { expect(hash('a')).not.toBe(hash('b')); expect(hash('あ')).toBe(hash('あ')); expect(ramLimit(2, false)).toBeLessThan(ramLimit(8, false)); });
