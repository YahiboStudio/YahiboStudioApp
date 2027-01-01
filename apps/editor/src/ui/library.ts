// @ts-nocheck
/* 素材ブラウザ（編集のページの左のパネルの「素材ブラウザ」）
   Yahibo Media Browser でダウンロードした素材・クラウドとチームの保存先にある素材・登録した素材サイトを並べる。
   - 「＋」：ダウンロード元（cred）つきでメディアに読み込む
   - タイムラインへドラッグ：読み込んでから、落とした場所に置く
   デスクトップ版：ダウンロードの記録（mb_downloads）と、保存先のフォルダー（mb_library。.ymeta.json にダウンロード元）を読む
   ブラウザ版：クラウドの素材は libCloud（onedrive.ts）から受け取る */
import { S } from './state';
import { P } from './project';
import { HOST, importPaths } from './desktop';
import { toast } from './menus';
import { draw } from './render';
import { h, btn } from './util';
import { tmPvs, matName, cloudWrite, KDS } from '../media/cloud';
import { libAuto, libAutoBusy, libCloudState } from './onedrive';
import { credFromDownload, ymd } from '../core/credits';
import { kindOfName, dayLabel, dirInPc, dirOf, folderView, libSearch, libSort, sizeText } from '../core/library';

/** 読み込んだ一覧：{ dl: [...], cloud: [...], team: [...], sites: [...] } */
export var LIB = { dl: [], cloud: [], team: [], dests: [], at: 0, busy: false, err: '', web: [] };

/** 1 件の形：{ key, name, path, at, size, src（サイト名）, where（保存先の名前）, cred, kind（映像・音声・画像）, web（ブラウザ版：取り込みの関数） } */
function fromRec(r) {
  var c = credFromDownload(r);
  return { key: 'd:' + r.id, name: r.name, path: r.path, at: r.at, size: r.size, src: c ? c.name : '', where: 'この PC', cred: c, kind: kindOfName(r.name) };
}
function fromItem(x, dests) {
  var d = dests.filter(function (y) { return y.id === x.dest; })[0] || {}, m = x.meta && typeof x.meta === 'object' ? x.meta : null;
  var c = m ? credFromDownload({ url: m.url, page: m.page, at: m.at, ctx: m.site }) : null;
  return { key: 'f:' + x.path, name: x.name, path: x.path, at: m && m.at || x.mt, size: x.size, src: c ? c.name : '', where: d.name || '', cred: c, kind: kindOfName(x.name), dest: x.dest, dir: dirInPc(x.path, d.path) };
}

export function libLoad(force) {
  if (LIB.busy || (!force && Date.now() - LIB.at < 4000)) return;
  if (!HOST || !HOST.mbDownloads) { LIB.at = Date.now(); return; }
  LIB.busy = true;
  Promise.all([HOST.mbDownloads().catch(function () { return []; }), HOST.mbLibrary ? HOST.mbLibrary().catch(function () { return { dests: [], items: [] }; }) : { dests: [], items: [] }]).then(function (r) {
    var D = r[1].dests || [];
    LIB.dests = D;
    LIB.dl = (r[0] || []).filter(function (x) { return x && x.state === 'done' && x.path; }).map(fromRec);
    var items = (r[1].items || []).map(function (x) { return fromItem(x, D); });
    LIB.cloud = items.filter(function (x, i) { var k = (r[1].items[i] || {}).kind; return k !== 'team' && k !== 'folder'; });
    LIB.team = items.filter(function (x, i) { var k = (r[1].items[i] || {}).kind; return k === 'team' || k === 'folder'; });
    LIB.err = '';
  }).catch(function (e) { LIB.err = String(e); }).then(function () { LIB.busy = false; LIB.at = Date.now(); if (S.page === 'edit' && S.asrc === 'lib') draw(); });
}

