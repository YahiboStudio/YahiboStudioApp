import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { SECS, SwDoc, blankSecs, diffText, shiftPos, decCur, encCur } from './swDoc';

const mk = () => {
  const log: string[] = [];
  const d = new SwDoc({ changed: (s) => log.push('c:' + [...s]), dirty: (s) => log.push('d:' + [...s]), denied: (w) => log.push('x:' + w), phase: (o) => log.push('p:' + o) });
  d.write = [...SECS];
  return { d, log };
};
const link = (a: SwDoc, b: SwDoc) => {
  Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)), 'remote');
  Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc)), 'remote');
};

describe('swDoc', () => {
  it('差分はサロゲートペアを分けない', () => {
    expect(diffText('a😀b', 'a😁b')).toEqual({ at: 1, del: 2, ins: '😁' });
    expect(shiftPos('abc', 'XXabc', 2)).toBe(4);
  });
  it('2 人が同じ欄・別の欄を書いても、両方残る', () => {
    const a = mk().d, b = mk().d;
    a.load(blankSecs('番組')); link(a, b); b.ready = true;
    const id = a.read('scenes')[0].id;
    a.set('scenes', id, 't', '朝のシーン 1');
    b.set('scenes', id, 't', 'シーン 1 の外観');
    b.set('plan', '', 'len', '8分');
    link(a, b);
    expect(a.read('scenes')[0].t).toBe('朝のシーン 1 の外観');
    expect(a.read('plan').len).toBe('8分');
    expect(b.read('scenes')).toEqual(a.read('scenes'));
  });
  it('変換を待っていた欄は、そのあいだの変更を残して入れる', () => {
    const { d } = mk();
    d.load(blankSecs('番組'));
    d.set('plan', '', 'over', '商店街');
    d.set('plan', '', 'over', '【済】商店街');
    d.set('plan', '', 'over', '商店街の一日', '商店街');
    expect(d.get('plan', '', 'over')).toBe('【済】商店街の一日');
  });
  it('足す・動かす・消す・元に戻す。形は Scenario Writer と同じ', () => {
    const { d, log } = mk();
    d.load(blankSecs('番組'));
    d.add('cast', { id: 'c1', role: '店主', scenes: ['s'] }); d.undo.stopCapturing();
    d.add('cast', { id: 'c2', role: '客', scenes: [] }); d.undo.stopCapturing();
    d.move('cast', 'c2', 'c1'); d.undo.stopCapturing();
    expect(d.read('cast').map((x: any) => x.id)).toEqual(['c2', 'c1']);
    const m = d.doc.getArray<Y.Map<unknown>>('cast').get(0);
    expect(m.get('role')).toBeInstanceOf(Y.Text);
    expect(m.get('id')).toBe('c2');
    d.remove('cast', 'c1');
    d.undo.undo(); d.undo.undo();
    expect(d.read('cast').map((x: any) => x.id)).toEqual(['c1', 'c2']);
    expect(log).toContain('d:cast');
    expect(log).toContain('c:cast');
  });
  it('カーソルの知らせ', () => {
    const { d } = mk(), out: Uint8Array[] = [];
    d.load(blankSecs('あ番組')); d.on = true; d.opened({ send: (b) => { out.push(b); }, close() {} }); d.on = true; out.length = 0;
    const me = { name: '佐藤', cur: { sec: 'plan', id: null, f: 'title', a: d.rel('plan', '', 'title', 1) } };
    d.setMe(me); expect(out.length).toBe(0); // 1 人のあいだは送らない
    d.receive(encCur([[4294967290, 1, { name: '田中' }]]));
    expect(d.peers.get(4294967290)?.st.name).toBe('田中');
    expect(decCur(out[0])).toEqual([[d.doc.clientID, 1, JSON.parse(JSON.stringify(me))]]);
    d.edit(() => (d.doc.getMap('plan').get('title') as Y.Text)?.insert?.(0, 'XY'));
    d.receive(encCur([[4294967290, 2, null]])); expect(d.peers.size).toBe(0);
    d.receive(new Uint8Array([1, 200, 5])); expect(d.peers.size).toBe(0);
  });
  it('書けない部分は変えない', () => {
    const { d } = mk();
    d.load(blankSecs('番組')); d.write = ['memos'];
    expect(d.set('plan', '', 'title', 'x')).toBe(false);
    d.add('rows', { id: 'r' });
    expect(d.read('plan').title).toBe('番組');
    expect(d.read('rows')).toEqual([]);
  });
});
