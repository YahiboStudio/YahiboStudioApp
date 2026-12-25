import { describe, expect, it } from 'vitest';
import type { Clip, Project } from './model';
import { linkOf, picOf, songInWav, songOfMidi, swapSong } from './shigoro';

const clip = (o: Partial<Clip>) => ({ id: 'c', tr: 'A1', type: 'media', start: 0, in: 0, out: 10, ...o }) as Clip;
const P = () => ({
  v: 2, sample: 0, name: '旅', marks: [{ t: 3, name: '見せ場' }],
  tracks: [{ id: 'V2', kind: 'v', h: 1 }, { id: 'V1', kind: 'v', h: 1 }, { id: 'A1', kind: 'a', h: 1, vol: -20 }, { id: 'A2', kind: 'a', h: 1, mute: true }, { id: 'A3', kind: 'a', h: 1, inst: { k: 'bass' }, pan: -50 }],
  media: [{ id: 'v', k: '映像', d: 60, file: 1, path: '/v.mp4' }, { id: 'g', k: '画像', d: 0, file: 1, path: '/g.png' }, { id: 's', k: '音声', d: 10, file: 1, shg: 'L1', path: '/s.wav' }, { id: 'x', k: '映像', d: 60, file: 1, missing: 1 }],
  clips: [clip({ id: '1', tr: 'V1', m: 'v', start: 0, in: 5, out: 15 }), clip({ id: '2', tr: 'V2', m: 'g', start: 2, in: 0, out: 3 }), clip({ id: '3', m: 'v', start: 0, in: 5, out: 15, link: 'l' }), clip({ id: '4', m: 's', start: 1, out: 5 }), clip({ id: '5', tr: 'A2', m: 'v' }), clip({ id: '6', tr: 'V1', m: 'x', start: 20 }), clip({ id: '7', tr: 'V1', m: 'v', start: 10, in: 0, out: 4, spd: 200 }),
    clip({ id: '8', tr: 'A3', start: 2, in: 1, out: 3, nt: [{ p: 40, t: 1, d: 0.5, v: 90 }] })],
}) as unknown as Project;

describe('Shigoro との連携', () => {
  it('曲の印', () => { expect(linkOf('{"app":"shigoro","link":"a"}')).toBe('a'); expect(linkOf('{"app":"x","link":"a"}')).toBe(''); expect(linkOf('{')).toBe(''); expect(linkOf(null)).toBe(''); });
  it('WAV でないものは null', async () => { expect(await songInWav(new Blob([new Uint8Array(300)]))).toBeNull(); expect(await songInWav(new Blob([]))).toBeNull(); });
  it('長くなった曲：終わりまで使っていたクリップだけ、次のクリップの手前まで伸ばす', () => {
    const L = [clip({ id: 'a', m: 's', start: 0 }), clip({ id: 'b', m: 's', start: 12, in: 2, out: 6 }), clip({ id: 'c', m: 's', start: 30, in: 4 }), clip({ id: 'd', m: 'z', start: 50 })];
    expect(swapSong(L, { id: 's', d: 10 }, { id: 'n', d: 16 })).toEqual({ n: 3, len: 2 });
    expect(L.map((c) => [c.m, c.start, c.in, c.out])).toEqual([['n', 0, 0, 12], ['n', 12, 2, 6], ['n', 30, 4, 16], ['z', 50, 0, 10]]);
  });
  it('短くなった曲：足りない分だけ縮める', () => {
    const L = [clip({ m: 's', in: 1, out: 4 }), clip({ m: 's', in: 2, out: 9 }), clip({ m: 's', in: 8, out: 10 })];
    swapSong(L, { id: 's', d: 10 }, { id: 'n', d: 5 }); expect(L.map((c) => [c.in, c.out])).toEqual([[1, 4], [2, 5], [3, 5]]);
  });
  it('映像を渡す形：手前のトラックが先、直す曲・ミュート・見つからない素材は入れない', () => {
    const p = picOf(P(), 1, 'L1')!; expect(p.cuts.map((c) => c.m + c.k)).toEqual(['gi', 'vv', 'vv', 'va']); expect(p.d).toBe(14); expect(p.at).toBe(1); expect(p.marks).toEqual([{ t: 3, name: '見せ場' }]);
    expect(p.cuts[1].t).toEqual([[0, 5]]); expect(p.cuts[3].g).toBe(0.1); const f = p.cuts[2].t; expect(f[0]).toEqual([10, 0]); expect(f[f.length - 1][1]).toBeCloseTo(8, 1);
    expect(picOf(P(), 0)!.cuts).toHaveLength(5); expect(picOf({ ...P(), clips: [] }, 0)).toBeNull();
    expect(picOf(P(), 0, '', (m) => m.path || '')!.files).toEqual({ v: '/v.mp4', g: '/g.png', s: '/s.wav' });
  });
  it('MIDI を曲にする：秒を拍に直す', () => {
    const s = JSON.parse(songOfMidi(P())!); expect(s.tracks).toHaveLength(1); expect(s.tracks[0]).toMatchObject({ inst: { k: 'bass' }, pan: -0.5, clips: [{ at: 4, len: 4, off: 2, notes: [{ p: 40, t: 2, d: 1, v: 90 }] }] });
    expect(songOfMidi({ ...P(), clips: [] })).toBeNull();
  });
});
