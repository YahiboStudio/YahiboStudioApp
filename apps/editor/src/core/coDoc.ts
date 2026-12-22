// 共同作業（段階 C1）：プロジェクトと、同時編集の文書（Yjs）を行き来させる。
//
// 文書の形（新しく作る文書だけに使う。Scenario Writer の文書には触らない）
//   getMap('p')                … プロジェクトの 1 つだけの値（settings・master・pin など）
//   getMap('media') など LISTS … id → Y.Map（項目ごとの値）。並び順は `~o`（分数の番号）
// - 項目（位置・音量など）ごとに合わさる。項目の中身（キーフレームの列など）は、まとめて 1 つの値として扱う
// - PC ごとに違う項目（LOCAL。ファイルの場所など）は文書に入れない。文書から戻すときに、手元のプロジェクトの値を使う
// - 保存するファイルの形は変えない（文書から今の形に戻して保存する）
import * as Y from 'yjs';
import type { Project } from './model';

type Obj = Record<string, unknown>;

/** 並びで持つもの（どれも id がある） */
export const LISTS = ['media', 'tracks', 'clips', 'bins', 'buses', 'tgroups'] as const;
/** 素材の、PC ごとに違う項目。サムネイル（thumb）と波形（peaks・wf）は大きいので送らず、それぞれの PC のものを使う。coBy：ほかの人が追加した、手元にない素材 */
export const LOCAL = ['url', 'loading', 'path', 'proxyPath', 'missing', 'px', 'thumb', 'peaks', 'wf', 'coBy'] as const;
/** プロジェクトの、PC ごとに違う項目（保存先のファイルの場所など）。送らない */
export const LOCAL_TOP = ['saveFile', 'saveId', 'scriptBackup'] as const;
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

/**
 * プロジェクトを文書に反映する。違うところだけを書く（ほかの人の変更を上書きしないように）。
 * 呼ぶ前に、ほかの人の変更をプロジェクトに反映しておくこと。何か書いたら true
 */
export function writeProject(doc: Y.Doc, p: Project, origin?: unknown): boolean {
  let wrote = false;
  const seen = () => { wrote = true; };
  doc.on('update', seen);
  doc.transact(() => {
    const top: Obj = {};
    for (const k of Object.keys(p)) if ((LISTS as readonly string[]).indexOf(k) < 0 && (LOCAL_TOP as readonly string[]).indexOf(k) < 0) top[k] = (p as unknown as Obj)[k];
    // 空の並びと「並びがない」を分けておく（保存したときの形をそのままにする）
    top['~lists'] = LISTS.filter((l) => Array.isArray(p[l]));
    putFields(doc.getMap('p'), top, 'p');
    for (const l of LISTS) {
      const m = doc.getMap<unknown>(l), arr = (p[l] || []) as unknown as Obj[], ids = new Set(arr.map((o) => o.id as string));
      for (const id of [...m.keys()]) if (!ids.has(id)) m.delete(id);
      const ord = orders(arr.map((o) => { const y = m.get(o.id as string); return y instanceof Y.Map ? (y.get(ORD) as number) : null; }));
      arr.forEach((o, i) => {
        const id = o.id as string;
        let y = m.get(id) as Y.Map<unknown> | undefined;
        if (!(y instanceof Y.Map)) { y = new Y.Map(); m.set(id, y); }
        putFields(y, o, l);
        if (y.get(ORD) !== ord[i]) y.set(ORD, ord[i]);
      });
    }
  }, origin);
  doc.off('update', seen);
  return wrote;
}

/** 文書からプロジェクトを作る。local を渡すと、PC ごとに違う項目（ファイルの場所など）をそこから取る */
export function readProject(doc: Y.Doc, local?: Project | null): Project {
  const out: Obj = {}, lists = (doc.getMap('p').get('~lists') as string[]) || [];
  doc.getMap('p').forEach((v, k) => { if (k !== '~lists') out[k] = copy(v); });
  for (const l of LISTS) {
    const m = doc.getMap<unknown>(l), ids = idsOf(m);
    if (!ids.length && lists.indexOf(l) < 0) continue;
    out[l] = ids.map(([id]) => {
      const o: Obj = {};
      (m.get(id) as Y.Map<unknown>).forEach((v, k) => { if (k !== ORD) o[k] = copy(v); });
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
