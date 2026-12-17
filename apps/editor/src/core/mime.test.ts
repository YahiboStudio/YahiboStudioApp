import { describe, expect, it } from 'vitest';
import { mimeFor, typed } from './mime';

describe('素材のファイルの種類', () => {
  it('拡張子から種類を決める', () => {
    expect(mimeFor('a.MOV')).toBe('video/mp4');
    expect(mimeFor('b.m4a')).toBe('audio/mp4');
    expect(mimeFor('c.txt')).toBe('');
  });
  it('種類が空・octet-stream のときだけ付け直す', () => {
    expect(typed(new Blob(['x']), 'a.mp4').type).toBe('video/mp4');
    expect(typed(new Blob(['x'], { type: 'application/octet-stream' }), 'a.mp3').type).toBe('audio/mpeg');
    expect(typed(new Blob(['x'], { type: 'video/quicktime' }), 'a.mov').type).toBe('video/mp4');
    const v = new Blob(['x'], { type: 'video/webm' });
    expect(typed(v, 'a.mp4')).toBe(v);
  });
});
