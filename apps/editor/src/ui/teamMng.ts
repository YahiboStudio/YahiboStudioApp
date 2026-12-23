// @ts-nocheck
/* ================================================================
   チームの管理（内部の docs/team-script-plan.md の TS1）
   - チームのプロジェクトを作る・招待コードで参加する・招待する・ロールを変える・メンバーを削除する
   - 使うのは今ある API だけ（projects・join・p/<id>/sync・p/<id>/write・projects/<id>/rename）。形は Scenario Writer と同じ
   - 書いてよいかを確かめるのはサーバー。変更できるのは管理者
   ================================================================ */
import { S } from './state';
import { A, btn, h } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { draw } from './render';
import { HOST } from './desktop';
import { SITE } from '../core/site';
import { dlg } from './mediaLink';
import { teamApi, teamWho } from './onedrive';
import { teamOk } from './teamScript';
import { scriptSettings, setScriptSetting } from './scriptLink';
import { initTeam, swReload } from './swInfo';

var ROLES = ['管理者', '講師・ディレクター', '企画担当', '台本担当', '素材担当', '編集担当', '音声担当', '確認担当', '閲覧者'];
var DOES = { '管理者': 'すべて', '講師・ディレクター': '担当・進捗、メモ', '企画担当': '企画書、構成、キャスト、メモ', '台本担当': '構成、キャスト、絵コンテ、台本、メモ', '素材担当': 'メモ', '編集担当': 'メモ', '音声担当': 'メモ', '確認担当': '担当・進捗、メモ', '閲覧者': '閲覧のみ' };
var COLORS = ['#e5484d', '#3e9b4f', '#0090ff', '#f76b15', '#8e4ec6', '#12a594', '#d6409f', '#ad7f58'];
var L = null; /* チームの一覧 */
var T = null; /* 開いているチーム { id, name, code, mem, ed:ロールを変更中の pid } */
var LINK = false; /* 選んだ・作ったチームを、このプロジェクトの台本に紐づける */
var BUSY = false;

function has(m, r) { return ((m && m.roles) || []).indexOf(r) >= 0; }
function msg(e) { return String(e && e.message || e); }
function me() { return T && T.mem[teamWho().pid]; }
function isOpen(k) { var d = document.getElementById('dlg'); return !d.hidden && !!d.querySelector('[data-tm="' + k + '"]'); }
function box(k, t, b, bs, w) { dlg(t, '<div data-tm="' + k + '">' + b + '</div>', bs, w); }
function er() { return '<p class="t-er" id="tmE" role="alert" style="min-height:20px;margin:8px 0"></p>'; }
function field(id, l, v, x) { return '<label class="swf"><span>' + l + '</span><input class="inp" id="' + id + '" value="' + h(v || '') + '" maxlength="80" autocomplete="off"' + (x || '') + '></label>'; }

/* ---------- 一覧 ---------- */
function openList() {
  T = null;
  box('list', LINK ? 'チームのプロジェクトを選ぶ' : 'チームの管理', '<p class="mu">読み込んでいます…</p>', btn('閉じる', 'dlgNo', '', 'sec'), 600);
  teamApi('projects').then(function (j) { L = (j.projects || []).filter(function (p) { return p && p.id; }); if (isOpen('list')) list(); })
    .catch(function (e) { if (isOpen('list')) box('list', 'チームの管理', '<p class="t-wn">チームを読み込めませんでした：' + h(msg(e)) + '</p>', btn('閉じる', 'dlgNo', '', 'pri'), 600); });
}
function list() {
  var cur = scriptSettings().team;
  box('list', LINK ? 'チームのプロジェクトを選ぶ' : 'チームの管理', (L.length ? '<div class="odl">' + L.map(function (p) {
    return '<div class="odr"><div class="odn"><b title="' + h(p.name || '') + '">' + h(p.name || '無題のプロジェクト') + '</b><span class="mu">' + h((p.roles || []).join('・')) + '　メンバー ' + p.members + ' 人' + (p.id === cur ? '　紐づけ中' : '') + '</span></div>' +
      (LINK ? btn('紐づける', 'tmLink', p.id, 'sec') : btn('開く', 'teamMng', p.id, 'sec')) + '</div>';
  }).join('') + '</div>' : '<p class="mu">チームはまだありません。チームを作成するか、招待コードで参加してください。</p>'),
    btn('招待コードで参加…', 'tmJoin', '', 'sec') + btn('チームを作成…', 'tmNew', '', L.length ? 'sec' : 'pri') + btn('閉じる', 'dlgNo', '', L.length ? 'pri' : 'sec'), 600);
}

