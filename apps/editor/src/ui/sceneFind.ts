// @ts-nocheck
/* ================================================================
   台本から素材を探す：台本の行の「映像」「図画・音楽」から必要な素材を取り出し、名前の近い素材を並べる（計算は core/sceneFind.ts）
   - 候補は、プロジェクトの素材と、素材ブラウザの一覧（ダウンロード・クラウド・チーム）。一覧に読み込み済みの名前だけで探し、通信は増やさない
   - 「配置」で読み込んでタイムラインに置き、その行に紐づける。見つからないときは Media Browser で素材サイトを開く
   ================================================================ */
import { C, M, P, T, cEnd, uid, v1End } from './project';
import { S } from './state';
import { A, btn, h } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { changed, mark } from './store';
import { lockHere } from './seqLock';
import { HOST } from './desktop';
import { dlg, mediaUrl } from './mediaLink';
import { freeAudio, placeMedia } from './editOps';
import { addTrack } from '../core/timeline';
import { rowText } from '../core/link';
import { kindOfName } from '../core/library';
import { rowNeeds, pickCands } from '../core/sceneFind';
import { LIB, libImport, libLoad } from './library';
import { libAuto } from './onedrive';
import { links, linksOfRow, nums, rowById, scenesSorted } from './scriptLink';
import { openPlayer } from './mediaPlayer';

