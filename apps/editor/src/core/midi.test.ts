import { describe, expect, it } from 'vitest';
import type { Project } from './model';
import { barSteps, barText, gridSec, meterOf, parseBar, parseMid, playNotes, setTempo, writeMid } from './midi';

const N = [{ p: 60, t: 0, d: 0.5, v: 100 }, { p: 64, t: 0.5, d: 1, v: 80 }];
describe('MIDI のデータ', () => {
  it('書いた .mid を読み戻せる', () => {
    const m = parseMid(writeMid({ bpm: 90, n: 3, d: 4 }, [{ name: 'メロディー', drum: false, notes: N }, { name: 'ドラム', drum: true, notes: [{ p: 36, t: 0, d: 0.1, v: 110 }] }]).buffer as ArrayBuffer);
    expect(m.meter).toEqual({ bpm: 90, n: 3, d: 4 });
    expect(m.tracks.map((t) => [t.name, t.inst.k])).toEqual([['メロディー', 'piano'], ['ドラム', 'drums']]);
    m.tracks[0].notes.forEach((n, i) => { expect(n.p).toBe(N[i].p); expect(n.v).toBe(N[i].v); expect(n.t).toBeCloseTo(N[i].t, 2); expect(n.d).toBeCloseTo(N[i].d, 2); });
  });
  it('途中のテンポの変化・ランニングステータス・サステインペダル', () => {
    // 480 で 120→60 に変わる。ノート 1 は 0〜480、ノート 2 は 480〜960（ペダルで 1440 まで）
    const ev = [0, 0xff, 0x51, 3, 7, 0xa1, 0x20, 0, 0xc0, 40, 0, 0x90, 60, 100, 0x83, 0x60, 60, 0, 0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, 0, 0x90, 62, 90, 0, 0xb0, 64, 127, 0x83, 0x60, 0x90, 62, 0, 0x83, 0x60, 0xb0, 64, 0, 0, 0xff, 0x2f, 0];
    const b = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, ev.length, ...ev]), m = parseMid(b.buffer);
    expect(m.tempos).toBe(2); expect(m.tracks[0].inst.k).toBe('strings');
    expect(m.tracks[0].notes).toEqual([{ p: 60, t: 0, d: 0.5, v: 100 }, { p: 62, t: 0.5, d: 2, v: 90 }]);
    expect(() => parseMid(new ArrayBuffer(40))).toThrow('MIDI ファイルではありません');
  });
  it('クリップの範囲だけを鳴らす', () => {
    expect(playNotes({ in: 0.25, out: 1, nt: N })).toEqual([{ p: 60, t: 0, d: 0.25, v: 100 }, { p: 64, t: 0.25, d: 0.5, v: 80 }]);
  });
  it('小節・拍の表示', () => {
    const m = { bpm: 120, n: 4, d: 4 };
    expect(barText(0, m)).toBe('1.1.00'); expect(barText(2.75, m)).toBe('2.2.50');
    expect(parseBar('2.2.50', m)).toBeCloseTo(2.75); expect(parseBar('3', m)).toBe(4); expect(parseBar('0', m)).toBe(null);
    expect(barSteps(m, 50)).toEqual({ major: 2, minor: 0.5 }); expect(gridSec('16', m)).toBe(0.125);
  });
  it('テンポを変えると、MIDI クリップだけ伸び縮みする', () => {
    const p = { v: 2, sample: 0, media: [], tracks: [], clips: [{ id: 'a', tr: 'A1', type: 'media', start: 2, in: 0, out: 4, nt: N }, { id: 'b', tr: 'A2', type: 'media', m: 'm', start: 2, in: 0, out: 4 }] } as unknown as Project;
    setTempo(p, { bpm: 60, n: 4, d: 4 });
    expect(p.clips[0]).toMatchObject({ start: 4, in: 0, out: 8 }); expect((p.clips[0].nt || [])[1]).toEqual({ p: 64, t: 1, d: 2, v: 80 });
    expect(p.clips[1]).toMatchObject({ start: 2, out: 4 }); expect(meterOf(p).bpm).toBe(60);
  });
});
