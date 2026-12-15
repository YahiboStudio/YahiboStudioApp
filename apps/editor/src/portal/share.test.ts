import { describe, expect, it } from 'vitest';
import { fromTeam, mergeShares, shareKey, shareMeta, type EdShare } from './share';

const base: EdShare = { pj: 'p1', pjName: '番組', prov: 'gd', fid: 'F', name: 'A.matsuko', ownerName: '花子', mine: false, editor: '', editorName: '', saved: 0, at: 1 };
describe('チームで共有の説明', () => {
  it('編集中の人・持ち主', () => {
    expect(shareMeta(base)).toBe('番組・花子 のファイル');
    expect(shareMeta({ ...base, mine: true })).toBe('番組・自分のファイル');
    expect(shareMeta({ ...base, editor: 'ya_1', editorName: '太郎' })).toBe('番組・太郎 が編集中');
    expect(shareMeta({ ...base, pjName: '', editor: 'ya_1' })).toBe('チーム・メンバー が編集中');
  });
});
describe('チームの保存先', () => {
  const t = { pj: 'pjab', pjName: '学校の班', fid: 'F1', name: 'B.matsuko', mt: 5, lock: null };
  it('一覧の形・説明・鍵', () => {
    const e = fromTeam(t);
    expect(e.prov).toBe('tm');
    expect(shareMeta(e)).toBe('学校の班・チームの保存先');
    expect(shareMeta(fromTeam({ ...t, lock: { user: '次郎', host: 'ブラウザ' } }))).toBe('学校の班・次郎 が編集中');
    expect(shareKey(e)).toBe('tm:pjab.F1');
    expect(shareKey(base)).toBe('gd:F');
    expect(mergeShares([base], [t]).map((x) => x.prov)).toEqual(['tm', 'gd']);
    expect(mergeShares([base], undefined)).toHaveLength(1);
  });
});
