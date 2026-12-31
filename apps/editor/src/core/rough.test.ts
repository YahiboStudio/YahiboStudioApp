import { describe, expect, it } from 'vitest';
import { cutRange, matchMedia, roughPicks } from './rough';
const P = { ft_1: { o: 1, n: 'A001', sc: 's2' }, ft_2: { o: 2, n: 'B', sc: 's1' }, ft_3: { o: 3, n: 'C', sc: '' }, ft_4: { o: 4, n: '空' },
  fi_1: { f: 'ft_1', a: '1:10', b: '1:20', w: '店主', t: 'x', u: 1, o: 1 }, fi_2: { f: 'ft_1', a: '0:05', b: '', u: 0, o: 2 }, fi_3: { f: 'ft_2', a: '12', b: '0:15', u: 1, o: 3 }, fi_4: { f: 'ft_2', a: '0:20', u: 2, o: 4 }, fi_5: { f: 'ft_3', a: '', u: 1, o: 5 }, title: 'T' };
describe('取材の記録から粗編集', () => {
  const r = roughPicks(P, [{ id: 's1' }, { id: 's2' }]);
  it('シーンの順・時間の順。使わないものは除く', () => { expect(r.picks.map((x) => [x.k, x.a, x.b])).toEqual([['fi_3', 12, 15], ['fi_2', 5, null], ['fi_1', 70, 80]]); expect(r.tapes.map((t) => t.k)).toEqual(['ft_2', 'ft_1']); expect(r.bad).toBe(1); });
  it('素材を名前で探す', () => {
    const M = [{ id: 'm1', names: ['a001.MP4'] }, { id: 'm2', names: ['店主インタビュー 01'] }, { id: 'm3', names: ['店主インタビュー 02'] }];
    expect(matchMedia('A001', M)).toBe('m1'); expect(matchMedia('インタビュー', M)).toBe(''); expect(matchMedia('店主インタビュー_02.mov', M)).toBe('m3'); expect(matchMedia('', M)).toBe('');
  });
  it('範囲', () => {
    expect(cutRange(r.picks[1], r.picks, 100, 0)).toEqual([5, 15]); expect(cutRange(r.picks[2], r.picks, 78, 0.5)).toEqual([69.5, 78]); expect(cutRange(r.picks[2], r.picks, 60, 0)).toBeNull();
    expect(cutRange({ ...r.picks[1], a: 65 }, r.picks, 100, 0)).toEqual([65, 70]);
  });
});
