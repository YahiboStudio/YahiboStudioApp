// @ts-nocheck
/* ================================================================
   スマホと、縦に持ったタブレット：ブラウザ版だけ
   - 形は 3 つ（html のクラス）：スマホの縦（phone）、スマホの横（phone phone-l：左に映像、右に中身、ページの切り替えは左端）、
     タブレットの縦（phone phone-t：スマホの縦と同じ並びで、少し広く使う）。タブレットの横は PC と同じ配置（fit.ts）
   - 画面を縮めずに等倍で出す（fit.ts）
   - 上の帯：ホーム・プロジェクト名（下に保存の状態）・同時編集の人・☰（メニューバーの中身）・書き出し
   - いちばん下：ページの切り替え（どのページでも同じ場所。出力は上の「書き出し」）
   - どのページも：映像 → 再生 → まん中の中身（タイムラインなど）→ 道具バー。左右のパネルは、道具バーから下のシートで出す。
     シートは再生の列より下に出すので、映像を見ながら調整できる。つまみを引くと高さを変えられる
   ================================================================ */
import { S } from './state';
import { h } from './util';
import { C, P } from './project';
import { rollTool } from './pianoRoll';
import { redrawProg } from './engine';
import { draw } from './render';

export var PHONE = '';
/* 縦の画面で、幅が小さいとき（デスクトップ版は使わない） */
export function phoneNow(host) {
  if (host) return ''; var v = viewSize(), tc = coarse(), f = document.activeElement;
  /* 文字を入力している間は、キーボードで画面の高さが変わっても形を変えない */
  if (PHONE && PW === v.w && f && /^(INPUT|TEXTAREA)$/.test(f.tagName)) return PHONE;
  PW = v.w;
  if (v.h > v.w) return v.w <= 600 ? 'p' : tc && v.w <= 1100 ? 't' : '';
  return tc && v.h <= 500 ? 'l' : '';
}
var PW = 0;
/** 指で操作する画面か（スマホ・タブレット） */
export function coarse() { try { return matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } }
/** いま指で操作しているか（PC でも、画面に触ったあとは true） */
export function touchUi() { return document.documentElement.classList.contains('touch'); }
/** 画面の大きさ。起動した直後は PC 用の幅の配置がはみ出していて、スマホのブラウザは innerWidth を実際より大きく答えるので、
    はみ出しに左右されない documentElement の大きさを使う */
export function viewSize() { var d = document.documentElement, w = d.clientWidth || innerWidth; return innerWidth > w + 20 ? { w: w, h: d.clientHeight || innerHeight } : { w: innerWidth, h: innerHeight }; }
export function setPhone(v) { PHONE = v; var c = document.documentElement.classList; c.toggle('phone', !!v); c.toggle('phone-l', v === 'l'); c.toggle('phone-t', v === 't'); }

/* draw のあと：まん中だけを出し、道具バーと、開いているシートを付ける */
export function phoneLayout() {
  if (!PHONE) return;
  var pg = document.getElementById('page');
  phoneNav();
  pg.className = pg.className.split(' ').filter(function (c) { return c && !/^ph-/.test(c); }).join(' ');
  var ps = [].filter.call(pg.children, function (e) { return e.classList.contains('pn') || e.classList.contains('pc'); });
  if (S.phPg !== S.page) { S.phPg = S.page; S.phSheet = null;
    /* カット：素材を選ぶ前は、選ぶための一覧をはじめから出す */
    if (S.page === 'cut' && !pg.querySelector('[data-scrub="cut"]')) S.phSheet = 'l'; }
  if (BAR[S.page] && ps.length > 1) barLayout(pg, ps);
}

