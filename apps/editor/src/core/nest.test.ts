import { describe, expect, it } from 'vitest';
import type { Clip, Project } from './model';
import { NEST_MAX, deepClips, instance, loops, nestError, nestOrder, seqMedia, seqMedias, subOf, usedIn, wrapClips } from './nest';
import { mediaOf, isUsedHere } from './timeline';

const cl = (id: string, m: string, tr = 'V1', start = 0, len = 5, more = {}) => ({ id, tr, type: 'media', m, start, in: 0, out: len, link: null, ...more }) as unknown as Clip;
const tr = () => [{ id: 'V1', kind: 'v' }, { id: 'A1', kind: 'a' }];
const proj = (o: Record<string, Clip[]>): Project => {
  const k = Object.keys(o);
  return { v: 2, media: [{ id: 'm1', n: 'a', k: '映像', d: 9 }], tracks: tr(), clips: o[k[0]], seq: k[0], seqs: k.map((id, i) => (i ? { id, name: id, tracks: tr(), clips: o[id] } : { id, name: id })) } as unknown as Project;
};

describe('ネスト', () => {
  it('シーケンスを映像の素材として返す', () => {
    const p = proj({ S1: [], S2: [cl('a', 'm1', 'V1', 2, 5)], S3: [cl('b', 'm1', 'A1', 0, 3)] });
    const m = mediaOf(p, 'seq:S2') as any;
    expect([m.n, m.k, m.d, m.noAudio]).toEqual(['S2', '映像', 7, 1]);
    expect((mediaOf(p, 'seq:S3') as any).noAudio).toBeUndefined();
    expect((mediaOf(p, 'seq:X') as any).gone).toBe(1);
    expect(seqMedias(p).length).toBe(3);
    p.seqs = p.seqs!.map((s) => (s.id === 'S2' ? { ...s, clips: [cl('a', 'm1', 'V1', 0, 1)] } : s) as any);
    expect(seqMedia(p, 'S2')).toBe(m); expect(m.d).toBe(1);
  });
  it('輪になる配置・深すぎる配置を断る', () => {
    const p = proj({ S1: [], S2: [cl('a', 'seq:S3')], S3: [cl('b', 'seq:S1')], S4: [] });
    expect(nestError(p, 'S1')).toMatch(/開いている/); expect(nestError(p, 'S2')).toMatch(/使用している/); expect(nestError(p, 'S4')).toBe('');
    expect(nestError(p, 'なし')).toMatch(/見つかりません/); expect(loops(p)).toEqual([]);
    p.clips = [cl('c', 'seq:S2')]; expect(loops(p).sort()).toEqual(['S1', 'S2', 'S3']);
    const o: Record<string, Clip[]> = { S0: [] };
    for (let i = 1; i <= NEST_MAX + 1; i++) o['S' + i] = i <= NEST_MAX ? [cl('x' + i, 'seq:S' + (i + 1))] : [];
    const q = proj(o); expect(nestError(q, 'S1')).toMatch(/段まで/); expect(nestError(q, 'S2')).toBe('');
  });
  it('中身を取り出す（id は配置ごとに別。親子・合成の相手も付け替える）', () => {
    const p = proj({ S1: [cl('o', 'seq:S2')], S2: [cl('a', 'm1'), cl('b', 'm1', 'V1', 5, 5, { par: 'a', label: 'a', kf: { x: [{ t: 0, v: 1 }] } })] });
    expect(subOf(p, 'S2')!.clips.length).toBe(2); expect(subOf(p, 'S1')).toBeNull();
    const q = instance(p, p.clips[0])!; expect(q.clips.map((c) => c.id)).toEqual(['o~a', 'o~b']);
    expect((q.clips[1] as any).par).toBe('o~a'); expect((q.clips[1] as any).label).toBe('a'); expect(q.seq).toBe('S2');
    expect(instance(p, p.clips[0])!.clips).toBe(q.clips); expect((p.seqs![1].clips![1] as any).par).toBe('a');
  });
  it('深いものから順に並べる。使っている素材は中まで見る', () => {
    const p = proj({ S1: [cl('o', 'seq:S2')], S2: [cl('a', 'seq:S3')], S3: [cl('b', 'm1')], S4: [] });
    expect(nestOrder(p)).toEqual(['S3', 'S2']); expect(deepClips(p).map((c) => c.id)).toEqual(['o', 'b', 'a']);
    expect(isUsedHere(p, p.media[0])).toBe(true); expect(usedIn(p, 'S3')).toEqual(['S2']);
  });
  it('選んだクリップをまとめる', () => {
    let n = 0; const p = { v: 2, media: [], tracks: tr(), clips: [cl('a', 'm1', 'V1', 3, 4, { link: 'L' }), cl('b', 'm1', 'A1', 3, 4, { link: 'L' }), cl('z', 'm1', 'V1', 20, 1)] } as unknown as Project;
    const made = wrapClips(p, ['a', 'b'], 'N', '名前', (k) => k + ++n);
    expect(made.map((c) => [c.tr, c.m, c.start, c.out])).toEqual([['V1', 'seq:N', 3, 4], ['A1', 'seq:N', 3, 4]]);
    expect(made[0].link).toBe(made[1].link); expect(p.clips.map((c) => c.id)).toEqual(['z', 'c2', 'c3']);
    expect(p.seqs!.map((s) => s.id)).toEqual(['S1', 'N']); expect(p.seqs![1].clips!.map((c) => c.start)).toEqual([0, 0]);
    expect(nestError(p, 'N')).toBe('');
  });
});
