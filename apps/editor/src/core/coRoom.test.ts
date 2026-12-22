import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { readProject, writeProject } from './coDoc';
import { CoRoom, MINE } from './coRoom';
import type { Project } from './model';

/** collab/worker/src/edit.js と同じ動きの、小さな部屋 */
class Hub {
  doc = new Y.Doc(); ep = ''; n = 0; socks: { id: number; w: boolean; s: unknown; r: CoRoom }[] = []; log: string[] = [];
  join(r: CoRoom, w = true) {
    const me = { id: ++this.n, w, s: null as unknown, r };
    const others = () => this.socks.filter((x) => x !== me);
    r.opened({ close: () => this.leave(r), send: (d) => {
      if (typeof d !== 'string') {
        if (!w) { r.receive(JSON.stringify({ k: 'deny', r: 'perm' })); return; }
        this.log.push('u'); Y.applyUpdate(this.doc, d.slice(1));
        if (!this.ep) { this.ep = 'e' + this.n; this.socks.forEach((x) => x.r.receive(JSON.stringify({ k: 'open', ep: this.ep }))); } else others().forEach((x) => x.r.receive(d));
        return;
      }
      const m = JSON.parse(d);
      if (m.k === 'aw') { me.s = m.s; others().forEach((x) => x.r.receive(JSON.stringify({ k: 'aw', id: me.id, w, s: m.s }))); }
      if (m.k === 'sync') { r.receive(Uint8Array.of(0, ...Y.encodeStateAsUpdate(this.doc, Uint8Array.from(atob(m.sv), (c) => c.charCodeAt(0))))); r.receive(JSON.stringify({ k: 'synced', sv: btoa(String.fromCharCode(...Y.encodeStateVector(this.doc))) })); }
      if (m.k === 'seed' && !this.ep) r.receive(JSON.stringify({ k: 'seed' }));
    } });
    const peers = this.socks.map((x) => ({ id: x.id, w: x.w, s: x.s }));
    this.socks.push(me);
    r.receive(JSON.stringify({ k: 'hello', id: me.id, w, ep: this.ep, peers }));
    others().forEach((x) => x.r.receive(JSON.stringify({ k: 'aw', id: me.id, w, s: null })));
  }
  leave(r: CoRoom) {
    const m = this.socks.find((x) => x.r === r); if (!m) return;
    this.socks = this.socks.filter((x) => x !== m); r.closed();
    this.socks.forEach((x) => x.r.receive(JSON.stringify({ k: 'gone', id: m.id })));
  }
  wipe() { this.doc = new Y.Doc(); this.ep = ''; }
}
const proj = (...starts: number[]) => ({ v: 2, media: [], tracks: [{ id: 'V1', kind: 'v', h: 40 }], clips: starts.map((s, i) => ({ id: 'c' + i, tr: 'V1', type: 'title', start: s, in: 0, out: 1 })) }) as unknown as Project;
function man(p: Project) {
  const o = { p, hold: false, firsts: 0, room: null as unknown as CoRoom, edit(f: (p: Project) => void) { o.room.undo?.stopCapturing(); f(o.p); if (o.room.phase === 'live') writeProject(o.room.doc!, o.p, MINE); } };
  o.room = new CoRoom({ connect() { /* 試験では手でつなぐ */ }, hold: () => o.hold, seed: (d) => { writeProject(d, o.p, 'seed'); }, flush: () => { writeProject(o.room.doc!, o.p, MINE); }, apply: (f) => { if (f) o.firsts++; o.p = readProject(o.room.doc!, o.p); } });
  return o;
}
const st = (p: Project) => p.clips.map((c) => c.start);

describe('同時編集の部屋', () => {
  it('1 人のあいだは中身を送らず、2 人目が来たら先の人の中身になる', () => {
    const h = new Hub(), a = man(proj(1, 5)), b = man(proj(9));
    h.join(a.room);
    a.edit((p) => { p.clips[0].start = 2; });
    expect(a.room.phase).toBe('alone'); expect(h.log).toEqual([]);
    h.join(b.room);
    expect([a.room.phase, b.room.phase]).toEqual(['live', 'live']);
    expect(st(b.p)).toEqual([2, 5]); expect(b.firsts).toBe(1); expect(a.firsts).toBe(0);
    expect([a.room.lead(), b.room.lead()]).toEqual([true, false]);
  });
  it('別々のクリップを動かすと、両方が残る', () => {
    const h = new Hub(), a = man(proj(1, 5)), b = man(proj());
    h.join(a.room); h.join(b.room);
    a.edit((p) => { p.clips[0].start = 3; }); b.edit((p) => { p.clips[1].start = 7; });
    expect(st(a.p)).toEqual([3, 7]); expect(st(b.p)).toEqual([3, 7]);
  });
  it('ドラッグ中に届いた変更は、終わってから入り、戻されない', () => {
    const h = new Hub(), a = man(proj(1, 5)), b = man(proj());
    h.join(a.room); h.join(b.room);
    a.hold = true; a.p.clips[0].start = 4;
    b.edit((p) => { p.clips[1].start = 8; });
    expect(st(a.p)).toEqual([4, 5]);
    a.hold = false; a.room.drain();
    expect(st(a.p)).toEqual([4, 8]); expect(st(b.p)).toEqual([4, 8]);
  });
  it('元に戻すと、自分の変更だけが戻る', () => {
    const h = new Hub(), a = man(proj(1, 5)), b = man(proj());
    h.join(a.room); h.join(b.room);
    a.edit((p) => { p.clips[0].start = 3; }); a.edit((p) => { p.clips[0].start = 4; }); b.edit((p) => { p.clips[1].start = 7; });
    a.room.undo!.undo(); a.p = readProject(a.room.doc!, a.p);
    expect(st(a.p)).toEqual([3, 7]); expect(st(b.p)).toEqual([3, 7]);
    a.room.undo!.redo();
    expect(st(b.p)).toEqual([4, 7]);
  });
  it('切れていたあいだの変更は、つなぎ直すと合わさる', () => {
    const h = new Hub(), a = man(proj(1, 5)), b = man(proj());
    h.join(a.room); h.join(b.room);
    h.leave(b.room);
    a.edit((p) => { p.clips[0].start = 3; });
    b.p.clips[1].start = 9; writeProject(b.room.doc!, b.p, MINE);
    h.join(b.room);
    expect(st(a.p)).toEqual([3, 9]); expect(st(b.p)).toEqual([3, 9]); expect(b.firsts).toBe(1);
  });
  it('部屋が作り直されていたら、古い文書を混ぜずに受け取り直す', () => {
    const h = new Hub(), a = man(proj(1)), b = man(proj()), c = man(proj(20)), d = man(proj());
    h.join(a.room); h.join(b.room); h.leave(b.room); h.leave(a.room); h.wipe();
    h.join(c.room); h.join(d.room); h.join(a.room);
    expect(st(a.p)).toEqual([20]); expect(st(c.p)).toEqual([20]);
  });
  it('閲覧者は中身を入れず、変更も送らない', () => {
    const h = new Hub(), v = man(proj(9)), a = man(proj(1)), b = man(proj());
    h.join(v.room, false); h.join(a.room);
    expect(v.room.lead()).toBe(false); expect(st(v.p)).toEqual([1]);
    h.join(b.room);
    v.edit((p) => { p.clips[0].start = 50; });
    a.edit((p) => { p.clips[0].start = 2; });
    expect(st(b.p)).toEqual([2]);
  });
});
