import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { differs, isEmptyDoc, orders, readProject, writeProject } from './coDoc';
import type { Project } from './model';

const J = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const clip = (id: string, start: number, x: object = {}) => ({ id, tr: 'V1', type: 'media', start, in: 0, out: 5, m: 'm1', ...x });
const base = (): Project => J({
  v: 2, sample: 0,
  media: [{ id: 'm1', n: '商店街', k: '映像', d: 30, c: 'V-01', r: 'ok', f: 'a.mp4', path: 'C:/a.mp4', px: 1, url: 'blob:x' }],
  tracks: [{ id: 'V2', kind: 'v', h: 48, grp: 'g1' }, { id: 'V1', kind: 'v', h: 48 }, { id: 'A1', kind: 'a', h: 44, au: { vol: [{ t: 1, v: -3 }] } }],
  tgroups: [{ id: 'g1', name: '立ち絵', fold: true }],
  clips: [clip('c1', 0, { kf: { x: [{ t: 0, v: 0 }, { t: 2, v: 40, e: 'ez' }] } }), clip('c2', 5), clip('c3', 10, { link: null })],
  pin: null, pout: 12, settings: { res: '1920×1080', fps: '29.97' }, bins: [], master: { vol: -2 },
}) as Project;
/** 2 人。sync() で、たまっている変更をお互いに渡す */
function pair(p: Project) {
  const a = new Y.Doc(), b = new Y.Doc();
  a.clientID = 1; b.clientID = 2;
  writeProject(a, p);
  const sync = () => { const ua = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), ub = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)); Y.applyUpdate(b, ua); Y.applyUpdate(a, ub); };
  sync();
  return { a, b, sync };
}
const edit = (d: Y.Doc, f: (p: Project) => void) => { const p = readProject(d); f(p); writeProject(d, p); };

