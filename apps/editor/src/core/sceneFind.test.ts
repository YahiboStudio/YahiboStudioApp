import { describe, expect, it } from 'vitest';
import { findWords, nameScore, pickCands, rowNeeds } from './sceneFind';
describe('台本から素材を探す', () => {
  it('中身を表さない言葉は除く', () => {
    expect(findWords('校門の全景、歩いている生徒')).toEqual(['校門', '歩', '生徒']);
    expect(findWords('BGM フェードイン')).toEqual([]);
  });
  it('行から素材を取り出す', () => {
    const L = rowNeeds({ id: 'r', video: '海の写真', music: 'BGM 明るいピアノ\nSE：ドアの開く音、雨音' });
    expect(L.map((x) => x.kind)).toEqual(['image', 'music', 'se', 'se']);
    expect(rowNeeds({ id: 'r', video: 'x', deleted: true })).toEqual([]);
    expect(rowNeeds({ id: 'r', video: '校歌', type: 'テロップ' })).toEqual([]);
  });
  it('名前の近い順に、種類の合うものだけ', () => {
    const [v, m] = rowNeeds({ id: 'r', video: '体育館の練習', music: 'ピアノ' });
    const L = [{ id: 'a', name: '体育館.mp4', kd: 'v' }, { id: 'b', name: '体育館の練習_01.mov', kd: 'v' }, { id: 'c', name: 'ピアノ.mp3', kd: 'm', d: 90 }, { id: 'd', name: 'ピアノ.mp4', kd: 'v' }];
    expect(pickCands(v, L).map((x) => x.id)).toEqual(['b', 'a']);
    expect(pickCands(m, L).map((x) => x.id)).toEqual(['c']);
    expect(nameScore(['廊下'], '教室.mp4')).toBe(0);
  });
});
