import { describe, expect, it } from 'vitest';
import { addRefs, newRefs, parseCopy, unusedCopies } from './cloudUnused';

describe('使っていないクラウドの素材', () => {
  const now = Date.UTC(2026, 11, 27), old = now - 3 * 86400000;
  const f = (id: string, name: string, size = 1, mt = old) => ({ id, name, size, mt });
  it('名前を読む', () => {
    expect(parseCopy('m1_200_海_1.mp4')).toEqual({ mid: 'm1', file: '海_1.mp4', light: false });
    expect(parseCopy('lt_m1_200.mp4')).toEqual({ mid: 'm1', file: '', light: true });
    expect(parseCopy('メモ.txt')).toBeNull();
  });
  it('参照されていないものだけを返す', () => {
    const r = newRefs();
    addRefs(r, { media: [{ id: 'm1', cm: { id: 'A' } }, { id: 'x_2' }, { id: 'm9', tmf: { id: 'T' } }, null] });
    const L = unusedCopies([f('A', 'zz_1_a.mp4'), f('B', 'm1_9_b.mp4'), f('C', 'x_2_7_c.mp4'), f('D', 'm2_5_d.mp4', 5), f('E', 'lt_m1_9.mp4'), f('F', 'lt_m2_5.mp4', 9),
      f('G', 'm3_1_g.mp4', 1, now - 1000), f('H', 'm4_1_h.mp4', 1, 0), f('I', '知らない.mp4'), f('T', 'm5_1_t.mp4')], r, now);
    expect(L.map((x) => x.id)).toEqual(['F', 'D']);
  });
  it('読めないプロジェクトはエラーにする', () => { expect(() => addRefs(newRefs(), {})).toThrow(); });
});
