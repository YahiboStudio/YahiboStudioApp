// Scenario Writer の同時編集の文書（Yjs）を読み書きする。画面には触らない（ui/swInfo.ts が使う）。
// 文書の形とやり取りは、サイトのリポジトリの collab/shared/ydata.js・collab/worker/src/index.js と同じ。変えないこと。
// - plan は Y.Map、ほかは Y.Array の中に Y.Map（1 つずつに id）。文の欄は Y.Text、id などはそのままの値
// - ここでは配列をまるごと合わせず、変えた欄・足した項目・消した項目だけを書く（ほかのメンバーの変更を上書きしない）
import * as Y from 'yjs';

export const SECS = ['plan', 'scenes', 'rows', 'cards', 'memos', 'cast'] as const;
export type Sec = (typeof SECS)[number];
export type Item = Record<string, unknown>;
const PLAIN = new Set(['id', 'sceneId', 'ty', 'w', 'cid', 'src', 'by', 'uid', 'to', 'pid', 'tgt', 'legacyNo', 'modifiedBy', 'mergedInto', 'splitFrom', 'copiedFrom', 'name']);
const isText = (k: string, v: unknown): v is string => typeof v === 'string' && !PLAIN.has(k);
/** 手元の変更の印（元に戻すのは、これだけ） */
export const LOCAL = 'local';

/** 前後の同じ部分を除いた差分。at 文字目から del 文字を消して ins を入れる（サロゲートペアは分けない） */
export function diffText(a: string, s: string) {
  let p = 0, q = 0;
  const n = Math.min(a.length, s.length);
  while (p < n && a.charCodeAt(p) === s.charCodeAt(p)) p++;
  if (p > 0 && (a.charCodeAt(p - 1) & 0xfc00) === 0xd800) p--;
  while (q < n - p && a.charCodeAt(a.length - 1 - q) === s.charCodeAt(s.length - 1 - q)) q++;
  if (q > 0 && (a.charCodeAt(a.length - q) & 0xfc00) === 0xdc00) q--;
  return { at: p, del: a.length - p - q, ins: s.slice(p, s.length - q) };
}
/** 文が old から now に変わったとき、x 文字目がどこに動くか */
export function shiftPos(old: string, now: string, x: number) {
  const d = diffText(old, now);
  if (x <= d.at) return x;
  if (x >= d.at + d.del) return x + d.ins.length - d.del;
  return d.at + d.ins.length;
}

function newMap(o: Item) {
  const m = new Y.Map();
  for (const k of Object.keys(o)) if (k !== 'img' && o[k] !== undefined) m.set(k, isText(k, o[k]) ? new Y.Text(o[k] as string) : o[k]);
  return m;
}

const enc = (sub: number, u: Uint8Array) => {
  const h = [0, sub];
  let n = u.length;
  while (n > 127) { h.push((n & 127) | 128); n = Math.floor(n / 128); }
  h.push(n);
  const b = new Uint8Array(h.length + u.length);
  b.set(h);
  b.set(u, h.length);
  return b;
};
function dec(b: Uint8Array, at: number): [Uint8Array, number] {
  let n = 0, k = 1, i = at;
  for (;;) { const c = b[i++]; n += (c & 127) * k; if (c < 128) break; k *= 128; }
  return [b.subarray(i, i + n), i + n];
}

/* 可変長の数・文字列（lib0 と同じ） */
const num = (o: number[], n: number) => { while (n > 127) { o.push((n % 128) | 128); n = Math.floor(n / 128); } o.push(n); };
/** カーソルの知らせ（y-protocols の awareness と同じ形）：[番号, 時計, 状態（なければ null）] の並び */
export function encCur(L: [number, number, unknown][]): Uint8Array {
  const o: number[] = [];
  num(o, L.length);
  for (const [id, clock, st] of L) { const t = new TextEncoder().encode(JSON.stringify(st)); num(o, id); num(o, clock); num(o, t.length); for (const x of t) o.push(x); }
  const h = [1];
  num(h, o.length);
  return new Uint8Array(h.concat(o));
}
export function decCur(b: Uint8Array): [number, number, any][] {
  let i = 1;
  const g = () => { let n = 0, k = 1; for (;;) { const c = b[i++]; if (c === undefined) throw new Error('短すぎます'); n += (c & 127) * k; if (c < 128) return n; k *= 128; } };
  g();
  const o: [number, number, any][] = [];
  for (let n = g(); n > 0; n--) { const id = g(), clock = g(), z = g(); o.push([id, clock, JSON.parse(new TextDecoder().decode(b.subarray(i, i + z)))]); i += z; }
  return o;
}
export interface Peer { clock: number; st: any; at: number }

