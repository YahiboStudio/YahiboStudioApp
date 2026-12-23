// @ts-nocheck
/* ================================================================
   保存・開くの画面（ファイルマネージャーの形。イメージ図：docs/mockups/save-dialog/）
   - 左：場所。デスクトップ版は「この PC」（デスクトップ・書類・ダウンロード）・同期フォルダー（OneDrive など）・
     Google ドライブ（API）。ブラウザ版は「このブラウザ」・OneDrive・Google ドライブ。開くときは「チームで共有」も
   - まん中：一覧（フォルダーとプロジェクトファイル .matsuko）。リストとアイコンの表示、検索、新しいフォルダー
   - 下：名前と保存先（保存）／開く
   - 中身の読み書きは、今までの処理をそのまま使う（packProject・unpackProject・onedrive.ts・webProjects.ts・projectFile.ts）
   - 書き出し（exportDlg）：画像・動画・音声の保存先を、同じ画面で選ぶ。ブラウザ版の「ダウンロード」と OneDrive・Google ドライブなど。
     下に形式（PNG・JPEG など）を選ぶ欄を出す。選んだ場所は、呼んだ側（exporter.ts）が書く
   ================================================================ */
import { S } from './state';
import { PREF } from './prefs';
import { P } from './project';
import { HOST, RECENT, projName, packProject, unpackProject, openProject } from './desktop';
import { ACT } from './actions';
import { toast } from './menus';
import { h } from './util';
import { bytes } from './progressDlg';
import { saveP, flushWeb } from './store';
import { head } from './render';
import { canSave } from './storeLicense';
import { DOC_ICON } from './docIcon';
import { cloudReattach, odOn, gdOn, cloudBack, cloudList, cloudLogin, cloudOpen, cloudSaveAs, cloudDetach, lockWho, teamList, teamShareStart, shareOk, openShare, openTeamFile, isLoginErr, CLOUD_DIR } from './onedrive';
import { webCur, webList, webOpen, webDelete } from './webProjects';
import { saveProjectFile, openProjectFile } from './projectFile';
import { tmOn, tmList, tmCached, TM } from './teamDrive';

var EXT = '.matsuko';
var VKEY = 'matsuko.fdView';
var XKEY = 'matsuko.exDir';
var FD = null;
var TOK = 0;

