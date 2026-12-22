// @ts-nocheck
// 変更履歴・復元（docs/tauri-plan.md の M2）。
// 編集して保存するたびに、前の写しから 2 分たっていれば写しを残す。開いたとき・復元する前にも残す。
// 残す場所：デスクトップ版はプロジェクトフォルダーの history.sqlite、ブラウザ版は IndexedDB の history。
import { P, setP } from './project';
import { S } from './state';
import { btn, h } from './util';
import { IDB, changed, mark } from './store';
import { HOST } from './desktop';
import { E, dropEl } from './engine';
import { ask, toast } from './menus';
import { KIND_LABEL, dueForSnapshot, formatTime, restoreFrom, sameContent, slimForSnapshot, summarize, toPrune } from '../core/history';

/* 前に残した写しと、その時刻（同じ中身なら残さない・間隔をあける） */
var last = null, lastAt = null;

/* 写しの読み書き：デスクトップ版は Rust（SQLite）、ブラウザ版は IndexedDB */
var store = {
  add: function (at, kind, summary, data) {
    if (HOST) return HOST.history.add(at, kind, summary, data);
    return IDB.op('history', 'readwrite', function (st) { return st.add({ at: at, kind: kind, summary: summary, data: data }); });
  },
  list: function () {
    if (HOST) return HOST.history.list();
    return IDB.op('history', 'readonly', function (st) { return st.getAll(); }).then(function (all) {
      return (all || []).map(function (r) { return { id: r.id, at: r.at, kind: r.kind, summary: r.summary }; }).sort(function (a, b) { return b.at - a.at || b.id - a.id; });
    });
  },
  get: function (id) {
    if (HOST) return HOST.history.get(id);
    return IDB.op('history', 'readonly', function (st) { return st.get(id); }).then(function (r) { return r ? r.data : null; });
  },
  del: function (ids) {
    if (!ids.length) return Promise.resolve();
    if (HOST) return HOST.history.del(ids);
    return IDB.op('history', 'readwrite', function (st) { ids.forEach(function (id) { st.delete(id); }); return null; });
  },
};

/* 残せるか：デスクトップ版はプロジェクトを開いているとき、ブラウザ版は IndexedDB が使えるとき */
function ready() { return HOST ? !!HOST.project.current : !!(IDB && IDB.db); }

/* プロジェクトを開いたとき・切り替えたときに呼ぶ（前のプロジェクトの写しと比べないように） */
export function historyReset() { last = null; lastAt = null; }

/* 写しを残す（kind：auto は間隔がたったときだけ、open・restore はいつでも） */
export function historyTick(kind) {
  kind = kind || 'auto';
  if (!ready()) return Promise.resolve(null);
  var now = Date.now();
  if (kind === 'auto' && !dueForSnapshot(lastAt, now)) return Promise.resolve(null);
  var s = slimForSnapshot(P);
  if (kind !== 'restore' && sameContent(last, s)) return Promise.resolve(null);
  last = s; lastAt = now;
  return Promise.resolve(store.add(now, kind, summarize(P), s)).then(function (id) {
    return store.list().then(function (L) { return store.del(toPrune(L)); }).then(function () { return id; });
  }).catch(function () { return null; });
}

/* チームの変更履歴（teamHistory.ts が入れる）。チームのプロジェクトなら { list, get, rename, before … }、そうでなければ null */
export var HX = { team: null };
var T = null, TL = [], MORE = '';
var MINE = function () { return HOST ? 'この PC の履歴' : 'このブラウザの履歴'; };
var COLORS = ['#e5484d', '#3e9b4f', '#0090ff', '#f76b15', '#8e4ec6', '#12a594', '#d6409f', '#ad7f58'];

