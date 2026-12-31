import { describe, expect, it } from 'vitest';
import { fileKey, sendKept, sendParts, type Put } from './upSend';
const K = 320 * 1024, G = 256 * 1024, wait = async () => { };
/** 送られた分をためる仮のサーバー。fail(n) が真なら、その回の通信が切れる（lost は届いてから切れる） */
function srv(kind: 'od' | 'gd', total: number, fail: (n: number) => '' | 'cut' | 'lost' | number = () => '') {
  const got = new Uint8Array(total); let have = 0, n = 0, sent = 0, gone = false;
  const st = () => kind === 'od' ? new Response(JSON.stringify({ nextExpectedRanges: [have + '-'] }), { status: 200 }) : { status: 308, ok: false, headers: new Headers(have ? { range: 'bytes=0-' + (have - 1) } : {}) } as Response;
  const put: Put = async (o) => {
    const f = fail(++n); if (f === 'cut') throw new TypeError('x'); if (typeof f === 'number') return new Response('', { status: f });
    if (gone) return new Response('', { status: 404 });
    const cr = (o.headers || {})['Content-Range'] || '';
    if (o.method === 'GET' || cr.startsWith('bytes */')) return have === total && kind === 'gd' ? new Response('{"id":"a"}') : st();
    const [a, b] = cr.replace('bytes ', '').split('/')[0].split('-').map(Number);
    if (a !== have) return new Response('', { status: 416 });
    const u = new Uint8Array(await o.body!.arrayBuffer()); expect(u.length).toBe(b - a + 1); got.set(u, a); have = b + 1; sent += u.length;
    if (have === total && kind === 'od') gone = true;
    if (f === 'lost') throw new TypeError('x');
    if (have === total) return new Response('{"id":"a"}', { status: 201 });
    return kind === 'od' ? new Response(JSON.stringify({ nextExpectedRanges: [have + '-'] }), { status: 202 }) : st();
  };
  return { put, got, sent: () => sent, drop: () => { gone = true; } };
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const data = (n: number) => { const u = new Uint8Array(n); for (let i = 0; i < n; i++) u[i] = (i * 31 + (i >> 9)) & 255; return u; };
describe('分けて送る', () => {
  for (const kind of ['od', 'gd'] as const) {
    const U = kind === 'od' ? K : G, D = data(U * 9 + 123), blob = new Blob([D]);
    it(kind + '：何度も途切れても、続きから送って中身が同じ', async () => {
      const s = srv(kind, D.length, (n) => (n % 3 === 0 ? 'cut' : n % 5 === 0 ? 'lost' : n === 7 ? 503 : ''));
      const r = await sendParts({ kind, blob, put: s.put, chunk: U * 2, min: U, wait, done: async () => ({ id: 'a' }) });
      expect((await r.json()).id).toBe('a'); expect(same(s.got, D)).toBe(true); expect(s.sent()).toBe(D.length);
    });
    it(kind + '：最後の返事だけを落としても、二重に送らない', async () => {
      const s = srv(kind, D.length, (n) => (n === 1 ? 'lost' : ''));
      const r = await sendParts({ kind, blob, put: s.put, chunk: U * 20, wait, done: async () => ({ id: 'a' }) });
      expect((await r.json()).id).toBe('a'); expect(s.sent()).toBe(D.length);
    });
    it(kind + '：ずっと通じなければ、あきらめる', async () => {
      const s = srv(kind, D.length, () => 'cut'); await expect(sendParts({ kind, blob, put: s.put, chunk: U, wait })).rejects.toThrow(TypeError);
    });
    it(kind + '：もう一度送ると、続きから。受付が切れていれば、はじめから', async () => {
      const m: Record<string, string> = {}, st = { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => { m[k] = v; } };
      let bad = true, made = 0; const s = srv(kind, D.length, (n) => (bad && n > 3 ? 'cut' : ''));
      const run = (x: typeof s) => sendKept('k', async () => 'u' + ++made, () => ({ kind, blob, put: x.put, chunk: U, wait, tries: 1 }), st);
      await expect(run(s)).rejects.toThrow(); bad = false; expect((await (await run(s)).json()).id).toBe('a');
      expect(made).toBe(1); expect(s.sent()).toBe(D.length); expect(same(s.got, D)).toBe(true); expect(m['yahibo.up']).toBe('{}');
      bad = true; const a = srv(kind, D.length, (n) => (bad && n > 2 ? 'cut' : '')); await expect(run(a)).rejects.toThrow(); bad = false; a.drop();
      let k = 0; const b = srv(kind, D.length), mix = { ...b, put: (o: Parameters<Put>[0]) => (k++ ? b.put(o) : a.put(o)) } as typeof s;
      expect((await (await run(mix)).json()).id).toBe('a'); expect(made).toBe(3);
    });
  }
  it('その場で作ったデータは覚えない', () => { expect(fileKey('od', new Blob(['a']))).toBe(''); });
});