/* ---------- アイコン ---------- */
function sv(p, fill) { return '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"' + (fill ? '' : ' fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"') + '>' + p + '</svg>'; }
var IC = {
  x: sv('<path d="M6 6l12 12M18 6 6 18"/>'),
  back: sv('<path d="m14 6-6 6 6 6"/>'),
  fwd: sv('<path d="m10 6 6 6-6 6"/>'),
  up: sv('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  re: sv('<path d="M19 12a7 7 0 1 1-2-4.9M19 4v4h-4"/>'),
  nf: sv('<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/><path d="M12 10.5v5M9.5 13h5"/>'),
  list: sv('<path d="M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01"/>'),
  grid: sv('<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>'),
  find: sv('<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>'),
  clock: sv('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>'),
  pc: sv('<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>'),
  web: sv('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>'),
  dir: sv('<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>'),
  team: sv('<circle cx="9" cy="9" r="3.2"/><circle cx="17" cy="10" r="2.5"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5M15 15.2c3 0 5.2 1.3 6 3.8"/>'),
  trash: sv('<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>'),
  od: sv('<path d="M7 18h11a4 4 0 0 0 .4-7.98A6 6 0 0 0 7.2 9.1 4.5 4.5 0 0 0 7 18z" fill="#2b88d8"/>', 1),
  gd: sv('<path d="M8.5 3 2.5 13.5 6 19.5l6-10.5z" fill="#1fa463"/><path d="M15.5 3h-7l6 10.5h7z" fill="#ffd04b"/><path d="M6 19.5h12l3.5-6h-12z" fill="#4688f4"/>', 1),
  cloud: sv('<path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.3 9.2 4.5 4.5 0 0 0 7 18z"/>'),
  dl: sv('<path d="M12 4v11M7 10l5 5 5-5M5 19h14"/>'),
  img: sv('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4 4"/>'),
  vid: sv('<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m10 9.5 5 2.5-5 2.5z"/>')
};
function folderBig(s) { return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" fill="#6f9fd8"/></svg>'; }
function ib(icon, label, a, v, on, dis) { return '<button type="button" class="fd-ib' + (on ? ' on' : '') + '" title="' + label + '" aria-label="' + label + '"' + (a ? ' data-a="' + a + '"' + (v != null ? ' data-v="' + h(v) + '"' : '') : '') + (dis ? ' disabled' : '') + '>' + icon + '</button>'; }
function b(label, a, v, cls, dis) { return '<button type="button" class="b' + (cls ? ' ' + cls : '') + '" data-a="' + a + '"' + (v != null ? ' data-v="' + h(v) + '"' : '') + (dis ? ' disabled' : '') + '>' + label + '</button>'; }

/* ---------- 文字 ---------- */
function when(t) {
  if (!t) return '';
  var d = new Date(t), n = new Date(), p = function (x) { return ('0' + x).slice(-2); };
  return (d.toDateString() === n.toDateString() ? '今日 ' : (d.getFullYear() !== n.getFullYear() ? d.getFullYear() + '年' : '') + (d.getMonth() + 1) + '月' + d.getDate() + '日 ') + p(d.getHours()) + ':' + p(d.getMinutes());
}
function stem(n) { return String(n || '').replace(FD && FD.mode === 'export' ? /\.[a-z0-9]{2,5}$/i : /\.matsuko$/i, ''); }
function clean(n) { return String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(FD && FD.mode === 'export' ? new RegExp('\\.' + exExt() + '$', 'i') : /\.matsuko$/i, '').trim().slice(0, 120); }
/** 書き出し：選んでいる形式・拡張子・一覧に出すファイル */
function exFmt() { var L = FD.ex.formats; return L.filter(function (f) { return f.id === FD.fmt; })[0] || L[0]; }
function exExt() { return exFmt().ext; }
function exExts() { var e = exExt(); return e === 'jpg' ? ['jpg', 'jpeg'] : [e]; }
function exRe() { return new RegExp('\\.(' + exExts().join('|') + ')$', 'i'); }
function fext() { return FD.mode === 'export' ? '.' + exExt() : EXT; }
function sep(d) { return String(d).indexOf('\\') >= 0 ? '\\' : '/'; }
function join(d, n) { var s = sep(d); return String(d).replace(/[\\/]+$/, '') + s + n; }
function lk(o) { return o && o.who ? o.who : lockWho(o) || 'ほかのメンバー'; }
function view() { try { return localStorage.getItem(VKEY) === 'grid' ? 'grid' : 'list'; } catch (e) { return 'list'; } }

/* ---------- 場所 ---------- */
function places() {
  var L = [];
  var ex = FD.mode === 'export';
  if (FD.mode === 'open' && HOST && RECENT && RECENT.length) L.push({ g: 'よく使う', id: 'recent', name: '最近', icon: IC.clock });
  if (HOST) {
    L.push({ g: '場所', id: 'pc', name: 'この PC', icon: IC.pc });
    (FD.fp || []).filter(function (p) { return p.id !== 'home'; }).forEach(function (p) { L.push({ g: '場所', id: 'fp:' + p.id, name: p.name, icon: IC.dir, sub: 1, path: p.path }); });
    (FD.sf || []).forEach(function (f, i) {
      if ((f.service === 'gdrive' && gdOn()) || (f.service === 'onedrive' && odOn())) return; /* Google ドライブ・OneDrive は API の場所を使う（ブラウザ版と同じ一覧にするため） */
      L.push({ g: '場所', id: 'sf:' + i, name: f.name, icon: f.service === 'onedrive' ? IC.od : f.service === 'gdrive' ? IC.gd : IC.cloud, path: f.path });
    });
  } else if (ex) L.push({ g: '場所', id: 'dl', name: 'ダウンロード', icon: IC.dl });
  else L.push({ g: '場所', id: 'web', name: 'このブラウザ', icon: IC.web });
  if (odOn()) L.push({ g: '場所', id: 'od', name: 'OneDrive', icon: IC.od, pv: 'od' });
  if (gdOn()) L.push({ g: '場所', id: 'gd', name: 'Google ドライブ', icon: IC.gd, pv: 'gd' });
  if (FD.mode === 'open' && shareOk()) L.push({ g: 'チーム', id: 'team', name: 'チームで共有', icon: IC.team });
  /* チームの保存先（管理者がつないだ Google ドライブ。ブラウザ版・デスクトップ版） */
  if (tmOn()) tmCached().filter(function (t) { return FD.mode === 'open' ? !t.store : !ex || cloudBack('tm:' + t.id).canWrite(); }).forEach(function (t) { L.push({ g: 'チームの保存先', id: 'tm:' + t.id, name: t.name, icon: IC.team, pv: 'tm:' + t.id }); });
  return L;
}
function placeOf(id) { return places().filter(function (p) { return p.id === id; })[0] || null; }
function kindOf(id) { return id === 'pc' || /^(fp|sf):/.test(id) ? 'fs' : /^tm:/.test(id) ? 'tm' : id; }
function isCl(k) { return k === 'od' || k === 'gd' || k === 'tm'; }
/** 開いているクラウドのファイルの場所の名前 */
function odPlace() { return S.od ? (S.od.pv === 'tm' ? 'tm:' + S.od.tm : S.od.pv) : ''; }
function cloudState(pv) { var x = cloudBack(pv); return x.ready() ? 'ok' : x.user() ? 'expired' : 'login'; }
function dot(p) {
  if (!p.pv) return '';
  var st = cloudState(p.pv);
  return st === 'ok' ? '<span class="fd-dot" title="接続しています"></span>' : st === 'expired' ? '<span class="fd-dot wn" title="接続が解除されています"></span>' : '<span class="fd-dot off" title="' + (/^tm:/.test(p.pv) ? '接続されていません' : 'ログインしていません') + '"></span>';
}
function defPlace() {
  if (FD.mode === 'export') {
    var last = ''; try { last = localStorage.getItem(XKEY) || ''; } catch (e) { }
    if (/^(od|gd|tm:.+)$/.test(last) && placeOf(last)) return { id: last };
    if (!HOST) return { id: 'dl' };
    return { id: 'pc', dir: /^[\\/]|^[A-Za-z]:/.test(last) ? last : P.saveFile ? P.saveFile.replace(/[\\/][^\\/]*$/, '') : null };
  }
  if (S.od && S.od.p === P && placeOf(odPlace())) return { id: odPlace() };
  if (S.od && S.od.p === P && S.od.pv === 'tm' && placeOf('team')) return { id: 'team' };
  if (HOST && PREF && (PREF.cloud === 'gd:' || PREF.cloud === 'od:') && !P.saveFile && placeOf(PREF.cloud.slice(0, 2))) return { id: PREF.cloud.slice(0, 2) };
  if (HOST) return { id: 'pc', dir: P.saveFile ? P.saveFile.replace(/[\\/][^\\/]*$/, '') : null };
  return { id: 'web' };
}

/* ---------- 開く ---------- */
/** mode：'save'（名前を付けて保存）・'open'。place：はじめに出す場所 */
export function fileDlg(mode, place) {
  var nm = S.od && S.od.p === P && S.od.name ? stem(S.od.name) : P.saveFile ? stem(P.saveFile.split(/[\\/]/).pop()) : (projName() || '無題のプロジェクト');
  FD = { mode: mode, id: '', dir: null, root: '', parent: null, exists: true, items: [], st: 'load', err: '', sel: -1, q: '', name: clean(nm) || '無題のプロジェクト', share: false, hist: [], fwd: [], fp: [], sf: [], ow: null, mk: false };
  var start = place ? { id: place } : defPlace();
  draw();
  (HOST ? Promise.all([HOST.sys.fsPlaces().catch(function () { return []; }), HOST.sys.cloudFolders().catch(function () { return []; }), tmList().catch(function () { return []; })]) : tmList().catch(function () { return []; }).then(function () { return [[], []]; })).then(function (r) {
    if (!FD) return;
    FD.fp = r[0] || []; FD.sf = r[1] || [];
    if (!placeOf(start.id)) start = { id: HOST ? 'pc' : 'web' };
    goTo(start.id, start.dir || null, true);
  });
}
/** 書き出しの保存先を選ぶ。o：{ title, name（拡張子なし）, formats: [{ id, label, ext }], fmt, onPick(先, 形式) }
    先：{ k: 'fs', path, dir, mk（フォルダーを作る） }・{ k: 'dl', name }（ブラウザのダウンロード）・{ k: 'cl', pv, name, force } */
export function exportDlg(o) {
  FD = { mode: 'export', ex: o, fmt: o.fmt || o.formats[0].id, id: '', dir: null, root: '', parent: null, exists: true, items: [], st: 'load', err: '', sel: -1, q: '', name: '', share: false, hist: [], fwd: [], fp: [], sf: [], ow: null, mk: false };
  FD.name = clean(o.name) || 'export';
  draw();
  (HOST ? Promise.all([HOST.sys.fsPlaces().catch(function () { return []; }), HOST.sys.cloudFolders().catch(function () { return []; }), tmList().catch(function () { return []; })]) : tmList().catch(function () { return []; }).then(function () { return [[], []]; })).then(function (r) {
    if (!FD) return;
    FD.fp = r[0] || []; FD.sf = r[1] || [];
    var start = defPlace();
    if (!placeOf(start.id)) start = { id: HOST ? 'pc' : 'dl' };
    goTo(start.id, start.dir || null, true);
  });
}
function close() { FD = null; document.getElementById('dlg').hidden = true; }
function goTo(id, dir, noHist) {
  if (FD.id && !noHist) { FD.hist.push({ id: FD.id, dir: FD.dir }); FD.fwd = []; }
  var p = placeOf(id);
  FD.id = id; FD.sel = -1; FD.ow = null; FD.mk = false; FD.err = '';
  FD.dir = dir || (p && p.path ? (id.indexOf('sf:') === 0 ? join(p.path, CLOUD_DIR) : p.path) : null);
  FD.root = p && p.path && (id.indexOf('sf:') === 0 || id.indexOf('fp:') === 0) && FD.dir.indexOf(p.path) === 0 ? p.path : '';
  load();
}
function load() {
  var t = ++TOK, k = kindOf(FD.id), done = function (items) { if (t !== TOK || !FD) return; FD.items = items; FD.st = 'ok'; draw(); };
  var fail = function (e) { if (t !== TOK || !FD) return; FD.items = []; if (isLoginErr(e)) FD.st = 'expired'; else { FD.st = 'err'; FD.err = String(e && e.message || e); } draw(); };
  FD.st = 'load'; draw();
  if (k === 'dl') { done([]); return; }
  if (k === 'fs') {
    HOST.sys.fsList(FD.dir, FD.mode === 'export' ? exExts() : null).then(function (L) {
      if (t !== TOK || !FD) return;
      FD.dir = L.dir; FD.parent = L.parent; FD.exists = L.exists;
      done(L.items.map(function (x) { return { k: x.dir ? 'dir' : 'file', name: x.name, id: x.path, mt: x.mt, size: x.dir ? null : x.size, lock: x.locked_by ? { who: x.locked_by } : null, open: !x.dir && x.path === P.saveFile }; }));
    }).catch(fail);
  } else if (k === 'web') {
    done(webList().map(function (e) { return { k: 'web', name: e.name, id: e.id, mt: e.at, thumb: e.thumb, open: e.cur }; }));
  } else if (isCl(k)) {
    var pid = FD.id, st = cloudState(pid);
    if (st !== 'ok') { FD.st = st; FD.items = []; draw(); return; }
    cloudList(pid, FD.mode === 'export' ? exRe() : null).then(function (L) { done(L.map(function (x) { return { k: 'cloud', name: x.name, id: x.id, mt: x.mt, size: x.size, lock: x.lockedBy || null, raw: x, open: !!(S.od && S.od.p === P && odPlace() === pid && S.od.id === x.id) }; })); }).catch(fail);
  } else if (k === 'team') {
    teamList().then(function (L) {
      done(L.map(function (x) { return { k: 'team', name: x.name, id: x.fid, mt: x.saved || x.at || 0, pj: x.pjName || '', ed: x.editor && !(S.od && S.od.id === x.fid) ? (x.editorName || 'ほかのメンバー') : '', raw: x, open: !!(S.od && S.od.p === P && S.od.id === x.fid) }; }));
    }).catch(fail);
  } else if (k === 'recent') {
    done((RECENT || []).map(function (r) { return { k: 'rec', name: r.name, id: r.dir, mt: r.mt || 0, open: !!(HOST.project.current && HOST.project.current.dir === r.dir) }; }));
  }
}

/* ---------- 描く ---------- */
function shown() {
  var q = FD.q.trim().toLowerCase();
  return FD.items.map(function (x, i) { x.i = i; return x; }).filter(function (x) { return !q || x.name.toLowerCase().indexOf(q) >= 0; });
}
function crumb() {
  var k = kindOf(FD.id), p = placeOf(FD.id) || {};
  if (k === 'fs' && FD.dir) {
    var s = sep(FD.dir), root = FD.root, parts = [], acc = '';
    var rel = root && FD.dir.indexOf(root) === 0 ? FD.dir.slice(root.length) : FD.dir;
    if (root) { parts.push({ n: p.name, d: root }); acc = root; }
    rel.split(/[\\/]/).forEach(function (seg, i) {
      if (!seg) { if (i === 0 && !root) { acc = s; } return; }
      acc = acc ? (acc.slice(-1) === s ? acc + seg : acc + s + seg) : (/^[A-Za-z]:$/.test(seg) ? seg + s : seg);
      parts.push({ n: seg, d: acc });
    });
    if (parts.length > 4) parts = [{ n: '…', d: parts[parts.length - 5].d }].concat(parts.slice(-4));
    return parts.map(function (x, i) { return i === parts.length - 1 ? '<span class="cur">' + h(x.n) + '</span>' : '<button type="button" data-a="fdDir" data-v="' + h(x.d) + '">' + h(x.n) + '</button><i>›</i>'; }).join('');
  }
  if (k === 'tm') return '<span>チームの保存先</span><i>›</i><span class="cur">' + h(p.name || '') + '</span>';
  if (k === 'od' || k === 'gd') return '<span>' + h(p.name || '') + '</span><i>›</i><span class="cur">' + h(CLOUD_DIR) + '</span>';
  return '<span class="cur">' + h(p.name || '') + '</span>';
}
function status(x) {
  if (x.lock) return '<span class="fd-tag wn">' + h(lk(x.lock)) + ' が編集中</span>';
  if (x.k === 'team' && x.ed) return '<span class="fd-tag wn">' + h(x.ed) + ' が編集中</span>';
  if (x.open) return '<span class="fd-tag">開いている</span>';
  if (x.k === 'team' && x.pj) return '<span class="fd-tag">' + h(x.pj) + '</span>';
  return '';
}
function icon(x, big) {
  if (x.k === 'dir') return big ? folderBig(56) : '<span class="fd-fi">' + folderBig(22) + '</span>';
  if (big && x.thumb) return '<span class="fd-th" style="background-image:url(' + x.thumb + ')"></span>';
  if (FD.mode === 'export') { var ic = /\.(mp4|m4a|webm)$/i.test(x.name) ? IC.vid : IC.img; return big ? '<span class="fd-cic2">' + ic.replace(/width="16" height="16"/, 'width="48" height="48"') + '</span>' : '<span class="fd-fi">' + ic.replace(/width="16" height="16"/, 'width="20" height="20"') + '</span>'; }
  return '<img class="' + (big ? 'fd-big' : 'fd-doc') + '" src="' + DOC_ICON + '" alt="">';
}
function listHtml() {
  var st = FD.st, k = kindOf(FD.id);
  if (st === 'load') return '<div class="fd-empty"><span class="mu">読み込み中…</span></div>';
  if (st === 'expired' || st === 'login') {
    var p = placeOf(FD.id) || {};
    if (k === 'tm') return '<div class="fd-empty"><div class="fd-login">' + (p.icon || '').replace(/width="16" height="16"/, 'width="44" height="44"') + '<b>チームの保存先が接続されていません</b>' + b('Google ドライブをつなぐ', 'fdLogin', null, 'pri') + '</div></div>';
    return '<div class="fd-empty"><div class="fd-login">' + (p.icon || '').replace(/width="16" height="16"/, 'width="44" height="44"') + '<b>' + (st === 'expired' ? '接続が解除されています' : h(p.name) + 'にログインしていません') + '</b>' + b(st === 'expired' ? '再ログイン' : 'ログイン', 'fdLogin', null, 'pri') + '</div></div>';
  }
  if (st === 'err') return '<div class="fd-empty"><span class="t-er">' + h(FD.err) + '</span></div>';
  if (k === 'dl') return '<div class="fd-empty"><div class="fd-login">' + IC.dl.replace(/width="16" height="16"/, 'width="44" height="44"') + '<b>ブラウザのダウンロードに保存します</b><span class="mu">保存する場所は、ブラウザの設定で変えられます</span></div></div>';
  var L = shown(), mk = FD.mk ? '<div class="fd-r fd-mk"><span class="fd-fi">' + folderBig(22) + '</span><input class="inp" id="fdMk" aria-label="新しいフォルダーの名前" value="新しいフォルダー"></div>' : '';
  if (!L.length && !mk) return '<div class="fd-empty"><span class="mu">' + (FD.q ? '見つかりません' : 'ありません') + '</span></div>';
  var del = function (x) { return x.k === 'web' && !x.open ? '<button type="button" class="fd-ib fd-del" data-a="fdDel" data-v="' + h(x.id) + '" title="削除" aria-label="' + h(x.name) + ' を削除">' + IC.trash + '</button>' : ''; };
  if (view() === 'grid') {
    return '<div class="fd-grid">' + L.map(function (x) {
      return '<button type="button" class="fd-card' + (x.i === FD.sel ? ' sel' : '') + '" data-a="fdSel" data-v="' + x.i + '" title="' + h(x.name) + '"><span class="fd-cic">' + icon(x, 1) + '</span><span class="fd-cn">' + h(x.k === 'file' || x.k === 'cloud' ? stem(x.name) : x.name) + '</span><span class="fd-cd">' + (status(x) || h(when(x.mt))) + '</span></button>';
    }).join('') + '</div>';
  }
  return '<div class="fd-tbl" role="listbox" aria-label="一覧"><div class="fd-hd"><span>名前</span><span>更新日時</span><span>サイズ</span><span>状態</span></div>' + mk + L.map(function (x) {
    return '<div class="fd-r' + (x.i === FD.sel ? ' sel' : '') + '" role="option" aria-selected="' + (x.i === FD.sel) + '"><button type="button" class="fd-rb" data-a="fdSel" data-v="' + x.i + '"><span class="fd-nm">' + icon(x) + '<span class="fd-n">' + h(x.name) + '</span></span><span class="mu">' + h(when(x.mt)) + '</span><span class="mu">' + (x.size != null ? bytes(x.size) : '') + '</span><span>' + status(x) + '</span></button>' + del(x) + '</div>';
  }).join('') + '</div>';
}
function canSaveHere() { var k = kindOf(FD.id); return (FD.mode === 'save' || FD.mode === 'export') && FD.st === 'ok' && (k === 'fs' || (FD.mode === 'export' ? k === 'dl' : k === 'web') || isCl(k)) && (k !== 'tm' || cloudBack(FD.id).canWrite()); }
function canOpenSel() { var x = FD.items[FD.sel]; return FD.mode === 'open' && FD.st === 'ok' && !!x && x.k !== 'dir'; }
function footHtml() {
  var k = kindOf(FD.id), p = placeOf(FD.id) || {};
  if (FD.ow) {
    return '<div class="fd-ft"><div class="fd-btns"><span class="fd-sp">「' + h(FD.ow + fext()) + '」を上書きしますか</span>' + b('キャンセル', 'fdOwNo', null, 'sec') + b('上書きする', 'fdOk', '1', 'pri') + '</div></div>';
  }
  if (FD.mode === 'export') {
    var to2 = k === 'fs' ? h(FD.dir || '') : k === 'tm' ? h('チームの保存先 › ' + p.name) : k === 'od' || k === 'gd' ? h(p.name + ' › ' + CLOUD_DIR) : h(p.name || '');
    var fm = FD.ex.formats.length > 1 ? '<span class="fd-l">形式</span><select class="inp" id="fdFmt" aria-label="形式">' + FD.ex.formats.map(function (f) { return '<option value="' + h(f.id) + '"' + (f.id === FD.fmt ? ' selected' : '') + '>' + h(f.label) + '</option>'; }).join('') + '</select><span></span>' : '';
    return '<div class="fd-ft"><label class="fd-l" for="fdName">名前</label><input class="inp" id="fdName" value="' + h(FD.name) + '" autocomplete="off"><span class="mu">.' + h(exExt()) + '</span>' + fm +
      '<span class="fd-l">保存先</span><span class="fd-to">' + (p.icon || '') + '<span>' + to2 + '</span></span><span></span>' +
      '<div class="fd-btns"><span class="fd-sp"></span>' + b('キャンセル', 'fdNo', null, 'sec') + b('書き出す', 'fdOk', null, 'pri', !canSaveHere()) + '</div></div>';
  }
  if (FD.mode === 'save') {
    var to = k === 'fs' ? h(FD.dir || '') : k === 'tm' ? h('チームの保存先 › ' + p.name) : k === 'od' || k === 'gd' ? h(p.name + ' › ' + CLOUD_DIR) : h(p.name || '');
    var left = (k === 'od' || k === 'gd') && shareOk() ? '<label class="fd-chk"><input type="checkbox" id="fdShare"' + (FD.share ? ' checked' : '') + '>チームに共有する</label>' : k === 'web' ? b('ファイルに書き出す（.matsuko）', 'fdExport', null, 'sec s') : '';
    return '<div class="fd-ft"><label class="fd-l" for="fdName">名前</label><input class="inp" id="fdName" value="' + h(FD.name) + '" autocomplete="off"><span class="mu">' + (k === 'web' ? '' : EXT) + '</span>' +
      '<span class="fd-l">保存先</span><span class="fd-to">' + (p.icon || '') + '<span>' + to + '</span></span><span></span>' +
      '<div class="fd-btns"><span class="fd-sp">' + left + '</span>' + b('キャンセル', 'fdNo', null, 'sec') + b('保存', 'fdOk', null, 'pri', !canSaveHere()) + '</div></div>';
  }
  var other = HOST ? b('ほかの方法で開く…', 'fdOther', null, 'sec s') : b('ファイルから開く…', 'fdFile', null, 'sec s');
  return '<div class="fd-ft"><div class="fd-btns"><span class="fd-sp">' + other + '</span>' + b('キャンセル', 'fdNo', null, 'sec') + b('開く', 'fdOk', null, 'pri', !canOpenSel()) + '</div></div>';
}
function sideHtml() {
  var g = '', out = '';
  places().forEach(function (p) {
    if (p.g !== g) { g = p.g; out += '<h4>' + h(g) + '</h4>'; }
    out += '<button type="button" class="fd-pl' + (p.sub ? ' sub' : '') + (FD.id === p.id ? ' on' : '') + '" data-a="fdPl" data-v="' + h(p.id) + '">' + p.icon + '<span class="fd-pn">' + h(p.name) + '</span>' + dot(p) + '</button>';
  });
  return '<nav class="fd-sb" aria-label="場所">' + out + '</nav>';
}
function draw() {
  if (!FD) return;
  var nm = document.getElementById('fdName'); if (nm) FD.name = nm.value;
  var d = document.getElementById('dlg'), k = kindOf(FD.id), fs = k === 'fs' && FD.st !== 'load', v = view();
  d.innerHTML = '<div class="dlg fdg" role="dialog" aria-modal="true" aria-labelledby="dlgT">' +
    '<div class="fd-top"><h2 id="dlgT">' + (FD.mode === 'export' ? h(FD.ex.title || '書き出す') : FD.mode === 'save' ? '名前を付けて保存' : '開く') + '</h2>' + ib(IC.x, '閉じる', 'fdNo') + '</div>' +
    '<div class="fd-bd">' + sideHtml() + '<div class="fd-mn"><div class="fd-bar">' +
    ib(IC.back, '戻る', 'fdBack', null, 0, !FD.hist.length) + ib(IC.fwd, '進む', 'fdFwd', null, 0, !FD.fwd.length) + (k === 'fs' ? ib(IC.up, '上のフォルダー', 'fdUp', null, 0, !FD.parent || (FD.root && FD.dir === FD.root)) : '') +
    '<div class="fd-crumb">' + crumb() + '</div>' +
    (fs && FD.exists ? ib(IC.nf, '新しいフォルダー', 'fdMk') : '') + ib(IC.re, '読み込み直す', 'fdRe') +
    '<span class="fd-seg">' + ib(IC.list, 'リスト', 'fdView', 'list', v === 'list') + ib(IC.grid, 'アイコン', 'fdView', 'grid', v === 'grid') + '</span>' +
    '<label class="fd-find">' + IC.find + '<input id="fdQ" placeholder="検索" aria-label="検索" value="' + h(FD.q) + '"></label></div>' +
    '<div class="fd-list" id="fdList">' + listHtml() + '</div></div></div>' + footHtml() + '</div>';
  d.hidden = false;
  bind();
}
function drawList() { var l = document.getElementById('fdList'); if (l) l.innerHTML = listHtml(); var ok = document.querySelector('.fdg [data-a="fdOk"]'); if (ok && !FD.ow) ok.disabled = FD.mode === 'open' ? !canOpenSel() : !canSaveHere(); bindList(); }
function bind() {
  var q = document.getElementById('fdQ'); if (q) q.addEventListener('input', function () { FD.q = q.value; drawList(); });
  var n = document.getElementById('fdName');
  if (n) { n.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); ok(); } }); if (FD.mode !== 'open' && !FD.ow && document.activeElement === document.body) { n.focus(); n.select(); } }
  var fm = document.getElementById('fdFmt'); if (fm) fm.addEventListener('change', function () { var nm2 = document.getElementById('fdName'); if (nm2) FD.name = nm2.value; FD.fmt = fm.value; FD.sel = -1; FD.ow = null; draw(); load(); });
  var c = document.getElementById('fdShare'); if (c) c.addEventListener('change', function () { FD.share = c.checked; });
  var dg = document.querySelector('.fdg'); if (dg) dg.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  bindList();
}
function bindList() {
  var l = document.getElementById('fdList'); if (!l) return;
  var m = document.getElementById('fdMk');
  if (m) { m.focus(); m.select(); m.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); mkdir(m.value); } else if (e.key === 'Escape') { e.stopPropagation(); FD.mk = false; drawList(); } }); }
}

