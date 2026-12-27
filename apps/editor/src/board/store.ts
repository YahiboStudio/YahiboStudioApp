// @ts-nocheck
// ボードの保存（このブラウザの IndexedDB の ysw-board）。l は一覧、d は中身。プロジェクトは pj で分ける
import { MAXB, okBoard } from './model';

let dbp = null;
const db = () => dbp || (dbp = new Promise((ok, ng) => { const r = indexedDB.open('ysw-board', 1); r.onupgradeneeded = () => { r.result.createObjectStore('l', { keyPath: 'id' }).createIndex('pj', 'pj'); r.result.createObjectStore('d'); }; r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); }).catch((e) => { dbp = null; throw e; }));
const tx = (mode, f) => db().then((d) => new Promise((ok, ng) => { const t = d.transaction(['l', 'd'], mode), q = f(t.objectStore('l'), t.objectStore('d')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => ng(t.error); }));
export const newId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/** 一覧。最近変えたものから */
export const list = (pj) => tx('readonly', (l) => l.index('pj').getAll(pj)).then((L) => L.sort((a, b) => b.at - a.at));
export const get = (id) => tx('readonly', (l) => l.get(id));
export const read = (id) => tx('readonly', (_, d) => d.get(id)).then(okBoard);
/** o は一覧の欄（name・thumb・n）。doc があれば中身も書く。削除されていたら何もしない */
export const save = (id, o, doc) => tx('readwrite', (l, d) => { const r = l.get(id); r.onsuccess = () => { if (!r.result) return; l.put({ ...r.result, ...o, ...(doc ? { at: Date.now() } : {}) }); if (doc) d.put(doc, id); }; return r; }).then((r) => !!r);
export async function create(pj, name, doc = { v: 1, items: {} }, o = {}) {
  const L = await list(pj); if (L.length >= MAXB) throw new Error('MAX');
  if (!name) { let n = L.length + 1; while (L.some((x) => x.name === 'ボード ' + n)) n++; name = 'ボード ' + n; }
  const id = newId(), at = Date.now(); await tx('readwrite', (l, d) => { l.put({ thumb: '', n: 0, ...o, id, pj, name, at, made: at }); d.put(doc, id); }); return id;
}
export async function copy(id, pj, name) { const m = await get(id), d = await read(id); if (!m || !d) throw new Error('NONE'); return create(pj || m.pj, name || m.name, d, { thumb: m.thumb, n: m.n }); }
export const remove = (id) => tx('readwrite', (l, d) => { l.delete(id); d.delete(id); });
export const removeAll = async (pj) => { for (const x of await list(pj)) await remove(x.id); };
/** 別の名前で保存したとき：ボードも写す（古いものから作り、並びの順を保つ） */
export const copyAll = async (from, to) => { for (const x of (await list(from)).reverse()) await copy(x.id, to); };
/** プロジェクトファイルに入れる分・ファイルから入れる分 */
export const pack = async (pj) => { const o = []; for (const x of (await list(pj)).reverse()) { const d = await read(x.id); if (d) o.push({ ...d, name: x.name, thumb: x.thumb }); } return o; };
export async function unpack(pj, L) {
  let bad = 0;
  for (const x of L) { const d = okBoard(x); if (!d) { bad++; continue; } try { await create(pj, String(x.name || '').slice(0, 60), d, { n: Object.keys(d.items).length, thumb: /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(x.thumb) ? x.thumb : '' }); } catch { bad++; } }
  return bad;
}
