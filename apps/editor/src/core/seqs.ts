// 複数のシーケンス（docs/next-features-plan.md の「共同作業」C5-2）
//
// - 今までの項目（tracks・clips・buses など。SEQ_KEYS）は「開いているシーケンス」の中身。画面・書き出し・Rust はそのまま使える
// - seqs … すべてのシーケンス（並び順）。開いているものは名前などだけ、ほかのものは中身（SEQ_KEYS）も持つ
// - seq … 開いているシーケンスの id。シーケンスを増やしていないプロジェクトには、どちらもない（形は今までと同じ）
// - 決まった形（canon）：MAIN（はじめからあるシーケンス）の中身を上に置いたもの。同時編集の文書と、中身の比較に使う
import type { Clip, Project, Seq, Track } from './model';
import { defTracks } from './project';

export const MAIN = 'S1';
export const SEQ_KEYS = ['tracks', 'clips', 'tgroups', 'pin', 'pout', 'buses', 'master', 'lufs', 'marks', 'mt'] as const;
export const SEQ_LISTS = ['tracks', 'clips', 'buses', 'tgroups'] as const;
type Obj = Record<string, unknown>;

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** 中身を除いた項目（id・name など） */
export function seqMeta(s: Seq): Seq {
  const o: Obj = { ...s };
  for (const k of SEQ_KEYS) delete o[k];
  return o as unknown as Seq;
}
const take = (from: Obj): Obj => { const o: Obj = {}; for (const k of SEQ_KEYS) if (from[k] !== undefined && from[k] !== null) o[k] = from[k]; return o; };

/** シーケンスの一覧。増やしていなければ、はじめの 1 つ */
export const seqList = (p: Project): Seq[] => p.seqs || [{ id: MAIN, name: 'シーケンス 1' }];
export const seqId = (p: Project): string => (p.seqs && p.seq) || MAIN;

/** id のシーケンスを開く（p を書き換える）。入れ替えたら true。id がなければ、はじめのものを開く */
export function openSeq(p: Project, id: string): boolean {
  if (!p.seqs || !p.seqs.length) return false;
  const to = p.seqs.find((s) => s.id === id) || p.seqs[0];
  if (p.seq === to.id) return false;
  const top = p as unknown as Obj, old = take(top), src = take(to as unknown as Obj);
  p.seqs = p.seqs.map((s) => (s.id === p.seq ? { ...seqMeta(s), ...old } : s.id === to.id ? seqMeta(s) : s) as Seq);
  for (const k of SEQ_KEYS) delete top[k];
  Object.assign(top, { tracks: defTracks(0), clips: [] }, src);
  p.seq = to.id;
  return true;
}

function begin(p: Project): Seq[] {
  if (!p.seqs) { p.seqs = seqList(p); p.seq = MAIN; }
  return p.seqs;
}
/** 使っていない「シーケンス n」 */
export function newName(p: Project): string {
  const L = seqList(p);
  for (let n = L.length + 1; ; n++) if (!L.some((s) => s.name === 'シーケンス ' + n)) return 'シーケンス ' + n;
}
/** シーケンスを足して開く。from があれば、その中身を写す */
export function addSeq(p: Project, id: string, name: string, from?: string): void {
  const L = begin(p), i = from ? L.findIndex((s) => s.id === from) : L.length - 1;
  const src = from === p.seq ? take(p as unknown as Obj) : from ? take(L[i] as unknown as Obj) : { tracks: defTracks(0), clips: [] };
  p.seqs = [...L.slice(0, i + 1), { id, name, ...copy(src) } as Seq, ...L.slice(i + 1)];
  openSeq(p, id);
}
/** シーケンスを消す。開いているものなら、となりを開く。最後の 1 つは消さない */
export function delSeq(p: Project, id: string): boolean {
  const L = p.seqs || [], i = L.findIndex((s) => s.id === id);
  if (i < 0 || L.length < 2) return false;
  if (p.seq === id) openSeq(p, (L[i + 1] || L[i - 1]).id);
  p.seqs = (p.seqs as Seq[]).filter((s) => s.id !== id);
  return true;
}
export function nameSeq(p: Project, id: string, name: string): void {
  p.seqs = begin(p).map((s) => (s.id === id ? { ...s, name } : s));
}