function have() { var o = {}; P.media.forEach(function (m) { if (m.path) o[m.path] = m; }); return o; }
/** チームの保存先（サーバーの中継）の素材か */
function isT(x) { return x.key.indexOf('tm:') === 0; }
function tmPlaces() { return tmPvs().map(function (pv) { return { id: pv, name: matName(pv).replace(/^チーム：/, ''), tm: 1, icon: 'team', tab: 'team', n: LIB.web.filter(function (x) { return x.key.indexOf(pv + ':') === 0; }).length, note: '' }; }); }
function list(tab) {
  var L = tab === 'cloud' ? LIB.cloud.concat(LIB.web.filter(function (x) { return !isT(x); })) : tab === 'team' ? LIB.team.concat(LIB.web.filter(isT)) : LIB.dl, pv = S.libPv;
  if (!pv || tab === 'dl') return L;
  return L.filter(function (x) { return pv.indexOf('d:') === 0 ? 'd:' + x.dest === pv : x.key.indexOf(pv + ':') === 0; });
}
/** メディアのページの左の一覧：つないだクラウド（ブラウザ版）・保存先（デスクトップ版）。{ id, name, icon, tab, n, note } */
export function cloudPlaces() {
  libLoad(false);
  libAuto(false);
  if (!HOST) {
    var st = libCloudState();
    return ['od', 'gd'].filter(function (pv) { return st[pv]; }).map(function (pv) {
      return { id: pv, name: pv === 'gd' ? 'Google ドライブ' : 'OneDrive', icon: 'cloud', tab: 'cloud', n: LIB.web.filter(function (x) { return x.key.indexOf(pv + ':') === 0; }).length, note: st[pv] === 'login' ? 'ログイン' : '' };
    }).concat(tmPlaces());
  }
  var all = LIB.cloud.concat(LIB.team);
  return (LIB.dests || []).map(function (d) {
    var team = d.kind === 'team' || d.kind === 'folder';
    return { id: 'd:' + d.id, name: d.name, icon: team ? 'team' : 'cloud', tab: team ? 'team' : 'cloud', n: all.filter(function (x) { return x.dest === d.id; }).length, note: '' };
  }).concat(tmPlaces());
}
export function libItem(key) {
  var all = LIB.dl.concat(LIB.cloud, LIB.team, LIB.web);
  for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i];
  return null;
}
/* 並び順・フォルダーの表示（このブラウザに覚える） */
var VW = { sort: 'new', dir: false };
try { var vw0 = JSON.parse(localStorage.getItem('matsuko.lib') || '{}'); if (/^(new|old|name|big)$/.test(vw0.sort)) VW.sort = vw0.sort; VW.dir = vw0.dir === true; } catch (e) { }
function saveVw() { try { localStorage.setItem('matsuko.lib', JSON.stringify(VW)); } catch (e) { } }
export function libSortSet(v) { VW.sort = v; saveVw(); draw(); }
export function libDirMode() { VW.dir = !VW.dir; S.libDir = null; saveVw(); draw(); }
/** 見ているフォルダー。場所（タブ・クラウド）を変えたら、いちばん上に戻る */
function dirAt(tab) { var k = tab + '|' + (S.libPv || ''); return S.libDir && S.libDir.k === k ? S.libDir.p : ''; }
export function libDirGo(v) {
  var i = v.indexOf('|', v.indexOf('|') + 1); S.libDir = { k: v.slice(0, i), p: v.slice(i + 1) }; draw();
  var e = document.querySelector('.lbsc'); if (e) e.scrollTop = 0;
}
/* 場所が 2 つ以上並んでいるときは、保存先の名前をいちばん上のフォルダーにする */
var ONE = false;
function dirIn(x) { var d = x.dir || ''; return ONE ? d : String(x.where || '').replace(/\//g, '／') + (d ? '/' + d : ''); }
/** 素材の種類（team：動画・音楽・効果音・画像。ほか：動画・音声・画像） */
var KDP = [['v', '動画'], ['m', '音声'], ['i', '画像']];
function kdFor(x, tm) { return tm && x.kd ? x.kd : x.kind === '映像' ? 'v' : x.kind === '画像' ? 'i' : x.kind === '音声' ? 'm' : ''; }
function kinds(L, on, tm) {
  return '<div class="apchips" role="tablist" aria-label="素材の種類">' + [['', 'すべて']].concat(tm ? KDS : KDP).map(function (k) {
    var n = L.filter(function (x) { return !k[0] || kdFor(x, tm) === k[0]; }).length;
    return '<button role="tab" class="apchip' + (on === k[0] ? ' on' : '') + '" aria-selected="' + (on === k[0]) + '" data-a="libKd" data-v="' + k[0] + '">' + k[1] + '<span>' + n + '</span></button>';
  }).join('') + '</div>';
}
function tmLine(x) { var d = new Date(x.at || 0); return (x.by ? '<span data-noi18n>' + h(x.by) + '</span>・' : '') + h([x.at ? d.getMonth() + 1 + '/' + d.getDate() : '', x.src].concat(S.libPv ? [] : [String(x.where).replace(/^チーム：/, '')]).filter(Boolean).join('・')); }
var DIRI = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5h6.5l2 2.5H21v10H3z"/></svg>';
var KI = { 映像: 'film', 音声: 'audioF', 画像: 'image' };

export function libPanel(ic) {
  var tab = S.libTab || (HOST ? 'dl' : 'cloud');
  if (!HOST && tab === 'dl') tab = 'cloud';
  /* チームの保存先の素材は「プロジェクト」に出す（assetPanel.ts）。ここの「チーム」は、デスクトップ版の共有フォルダーだけ */
  if (tab === 'team' && !S.libPv && !LIB.team.length) tab = 'cloud';
  libLoad(false);
  if (tab !== 'dl') libAuto(false);
  /* ダウンロードは場所の切り替え（assetPanel.ts）で選ぶ。クラウドの中は、クラウド・チーム・素材サイトのチップ */
  var seg = tab === 'dl' || S.libPv ? '' : '<div class="apchips" role="tablist" aria-label="クラウド">' + [['cloud', 'クラウド']].concat(LIB.team.length ? [['team', 'チーム']] : [], [['sites', '素材サイト']]).map(function (t) {
    return '<button role="tab" class="apchip' + (tab === t[0] ? ' on' : '') + '" aria-selected="' + (tab === t[0]) + '" data-a="libTab" data-v="' + t[0] + '">' + t[1] + '</button>';
  }).join('') + '</div>';
  var head = '<div class="lbh">' + seg + '<div class="row" style="gap:6px"><input class="inp grow" type="search" placeholder="素材を検索" aria-label="素材を検索" data-in="libq" value="' + h(S.libq || '') + '" style="height:28px">' +
    '<button class="b s ico" aria-label="読み込み直す" title="読み込み直す" data-a="libReload">' + ic('reload', 14) + '</button></div></div>';
  if (tab === 'sites') return head + '<div class="scroll">' + sitesBody() + '</div>';
  var T0 = list(tab), tm = T0.some(isT), kd = S.libKd || '', fold = VW.dir && tab !== 'dl', q = (S.libq || '').trim();
  if (!tm && kd === 's') kd = 'm';
  var hv = have(), now = Date.now(), cur = fold ? dirAt(tab) : '', dk = tab + '|' + (S.libPv || '') + '|';
  ONE = T0.every(function (x) { return x.where === T0[0].where; });
  /* 検索しているときは、今のフォルダーの下をすべて探す */
  var A = libSearch(T0, S.libq || '').filter(function (x) { if (!cur) return true; var d = dirIn(x); return d === cur || d.indexOf(cur + '/') === 0; });
  var L = libSort(A.filter(function (x) { return !kd || kdFor(x, tm) === kd; }), VW.sort), dirs = [];
  if (fold && !q) { var fv = folderView(L, cur, dirIn); L = fv.files; dirs = fv.dirs; }
  head += '<div class="lbh lbvw">' + (T0.length ? kinds(A, kd, tm) : '') + '<div class="row" style="gap:6px"><select class="inp grow" data-in="libsort" aria-label="並べ替え" style="height:26px">' +
    [['new', '新しい順'], ['old', '古い順'], ['name', '名前順'], ['big', 'サイズの大きい順']].map(function (o) { return '<option value="' + o[0] + '"' + (VW.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
    (tab === 'dl' ? '' : '<button class="b s ico' + (fold ? ' on' : '') + '" aria-label="フォルダーごとに表示" title="フォルダーごとに表示" aria-pressed="' + fold + '" data-a="libDirMode">' + DIRI + '</button>') + '</div>' +
    (cur ? '<nav class="lbcr" aria-label="フォルダー"><button data-a="libDir" data-v="' + h(dk) + '">すべて</button>' + cur.split('/').map(function (n, i, a) { var last = i === a.length - 1; return '<span aria-hidden="true">/</span>' + (last ? '<b data-noi18n>' + h(n) + '</b>' : '<button data-noi18n data-a="libDir" data-v="' + h(dk + a.slice(0, i + 1).join('/')) + '">' + h(n) + '</button>'); }).join('') + '</nav>' : '') + '</div>';
  var g = {}, order = [], days = VW.sort === 'new' || VW.sort === 'old';
  L.forEach(function (x) { var d = days ? dayLabel(x.at, now) : ''; if (!g[d]) { g[d] = []; order.push(d); } g[d].push(x); });
  var drow = dirs.map(function (d) { return '<div class="lbr lbdir" role="button" tabindex="0" data-a="libDir" data-v="' + h(dk + d.path) + '"><span class="lbi k-dir">' + DIRI + '</span><span class="lbn"><b data-noi18n>' + h(d.name) + '</b><span class="mu">' + d.n + ' 件</span></span></div>'; }).join('');
  var body = L.length || drow ? drow + order.map(function (d) {
    return (d ? '<div class="lbd">' + h(d) + '</div>' : '') + g[d].map(function (x) {
      var inP = hv[x.path], tags = (inP ? '<span class="chip c-mu">読み込み済み</span>' : now - (x.at || 0) < 86400000 ? '<span class="chip c-in">新しい</span>' : '') + (x.cred ? '' : '<span class="chip c-wn">ダウンロード元なし</span>');
      return '<div class="lbr" data-lib="' + h(x.key) + '" title="' + h(x.path || x.name) + '">' + (x.thumb ? '<span class="lbi lbim"><img src="' + h(x.thumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>' : '<span class="lbi k-' + (KI[x.kind] || 'file') + '">' + ic(KI[x.kind] || 'file', 16) + '</span>') + '' +
        '<span class="lbn"><b>' + h(x.name) + '</b><span class="mu">' + (x.tm ? tmLine(x) : h([x.src, x.where].filter(Boolean).join('・'))) + (VW.sort === 'big' && x.size ? '・' + sizeText(x.size) : '') + '</span><span class="lbt">' + tags + '</span></span>' +
        ((x.tm || x.play) && (x.kind === '映像' || x.kind === '音声') ? '<button class="b s ico" aria-label="「' + h(x.name) + '」を再生" title="再生" data-a="tmPlay" data-v="' + h(x.key) + '">' + ic('play', 12) + '</button>' : '') +
        (inP ? '' : '<button class="b s ico" aria-label="「' + h(x.name) + '」をメディアに読み込む" title="メディアに読み込む" data-a="libAdd" data-v="' + h(x.key) + '">' + ic('plus', 14) + '</button>') + '</div>';
    }).join('');
  }).join('') : '<div class="lbe mu">' + ((LIB.busy && !LIB.at) || (tab !== 'dl' && libAutoBusy()) ? '読み込んでいます…' : (q || kd || cur ? '該当する素材はありません' : tab === 'dl' ? 'ダウンロードした素材はありません' : tab === 'cloud' ? 'クラウドの素材はありません' : 'チームの素材はありません')) + '</div>';
  var foot = HOST ? '<div class="row lbf" style="flex-wrap:wrap">' + btn('Media Browser を開く', 'mbSites') + webBtns(tab).join('') + '</div>' : webFoot(tab);
  return head + '<div class="scroll lbsc">' + body + '</div>' + foot;
}
function webFoot(tab) {
  var b = webBtns(tab);
  return b.length ? '<div class="row lbf" style="flex-wrap:wrap">' + b.join('') + '</div>' : '';
}
/** つないだクラウドへの追加・接続のボタン（Google Picker はブラウザ版だけ） */
function webBtns(tab) {
  if (tab === 'team') return tmPvs().some(cloudWrite) ? [btn('メディアを読み込む…', 'libUpPick', 'team')] : [];
  if (tab !== 'cloud') return [];
  var st = libCloudState(), b = [];
  if (st.od === 'ok' || st.gd === 'ok') b.push(btn('メディアを読み込む…', 'libUpPick'), btn('使っていない素材を調べる…', 'tidyOpen'));
  else if (st.od === 'login' || st.gd === 'login') b.push(btn('クラウドに接続', 'libConnPick'));
  return b;
}

var SITES = null;
function sitesBody() {
  if (!SITES) { SITES = []; import('./mediaLink').then(function (x) { return x.siteGroups(); }).then(function (g) { SITES = g; draw(); }, function () { SITES = []; }); return '<div class="lbe mu">読み込んでいます…</div>'; }
  if (!SITES.length) return '<div class="lbe mu">素材サイトがありません</div>';
  return SITES.map(function (x) {
    return (SITES.length > 1 ? '<div class="lbd">' + h(x.label) + '</div>' : '') + x.sites.map(function (s) {
      return '<div class="lbr"><span class="lbn"><b>' + h(s.name) + '</b><span class="mu">' + h(s.credit || s.url) + '</span></span>' +
        (HOST ? btn('開く', 'mbSites') : '<a class="b s" href="' + h(s.url) + '" target="_blank" rel="noopener">開く</a>') + '</div>';
    }).join('');
  }).join('');
}

function credOf(x) { return function (m) { if (x.cred) { m.cred = x.cred; m.src = x.cred.name; if (m.r === 'wn') m.r = 'free'; } }; }
/** メディアに読み込む（done：読み込んだ素材を受け取る） */
export function libImport(key, done) {
  var x = libItem(key);
  if (!x) return;
  if (x.web) { x.web(credOf(x), done); return; }
  var m0 = have()[x.path];
  if (m0) { if (done) done(m0); else toast('すでに読み込んである素材です'); return; }
  importPaths([x.path], credOf(x), function (added) { if (added && added[0] && done) done(added[0]); });
}
export function libReset() { SITES = null; LIB.at = 0; libLoad(true); libAuto(true); }
export { ymd };
