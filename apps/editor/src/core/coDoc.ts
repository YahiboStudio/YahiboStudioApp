// 共同作業（段階 C1）：プロジェクトと、同時編集の文書（Yjs）を行き来させる。
//
// 文書の形（新しく作る文書だけに使う。Scenario Writer の文書には触らない）
//   getMap('p')                … プロジェクトの 1 つだけの値（settings・master・pin など）
//   getMap('media') など LISTS … id → Y.Map（項目ごとの値）。並び順は `~o`（分数の番号）
//   getMap('seqs')             … シーケンス：id → Y.Map（名前など・`~o`）。増やしていなければ空
//   getMap('sq')               … はじめのもの以外のシーケンスの中身：「シーケンス|並び|id」→ Y.Map。1 つだけの値は「シーケンス|p|」
//   （はじめのシーケンス MAIN の中身は、今までどおり p と LISTS に置く。どれを開いているかは人ごとに違うので入れない）
// - 項目（位置・音量など）ごとに合わさる。項目の中身（キーフレームの列など）は、まとめて 1 つの値として扱う
// - PC ごとに違う項目（LOCAL。ファイルの場所など）は文書に入れない。文書から戻すときに、手元のプロジェクトの値を使う
// - 保存するファイルの形は変えない（文書から今の形に戻して保存する）
import * as Y from 'yjs';
import type { Project, Seq } from './model';
import { MAIN, SEQ_KEYS, SEQ_LISTS, canon, seqMeta } from './seqs';

type Obj = Record<string, unknown>;

/** 並びで持つもの（どれも id がある） */
export const LISTS = ['media', 'tracks', 'clips', 'bins', 'buses', 'tgroups'] as const;
/** 素材の、PC ごとに違う項目。サムネイル（thumb）と波形（peaks・wf）は大きいので送らず、それぞれの PC のものを使う。coBy：ほかの人が追加した、手元にない素材 */
export const LOCAL = ['url', 'loading', 'path', 'proxyPath', 'missing', 'px', 'thumb', 'peaks', 'wf', 'coBy', 'clt'] as const;
/** プロジェクトの、PC ごとに違う項目（保存先のファイルの場所など）。送らない */
export const LOCAL_TOP = ['saveFile', 'saveId', 'scriptBackup', 'seq'] as const;
const SKIP_TOP: readonly string[] = [...LISTS, ...LOCAL_TOP, 'seqs'];
const ORD = '~o';
/** 並び順の番号の間がこれより狭くなったら、番号を付け直す */
const MIN_GAP = 1e-7;

const isLocal = (list: string, k: string) => list === 'media' && (LOCAL as readonly string[]).indexOf(k) >= 0;
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** 文書に入れる写し（元のプロジェクトを変えても、文書の中が変わらないように） */
const copy = <T>(v: T): T => (v !== null && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
const idsOf = (m: Y.Map<unknown>) => {
  const r: [string, number][] = [];
  m.forEach((v, id) => { if (v instanceof Y.Map) r.push([id, +(v.get(ORD) as number) || 0]); });
  // 同じ番号（2 人が同時に同じ所へ入れた）は id の順。だれの画面でも同じ並びになる
  return r.sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
};

/** いちばん長い、番号が増えていく並び（動かさなくてよいもの）の位置 */
function keepers(ord: (number | null)[]): Set<number> {
  const tail: number[] = [], prev: number[] = [];
  ord.forEach((o, i) => {
    prev[i] = -1;
    if (o == null) return;
    let lo = 0, hi = tail.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if ((ord[tail[mid]] as number) < o) lo = mid + 1; else hi = mid; }
    if (lo) prev[i] = tail[lo - 1];
    tail[lo] = i;
  });
  const r = new Set<number>();
  for (let i = tail.length ? tail[tail.length - 1] : -1; i >= 0; i = prev[i]) r.add(i);
  return r;
}

/** 目当ての並びにするための番号。動いていないものの番号は変えない */
export function orders(now: (number | null)[]): number[] {
  const keep = keepers(now), out: number[] = [];
  for (let i = 0; i < now.length;) {
    if (keep.has(i)) { out[i] = now[i] as number; i++; continue; }
    let j = i;
    while (j < now.length && !keep.has(j)) j++;
    const a = i ? out[i - 1] : null, b = j < now.length ? (now[j] as number) : null, n = j - i;
    const step = a != null && b != null ? (b - a) / (n + 1) : 1;
    if (step < MIN_GAP) return now.map((_, k) => k);
    const from = a != null ? a : b != null ? b - (n + 1) : -1;
    for (let k = 0; k < n; k++) out[i + k] = from + step * (k + 1);
    i = j;
  }
  return out;
}

function putFields(y: Y.Map<unknown>, o: Obj, list: string): void {
  for (const k of Object.keys(o)) {
    if (o[k] === undefined || isLocal(list, k)) continue;
    if (!y.has(k) || !same(y.get(k), o[k])) y.set(k, copy(o[k]));
  }
  for (const k of [...y.keys()]) if (k !== ORD && o[k] === undefined) y.delete(k);
}