/* ---------- 操作 ---------- */
function select(i) {
  var x = FD.items[i]; if (!x) return;
  if (FD.sel === i && Date.now() - (FD.lt || 0) < 450) { FD.lt = 0; enter(i); return; }
  FD.sel = i; FD.ow = null; FD.lt = Date.now();
  if (FD.mode !== 'open' && x.k !== 'dir' && x.k !== 'team' && x.k !== 'rec') { FD.name = x.k === 'web' ? x.name : stem(x.name); var n = document.getElementById('fdName'); if (n) n.value = FD.name; }
  drawList();
}
function enter(i) {
  var x = FD.items[i]; if (!x) return;
  if (x.k === 'dir') { goTo(FD.id, x.id); return; }
  FD.sel = i;
  ok();
}
function mkdir(name) {
  name = String(name || '').trim(); if (!name) { FD.mk = false; drawList(); return; }
  HOST.sys.fsMkdir(FD.dir, name).then(function () { FD.mk = false; load(); }).catch(function (e) { toast(String(e && e.message || e)); });
}
function same(x, name) { return (x.k === 'file' || x.k === 'cloud') && x.name.toLowerCase() === (name + fext()).toLowerCase(); }
function ok(confirmed) {
  if (!FD) return;
  var k = kindOf(FD.id);
  if (FD.mode === 'open') {
    if (!canOpenSel()) { var d0 = FD.items[FD.sel]; if (d0 && d0.k === 'dir') goTo(FD.id, d0.id); return; }
    var x = FD.items[FD.sel], pv = FD.id; close();
    if (x.k === 'file') unpackProject(x.id);
    else if (x.k === 'cloud') cloudOpen(pv, x.raw);
    else if (x.k === 'web') webOpen(x.id);
    else if (x.k === 'team' && x.raw.prov === 'tm') openTeamFile(x.raw.pj, x.raw.fid);
    else if (x.k === 'team') openShare(x.raw.pj, x.raw.prov, x.raw.fid);
    else if (x.k === 'rec') { if (!x.open) openProject(function () { return HOST.project.openRecent(x.id); }); }
    return;
  }
  var n = document.getElementById('fdName'), name = clean(n ? n.value : FD.name);
  if (!name) { if (n) n.focus(); return; }
  FD.name = name;
  if (!canSaveHere()) return;
  var hit = FD.items.filter(function (y) { return same(y, name); })[0];
  if (hit && hit.lock) { toast(lk(hit.lock) + ' が編集中のため、上書きできません'); return; }
  if (hit && !confirmed && !hit.open) { FD.ow = name; draw(); return; }
  var share = FD.share, place = FD.id, dir = FD.dir, exists = FD.exists, force = !!hit;
  if (FD.mode === 'export') {
    var o = FD.ex, f = exFmt(), fn = name + '.' + f.ext;
    try { localStorage.setItem(XKEY, k === 'fs' ? dir : k === 'dl' ? '' : place); } catch (e) { }
    close();
    if (k === 'fs') o.onPick({ k: 'fs', path: join(dir, fn), dir: dir, mk: !exists, name: fn }, f);
    else if (k === 'dl') o.onPick({ k: 'dl', name: fn }, f);
    else o.onPick({ k: 'cl', pv: place, name: fn, force: force, where: (placeOf(place) || {}).name || '' }, f);
    return;
  }
  close();
  if (k === 'fs') {
    cloudDetach();
    (exists ? Promise.resolve() : HOST.sys.fsMkdir(dir)).then(function () { return packProject(false, force && !hit.open, join(dir, name + EXT)); }).catch(function (e) { toast('保存できませんでした：' + (e && e.message || e)); });
  } else if (isCl(k)) {
    cloudSaveAs(place, name + EXT, force).then(function () { if (share && S.od && S.od.p === P) teamShareStart(); });
  } else if (k === 'web') {
    cloudDetach();
    P.name = name; saveP(); flushWeb().then(function () { S.webSaved = P; head(); toast('このブラウザに「' + name + '」を保存しました'); });
  }
}

