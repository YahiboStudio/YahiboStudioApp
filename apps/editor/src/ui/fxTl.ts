// @ts-nocheck
/* ================================================================
   エフェクトページの配置（パソコン・タブレット）：全幅のタイムラインに、項目の値とキーフレームの行を組み込む。
   - 上：ツールバー。中：エフェクト一覧・プレビュー・エフェクトコントロール。下：タイムライン
   - タイムラインの行は、いつものトラック。▶ で、その行のクリップの項目を開く（クリップの操作は編集ページと同じ）
   - グラフ：右側のクリップの所を、選んだ項目のグラフに入れ替える（graphEd.ts）
   スマホと「以前の配置」（S.fxWs が old）では使わない
   ================================================================ */
import { S } from './state';
import { C, P, T, cEnd } from './project';
import { A, h, ic, tc, TRI } from './util';
import { EYE, LOCK, drawTL, kfDia, numRow, propPct, propTxt, propVal, PROPS, tbtn, tlFoot, tlPanel } from './pages/edit';
import { curProp, fxClip, fxUnits, graphRows, KF_LABEL, KF_ICONS, kfPropsOf, kfRows, kfTitleTools, keyOn, laneRows, fxAll } from './pages/fx';
import { gfMode, graphHtml } from './graphEd';
import { isPk } from '../core/pose3';
import { hostById } from './deco';
import { linkBits, liveExpr, paPick } from './exprEd';
import { nameOf } from './link';
import { BLEND_MODES } from '../core/blend';
import { groupTimes, isGroup } from '../core/boneKf';
import { kfIndex, kfList, srcTime } from '../core/keyframes';
import { is3d, isAux } from '../core/scene3';
import { draw } from './render';
import { setProg } from './engine';
import { pw, splitter } from './panels';
import { ACT } from './actions';
import { openCx } from './menus';
import { seqBtn } from './seqs';
import { keyOf } from './keys';
import { SHAPES } from './shapes';

export function fxNew() { return S.page === 'fx' && S.fxWs !== 'old' && !document.documentElement.classList.contains('phone'); }
var touchy = function () { return document.documentElement.classList.contains('touch'); };
/** 行の高さ：トラック・項目 */
export function trH() { return touchy() ? 36 : 28; }
export function rowH() { return touchy() ? 34 : 24; }
/* 見出しの幅は、上のエフェクト一覧の幅と同じ（境目のドラッグで、両方がそろって変わる） */
/** 列：m 合成モード、p 親。画面が狭いときは、初めは出さない */
function cols() { var c = S.fxCols || {}, w = innerWidth; return { m: c.m == null ? w >= 1360 : c.m, p: c.p == null ? w >= 1200 : c.p }; }
export function headW() { var c = cols(), w = pw('fxH') || 290 + (c.m ? 92 : 0) + (c.p ? 136 : 0); return Math.min(w, Math.round(innerWidth * 0.55)); }

/* ---------- 行に出すクリップ・開いている行 ---------- */
/** トラックの行に出すクリップ：選んでいるもの → 再生ヘッドの位置 → いちばん近いもの */
export function repClip(tr) {
  var c = fxClip(); if (c && c.tr === tr.id) return c; var t = S.t.edit, b = null, bd = 1e12;
  P.clips.forEach(function (x) { if (x.tr !== tr.id || x.type === 'trans') return; var d = t < x.start ? x.start - t : t >= cEnd(x) ? t - cEnd(x) + 1e-6 : 0; if (d < bd) { bd = d; b = x; } }); return b;
}
function isOpen(tr, c) { if (!c) return false; if (S.fxTq) return rowsOf(c).length > 0; if (S.fxSolo) return S.sel.indexOf(c.id) >= 0 || c === fxClip(); var o = S.fxOpen || {}; return o[tr.id] != null ? !!o[tr.id] : c === fxClip(); }
var SOLO = { pos: ['x', 'y', 'z', 'cx', 'cy', 'cz'], scl: ['scale', 'rsW', 'rsH'], rot: ['rx', 'ry', 'rot'], op: ['op'] };
function rowsOf(c) {
  var R = kfRows(c), q = String(S.fxTq || '').trim().toLowerCase(), s = S.fxSolo && SOLO[S.fxSolo];
  if (s) return kfPropsOf(c).filter(function (p) { return s.indexOf(p) >= 0; }).map(function (p) { return { p: p }; });
  if (q) { if (nameOf(c).toLowerCase().indexOf(q) >= 0) return []; return kfPropsOf(c).filter(function (p) { return String(KF_LABEL[p] || p).toLowerCase().indexOf(q) >= 0; }).map(function (p) { return { p: p }; }); }
  return R;
}
var hOf = function (r) { return r.head ? rowH() : (S.kfH && S.kfH[r.p]) || rowH(); };