/* いちばん下：ページの切り替え。#page の外に置いて、描き直しても作り直さない */
var PG = [['media', 'bin', 'メディア'], ['script', 'doc', '台本'], ['cut', 'cut', 'カット'], ['edit', 'tl', '編集'], ['fx', 'fx', 'エフェクト'], ['audio', 'audio', 'オーディオ']];
function phoneNav() {
  var n = document.getElementById('phnav'), pg = document.getElementById('page');
  if (!n) { n = document.createElement('nav'); n.id = 'phnav'; n.setAttribute('aria-label', 'ページ'); pg.parentNode.insertBefore(n, pg.nextSibling); }
  if (n.dataset.p === S.page) return;
  n.dataset.p = S.page;
  n.innerHTML = PG.map(function (x) { return '<button data-a="go" data-v="' + x[0] + '"' + (S.page === x[0] ? ' aria-current="page"' : '') + '>' + phIc(x[1], 21) + '<span>' + x[2] + '</span></button>'; }).join('');
}

/* ---------- アイコン（スマホの帯と道具バー） ---------- */
var IC = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  tl: '<rect x="3" y="5" width="11" height="4" rx="1"/><rect x="8" y="10" width="13" height="4" rx="1"/><rect x="3" y="15" width="8" height="4" rx="1"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  media: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 15l5-5 5 5 3-3 5 5"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  three: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  shape: '<circle cx="8" cy="8" r="4"/><rect x="11" y="11" width="10" height="10" rx="1"/>',
  trans: '<rect x="2" y="6" width="9" height="12" rx="1"/><rect x="13" y="6" width="9" height="12" rx="1"/><path d="M9 12h6"/>',
  fx: '<path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>',
  bin: '<path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
  doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7M9 7h4"/>',
  imp: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v4h16v-4"/>',
  split: '<path d="M12 3v18"/><path d="M8 7H4v10h4M16 7h4v10h-4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="1.5"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>',
  paste: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.5h6V4M9 10h6M9 14h6"/>',
  adj: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  key: '<path d="M12 3l7 9-7 9-7-9z"/>',
  ba: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M12 3v18"/><path d="M3 15l5-5M4 19l8-8"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  mixer: '<path d="M6 4v16M12 4v16M18 4v16"/><path d="M4 9h4M10 15h4M16 8h4" stroke-width="3"/>',
  range: '<path d="M7 4H4v16h3M17 4h3v16h-3M8 12h8"/>',
  meter: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/>',
  track: '<rect x="3" y="5" width="18" height="6" rx="1"/><rect x="3" y="14" width="18" height="6" rx="1"/>',
  auto: '<path d="M3 17l6-8 5 5 7-9"/><circle cx="9" cy="9" r="1.5"/><circle cx="14" cy="14" r="1.5"/>',
  board: '<rect x="3" y="4" width="8" height="7"/><rect x="13" y="4" width="8" height="7"/><rect x="3" y="14" width="8" height="7"/><rect x="13" y="14" width="8" height="7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.1"/>',
  web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/>',
  queue: '<path d="M4 6h16M4 11h16M4 16h8M17 14v6M14 17h6"/>',
  roll: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M8 4v16M8 9.3h13M8 14.6h13"/><path d="M11 7h4M14 12h5M10.5 17.3h5" stroke-width="2.6"/>',
  hand: '<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V14c0 4-2 7-6 7-3 0-4.5-1.5-6-4l-2-3.5c-.8-1.5 1-2.5 2-1.300z"/>',
  pen: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  marq: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><path d="M9 9h6v6H9z"/>',
  quant: '<path d="M4 4v16M12 4v16M20 4v16"/><path d="M4 8h5M12 13h5M4 17h5" stroke-width="3"/>',
  all: '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M8 12l3 3 5-6"/>',
  out: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
};
export function phIc(n, sz) { sz = sz || 20; return '<svg width="' + sz + '" height="' + sz + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IC[n] || '') + '</svg>'; }
function ib(act, v, icon, name) { return '<button class="phi" data-a="' + act + '"' + (v != null ? ' data-v="' + v + '"' : '') + ' title="' + name + '" aria-label="' + name + '">' + phIc(icon) + '</button>'; }

/* ---------- 上の帯 ---------- */
/* o：{ portal, name, unsaved, badge（クラウド・同時編集）, bare（プロジェクトのないページ） } */
export function phoneHead(o) {
  return '<a class="phi" href="' + o.portal + '" title="Yahibo Studio" aria-label="Yahibo Studio">' + phIc('home') + '</a>' +
    '<button class="pjn" data-a="projRename" title="プロジェクト名を変更" aria-label="プロジェクト名を変更"><b>' + h(o.name) + '</b><small data-unsaved>' + (o.unsaved || '') + '</small></button>' + (o.badge || '') +
    ib('phMenu', null, 'menu', 'メニュー') + (S.page === 'export' ? '' : '<button class="phx" data-a="go" data-v="export">書き出し</button>');
}