/** 「保存」：前に保存した場所に上書きする。はじめての保存は、保存の画面を出す */
export function saveHere() {
  if (!canSave()) return;
  if (S.od && S.od.p === P && ACT.cloudSave) return ACT.cloudSave();
  if (!S.od) return cloudReattach().then(function (ok) { if (ok && ACT.cloudSave) ACT.cloudSave(); else if (HOST && webCur()) toast('クラウドに接続できないため、保存できませんでした。変更はこの PC に残っています'); else saveLocal(); });
  saveLocal();
}
function saveLocal() {
  if (HOST) { if (P.saveFile) return packProject(false); return fileDlg('save'); }
  if (S.webSaved === P) { saveP(); return flushWeb().then(function () { toast('このブラウザに保存しました'); }); }
  if (P.saveId) return saveProjectFile(false);
  fileDlg('save');
}

export function init() {
  Object.assign(ACT, {
    fdNo: function () { close(); },
    fdPl: function (v) { if (FD) goTo(v, null); },
    fdDir: function (v) { if (FD) goTo(FD.id, v); },
    fdUp: function () { if (FD && FD.parent) goTo(FD.id, FD.parent); },
    fdBack: function () { if (!FD || !FD.hist.length) return; FD.fwd.push({ id: FD.id, dir: FD.dir }); var x = FD.hist.pop(); goTo(x.id, x.dir, true); },
    fdFwd: function () { if (!FD || !FD.fwd.length) return; FD.hist.push({ id: FD.id, dir: FD.dir }); var x = FD.fwd.pop(); goTo(x.id, x.dir, true); },
    fdRe: function () { if (FD) load(); },
    fdView: function (v) { try { localStorage.setItem(VKEY, v === 'grid' ? 'grid' : 'list'); } catch (e) { } if (FD) draw(); },
    fdMk: function () { if (FD) { FD.mk = true; if (view() === 'grid') { try { localStorage.setItem(VKEY, 'list'); } catch (e) { } draw(); } else drawList(); } },
    fdSel: function (v) { if (FD) select(+v); },
    fdOk: function (v) { ok(v === '1'); },
    fdOwNo: function () { if (FD) { FD.ow = null; draw(); } },
    fdLogin: function () { if (!FD) return; var pv = FD.id; cloudLogin(pv).then(function () { if (FD && FD.id === pv) load(); }, function (e) { if (e && e.message !== 'cancel' && e.message !== 'popup') toast((/^tm:/.test(pv) ? '接続できませんでした：' : 'ログインできませんでした：') + e.message); }); },
    fdDel: function (v) { webDelete(v); },
    fdExport: function () { close(); saveProjectFile(true); },
    fdFile: function () { close(); openProjectFile(); },
    fdOther: function () { close(); openProject(function () { return HOST.project.openDialog(); }); }
  });
}