const mapAt = (m: Y.Map<unknown>, k: string): Y.Map<unknown> => {
  let y = m.get(k) as Y.Map<unknown> | undefined;
  if (!(y instanceof Y.Map)) { y = new Y.Map(); m.set(k, y); }
  return y;
};
/** 並びを m に書く。鍵は pre ＋ id（pre で始まる鍵だけを扱う） */
function putList(m: Y.Map<unknown>, pre: string, arr: Obj[], l: string): void {
  const ids = new Set(arr.map((o) => pre + (o.id as string)));
  for (const k of [...m.keys()]) if (k.startsWith(pre) && !ids.has(k)) m.delete(k);
  const ord = orders(arr.map((o) => { const y = m.get(pre + (o.id as string)); return y instanceof Y.Map ? (y.get(ORD) as number) : null; }));
  arr.forEach((o, i) => {
    const y = mapAt(m, pre + (o.id as string));
    putFields(y, o, l);
    if (y.get(ORD) !== ord[i]) y.set(ORD, ord[i]);
  });
}
const plain = (y: Y.Map<unknown>): Obj => { const o: Obj = {}; y.forEach((v, k) => { if (k !== ORD) o[k] = copy(v); }); return o; };
const listAt = (m: Y.Map<unknown>, pre: string): Obj[] => idsOf(m).filter(([k]) => k.startsWith(pre)).map(([k]) => plain(m.get(k) as Y.Map<unknown>));

/**
 * プロジェクトを文書に反映する。違うところだけを書く（ほかの人の変更を上書きしないように）。
 * 呼ぶ前に、ほかの人の変更をプロジェクトに反映しておくこと。何か書いたら true
 */
export function writeProject(doc: Y.Doc, p: Project, origin?: unknown): boolean {
  p = canon(p);
  let wrote = false;
  const seen = () => { wrote = true; };
  doc.on('update', seen);
  doc.transact(() => {
    const top: Obj = {};
    for (const k of Object.keys(p)) if (SKIP_TOP.indexOf(k) < 0) top[k] = (p as unknown as Obj)[k];
    // 空の並びと「並びがない」を分けておく（保存したときの形をそのままにする）
    top['~lists'] = LISTS.filter((l) => Array.isArray(p[l]));
    putFields(doc.getMap('p'), top, 'p');
    for (const l of LISTS) putList(doc.getMap<unknown>(l), '', (p[l] || []) as unknown as Obj[], l);
    const seqs = p.seqs || [], sq = doc.getMap<unknown>('sq'), live = new Set(seqs.map((s) => s.id));
    putList(doc.getMap<unknown>('seqs'), '', seqs.map((s) => seqMeta(s) as unknown as Obj), 'seqs');
    for (const k of [...sq.keys()]) { const id = k.slice(0, k.indexOf('|')); if (id === MAIN || !live.has(id)) sq.delete(k); }
    for (const s of seqs) {
      if (s.id === MAIN) continue;
      const one: Obj = { '~lists': SEQ_LISTS.filter((l) => Array.isArray(s[l])) };
      for (const k of SEQ_KEYS) if ((SEQ_LISTS as readonly string[]).indexOf(k) < 0) one[k] = s[k];
      putFields(mapAt(sq, s.id + '|p|'), one, 'p');
      for (const l of SEQ_LISTS) putList(sq, s.id + '|' + l + '|', (s[l] || []) as unknown as Obj[], l);
    }
  }, origin);
  doc.off('update', seen);
  return wrote;
}

/** 文書からプロジェクトを作る（シーケンスは決まった形。開くものは、呼んだ側が openSeq で選ぶ）。local を渡すと、PC ごとに違う項目（ファイルの場所など）をそこから取る */
/** 手元の内容が、文書の内容と違うか（PC ごとに違う項目は比べない） */
export function differs(doc: Y.Doc, p: Project): boolean {
  const d = new Y.Doc();
  Y.applyUpdate(d, Y.encodeStateAsUpdate(doc));
  const r = writeProject(d, p, 'cmp');
  d.destroy();
  return r;
}

export function readProject(doc: Y.Doc, local?: Project | null): Project {
  const out: Obj = {}, lists = (doc.getMap('p').get('~lists') as string[]) || [];
  doc.getMap('p').forEach((v, k) => { if (k !== '~lists') out[k] = copy(v); });
  for (const l of LISTS) {
    const L = listAt(doc.getMap<unknown>(l), '');
    if (L.length || lists.indexOf(l) >= 0) out[l] = L;
  }
  const seqs = listAt(doc.getMap<unknown>('seqs'), '') as unknown as Seq[], sq = doc.getMap<unknown>('sq');
  if (seqs.length) {
    out.seq = seqs.some((s) => s.id === MAIN) ? MAIN : '';
    out.seqs = seqs.map((s) => {
      if (s.id === MAIN) return s;
      const y = sq.get(s.id + '|p|'), { '~lists': ls, ...one } = (y instanceof Y.Map ? plain(y) : {}) as Obj, o = { ...s, ...one } as unknown as Obj;
      for (const l of SEQ_LISTS) { const L = listAt(sq, s.id + '|' + l + '|'); if (L.length || ((ls as string[]) || []).indexOf(l) >= 0) o[l] = L; }
      return o;
    });
  }
  if (local) {
    for (const k of LOCAL_TOP) { const v = (local as unknown as Obj)[k]; if (v !== undefined) out[k] = v; }
    const by = new Map(local.media.map((x) => [x.id, x as unknown as Obj]));
    for (const o of (out.media || []) as Obj[]) {
      const mine = by.get(o.id as string);
      if (mine) for (const k of LOCAL) if (mine[k] !== undefined) o[k] = mine[k];
    }
  }
  return out as unknown as Project;
}

/** 文書にまだ何も入っていないか（最初に開いた人が、中身を入れるかどうかを決める） */
export function isEmptyDoc(doc: Y.Doc): boolean {
  return doc.getMap('p').size === 0;
}