/* 一覧の窓 */
export function openHistory(tab) {
  T = HX.team ? HX.team() : null; TL = []; MORE = '';
  if (tab !== 'mine' && T) return frame('team', loadTeam);
  if (!ready()) return toast(HOST ? 'プロジェクトを開くと、変更履歴が記録されるようになります' : 'このブラウザでは変更履歴を使えません');
  frame('mine', loadMine);
}
function box() { return document.querySelector('#dlg [data-hlist]'); }
function msg(s, c) { return '<div class="' + (c || 'mu') + '" style="padding:16px">' + s + '</div>'; }
function frame(tab, load) {
  var d = document.getElementById('dlg');
  function tb(k, n) { return '<button role="tab" data-a="histTab" data-v="' + k + '" aria-selected="' + (tab === k) + '">' + n + '</button>'; }
  d.innerHTML = '<div class="dlg hist' + (T ? ' tm' : '') + '" role="dialog" aria-modal="true" aria-labelledby="dlgT"><h2 id="dlgT">変更履歴・復元</h2>' +
    (T ? '<div class="tabs" role="tablist">' + tb('team', 'チームの履歴') + tb('mine', MINE()) + '</div>' : '') +
    '<div class="hlist" data-hlist>' + msg('読み込んでいます…') + '</div>' +
    '<div class="row" style="justify-content:flex-end;margin-top:16px">' + btn('閉じる', 'dlgNo', '', 'pri') + '</div></div>';
  d.hidden = false;
  d.querySelector('[data-a="dlgNo"]').focus();
  load();
}
function loadMine() {
  Promise.resolve(store.list()).then(function (L) {
    var b = box(); if (!b) return;
    b.innerHTML = L.length ? L.map(function (r) {
      return '<div class="hsnap"><span>' + h(formatTime(r.at)) + '</span><span class="chip ' + (r.kind === 'auto' ? 'c-mu' : 'c-in') + '">' + h(KIND_LABEL[r.kind] || r.kind) + '</span>' +
        '<span class="t2">' + h(r.summary) + '</span>' + btn('復元', 'hRestore', r.id + '|' + r.at, 's') + '</div>';
    }).join('') : msg('まだ履歴がありません');
  }).catch(function (e) { var b = box(); if (b) b.innerHTML = msg('変更履歴を読み込めませんでした：' + h(String(e)), 't-wn'); });
}
function size(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
function teamHtml() {
  var who = []; TL.slice().reverse().forEach(function (r) { var k = r.pid || r.by; if (who.indexOf(k) < 0) who.push(k); });
  return (T.err ? msg('前回の保存では、変更履歴を残せませんでした：' + h(T.err), 't-wn') : '') + (T.note ? msg(h(T.note)) : '') + (TL.length ? TL.map(function (r, i) {
    var n = r.by || '名前なし';
    return '<div class="hsnap ht' + (r.name ? ' nm' : '') + '"><span>' + h(formatTime(r.at)) + '</span>' +
      '<span class="hwho"><span class="cmav" style="background:' + COLORS[who.indexOf(r.pid || r.by) % COLORS.length] + '" aria-hidden="true">' + h(Array.from(n)[0]) + '</span><span title="' + h(n) + '">' + h(n) + '</span></span>' +
      '<span class="hds"><b>' + (r.name ? h(r.name) : r.now ? '現在のバージョン' : r.kind === 'restore' ? '復元する前' : '保存') + '</b><span class="t2">' + h(r.sum || (r.size ? size(r.size) : '')) + '</span></span>' +
      '<span class="row" style="gap:6px;justify-content:flex-end">' + (T.ro ? '' : (T.name ? btn(r.name ? '名前を変更' : '名前を付ける', 'histName', String(i), 's') : '') + (r.now ? '' : btn('復元', 'histTeam', String(i), 's'))) + '</span></div>';
  }).join('') + (MORE ? '<div style="padding:10px;text-align:center">' + btn('さらに表示', 'histMore', '', 's') + '</div>' : '') : msg('まだ履歴がありません。保存すると、ここに表示されます。'));
}
function loadTeam(add) {
  var t = T;
  return t.list(add ? MORE : '').then(function (o) {
    if (t !== T) return;
    TL = add ? TL.concat(o.L) : o.L; MORE = o.more;
    var b = box(); if (b) b.innerHTML = teamHtml();
  }).catch(function (e) { var b = box(); if (b && t === T) b.innerHTML = msg('変更履歴を読み込めませんでした：' + h(String(e && e.message || e)), 't-wn'); });
}
export function historyMore() { if (T && MORE) loadTeam(true); }
/* 名前を付ける（空にすると、名前を削除する） */
export function historyName(i) {
  var r = TL[+i], t = T; if (!r || !t) return;
  var d = document.getElementById('dlg');
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT" style="width:420px"><h2 id="dlgT">' + (r.name ? '名前を変更' : '名前を付ける') + '</h2>' +
    '<p class="mu">' + h(formatTime(r.at)) + '・' + h(r.by || '名前なし') + '</p><input class="inp" id="histNm" style="width:100%" maxlength="60" aria-label="履歴の名前" placeholder="例：初稿" value="' + h(r.name || '') + '">' +
    '<div class="row" style="gap:8px;justify-content:flex-end;margin-top:16px">' + btn('キャンセル', 'histTab', 'team', 'sec') + btn('保存', 'histNameOk', String(i), 'pri') + '</div></div>';
  d.hidden = false;
  var n = document.getElementById('histNm'); n.focus(); n.select();
  n.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); historyNameOk(i); } });
}
export function historyNameOk(i) {
  var r = TL[+i], n = document.getElementById('histNm'), t = T; if (!r || !n || !t) return;
  var v = n.value.trim();
  t.rename(r, v).then(function () { openHistory(); }).catch(function (e) { toast('名前を保存できませんでした：' + (e && e.message || e)); });
}

