// @ts-nocheck
// Media Browser の「プロジェクト」：Matsuko Editor のプロジェクトを読む・変える（画面は projects.ts）。
// - デスクトップ版：最近のプロジェクト（Rust の projmedia.rs）
// - ブラウザ版：このブラウザのプロジェクト（localStorage の一覧と、プロジェクトごとの IndexedDB）
// - クラウド：「Matsuko Editor」フォルダーの .matsuko。見るだけ（変えるのは Matsuko Editor で開いて行う）
// Matsuko Editor が開いているプロジェクトは直接書かず、Editor に頼む（ui/projOps.ts）
import { applyOps, pkgJsonAt } from '../core/projMedia';
import { parseLib } from '../core/webLib';
import { slimForSnapshot, summarize } from '../core/history';
import { CL, cloudExpired, TEAM, cloudName, cloudOn, cloudProjects, cloudRange, cloudUser, isTm, tmPjs } from './cloud';

const T = window.__TAURI_INTERNALS__, DESK = !!T;
const call = (c, a) => T.invoke(c, a || {});
const WEB_KEY = 'matsuko.web.projects', PM_CH = 'matsuko.projmedia';
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/* ---------- 一覧 ---------- */
export async function localProjects() {
  if (DESK) {
    const L = await call('pm_projects');
    const th = await call('thumb_get', { keys: L.map((x) => 'dir:' + x.dir) }).catch(() => ({}));
    return L.map((x) => ({ key: 'd:' + x.dir, dir: x.dir, pkg: x.pkg, name: x.name, at: x.mt || 0, thumb: th['dir:' + x.dir] || '', place: 'この PC', project: norm(x.project) }));
  }
  let s = null; try { s = localStorage.getItem(WEB_KEY); } catch (e) { }
  const out = [];
  for (const e of parseLib(s).list) {
    const p = await readWeb(e.db).catch(() => null);
    if (p) out.push({ key: 'w:' + e.id, id: e.id, db: e.db, src: e.src || '', name: e.name || p.name || '無題のプロジェクト', at: e.at, thumb: e.thumb || '', place: 'このブラウザ', project: norm(p) });
  }
  return out.sort((a, b) => b.at - a.at);
}
/** この端末のすべてのプロジェクトの中身（素材を使っているかを調べるとき）。読めないものがあればエラー（なくなったデータベースは飛ばす） */
export async function localContents() {
  if (DESK) return (await call('pm_projects')).map((x) => x.project);
  let s = null; try { s = localStorage.getItem(WEB_KEY); } catch (e) { }
  const out = [];
  for (const e of parseLib(s).list) { const p = await readWeb(e.db); if (p) out.push(p); }
  return out;
}
const norm = (p) => { ['media', 'clips', 'tracks'].forEach((k) => { if (!Array.isArray(p[k])) p[k] = []; }); return p; };

