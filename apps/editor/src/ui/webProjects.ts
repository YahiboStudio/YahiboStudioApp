// @ts-nocheck
/* ================================================================
   ブラウザ版：このブラウザに保存したプロジェクト（いくつでも）
   - 一覧は localStorage（core/webLib.ts）。中身はプロジェクトごとに別の IndexedDB のデータベース
   - 新規プロジェクト・プロジェクトを開く（一覧から／ファイルから）・削除
   - Yahibo Studio の Web 版（同じサイトの /app/）も、この一覧を読んで並べる。?open=ID で開く
   ================================================================ */
import { seqOf } from '../core/nest';
import { parseLib, current, addEntry, select, removeEntry, touch, sorted, markSrc, setUnsaved, unmarkSrc } from '../core/webLib';
import { IDB, flushWeb } from './store';
import { C, M, P, setP, migrate, emptyProject } from './project';
import { S } from './state';
import { h, ic } from './util';
import { memReset, resetProject, toast, ask } from './menus';
import { draw, go } from './render';
import { clampProg, drawFrame, E } from './engine';
import { historyReset, historyTick } from './history';
import { nameDlg } from './myTemplates';
import { fileDlg } from './fileDialog';
import { grabThumb, putThumb } from './projThumb';
import { typed } from '../core/mime';
import { holdWeb } from './projOps';
import { mapOthers } from '../core/seqs';
import { cloudRelink } from './onedrive';
import { HOST, saveNow, refreshRecent } from './desktop';
import { DESK_SRC_KEY, parseDesk, deskPut, deskSd, deskDel, deskDirOf } from '../core/deskSrc';
import { coKept } from './collab';
import { sweepRetired } from './shigoroLink';

export var WEB_KEY = 'matsuko.web.projects';
export var LIB = null;
var lastThumb = 0;

function readLib() { var s = null; try { s = localStorage.getItem(WEB_KEY); } catch (e) {} LIB = parseLib(s); }
function writeLib() { try { localStorage.setItem(WEB_KEY, JSON.stringify(LIB)); } catch (e) {} }
function newId() { var c = 'abcdefghijkmnpqrstuvwxyz23456789', a = new Uint8Array(10), s = ''; crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) s += c[a[i] % c.length]; return s; }

/* 開いているデータベースから、プロジェクトを読み込む */
export function loadWeb() {
  return IDB.get('kv', 'project').then(function (o) {
    if (!o || !o.media) { draw(); historyReset(); return; }
    sweepRetired(o);
    return Promise.all(o.media.map(function (m) { if (!m.file) return null; return IDB.get('files', m.id).then(function (b) { if (b) m.url = URL.createObjectURL(typed(b, m.f || '')); }); })).then(function () {
      o.media = o.media.filter(function (m) { return !m.file || m.url; }); setP(migrate(o));
      var ids = {}; P.media.forEach(function (m) { ids[m.id] = 1; }); var has = function (c) { return !c.m || ids[c.m] || seqOf(c.m); }; P.clips = P.clips.filter(has); mapOthers(P, function (L) { return L.filter(has); });
      if (!M(S.media)) S.media = P.media[0] ? P.media[0].id : null;
      if (!M(S.src)) S.src = (P.media.filter(function (m) { return m.k === '映像'; })[0] || {}).id || null;
      S.sel = S.sel.filter(function (id) { return !!C(id); }); S.pps = null; clampProg(); S.savedAt = null; S.dirty = false; draw(); historyReset(); historyTick('open');
      cloudRelink();
    });
  });
}

