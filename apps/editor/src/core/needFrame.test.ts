import { expect, test } from 'vitest';
import { dropNeed, feedSize, needFrame, needsFrame, spans } from './needFrame';
test('登録した機能のクリップだけ、フレームを描く', () => {
  expect(needsFrame({ a: 1 })).toBe(false); needFrame('t', (c) => c.a === 1);
  expect(needsFrame({ a: 1 })).toBe(true); expect(needsFrame({ a: 2 })).toBe(false); expect(needsFrame(null)).toBe(false);
  needFrame('t', (c) => c.a === 2); expect(needsFrame({ a: 1 })).toBe(false); dropNeed('t'); expect(needsFrame({ a: 2 })).toBe(false);
});
test('続いているコマを区間にまとめる', () => {
  const on = [0, 1, 1, 0, 1, 0, 0, 0, 1].map(Boolean);
  expect(spans(10, on)).toEqual([[11, 13], [14, 15], [18, 19]]); expect(spans(10, on, 1)).toEqual([[11, 15], [18, 19]]); expect(spans(0, [false])).toEqual([]);
});
test('素材を取り出す大きさ', () => {
  expect(feedSize(3840, 2160, 1920, 1080, 1)).toEqual([1920, 1080]); expect(feedSize(3840, 2160, 1920, 1080, 1.5)).toEqual([2880, 1620]);
  expect(feedSize(1280, 720, 1920, 1080, 2)).toEqual([1280, 720]); expect(feedSize(1080, 1920, 1920, 1080, 0.3)).toEqual([608, 1080]); expect(feedSize(7680, 4320, 1920, 1080, 9)).toEqual([3840, 2160]);
});
