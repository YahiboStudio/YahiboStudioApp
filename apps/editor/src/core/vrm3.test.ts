import { mouthOf, mouthOpen } from './vrm3';
import { describe, expect, it } from 'vitest';
import { blinkAt, exKey, exLabel, exList, licOf, windAt } from './vrm3';

describe('VRM のキャラクター', () => {
  it('表情の鍵は、区切りの記号を含まない', () => {
    ['happy', 'A|b/c::d', "it's (1)*~.!", '笑顔'].forEach((n) => expect(exKey(n)).toMatch(/^ve[A-Za-z0-9%_-]+$/));
    expect(exKey('a.b')).not.toBe(exKey('ab')); expect(exLabel('happy')).toBe('喜び'); expect(exLabel('笑顔')).toBe('笑顔');
  });
  it('表情の並び：決まった名前が先、視線用は出さない', () => expect(exList(['Extra', 'blink', 'lookUp', 'happy', 'aa'])).toEqual(['happy', 'aa', 'blink', 'Extra']));
  it('まばたき：時刻だけで決まり、開いている時間のほうが長い', () => {
    let shut = 0, n = 0; for (let t = 0; t < 60; t += 1 / 30) { const v = blinkAt('c1', t); expect(v).toBe(blinkAt('c1', t)); expect(v >= 0 && v <= 1).toBe(true); if (v > 0.5) shut++; n++; }
    expect(shut / n).toBeGreaterThan(0.01); expect(shut / n).toBeLessThan(0.1);
  });
  it('風：0 ならなし、向き', () => {
    expect(windAt({ start: 0 }, 1)).toBe(null); const a = windAt({ start: 0, vrW: 100 }, 1)!, b = windAt({ start: 0, vrW: 100, vrD: 90 }, 1)!;
    expect(a[0]).toBeGreaterThan(0.2); expect(a[2]).toBeCloseTo(0); expect(b[0]).toBeCloseTo(0); expect(b[2]).toBeCloseTo(a[0]);
    expect(windAt({ start: 3, in: 1, vrW: 50 }, 4)).toEqual(windAt({ start: 2, in: 0, vrW: 50 }, 4));
  });
  it('利用条件：1.0 で書いていないものは、いちばん厳しい意味になる', () => {
    const L = licOf({ metaVersion: '1', name: 'x', authors: ['甲', '乙'], licenseUrl: 'https://vrm.dev/licenses/1.0/' }), g = (k: string) => L.filter((x) => x[0] === k)[0];
    expect(g('作者')[1]).toBe('甲、乙'); expect(g('使用できる人')).toEqual(['使用できる人', '作者だけ', 1]); expect(g('商用利用')[2]).toBe(1); expect(g('クレジット表記')).toEqual(['クレジット表記', '必要', 1]); expect(g('改変')[1]).toBe('禁止');
  });
  it('利用条件：0.x', () => {
    const L = licOf({ metaVersion: '0', title: 'x', author: '甲', allowedUserName: 'Everyone', commercialUssageName: 'Disallow', licenseName: 'CC_BY_NC' });
    expect(L).toContainEqual(['使用できる人', 'だれでも']); expect(L).toContainEqual(['商用利用', '禁止', 1]); expect(L).toContainEqual(['ライセンス', 'CC BY-NC', 1]); expect(licOf(null)).toEqual([]);
  });
});

describe('口の動き', () => {
  it('口を開く表情を選ぶ', () => { expect(mouthOf(['happy', 'aa', 'ih'])).toBe('aa'); expect(mouthOf(['まばたき', 'い', 'あ'])).toBe('あ'); expect(mouthOf(['口_開き', 'x'])).toBe('口_開き'); expect(mouthOf(['まばたき', '笑い'])).toBe(''); });
  it('小さい音では閉じ、大きい声で開く', () => { expect(mouthOpen(0)).toBe(0); expect(mouthOpen(0.1)).toBe(0); expect(mouthOpen(0.5)).toBeGreaterThan(0.4); expect(mouthOpen(2)).toBe(1); });
});
