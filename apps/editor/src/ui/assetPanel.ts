// @ts-nocheck
/* 編集のページの左のパネル（素材）
   - 上のタブ：素材・テロップ・図形・トランジション（アイコンつき）
   - 素材の場所：プロジェクト・ダウンロード（デスクトップ版）・クラウド
   - プロジェクト：検索・絞り込み・読み込む、種類とビンのチップ、種類ごとのまとまり（開閉）、サムネイル（大きさを変えられる）とリスト
   - サムネイル：記号・長さ・使用中・権利の点。マウスを乗せると映像の中身を見られ、＋で追加。ダブルクリックでも追加
   - 右クリック：cxmenu.ts の素材のメニュー（このファイルの assetCx を足す） */
import { lightCx } from './cloudLight';
import { useMotion } from './motion';
import { coText } from './collab';
import { S } from './state';
import { M, P, isUsed, uid } from './project';
import { D } from './data';
import { A, h, ic, mmss, waveOf } from './util';
import { HOST } from './desktop';
import { libPanel, LIB } from './library';
import { bins, binById, inBin } from './bins';
import { draw } from './render';
import { changed, mark, saveP } from './store';
import { openCx, closeMenu, toast } from './menus';
import { addToTimeline, freeAudio, placeMedia } from './editOps';
import { ACT } from './actions';
import { panelTeams } from './teamMedia';
import { cloudWrite } from '../media/cloud';
import { cloudDz, projDz } from './dropZone';
import { nestList } from './nestUi';
import { seqId } from '../core/seqs';