/* 起動したとき：一覧を読み、開いているプロジェクト（?open=ID があればそれ）を開く */
export function webBoot() {
  readLib();
  try {
    var q = new URLSearchParams(location.search).get('open');
    if (q) { LIB = select(LIB, q); writeLib(); var u = new URL(location.href); u.searchParams.delete('open'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
  } catch (e) {}
  /* ブラウザが容量の足りないときに勝手に消さないように頼む（断られても動く） */
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
  return holdWeb(current(LIB).id).then(function () { return IDB.open(current(LIB).db); }).then(function (ok) { if (ok) return loadWeb(); });
}

/* 保存したとき（store.ts の saveP）：一覧の名前・日時・サムネイルを新しくする */
export function webTouch() {
  if (!LIB) return;
  var th;
  if (Date.now() - lastThumb > 15000 && !E.playing) { th = grabThumb(); if (th) lastThumb = Date.now(); }
  /* Portal が一覧を変えている（複製・削除）ことがあるので、読み直してから書く */
  var c = current(LIB); readLib(); if (!LIB.list.some(function (e) { return e.id === c.id; })) LIB.list.unshift(c); LIB.cur = c.id;
  LIB = touch(LIB, P.name || '', Date.now(), th); if (S.dirty && !coKept()) LIB = setUnsaved(LIB, true); writeLib();
  if (th) putThumb(th);
}


/* 別のプロジェクトに切り替える。fresh があれば、空のデータベースにその中身で始める */
function switchTo(nextLib, fresh) {
  return flushWeb().then(function () {
    memReset(); setP(emptyProject()); S.sel = []; S.t.edit = 0; S.t.cut = 0; S.bin = 'all'; S.pps = null; S.tlx = S.tly = 0;
    try { if (IDB.db) IDB.db.close(); } catch (e) {}
    IDB.db = null; LIB = nextLib; writeLib(); lastThumb = 0;
    return holdWeb(current(LIB).id).then(function () { return IDB.open(current(LIB).db); });
  }).then(function (ok) {
    if (!ok) { toast('このブラウザに保存できません'); return; }
    S.savedAt = null;
    if (fresh) { resetProject(fresh); return; }
    return loadWeb();
  });
}

/* 新しいプロジェクトを作って開く（今のプロジェクトは一覧に残る） */
export function webCreate(name, np) {
  if (!LIB) readLib();
  np = np || emptyProject(); np.name = name;
  return switchTo(addEntry(LIB, newId(), name, Date.now()), np);
}
export function webNewDlg() { nameDlg('新規プロジェクト', '', '作成', function (name) { webCreate(name || '無題のプロジェクト').then(function () { go('media'); toast('プロジェクト「' + (name || '無題のプロジェクト') + '」を作成しました'); }); }, 80); }

export function webOpen(id) {
  if (!LIB) readLib();
  if (id === LIB.cur) { document.getElementById('dlg').hidden = true; return; }
  document.getElementById('dlg').hidden = true;
  switchTo(select(LIB, id)).then(function () { toast('「' + (P.name || '無題のプロジェクト') + '」を開きました'); });
}

export function webDelete(id) {
  if (!LIB) readLib();
  var e = LIB.list.filter(function (x) { return x.id === id; })[0]; if (!e || id === LIB.cur) return;
  ask('プロジェクトを削除', '「' + (e.name || '無題のプロジェクト') + '」と、このブラウザに保存した素材を削除します。', '削除', function () {
    LIB = removeEntry(LIB, id); writeLib();
    try { indexedDB.deleteDatabase(e.db); } catch (x) {}
    toast('「' + (e.name || '無題のプロジェクト') + '」を削除しました'); webOpenDlg();
  });
}

/* デスクトップ版：開いているフォルダーと、クラウドの元の対応（core/deskSrc.ts） */
function dir() { return HOST.project.current ? HOST.project.current.dir : ''; }
export function deskMap() { var s = null; try { s = localStorage.getItem(DESK_SRC_KEY); } catch (e) { } return parseDesk(s); }
function deskSave(m) { try { localStorage.setItem(DESK_SRC_KEY, JSON.stringify(m)); } catch (e) { } }
/** 記録のない前からの写しに、一覧の名前で見つけた元を記す。未保存の変更があるか分からないので、開くときに残す */
export function deskAdopt(d, src) { var m = deskMap(); if (m[d] || deskDirOf(m, src)) return false; m[d] = { src: src, sd: true }; deskSave(m); return true; }
/** クラウドから開き直す前：前の写しにクラウドへ保存していない変更があれば、PC に複製を残す。結果：残したフォルダー（なければ ''） */
export function deskKeep(src) {
  var m = deskMap(), d = deskDirOf(m, src); if (!d || !m[d].sd) return Promise.resolve('');
  return (d === dir() ? saveNow() : Promise.resolve()).then(function () { return window.__TAURI_INTERNALS__.invoke('project_copy', { dir: d }); }).then(function (to) { refreshRecent(); return to; }, function (e) {
    /* 一覧にない・フォルダーがもうない：残すものがない */
    if (/最近開いたプロジェクトにありません/.test(String(e && e.message || e))) return '';
    throw new Error('未保存の変更を複製できませんでした：' + (e && e.message || e));
  });
}

/** クラウドのファイルを開いた・保存したとき：今のプロジェクトにその元を記し、同じファイルの古い写しを削除する（開くたびに増えないように） */
export function webMark(src, sv) {
  if (HOST) { var d = dir(); if (d) { S.dirty = false; deskSave(deskPut(deskMap(), d, src, sv == null ? undefined : String(sv))); } return; }
  if (!LIB) readLib();
  var r = markSrc(LIB, src, sv == null ? undefined : String(sv)); LIB = r.lib; S.dirty = false; writeLib();
  r.old.forEach(function (e) { webDrop(e.id); });
  if (r.kept.length) toast('クラウドのファイルを開きました。クラウドに保存していなかった変更は、「' + r.kept[0].name + '」としてこのブラウザに残しました');
}
/** 今のプロジェクトの写しを残す（同時編集に入ると、画面の中身がほかのメンバーのものに置き換わるため）。結果：残した名前 */
export function webKeepCopy() {
  if (HOST) return saveNow().then(function () { return window.__TAURI_INTERNALS__.invoke('project_copy', { dir: dir() }); }).then(function () { refreshRecent(); return (P.name || '無題のプロジェクト') + ' のコピー'; });
  if (!LIB) readLib();
  var name = (P.name || '無題のプロジェクト') + '（未保存の変更）', o = JSON.parse(JSON.stringify(P, function (k, v) { return k === 'url' || k === 'loading' ? undefined : v; })), id = newId(), e = addEntry(LIB, id, name, Date.now()).list[0], to = null;
  o.name = name;
  return new Promise(function (ok, no) {
    var q = indexedDB.open(e.db, 3);
    q.onupgradeneeded = function () { ['files', 'kv'].forEach(function (n) { if (!q.result.objectStoreNames.contains(n)) q.result.createObjectStore(n); }); };
    q.onsuccess = function () { to = q.result; ok(); }; q.onerror = function () { no(q.error); };
  }).then(function () {
    var put = function (s, k, v) { return new Promise(function (ok, no) { var tx = to.transaction(s, 'readwrite'); tx.objectStore(s).put(v, k); tx.oncomplete = ok; tx.onerror = tx.onabort = function () { no(tx.error || new Error('store')); }; }); };
    return o.media.filter(function (m) { return m.file; }).reduce(function (q, m) { return q.then(function () { return IDB.get('files', m.id); }).then(function (b) { if (b && b.arrayBuffer) return put('files', m.id, b); }); }, Promise.resolve()).then(function () { return put('kv', 'project', o); });
  }).then(function () {
    to.close(); readLib(); var c = LIB.cur, t = current(LIB).thumb; if (t) e.thumb = t; LIB = select(addEntry(LIB, id, name, Date.now()), c); LIB.list = LIB.list.map(function (x) { return x.id === id ? e : x; }); writeLib(); return name;
  }, function (er) { if (to) to.close(); try { indexedDB.deleteDatabase(e.db); } catch (x) { } throw er; });
}
/** 今のプロジェクトの一覧の項目（クラウドの元 src・版の印 sv・未保存の印 sd） */
export function webCur() { if (HOST) return deskMap()[dir()] || null; readLib(); return LIB.list.filter(function (x) { return x.id === LIB.cur; })[0] || null; }
/** クラウドに保存していない変更の印を変える（同時編集で、ほかの人が保存したとき・前の版の写しで分からないとき） */
export function webUnsaved(sd, sv) { if (HOST) { deskSave(deskSd(deskMap(), dir(), sd, sv == null ? undefined : String(sv))); if (!sd) S.dirty = false; return; } readLib(); LIB = setUnsaved(LIB, sd, sv == null ? undefined : String(sv)); if (!sd) S.dirty = false; writeLib(); }
/** クラウドの元から切り離す */
export function webUnmark() { if (HOST) { deskSave(deskDel(deskMap(), dir())); return; } readLib(); LIB = unmarkSrc(LIB); writeLib(); }

/** 今のプロジェクトの ID（チームで共有したプロジェクトを読み込み直すときに、前の写しを片付けるため：onedrive.ts） */
/** そのクラウドのファイル（src）を前に開いた、このブラウザのプロジェクトの保存（IndexedDB の名前）。なければ '' */
export function webDbOf(src) { readLib(); var e = LIB && src ? LIB.list.filter(function (x) { return x.src === src; })[0] : null; return e ? e.db : ''; }
export function webCurId() { if (!LIB) readLib(); return LIB ? LIB.cur : ''; }
/** 確かめずに一覧と素材を削除する（読み込み直した前の写し。今のプロジェクトは削除しない） */
export function webDrop(id) {
  if (!LIB) readLib();
  var e = LIB.list.filter(function (x) { return x.id === id; })[0]; if (!e || id === LIB.cur) return;
  LIB = removeEntry(LIB, id); writeLib();
  try { indexedDB.deleteDatabase(e.db); } catch (x) {}
}

function when(t) {
  if (!t) return '—';
  var d = new Date(t), n = new Date(), p = function (x) { return ('0' + x).slice(-2); };
  return (d.toDateString() === n.toDateString() ? '今日 ' : (d.getMonth() + 1) + '月' + d.getDate() + '日 ') + p(d.getHours()) + ':' + p(d.getMinutes());
}

/** このブラウザに保存したプロジェクトの一覧（新しい順。保存の画面：fileDialog.ts） */
export function webList() {
  if (!LIB) readLib();
  if (P.name !== undefined) LIB = touch(LIB, P.name || '', current(LIB).at || Date.now());
  return sorted(LIB).filter(function (e) { return e.at || e.id === LIB.cur; }).map(function (e) { return { id: e.id, name: e.name || '無題のプロジェクト', at: e.at || 0, thumb: e.thumb || '', cur: e.id === LIB.cur, src: e.src || '' }; });
}

/* プロジェクトを開く：保存の画面の「このブラウザ」 */
export function webOpenDlg() { fileDlg('open', 'web'); }
/* ファイル（.matsuko）を開くとき：新しいプロジェクトとして入れる（今のプロジェクトは一覧に残る） */
export function webFromFile(name, then) { return webCreate(name).then(then); }
