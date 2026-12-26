import { describe, expect, it } from 'vitest';
import { lenClock, lenText, mergeLen, parseLen } from './goal';

describe('目標の尺', () => {
  it('企画書の文字を秒にする', () => {
    const T: [string, number | null][] = [['8分', 480], ['８分', 480], ['8:00', 480], ['1:05:00', 3900], ['約8分30秒', 510], ['8分半', 510], ['1時間', 3600], ['1時間半', 5400], ['480秒', 480], ['8', 480], ['1.5分', 90], ['8分程度', 480], ['', null], ['未定', null], ['8〜10分', null], ['0分', null], ['半', null], ['99時間', null]];
    T.forEach(([s, n]) => expect(parseLen(s), s).toBe(n));
  });
  it('書いた文字は、読み直すと同じ秒になる', () => {
    [1, 59, 60, 480, 510, 3600, 3661, 86400].forEach((n) => { expect(parseLen(lenText(n))).toBe(n); expect(parseLen(lenClock(n))).toBe(n); });
  });
  it('企画書が変われば企画書に、目標だけ変われば目標に合わせる', () => {
    expect(mergeLen(480, undefined, '10分')).toEqual({ goal: 600, seen: '10分', push: false });
    expect(mergeLen(480, undefined, '')).toEqual({ goal: 480, seen: '', push: true });
    expect(mergeLen(300, '8分', '8分').push).toBe(true);
    expect(mergeLen(300, '8分', '9分')).toEqual({ goal: 540, seen: '9分', push: false });
    expect(mergeLen(null, '8分', '8分').push).toBe(true);
    expect(mergeLen(480, '8分', '')).toEqual({ goal: null, seen: '', push: false });
    expect(mergeLen(480, '8:00', '8:00').push).toBe(false);
  });
  it('読み取れない文字は、目標も企画書も変えない', () => {
    expect(mergeLen(480, '8分', '未定')).toEqual({ goal: 480, seen: '未定', push: false });
    expect(mergeLen(480, '未定', '未定').push).toBe(false);
  });
});
