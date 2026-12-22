import { describe, expect, it } from 'vitest';
import { audioBits, CHAPS, chapters, videoBits, workBytes } from './exportInfo';

describe('書き出しの見積もり', () => {
  it('ビットレート', () => {
    expect(videoBits('h264', 1920, 1080, 30, 16e6)).toBe(16e6);
    expect(videoBits('prores', 1920, 1080, 30, 16e6)).toBe(147e6);
    expect(videoBits('mjpeg', 1280, 720, 30, 0)).toBeCloseTo(60e6 / 2.25);
    expect(audioBits('pcm', 48000, 192e3)).toBe(1536000);
    expect(audioBits('h264', 48000, 192e3)).toBe(192e3);
  });
  it('2 時間の DVD は 40 GB ほど', () => {
    const b = workBytes(7200, 16e6, 192e3, 4.7e6);
    expect(b / 1e9).toBeGreaterThan(35);
    expect(b / 1e9).toBeLessThan(45);
  });
});

describe('チャプター', () => {
  const M = [{ t: 30, name: 'B' }, { t: 10.2, name: 'A' }, { t: 30.5, name: '近い' }, { t: 5, name: '前' }, { t: 99.5, name: '終わり' }];
  it('範囲の先頭から数え、近すぎるものと範囲の外は入れない', () => {
    expect(chapters(CHAPS[0], M, 10, 100)).toEqual([{ t: 0, name: 'A', i: 1 }, { t: 20, name: 'B', i: 0 }]);
    expect(chapters(CHAPS[0], [], 0, 100)).toEqual([{ t: 0, name: '先頭', i: -1 }]);
  });
  it('5 分ごと・なし・99 個まで', () => {
    expect(chapters(CHAPS[1], M, 0, 900).map((c) => c.t)).toEqual([0, 300, 600]);
    expect(chapters(CHAPS[2], M, 0, 900)).toHaveLength(1);
    expect(chapters(CHAPS[0], Array.from({ length: 150 }, (_, i) => ({ t: i * 5 })), 0, 900)).toHaveLength(99);
  });
});
