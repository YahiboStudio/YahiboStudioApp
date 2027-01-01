// @ts-nocheck
/* 確認用リンク：書き出した動画をチームの保存先に置き、メンバーがブラウザで見て、時刻付きのコメントを書けるようにする。
   コメントは、タイムラインのコメント（comments.ts）と同じもの。サーバーに新しいデータは作らない（ページは YahiboStudio の public/review/） */
import { S } from './state';
import { P } from './project';
import { btn, h } from './util';
import { HOST } from './desktop';
import { ACT } from './actions';
import { draw } from './render';
import { toast } from './menus';
import { cloudBack } from './onedrive';
import { tmCached, tmList, tmMime } from './teamDrive';
import { xfNote } from './transfers';
import { cmWhere } from './comments';
import { dlg } from './mediaLink';
import { MAIN } from '../core/seqs';
import { SITE } from '../core/site';
import { reviewMime, reviewName, reviewUrl } from '../core/reviewLink';

export function revBtn(q) {
  if (q.trial || q.burn || q.set.dvd || !reviewMime(q.n) || !cmWhere()) return '';
  return q.rv === 'up' ? '<span class="mu">送っています…</span>' : btn('確認用リンク', 'revMk', q.id, 's');
}
function show(q) {
  dlg('確認用リンク', '<p>チームのメンバーが、ブラウザで動画を見て、時刻付きのコメントを書けます。コメントは、このプロジェクトのタイムラインにも表示されます。</p><input class="inp" id="rvUrl" readonly style="width:100%" aria-label="確認用リンク" value="' + h(q.rv) + '"><p class="t2" style="margin:10px 0 0">メンバー以外は、リンクを開いても見られません。</p>',
    btn('閉じる', 'dlgNo', '', 'sec') + btn('コピー', 'revCopy', q.id, 'pri'), 460);
}
function make(id) {
  var q = S.queue.filter(function (x) { return x.id === id; })[0]; if (!q || q.st !== 'done' || q.rv === 'up') return;
  if (q.rv) { show(q); return; }
  var w = cmWhere(), p0 = P; if (!w) { toast('チームに共有したプロジェクトで使えます'); return; }
  q.rv = 'up'; draw();
  var pv = 'tm:' + w.pj, name = reviewName(q.n, new Date()), fail = function (e) { q.rv = ''; draw(); toast('確認用リンクを作成できませんでした：' + (e && e.message || e)); };
  tmList().then(function () {
    var t = tmCached().filter(function (x) { return x.id === w.pj; })[0];
    if (!t || !t.store) throw new Error('チームの保存先がありません。チームの画面で、Google ドライブをつないでください');
    if (t.viewer) throw new Error('編集する権限がありません');
    return xfNote(name, 'up', 'チームの保存先', q.size || 0, function (onp) { var b = cloudBack(pv); return HOST ? b.deskUpload(name, q.out, null, false) : b.upload(name, q.blob, null, false, onp); });
  }).then(function (r) { return tmMime(w.pj, r.id, reviewMime(q.n)).then(function () { return r; }); }).then(function (r) {
    q.rv = reviewUrl(HOST ? SITE : location.origin, { pj: w.pj, prov: w.prov, fid: w.fid, m: r.id, o: q.set.from || 0, q: q.sq && q.sq !== MAIN ? q.sq : '', n: q.n.replace(/\.[a-z0-9]+$/i, '') });
    draw(); if (P === p0) show(q); else toast('「' + q.n + '」の確認用リンクを作成しました');
  }).catch(fail);
}
export function init() {
  ACT.revMk = make;
  ACT.revCopy = function (id) { var q = S.queue.filter(function (x) { return x.id === id; })[0], i = document.getElementById('rvUrl'); if (!q) return; var ok = function () { toast('リンクをコピーしました'); }; (navigator.clipboard ? navigator.clipboard.writeText(q.rv) : Promise.reject()).then(ok, function () { if (i) { i.select(); if (document.execCommand('copy')) ok(); } }); };
}