/* ---------- 下の道具バー ---------- */
function tool(act, v, icon, name, cls) { return '<button class="pht' + (cls ? ' ' + cls : '') + '" data-a="' + act + '"' + (v != null ? ' data-v="' + v + '"' : '') + ' aria-label="' + name + '">' + phIc(icon, 22) + '<span>' + name + '</span></button>'; }
function editBar() {
  var sh = S.phSheet, et = S.etab || 'assets', sel = (S.sel || []).filter(function (id) { return !!C(id); }).length;
  if (sel) return '<button class="phbk" data-a="phDesel" title="選択を解除" aria-label="選択を解除">' + phIc('back') + '</button>' +
    tool('split', null, 'split', '分割') + tool('phSheet', 'r', 'adj', '調整', sh === 'r' ? 'on' : '') + tool('dup', null, 'dup', '複製') +
    tool('copy', null, 'copy', 'コピー') + tool('paste', null, 'paste', '貼り付け') + tool('go', 'fx', 'fx', 'エフェクト') + tool('delSel', null, 'trash', '削除', 'dn');
  var on = function (k) { return sh === 'l' && et === k ? 'on' : ''; };
  return tool('phTool', 'assets', 'media', '素材', on('assets')) + tool('phTool', 'text', 'text', 'テロップ', on('text')) + tool('phTool', 'shape', 'shape', '図形', on('shape')) + tool('phTool', 'three', 'three', '3D', on('three')) +
    tool('phTool', 'trans', 'trans', 'トランジション', on('trans')) + tool('imp', null, 'imp', '読み込み') + tool('paste', null, 'paste', '貼り付け') + tool('phSheet', 'r', 'adj', 'インスペクタ', sh === 'r' ? 'on' : '');
}

