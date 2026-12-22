import { describe, expect, it } from 'vitest';
import { CoMedia, PART, type Note } from './coMedia';

const tick = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 0)); };
const data = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + (i >> 9)) & 255);
const eq = (a: Uint8Array | undefined, b: Uint8Array) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);
/** 人の集まり。番号は 1 から */
class Net {
  all = new Map<number, { cm: CoMedia; has: Map<string, Uint8Array>; prog: number[] }>(); dead = new Set<number>(); parts = 0; hook: (() => void) | null = null;
  add(id: number, files: Record<string, Uint8Array> = {}) {
    const o = { has: new Map(Object.entries(files)), prog: [] as number[], cm: null as unknown as CoMedia };
    o.cm = new CoMedia({
      peers: () => [...this.all.keys()].filter((k) => k !== id && !this.dead.has(k)),
      note: (to: number, n: Note) => { if (!this.dead.has(to) && !this.dead.has(id)) setTimeout(() => void this.all.get(to)?.cm.note(id, n)); },
      part: (to, r, b) => { this.parts++; this.hook?.(); if (!this.dead.has(id)) setTimeout(() => this.all.get(to)?.cm.part(id, r, b)); },
      source: async (m) => { const b = o.has.get(m); return b ? { size: b.length, read: async (a, c) => b.slice(a, c) } : null; },
      sink: (m, size) => { const t = new Uint8Array(size); return { write: async (b, at) => { t.set(b, at); }, end: async () => { o.has.set(m, t); } }; },
      progress: (_, p) => { o.prog.push(p); },
    });
    this.all.set(id, o);
    return o;
  }
}
describe('素材の受け渡し', () => {
  it('持っている人から、大きなファイルをそのまま受け取る', async () => {
    const net = new Net(), f = data(PART * 4 + 123); net.add(1); net.add(2, { m1: f }); const c = net.add(3);
    c.cm.want(['m1']); await tick();
    expect(eq(c.has.get('m1'), f)).toBe(true); expect(net.parts).toBe(5); expect(c.prog[c.prog.length - 1]).toBe(1);
  });
  it('途中で相手が抜けたら、ほかの人から受け取り直す', async () => {
    const net = new Net(), f = data(PART * 6); net.add(1, { m1: f }); net.add(2, { m1: f }); const c = net.add(3);
    net.hook = () => { if (net.parts === 2) net.dead.add(1); };
    c.cm.want(['m1']); await tick(); expect(c.has.has('m1')).toBe(false);
    c.cm.want(['m1']); await tick(); expect(eq(c.has.get('m1'), f)).toBe(true);
  });
  it('だれも持っていなければ見込みなしになり、あとから持つと受け取れる', async () => {
    const net = new Net(), a = net.add(1), c = net.add(2);
    expect(c.cm.hope('m1')).toBe(true);
    c.cm.want(['m1']); await tick(); expect(c.cm.hope('m1')).toBe(false);
    a.has.set('m1', data(10)); c.cm.want(['m1'], Date.now() + 40000); await tick();
    expect(eq(c.has.get('m1'), data(10))).toBe(true);
  });
  it('2 人が別々の素材を足しても、お互いにそろう', async () => {
    const net = new Net(), a = net.add(1, { x: data(5000) }), b = net.add(2, { y: data(PART + 1), z: data(3), w: data(9) });
    a.cm.want(['y', 'z', 'w']); b.cm.want(['x']); await tick();
    expect([a.has.size, b.has.size]).toEqual([4, 4]); expect(eq(a.has.get('y'), data(PART + 1))).toBe(true);
  });
});
