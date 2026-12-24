// 共同作業（段階 C2）：同時編集の部屋とのやり取り。画面には触らない（ui/collab.ts が使う）。
// 相手は、サイトのリポジトリの collab/worker/src/edit.js。
//
// 段階（phase）
//   off    … つながっていない（自動でつなぎ直す）
//   alone  … つながっているが、ほかに編集できる人がいない。中身は送っていない
//   wait   … 中身を待っている（先にいる人が入れる・同期の途中）
//   live   … 同時に編集している
// ほかの人の変更は、手元の操作（ドラッグ・文字の変換）が終わるまで文書に入れずに待たせる（hold）。
// 先に文書へ入れると、古い画面の内容で、ほかの人の変更を戻してしまうため。
import * as Y from 'yjs';
import { LISTS } from './coDoc';

export type Phase = 'off' | 'alone' | 'wait' | 'live';
export interface Peer {
  id: number;
  /** 編集できる人か（閲覧者は false） */
  w: boolean;
  s: Record<string, unknown> | null;
  /** 最後に知らせが来た時刻（ms） */
  at: number;
}
export interface Sock {
  send(d: string | Uint8Array): void;
  close(): void;
}
export interface Hooks {
  /** つなぐ。受け取ったものは room.receive に、切れたら room.closed に渡す */
  connect(room: CoRoom): void;
  /** 手元の操作の途中か */
  hold(): boolean;
  /** 最初の中身を文書に入れる（先にいた人だけ） */
  seed(doc: Y.Doc): void;
  /** 手元の変更を文書に入れる（ほかの人の変更を入れる直前） */
  flush(): void;
  /** 文書の中身を画面に反映する。first：参加したとき。n：まとめて届いた変更の数 */
  apply(first: boolean, n?: number): void;
  phase?(p: Phase): void;
  peers?(): void;
  denied?(reason: string): void;
  /** 素材の受け渡し（core/coMedia.ts） */
  note?(from: number, m: unknown): void;
  part?(from: number, req: number, b: Uint8Array): void;
  /** ほかの人がコメントを書いた・直した・削除した */
  comment?(c: unknown): void;
}