/* シートを開く道具。k：シート（l・r・ほかの名前）、st：中のタブを決める S の名前と値（なくてもよい） */
function sheetTool(k, icon, name, st, v) {
  var on = S.phSheet === k && (!st || S[st] === v);
  return tool('phOpen', k + (st ? ',' + st + ',' + v : ''), icon, name, on ? 'on' : '');
}
function fxBar() {
  var m = S.fxTl === 'tl' || S.fxTl === 'split' ? S.fxTl : 'kf', sh = S.phSheet, bf = S.ba === 'before';
  return sheetTool('l', 'fx', 'エフェクト') + sheetTool('r', 'adj', 'コントロール') +
    tool('phTl', 'kf', 'key', 'キーフレーム', !sh && m === 'kf' ? 'on' : '') + tool('phTl', 'tl', 'tl', 'タイムライン', !sh && m === 'tl' ? 'on' : '') +
    tool('ba', bf ? 'after' : 'before', 'ba', '適用前', bf ? 'on' : '') + tool('split', null, 'split', '分割');
}
function audioBar() {
  var c = S.sel && S.sel.length ? C(S.sel[0]) : null, on = function (a) { return a + '|' + c.id; };
  if (c && P.tracks.some(function (t) { return t.id === c.tr && t.kind === 'a'; })) return '<button class="phbk" data-a="phDesel" title="選択を解除" aria-label="選択を解除">' + phIc('back') + '</button>' +
    (c.nt ? tool('mdRoll', c.id, 'roll', 'ピアノロール') : '') + tool('atlSplitHead', null, 'split', '分割') + sheetTool('r', 'adj', '調整', 'audRt', 'tr') + tool('dup', null, 'dup', '複製') +
    tool('atlOnClip', on('copy'), 'copy', 'コピー') + tool('atlPaste', null, 'paste', '貼り付け') + tool('atlOnClip', on('delSel'), 'trash', '削除', 'dn');
  /* MIDI トラックを選んでいるとき：クリップがなくても、ここからピアノロールを開ける（なければ作る） */
  var mt = P.tracks.find(function (t) { return t.id === S.mxSel && t.inst; });
  return (mt ? tool('mdTrk', mt.id, 'roll', 'ピアノロール') : '') + sheetTool('l', 'doc', '台本', 'audLt', 'sc') + sheetTool('l', 'audio', '音声', 'audLt', 'au') + sheetTool('r', 'track', 'トラック', 'audRt', 'tr') + sheetTool('r', 'mic', 'テイク', 'audRt', 'tk') +
    sheetTool('mx', 'mixer', 'ミキサー') + sheetTool('r', 'auto', '自動', 'audRt', 'au') + sheetTool('sb', 'range', '選択範囲') + sheetTool('lu', 'meter', '音量の目標');
}
function cutBar() { return sheetTool('l', 'media', '素材', 'ctab', 'media') + sheetTool('l', 'board', '絵コンテ', 'ctab', 'board') + sheetTool('r', 'info', '情報') + tool('imp', null, 'imp', '読み込み'); }
function mediaBar() {
  var ls = S.mview === 'list';
  return sheetTool('l', 'bin', 'ビン') + sheetTool('r', 'info', '詳細') + tool('mview', ls ? 'thumb' : 'list', ls ? 'board' : 'list', ls ? 'サムネイル' : 'リスト') + tool('mbSites', null, 'web', '素材サイト') + tool('imp', null, 'imp', '読み込み');
}
function exportBar(ps) {
  var L = ps[0].querySelector('.ph .t'), run = ps[ps.length - 1].querySelector('[data-a="xrun"]');
  var ln = L && /チャプター/.test(L.textContent) ? 'チャプター' : 'プリセット';
  return sheetTool('l', 'list', ln) + sheetTool('r', 'adj', '設定') + tool('qadd', null, 'queue', 'キューに追加') + tool('xrun', null, 'out', run ? run.textContent.trim() : '書き出し', 'go');
}
/* ピアノロールの道具（pianoRoll.ts） */
function rollBar() {
  var k = rollTool(), t = function (v, i, n) { return tool('prTool', v, i, n, k === v ? 'on' : ''); };
  return '<button class="phbk" data-a="prClose" title="タイムラインに戻る" aria-label="タイムラインに戻る">' + phIc('back') + '</button>' + t('sel', 'hand', '選択') + t('pen', 'pen', '鉛筆') + t('rng', 'marq', '範囲選択') +
    tool('undo', null, 'undo', '元に戻す') + tool('redo', null, 'redo', 'やり直し') + tool('prDel', null, 'trash', '削除', 'dn') + tool('prDup', null, 'dup', '複製') + tool('prCopy', null, 'copy', 'コピー') + tool('prPaste', null, 'paste', '貼り付け') +
    tool('prQuant', null, 'quant', 'クオンタイズ') + tool('prAll', null, 'all', 'すべて選択');
}
var BAR = { edit: editBar, fx: fxBar, audio: audioBar, cut: cutBar, media: mediaBar, export: exportBar };

