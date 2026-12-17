import { describe, expect, it } from 'vitest';
import { mimeFor, typed, videoCodec } from './mime';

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

describe('動画の中の形式', () => {
  const box = (type: string, body: Uint8Array) => { const a = new Uint8Array(8 + body.length); new DataView(a.buffer).setUint32(0, a.length); for (let i = 0; i < 4; i++) a[4 + i] = type.charCodeAt(i); a.set(body, 8); return a; };
  const txt = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
  it('moov の中の stsd から見分ける（moov が最後でも）', async () => {
    const file = (inner: string) => new Blob([box('ftyp', txt('qt  ')), box('mdat', new Uint8Array(100)), box('moov', txt('stsd' + inner))]);
    expect(await videoCodec(file('hvc1....dvvC'))).toBe('dv');
    expect(await videoCodec(file('hvc1'))).toBe('hevc');
    expect(await videoCodec(file('hev1'))).toBe('hev1');
    expect(await videoCodec(file('avc1'))).toBe('avc');
    expect(await videoCodec(new Blob([box('ftyp', txt('isom'))]))).toBe('');
  });
});
