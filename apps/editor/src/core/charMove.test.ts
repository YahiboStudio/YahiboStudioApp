import { describe, expect, it } from 'vitest';
import { CHAR_MOVES, charClear, charMove, charMoveOf } from './cam3';

describe('文字ごとの 3D の動きの見分け', () => {
  const mk = (): any => ({ type: 'title', label: 'てすと', start: 0, in: 0, out: 4, ch3: 1, d3: 1 });
  it('付けたプリセットが分かる（長さを変えても同じ）', () => {
    for (const [id] of CHAR_MOVES) {
      const c = mk(); charMove(c, id); expect(charMoveOf(c)).toBe(id);
      c.out = 3; expect(charMoveOf(c)).toBe(id);
    }
  });
  it('手で変えたもの・なし', () => {
    const c = mk(); expect(charMoveOf(c)).toBe('x');
    charMove(c, 'rise'); c.kf.chA[0].v = -45; expect(charMoveOf(c)).toBe('x');
    c.d3 = 0; expect(charMoveOf(c)).toBe('');
    c.d3 = 1; charClear(c); expect(charMoveOf(c)).toBe(''); expect(c.kf?.chA).toBeUndefined();
  });
});