/* タブのアイコン（線で描く） */
var SV = function (d) { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
var TI = {
  assets: SV('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M8 5v4M16 5v4"/>'),
  text: SV('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
  shape: SV('<rect x="3" y="11" width="9" height="9" rx="1"/><circle cx="16.5" cy="7.5" r="4.5"/>'),
  three: SV('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'),
  trans: SV('<rect x="2" y="6" width="9" height="12" rx="1"/><rect x="13" y="6" width="9" height="12" rx="1"/><path d="M9 12h6M13 10l2 2-2 2"/>')
};
var FILT = SV('<path d="M3 5h18l-7 8v6l-4 2v-8z"/>');

/** 上のタブ */
export function assetTabs(cur) {
  return '<div class="aptabs" role="tablist" aria-label="素材の種類">' + [['assets', '素材'], ['text', 'テロップ'], ['shape', '図形'], ['three', '3D'], ['trans', 'トランジション']].map(function (t) {
    var on = t[0] === cur;
    return '<button role="tab" aria-selected="' + on + '"' + A('etab', t[0]) + '>' + TI[t[0]] + '<span>' + t[1] + '</span></button>';
  }).join('') + '</div>';
}

/* 素材の場所：proj・dl・cloud（S.asrc と S.libTab から） */
export function where() { if (S.asrc !== 'lib') return 'proj'; return S.libTab === 'dl' && HOST ? 'dl' : 'cloud'; }
export function srcSwitch() {
  var cur = where(), L = [['proj', 'プロジェクト']].concat(HOST ? [['dl', 'ダウンロード']] : [], [['cloud', 'クラウド']]);
  return '<div class="apsrc" role="tablist" aria-label="素材の場所">' + L.map(function (x) {
    var on = cur === x[0];
    return '<button role="tab" aria-selected="' + on + '"' + A('apSrc', x[0]) + '>' + x[1] + '</button>';
  }).join('') + '</div>';
}

var KINDS = ['映像', '音声', 'テイク', '画像'];
function kindName(k) { var b = D.bins.filter(function (x) { return x[0] === k; })[0]; return k === '音声' ? '音声' : k === 'テイク' ? 'ナレーション' : b ? b[1] : k; }
function pool() { return P.media.filter(function (m) { return KINDS.indexOf(m.k) >= 0; }); }
function smartOk(m) { var f = S.eflt || 'all'; return f === 'all' || inBin(m, f); }
function query(m) { var q = (S.eq || '').trim().toLowerCase(); if (!q) return true; return (m.n + ' ' + (m.c || '') + ' ' + (m.src || '')).toLowerCase().indexOf(q) >= 0; }

function chips(all, team) {
  var cur = S.ebin || 'all', cnt = function (sel) { return all.filter(function (m) { return inBin(m, sel); }).length + team.filter(function (x) { return sel === 'all' || x.kind === sel; }).length; };
  var L = [['all', 'すべて']].concat(KINDS.filter(function (k) { return cnt(k) > 0; }).map(function (k) { return [k, kindName(k)]; }), bins().map(function (b) { return ['b:' + b.id, b.name]; }));
  if (L.every(function (x) { return x[0] !== cur; })) cur = 'all';
  return '<div class="apchips">' + L.map(function (x) {
    var on = x[0] === cur;
    return '<button class="apchip' + (on ? ' on' : '') + '" aria-pressed="' + on + '"' + (x[0].indexOf('b:') === 0 ? ' data-dz="bin:' + x[0].slice(2) + '"' : '') + A('apBin', x[0]) + '>' + h(x[1]) + '<span>' + cnt(x[0]) + '</span></button>';
  }).join('') + '<button class="apchip add" aria-label="ビンを追加" title="ビンを追加"' + A('apBinAdd') + '>＋ ビン</button></div>';
}

function canUse(m) { return m.seq ? m.seq !== seqId(P) && !m.gone && m.d > 0 : (m.url && !m.loading) || (m.sample && m.k !== '音声' && m.k !== 'テイク'); }
function bg(m) { return m.thumb ? '#000 url(' + m.thumb + ') center / cover' : m.k === '音声' ? '#2f6b45' : m.k === 'テイク' ? '#5a4a8a' : (m.col || ['#555'])[0]; }
/* 同時編集：受け取っている途中の素材 */
function coLab(m) { var t = coText(m); return t ? '<span class="apco" data-coprog="' + m.id + '">' + t + '</span>' : ''; }
function code(m) { return m.c && (!m.file || m.cSet) ? m.c : ''; }
function rdot(m) { var r = D.rights[m.r] || ['—', '']; return '<span class="apdot ' + (m.r === 'wn' ? 'wn' : m.r === 'free' ? 'fr' : 'ok') + '" title="' + h(r[0]) + '"></span>'; }
/* シーケンス：中に配置できるもの。開いているものは、印だけ出す */
function seqGroup(av, cols) {
  var L = (S.ebin || 'all') === 'all' && (S.eflt || 'all') === 'all' ? nestList().filter(query) : []; if (!L.length) return '';
  var c = !!(S.agClosed || {}).seq, f = av === 'list' ? row : function (m) { return card(m, cols); };
  return '<button class="apgh" aria-expanded="' + !c + '"' + A('apGrp', 'seq') + '>' + ic(c ? 'chevR' : 'chevD', 12) + '<span>シーケンス</span><span class="mu">' + L.length + '</span></button>' +
    (c ? '' : '<div class="' + (av === 'list' ? 'aplst"' : 'apgrid" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))"') + '>' + L.map(f).join('') + '</div>');
}
function dur(m) { return m.k === '画像' ? '' : mmss(m.d); }

function addLab(m) { return !m.mot ? 'タイムラインに追加' : m.mot.cam ? 'カメラにする' : 'キャラクターに付ける'; }
function card(m, cols) {
  var can = canUse(m), on = S.asel === m.id, wv = !m.thumb && (m.k === '音声' || m.k === 'テイク') && m.d ? '<span class="tbw">' + waveOf(m, 0, m.d, cols === 1 ? 260 : 120, m.k === 'テイク' ? '#c9b8f2' : '#9fe0b4') + '</span>' : '';
  var cd = code(m), d = dur(m);
  return '<div class="apc' + (on ? ' on' : '') + '"' + (can ? ' data-am="' + m.id + '"' : '') + A('asel', m.id) + ' title="' + h(m.n) + '">' +
    '<div class="apth" style="background:' + bg(m) + '"' + (m.k === '映像' && m.url && !m.seq ? ' data-scv="' + m.id + '"' : '') + '>' + coLab(m) + (m.seq && m.seq === seqId(P) ? '<span class="apb tl">編集中</span>' : '') + wv +
      (cd || m.clt ? '<span class="apb tl">' + h(cd) + (m.clt ? (cd ? '・' : '') + '軽い版' : '') + '</span>' : '') + (d ? '<span class="apb br">' + d + '</span>' : '') +
      (isUsed(m) ? '<span class="apu" title="使用中">' + SV('<path d="M5 12l5 5 9-10"/>').replace('width="16" height="16"', 'width="10" height="10"').replace('stroke-width="1.8"', 'stroke-width="3.2"') + '</span>' : '') +
      (can ? '<button class="apadd" aria-label="' + (m.mot ? addLab(m) : '「' + h(m.n) + '」をタイムラインに追加') + '" title="' + addLab(m) + '"' + A('addtl', m.id) + '>' + ic('plus', 14) + '</button>' : '') +
    '</div><div class="apn">' + (m.seq ? '' : rdot(m)) + '<span>' + h(m.n) + '</span></div></div>';
}
function row(m) {
  var can = canUse(m), on = S.asel === m.id, r = D.rights[m.r] || ['—', ''];
  var wv = !m.thumb && (m.k === '音声' || m.k === 'テイク') && m.d ? '<span class="tbw">' + waveOf(m, 0, m.d, 52, m.k === 'テイク' ? '#c9b8f2' : '#9fe0b4') + '</span>' : '';
  return '<div class="apr' + (on ? ' on' : '') + '"' + (can ? ' data-am="' + m.id + '"' : '') + A('asel', m.id) + '>' +
    '<span class="apth" style="background:' + bg(m) + '">' + coLab(m) + wv + '</span>' +
    '<span class="aprn"><b>' + h(m.n) + '</b><span class="' + (m.r === 'wn' ? 't-wn' : 'mu') + '">' + (m.seq ? (m.seq === seqId(P) ? '編集中' : 'シーケンス') : rdot(m) + h(r[0])) + '</span></span>' +
    '<span class="mu apcd">' + h(code(m)) + '</span><span class="mu apdu">' + dur(m) + '</span></div>';
}

/* チームの素材（まだ読み込んでいないもの）。ドラッグ・＋・ダブルクリックで、読み込んでからタイムラインに追加する */
function tCard(x, av, cols) {
  var on = S.asel === x.key, au = x.kind === '音声', kd = x.kd === 's' ? '効果音' : x.kd === 'm' ? '音楽' : '', v = h(x.name), day = x.at ? new Date(x.at) : null, by = [x.by, day ? day.getMonth() + 1 + '/' + day.getDate() : ''].filter(Boolean).join('・');
  var st = 'background:' + (au ? '#2f6b45' : x.kind === '画像' ? '#6b5a2f' : '#2f4a6b'), pic = x.thumb ? '<img class="aptm" src="' + h(x.thumb) + '" alt="" referrerpolicy="no-referrer">' : '<span class="aptm">' + ic(au ? 'audioF' : x.kind === '画像' ? 'image' : 'film', 18) + '</span>';
  var at = ' data-lib="' + h(x.key) + '"' + A('tmSel', h(x.key));
  if (av === 'list') return '<div class="apr tm' + (on ? ' on' : '') + '"' + at + '><span class="apth" style="' + st + '">' + pic + '</span><span class="aprn"><b data-noi18n>' + v + '</b><span class="mu" data-noi18n>' + h(by) + '</span></span><span class="mu apcd" style="width:auto">' + kd + '</span></div>';
  return '<div class="apc tm' + (on ? ' on' : '') + '"' + at + ' title="' + v + (by ? '（' + h(by) + '）' : '') + '"><div class="apth" style="' + st + '">' + pic +
    (kd ? '<span class="apb br">' + kd + '</span>' : '') +
    (x.kind !== '画像' ? '<button class="apadd pl" aria-label="「' + v + '」を再生" title="再生"' + A('tmPlay', h(x.key)) + '>' + ic('play', 12) + '</button>' : '') +
    '<button class="apadd" aria-label="「' + v + '」をタイムラインに追加" title="タイムラインに追加"' + A('tmAddTl', h(x.key)) + '>' + ic('plus', 14) + '</button></div><div class="apn"><span data-noi18n>' + v + '</span></div></div>';
}

function projBody() {
  var all = pool(), cur = S.ebin || 'all', TM = panelTeams(), tall = TM.reduce(function (a, t) { return a.concat(t.items); }, []);
  if (cur !== 'all' && cur.indexOf('b:') !== 0 && KINDS.indexOf(cur) < 0) cur = 'all';
  if (cur.indexOf('b:') === 0 && !binById(cur.slice(2))) cur = 'all';
  var L = all.filter(function (m) { return inBin(m, cur) && smartOk(m) && query(m); }), av = S.aview === 'list' || S.aview === 'large' ? S.aview : 'grid', cols = av === 'large' ? 1 : 2;
  var fon = (S.eflt || 'all') !== 'all';
  var head = '<div class="aphd">' + srcSwitch() + '<div class="apsr"><span class="apq">' + SV('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>').replace('width="16" height="16"', 'width="13" height="13"') +
    '<input type="search" placeholder="素材を検索" aria-label="素材を検索" data-in="eq" value="' + h(S.eq || '') + '"></span>' +
    '<button class="apib' + (fon ? ' on' : '') + '" aria-label="絞り込み" title="絞り込み" aria-pressed="' + fon + '"' + A('apFilt') + '>' + FILT + '</button>' +
    '<button class="apib pri" aria-label="読み込む" title="読み込む"' + A('imp') + '>' + ic('plus', 15) + '</button></div>' + chips(all, tall) + '</div>';
  /* チームの素材：種類と検索で絞る。ビン・使用中などの絞り込みは、プロジェクトの素材だけのもの */
  var tq = (S.eq || '').trim().toLowerCase(), tn = 0;
  var tms = cur.indexOf('b:') === 0 || cur === 'テイク' || fon ? '' : TM.map(function (t) {
    var T = t.items.filter(function (x) { return (cur === 'all' || x.kind === cur) && (!tq || (x.name + ' ' + (x.src || '')).toLowerCase().indexOf(tq) >= 0); }), g = 'tm:' + t.pv, c = !!(S.agClosed || {})[g]; tn += T.length;
    if (!T.length && (tq || cur !== 'all')) return '';
    return '<div' + (cloudWrite(t.pv) ? ' data-dz="cloud:' + h(t.pv) + '"' : '') + '><div class="apgt"><button class="apgh" aria-expanded="' + !c + '"' + A('apGrp', g) + '>' + ic(c ? 'chevR' : 'chevD', 12) + '<span>チームの素材</span><span class="apgn" data-noi18n>' + h(t.name) + '</span><span class="mu">' + T.length + '</span></button>' +
      '<button class="b s ico" aria-label="チームの素材を読み込み直す" title="読み込み直す"' + A('libReload') + '>' + ic('reload', 13) + '</button>' +
      (cloudWrite(t.pv) ? '<button class="b s ico" aria-label="チームの素材に追加…" title="チームの素材に追加…"' + A('tmUp', t.pv) + '>' + ic('plus', 13) + '</button>' : '') + '</div>' +
      (c || !T.length ? '' : av === 'list' ? '<div class="aplst">' + T.slice(0, 200).map(function (x) { return tCard(x, av); }).join('') + '</div>' : '<div class="apgrid" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))">' + T.slice(0, 200).map(function (x) { return tCard(x, av, cols); }).join('') + '</div>') + '</div>';
  }).join('');
  var body;
  var sq = seqGroup(av, cols);
  if (!L.length && (tn || sq)) body = '';
  else if (!L.length) {
    var q = (S.eq || '').trim();
    body = '<div class="apemp"><span>' + (q ? '「' + h(q) + '」の素材はありません' : all.length ? '該当する素材はありません' : '素材がありません') + '</span><span class="row" style="gap:6px;justify-content:center">' +
      '<button class="b s"' + A('mbSites') + '>素材サイトで探す</button><button class="b s"' + A('imp') + '>読み込む</button></span></div>';
  } else {
    var groups = (cur === 'all' || cur.indexOf('b:') === 0) ? KINDS.map(function (k) { return [k, L.filter(function (m) { return m.k === k; })]; }).filter(function (g) { return g[1].length; }) : [[cur, L]];
    var closed = S.agClosed || {};
    body = groups.map(function (g) {
      var c = !!closed[g[0]];
      return '<button class="apgh" aria-expanded="' + !c + '"' + A('apGrp', g[0]) + '>' + ic(c ? 'chevR' : 'chevD', 12) + '<span>' + h(kindName(g[0])) + '</span><span class="mu">' + g[1].length + '</span></button>' +
        (c ? '' : av === 'list' ? '<div class="aplst">' + g[1].map(row).join('') + '</div>' : '<div class="apgrid" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))">' + g[1].map(function (m) { return card(m, cols); }).join('') + '</div>');
    }).join('');
  }
  var foot = '<div class="apft"><span class="mu">' + (L.length + tn) + ' 素材</span><span class="grow"></span>' +
    '<span class="seg">' + [['list', 'リスト', 'list'], ['grid', 'グリッド', 'grid'], ['large', '大きいグリッド', 'gridL']].map(function (x) {
      return '<button class="b s ico' + (av === x[0] ? ' on' : '') + '" aria-label="' + x[1] + '" title="' + x[1] + '" aria-pressed="' + (av === x[0]) + '"' + A('aview', x[0]) + '>' + ic(x[2], 14) + '</button>';
    }).join('') + '</span></div>';
  return '<div class="apdz" data-dz="' + projDz(cur.indexOf('b:') === 0 ? cur.slice(2) : '') + '">' + head + '<div class="scroll apbody">' + sq + body + tms + '</div>' + foot + '</div>';
}

/** 素材タブの中身 */
export function assetBody() {
  if (where() === 'proj') return projBody();
  return '<div class="apdz" data-dz="' + h(cloudDz()) + '"><div class="aphd">' + srcSwitch() + '</div>' + libPanel(ic) + '</div>';
}

/* ---- 覚えておく（このブラウザ） ---- */
export function saveAp() { try { localStorage.setItem('matsuko.assets', JSON.stringify({ v: S.aview || 'grid', b: S.ebin || 'all', f: S.eflt || 'all' })); } catch (e) { } }
export function loadAp() {
  try {
    var o = JSON.parse(localStorage.getItem('matsuko.assets') || '{}');
    if (o.v === 'list' || o.v === 'grid' || o.v === 'large') S.aview = o.v;
    if (typeof o.b === 'string') { if (o.b === 'used' || o.b === 'unused' || o.b === 'wn') S.eflt = o.b; else S.ebin = o.b; }
    if (typeof o.f === 'string') S.eflt = o.f;
  } catch (e) { }
}

/* ---- 名前を変える（画面の中の窓） ---- */
function renameDlg(m) {
  var d = document.getElementById('dlg');
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="apRnT"><h2 id="apRnT">名前を変更</h2><input class="inp" id="apRnI" aria-label="素材の名前" value="' + h(m.n) + '" style="width:100%;margin:6px 0 14px">' +
    '<div class="row" style="gap:8px;justify-content:flex-end"><button class="b"' + A('dlgNo') + '>キャンセル</button><button class="b pri"' + A('apRnOk', m.id) + '>変更</button></div></div>';
  d.hidden = false;
  var i = document.getElementById('apRnI');
  if (i) { i.focus(); i.select(); i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); ACT.apRnOk(m.id); } }); }
}

