import { describe, expect, it } from 'vitest';
import { rowSec, telopLanes, telopTimes } from './telopTl';
const R = (id: string, time: string, body: string, type = 'テロップ', sceneId = 'a') => ({ id, time, body, type, sceneId });
describe('台本のテロップを並べる', () => {
  it('時間を読む', () => { expect(['1:23', '1:02:03', '1’25”', '１：０５', '1分5秒', '12', '', 'あと'].map(rowSec)).toEqual([83, 3723, 85, 65, 65, 12, null, null]); });
  it('時間・前のすぐあと・次まで短く', () => {
    const L = telopTimes([R('1', '0:10', '「店主」'), R('2', '', '八百屋を五十年'), R('n', '0:20', 'ナレーション', 'ナレーション'), R('3', '', '長い長い長い長い長い長い長い長い'), R('4', '0:23', '次'), R('5', '0:30', '')], () => true, 0, 30);
    expect(L.map((x) => [x.id, x.text.slice(0, 2), x.a, x.b])).toEqual([['1', '店主', 10, 12], ['2', '八百', 12, 14], ['3', '長い', 20, 23], ['4', '次', 23, 25]]);
  });
  it('シーンだけ・始まりを 0 に・同じ時間は別のトラック', () => {
    const L = telopTimes([R('1', '0:10', 'あ'), R('2', '0:40', 'い', 'テロップ', 'b'), R('3', '0:40', 'う', 'テロップ', 'b')], (r) => r.sceneId === 'b', 30, 30);
    expect(L.map((x) => x.a)).toEqual([10, 10]); expect(telopLanes(L).map((l) => l.length)).toEqual([1, 1]);
  });
});
