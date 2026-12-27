import { describe, expect, it } from 'vitest';
import { dayLabel, kindOfName, libSearch, dirInPc, folderView, libSort, sizeText } from './library';

describe('素材ブラウザ', () => {
  it('ファイルの種類', () => {
    expect(kindOfName('夏の朝.MP3')).toBe('音声');
    expect(kindOfName('a.mov')).toBe('映像');
    expect(kindOfName('b.webp')).toBe('画像');
    expect(kindOfName('c.zip')).toBe('その他');
    expect(kindOfName('')).toBe('その他');
  });
  it('日の見出し', () => {
    const now = new Date(2026, 11, 12, 15).getTime();
    expect(dayLabel(new Date(2026, 11, 12, 1).getTime(), now)).toBe('今日');
    expect(dayLabel(new Date(2026, 11, 11, 23).getTime(), now)).toBe('昨日');
    expect(dayLabel(new Date(2026, 11, 7).getTime(), now)).toBe('この 1 週間');
    expect(dayLabel(new Date(2026, 10, 30).getTime(), now)).toBe('2026/11/30');
    expect(dayLabel(0, now)).toBe('日付なし');
  });
  it('検索', () => {
    const L = [{ name: '夏の朝.mp3', src: 'DOVA-SYNDROME', where: 'OneDrive' }, { name: 'click.wav', src: '効果音ラボ', where: 'この PC' }];
    expect(libSearch(L, '').length).toBe(2);
    expect(libSearch(L, 'dova').map((x) => x.name)).toEqual(['夏の朝.mp3']);
    expect(libSearch(L, 'onedrive 夏').length).toBe(1);
    expect(libSearch(L, 'onedrive click').length).toBe(0);
  });
});

describe('クラウドのフォルダー', () => {
  it('PC の場所から「Yahibo Media」より下を取り出す', () => {
    expect(dirInPc('C:\\Users\\a\\OneDrive\\Yahibo Media\\BGM\\朝\\a.mp3', '')).toBe('BGM/朝');
    expect(dirInPc('/x/Yahibo Media/a.mp3', '')).toBe('');
    expect(dirInPc('/share/video/a.mp4', '/share/')).toBe('video');
    expect(dirInPc('/other/a.mp4', '/share')).toBe('');
  });
  it('直下のフォルダーと素材に分ける', () => {
    const L = [{ d: '', at: 1 }, { d: 'BGM', at: 5 }, { d: 'BGM/朝', at: 9 }, { d: 'BGMs', at: 2 }];
    const r = folderView(L, '', (x) => x.d);
    expect(r.files.length).toBe(1);
    expect(r.dirs).toEqual([{ name: 'BGM', path: 'BGM', n: 2, at: 9 }, { name: 'BGMs', path: 'BGMs', n: 1, at: 2 }]);
    const b = folderView(L, 'BGM', (x) => x.d);
    expect(b.files.length).toBe(1);
    expect(b.dirs.map((x) => x.path)).toEqual(['BGM/朝']);
  });
  it('並べ替えと大きさ', () => {
    const L = [{ name: 'a10', at: 2, size: 5 }, { name: 'a2', at: 0, size: 9 }, { name: 'b', at: 3, size: 1 }];
    const n = (by: string) => libSort(L, by).map((x) => x.name).join();
    expect([n('new'), n('old'), n('name'), n('big')]).toEqual(['b,a10,a2', 'a10,b,a2', 'a2,a10,b', 'a2,a10,b']);
    expect([sizeText(0), sizeText(900), sizeText(1536), sizeText(3 * 1073741824)]).toEqual(['', '900 B', '1.5 KB', '3 GB']);
  });
});