/* ---------- 作成・参加 ---------- */
function form(kind) {
  var nm = (teamWho() || {}).name || '', n = kind === 'new';
  box(kind, n ? 'チームを作成' : '招待コードで参加', (n ? field('tmA', 'チームのプロジェクト名', '新しい番組') : field('tmA', '招待コード', '', ' style="letter-spacing:2px;text-transform:uppercase"')) + field('tmB', '表示名', nm) +
    '<p class="mu" style="margin:8px 0 0">' + (n ? 'Scenario Writer の台本も、このプロジェクトに作成されます。' : '参加すると、最初は閲覧者になります。') + '</p>' + er(),
    btn('キャンセル', LINK || L ? 'tmBack' : 'dlgNo', '', 'sec') + btn(n ? '作成' : '参加する', 'tmGo', kind, 'pri'), 440);
  var a = document.getElementById('tmA'); a.focus(); a.select();
}
function go(kind) {
  var a = document.getElementById('tmA'), b = document.getElementById('tmB'), e = document.getElementById('tmE'); if (!a || BUSY) return;
  var x = a.value.trim(), nm = b.value.trim(), n = kind === 'new', link = LINK;
  if (!x) { e.textContent = n ? 'プロジェクト名を入力してください' : '招待コードを入力してください'; return a.focus(); }
  if (!nm) { e.textContent = '表示名を入力してください'; return b.focus(); }
  BUSY = true; e.textContent = '';
  (n ? teamApi('projects', { name: x, me: nm }) : teamApi('join', { code: x.toUpperCase(), name: nm })).then(function (j) {
    BUSY = false; L = null;
    /* 最初の中身を書けなくても、チームはできている（台本ページで開いたときに、もう一度書く） */
    return (n ? initTeam(j.id, j.name).catch(function () { }) : Promise.resolve()).then(function () {
      toast(n ? 'チームを作成しました' : 'チームに参加しました');
      if (link) linkTo(j.id, j.name);
      if (isOpen(kind)) openTeam(j.id);
    });
  }).catch(function (x2) { BUSY = false; var e2 = document.getElementById('tmE'); if (e2) e2.textContent = msg(x2); else toast(msg(x2)); });
}
function linkTo(id, name) {
  LINK = false;
  setScriptSetting('team', id); setScriptSetting('teamName', name || ''); setScriptSetting('path'); setScriptSetting('name', name || '');
  if (S.page === 'script' && (S.swTab || 'link') === 'link') S.swTab = 'plan';
  draw();
}