var TBX = { p: '', x: 0 };
/* まん中を出し、左右のパネルと、まん中から移した部品（ミキサーなど）をシートで出す */
function barLayout(pg, ps) {
  var by = function (k) { return ps.filter(function (e) { return e.classList.contains(k); })[0]; }, l = by('l'), c = by('pc'), r = by('r'), sh = S.phSheet;
  pg.classList.add('ph-bar'); pg.classList.add('ph-' + S.page);
  [l, r].forEach(function (e) { if (e) e.classList.add('ph-off'); });
  if (S.page === 'audio') audioTop(l, c);
  /* ピアノロール：タイムラインの代わりに、再生の列より下をぜんぶ使う */
  var rl = sh === 'roll' && S.page === 'audio' && c.querySelector('.atl-roll'); if (rl) pg.classList.add('ph-roll');
  if (S.page === 'edit' || S.page === 'fx') playRow(c);
  var tb = document.createElement('div'); tb.id = 'phtb'; tb.setAttribute('role', 'toolbar'); tb.setAttribute('aria-label', 'ツール');
  tb.innerHTML = rl ? rollBar() : BAR[S.page](ps);
  pg.appendChild(tb);
  /* 描き直しても、道具バーの横の位置を保つ。選んでいる道具が隠れていれば見えるところまで送る */
  if (TBX.p !== S.page) { TBX.p = S.page; TBX.x = 0; }
  /* 道具の先頭が変わったら（クリップやトラックを選んだときなど）、先頭から見せる */
  var f1 = tb.querySelector('button'), hk = f1 ? f1.dataset.a : ''; if (TBX.h !== hk) { TBX.h = hk; TBX.x = 0; }
  tb.scrollLeft = TBX.x;
  var on = tb.querySelector('.pht.on');
  if (on) { if (on.offsetLeft + on.offsetWidth > tb.scrollLeft + tb.clientWidth) tb.scrollLeft = on.offsetLeft + on.offsetWidth - tb.clientWidth + 24; else if (on.offsetLeft < tb.scrollLeft) tb.scrollLeft = on.offsetLeft - 24; }
  tb.addEventListener('scroll', function () { TBX.x = tb.scrollLeft; });
  var open = sh === 'l' ? l : sh === 'r' ? r : null, X = { mx: '.atl-mx', sb: '.atl-sb', lu: '.abar' };
  if (!open && S.page === 'audio' && X[sh]) { var part = c.querySelector(X[sh]); if (part) { open = document.createElement('div'); open.className = 'pn ph-x'; open.appendChild(part); pg.appendChild(open); } }
  if (rl) return;
  if (!open) { S.phSheet = null; return; }
  open.classList.remove('ph-off'); open.classList.add('ph-sheet');
  var cur = tb.querySelector('.pht.on[data-a="phOpen"],.pht.on[data-a="phTool"]'), hd = document.createElement('div'); hd.className = 'phsh';
  hd.innerHTML = '<span class="grab" aria-hidden="true"></span><b>' + (S.page === 'edit' && sh === 'l' ? { text: 'テロップ', shape: '図形', three: '3D', trans: 'トランジション' }[S.etab] || '素材' : cur ? cur.textContent : '調整') + '</b>' + ib('phSheet', '', 'close', '閉じる');
  open.insertBefore(hd, open.firstChild);
  /* 何も選んでいないときの詳細・情報 */
  if (sh === 'r' && (S.page === 'media' || S.page === 'cut') && !(open.querySelector('.scroll') || { children: [] }).children.length) hd.insertAdjacentHTML('afterend', '<div class="mu" style="padding:14px 16px">素材を選んでください</div>');
  pg.classList.add('ph-open');
  sheetFit(pg, open);
}
/* シートの大きさ：はじめは、再生の列（なければ映像）のすぐ下から道具バーの上まで。つまみで変えた高さは S.phH に覚えて、ほかのシートでも使う。
   はじめより高くするときは、そのぶん映像を縮めて見えるままにする（映像の高さが MONMIN になったら、そこから先は上に重なる） */
var MONMIN = 96, SHMIN = 120;
function sheetFit(pg, el) {
  pg = pg || document.getElementById('page'); el = el || pg && pg.querySelector('.ph-sheet'); if (!el) return;
  /* 横の画面：映像は左にあるので、右の場所をぜんぶ使う（高さは変えない） */
  if (PHONE === 'l') { var H0 = pg.querySelector('#phtb').getBoundingClientRect().top - pg.getBoundingClientRect().top; el.style.top = '0'; el.style.bottom = pg.querySelector('#phtb').getBoundingClientRect().height + 'px'; el.style.height = 'auto'; return { h: H0, h0: H0, max: H0 }; }
  var c = pg.querySelector('.pc'), mon = S.page === 'media' ? null : c.querySelector(':scope>.mon,:scope>[data-pvh="editP"]>.mon');
  if (mon) mon.style.removeProperty('height');
  var b = pg.getBoundingClientRect(), tb = pg.querySelector('#phtb').getBoundingClientRect(),
    a = c.querySelector(S.page === 'audio' ? '.atl-tb' : '.tp') || (S.page === 'cut' ? c.querySelector('.mon') : null), H = tb.top - b.top;
  var y0 = Math.max(0, Math.min(a ? a.getBoundingClientRect().bottom - b.top : H * 0.34, H - 170)), h = S.phH ? Math.max(SHMIN, Math.min(H - 6, S.phH)) : H - y0, y = H - h;
  if (mon && y < y0) { var mh = mon.getBoundingClientRect().height; mon.style.setProperty('height', Math.max(Math.min(mh, MONMIN), mh - (y0 - y)) + 'px', 'important'); }
  el.style.top = y + 'px'; el.style.bottom = (b.bottom - tb.top) + 'px'; el.style.height = 'auto';
  return { h: h, h0: H - y0, max: H - 6 };
}
addEventListener('resize', function () { if (PHONE) sheetFit(); });