export interface Sock { send(d: Uint8Array): void; close(): void }
export interface Hooks {
  /** ほかのメンバーの変更・元に戻す操作で、文書が変わった */
  changed(secs: Set<string>): void;
  /** 手元で変えた部分（写しを保存するため） */
  dirty(secs: Set<string>): void;
  /** 断られた（perm：ロールで書けない、big：大きすぎる）。文書を作り直して、つなぎ直す */
  denied(why: string): void;
  phase(on: boolean): void;
  /** ほかのメンバーのカーソルが変わった */
  cursors?(): void;
}

export class SwDoc {
  doc = new Y.Doc();
  undo: Y.UndoManager;
  /** 一度でも中身を受け取ったか */
  ready = false;
  on = false;
  write: string[] = [];
  /** 同じ台本を開いているほかのメンバー（カーソルを使う画面だけ） */
  peers = new Map<number, Peer>();
  private mine: any = null;
  private clock = 0;
  private sock: Sock | null = null;
  private up = false;
  constructor(private h: Hooks) {
    const roots = SECS.map((k) => (k === 'plan' ? this.doc.getMap('plan') : this.doc.getArray(k)));
    this.undo = new Y.UndoManager(roots as Y.AbstractType<unknown>[], { trackedOrigins: new Set([LOCAL]), captureTimeout: 800 });
    this.doc.on('update', (u: Uint8Array, origin: unknown) => { if (origin !== 'remote' && this.up) this.sock?.send(enc(2, u)); });
    this.doc.on('afterTransaction', (tr: Y.Transaction) => {
      const s = new Set<string>();
      for (const t of tr.changed.keys()) {
        let x = t as Y.AbstractType<unknown>;
        while (x._item) x = x._item.parent as Y.AbstractType<unknown>;
        for (const [k, v] of this.doc.share) if (v === x) s.add(k);
      }
      if (!s.size) return;
      if (tr.origin !== 'remote') this.h.dirty(s);
      if (tr.origin !== LOCAL && this.ready) this.h.changed(s);
    });
  }

  opened(s: Sock) { this.sock = s; this.up = false; s.send(enc(0, Y.encodeStateVector(this.doc))); }
  closed() { this.sock = null; this.up = this.on = false; if (this.peers.size) { this.peers.clear(); this.h.cursors?.(); } this.h.phase(false); }
  stop() { const s = this.sock; this.sock = null; this.up = this.on = false; s?.close(); }

  receive(b: Uint8Array) {
    if (b[0] === 100) return this.h.denied(new TextDecoder().decode(dec(b, 1)[0]));
    if (b[0] === 1) return this.gotCur(b);
    if (b[0] !== 0) return;
    const [u] = dec(b, 2);
    if (b[1] === 0) {
      // 切れていたあいだの手元の変更を送る。書けないとき・まだ何もないときは送らない
      if (this.ready && this.write.length) this.sock?.send(enc(1, Y.encodeStateAsUpdate(this.doc, u)));
      this.up = this.write.length > 0;
      return;
    }
    Y.applyUpdate(this.doc, u, 'remote');
    if (b[1] === 1 && !this.on) { this.ready = this.on = true; this.h.phase(true); }
  }