/* ---------- 左：見出しの列 ---------- */
export function corner() {
  var c = cols(), t = function (l, k) { return '<span class="c-' + k + '">' + l + '</span>'; };
  return '<div class="corner fxcols">' + t('', 'sw') + t('#', 'no') + t('クリップ名', 'nm') + t('fx', 'fx') + (c.m ? t('モード', 'm') : '') + (c.p ? t('親とリンク', 'p') : '') + '<button class="ib" aria-label="表示する列" title="表示する列"' + A('fxColMenu') + '>▾</button></div>';
}
function fxBtn(c) {
  var U = c ? fxUnits(c) : []; if (!U.length) return '<span class="fxsw no" aria-hidden="true">fx</span>'; var on = U.some(function (u) { return keyOn(c, u); }), l = on ? 'エフェクトをすべて無効にする' : 'エフェクトをすべて有効にする';
  return '<button class="fxsw" aria-pressed="' + on + '" aria-label="' + l + '" title="' + l + '"' + A('fxAll', c.id) + '>fx</button>';
}
/** トラックの見出しの中身 */
export function headRow(tr, cube) {
  var v = tr.kind === 'v', c = v ? repClip(tr) : null, k = cols(), op = isOpen(tr, c), any = c && kfPropsOf(c).length;
  return '<span class="c-sw">' + (v ? tbtn('thide', tr.id, tr.hide, tr.hide ? '表示する' : '隠す', EYE, 'eye') : tbtn('tmute', tr.id, tr.mute, 'ミュート', 'M', 'm') + tbtn('tsolo', tr.id, tr.solo, 'ソロ', 'S', 's')) + tbtn('tlock', tr.id, tr.lock, tr.lock ? 'ロックを解除' : 'ロック', LOCK, 'l') +
    (any ? '<button class="fxtw" aria-expanded="' + op + '" aria-label="' + tr.id + ' の項目を' + (op ? '閉じる' : '開く') + '" title="項目を' + (op ? '閉じる' : '開く') + '"' + A('fxOpen', tr.id) + '>' + (op ? TRI.d : TRI.rr) + '</button>' : '<span class="fxtw"></span>') + '</span><b class="c-no">' + tr.id + '</b><span class="nm c-nm' + (c ? '' : ' mu') + '" title="' + h(c ? nameOf(c) : tr.name || '') + '">' + h(c ? nameOf(c) : tr.name || '') + '</span>' +
    '<span class="c-fx">' + (v ? fxBtn(c) + cube : '') + '</span>' +
    (k.m ? '<span class="c-m">' + (c && (c.type === 'media' || c.type === 'title') ? '<select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="bm" aria-label="合成モード">' + BLEND_MODES.map(function (x) { return '<option value="' + x[0] + '"' + ((c.bm || 'normal') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>' : '') + '</span>' : '') +
    (k.p ? '<span class="c-p">' + (c ? paPick(c) : '') + '</span>' : '');
}
/* 項目 1 行：◀ ◇ ▶・連動・名前・値 */
function propHead(c, r, y, hh) {
  var p = r.p, on = c === fxClip() && p === curProp(c), grp = isGroup(p), pk = isPk(p), i = p.indexOf('/'), host = i > 0 ? hostById(c.id + '::' + p.slice(0, i)) : c, key = i > 0 ? p.slice(i + 1) : p, L = grp ? groupTimes(c, p) : (kfList(c, p) || []).map(function (k) { return k.t; }), now = srcTime(c, S.t.edit);
  var nav = function (d) { var ok = L.some(function (t) { return d < 0 ? t < now - 0.004 : t > now + 0.004; }); return '<button class="fxnv" aria-label="' + (d < 0 ? '前' : '次') + 'のキーフレーム"' + A('fxNav', c.id + '|' + p + '|' + d) + (ok ? '' : ' disabled') + '>' + (d < 0 ? TRI.l : TRI.r) + '</button>'; };
  var body = !grp && !pk && host && PROPS[key] ? numRow(KF_LABEL[p] || p, host, key).replace(/<button class="xpl[\s\S]*$/, '') :
    '<div class="pr">' + '<button class="kf' + (L.length ? ' has' : '') + '" aria-label="キーフレームを追加／削除"' + A('kfTog', c.id + '|' + p) + '>' + kfDia(L.some(function (t) { return Math.abs(t - now) < 0.02; }), L.length) + '</button><span class="t2"' + (pk ? ' style="padding-left:14px"' : '') + '>' + (grp && p !== '#' ? '<span class="kfgt" role="button" tabindex="0"' + A('kfGrp', p) + '>' + ((S.kfG || {})[p] ? TRI.d : TRI.rr) + '</span>' : '') + h(KF_LABEL[p] || p) + '</span></div>';
  return '<div class="fxpr' + (on ? ' on' : '') + '" data-kfc="' + c.id + '" style="top:' + y + 'px;height:' + hh + 'px"' + A('kfProp', p) + '>' + (L.length ? nav(-1) : '<span class="fxnv"></span>') + body + (L.length ? nav(1) : '<span class="fxnv"></span>') +
    (L.length && !grp ? '<button class="fxgb" aria-pressed="' + !!(gfMode() && ((S.gfOn || {})[p] || on)) + '" aria-label="グラフに表示" title="グラフに表示"' + A('fxGraph', c.id + '|' + p) + '>' + KF_ICONS.gv + '</button>' : '') + '<div class="kfrs" data-kfrs="' + h(p) + '" title="ドラッグで高さを変える"></div></div>';
}
function groupHead(c, r, y, hh) { var op = !r.shut; return '<div class="fxpr fxgh" data-kfc="' + c.id + '" role="button" tabindex="0" aria-expanded="' + op + '" style="top:' + y + 'px;height:' + hh + 'px"' + A('kfFold', r.g) + '>' + (op ? TRI.d : TRI.rr) + '<span>' + h(r.name) + '</span></div>'; }

/** トラックの行の下に足す、項目の行。{ hd 見出し, ln キーフレーム, h 高さ } */
export function expand(tr, y, pps, W) {
  var c = tr.kind === 'v' ? repClip(tr) : null; if (!isOpen(tr, c)) return null; var R = rowsOf(c), hd = '', y1 = y; if (!R.length) return null;
  R.forEach(function (r) { var q = hOf(r); hd += r.head ? groupHead(c, r, y1, q) : propHead(c, r, y1, q); y1 += q; });
  return { hd: hd, ln: lanes(c, y, pps, W), h: y1 - y };
}
/* キーフレームの並ぶ所。横はタイムラインと同じ（0 秒から）。線は、見えている範囲の前後だけを描く */
function lanes(c, y, pps, W) {
  var R = rowsOf(c), b = document.querySelector('[data-tlwrap] [data-body]'), bw = b ? b.clientWidth : 900, sx = b ? b.scrollLeft : S.tlx || 0, H = R.reduce(function (a, r) { return a + hOf(r); }, 0), x0 = Math.max(0, sx - bw), x1 = Math.min(W, sx + 2 * bw);
  var o = laneRows(c, R, { a: 0, len: W / pps, y: 0, hOf: hOf, sa: Math.max(c.start, x0 / pps), sb: Math.min(cEnd(c), x1 / pps), sm: true });
  return '<div class="tl fxln" data-fxtl data-kfc="' + c.id + '" data-y="' + y + '" data-x0="' + x0 + '" data-x1="' + x1 + '" data-pps="' + pps + '" data-w="' + W + '" data-s="0" data-e="' + W / pps + '" style="top:' + y + 'px;width:' + W + 'px;height:' + H + 'px"><div class="ar" data-fxar>' + o.ar + '</div></div>';
}
export function relane(el, c) { var d = el.dataset; el.outerHTML = d.gfo != null ? graphOver(c) : lanes(c, +d.y, +d.pps, +d.w); }

/* ---------- グラフ（右側を入れ替える） ---------- */
export function graphOver(c) {
  if (!gfMode()) return ''; c = c || fxClip(); var b = document.querySelector('[data-tlwrap] [data-body]'), pps = S.pps || 10, w = b ? b.clientWidth : 700, H = b ? b.clientHeight : 240, a = (b ? b.scrollLeft : S.tlx || 0) / pps, len = Math.max(0.01, w / pps), x = (S.t.edit - a) / len * 100, hide = x < 0 || x > 100 ? ';display:none' : '', e = a + len;
  if (!c || !kfPropsOf(c).length) return '<div class="tl gfov"><span class="mu" style="position:absolute;left:16px;top:14px">グラフを表示するクリップを選択してください</span></div>';
  var g = graphHtml(c, graphRows(c), { a: a, len: len, oy: 0, h: H });
  return '<div class="tl gfov" data-fxtl data-gfo data-kfc="' + c.id + '" data-s="' + a + '" data-e="' + e + '"><div class="ar" data-fxar><div class="gfin">' + g.ar + '</div><div class="phl" data-fxhead data-a="' + a + '" data-b="' + e + '" style="left:' + x + '%' + hide + '"></div></div></div>';
}
/* 横に動かしたとき：グラフは描き直し、キーフレームの線は描いた範囲を出そうなときだけ描き直す */
var SQ = 0;
export function fxScrolled() {
  if (SQ || !fxNew()) return; SQ = requestAnimationFrame(function () {
    SQ = 0; var b = document.querySelector('[data-tlwrap] [data-body]'); if (!b) return; var g = document.querySelector('.gfov'); if (g) g.outerHTML = graphOver(fxClip());
    document.querySelectorAll('.fxln').forEach(function (el) { var d = el.dataset, c = C(d.kfc); if (c && (b.scrollLeft < +d.x0 || b.scrollLeft + b.clientWidth > +d.x1) && !document.body.classList.contains('nosel')) relane(el, c); });
  });
}

/* ---------- 上のツールバー ---------- */
function tool(k, lb, key) { var on = S.tool === k; return '<button class="ib fxtb' + (on ? ' on' : '') + '" aria-pressed="' + on + '" aria-label="' + lb + '" title="' + lb + (key ? '（' + key + ' キー）' : '') + '"' + A('tool', k) + '>' + ic(k, 16) + '</button>'; }
var SQR = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="6" width="16" height="12"/></svg>', PEN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l3-9 7-6 5 5-6 7zM4 20l6-6"/><circle cx="11" cy="13" r="1.4"/></svg>', CAMI = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="12" height="10"/><path d="M15 11l6-3v8l-6-3z"/></svg>';
function toolbar(bar) {
  var b = function (svg, lb, act, v) { return '<button class="ib fxtb" aria-label="' + lb + '" title="' + lb + '"' + A(act, v) + '>' + svg + '</button>'; };
  return '<div class="fxtools" role="toolbar" aria-label="ツール">' + tool('select', '選択ツール', keyOf('tSel')) + tool('hand', 'ハンドツール', keyOf('tHand')) + tool('split', '分割ツール', keyOf('tSplit')) + '<span class="vsep"></span>' + b(SQR, '図形を追加', 'fxShape') + b(PEN, 'ペンで図形を描く', 'spPen') + tool('text', 'テキスト', '') + (bar ? '' : b(CAMI, '3D カメラを追加', 'shapeAdd', 'cam3')) + '<span class="vsep"></span>' + b(ic('trash', 16), '選択したクリップを削除', 'tool', 'trash') + (bar ? '<span class="vsep"></span>' + bar : '') +
    '<span class="grow"></span><label class="row fxws"><span>ワークスペース</span><select class="inp" data-in="fxWs" aria-label="ワークスペース"><option value="new" selected>標準</option><option value="old">以前の配置</option></select></label></div>';
}
/* タイムラインの上の帯 */
function tlBar(c) {
  return '<div class="fxbar"><span class="tc fxbig" data-time="edit">' + tc(S.t.edit) + '</span>' + seqBtn() + '<input class="inp" type="search" data-in="fxTq" value="' + h(S.fxTq || '') + '" placeholder="項目を検索" aria-label="項目を検索">' +
    '<button class="ib tlib' + (S.snap ? ' on' : '') + '" aria-pressed="' + S.snap + '"' + A('snapT') + ' title="スナップ（N キー）" aria-label="スナップ">' + ic('magnet', 16) + '</button><button class="ib tlib" aria-label="トラックを追加" title="トラックを追加"' + A('addTrk') + '>' + ic('addTrk', 16) + '</button><span class="vsep"></span>' +
    '<button class="ib kfvw" aria-label="イージング" title="イージング：リニア・停止・番号（1〜41）・ベジェから選択"' + A('ezOpen') + '>' + KF_ICONS.ez + '</button><button class="ib kfvw" aria-label="イージーイーズ" title="イージーイーズ（F9）"' + A('ezEasy', 'both') + '>' + KF_ICONS.ee + '</button><span class="grow"></span>' + kfTitleTools(c, true) + '</div>';
}
/** エフェクトコントロールを、画面のいちばん下まで伸ばす・元に戻すボタン */
export function tallBtn() {
  var on = !!S.fxTall, l = on ? 'エフェクトコントロールを元の高さに戻す' : 'エフェクトコントロールを下まで広げる';
  return '<button class="ib" aria-pressed="' + on + '" aria-label="' + l + '" title="' + l + '"' + A('fxTall') + '><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="' + (on ? 'M5 4h14M12 20V8M7 13l5-5 5 5' : 'M5 20h14M12 4v12M7 11l5 5 5-5') + '"/></svg></button>';
}
export function layout(c, q) {
  var tall = !!S.fxTall;
  return '<div class="fxw" style="--fxh:' + headW() + 'px">' + toolbar(q.bar) + '<div class="fxmain"><div class="fxcol"><div class="fxtop"><div class="pn l fxlib">' + splitter('fxH', 'l') + q.lib + '</div><div class="pc fxpc">' + q.head + q.mon +
    '<div class="tp"><span class="row tpl"><span class="tc" data-time="edit">' + tc(S.t.edit) + '</span></span>' + q.mid + '<span class="end"></span></div></div>' + (tall ? '' : q.ins) + '</div>' +
    '<div class="fxl">' + tlBar(c) + '<div class="fxlb">' + tlPanel(true) + '</div>' + tlFoot() + '</div></div>' + (tall ? q.ins : '') + '</div></div>';
}

/* ---------- 時刻を動かしたとき：値・◇だけを書き直す ---------- */
export function liveVals() {
  liveExpr();
  document.querySelectorAll('#page .pr [data-hot]').forEach(function (e) {
    var host = hostById(e.dataset.cid), k = e.dataset.k, pr = e.closest('.pr'); if (!host || !PROPS[k] || e.querySelector('input')) return; var v; try { v = propVal(host, k); var lk = linkBits(host, k); if (lk && lk.on) v = +(+lk.v).toFixed(3); } catch (x) { return; }
    if (typeof v !== 'number' || !isFinite(v)) return; var s = propTxt(k, v); if (e.firstChild && e.firstChild.nodeType === 3 && e.firstChild.nodeValue !== String(s)) { e.firstChild.nodeValue = s; e.setAttribute('aria-valuenow', v); var rg = pr.querySelector('input[type=range]'); if (rg) { rg.value = v; rg.style.setProperty('--p', propPct(k, v) + '%'); } }
    var b = pr.querySelector('button.kf.has'); if (!b) return; var j = b.dataset.v.indexOf('|'), c = C(b.dataset.v.slice(0, j)), p = b.dataset.v.slice(j + 1); if (!c) return; var at = isPk(p) || isGroup(p) ? null : kfIndex(c, p, srcTime(c, S.t.edit)) >= 0;
    if (at != null && String(at) !== b.getAttribute('aria-pressed')) { b.setAttribute('aria-pressed', at); b.innerHTML = kfDia(at, true); }
  });
}

/* ---------- 操作 ---------- */
var save = function () { try { localStorage.setItem('matsuko.fxCols', JSON.stringify(S.fxCols || {})); } catch (e) {} };
function onDown(e) {
  var el = e.target.closest && e.target.closest('[data-kfc]'); if (!el || !fxNew()) return; S.fxFoc = 'kf'; var c = C(el.dataset.kfc), f = fxClip();
  /* ほかのクリップの行を押したら、先にそのクリップを選ぶ（続く操作は、選んだクリップに効く） */
  if (c && (!f || f.id !== c.id)) { S.sel = [c.id]; S.fxPick = 1; }
}
/* 選んだだけで終わったとき（値のドラッグなど）も、画面をそろえる */
function onUp() { if (!S.fxPick) return; S.fxPick = 0; setTimeout(function () { if (fxNew() && !document.querySelector('#page [data-hot] input')) draw(); }, 0); }
function solo(k) { if (!fxNew()) return; S.fxSolo = S.fxSolo === k ? null : k; if (S.fxSolo) S.fxTq = ''; draw(); }
export function init() {
  try { S.fxWs = localStorage.getItem('matsuko.fxWs') || 'new'; S.fxCols = JSON.parse(localStorage.getItem('matsuko.fxCols') || '{}') || {}; } catch (e) { S.fxCols = {}; }
  document.addEventListener('pointerdown', onDown, true); document.addEventListener('pointerup', onUp);
  document.addEventListener('wheel', function (e) {
    var g = e.target.closest && e.target.closest('.gfov'); if (!g || e.altKey) return; e.preventDefault(); e.stopPropagation(); var b = document.querySelector('[data-tlwrap] [data-body]'); if (!b) return;
    if (e.ctrlKey || e.metaKey) { var r = b.getBoundingClientRect(), k = r.width / Math.max(1, b.offsetWidth); import('./editOps').then(function (m) { m.zoomTo((S.pps || 10) * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 200), ((e.clientX - r.left) / k + b.scrollLeft) / (S.pps || 10)); }); return; }
    if (e.shiftKey && !e.deltaX) b.scrollLeft += e.deltaY; else { b.scrollLeft += e.deltaX; b.scrollTop += e.deltaY; }
  }, { passive: false, capture: true });
  try { S.fxTall = localStorage.getItem('matsuko.fxTall') === '1'; } catch (e) {}
  Object.assign(ACT, {
    fxTall: function () { S.fxTall = !S.fxTall; try { localStorage.setItem('matsuko.fxTall', S.fxTall ? '1' : '0'); } catch (e) {} draw(); },
    fxOpen: function (id) { var tr = T(id), c = tr && repClip(tr); if (!c) return; var op = isOpen(tr, c), o = {}; P.tracks.forEach(function (t) { var q = t.kind === 'v' && repClip(t); if (q) o[t.id] = S.fxSolo ? false : isOpen(t, q); }); o[id] = S.fxSolo ? true : !op; S.fxSolo = null; S.fxTq = ''; S.fxOpen = o; draw(); },
    fxNav: function (v) { var a = v.split('|'), d = +a.pop(), c = C(a.shift()), p = a.join('|'); if (!c) return; var now = srcTime(c, S.t.edit), L = (isGroup(p) ? groupTimes(c, p) : (kfList(c, p) || []).map(function (k) { return k.t; })).filter(function (t) { return d < 0 ? t < now - 0.004 : t > now + 0.004; }).sort(function (x, y) { return x - y; }); if (!L.length) return; S.kfProp = p; setProg(c.start + (L[d < 0 ? L.length - 1 : 0] - c.in)); draw(); },
    fxGraph: function (v) { var j = v.indexOf('|'), p = v.slice(j + 1); if (gfMode() && curProp(fxClip()) !== p) { ACT.gfShow(p); return; } S.kfProp = p; if (gfMode()) draw(); else ACT.gfMode('v'); },
    fxAll: function (id) { fxAll(id); },
    fxColMenu: function () { var k = cols(), b = document.querySelector('[data-a="fxColMenu"]'), r = b.getBoundingClientRect(); openCx(r.left, r.bottom + 2, [[(k.m ? '✓ ' : '　 ') + '合成モード', 'fxCol@m'], [(k.p ? '✓ ' : '　 ') + '親とリンク', 'fxCol@p']]); },
    fxCol: function (k) { var c = cols(); c[k] = !c[k]; S.fxCols = c; save(); draw(); },
    fxShape: function () { var b = document.querySelector('[data-a="fxShape"]'), r = b.getBoundingClientRect(); openCx(r.left, r.bottom + 2, SHAPES.filter(function (x) { return x[0] !== 'path'; }).slice(0, 10).map(function (x) { return [x[1], 'shapeAdd@' + x[0]]; }).concat(['-', ['線', 'shapeAdd@ln'], ['矢印線', 'shapeAdd@lnA']])); },
    fxPos: function () { solo('pos'); }, fxScl: function () { solo('scl'); }, fxRot: function () { solo('rot'); }, fxOpa: function () { solo('op'); },
  });
}