/* 写しに戻す（いまの状態は「復元する前」として残し、Ctrl+Z でも戻せるようにする） */
function put(snap, at, extra) {
  if (!snap) return toast('その履歴は見つかりませんでした');
  return historyTick('restore').then(function () { return extra ? extra() : null; }).then(function () {
    mark();
    var old = P, r = restoreFrom(P, snap);
    Object.keys(E.els).forEach(dropEl);
    setP(r.project);
    /* クラウドのファイル・同時編集とのつながりを保つ（つながりは、開いているプロジェクトのオブジェクトで見分けている） */
    if (S.od && S.od.p === old) S.od.p = P;
    S.sel = [];
    last = slimForSnapshot(P); lastAt = Date.now();
    changed();
    toast(r.dropped ? '復元しました（現在存在しない素材のクリップ ' + r.dropped + '件は戻せませんでした）' : '「' + formatTime(at) + '」の状態に復元しました');
  });
}
function failed(e) { toast('復元できませんでした：' + (e && e.message || e)); }
export function restoreHistory(v) {
  var p = String(v).split('|'), id = +p[0], at = +p[1];
  ask('この時点に戻す', '「' + formatTime(at) + '」の状態に戻します。現在の状態は「復元する前」として履歴に残り、Ctrl+Z でも元に戻せます。', '復元', function () {
    Promise.resolve(store.get(id)).then(function (snap) { return put(snap, at); }).catch(failed);
  });
}
export function restoreTeam(i) {
  var r = TL[+i], t = T; if (!r || !t) return;
  ask('この時点に戻す', '「' + formatTime(r.at) + '」に' + (r.by ? r.by + 'さんが保存した' : '保存した') + '状態に戻します。現在の状態は「復元する前」として履歴に残り、Ctrl+Z でも元に戻せます。同時に編集しているメンバーの画面にも反映されます。', '復元', function () {
    var p0 = P;
    toast('変更履歴を読み込んでいます…');
    t.get(r.id).then(function (snap) {
      if (P !== p0) return;
      /* チームの履歴に残せなくても、手元の履歴には残っている */
      return put(snap, r.at, function () { return t.before().catch(function () { }); });
    }).catch(failed);
  });
}