/* 再生ヘッドに置く（ins：挿入。そうでなければ上書き） */
function atHead(m, ins) {
  if (!canUse(m)) return;
  if (!m.url && !m.sample) return;
  if (m.mot) return useMotion(m);
  var t = S.t.edit || 0;
  if (m.k === '音声' || m.k === 'テイク') {
    if (!m.url) return toast('サンプル音声は配置できません');
    var len = m.d || 5, at = freeAudio(t, t + len) || 'A1';
    mark(); placeMedia(m, at, t, 0, len, !!ins); changed(); return;
  }
  var a = m.k === '画像' ? 0 : (m.inP != null ? m.inP : 0), b = m.k === '画像' ? 5 : (m.outP != null ? m.outP : m.d);
  mark(); placeMedia(m, 'V1', t, a, b, !!ins); changed();
}

/** 右クリックのメニュー（編集のページの素材）に足す項目 */
export function assetCx(id) {
  var m = M(id); if (!m || S.page !== 'edit') return [];
  var can = canUse(m);
  return [['再生ヘッドに挿入', 'apIns@' + id, '', '', !can], ['再生ヘッドに上書き', 'apOvr@' + id, '', '', !can], '-',
    ['名前を変更', 'apRen@' + id], ['ビンへ移動…', 'apMove@' + id], ['似た素材を探す', 'mbFind@' + id]].concat(lightCx(m)).concat(HOST && m.path ? [['フォルダーで表示', 'apReveal@' + id]] : []);
}

