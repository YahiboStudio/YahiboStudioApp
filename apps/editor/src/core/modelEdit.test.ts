import { describe, expect, it } from 'vitest';
import { drawOrder, editsOf, matHost, setEdits } from './modelEdit';

describe('モデルの材質の変更', () => {
  it('もとと違う値だけを持ち、戻すと消える', () => {
    const m: any = { id: 'a' }, c = matHost(m, 2, { mtN: '髪', mtC: '#AABBCC', mtO: 100, mtH: 0 });
    expect(c.id).toBe('mt:a:2'); expect(c.mtC).toBe('#AABBCC');
    c.mtC = '#112233'; const was = m.mt2; c.mtO = 50;
    expect(m.mt2).toEqual({ mtC: '#112233', mtO: 50 }); expect(was).toEqual({ mtC: '#112233' }); // 前の写しは変えない
    c.mtC = '#aabbcc'; c.mtO = '100'; expect(m).toEqual({ id: 'a' });
    c.mtN = '前髪'; c.mtN = ' '; expect(m).toEqual({ id: 'a' });
    c.mtH = 1; delete c.mtH; expect(m).toEqual({ id: 'a' });
  });
  it('重ねる順番', () => {
    expect(drawOrder({}, 3)).toBe(null);
    expect(drawOrder({ mt0: { mtP: 3 } }, 3)).toEqual([1, 2, 0]);
    expect(drawOrder({ mt2: { mtP: 1 }, mt0: { mtP: 9 } }, 4)).toEqual([2, 1, 3, 0]);
  });
  it('写しから戻す', () => {
    const m: any = { id: 'a', mt0: { mtH: 1 }, mt: 5 }, e = editsOf(m); m.mt1 = { mtO: 5 }; delete m.mt0;
    setEdits(m, e); expect(m).toEqual({ id: 'a', mt0: { mtH: 1 }, mt: 5 }); setEdits(m, null); expect(editsOf(m)).toBe(null); expect(m.mt).toBe(5);
  });
});
