import { describe, expect, it } from 'vitest';
import { LIGHT_MIN, lightName, lightOf, lightable, worth } from './cloudLight';
import { parseCopy } from './cloudUnused';

describe('クラウドの軽い版', () => {
  const cm = { pv: 'od', id: 'A', size: LIGHT_MIN * 2 };
  it('名前から元の素材が分かる', () => { expect(parseCopy(lightName('m_1', 5))).toEqual({ mid: 'm_1', file: '', light: true }); });
  it('大きな動画だけを対象にする', () => {
    expect(lightable({ id: 'm', k: '映像', cm })).toBe(true);
    expect(lightable({ id: 'm', k: '音声', cm })).toBe(false);
    expect(lightable({ id: 'm', k: '映像', cm: { ...cm, size: 10 } })).toBe(false);
    expect(lightable({ id: 'm', k: '映像' })).toBe(false);
  });
  it('手元のファイルが軽い版かを、大きさで確かめる', () => {
    const m = { id: 'm', k: '映像', size: cm.size, cm, clt: cm };
    expect(lightOf(m, 9)).toBe(cm);
    expect(lightOf(m, cm.size)).toBeNull();
    expect(lightOf({ ...m, clt: null }, 9)).toBe(cm);
    /* 別のファイルにつなぎ直した素材は、軽い版ではない */
    expect(lightOf({ ...m, clt: null, size: 9 }, 9)).toBeNull();
    expect(lightOf({ id: 'm', k: '映像', size: 9 }, 9)).toBeNull();
  });
  it('小さくならないものは送らない', () => { expect([worth(6, 10), worth(8, 10), worth(0, 10)]).toEqual([true, false, false]); });
});
