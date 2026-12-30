import { describe, expect, it } from 'vitest';
import { carry, fromPicked, guess, isHead, pickText, sectionEnd, toFlags, toLines, toSel } from './termsSel';

const T = ['ホーム', 'BGM', '効果音', 'ログイン', '音源利用ライセンス', 'このサイトの音源は、次の条件で使えます。', '第1条 利用できる範囲', '動画や番組に、自由に使えます。', '第2条 禁止事項', '音源の再配布は禁止です。', '会社概要', 'お問い合わせ', '© 2026 Example'].join('\n');
describe('規約の必要な部分', () => {
  it('範囲と印を行き来する', () => {
    expect(toSel([false, true, true, false, true])).toEqual([[1, 2], [4, 4]]);
    expect(toSel([true, true])).toBeNull(); expect(toSel([false])).toBeNull();
    expect(toFlags([[1, 2]], 4)).toEqual([false, true, true, false]);
    expect(pickText('a\nb\nc', [[1, 1]])).toBe('b'); expect(pickText('a\nb', null)).toBe('a\nb');
  });
  it('メニューとフッターを選ばない', () => { expect(toSel(guess(toLines(T)))).toEqual([[4, 9]]); });
  it('見分けられないときは全部', () => { expect(guess(['a', 'b'])).toEqual([true, true]); });
  it('見出しごとの範囲', () => { const L = toLines(T); expect(isHead(L, 6)).toBe(true); expect(sectionEnd(L, 6)).toBe(7); expect(sectionEnd(L, 8)).toBe(9); });
  it('前の選択を引き継ぐ。足された行は前の行に合わせる', () => {
    const now = T.replace('第2条', '学校での利用も自由です。\n第2条').replace('BGM\n', 'BGM\n新着\n');
    expect(toSel(carry(T, [[4, 9]], now)!)).toEqual([[5, 11]]);
    expect(carry(T, null, now)).toBeNull(); expect(carry(T, [[4, 5]], 'まったく\n別の文')).toBeNull();
  });
  it('ページで選んだ文字から', () => { const L = toLines(T); expect(toSel(fromPicked(L, '条件で使えます。\n\n第1条　利用できる範囲\n動画や番組に')!)).toEqual([[5, 7]]); expect(fromPicked(L, '')).toBeNull(); });
});