var KN = { video: '映像', image: '画像', music: '音楽', se: '効果音' }, KD = { 映像: 'v', 音声: 'm', テイク: 'm', 画像: 'i' };
var F = null; /* { all: 配置済みの行も出す, need: 鍵 → 必要な素材, done: 鍵 → 1, busy: 鍵 → 1 } */
function cands() {
  var L = P.media.filter(function (m) { return KD[m.k] && !m.sample && !m.mot && (m.url || m.path); }).map(function (m) { return { id: 'p:' + m.id, name: m.n, kd: KD[m.k], d: m.d || 0, w: 'プロジェクト' }; });
  var seen = {}; L.forEach(function (x) { seen[x.name.replace(/\.[^.]+$/, '')] = 1; });
  LIB.dl.concat(LIB.cloud, LIB.team, LIB.web).forEach(function (x) {
    var k = KD[x.kind || kindOfName(x.name)], n = String(x.name).replace(/\.[^.]+$/, ''); if (!k || seen[n]) return; seen[n] = 1;
    L.push({ id: 'l:' + x.key, name: x.name, kd: k, d: 0, w: x.where || x.src || '' });
  });
  return L;
}
function rowsOf() {
  var o = []; scenesSorted().forEach(function (sc, i) { P.script.rows.filter(function (r) { return r.sceneId === sc.id && !r.deleted; }).sort(function (a, b) { return a.order - b.order; }).forEach(function (r) { o.push({ r: r, s: i + 1, t: sc.title || '' }); }); });
  return o;
}
function body() {
  var L = cands(), nn = nums(), last = 0, n = 0, no = 0; F.need = {};
  var t = rowsOf().filter(function (x) { return !F.one || x.r.id === F.one; }).map(function (x) {
    if (!F.one && !F.all && linksOfRow(x.r.id).length && !F.keep[x.r.id]) return '';
    var N = rowNeeds(x.r); if (!N.length) return '';
    var hd = last !== x.s ? '<div class="sfh">S' + x.s + '　<span data-noi18n>' + h(x.t) + '</span></div>' : ''; last = x.s;
    return hd + N.map(function (q) {
      F.need[q.k] = q; n++; var c = pickCands(q, L); if (!c.length) no++;
      return '<div class="sfr"><div class="sfn"><span class="mu">' + h(nn[x.r.id] || '') + '　' + KN[q.kind] + '</span><span data-noi18n>' + h(q.text) + '</span></div><div class="sfc">' + (F.done[q.k] ? '<span class="t-ok">配置しました</span>' : F.busy[q.k] ? '<span class="mu">読み込んでいます…</span>' :
        (c.map(function (y) { var v = h(q.k + '|' + y.id); return '<div class="sfx"><button class="lnk" data-noi18n title="' + h(y.name) + '"' + (y.id[0] === 'p' ? A('sfPlay', y.id.slice(2)) : ' disabled') + '>' + h(y.name) + '</button><span class="mu" data-noi18n>' + h(y.w) + '</span>' + '<button class="b s"' + ' data-a="sfPut" data-v="' + v + '">配置</button></div>'; }).join('') || '<span class="mu">名前の近い素材がありません</span>') +
        '<button class="lnk sfm" data-a="sfSite" data-v="' + h(q.k) + '">素材サイトで探す</button>') + '</div></div>';
    }).join('');
  }).join('');
  return { t: t || '<p class="mu" style="padding:20px 2px;margin:0">' + (F.one || F.all ? '素材の説明が書かれた行がありません' : '素材が必要な行は、すべて配置済みです') + '</p>', n: n, no: no };
}
function paint() {
  var d = document.getElementById('dlg'), e = d && d.querySelector('.sfl'); if (!e || !F) return; var b = body(), y = e.scrollTop; e.innerHTML = b.t; e.scrollTop = y;
  d.querySelector('#sfSum').textContent = b.n ? b.n + ' 件のうち、候補あり ' + (b.n - b.no) + ' 件・なし ' + b.no + ' 件' : '';
}
function open(one) {
  if (!P.script) return toast('台本がまだありません');
  F = { one: one || '', all: !!one, need: {}, done: {}, busy: {}, keep: {} }; libLoad(false); libAuto(false);
  dlg('台本から素材を探す', '<p class="mu" style="margin-top:0">台本の「映像」「図画・音楽」から、名前の近い素材を探します。配置したクリップは、台本の行に紐づきます。</p><div class="row" style="gap:12px;margin-bottom:8px">' + (one ? '' : '<label class="row" style="gap:8px"><input type="checkbox" id="sfAll">配置済みの行も表示</label>') + '<span class="grow"></span><span class="mu" role="status" id="sfSum"></span></div><div class="wkl sfl"></div>',
    btn('閉じる', 'dlgNo', '', 'sec'), 720);
  var d = document.getElementById('dlg'), a = d.querySelector('#sfAll'), at = LIB.at; if (a) a.onchange = function () { F.all = a.checked; paint(); };
  paint();
  /* 一覧の読み込みが終わったら、候補を出し直す */
  var n = 0, me = F, iv = setInterval(function () { if (F !== me || d.hidden || !d.querySelector('.sfl') || ++n > 20) return clearInterval(iv); if (LIB.at !== at) { at = LIB.at; paint(); } }, 500);
}
/* 置く時間：同じ行のクリップの先頭 → 前の行のクリップの終わり → 映像は V1 の最後、音は再生ヘッド */
function atOf(rid, vid) {
  var cs = function (id) { return linksOfRow(id).map(function (l) { return C(l.clipId); }).filter(Boolean); }, me = cs(rid);
  if (me.length) return Math.min.apply(null, me.map(function (c) { return c.start; }));
  var L = rowsOf().map(function (x) { return x.r.id; });
  for (var i = L.indexOf(rid) - 1; i >= 0; i--) { var p = cs(L[i]); if (p.length) return Math.max.apply(null, p.map(cEnd)); }
  return vid ? v1End() : S.t.edit;
}
function free(tr, a, b) { return !tr.lock && !P.clips.some(function (c) { return c.tr === tr.id && c.start < b - 1e-3 && cEnd(c) > a + 1e-3; }); }
function put(m, q) {
  var r = rowById(q.row); if (!r) return; var vid = m.k === '映像' || m.k === '画像', at = atOf(q.row, vid), a = m.k === '画像' ? 0 : m.inP || 0, b = m.k === '画像' ? 5 : m.outP != null ? m.outP : m.d; if (!(b > a)) return toast('この素材は配置できません');
  mark(); var tr;
  if (vid) { var V = P.tracks.filter(function (x) { return x.kind === 'v'; }).reverse(); tr = V.filter(function (x) { return free(x, at, at + b - a); })[0] || addTrack(P, 'v'); }
  else { var f = freeAudio(at, at + b - a), ft = f && T(f); tr = ft && free(ft, at, at + b - a) ? ft : addTrack(P, 'a'); }
  var made = placeMedia(m, tr.id, at, a, b, false); if (!made.length) return;
  made.forEach(function (c) { links().push({ id: uid('lk'), clipId: c.id, rowId: r.id, rev: r.rev || 0, seen: rowText(r) }); });
  S.t.edit = at; changed(); if (F) { F.done[q.k] = 1; F.keep[q.row] = 1; } toast('「' + m.n + '」を配置しました');
}
export function init() {
  ACT.scrFind = function (v) { open(v); };
  ACT.sfPlay = function (v) { openPlayer(v); };
  ACT.sfPut = function (v) {
    var i = v.indexOf('|'), q = F && F.need[v.slice(0, i)], id = v.slice(i + 1); if (!q) return; if (lockHere()) return toast('ロックされたシーケンスには配置できません');
    if (id[0] === 'p') { var m = M(id.slice(2)); if (m && m.loading) return toast('読み込みが完了するまでお待ちください'); if (m) put(m, q); paint(); return; }
    var me = F, p = P; F.busy[q.k] = 1; paint();
    setTimeout(function () { if (me.busy[q.k] === 1) { delete me.busy[q.k]; if (F === me) paint(); } }, 60000);
    libImport(id.slice(2), function (m) { (function go() { if (P !== p || !m || P.media.indexOf(m) < 0) return; if (m.loading) { setTimeout(go, 250); return; } delete me.busy[q.k]; if (!me.done[q.k]) put(m, q); if (F === me) paint(); })(); });
  };
  ACT.sfSite = function (k) {
    var q = F && F.need[k]; if (!q) return; var f = { kind: q.kind, site: '', sc: 'me', q: HOST ? q.words.slice(0, 3).join(' ') : '' };
    if (!HOST) return window.open(mediaUrl() + '?find=' + encodeURIComponent(JSON.stringify(f)), '_blank', 'noopener');
    if (HOST.mbFind) { S.mbSince = Date.now(); HOST.mbFind(f).then(function () { return HOST.openApp('media'); }).catch(function (e) { toast(String(e)); }); }
  };
}