describe('coDoc', () => {
  it('文書に入れて戻すと、同じプロジェクトになる', () => {
    const d = new Y.Doc(), p = base();
    expect(isEmptyDoc(d)).toBe(true);
    writeProject(d, p);
    expect(isEmptyDoc(d)).toBe(false);
    expect(readProject(d, p)).toEqual(p);
  });
  it('モデルの別の材質の変更は合わさり、元に戻すと消える', () => {
    const { a, b, sync } = pair(base());
    edit(a, (p) => { (p.media[0] as any).mt0 = { mtC: '#112233' }; }); edit(b, (p) => { (p.media[0] as any).mt3 = { mtH: 1 }; }); sync();
    [a, b].forEach((d) => expect(readProject(d).media[0]).toMatchObject({ mt0: { mtC: '#112233' }, mt3: { mtH: 1 } }));
    edit(a, (p) => { delete (p.media[0] as any).mt3; }); sync(); expect('mt3' in readProject(b).media[0]).toBe(false);
  });
  it('同じキャラクターの、別のボーンの変更は合わさり、元に戻すと消える', () => {
    const { a, b, sync } = pair(base());
    edit(a, (p) => { (p.clips[0] as any).bq_head = [0, 0.1, 0, 0.995]; }); edit(b, (p) => { (p.clips[0] as any).bq_leftHand = [0.1, 0, 0, 0.995]; }); sync();
    [a, b].forEach((d) => expect(readProject(d).clips[0]).toMatchObject({ bq_head: [0, 0.1, 0, 0.995], bq_leftHand: [0.1, 0, 0, 0.995] }));
    edit(a, (p) => { delete (p.clips[0] as any).bq_head; }); sync(); expect('bq_head' in readProject(b).clips[0]).toBe(false);
  });
  it('ない並び・空の並びを、そのまま保つ', () => {
    const d = new Y.Doc(), p = base(); delete p.tgroups;
    writeProject(d, p);
    const r = readProject(d);
    expect('tgroups' in r).toBe(false); expect('buses' in r).toBe(false); expect(r.bins).toEqual([]);
  });
  it('ファイルの場所など、PC ごとに違う項目は文書に入れない', () => {
    const { b } = pair(base());
    const m = readProject(b).media[0];
    expect(m.path).toBeUndefined(); expect(m.url).toBeUndefined(); expect(m.n).toBe('商店街');
    const mine = base(); mine.media[0].path = '/home/b/a.mp4';
    expect(readProject(b, mine).media[0].path).toBe('/home/b/a.mp4');
  });
  it('変わっていなければ、何も書かない', () => {
    const d = new Y.Doc(); writeProject(d, base());
    expect(writeProject(d, base())).toBe(false);
    expect(writeProject(d, readProject(d))).toBe(false);
  });
  it('1 つの項目の変更は、小さい更新で済む', () => {
    const d = new Y.Doc(), p = base();
    for (let i = 0; i < 500; i++) p.clips.push(clip('x' + i, 20 + i * 5) as never);
    writeProject(d, p); let n = 0; d.on('update', (u: Uint8Array) => { n += u.length; });
    p.clips[100].start += 1; writeProject(d, p);
    expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(100);
  });
  it('2 人が同じクリップの別の項目を変えると、両方残る', () => {
    const { a, b, sync } = pair(base());
    edit(a, (p) => { p.clips[0].start = 3; }); edit(b, (p) => { p.clips[0].op = 50; }); sync();
    expect(readProject(a)).toEqual(readProject(b));
    expect(readProject(a).clips[0]).toMatchObject({ start: 3, op: 50 });
  });
  it('追加・削除・並べ替えが重なっても、同じ並びになる', () => {
    const { a, b, sync } = pair(base());
    edit(a, (p) => { p.clips.splice(1, 0, clip('na', 30) as never); p.tracks.unshift({ id: 'V3', kind: 'v', h: 48 }); });
    edit(b, (p) => { p.clips.splice(1, 0, clip('nb', 40) as never); p.clips = p.clips.filter((c) => c.id !== 'c3'); p.tracks.reverse(); });
    sync();
    const x = readProject(a);
    expect(x).toEqual(readProject(b));
    expect(x.clips.map((c) => c.id)).toEqual(['c1', 'na', 'nb', 'c2']);
    expect(x.tracks.map((t) => t.id).sort()).toEqual(['A1', 'V1', 'V2', 'V3']);
  });
  it('消したクリップを、もう 1 人が変えても、消えたまま', () => {
    const { a, b, sync } = pair(base());
    edit(a, (p) => { p.clips = p.clips.filter((c) => c.id !== 'c2'); }); edit(b, (p) => { p.clips[1].vol = -6; }); sync();
    expect(readProject(a).clips.map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(readProject(b)).toEqual(readProject(a));
  });
  it('項目を消すと、文書からも消える', () => {
    const { a, b, sync } = pair(base());
    edit(a, (p) => { delete p.clips[0].kf; delete p.settings; }); sync();
    expect(readProject(b).clips[0].kf).toBeUndefined(); expect('settings' in readProject(b)).toBe(false);
  });
  it('でたらめな編集を続けても、2 人の中身がそろう', () => {
    let s = 7; const rnd = (n: number) => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; };
    const { a, b, sync } = pair(base()); let id = 0;
    for (let r = 0; r < 60; r++) {
      for (const d of [a, b]) for (let k = rnd(4); k >= 0; k--) edit(d, (p) => {
        const c = p.clips, i = c.length ? rnd(c.length) : 0;
        if (!c.length || rnd(4) === 0) c.splice(i, 0, clip('r' + id++, rnd(100)) as never);
        else if (rnd(4) === 0) c.splice(i, 1);
        else if (rnd(2)) c.splice(rnd(c.length), 0, c.splice(i, 1)[0]);
        else c[i].x = rnd(200);
      });
      sync();
      expect(readProject(a)).toEqual(readProject(b));
    }
  });
  it('並び順の番号：動かしたものだけ変え、狭くなったら付け直す', () => {
    expect(orders([0, 1, null, 2])).toEqual([0, 1, 1.5, 2]);
    expect(orders([2, 0, 1])).toEqual([-1, 0, 1]);
    expect(orders([null, null])).toEqual([0, 1]);
    expect(orders([0, null, 1e-9])).toEqual([0, 1, 2]);
  });
  it('PC ごとの値（保存先の場所・サムネイル）は送らず、手元のものを使う', () => {
    const d = new Y.Doc(), p = { v: 2, saveFile: 'C:\\me\\a.matsuko', saveId: 's1', media: [{ id: 'm1', n: 'a', thumb: 'T' }], tracks: [], clips: [] } as unknown as Project;
    writeProject(d, p);
    const sent = JSON.stringify([...d.share.values()].map((v) => (v as unknown as Y.Map<unknown>).toJSON()));
    expect(sent).not.toMatch(/saveFile|saveId|thumb/);
    expect(readProject(d, p)).toEqual(p);
  });
  it('手元の内容が文書と違うか：PC ごとの項目は比べず、文書は変えない', () => {
    const d = new Y.Doc(), p = base(); writeProject(d, p, 'x'); const sv = Y.encodeStateVector(d).join();
    const q = J(p); (q.media[0] as any).path = 'D:/b.mp4'; expect(differs(d, q)).toBe(false);
    q.clips[0].start += 1; expect(differs(d, q)).toBe(true); expect(Y.encodeStateVector(d).join()).toBe(sv);
    const r = J(p); r.media.pop(); expect(differs(d, r)).toBe(true);
  });
});