var CLK = { id: null, t: 0 };
export function init() {
  loadAp();
  Object.assign(ACT, {
    apSrc: function (v) { S.libPv = ''; if (v === 'proj') S.asrc = 'proj'; else { S.asrc = 'lib'; S.libTab = v === 'dl' ? 'dl' : (S.libTab && S.libTab !== 'dl' ? S.libTab : 'cloud'); } draw(); },
    apBin: function (v) { S.ebin = v; saveAp(); draw(); },
    apBinAdd: function () {
      mark(); var n = 1, name;
      do { name = '新しいビン' + (n > 1 ? ' ' + n : ''); n++; } while (bins().some(function (b) { return b.name === name; }));
      var b = { id: uid('bin'), name: name }; bins().push(b); S.ebin = 'b:' + b.id; saveAp(); changed();
      toast('「' + name + '」を作りました');
    },
    apGrp: function (v) { S.agClosed = S.agClosed || {}; S.agClosed[v] = !S.agClosed[v]; draw(); },
    apFilt: function () {
      var el = document.querySelector('[data-a="apFilt"]'); if (!el) return;
      var r = el.getBoundingClientRect(), f = S.eflt || 'all';
      closeMenu();
      openCx(r.left, r.bottom + 4, [['all', 'すべて']].concat(D.smart).map(function (x) { return [(f === x[0] ? '✓ ' : '　 ') + x[1], 'apFiltSet@' + x[0]]; }));
    },
    apFiltSet: function (v) { S.eflt = v; saveAp(); draw(); },
    /* 押すと選ぶ。同じ素材を続けて 2 回押したら（ダブルクリック）タイムラインに追加。1 回目で描き直すため dblclick は届かない */
    asel: function (v) { var now = Date.now(); if (CLK.id === v && now - CLK.t < 450) { CLK.id = null; var m = M(v); if (m && canUse(m)) addToTimeline(m); return; } CLK = { id: v, t: now }; S.asel = v; draw(); },
    apIns: function (v) { var m = M(v); if (m) atHead(m, true); },
    apOvr: function (v) { var m = M(v); if (m) atHead(m, false); },
    apRen: function (v) { var m = M(v); if (m) renameDlg(m); },
    apRnOk: function (v) {
      var m = M(v), i = document.getElementById('apRnI'), n = i && i.value.trim();
      document.getElementById('dlg').hidden = true;
      if (!m || !n || n === m.n) return;
      mark(); m.n = n; changed();
    },
    apMove: function (v) {
      var m = M(v); if (!m) return;
      var r = document.getElementById('cx').getBoundingClientRect(), L = bins().map(function (b) { return [(m.bin === b.id ? '✓ ' : '　 ') + b.name, 'apMoveTo@' + v + '|' + b.id]; });
      setTimeout(function () {
        openCx(r.left + 20, r.top + 20, (L.length ? L : [['ビンがありません', 'noop', '', '', true]]).concat(['-', ['ビンから出す', 'apMoveTo@' + v + '|', '', '', !m.bin], ['新しいビンを作って入れる', 'apMoveNew@' + v]]));
      }, 0);
    },
    apMoveTo: function (v) { var p = v.split('|'), m = M(p[0]); if (!m) return; mark(); if (p[1]) m.bin = p[1]; else delete m.bin; changed(); },
    apMoveNew: function (v) { var m = M(v); if (!m) return; ACT.apBinAdd(); var b = bins()[bins().length - 1]; m.bin = b.id; saveP(); draw(); },
    apReveal: function (v) { var m = M(v); if (m && m.path && HOST && HOST.sys && HOST.sys.reveal) HOST.sys.reveal(m.path).catch(function (e) { toast(String(e)); }); else toast('フォルダーを開けません'); }
  });
  /* マウスを乗せると、映像の中身を見られる（横の位置 = 時刻） */
  var HV = null;
  function off() { if (HV) { HV.v.remove(); HV.ln.remove(); HV = null; } }
  document.addEventListener('pointermove', function (e) {
    var t = e.target.closest && e.target.closest('[data-scv]');
    if (!t) { off(); return; }
    var m = M(t.dataset.scv); if (!m || !m.url || !m.d) { off(); return; }
    if (!HV || HV.t !== t) {
      off();
      var v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = m.url; v.className = 'apsv';
      var ln = document.createElement('span'); ln.className = 'apsl';
      t.appendChild(v); t.appendChild(ln); HV = { t: t, v: v, ln: ln };
    }
    var r = t.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    HV.ln.style.left = (f * 100) + '%';
    var tt = f * m.d; if (Math.abs((HV.v.currentTime || 0) - tt) > 0.04) { try { HV.v.currentTime = tt; } catch (x) { } }
  });
}