/* ---------- 1 つのチーム ---------- */
function openTeam(id) {
  T = { id: id, name: '', mem: {}, code: '', ed: '' };
  box('team', 'チームの管理', '<p class="mu">読み込んでいます…</p>', btn('閉じる', 'dlgNo', '', 'sec'), 680);
  read().then(function () { if (T && T.id === id && isOpen('team')) team(); }).catch(function (e) { if (T && T.id === id && isOpen('team')) box('team', 'チームの管理', '<p class="t-wn">チームを読み込めませんでした：' + h(msg(e)) + '</p>', btn('閉じる', 'dlgNo', '', 'pri'), 680); });
}
function read() {
  var t = T;
  return Promise.all([teamApi('p/' + encodeURIComponent(t.id) + '/sync?since=0'), L ? null : teamApi('projects')]).then(function (a) {
    if (!a[0].member) throw new Error('このチームのメンバーではありません');
    if (a[1]) L = (a[1].projects || []).filter(function (p) { return p && p.id; });
    var p = L.filter(function (x) { return x.id === t.id; })[0]; t.name = p && p.name || t.name || '無題のプロジェクト';
    t.mem = {}; t.code = '';
    (a[0].docs || []).forEach(function (d) { if (!d.data) return; if (d.path.indexOf('members/') === 0) t.mem[d.path.slice(8)] = d.data; else if (d.path === 'meta/project') t.code = d.data.code || ''; });
  });
}
function team() {
  var adm = has(me(), '管理者'), mine = teamWho().pid, ks = Object.keys(T.mem).sort(function (a, b) { return (T.mem[a].joined || 0) - (T.mem[b].joined || 0); });
  var linked = scriptSettings().team === T.id;
  var b = '<div class="tmh">' + (adm ? '<input class="inp" id="tmN" data-tmname maxlength="80" aria-label="チームのプロジェクト名" value="' + h(T.name) + '">' : '<b title="' + h(T.name) + '">' + h(T.name) + '</b>') +
    (linked ? '<span class="chip c-mu">台本に紐づけ中</span>' : btn('このプロジェクトの台本に紐づける', 'tmLink', T.id, 's')) + '</div>' +
    (adm ? '<div class="tmi"><div><span class="mu">招待コード</span><b>' + h(T.code) + '</b></div>' + btn('コードをコピー', 'tmCopy', 'code', 's') + btn('招待文をコピー', 'tmCopy', 'text', 's') + btn('再発行…', 'tmRe', '', 's') +
      '<p class="mu">コードを知っている人は、閲覧者として参加できます。参加したあとで、ロールを設定してください。</p></div>' : '') +
    '<div class="hlist">' + ks.map(function (k, i) {
      var m = T.mem[k], n = m.name || '名前なし';
      return '<div class="tmm"><span class="hwho"><span class="cmav" style="background:' + COLORS[i % COLORS.length] + '" aria-hidden="true">' + h(Array.from(n)[0]) + '</span><span title="' + h(n) + '">' + h(n) + (k === mine ? '（自分）' : '') + '</span></span><span class="mu">' + h((m.roles || []).join('・')) + '</span><span class="tmb">' +
        (k === mine ? btn('表示名を変更', 'tmMe', '', 's') : '') + (adm ? btn(T.ed === k ? '閉じる' : 'ロールを変更', 'tmEd', k, 's') + (k !== mine ? btn('削除', 'tmDel', k, 's') : '') : '') + '</span>' +
        (T.ed === k ? '<div class="tmr">' + ROLES.map(function (r) { return '<label><input type="checkbox" data-tmr="' + h(r) + '"' + (has(m, r) ? ' checked' : '') + '><span>' + h(r) + '<small class="mu">' + h(DOES[r]) + '</small></span></label>'; }).join('') + '</div>' : '') + '</div>';
    }).join('') + '</div><div style="height:14px"></div>';
  var sc = document.querySelector('#dlg .hlist'), top = sc ? sc.scrollTop : 0;
  box('team', 'チームの管理', b, btn('チームの一覧', 'tmBack', '', 'sec') + btn('閉じる', 'dlgNo', '', 'pri'), 680);
  sc = document.querySelector('#dlg .hlist'); if (sc) sc.scrollTop = top;
}
function write(op, path, data) { return teamApi('p/' + encodeURIComponent(T.id) + '/write', { op: op, path: path, data: data }); }
/* 変更して、画面に反映する。失敗したら読み直す */
function save(p, ok, mem) {
  var t = T;
  return p.then(function () { if (ok) toast(ok); if (mem) swReload(t.id); if (T === t && isOpen('team')) team(); })
    .catch(function (e) { toast('変更できませんでした：' + msg(e)); if (T === t) return read().catch(function () { }).then(function () { if (T === t && isOpen('team')) team(); }); });
}
function role(r, on) {
  var k = T.ed, m = T.mem[k]; if (!m) return;
  var x = (m.roles || []).filter(function (y) { return y !== r; }); if (on) x.push(r);
  /* 閲覧者は、ほかのロールがないときだけ */
  if (on && r !== '閲覧者') x = x.filter(function (y) { return y !== '閲覧者'; });
  if (!x.length) x = ['閲覧者'];
  if (has(m, '管理者') && x.indexOf('管理者') < 0 && Object.keys(T.mem).filter(function (y) { return has(T.mem[y], '管理者'); }).length < 2) { toast('管理者がいなくなるため、変更できません'); return team(); }
  x = ROLES.filter(function (y) { return x.indexOf(y) >= 0; }).concat(x.filter(function (y) { return ROLES.indexOf(y) < 0; }));
  m.roles = x;
  save(write('update', 'members/' + k, { roles: x }), (m.name || '名前なし') + 'さんのロールを変更しました', true);
}
function copy(v) {
  var t = v === 'code' ? T.code : '「' + T.name + '」に招待します。\n' + SITE.replace(/\/$/, '') + '/ を開いてログインし、「招待コードで参加」で次のコードを入力してください。\n招待コード：' + T.code;
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast(v === 'code' ? '招待コードをコピーしました' : '招待文をコピーしました'); }, function () { toast('コピーできませんでした'); });
}
function ask(title, text, yes, act, v) { box('ask', title, '<p>' + text + '</p>', btn('キャンセル', 'tmShow', '', 'sec') + btn(yes, act, v || '', 'pri'), 440); }
function newCode() { var c = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; return Array.from(crypto.getRandomValues(new Uint8Array(6)), function (x) { return c[x % c.length]; }).join(''); }

