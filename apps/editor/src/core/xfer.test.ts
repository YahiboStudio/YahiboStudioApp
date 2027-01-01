import { describe, expect, it } from 'vitest';
import { Xfer } from './xfer';
const tick = () => new Promise((r) => setTimeout(r, 0));
describe('転送の順番待ち', () => {
  it('場所ごとに決めた数まで動かし、終わったら次へ', async () => {
    const X = new Xfer(() => {}), ok: (() => void)[] = []; for (let i = 0; i < 3; i++) X.add({ n: 'a' + i, dir: 'up', where: 'od', size: 10, run: () => new Promise<void>((r) => ok.push(r)) });
    X.add({ n: 'b', dir: 'up', where: 'gd', run: () => new Promise<void>((r) => ok.push(r)) });
    expect(X.list.map((j) => j.st)).toEqual(['run', 'wait', 'wait', 'run']); ok[0](); await tick(); expect(X.list.map((j) => j.st)).toEqual(['done', 'run', 'wait', 'run']); expect(X.list[0].d).toBe(10); expect(X.busy).toBe(3);
  });
  it('失敗したものをやり直す・取り消す', async () => {
    let n = 0; const e: boolean[] = [], X = new Xfer(() => {}); const id = X.add({ n: 'a', dir: 'up', where: 'od', run: () => n++ ? Promise.resolve() : Promise.reject(new Error('切れました')), end: (k) => e.push(k) });
    await tick(); expect(X.bad).toBe(1); expect(X.list[0].msg).toBe('切れました'); X.retry(id); await tick(); expect(X.list[0].st).toBe('done'); expect(e).toEqual([false, true]);
    X.add({ n: 'r', dir: 'up', where: 'od', run: () => new Promise(() => {}) }); const w = X.add({ n: 'w', dir: 'up', where: 'od', run: () => Promise.resolve() }); X.drop(w); expect(X.list[2].st).toBe('stop');
  });
});