/** つながっているクラウドの .matsuko。中身（project）は開いたときに読む */
export async function cloudList() {
  const out = [], errs = [];
  await Promise.all(['od', 'gd'].filter((pv) => CL.cfg && cloudOn(pv) && cloudUser(pv) && !cloudExpired(pv)).concat(tmPjs()).map(async (pv) => {
    try { (await cloudProjects(pv)).forEach((x) => out.push({ key: 'c:' + pv + ':' + x.id, cloud: pv, id: x.id, file: x.name, name: x.name.replace(/\.matsuko$/i, ''), at: x.mt, bytes: x.size, thumb: '', place: cloudName(pv), project: null })); }
    catch (e) { errs.push([pv, e]); }
  }));
  const keys = out.map((x) => x.cloud + ':' + x.id);
  let th = {};
  if (DESK) th = await call('thumb_get', { keys }).catch(() => ({}));
  else { try { th = JSON.parse(localStorage.getItem('matsuko.thumbs') || '{}') || {}; } catch (e) { } }
  out.forEach((x) => { const v = th[x.cloud + ':' + x.id], u = v && typeof v === 'object' ? v.t : v; if (typeof u === 'string' && u.startsWith('data:image/')) x.thumb = u; });
  /* チームの保存先のサムネイルは、サイトのサーバーにある */
  const tm = out.filter((x) => isTm(x.cloud)), tk = (x) => x.cloud + '.' + x.id, t = TEAM.who();
  if (tm.length && t) try {
    const r = await fetch(TEAM.api + 'edthumbs', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pid': t.pid, 'x-tok': t.tok }, body: JSON.stringify({ keys: tm.slice(0, 100).map(tk) }) });
    const o = r.ok ? (await r.json()).thumbs || {} : {};
    tm.forEach((x) => { const u = o[tk(x)]; if (typeof u === 'string' && u.startsWith('data:image/')) x.thumb = u; });
  } catch (e) { /* 絵がなくても一覧は出す */ }
  return { list: out.sort((a, b) => b.at - a.at), errs };
}

/** クラウドの .matsuko の project.json だけを読む（素材は受け取らない） */
export async function readCloud(e) {
  const R = await cloudRange(e.cloud, e.id), n = Math.min(R.size, 262144);
  const head = await R.range(0, n), at = pkgJsonAt(head);
  if (!at) throw new Error('このプロジェクトは一覧を読めません。Matsuko Editor で開いてください');
  const b = at.from + at.size <= n ? head.slice(at.from, at.from + at.size) : await R.range(at.from, at.from + at.size);
  const j = JSON.parse(new TextDecoder().decode(b));
  if (!j || !j.project || !j.meta || j.meta.app !== 'Matsuko Editor') throw new Error('Matsuko Editor のプロジェクトファイルではありません');
  const p = norm(j.project), files = j.meta.files || {};
  p.media.forEach((m) => { delete m.missing; if (m.file && !files[m.id] && !(m.cm && m.cm.id)) m.missing = 1; });
  return p;
}

/* ---------- ブラウザ版の IndexedDB ---------- */
function openDb(name) {
  return new Promise((ok, no) => {
    const q = indexedDB.open(name);
    let gone = false;
    /* ないデータベースを作らない */
    q.onupgradeneeded = () => { gone = true; q.transaction.abort(); };
    q.onerror = () => (gone ? ok(null) : no(q.error));
    q.onsuccess = () => { q.result.onversionchange = () => q.result.close(); ok(q.result); };
  });
}
const rq = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function withDb(name, fn) { const d = await openDb(name); if (!d) return null; try { return await fn(d); } finally { d.close(); } }
function readWeb(name) {
  return withDb(name, async (d) => {
    const t = d.transaction(['kv', 'files']), a = rq(t.objectStore('kv').get('project')), b = rq(t.objectStore('files').getAllKeys());
    const p = await a, keys = new Set(await b);
    if (!p || !Array.isArray(p.media)) return null;
    p.media.forEach((m) => { delete m.missing; if (m.file && !keys.has(m.id)) m.missing = 1; });
    return p;
  });
}
export function webFile(e, id) { return withDb(e.db, (d) => rq(d.transaction('files').objectStore('files').get(id))); }

/** 閉じているプロジェクト：読む・変える・書くを 1 つのまとまりで行う（途中で失敗したら、何も変わらない） */
function writeWeb(e, ops, files) {
  return withDb(e.db, (d) => new Promise((ok, no) => {
    /* 変える前の写しを、Matsuko Editor の「変更履歴・復元」に残す */
    const hs = d.objectStoreNames.contains('history');
    const t = d.transaction(['kv', 'files'].concat(hs ? ['history'] : []), 'readwrite'), kv = t.objectStore('kv'), fs = t.objectStore('files');
    let err = null;
    t.oncomplete = () => ok(true); t.onerror = t.onabort = () => no(err || t.error || new Error('保存できませんでした'));
    const g = kv.get('project');
    g.onsuccess = () => {
      try {
        const p = norm(g.result);
        /* 履歴を残せなくても、操作は続ける */
        if (hs) try { t.objectStore('history').add({ at: Date.now(), kind: 'media', summary: summarize(p), data: slimForSnapshot(p) }).onerror = (x) => { x.preventDefault(); x.stopPropagation(); }; } catch (x) { /* 残せない */ }
        const r = applyOps(p, ops);
        Object.keys(files).forEach((id) => fs.put(files[id], id));
        r.removed.forEach((id) => fs.delete(id));
        kv.put(p, 'project');
      } catch (x) { err = x; t.abort(); }
    };
  })).then((r) => { if (!r) throw new Error('プロジェクトが見つかりません'); });
}
function putFiles(e, files, del) {
  const ids = Object.keys(files); if (!ids.length) return Promise.resolve();
  return withDb(e.db, (d) => new Promise((ok, no) => { const t = d.transaction('files', 'readwrite'), s = t.objectStore('files'); ids.forEach((id) => { if (del) s.delete(id); else s.put(files[id], id); }); t.oncomplete = () => ok(true); t.onerror = t.onabort = () => no(t.error || new Error('保存できませんでした')); }));
}
/** 開いている Matsuko Editor のタブに頼む。受け取ったタブがなければ 'NONE' */
function askTab(e, ops, first) {
  return new Promise((ok, no) => {
    const ch = new BroadcastChannel(PM_CH), id = rid();
    let t = setTimeout(() => end(() => ok('NONE')), first);
    const end = (f) => { clearTimeout(t); ch.close(); f(); };
    ch.onmessage = (m) => {
      const d = m.data || {};
      if (d.got === id) { clearTimeout(t); t = setTimeout(() => end(() => no(new Error('Matsuko Editor が応答しませんでした'))), 60000); }
      if (d.re === id) end(() => (d.err ? no(new Error(d.err)) : ok('')));
    };
    ch.postMessage({ id, proj: e.id, ops, exp: Date.now() + first - 500 });
  });
}
async function viaTab(e, ops, files, first) {
  /* 追加する素材だけを先に入れておく。つなぎ直しの素材は、今のファイルがないので入れてよい */
  await putFiles(e, files);
  /* タブが受け取ったあとの失敗では消さない（素材だけが先にプロジェクトに入っていることがある） */
  const r = await askTab(e, ops, first);
  if (r === 'NONE') await putFiles(e, files, true);
  return r;
}
async function saveWeb(e, ops, files) {
  const direct = async () => { await writeWeb(e, ops, files); touchWeb(e.id); };
  if (navigator.locks) {
    const got = await navigator.locks.request('matsuko.proj.' + e.id, { ifAvailable: true }, async (lk) => { if (!lk) return false; await direct(); return true; });
    if (got) return;
    if ((await viaTab(e, ops, files, 6000)) === 'NONE') throw new Error('Matsuko Editor で開いています。閉じてからもう一度操作してください');
    return;
  }
  if (typeof BroadcastChannel !== 'undefined' && (await viaTab(e, ops, files, 1500)) !== 'NONE') return;
  await direct();
}
/** 一覧の日時を新しくする（ほかの項目は変えない） */
function touchWeb(id) {
  try { const o = JSON.parse(localStorage.getItem(WEB_KEY) || 'null'), x = o && Array.isArray(o.list) && o.list.find((y) => y.id === id); if (x) { x.at = Date.now(); localStorage.setItem(WEB_KEY, JSON.stringify(o)); } } catch (e) { }
}

/* ---------- デスクトップ版 ---------- */
async function saveDesk(e, ops) {
  for (let i = 0; i < 4; i++) {
    const r = await call('pm_read', { dir: e.dir });
    try {
      if (r.open) { await call('pm_send', { id: rid(), dir: e.dir, ops }); return; }
      const p = norm(r.project);
      applyOps(p, ops);
      /* 結び付いた .matsuko にはまだ入っていない印（Editor が開いたとき「未保存」にする） */
      if (e.pkg) p.mbEdit = 1;
      await call('pm_write', { dir: e.dir, project: p, rev: r.rev }); return;
    } catch (x) { if (!/^(OPEN|CLOSED|CHANGED)$/.test(String(x && x.message || x))) throw x; }
  }
  throw new Error('プロジェクトがほかで変更されています。もう一度操作してください');
}

/** 操作をプロジェクトに当てて保存する。files：ブラウザ版で一緒に入れる素材のファイル（素材の ID → Blob） */
export function saveOps(e, ops, files) { return DESK ? saveDesk(e, ops) : saveWeb(e, ops, files || {}); }
