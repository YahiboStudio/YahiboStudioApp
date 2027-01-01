import { expect, it } from 'vitest';
import { manyName, trialRange, wholeSize } from './exportMany';
import { encFits, tuneKeys } from './exportTune';
it('試し書き出しの範囲', () => {
  expect(trialRange(0, 60, 20)).toEqual([20, 30]);
  expect(trialRange(0, 60, 58)).toEqual([50, 60]);
  expect(trialRange(5, 9, 0)).toEqual([5, 9]);
  expect(wholeSize(10, 10, 60)).toBe(60);
});
it('ファイル名が重ならない', () => {
  expect(manyName('a', 'YouTube.mp4', [])).toBe('a_YouTube.mp4');
  expect(manyName('a', 'YouTube.mp4', ['A_youtube.mp4'])).toBe('a_YouTube 2.mp4');
});
it('エンコーダーとコーデックの組', () => {
  expect(encFits('hevc', 'h264_nvenc')).toBe(false);
  expect(encFits('av1', 'libsvtav1')).toBe(true);
  expect(tuneKeys('av1', 'libsvtav1', 'mp4')).toContain('rate');
});
