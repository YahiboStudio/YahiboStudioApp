// @ts-nocheck
/* ================================================================
   PC などからのファイルのドロップ：落とした場所で、行き先を決める
   - タイムライン（編集・エフェクト）・オーディオのトラック・カットの並び … 読み込んで、その位置に置く
   - クラウド・チームの素材・保存先 … そこに追加する（プロジェクトには入れない）
   - ビン … 読み込んで、そのビンに入れる
   - そのほか … プロジェクトに読み込む
   行き先は、要素の data-dz（assetPanel.ts・pages/media.ts が付ける）と、タイムラインの印で見る。
   ブラウザ版は drag.ts、デスクトップ版は desktop.ts から呼ぶ
   ================================================================ */
import { useMotion } from './motion';
import { S } from './state';
import { P, T, cEnd, v1End } from './project';
import { HOST, importPaths } from './desktop';
import { importFiles } from './importWeb';
import { midiAt } from './midi';
import { subAt } from './subsUi';
import { HIST, changed, mark } from './store';
import { draw, go } from './render';
import { toast } from './menus';
import { btn, h } from './util';
import { SCALE } from './fit';
import { close as closeDlg, dlg } from './mediaLink';
import { ACT } from './actions';
import { binById, moveToBin } from './bins';
import { freeAudio, placeMedia } from './editOps';
import { atlGhostOff, dropInfo, ghostAt } from './drag';
import { atl, tAt, trackAtY } from './audioTl';
import { LIB } from './library';
import { cloudWrite, cloudName, isTm, kdOf, matName } from '../media/cloud';
import { dropFiles, dropPaths } from './teamMedia';
import { libCloudState, libConnPick, libUp, libUpPaths } from './onedrive';

/** 「クラウド」のパネルの行き先。開いている場所があればそこ、なければ '' （つないだクラウドから選ぶ） */
export function cloudDz() {
  if (S.libPv) return isTm(S.libPv) && !cloudWrite(S.libPv) ? 'ro' : 'cloud:' + S.libPv;
  return S.libTab === 'dl' || S.libTab === 'sites' ? 'proj' : 'cloud:';
}
/** 今のパネルのビンに入れる（ビンを開いているときだけ） */
export function projDz(bin) { return bin && binById(bin) ? 'bin:' + bin : 'proj'; }

function dests() { return (HOST && LIB.dests) || []; }
function places() {
  var st = libCloudState();
  return ['od', 'gd'].filter(function (pv) { return st[pv] === 'ok'; }).map(function (pv) { return [pv, cloudName(pv)]; })
    .concat(dests().filter(function (d) { return S.libTab === 'team' ? d.kind === 'team' || d.kind === 'folder' : d.kind !== 'team' && d.kind !== 'folder'; }).map(function (d) { return ['d:' + d.id, d.name]; }));
}
function placeName(id) { if (id.indexOf('d:') === 0) { var d = dests().filter(function (x) { return 'd:' + x.id === id; })[0]; return d ? d.name : '保存先'; } return isTm(id) ? matName(id).replace(/^チーム：/, '') : cloudName(id); }

/** 画面の位置（CSS の px）から行き先を決める：{ k, el, id, tr, t } */
export function zoneAt(x, y) {
  var el = x == null ? null : document.elementFromPoint(x, y), e = { clientX: x, clientY: y }, q;
  if (!el || !el.closest || el.closest('.ov,.dd')) return { k: 'proj' };
  if ((q = el.closest('[data-atltrs]'))) { var tr = trackAtY(y); return tr && T(tr) ? { k: 'atl', el: q, tr: tr, t: Math.max(0, tAt(e)) } : { k: 'proj' }; }
  if ((q = el.closest('[data-body]'))) { var i = dropInfo(e); return i.row ? { k: 'tl', el: q, tr: i.row.id, t: i.t } : { k: 'proj' }; }
  if ((q = el.closest('[data-cutdz]'))) {
    var r = el.closest('[data-rc]'), c = r && P.clips.filter(function (z) { return z.id === r.dataset.rc; })[0], b = r && r.getBoundingClientRect(), aft = b && x > b.left + b.width / 2;
    return { k: 'cut', el: q, li: r, aft: aft, tr: 'V1', t: c ? (aft ? cEnd(c) : c.start) : v1End() };
  }
  if ((q = el.closest('[data-dz]'))) { var v = q.dataset.dz, n = v.indexOf(':'); return { k: n < 0 ? v : v.slice(0, n), el: q, id: n < 0 ? '' : v.slice(n + 1) }; }
  return { k: 'proj' };
}

