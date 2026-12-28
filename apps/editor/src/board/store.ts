// @ts-nocheck
// ボードの保存（このブラウザの IndexedDB の ysw-board）。l は一覧、d は中身。プロジェクトは pj で分ける
import { IMG, MAXB, okBoard } from './model';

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
/** チームのボードの、この端末の写し。まだなければ作る（枚数の上限は、サーバーで数える） */
export const mirror = async (pj, x) => { const m = await get(x.id); if (m) return m; const o = { id: x.id, pj, name: x.name, thumb: x.thumb || '', n: x.n || 0, at: x.at || Date.now(), sv: 1, ep: '', v: 0, pd: {} }; await tx('readwrite', (l, d) => { l.put(o); d.put({ v: 1, items: {} }, x.id); }); return o; };
export async function copy(id, pj, name) { const m = await get(id), d = await read(id); if (!m || !d) throw new Error('NONE'); return create(pj || m.pj, name || m.name, d, { thumb: m.thumb, n: m.n }); }
export async function remove(id) { const f = refs(await read(id).catch(() => null)); await tx('readwrite', (l, d) => { l.delete(id); d.delete(id); }); if (f.size) await tidy(f).catch(() => {}); }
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

/* ---------- 画像 ----------
   中身は別のデータベース（ysw-board-img）に、中身から決めた名前で 1 回だけ置く。複製したボードどうしは同じものを使う */
let ibp = null;
const idb = () => ibp || (ibp = new Promise((ok, ng) => { const r = indexedDB.open('ysw-board-img', 1); r.onupgradeneeded = () => r.result.createObjectStore('i'); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); }).catch((e) => { ibp = null; throw e; }));
const itx = (mode, f) => idb().then((d) => new Promise((ok, ng) => { const t = d.transaction('i', mode), q = f(t.objectStore('i')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => ng(t.error); }));
const TYPE = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export const image = (f) => itx('readonly', (s) => s.get(f)).then((b) => (b ? new Blob([b], { type: TYPE[f.split('.')[1]] }) : null));
export const putImage = (f, buf) => itx('readwrite', (s) => s.put(buf, f));
const refs = (d) => new Set(d ? Object.values(d.items).filter((i) => i.k === 'img').map((i) => i.f) : []);
/** ボードを削除したとき：ほかのどのボードも使っていない画像を削除する */
async function tidy(f) { const L = (await tx('readonly', (_, d) => d.getAll())) || []; for (const d of L) for (const x of refs(okBoard(d))) f.delete(x); if (f.size) await itx('readwrite', (s) => { for (const x of f) s.delete(x); }); }
/** 画像のファイルを入れて、名前と大きさを返す。長い辺は 2000 px まで。JPEG・PNG・WebP 以外は PNG にする */
export async function addImage(file) {
  const u = URL.createObjectURL(file);
  try {
    const im = await new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ng(new Error('IMG')); i.src = u; }), w = im.naturalWidth || 800, h = im.naturalHeight || 600, k = Math.min(1, 2000 / Math.max(w, h)); let b = file, W = w, H = h;
    if (k < 1 || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 6e6) { const c = document.createElement('canvas'); W = c.width = Math.max(1, Math.round(w * k)); H = c.height = Math.max(1, Math.round(h * k)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, W, H); b = await new Promise((r) => c.toBlob(r, file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.88)); if (!b) throw new Error('IMG'); }
    const buf = await b.arrayBuffer(); let n; try { n = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].slice(0, 14).map((x) => x.toString(16).padStart(2, '0')).join(''); } catch { n = newId() + Math.random().toString(36).slice(2, 8); }
    const f = 'g' + n + '.' + (b.type === 'image/jpeg' ? 'jpg' : b.type === 'image/webp' ? 'webp' : 'png'); await putImage(f, buf); return { f, w: W, h: H };
  } finally { URL.revokeObjectURL(u); }
}
/** プロジェクトファイルに入れる画像：[名前, 中身] */
export async function packImages(L) { const f = new Set(L.flatMap((d) => [...refs(d)])), o = []; for (const x of f) { const b = await itx('readonly', (s) => s.get(x)); if (b) o.push([x, b]); } return o; }
export const unpackImage = async (f, buf) => { if (IMG.test(f) && !(await itx('readonly', (s) => s.getKey(f)))) await putImage(f, buf); };
