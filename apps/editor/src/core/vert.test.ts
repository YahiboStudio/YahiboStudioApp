import { describe, expect, it } from 'vitest';
import { vertOff, vertUnits } from './vert';
describe('縦書き', () => {
  it('かっこ・のばす音は回し、句読点は右上へ', () => {
    expect(vertUnits('「ラー、」').map((u) => u.k)).toEqual(['rot', 'up', 'rot', 'up', 'rot']);
    expect(vertOff('。')).toEqual([0.6, -0.6]);
    expect(vertOff('あ')).toEqual([0, 0]);
  });
  it('半角は 2 文字まで横に並べ、長いものは回す', () => {
    expect(vertUnits('12月Hello').map((u) => u.t + u.k)).toEqual(['12tcy', '月up', 'Hrot', 'erot', 'lrot', 'lrot', 'orot']);
    expect(vertUnits('12', false).map((u) => u.k)).toEqual(['up', 'up']);
  });
});
