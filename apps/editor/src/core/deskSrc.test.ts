import { describe, expect, it } from 'vitest';
import { deskDel, deskDirOf, deskPut, deskSd, mergeSame, parseDesk } from './deskSrc';

describe('deskSrc', () => {
  it('壊れた表は空にする', () => {
    expect(parseDesk('x')).toEqual({});
    expect(parseDesk('{"/a":{"src":"zz:1"},"/b":{"src":"gd:1","sd":true}}')).toEqual({ '/b': { src: 'gd:1', sd: true } });
  });
  it('元を記し、同じ元のほかのフォルダーの記録は除く', () => {
    let m = deskPut({}, '/a', 'gd:1', '3');
    m = deskSd(m, '/a', true);
    expect(m['/a']).toEqual({ src: 'gd:1', sv: '3', sd: true });
    m = deskPut(m, '/b', 'gd:1', '4');
    expect(m).toEqual({ '/b': { src: 'gd:1', sv: '4', sd: false } });
    expect(deskDirOf(m, 'gd:1')).toBe('/b');
    expect(deskDel(m, '/b')).toEqual({});
    expect(deskSd({}, '/x', true)).toEqual({});
  });
  it('写しとクラウドの同じファイルは 1 件にする', () => {
    const r = mergeSame([
      { src: 'gd:1', at: 5, local: true, where: 'Google ドライブ', th: 'a' }, { at: 1, local: true, where: 'この PC' },
      { src: 'gd:1', at: 9, where: 'Google ドライブ', by: '田中' }, { src: 'gd:1', at: 8, team: true, where: 'チームで共有' }, { src: 'gd:2', at: 2, where: 'Google ドライブ' }]);
    expect(r).toHaveLength(3);
    expect(r[0]).toMatchObject({ at: 9, local: true, where: 'チームで共有', by: '田中', th: 'a' });
    expect(r[1].where).toBe('この PC');
  });
});
