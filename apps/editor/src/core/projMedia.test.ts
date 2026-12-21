import { describe, expect, it } from 'vitest';
import type { Project } from './model';
import { already, applyOps, copyMedia, makeMedia, pkgJsonAt, sameGroup, stateOf, useCounts } from './projMedia';

const P = () => ({
  v: 2, tracks: [{ id: 'V1', kind: 'v', h: 50 }],
  media: [
    { id: 'm1', n: 'a', k: '映像', d: 100, f: 'a.mp4', size: 10, file: 1, r: 'own', path: '/x/a.mp4' },
    { id: 'm2', n: 'b', k: '音声', d: 60, f: 'b.mp3', size: 20, file: 1, r: 'wn' },
    { id: 'm3', n: 'c', k: '画像', d: 0, f: 'c.png', size: 30, file: 1, r: 'wn', cred: { name: 'S' } },
  ],
  clips: [
    { id: 'c1', tr: 'V1', type: 'media', m: 'm1', start: 0, in: 10, out: 40, link: 'L1' },
    { id: 'c2', tr: 'A1', type: 'media', m: 'm1', start: 0, in: 10, out: 40, link: 'L1' },
    { id: 'c3', tr: 'V1', type: 'title', start: 40, in: 0, out: 5, label: 'm2', fx: [{ k: 'x', bdImg: 'm3' }] },
  ],
}) as unknown as Project;

describe('projMedia', () => {
  it('使っている数：映像と音声の組は 1 か所、エフェクトの中の素材も数え、テロップの文字は数えない', () => {
    expect(useCounts(P())).toEqual({ m1: 1, m2: 0, m3: 1 });
  });
  it('状態', () => {
    const p = P(), n = useCounts(p);
    expect(p.media.map((m) => stateOf(m, n[m.id]))).toEqual(['used', 'nocred', 'used']);
    expect(stateOf({ ...p.media[0], missing: 1 }, 1)).toBe('missing');
    expect(stateOf(p.media[0], 0)).toBe('unused');
  });
  it('削除：使っているクリップも削除し、ほかは変えない', () => {
    const p = P(), r = applyOps(p, [{ t: 'rm', ids: ['m1', 'zz'] }]);
    expect(r.removed).toEqual(['m1']); expect(r.clips).toBe(2);
    expect(p.media.map((m) => m.id)).toEqual(['m2', 'm3']); expect(p.clips.map((c) => c.id)).toEqual(['c3']);
  });
  it('追加：記号を付け、同じ操作を 2 回当てても増えない', () => {
    const p = P(), op = { t: 'add' as const, media: [makeMedia({ id: 'n1', f: 'z.mp4', k: '映像', d: 5, size: 9, path: '/z.mp4', cred: { name: 'DOVA' } })] };
    applyOps(p, [op]); applyOps(p, [op]);
    expect(p.media.length).toBe(4);
    expect(p.media[3]).toMatchObject({ id: 'n1', n: 'z', c: 'V-02', r: 'free', src: 'DOVA', outP: 5, file: 1 });
  });
  it('ダウンロード元・自分の素材・つなぎ直し', () => {
    const p = P();
    applyOps(p, [{ t: 'cred', ids: ['m1', 'm2'], cred: { name: 'X', credit: '音：X' } }, { t: 'own', ids: ['m3'] }]);
    expect(p.media[0]).toMatchObject({ r: 'free', cred: { name: 'X' } });
    expect(p.media[2].cred).toBeUndefined(); expect(p.media[2].r).toBe('own');
    p.media[1].missing = 1; p.media[1].rel = 'old';
    applyOps(p, [{ t: 'link', id: 'm2', path: '/n/b2.mp3', f: 'b2.mp3', size: 7 }]);
    expect(p.media[1]).toMatchObject({ path: '/n/b2.mp3', f: 'b2.mp3', size: 7 }); expect(p.media[1].missing).toBeUndefined(); expect(p.media[1].rel).toBeUndefined();
  });
  it('差し替え：位置と長さを保つ', () => {
    const p = P();
    const r = applyOps(p, [{ t: 'add', media: [makeMedia({ id: 'n1', f: 's.mp4', k: '映像', d: 35, size: 1 })] }, { t: 'swap', from: 'm1', to: 'n1' }]);
    expect(r.clips).toBe(2);
    expect(p.clips[0]).toMatchObject({ m: 'n1', start: 0, in: 5, out: 35 });
    expect(sameGroup('映像', '画像')).toBe(true); expect(sameGroup('映像', '音声')).toBe(false);
  });
  it('写し・同じ素材', () => {
    const p = P(), c = copyMedia({ ...p.media[0], bin: 'b', rel: 'r', c: 'V-01' }, 'q');
    expect(c).toMatchObject({ id: 'q', path: '/x/a.mp4' }); expect(c.bin).toBeUndefined(); expect(c.rel).toBeUndefined();
    expect(already(p, { path: '/x/a.mp4' })?.id).toBe('m1'); expect(already(p, { f: 'B.mp3', size: 20 })?.id).toBe('m2'); expect(already(p, { f: 'b.mp3', size: 21 })).toBeNull();
  });
  it('.matsuko の先頭', () => {
    const b = new Uint8Array(60), v = new DataView(b.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint32(22, 5, true); v.setUint16(26, 12, true); b.set(new TextEncoder().encode('project.json'), 30);
    expect(pkgJsonAt(b.buffer)).toEqual({ from: 42, size: 5 });
    v.setUint16(8, 8, true); expect(pkgJsonAt(b.buffer)).toBeNull();
    expect(pkgJsonAt(new ArrayBuffer(4))).toBeNull();
  });
});
