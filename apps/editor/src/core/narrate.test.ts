import { describe, expect, it } from 'vitest';
import { narAt, narRows, readLen, spoken } from './narrate';
const R = [{ id: 'a', time: '0:00', type: 'ナレーション', body: 'あいうえお' }, { id: 't', time: '0:04', type: 'テロップ', body: '題' }, { id: 'b', type: 'ナレーション', body: 'かきくけこ' }, { id: 'x', type: 'ナレーション', body: '消', deleted: true }, { id: 'c', time: '0:20', type: 'ナレーション', body: 'さし' }, { id: 'e', type: 'ナレーション', body: ' ' }];
describe('ナレーションの行', () => {
  const L = narRows(R, (r) => r.type === 'ナレーション');
  it('使える秒数は、次の行の時間まで。分からなければ読む速さから', () => { expect(L.map((x) => [x.id, x.at, x.len, x.hard])).toEqual([['a', 0, 4, true], ['b', null, 1, false], ['c', 20, 1, false]]); });
  it('置く位置', () => { expect(narAt(L, 0, () => null)).toBe(0); expect(narAt(L, 1, () => null)).toBe(4); expect(narAt(L, 1, (id) => (id === 'a' ? 3 : null))).toBe(3.5); expect(narAt(L, 2, () => 9)).toBe(20); });
  it('ト書きと空白は数えない', () => { expect(spoken('（静かに）朝、 はい。')).toBe('朝、はい。'); expect(readLen('あ'.repeat(300))).toBe(60); });
});