  private gotCur(b: Uint8Array) {
    let L: [number, number, any][] = [], add = false;
    try { L = decCur(b); } catch { return; }
    for (const [id, clock, st] of L) {
      if (id === this.doc.clientID) continue;
      const p = this.peers.get(id);
      if (p && clock < p.clock) continue;
      if (st) { if (!p) add = true; this.peers.set(id, { clock, st, at: Date.now() }); } else this.peers.delete(id);
    }
    if (add && this.mine) this.beat(); // あとから来た人に、自分のいる場所を知らせる
    this.h.cursors?.();
  }
  /** 自分の名前とカーソル。ほかのメンバーがいるときだけ送る（1 人のあいだは、サーバーを休ませる） */
  setMe(st: any) { this.mine = st; if (this.peers.size) this.beat(); }
  beat() { if (this.on && this.mine) this.sock?.send(encCur([[this.doc.clientID, ++this.clock, this.mine]])); }
  private text(sec: string, id: string, f: string) { const v = this.map(sec, id)?.get(f); return v instanceof Y.Text ? v : null; }
  /** 文の中の位置（ほかのメンバーが前の文を変えても、ずれない形） */
  rel(sec: string, id: string, f: string, i: number): unknown { const t = this.text(sec, id, f); return t && Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(t, Math.min(i, t.length))); }
  abs(j: any): number | null { try { const p = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(j), this.doc); return p ? p.index : null; } catch { return null; } }

  /** 部屋を使えないとき：保存済みの写しから読む（閲覧だけ） */
  load(o: Record<string, unknown>) {
    this.doc.transact(() => {
      for (const k of SECS) {
        const v = o[k];
        if (k === 'plan') for (const [f, x] of Object.entries((v as Item) || {})) this.doc.getMap('plan').set(f, x);
        else if (Array.isArray(v)) this.doc.getArray(k).push(v.map((x) => newMap(x)));
      }
    }, 'remote');
    this.ready = true;
  }

  can(sec: string) { return this.write.includes(sec); }
  read(sec: Sec): any { return sec === 'plan' ? this.doc.getMap('plan').toJSON() : this.doc.getArray(sec).toJSON(); }
  private at(sec: string, id: string) {
    const a = this.doc.getArray<Y.Map<unknown>>(sec);
    let i = 0;
    for (const m of a) { if (m.get('id') === id) return { a, m, i }; i++; }
    return null;
  }
  private map(sec: string, id: string) { return sec === 'plan' ? this.doc.getMap('plan') : this.at(sec, id)?.m || null; }

  /** 手元の操作を 1 つにまとめる */
  edit(fn: () => void) { this.doc.transact(fn, LOCAL); }
  get(sec: string, id: string, f: string): any {
    const v = this.map(sec, id)?.get(f);
    return v instanceof Y.Text ? v.toString() : v;
  }
  /** 欄を書き換える。base は、書き始めたときの文（そのあいだに入った、ほかのメンバーの変更を残す） */
  set(sec: string, id: string, f: string, v: unknown, base?: string): boolean {
    const m = this.map(sec, id);
    if (!m || !this.can(sec)) return false;
    this.edit(() => {
      const cur = m.get(f);
      if (v === undefined) { if (m.has(f)) m.delete(f); return; }
      if (!isText(f, v)) { if (JSON.stringify(cur) !== JSON.stringify(v)) m.set(f, v); return; }
      if (!(cur instanceof Y.Text)) { if (cur !== v) m.set(f, new Y.Text(v)); return; }
      const now = cur.toString(), from = base === undefined ? now : base, d = diffText(from, v);
      const p = shiftPos(from, now, d.at), e = Math.max(p, shiftPos(from, now, d.at + d.del));
      if (e > p) cur.delete(p, e - p);
      if (d.ins) cur.insert(p, d.ins);
    });
    return true;
  }
  /** after の次（なければ最後）に足す */
  add(sec: string, o: Item, after?: string) {
    if (!this.can(sec)) return;
    this.edit(() => { const a = this.doc.getArray(sec), p = after ? this.at(sec, after) : null; a.insert(p ? p.i + 1 : a.length, [newMap(o)]); });
  }
  remove(sec: string, id: string) { const p = this.can(sec) && this.at(sec, id); if (p) this.edit(() => p.a.delete(p.i, 1)); }
  /** id の項目を、to の項目の場所へ動かす */
  move(sec: string, id: string, to: string) {
    const p = this.can(sec) && this.at(sec, id), q = this.at(sec, to);
    if (!p || !q || p.i === q.i) return;
    const o = p.m.toJSON();
    this.edit(() => { p.a.delete(p.i, 1); p.a.insert(q.i, [newMap(o)]); });
  }
}

/** Scenario Writer と同じ形の固有の番号（prj_・scn_・row_ など） */
export function nid(p: string) {
  const c = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  return p + '_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => c[x % 32]).join('');
}
/** 新しいチームの最初の中身。Scenario Writer の新規プロジェクトと同じ */
export function blankSecs(title: string): Record<Sec, unknown> {
  return {
    plan: { theme: '', title, len: '', target: '', over: '', intent: '', pid: nid('prj') },
    scenes: [{ id: nid('scn'), t: 'シーン 1', m: '0:00', n: '', w: '', s: 0 }],
    rows: [], cards: [], memos: [], cast: [],
  };
}
