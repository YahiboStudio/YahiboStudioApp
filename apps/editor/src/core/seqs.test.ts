import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { Clip, Project } from './model';
import { emptyProject } from './project';
import { MAIN, addSeq, canon, delSeq, nameSeq, openSeq, putBody, seqBody, seqList, setLock } from './seqs';
import { readProject, writeProject } from './coDoc';
import { restoreFrom, sameContent, slimForSnapshot, summarize } from './history';
import { applyOps, useCounts } from './projMedia';
import { isUsed, isUsedHere } from './timeline';

const clip = (id: string, m = 'm1', out = 5): Clip => ({ id, tr: 'V1', type: 'media', m, start: 0, in: 0, out }) as Clip;
const make = (): Project => ({ ...emptyProject(), media: [{ id: 'm1', n: 'a', k: '映像', d: 9 }, { id: 'm2', n: 'b', k: '映像', d: 9 }] as never, clips: [clip('c1')], buses: [{ id: 'B1' }] as never, pin: 1 });
const j = (x: unknown) => JSON.parse(JSON.stringify(x));

describe('複数のシーケンス', () => {
  it('増やすまでは、プロジェクトの形が変わらない', () => { const p = make(), b = j(p); openSeq(p, 'x'); expect(canon(p)).toBe(p); expect(p).toEqual(b); expect(seqList(p).length).toBe(1); expect(p).toEqual(b); });
  it('追加・切り替えで、中身が混ざらない', () => {
    const p = make(), b = j(p); addSeq(p, 'S2', '二');
    expect(p.seq).toBe('S2'); expect(p.clips).toEqual([]); expect(p.buses).toBeUndefined(); expect(p.pin).toBeUndefined();
    p.clips.push(clip('c2', 'm2')); openSeq(p, MAIN);
    expect(p.clips).toEqual(b.clips); expect(p.buses).toEqual(b.buses); expect(p.pin).toBe(1);
    expect(p.seqs!.map((s) => s.clips?.length)).toEqual([undefined, 1]);
    expect(p.seqs![0].tracks).toBeUndefined();
  });
  it('複製は別のもの・となりに入る。削除は最後の 1 つを残す', () => {
    const p = make(); addSeq(p, 'S2', '二'); addSeq(p, 'S3', '写し', MAIN);
    expect(p.seqs!.map((s) => s.id)).toEqual(['S1', 'S3', 'S2']); p.clips[0].out = 9; openSeq(p, MAIN); expect(p.clips[0].out).toBe(5);
    expect(delSeq(p, MAIN)).toBe(true); expect(p.seq).toBe('S3'); expect(p.clips[0].out).toBe(9);
    expect(delSeq(p, 'S2')).toBe(true); expect(delSeq(p, 'S3')).toBe(false); expect(p.seqs!.length).toBe(1);
  });
  it('同時編集の文書：往復して同じ・別のシーケンスを同時に変えても残る・はじめのものを消しても残る', () => {
    const a = make(); addSeq(a, 'S2', '二'); a.clips.push(clip('c2', 'm2')); nameSeq(a, 'S2', '予告');
    const d1 = new Y.Doc(), d2 = new Y.Doc(); writeProject(d1, a); Y.applyUpdate(d2, Y.encodeStateAsUpdate(d1));
    const get = (d: Y.Doc, id: string) => { const p = readProject(d); openSeq(p, id); return p; };
    expect(j(get(d2, 'S2'))).toEqual(j(a));
    expect(writeProject(d1, a)).toBe(false); openSeq(a, MAIN); expect(writeProject(d1, a)).toBe(false);
    const b = get(d2, 'S2'); a.clips[0].start = 7; b.clips[0].start = 3; b.tracks[0].name = 'x';
    writeProject(d1, a); writeProject(d2, b);
    const u1 = Y.encodeStateAsUpdate(d1), u2 = Y.encodeStateAsUpdate(d2); Y.applyUpdate(d1, u2); Y.applyUpdate(d2, u1);
    expect(j(readProject(d1))).toEqual(j(readProject(d2)));
    const r = get(d1, 'S2'); expect(r.clips[0].start).toBe(3); expect(r.tracks[0].name).toBe('x'); openSeq(r, MAIN); expect(r.clips[0].start).toBe(7);
    delSeq(r, MAIN); writeProject(d1, r); const z = get(d1, 'S9'); expect(z.seq).toBe('S2'); expect(z.clips[0].start).toBe(3); expect(j(z)).toEqual(j(r));
  });
  it('履歴：開いているシーケンスだけの違いは同じ中身。戻すと全部戻る。増やす前の写しは、はじめだけ戻す', () => {
    const p = make(), old = slimForSnapshot(p); addSeq(p, 'S2', '二'); p.clips.push(clip('c2', 'm2'));
    const s = slimForSnapshot(p); expect(summarize(p)).toContain('シーケンス 2・クリップ 2'); expect(sameContent(s, slimForSnapshot(p))).toBe(true);
    openSeq(p, MAIN); expect(sameContent(s, slimForSnapshot(p))).toBe(true); p.clips = []; expect(sameContent(s, slimForSnapshot(p))).toBe(false);
    p.media = p.media.slice(0, 1); const r = restoreFrom(p, s); expect(r.dropped).toBe(1); expect(r.project.seq).toBe('S2'); openSeq(r.project, MAIN); expect(r.project.clips.length).toBe(1); expect(r.project.buses).toEqual([{ id: 'B1' }]);
    openSeq(p, 'S2'); const q = restoreFrom(p, old).project; expect(q.seq).toBe(MAIN); expect(q.clips.length).toBe(1); expect(q.seqs!.length).toBe(2);
    delSeq(p, 'S2'); expect(restoreFrom(p, s).project.seqs!.length).toBe(2);
  });
  it('素材：ほかのシーケンスで使っていれば使用中。差し替え・削除は全部に効く', () => {
    const p = make(); addSeq(p, 'S2', '二'); p.clips.push(clip('c2', 'm2'));
    expect(isUsed(p, p.media[0])).toBe(true); expect(isUsedHere(p, p.media[0])).toBe(false); expect(useCounts(p)).toEqual({ m1: 1, m2: 1 });
    expect(applyOps(p, [{ t: 'swap', from: 'm1', to: 'm2' }]).clips).toBe(1); expect(useCounts(p)).toEqual({ m1: 0, m2: 2 });
    expect(applyOps(p, [{ t: 'rm', ids: ['m2'] }]).clips).toBe(2); openSeq(p, MAIN); expect(p.clips).toEqual([]);
  });
  it('ロック：文書で往復・複製に付かない・履歴の復元で変わらない・中身を戻せる（消えていても）', () => {
    const p = make(), b = j(p); setLock(p, MAIN, { pid: 'u1', n: '佐藤' }); setLock(p, MAIN, null); expect(p.seqs).toEqual([{ id: MAIN, name: 'シーケンス 1' }]);
    addSeq(p, 'S2', '二'); const s = slimForSnapshot(p); setLock(p, MAIN, { pid: 'u1', n: '佐藤' });
    const d = new Y.Doc(); writeProject(d, p); expect(j(readProject(d).seqs![0])).toEqual({ id: MAIN, name: 'シーケンス 1', lk: { pid: 'u1', n: '佐藤' } }); setLock(p, MAIN, null); writeProject(d, p); expect(readProject(d).seqs![0].lk).toBeUndefined(); setLock(p, MAIN, { pid: 'u1', n: '佐藤' });
    addSeq(p, 'S3', '写し', MAIN); expect(p.seqs!.map((x) => !!x.lk)).toEqual([true, false, false]);
    expect(restoreFrom(p, s).project.seqs![0].lk!.pid).toBe('u1'); expect(restoreFrom(p, slimForSnapshot(b)).project.seqs![0].lk!.pid).toBe('u1');
    const one = { ...make() }; setLock(one, MAIN, { pid: 'u1', n: '' }); expect(restoreFrom(one, slimForSnapshot(b)).project.seqs![0].lk!.pid).toBe('u1');
    const body = seqBody(p, MAIN)!, meta = p.seqs![0], t = JSON.stringify(body); p.seqs = p.seqs!.map((x) => (x.id === MAIN ? { ...x, clips: [] } : x)); putBody(p, meta, JSON.parse(t)); expect(JSON.stringify(seqBody(p, MAIN))).toBe(t);
    openSeq(p, MAIN); p.clips[0].start = 9; delete p.pin; putBody(p, meta, JSON.parse(t)); expect(JSON.stringify(seqBody(p, MAIN))).toBe(t); expect(p.pin).toBe(1);
    delSeq(p, MAIN); putBody(p, meta, JSON.parse(t)); expect(JSON.stringify(seqBody(p, MAIN))).toBe(t); expect(p.seqs!.length).toBe(3);
  });
});