/* 編集・エフェクト：再生の列を、時刻・前の編集点・再生・次の編集点・元に戻す・やり直し（編集では全画面も）だけにする。
   スナップ・トラックの追加・シーケンスは、タイムラインの下の列（拡大率の左）に移す。画質は ☰ にある */
function playRow(c) {
  var tp = c && c.querySelector('.tp'), end = tp && tp.querySelector('.end'), ft = c && c.querySelector('.tlfoot'); if (!tp) return;
  tp.firstElementChild.classList.add('tpl');
  if (end) end.insertAdjacentHTML('afterbegin', ib('undo', null, 'undo', '元に戻す') + ib('redo', null, 'redo', 'やり直し'));
  if (ft) { var sp = document.createElement('span'); sp.className = 'grow'; ft.insertBefore(sp, ft.firstChild);
    [].slice.call(tp.querySelectorAll('.tpl>button')).forEach(function (b) { ft.insertBefore(b, sp); }); }
}
/* オーディオ：左のパネルにある小さい映像を、まん中のいちばん上に出す（映像を使わない録音では出さない） */
function audioTop(l, c) {
  var m = l && l.querySelector('.amini'); if (!m) return;
  if (m.querySelector('canvas')) c.insertBefore(m, c.firstChild); else m.remove();
}

/* シートのつまみ（見出し）：引いたところで高さが止まる。下まで引くと閉じ、軽く押すと、はじめの高さといちばん上を切り替える */
addEventListener('pointerdown', function (e) {
  var hd = PHONE && e.target.closest && e.target.closest('.phsh'); if (!hd || e.target.closest('button')) return;
  var f = sheetFit(); if (!f) return;
  var el = hd.parentNode, y0 = e.clientY, was = S.phH, want = f.h, moved = false, raf = 0;
  var paint = function () { raf = 0; S.phH = want; sheetFit(); redrawProg(); };
  var mv = function (ev) { if (ev.pointerId !== e.pointerId) return;
    if (!moved && Math.abs(ev.clientY - y0) < 5) return; moved = true; el.classList.add('ph-drag');
    if (PHONE === 'l') { want = f.h - (ev.clientY - y0) * 2; return; }
    want = Math.min(f.max, f.h - (ev.clientY - y0)); if (!raf) raf = requestAnimationFrame(paint); };
  var up = function (ev) { if (ev.pointerId !== e.pointerId) return;
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    if (raf) cancelAnimationFrame(raf); el.classList.remove('ph-drag');
    if (ev.type === 'pointercancel') S.phH = was;
    else if (moved && want < SHMIN - 20) { S.phH = was; S.phSheet = null; }
    else if (PHONE === 'l') S.phH = was;
    else if (moved) S.phH = Math.abs(want - f.h0) < 12 ? null : Math.max(SHMIN, want);
    else S.phH = f.h > f.h0 + 12 ? null : f.max;
    draw(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
});

/* ☰ を押したとき、メニューがもう開いていたか（押した時点でメニューは閉じるので、押す前に覚えておく） */
var WAS = false;
export function phMenuWas() { var w = WAS; WAS = false; return w; }
addEventListener('pointerdown', function (e) {
  var d = document.getElementById('dd');
  WAS = !!(e.target.closest && e.target.closest('[data-a="phMenu"]') && d && !d.hidden && d.classList.contains('phm'));
}, true);