function label(z) {
  if (z.k === 'cloud' && isTm(z.id)) return 'ここにドロップしてチームの素材に追加';
  if (z.k === 'cloud') return z.id ? 'ここにドロップして「' + placeName(z.id) + '」に追加' : 'ここにドロップしてクラウドに追加';
  if (z.k === 'bin') { var b = binById(z.id); return b ? 'ここにドロップして「' + b.name + '」に追加' : 'ここにドロップして素材を読み込む'; }
  if (z.k === 'cut') return 'ここにドロップしてカットに追加';
  if (z.k === 'ro') return 'この場所には追加できません';
  return 'ここにドロップして素材を読み込む';
}
function marksOff() { [].forEach.call(document.querySelectorAll('.dragl,.dragr'), function (x) { x.classList.remove('dragl', 'dragr'); }); }

/** ドラッグしている間：行き先を示す */
export function overAt(x, y) {
  var o = document.getElementById('drop'), d = o.querySelector('.dz'), z = zoneAt(x, y), g = document.querySelector('[data-ghost]');
  atlGhostOff(); marksOff();
  if (g && z.k !== 'tl') g.hidden = true;
  if (z.k === 'tl') { o.hidden = true; ghostAt({ clientX: x, clientY: y }); return; }
  if (z.k === 'atl') {
    o.hidden = true; var ln = document.querySelector('[data-atlln="' + z.tr + '"]'), a = atl(); if (!ln) return;
    var s = document.createElement('div'); s.className = 'atl-ghost'; s.style.cssText = 'left:' + ((z.t - a.t0) * a.pps) + 'px;width:' + Math.max(4, 4 * a.pps) + 'px'; ln.appendChild(s); return;
  }
  if (z.k === 'cut' && z.li) { o.hidden = true; z.li.classList.add(z.aft ? 'dragr' : 'dragl'); return; }
  /* 枠は、スクロールで見えている所まで。#drop は #app の中にあり、画面の縮尺（SCALE）がかかる */
  var r = z.el && z.el.getBoundingClientRect(), sc = r && z.el.parentElement.closest('.scroll'), v = sc && sc.getBoundingClientRect(), ar = document.getElementById('app').getBoundingClientRect();
  if (v) { var tp = Math.max(r.top, v.top), bt = Math.min(r.bottom, v.bottom); r = { left: r.left, width: r.width, top: tp, height: Math.max(0, bt - tp) }; }
  o.classList.toggle('part', !!r); o.classList.toggle('small', !!r && (r.height < 44 || r.width < 160));
  o.style.cssText = r ? 'inset:auto;left:' + (r.left - ar.left) / SCALE + 'px;top:' + (r.top - ar.top) / SCALE + 'px;width:' + r.width / SCALE + 'px;height:' + r.height / SCALE + 'px' : '';
  if (d) d.textContent = label(z);
  o.hidden = false;
}
export function overOff() { var o = document.getElementById('drop'), g = document.querySelector('[data-ghost]'); o.hidden = true; if (g) g.hidden = true; S.dropT = null; atlGhostOff(); marksOff(); }