export const MINE = 'me';
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export class CoRoom {
  doc: Y.Doc | null = null;
  undo: Y.UndoManager | null = null;
  phase: Phase = 'off';
  id = 0;
  write = false;
  peers = new Map<number, Peer>();
  private h: Hooks;
  private sock: Sock | null = null;
  private ep = '';
  private queue: Uint8Array[] = [];
  private asked = false;
  private state: string | null = null;
  /** 参加の途中（文書を受け取っているあいだ）は、画面に反映しない */
  private joining = false;

  constructor(h: Hooks) { this.h = h; h.connect(this); }

  opened(s: Sock) { this.sock = s; }

  closed() {
    this.sock = null;
    this.peers.clear();
    this.asked = false;
    this.setPhase('off');
    this.h.peers?.();
  }

  stop() {
    const s = this.sock;
    this.sock = null;
    this.peers.clear();
    this.setPhase('off');
    s?.close();
  }

  /** 自分の状態（名前・再生ヘッド・選択など）を知らせる。同じなら送らない。1 人だけのあいだも送らない（だれかが来たら、次の知らせで送る） */
  setState(o: Record<string, unknown>) {
    const j = JSON.stringify(o);
    if (j === this.state || (this.state !== null && this.sock && !this.peers.size)) return;
    this.state = j;
    this.text({ k: 'aw', s: o });
  }

  /** 書ける人の中で、いちばん先に入った人（中身を入れる・ファイルのロックを持つ） */
  lead(): boolean {
    if (!this.write) return false;
    for (const p of this.peers.values()) if (p.w && p.id < this.id) return false;
    return true;
  }

  /** 待たせていた、ほかの人の変更を反映する */
  drain() {
    if (!this.queue.length || !this.doc || this.phase !== 'live' || this.h.hold()) return;
    this.h.flush();
    const q = this.queue;
    this.queue = [];
    this.doc.transact(() => { for (const u of q) Y.applyUpdate(this.doc!, u, 'remote'); }, 'remote');
    this.h.apply(false, q.length);
  }

  receive(d: string | Uint8Array) {
    if (typeof d !== 'string') {
      if (d[0] === 0) this.update(d.slice(1));
      else if (d[0] === 1 && d.length > 9) { const v = new DataView(d.buffer, d.byteOffset); this.h.part?.(v.getUint32(1), v.getUint32(5), d.slice(9)); }
      return;
    }
    const m = JSON.parse(d);
    if (m.k === 'hello') {
      this.id = m.id;
      this.write = m.w;
      this.peers.clear();
      for (const p of m.peers) this.peers.set(p.id, { ...p, at: Date.now() });
      if (this.state) this.text({ k: 'aw', s: JSON.parse(this.state) });
      if (m.ep) this.enter(m.ep); else { this.drop(); this.setPhase('alone'); this.need(); }
      this.h.peers?.();
    } else if (m.k === 'aw') {
      this.peers.set(m.id, { id: m.id, w: m.w, s: m.s, at: Date.now() });
      this.need();
      this.h.peers?.();
    } else if (m.k === 'from') {
      this.h.note?.(m.id, m.m);
    } else if (m.k === 'cm') {
      this.h.comment?.(m.c);
    } else if (m.k === 'gone') {
      this.peers.delete(m.id);
      this.asked = false;
      this.need();
      this.h.peers?.();
    } else if (m.k === 'seed') {
      this.make();
      this.h.seed(this.doc!);
      this.setPhase('wait');
      this.bytes(Y.encodeStateAsUpdate(this.doc!));
    } else if (m.k === 'open') {
      if (this.doc && !this.ep) { this.ep = m.ep; this.live(); } else this.enter(m.ep);
    } else if (m.k === 'synced') {
      if (!this.doc) return;
      // 切れていたあいだの手元の変更を送る
      if (this.write) this.bytes(Y.encodeStateAsUpdate(this.doc, unb64(m.sv)));
      const first = this.joining;
      this.joining = false;
      this.live();
      if (first) this.h.apply(true); else this.drain();
    } else if (m.k === 'deny') {
      // 受け取ってもらえなかった：手元の文書は部屋と合わないので、作り直す
      this.drop();
      this.h.denied?.(m.r);
    }
  }

  private update(u: Uint8Array) {
    if (!this.doc) return;
    if (this.joining) { Y.applyUpdate(this.doc, u, 'remote'); return; }
    this.queue.push(u);
    this.drain();
  }

  /** 部屋の中身に合わせる。前と同じ中身（つなぎ直し）なら続きから、違えば受け取り直す */
  private enter(ep: string) {
    if (!this.doc || this.ep !== ep) { this.drop(); this.make(); this.ep = ep; this.joining = true; }
    this.setPhase('wait');
    this.text({ k: 'sync', sv: b64(Y.encodeStateVector(this.doc!)) });
  }

  /** ほかの人が来たのに、まだ中身がない：先にいる人が入れる */
  private need() {
    if (this.phase !== 'alone' || this.asked || !this.peers.size || !this.lead()) return;
    this.asked = true;
    this.text({ k: 'seed' });
  }

  private make() {
    const doc = new Y.Doc();
    this.doc = doc;
    doc.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== 'remote' && this.phase === 'live' && this.write) this.bytes(u);
    });
  }

  private live() {
    if (!this.undo && this.doc) {
      // 元に戻す：自分の変更だけ。区切りは ui/collab.ts が操作ごとに入れる
      this.undo = new Y.UndoManager([this.doc.getMap('p'), ...LISTS.map((l) => this.doc!.getMap(l)), this.doc.getMap('seqs'), this.doc.getMap('sq')], { trackedOrigins: new Set([MINE]), captureTimeout: 1e9 });
    }
    this.setPhase('live');
  }

  private drop() {
    this.undo?.destroy();
    this.undo = null;
    this.doc?.destroy();
    this.doc = null;
    this.ep = '';
    this.queue = [];
    this.asked = false;
    this.joining = false;
  }

  private setPhase(p: Phase) {
    if (this.phase === p) return;
    this.phase = p;
    this.h.phase?.(p);
  }

  private text(o: unknown) { this.sock?.send(JSON.stringify(o)); }
  private bytes(u: Uint8Array) { const b = new Uint8Array(u.length + 1); b.set(u, 1); this.sock?.send(b); }
  /** 1 人だけに伝える・素材の一部を送る */
  sendNote(to: number, m: unknown) { this.text({ k: 'to', id: to, m }); }
  sendComment(c: unknown) { if (this.peers.size) this.text({ k: 'cm', c }); }
  sendPart(to: number, req: number, u: Uint8Array) { const b = new Uint8Array(u.length + 9), v = new DataView(b.buffer); b[0] = 1; v.setUint32(1, to); v.setUint32(5, req); b.set(u, 9); this.sock?.send(b); }
}
