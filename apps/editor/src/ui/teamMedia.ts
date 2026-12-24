// @ts-nocheck
/* ================================================================
   チームの素材（内部の docs/team-member-plan.md の TM5）
   - チームの保存先の「Yahibo Media」。一覧は library.ts、読み書きは media/cloud.ts。Media Browser と同じフォルダー
   - ここは、追加（プロジェクトの素材・ドロップ）・ダウンロード前の再生・種類の変更・削除
   ================================================================ */
import { S } from './state';
import { M, P } from './project';
import { addToTimeline } from './editOps';
import { ACT } from './actions';
import { toast } from './menus';
import { close as closeDlg, dlg } from './mediaLink';
import { btn, h } from './util';
import { draw } from './render';
import { HOST } from './desktop';
import { LIB, libImport, libItem } from './library';
import { libAuto, libUp } from './onedrive';
import { openPlayer } from './mediaPlayer';
import { progressHide, progressShow } from './progressDlg';
import { tmWho } from './teamDrive';
import { cloudDelete, cloudWrite, isTm, matName, tmCanDel, tmFolder, tmMarkFile, tmPlayUrl, tmPvs, tmSetKd, kdOf } from '../media/cloud';

var err = function (e) { return String(e && e.message || e); };
var name = function (pv) { return matName(pv).replace(/^チーム：/, ''); };
/** 今開いているチームの素材（追加できるときだけ）。メディアのページでは、ここへのドロップをチームへの追加にする */
export function dropPv() { return S.page === 'media' && S.asrc === 'lib' && isTm(S.libPv) && cloudWrite(S.libPv) ? S.libPv : ''; }
/** 今見ている種類が音楽・効果音なら、追加する音声もその種類にする */
export function curKd(pv) { return S.libPv === pv && /^[ms]$/.test(S.libKd || '') ? S.libKd : ''; }
var isMedia = function (n) { return !!kdOf(n); };
/** すでにあるもの（名前と大きさが同じ）を除く */
export function fresh(pv, L) {
  var have = {}; LIB.web.forEach(function (x) { if (x.key.indexOf(pv + ':') === 0) have[x.name + '|' + x.size] = 1; });
  return L.filter(function (f) { return !have[f.name + '|' + f.size]; });
}
export function dropFiles(pv, files) {
  var L = [].slice.call(files || []).filter(function (f) { return isMedia(f.name); });
  if (!L.length) return toast('動画・音声・画像のファイルを追加できます');
  libUp(pv, L);
}
/** デスクトップ版：PC のファイルを、画面のメモリーに読まずに送る */
function sendPaths(pv, L) {
  var t = tmWho(), i = 0, ok = 0; if (!t) return toast('Yahibo Studio にログインしてください');
  progressShow('チームの素材に追加しています');
  var done = function () { progressHide(); if (ok) { toast(ok + '件をチームの素材に追加しました'); libAuto(true); } };
  return tmFolder(pv, 'Matsuko Editor').then(function next(dir) {
    if (i >= L.length) return done();
    var x = L[i++], kd = kdOf(x.name, curKd(pv) || (x.d > 0 && x.d < 20 ? 's' : ''));
    return window.__TAURI_INTERNALS__.invoke('gd_upload', { at: t.tok, pid: t.pid, tm: pv.slice(3), path: x.path, id: null, parent: dir, name: x.name })
      .then(function (j) { if (x.each) x.each(j.id); return tmMarkFile(pv, j.id, kd, x.meta); }).then(function () { ok++; return next(dir); });
  }).catch(function (e) { done(); toast('追加できませんでした：' + err(e)); });
}
export function dropPaths(pv, paths) {
  HOST.media.probe(paths).then(function (R) {
    var L = R.filter(function (x) { return x.info && isMedia(x.file); }).map(function (x) { return { name: x.file, size: x.size, path: x.path, d: x.info.duration }; });
    if (!L.length) return toast('動画・音声・画像のファイルを追加できます');
    var F = fresh(pv, L); if (!F.length) return toast('すでにチームの素材にあります');
    return sendPaths(pv, F);
  }).catch(function (e) { toast('追加できませんでした：' + err(e)); });
}
function metaOf(m) { var c = m.cred; return c && c.name ? { v: 1, app: 'Matsuko Editor', name: m.f || m.n, url: c.dl || '', page: c.page || '', at: c.at || Date.now(), size: m.size || 0, site: { site: c.site || '', scope: c.sc || '', name: c.name, credit: c.credit || '', url: c.su || '', tid: c.tid || '', tat: c.tat || 0 } } : null; }
/** プロジェクトの素材 → チームの素材 */
function addTo(pv, id) {
  var m = M(id); if (!m) return;
  var n = m.f || m.n, x = { name: n, size: m.size || 0, path: m.path, d: m.d, meta: metaOf(m) };
  if (x.size && !fresh(pv, [x]).length) return toast('すでにチームの素材にあります');
  /* 次の保存から、写しを作らずにチームの素材を参照する */
  x.each = function (fid) { if (x.size) { m.tmf = { pv: pv, id: fid, size: x.size }; } };
  if (HOST) return sendPaths(pv, [x]);
  fetch(m.url).then(function (r) { return r.blob(); }).then(function (b) { x.size = b.size; libUp(pv, [new File([b], n, { type: b.type })], x.meta, x.each); }, function (e) { toast('追加できませんでした：' + err(e)); });
}
/** 編集のページの「プロジェクト」に並べるチームの素材。もう読み込んだものは、プロジェクトの素材として出るので除く。[{ pv, name, items }] */
export function panelTeams() {
  setTimeout(function () { libAuto(false, true); }, 0);
  var ids = {}, nm = {}; P.media.forEach(function (m) { if (m.tmf && m.tmf.id) ids[m.tmf.id] = 1; if (m.f && m.size) nm[m.f + '|' + m.size] = 1; });
  return tmPvs().map(function (pv) { return { pv: pv, name: name(pv), items: LIB.web.filter(function (x) { return x.tm === pv && !ids[x.fid] && !nm[x.name + '|' + x.size]; }).sort(function (a, b) { return b.at - a.at; }) }; });
}
var ADD = {}, CLK = { id: '', t: 0 };
/** 読み込んで、タイムラインに追加する */
function addTl(key) {
  if (ADD[key]) return; ADD[key] = 1; setTimeout(function () { delete ADD[key]; }, 5000);
  var p = P;
  libImport(key, function (m) { (function go() { if (P !== p || !m || P.media.indexOf(m) < 0) return; if (m.loading) { setTimeout(go, 200); return; } delete ADD[key]; addToTimeline(m); })(); });
}
/** 右クリックの項目。追加できるチームがないときは出さない */
export function teamItems(m) {
  var L = tmPvs().filter(cloudWrite); if (!L.length || !isMedia(m.f || '')) return [];
  return [['チームの素材に追加' + (L.length > 1 ? '…' : ''), 'toTeam@' + m.id, '', '', HOST ? !m.path || !!m.missing : !m.url || !!m.loading]];
}
export function libCx(key) {
  var x = libItem(key); if (!x) return null;
  var o = [['プロジェクトに読み込む', 'libAdd@' + key]];
  if (S.page === 'edit') o.unshift(['タイムラインに追加', 'tmAddTl@' + key]);
  if (!x.tm) return o;
  if (x.kind === '映像' || x.kind === '音声') o.unshift(['再生', 'tmPlay@' + key], '-');
  if (tmCanDel(x.tm, x)) { if (x.kind === '音声') o.push('-', [x.kd === 's' ? '音楽に変更' : '効果音に変更', 'tmKd@' + key]); o.push('-', ['チームの素材から削除…', 'tmDel@' + key]); }
  return o;
}
export function init() {
  Object.assign(ACT, {
    /* 同じ素材を続けて 2 回押したら、タイムラインに追加（assetPanel.ts の asel と同じ） */
    tmSel: function (v) { var t = Date.now(); if (CLK.id === v && t - CLK.t < 450) { CLK.id = ''; addTl(v); return; } CLK = { id: v, t: t }; S.asel = v; draw(); },
    tmAddTl: function (v) { addTl(v); },
    tmUp: function (pv) { libUp(pv); },
    libKd: function (v) { S.libKd = v; draw(); },
    toTeam: function (id) {
      var L = tmPvs().filter(cloudWrite); if (L.length === 1) return addTo(L[0], id);
      dlg('チームの素材に追加', '<p class="mu">追加するチームを選んでください</p>', btn('キャンセル', 'dlgNo', '', 'sec') + L.map(function (pv) { return btn(name(pv), 'toTeamGo', pv + '|' + id, 'sec'); }).join(''), 420);
    },
    toTeamGo: function (v) { closeDlg(); var i = v.indexOf('|'); addTo(v.slice(0, i), v.slice(i + 1)); },
    tmPlay: function (key) {
      var x = libItem(key); if (!x || !x.tm) return;
      tmPlayUrl(x.tm, x.fid).then(function (u) { openPlayer({ id: key, n: x.name, k: x.kind, url: u }); }, function (e) { toast('再生できませんでした：' + err(e)); });
    },
    tmKd: function (key) {
      var x = libItem(key); if (!x) return; var to = x.kd === 's' ? 'm' : 's';
      tmSetKd(x.tm, x.fid, to).then(function () { x.kd = to; toast(to === 's' ? '効果音に変更しました' : '音楽に変更しました'); draw(); }, function (e) { toast('変更できませんでした：' + err(e)); });
    },
    tmDel: function (key) {
      var x = libItem(key); if (!x) return;
      dlg('チームの素材から削除しますか？', '<p>「' + h(x.name) + '」を' + (x.used ? '、チームの素材の一覧から削除します。プロジェクトで使用中のため、ファイルは Google ドライブに残ります。' : '、Google ドライブのごみ箱に移します。') + 'メンバー全員が、この素材を新しく使えなくなります。すでにプロジェクトに読み込んだ素材には影響しません。</p>', btn('キャンセル', 'dlgNo', '', 'sec') + btn('削除', 'tmDelGo', key, 'pri'), 460);
    },
    tmDelGo: function (key) {
      closeDlg(); var x = libItem(key); if (!x) return;
      cloudDelete(x.tm, { id: x.fid }).then(function () { LIB.web = LIB.web.filter(function (y) { return y.key !== key; }); toast('チームの素材から削除しました'); draw(); }, function (e) { toast('削除できませんでした：' + err(e)); });
    }
  });
}