export function init() {
  ACT.teamMng = function (v) {
    if (!teamOk()) return toast(HOST ? 'Yahibo Studio でログインしてください' : 'Yahibo Studio にログインしてください');
    LINK = v === 'link'; L = null;
    v && v !== 'link' ? openTeam(v) : openList();
  };
  ACT.tmNew = function (v) { if (v === 'link') { LINK = true; L = null; } form('new'); };
  ACT.tmJoin = function () { form('join'); };
  ACT.tmGo = go;
  ACT.tmBack = function () { if (L) { T = null; list(); } else openList(); };
  ACT.tmShow = function () { if (T) team(); };
  ACT.tmLink = function (id) { var p = (L || []).filter(function (x) { return x.id === id; })[0], keep = T; linkTo(id, keep ? keep.name : p && p.name); toast('台本に紐づけました'); if (keep) team(); else document.getElementById('dlg').hidden = true; };
  ACT.tmEd = function (k) { T.ed = T.ed === k ? '' : k; team(); };
  ACT.tmCopy = copy;
  ACT.tmRe = function () { ask('招待コードを再発行しますか？', '今の招待コードは使えなくなります。参加済みのメンバーには影響しません。', '再発行', 'tmReGo'); };
  ACT.tmReGo = function () { var c = newCode(), old = T.code; T.code = c; team(); save(write('update', 'meta/project', { code: c }).catch(function (e) { T.code = old; throw e; }), '招待コードを再発行しました'); };
  ACT.tmDel = function (k) { ask('メンバーを削除しますか？', '「' + h(T.mem[k] && T.mem[k].name || '名前なし') + '」さんは、このチームのプロジェクトを開けなくなります。', '削除', 'tmDelGo', k); };
  ACT.tmDelGo = function (k) { var p = write('delete', 'members/' + k); delete T.mem[k]; team(); save(p, 'メンバーを削除しました', true); };
  ACT.tmMe = function () { box('me', '表示名を変更', field('tmB', '表示名', me() && me().name) + er(), btn('キャンセル', 'tmShow', '', 'sec') + btn('変更', 'tmMeGo', '', 'pri'), 440); var b = document.getElementById('tmB'); b.focus(); b.select(); };
  ACT.tmMeGo = function () { var v = document.getElementById('tmB').value.trim(); if (!v) { document.getElementById('tmE').textContent = '表示名を入力してください'; return; } var m = me(); m.name = v; team(); save(write('update', 'members/' + teamWho().pid, { name: v }), '表示名を変更しました', true); };
  document.addEventListener('change', function (e) {
    var x = e.target && e.target.dataset; if (!x || !T) return;
    if (x.tmr) role(x.tmr, e.target.checked);
    else if (x.tmname !== undefined) {
      var v = e.target.value.trim(), t = T; if (!v || v === t.name) { e.target.value = t.name; return; }
      t.name = v; L = null;
      if (scriptSettings().team === t.id) setScriptSetting('teamName', v);
      save(teamApi('projects/' + encodeURIComponent(t.id) + '/rename', { name: v }), 'プロジェクト名を変更しました');
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing || !e.target || !/^tm[AB]$/.test(e.target.id)) return;
    var b = document.querySelector('#dlg .pri'); if (b) { e.preventDefault(); b.click(); }
  });
}
