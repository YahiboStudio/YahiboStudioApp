// クラウドとの転送の順番待ち（画面には触らない）。向きと場所ごとに決めた数まで同時に動かし、失敗したものはやり直せる
export type Dir = 'up' | 'down';
export interface Job { id: number; n: string; dir: Dir; where: string; size: number; once?: boolean; d: number; st: 'wait' | 'run' | 'done' | 'err' | 'stop'; msg: string; at: number }
interface Item extends Job { lane: string; run: (onp: (d: number, t: number) => void) => Promise<unknown>; end?: (ok: boolean, e?: unknown) => void }
export interface Add { n: string; dir: Dir; where: string; size?: number; /** やり直しを、呼んだ側で行うもの */ once?: boolean; lane?: string; run: Item['run']; end?: Item['end'] }
const KEEP = 60;
export class Xfer {
  list: Item[] = []; private no = 0;
  constructor(private changed: () => void, private max: Record<Dir, number> = { up: 1, down: 3 }, private ready: () => boolean = () => true) { }
  add(a: Add): number {
    const j: Item = { id: ++this.no, n: a.n, dir: a.dir, where: a.where, size: a.size || 0, d: 0, st: 'wait', msg: '', at: Date.now(), lane: a.dir + '|' + (a.lane || a.where), run: a.run, end: a.end, once: a.once };
    this.list.push(j); this.trim(); this.pump(); return j.id;
  }
  /** 終わったものは新しい順に KEEP 件まで残す */
  private trim() { const old = this.list.filter((j) => j.st === 'done' || j.st === 'stop'); old.slice(0, Math.max(0, old.length - KEEP)).forEach((j) => { this.list.splice(this.list.indexOf(j), 1); }); }
  pump() {
    if (this.ready()) for (const j of this.list) if (j.st === 'wait' && this.list.filter((x) => x.st === 'run' && x.lane === j.lane).length < this.max[j.dir]) this.go(j);
    this.changed();
  }
  private go(j: Item) {
    j.st = 'run'; j.d = 0; j.msg = ''; let p: Promise<unknown>;
    const fin = (ok: boolean, e?: unknown) => { j.at = Date.now(); j.st = ok ? 'done' : 'err'; if (ok && j.size) j.d = j.size; if (!ok) j.msg = String((e as Error)?.message || e || ''); try { j.end?.(ok, e); } finally { this.trim(); this.pump(); } };
    try { p = Promise.resolve(j.run((d, t) => { if (j.st !== 'run') return; j.d = d; if (t) j.size = t; this.changed(); })); } catch (e) { p = Promise.reject(e); }
    p.then(() => fin(true), (e) => fin(false, e));
  }
  /** 失敗したもの（id なしなら全部）をやり直す */
  retry(id?: number) { this.list.forEach((j) => { if (j.st === 'err' && !j.once && (!id || j.id === id)) { j.st = 'wait'; j.msg = ''; } }); this.pump(); }
  /** まだ始めていないものを取り消す。失敗したものは一覧から消す */
  drop(id: number) { const j = this.list.find((x) => x.id === id); if (!j || j.st === 'run') return; if (j.st === 'wait') { j.st = 'stop'; } else this.list.splice(this.list.indexOf(j), 1); this.pump(); }
  get busy() { return this.list.filter((j) => j.st === 'run' || j.st === 'wait').length; }
  get bad() { return this.list.filter((j) => j.st === 'err').length; }
}
