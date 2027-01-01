// @ts-nocheck
/* ================================================================
   クラウドとの転送の状況（順番待ちは core/xfer.ts）
   - 素材の追加・読み込みは、画面を止めずに裏で動かす。上の帯の矢印に残りの件数と進み具合を出し、押すと一覧
   - 失敗したものは一覧に残し、やり直せる（大きいファイルは途切れた所から：core/upSend.ts）
   ================================================================ */
import { btn, h, ic } from './util';
import { ACT } from './actions';
import { dlg } from './mediaLink';
import { bytes } from './progressDlg';
import { HOST } from './desktop';
import { Xfer } from '../core/xfer';

var Q = 0, OPEN = false;
export var XF = new Xfer(function () { if (!Q) Q = setTimeout(function () { Q = 0; sync(); }, 120); });
/** ほかの処理の中の転送を、一覧に出す（やり直しは、その処理で行う） */
export function xfNote(n, dir, where, size, run) {
  /* 前に失敗した同じものの記録は、やり直したので消す */
  XF.list = XF.list.filter(function (j) { return !(j.once && j.st === 'err' && j.n === n && j.dir === dir); });
  return new Promise(function (ok, no) { var v; XF.add({ n: n, dir: dir, where: where, size: size, once: true, lane: 'x' + Math.random(), run: function (onp) { return run(onp).then(function (x) { v = x; }); }, end: function (k, e) { if (k) ok(v); else no(e); } }); });
}
function pct() { var L = XF.list.filter(function (j) { return j.st === 'run' || j.st === 'wait'; }), t = 0, d = 0; L.forEach(function (j) { var s = j.size || 1e6; t += s; d += j.size ? Math.min(j.d, s) : 0; }); return t ? Math.floor(d / t * 100) : 0; }
var ARW = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M6.500 16V4M3 7.500L6.500 4 10 7.500M13.500 4v12M10 12.500l3.500 3.500 3.500-3.500"/></svg>';
function inner() { return ARW + '<span>' + (XF.busy ? XF.busy + ' 件　' + pct() + '%' : '失敗 ' + XF.bad + ' 件') + '</span>'; }
/** 上の帯のボタン。転送していて、または失敗が残っているときだけ見せる */
export function xfBadge() { var on = XF.busy || XF.bad; return '<button class="odst xfb" data-a="xfOpen" data-xfb title="転送の状況" aria-label="転送の状況"' + (on ? '' : ' hidden') + '>' + (on ? inner() : '') + '</button>'; }
function sync() {
  var on = XF.busy || XF.bad; document.querySelectorAll('[data-xfb]').forEach(function (b) { b.hidden = !on; if (on) b.innerHTML = inner(); });
  var l = OPEN && document.querySelector('[data-xfl]'); if (!l) { OPEN = false; return; } if (l.closest('#dlg').hidden) { OPEN = false; return; }
  var t = l.scrollTop, a = document.activeElement, k = a && l.contains(a) ? a.dataset.a + '|' + a.dataset.v : ''; l.innerHTML = rows(); l.scrollTop = t;
  if (k) [].some.call(l.querySelectorAll('button'), function (b) { if (b.dataset.a + '|' + b.dataset.v === k) { b.focus(); return true; } return false; });
  var c = document.querySelector('#dlg [data-a=xfRetryAll]'); if (c) c.disabled = !XF.list.some(function (j) { return j.st === 'err' && !j.once; });
}
function rows() {
  var W = { run: 0, wait: 1, err: 2, done: 3, stop: 4 }, L = XF.list.slice().sort(function (a, b) { return W[a.st] - W[b.st] || (a.st === 'run' || a.st === 'wait' ? a.id - b.id : b.at - a.at); });
  return L.length ? L.map(function (j) {
    var p = j.size ? Math.min(100, Math.floor(j.d / j.size * 100)) : 0, sub = (j.dir === 'up' ? '送信' : '受信') + '・' + h(j.where) + '・' + (j.st === 'run' ? (j.size ? bytes(j.d) + '／' + bytes(j.size) : '転送中') : { wait: '待機中', done: '完了', stop: '取り消し', err: '失敗' }[j.st] + (j.size ? '・' + bytes(j.size) : ''));
    return '<div class="xfr"><div><b data-noi18n>' + h(j.n) + '</b><span class="mu">' + sub + '</span>' + (j.st === 'err' ? '<span class="t-wn">' + h(j.msg === 'LOGIN' ? 'もう一度ログインしてください' : j.msg) + '</span>' : '') + (j.st === 'run' ? '<span class="prog"><i style="width:' + p + '%"></i></span>' : '') + '</div>' +
      (j.st === 'err' && !j.once ? btn('再試行', 'xfRetry', j.id, 's') : '') + (j.st === 'wait' || j.st === 'err' ? '<button class="ib" data-a="xfDrop" data-v="' + j.id + '" aria-label="' + (j.st === 'wait' ? '取り消す' : '一覧から削除') + '" title="' + (j.st === 'wait' ? '取り消す' : '一覧から削除') + '">' + ic('close', 12) + '</button>' : '') + '</div>';
  }).join('') : '<p class="mu" style="padding:16px 2px;margin:0">転送はありません</p>';
}
function open() {
  dlg('転送の状況', '<div class="wkl xfl" data-xfl>' + rows() + '</div><div style="height:16px"></div>', btn('完了した項目を消去', 'xfClear', '', 'sec') + btn('すべて再試行', 'xfRetryAll', '', 'sec') + btn('閉じる', 'dlgNo', '', 'pri'), 560); OPEN = true; sync();
}
export function init() {
  Object.assign(ACT, { xfOpen: open, xfRetry: function (v) { XF.retry(+v); }, xfRetryAll: function () { XF.retry(); }, xfDrop: function (v) { XF.drop(+v); }, xfClear: function () { XF.list = XF.list.filter(function (j) { return j.st !== 'done' && j.st !== 'stop'; }); XF.pump(); } });
  addEventListener('online', function () { XF.retry(); });
  if (!HOST) addEventListener('beforeunload', function (e) { if (XF.list.some(function (j) { return j.dir === 'up' && (j.st === 'run' || j.st === 'wait'); })) { e.preventDefault(); e.returnValue = ''; } });
}