/* 読み込みが終わるのを待って、順に並べて置く（元に戻すは 1 回） */
function placer(z, ins) {
  if (z.t != null) { midiAt(z.t); subAt(z.t); }
  var p = P, t = z.t;
  return function (L) {
    L = (L || []).filter(Boolean);
    (function wait() {
      if (P !== p) return;
      if (L.some(function (m) { return m.loading && P.media.indexOf(m) >= 0; })) { setTimeout(wait, 200); return; }
      L = L.filter(function (m) { return P.media.indexOf(m) >= 0; });
      if (!L.length) return;
      L.filter(function (m) { return m.mot; }).forEach(function (m) { useMotion(m, t, z.tr); }); L = L.filter(function (m) { return !m.mot; }); if (!L.length) return;
      if (!T(z.tr)) return toast('トラックがないため、タイムラインに追加できませんでした');
      mark(); var all = [];
      L.forEach(function (m) {
        var im = m.k === '画像', a = im ? 0 : (m.inP || 0), b = im ? 5 : (m.outP != null ? m.outP : m.d); if (!(b > a)) return;
        /* カットの並びに落とした音声は、並びをずらさずに音声トラックへ */
        var au = m.k === '音声' || m.k === 'テイク', tr = z.k === 'cut' && au ? freeAudio(t, t + b - a) : z.tr; if (!tr) return;
        var made = placeMedia(m, tr, t, a, b, z.k === 'cut' ? !au : !!ins); if (!made.length) return;
        all = all.concat(made.map(function (c) { return c.id; })); t += b - a;
      });
      if (!all.length) { HIST.pop(); return; }
      S.sel = all; changed();
    })();
  };
}
/* PSD をレイヤーごとに読み込んだときは、先に並べてあるので置かない */
function fresh(L, done) { done((L || []).filter(function (m) { return !P.clips.some(function (c) { return c.m === m.id; }); })); }

/** src：{ files } か { paths } */
function load(src, each, done) {
  if (src.files) { importFiles(src.files, each, done); return; }
  var have = {}; P.media.forEach(function (m) { if (m.path) have[m.path] = m; });
  var old = src.paths.map(function (p) { return have[p]; }).filter(Boolean), rest = src.paths.filter(function (p) { return !have[p]; });
  /* もう読み込んである素材も、置く・ビンに入れるために渡す */
  if (old.length && done) done(old, true);
  if (rest.length || !done) importPaths(done ? rest : src.paths, each, done);
}
function toPlace(id, src) {
  if (isTm(id)) { if (!cloudWrite(id)) return toast('編集する権限がないため、追加できません'); return src.files ? dropFiles(id, src.files) : dropPaths(id, src.paths); }
  if (id.indexOf('d:') === 0) {
    HOST.mbDestPut(id.slice(2), src.paths).then(function (n) { toast(n ? n + '件を「' + placeName(id) + '」に追加しました' : 'すでに「' + placeName(id) + '」にあります'); ACT.libReload(); }, function (e) { toast('追加できませんでした：' + String(e && e.message || e)); });
    return;
  }
  if (src.paths) return libUpPaths(id, src.paths);
  var L = [].slice.call(src.files).filter(function (f) { return !!kdOf(f.name); });
  if (!L.length) return toast('動画・音声・画像のファイルを追加できます');
  libUp(id, L);
}
var ASK = null;
/** 落とした（z は、落とした瞬間に zoneAt で決めたもの） */
export function dropAt(z, src, ins) {
  var n = src.files ? src.files.length : src.paths.length; if (!n) return;
  if (z.k === 'ro') return toast('編集する権限がないため、追加できません');
  if (z.k === 'cloud') {
    if (z.id) return toPlace(z.id, src);
    var L = places();
    if (!L.length) { toast('クラウドに接続してから追加してください'); var st = libCloudState(); if (st.od || st.gd) libConnPick(); return; }
    if (L.length === 1) return toPlace(L[0][0], src);
    ASK = src.files ? { files: [].slice.call(src.files) } : src;
    return dlg('保存先を選ぶ', '<p class="mu">' + n + ' 件</p>', btn('キャンセル', 'dlgNo', '', 'sec') + L.map(function (x) { return btn(h(x[1]), 'dzTo', h(x[0]), 'sec'); }).join(''), 460);
  }
  if (z.k === 'tl' || z.k === 'atl' || z.k === 'cut') { var pl = placer(z, ins); return load(src, null, function (A, old) { if (old) pl(A); else fresh(A, pl); }); }
  if (z.k === 'bin' && binById(z.id)) {
    var bid = z.id;
    return load(src, function (m) { m.bin = bid; }, function (A, old) { if (old) A.forEach(function (m) { moveToBin(m.id, bid); }); if (S.page === 'media') { S.bin = 'b:' + bid; draw(); } });
  }
  load(src);
  if (S.page !== 'media' && S.page !== 'edit' && S.page !== 'cut' && S.page !== 'audio') go('media');
}
export function init() { ACT.dzTo = function (id) { var s = ASK; ASK = null; closeDlg(); if (s) toPlace(id, s); }; }
