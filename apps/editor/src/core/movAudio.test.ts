import { describe, expect, it } from 'vitest';
import { adtsFromVideo, adtsHead } from './movAudio';

describe('動画から音を取り出す', () => {
  it('ADTS の頭（AAC-LC・48kHz・2ch・長さ 100）', () => {
    expect(Array.from(adtsHead(2, 3, 2, 100))).toEqual([0xff, 0xf1, 0x4c, 0x80, 0x0d, 0x7f, 0xfc]);
  });
  it('moov のないファイルは null', async () => {
    expect(await adtsFromVideo(new Blob([new Uint8Array(32)]))).toBe(null);
  });
});
