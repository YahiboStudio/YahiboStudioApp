// 共同作業（段階 C3）：足りない素材のファイルを、持っている人から受け取る。画面には触らない（ui/collab.ts が使う）。
// - 編集できる人に、素材を持っているかを聞く（q）→ 持っている人（h）・持っていない人（n）
// - 最初に「持っている」と答えた人に、1MB ずつ頼む（g）。届くのを待ってから次を頼むので、遅い回線でもたまらない
// - サーバーは渡すだけで、保存しない。途中で相手が抜けたら、ほかの人に聞き直す

export interface Note { t: 'q' | 'h' | 'n' | 'g' | 'e'; m: string; size?: number; th?: string; r?: number; a?: number; b?: number }
export interface Source { size: number; th?: string; read(a: number, b: number): Promise<Uint8Array> }
export interface Sink { write(b: Uint8Array, at: number): Promise<void>; end(): Promise<void> }
export interface MediaHooks {
  /** 編集できる、つながっている人の番号 */
  peers(): number[];
  note(to: number, n: Note): void;
  part(to: number, req: number, b: Uint8Array): void;
  /** 手元にある素材（なければ null） */
  source(id: string): Promise<Source | null>;
  /** 受け取ったものを置く所 */
  sink(id: string, size: number, th?: string): Sink;
  progress(id: string, p: number): void;
}
interface Job {
  id: string; said: Map<number, Note | null>; from: number; size: number; at: number; asked: number; sink: Sink | null;
  /** 頼んだもの：番号 → 始まりの位置 */
  reqs: Map<number, number>;
  /** 順番待ちの、届いたもの */
  got: Map<number, Uint8Array>;
  put: number; writing: boolean; last: number; fails: number;
}
export const PART = 1024 * 1024;
const AHEAD = 3, SILENT = 20000, JOBS = 2, AGAIN = 30000, MAX_FAILS = 5;

export class CoMedia {
  private h: MediaHooks;
  private jobs = new Map<string, Job>();
  private wants: string[] = [];
  private n = 0;
  constructor(h: MediaHooks) { this.h = h; }

  /** 足りない素材。定期的に呼ぶ */
  want(ids: string[], now = Date.now()) {
    this.wants = ids;
    for (const id of [...this.jobs.keys()]) if (ids.indexOf(id) < 0) this.jobs.delete(id);
    const peers = this.h.peers();
    for (const id of ids) {
      let j = this.jobs.get(id);
      if (!j) this.jobs.set(id, (j = { id, said: new Map(), from: 0, size: 0, at: 0, asked: 0, sink: null, reqs: new Map(), got: new Map(), put: 0, writing: false, last: now, fails: 0 }));
      if (j.from && (peers.indexOf(j.from) < 0 || (!j.writing && now - j.last > SILENT))) this.reset(j, now);
      // みんなが持っていないと答えたら、少しおいて聞き直す（あとから読み込み・再リンクするかもしれない）
      // （答えは消さない：聞き直している間も「見込みなし」のまま）
      if (!j.from && j.said.size && now - j.last > AGAIN) { j.fails = 0; j.last = now; for (const p of peers) if (j.said.has(p)) this.h.note(p, { t: 'q', m: id }); }
      for (const p of peers) if (!j.said.has(p)) { j.said.set(p, null); j.last = now; this.h.note(p, { t: 'q', m: id }); }
      this.begin(j);
    }
  }
  /** だれかから受け取れる見込みがあるか（答えを待っている間も true） */
  hope(id: string): boolean {
    const j = this.jobs.get(id), peers = this.h.peers();
    if (!peers.length) return false;
    if (!j) return true;
    return !!j.from || j.fails <= MAX_FAILS && peers.some((p) => { const s = j.said.get(p); return !s || s.t === 'h'; });
  }

  async note(from: number, n: Note): Promise<void> {
    if (n.t === 'q') {
      const s = await this.h.source(n.m).catch(() => null);
      this.h.note(from, s && s.size ? { t: 'h', m: n.m, size: s.size, th: s.th } : { t: 'n', m: n.m });
      return;
    }
    if (n.t === 'g') {
      const a = n.a || 0, b = n.b || 0;
      try {
        const s = await this.h.source(n.m);
        if (!s || a < 0 || b <= a || b > s.size || b - a > PART) throw new Error('range');
        const d = await s.read(a, b);
        if (d.length !== b - a) throw new Error('short');
        this.h.part(from, n.r || 0, d);
      } catch { this.h.note(from, { t: 'e', m: n.m, r: n.r }); }
      return;
    }
    const j = this.jobs.get(n.m);
    if (!j) return;
    if (n.t === 'e') { if (j.from === from && j.reqs.has(n.r || 0)) { this.reset(j, Date.now()); j.said.set(from, { t: 'n', m: n.m }); this.begin(j); } return; }
    j.said.set(from, n);
    this.begin(j);
  }

  part(from: number, req: number, b: Uint8Array) {
    for (const j of this.jobs.values()) {
      const at = j.reqs.get(req);
      if (at === undefined || j.from !== from) continue;
      j.reqs.delete(req);
      if (b.length !== Math.min(PART, j.size - at)) { this.reset(j, Date.now()); return; }
      j.got.set(at, b);
      j.last = Date.now();
      void this.flush(j);
      return;
    }
  }

  private reset(j: Job, now: number) {
    if (j.from) j.fails++;
    j.from = 0; j.size = 0; j.at = 0; j.asked = 0; j.put = 0; j.sink = null; j.last = now;
    j.reqs = new Map(); j.got = new Map(); j.writing = false;
    j.said.clear();
  }

  private begin(j: Job) {
    if (j.from || j.fails > MAX_FAILS) return;
    if ([...this.jobs.values()].filter((x) => x.from).length >= JOBS) return;
    for (const [p, s] of j.said) {
      if (!s || s.t !== 'h' || !s.size || this.h.peers().indexOf(p) < 0) continue;
      j.from = p; j.size = s.size; j.last = Date.now();
      j.sink = this.h.sink(j.id, s.size, s.th);
      this.h.progress(j.id, 0);
      this.ask(j);
      return;
    }
  }

  private ask(j: Job) {
    while (j.reqs.size + j.got.size < AHEAD && j.asked < j.size) {
      const a = j.asked, b = Math.min(j.size, a + PART), r = ++this.n;
      j.asked = b;
      j.reqs.set(r, a);
      this.h.note(j.from, { t: 'g', m: j.id, r, a, b });
    }
  }

  /** 届いたものを、前から順に置く */
  private async flush(j: Job) {
    if (j.writing) return;
    const sink = j.sink;
    if (!sink) return;
    j.writing = true;
    try {
      for (let b = j.got.get(j.put); b; b = j.got.get(j.put)) {
        await sink.write(b, j.put);
        if (j.sink !== sink) return; // 途中でやめた
        j.got.delete(j.put);
        j.put += b.length;
        this.h.progress(j.id, j.put / j.size);
        this.ask(j);
      }
      if (j.put >= j.size) {
        await sink.end();
        if (this.jobs.get(j.id) === j) this.jobs.delete(j.id);
        this.wants = this.wants.filter((x) => x !== j.id);
        for (const x of this.jobs.values()) this.begin(x);
      }
    } catch { if (j.sink === sink) { this.reset(j, Date.now()); } } finally { if (j.sink === sink) j.writing = false; }
  }
}
