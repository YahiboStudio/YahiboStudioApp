import { describe, expect, it } from 'vitest';
import { cleanSet, cleanTune, freeName, fromFile, levelsFor, sameSet, toFile, tuneKeys, useTune } from './exportTune';

describe('書き出しの詳しい設定', () => {
  it('知らない項目は捨て、範囲の外は直す', () => {
    expect(cleanTune({ encoder: 'rm -rf', gop: 999, quality: 0, profile: 'high', x: 1, bframes: '3' })).toEqual({ gop: 20, quality: 1, profile: 'high' });
    expect(cleanTune(null)).toEqual({});
    expect(cleanSet({ res: '99999×1', fps: '; ls', br: 'x' })).toMatchObject({ res: '1920×1080', fps: '29.97 fps', br: '約 16 Mbps' });
  });
  it('その形式で効く項目だけを渡す', () => {
    const t = { speed: 'best', prores: 'hq', rate: 'cbr', maxRate: 9e6, level: '3.1', noFast: true } as const;
    expect(useTune(t, tuneKeys('h264', 'h264_nvenc', 'mp4'), levelsFor(1920, 1080, 30))).toEqual({ speed: 'best', rate: 'cbr', noFast: true });
    expect(useTune(t, tuneKeys('prores', '', 'mov'), [])).toEqual({ prores: 'hq', noFast: true });
    expect(useTune({ rate: 'quality' }, tuneKeys('vp9', '', 'webm'), [])).toEqual({ rate: 'quality', quality: 70 });
    expect(useTune({}, tuneKeys('h264', 'h264_mf', 'mp4'), [])).toEqual({});
  });
  it('レベルは、大きさとフレームレートで決まる', () => {
    expect(levelsFor(1920, 1080, 30)[0]).toBe('4.0');
    expect(levelsFor(1920, 1080, 60)[0]).toBe('4.2');
    expect(levelsFor(3840, 2160, 60)).toEqual(['5.2']);
  });
  it('ファイルに書いて読み直せる', () => {
    const x = cleanSet({ res: '1080×1920', br: '12.5 Mbps', au: '256 kbps', tune: { rate: 'cbr' } });
    const r = fromFile(toFile({ id: 'a', n: '縦', x }));
    expect(r?.n).toBe('縦'); expect(sameSet(r?.x, x)).toBe(true);
    expect(fromFile('{}')).toBeNull(); expect(fromFile('x')).toBeNull();
    expect(freeName('縦', ['縦', '縦 2'])).toBe('縦 3');
  });
});