/** 決まった形（MAIN の中身を上に置く）。元の p は変えない。MAIN を消してあれば、上は空 */
export function canon(p: Project): Project {
  if (!p.seqs) return p;
  const o: Project = { ...p };
  if (p.seqs.some((s) => s.id === MAIN)) { openSeq(o, MAIN); return o; }
  const top = o as unknown as Obj, old = take(top);
  o.seqs = p.seqs.map((s) => (s.id === p.seq ? { ...seqMeta(s), ...old } : s) as Seq);
  for (const k of SEQ_KEYS) delete top[k];
  o.tracks = []; o.clips = []; o.seq = '';
  return o;
}

/** すべてのシーケンスの、クリップ・トラック（開いているものを先に） */
export const eachSeq = (p: Pick<Project, 'clips' | 'tracks' | 'seqs' | 'seq'>): { id: string; clips: Clip[]; tracks: Track[] }[] => [
  { id: (p.seqs && p.seq) || MAIN, clips: p.clips || [], tracks: p.tracks || [] },
  ...(p.seqs || []).filter((s) => s.id !== p.seq).map((s) => ({ id: s.id, clips: s.clips || [], tracks: s.tracks || [] })),
];
/** 開いていないシーケンスのクリップを変える（変えたものは新しい入れ物になる。store.ts の記録のため） */
export function mapOthers(p: Project, f: (clips: Clip[]) => Clip[]): void {
  if (p.seqs) p.seqs = p.seqs.map((s) => (s.id === p.seq || !s.clips ? s : { ...s, clips: f(copy(s.clips)) }));
}

// ---------- シーケンスごとのロック（C5-3） ----------
// seqs の lk … 編集できるメンバー { pid, n }。守るのは画面（ui/seqLock.ts）。ここは形だけ
/** 中身だけを取り出す（開いているシーケンスなら、上に置いてあるもの）。なければ null */
export function seqBody(p: Project, id: string): Obj | null {
  const s = seqList(p).find((x) => x.id === id);
  return !s ? null : take((seqId(p) === id ? p : s) as unknown as Obj);
}
/** 中身を body に戻す。シーケンスがなくなっていれば、もう一度足す */
export function putBody(p: Project, meta: Seq, body: Obj): void {
  const L = begin(p), top = p as unknown as Obj, b = copy(body);
  if (p.seq === meta.id) { for (const k of SEQ_KEYS) delete top[k]; Object.assign(top, { tracks: [], clips: [] }, b); }
  else if (L.some((s) => s.id === meta.id)) p.seqs = L.map((s) => (s.id === meta.id ? { ...seqMeta(s), ...b } as Seq : s));
  else p.seqs = [...L, { ...seqMeta(meta), ...b } as Seq];
}
export function setLock(p: Project, id: string, lk: Seq['lk'] | null): void {
  p.seqs = begin(p).map((s) => { if (s.id !== id) return s; const o = { ...s }; delete o.lk; return lk ? { ...o, lk } : o; });
}
/** 元に戻す・履歴の復元で中身を入れ替えても、ロックは今のまま（from）にする */
export function keepLocks(to: Project, from: Pick<Project, 'seqs'>): void {
  const now = new Map((from.seqs || []).map((s) => [s.id, s.lk]));
  if (!to.seqs) { if (now.get(MAIN)) setLock(to, MAIN, now.get(MAIN)); return; }
  to.seqs = to.seqs.map((s) => { const lk = now.get(s.id); if (JSON.stringify(lk) === JSON.stringify(s.lk)) return s; const o = { ...s }; delete o.lk; return lk ? { ...o, lk } : o; });
}
