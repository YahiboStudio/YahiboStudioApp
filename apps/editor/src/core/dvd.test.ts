import { expect, test } from 'vitest';
import { DVD_BYTES, dvdBitrate } from './dvd';

test('長さに合わせてビットレートを下げ、入らない長さは null', () => {
  expect(dvdBitrate(60)).toBe(7_500_000);
  const v = dvdBitrate(7200)!;
  expect(v).toBeGreaterThan(4_000_000);
  expect(((v + 224_000) * 7200) / 8).toBeLessThan(DVD_BYTES);
  expect(dvdBitrate(5 * 3600)).toBeNull();
});
