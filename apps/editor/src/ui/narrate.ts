// @ts-nocheck
/* ================================================================
   台本を見ながら、ナレーションを 1 行ずつ続けて録る画面（計算は core/narrate.ts、録音は recorder.ts）
   - 録り終えると「ナレーション」のトラックの、台本の時間の位置に置く。時間が未入力の行は、前の行のすぐあと
   - 録り直すと、その行の前のクリップを置き換える（テイクは残る）
   ================================================================ */
import { C, M, P, T, cEnd } from './project';
import { S } from './state';
import { A, btn, h, ic } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { draw } from './render';
import { nums } from './scriptLink';
import { lockHere } from './seqLock';
import { RC, loadDevices, lvPct, playTake, recStart, recStop, rowTakes } from './recorder';
import { narAt, narRows } from '../core/narrate';

var N = null; /* { L, i, all, auto, tm, saving } */
/** その行のナレーションのクリップ */
export function narClip(rid) { return P.clips.filter(function (c) { var m = c.type === 'media' && M(c.m); return m && m.k === 'テイク' && m.take && m.take.row === rid; })[0] || null; }
function sorted() {
  var sc = {}; (P.script.scenes || []).slice().sort(function (a, b) { return a.order - b.order; }).forEach(function (s, i) { sc[s.id] = i; });
  return P.script.rows.slice().sort(function (a, b) { return (sc[a.sceneId] || 0) - (sc[b.sceneId] || 0) || a.order - b.order; });
}
function build() { N.L = narRows(sorted(), function (r) { return N.all ? r.type !== 'テロップ' : r.type === 'ナレーション'; }); if (N.i >= N.L.length) N.i = Math.max(0, N.L.length - 1); }
export function openNar() {
  if (!P.script) return toast('先に台本を読み込んでください');
  if (RC.on || RC.count) return; if (lockHere()) return toast('ロックされたシーケンスには配置できません');
  N = { L: [], i: 0, all: false, auto: true, saving: false }; build(); if (!N.L.length) { N.all = true; build(); }
  if (!N.L.length) { N = null; return toast('本文のある行がありません'); }
  var k = N.L.findIndex(function (r) { return r.id === S.recRow; }); if (k < 0) k = N.L.findIndex(function (r) { return !narClip(r.id); }); N.i = Math.max(0, k);
  LAST = 'p'; loadDevices(); show(); N.tm = setInterval(tick, 80); document.addEventListener('keydown', onKey, true);
}
function open() { var d = document.getElementById('dlg'); return !d.hidden && !!d.querySelector('[data-nar]'); }
function end() { if (!N) return; clearInterval(N.tm); document.removeEventListener('keydown', onKey, true); if (RC.nar && (RC.on || RC.count)) recStop(); N = null; }
var busy = function () { return RC.on || RC.count || N.saving; };
function sec(n) { return (Math.round(n * 10) / 10).toFixed(1); }
function clock(t) { return Math.floor(t / 60) + ':' + ('0' + Math.floor(t % 60)).slice(-2); }
function show() {
  var r = N.L[N.i], nx = N.L[N.i + 1], nn = nums(), c = narClip(r.id), m = c && M(c.m), pl = m && RC.playId === m.id, done = N.L.filter(function (x) { return narClip(x.id); }).length, d = document.getElementById('dlg'), b = busy(), dis = function (x) { return x ? ' dis' : ''; };
  var len = c ? cEnd(c) - c.start : 0, df = c ? len - r.len : 0;
  d.innerHTML = '<div class="dlg nar" data-nar role="dialog" aria-modal="true" aria-labelledby="dlgT" style="width:760px;max-width:calc(100vw - 24px)">' +
    '<div class="row" style="gap:12px;margin-bottom:12px"><h2 id="dlgT" style="margin:0">ナレーションを録音</h2><span class="mu">' + (N.i + 1) + ' / ' + N.L.length + '　録音済み ' + done + '</span><span class="grow"></span><button class="ib" aria-label="閉じる" title="閉じる"' + A('dlgNo') + '>' + ic('close', 14) + '</button></div>' +
    '<div class="row mu" style="gap:14px;flex-wrap:wrap"><b data-noi18n>' + h(nn[r.id] || '') + '</b><span>' + (r.at === null ? '時間は未入力' : '台本の時間 ' + clock(r.at)) + '</span><span>' + (r.hard ? '次の行まで ' : '目安 ') + sec(r.len) + ' 秒</span></div>' +
    '<div class="nar-t" data-noi18n>' + h(r.text) + '</div>' +
    '<div class="nar-b"><i data-narp></i></div><div class="row" style="gap:12px;min-height:30px"><b class="nar-c" data-narc role="status"></b><span class="grow"></span><span class="lvl" style="width:140px"><i data-narl></i></span></div>' +
    '<div class="nar-s">' + (c ? '録音済み ' + sec(len) + ' 秒' + (Math.abs(df) >= 0.1 ? '　<span class="' + (df > 0.3 && r.hard ? 't-er' : 'mu') + '">' + (r.hard ? '次の行までの時間' : '目安') + 'より ' + sec(Math.abs(df)) + ' 秒' + (df > 0 ? '長い' : '短い') + '</span>' : '') + (rowTakes(r.id).length > 1 ? '<span class="mu">　テイク ' + rowTakes(r.id).length + ' 件</span>' : '') : '<span class="mu">まだ録音していません</span>') + '</div>' +
    '<div class="row nar-k" style="gap:8px;justify-content:center;flex-wrap:wrap">' +
    '<button class="b' + dis(b || !N.i) + '"' + A('narGo', '-1') + ' aria-label="前の行" title="前の行（←）">' + ic('chevL', 16) + '</button>' +
    '<button class="b' + dis(b || !m) + '"' + A('narPlay') + ' aria-label="' + (pl ? '止める' : '試聴') + '" title="' + (pl ? '止める' : '試聴') + '（P）">' + ic(pl ? 'stop' : 'play', 14) + '</button>' +
    '<button class="b pri nar-r' + dis(N.saving) + '"' + A('narRec') + '>' + (RC.on || RC.count ? '停止' : c ? '録り直す' : '録音') + '</button>' +
    '<button class="b' + dis(b || !nx) + '"' + A('narGo', '1') + ' aria-label="次の行" title="次の行（→）">' + ic('chevR', 16) + '</button></div>' +
    '<div class="nar-n mu"><span>次：</span><span data-noi18n>' + (nx ? h(nx.text) : 'なし') + '</span></div>' +
    '<div class="row mu" style="gap:18px;flex-wrap:wrap;margin-top:12px"><label class="row" style="gap:8px"><input type="checkbox" data-narauto' + (N.auto ? ' checked' : '') + '>録音後に次の行へ進む</label><label class="row" style="gap:8px"><input type="checkbox" data-narall' + (N.all ? ' checked' : '') + (b ? ' disabled' : '') + '>ナレーション以外の行も表示</label><label class="row" style="gap:8px"><input type="checkbox" data-narcnt' + (S.countin ? ' checked' : '') + (b ? ' disabled' : '') + '>カウントイン</label><span class="grow"></span><span class="kbh">Space：録音・停止</span></div></div>';
  d.hidden = false; tick();
  d.querySelector('[data-narauto]').onchange = function (e) { N.auto = e.target.checked; };
  d.querySelector('[data-narcnt]').onchange = function (e) { S.countin = e.target.checked; };
  d.querySelector('[data-narall]').onchange = function (e) { var id = N.L[N.i].id; N.all = e.target.checked; build(); if (!N.L.length) { toast('種別が「ナレーション」の行がありません'); N.all = true; build(); } var k = N.L.findIndex(function (x) { return x.id === id; }); if (k >= 0) N.i = k; show(); };
  var f = d.querySelector('.nar-r'); if (f) f.focus({ preventScroll: true });
}
var LAST = '';
function tick() {
  if (!N) return; if (!open()) return end();
  var st = RC.count ? 'c' + RC.count : RC.on ? 'on' : N.saving ? 's' : 'p' + (RC.playId || ''); if (st !== LAST) { LAST = st; return show(); }
  var r = N.L[N.i], q = function (s) { return document.querySelector('#dlg [' + s + ']'); }, p = q('data-narp'), c = q('data-narc'), l = q('data-narl'); if (!p) return;
  var t = RC.on ? RC.t : 0, left = r.len - t;
  p.style.width = Math.min(100, t / r.len * 100) + '%'; p.className = RC.on && left < 0 ? 'ov' : '';
  c.className = 'nar-c' + (RC.count || RC.on ? ' on' : '');
  c.textContent = RC.count ? String(RC.count) : RC.on ? '● ' + sec(t) + ' 秒　' + (left >= 0 ? '残り ' + sec(left) + ' 秒' : sec(-left) + ' 秒超過') : N.saving ? '保存しています…' : '';
  l.style.width = (RC.on ? lvPct(Math.max(RC.lv[0], RC.lv[1])) : 0) + '%';
}
function rec() {
  if (!N || N.saving) return;
  if (RC.on || RC.count) { if (RC.on) N.saving = true; return recStop(); }
  var n = N, r = N.L[N.i], old = narClip(r.id);
  S.recRow = r.id;
  /* 録り直しは、手で動かしたクリップの位置を守る */
  var at = old ? old.start : narAt(N.L, N.i, function (id) { var c = narClip(id); return c ? cEnd(c) : null; });
  recStart(null, { row: r.id, at: at, old: old && old.id, len: r.len, done: function (ok) {
    if (N !== n) return; n.saving = false; if (ok && n.auto && n.i < n.L.length - 1) n.i++; if (open()) show();
  } });
}
function go(d) { if (!N || busy()) return; var k = N.i + +d; if (k < 0 || k >= N.L.length) return; playTake(null); N.i = k; show(); }
function play() { if (!N || busy()) return; var c = narClip(N.L[N.i].id); if (c) { playTake(c.m); show(); } }
function onKey(e) {
  if (!N || !open() || e.isComposing) return;
  var k = e.key, f = k === ' ' ? rec : k === 'ArrowLeft' ? function () { go(-1); } : k === 'ArrowRight' ? function () { go(1); } : (k === 'p' || k === 'P') && !e.ctrlKey && !e.metaKey ? play : null;
  if (k === ' ' && e.target && e.target.type === 'checkbox') return;
  if (!f) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) f();
}
export function init() { ACT.narOpen = openNar; ACT.narRec = rec; ACT.narGo = go; ACT.narPlay = play; }
