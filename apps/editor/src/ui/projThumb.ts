// @ts-nocheck
/* ================================================================
   プロジェクトのサムネイル：保存したときに今の場面を小さな画像にして、Yahibo Studio Portal の一覧に出す
   - デスクトップ版：thumbs.rs（共有の場所）。作業フォルダー・.matsuko・クラウドのファイルの鍵で置く
   - ブラウザ版：このブラウザの localStorage（matsuko.thumbs）。クラウドのファイルの鍵（gd:ID・od:ID）で置く
     （このブラウザに保存したプロジェクトは、一覧 matsuko.web.projects の thumb に入る）
   ================================================================ */
import { M, P } from './project';
import { S } from './state';
import { drawFrame, E } from './engine';
import { HOST } from './desktop';
import { teamApi } from './onedrive';

export var THUMBS_KEY = 'matsuko.thumbs';
var MAXN = 60, last = 0, sent = {}; /* sent：鍵 → サーバーに送った時刻 */

export function grabThumb() {
  /* 映像・画像・テロップがなければ作らない（音だけなら黒い絵になるため） */
  if (!(P.clips || []).some(function (c) { var m = c.m && M(c.m); return c.type === 'title' || m && (m.k === '映像' || m.k === '画像'); })) return null;
  try {
    var W = 320, H = 180, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    drawFrame(cv.getContext('2d'), W, H, S.t.edit || 0, null);
    return cv.toDataURL('image/jpeg', 0.72);
  } catch (e) { return null; }
}

function cloudKeys() { return S.od && S.od.id ? [S.od.pv === 'tm' ? 'tm:' + S.od.tm + '.' + S.od.id : S.od.pv + ':' + S.od.id] : []; }

/* 保存したとき：作って置く（15 秒に 1 回まで。再生中は作らない）。th があればそれを使う */
export function putThumb(th, force) {
  if (!th) { if (Date.now() - last < 15000 || E.playing) return; th = grabThumb(); }
  if (!th) return;
  last = Date.now();
  var keys = cloudKeys();
  toServer(keys, th, force);
  if (HOST) { if (HOST.sys && HOST.sys.thumbPut) HOST.sys.thumbPut(keys, th).catch(function () { }); return; }
  if (!keys.length) return;
  try {
    var o = JSON.parse(localStorage.getItem(THUMBS_KEY) || '{}') || {};
    keys.forEach(function (k) { o[k] = { t: th, at: Date.now() }; });
    var ks = Object.keys(o).sort(function (a, b) { return (o[b].at || 0) - (o[a].at || 0); });
    ks.slice(MAXN).forEach(function (k) { delete o[k]; });
    localStorage.setItem(THUMBS_KEY, JSON.stringify(o));
  } catch (e) { }
}
/* クラウドのプロジェクト：ほかの PC・チームのメンバーの Portal にも出すため、サイトのサーバーにも置く（POST /api/edthumb）。
   同じファイルは 10 分に 1 回まで（はっきり保存したときは送る）。ログインしていなければ送らない */
function toServer(keys, th, force) {
  keys.forEach(function (k) {
    if (!force && Date.now() - (sent[k] || 0) < 600000) return;
    sent[k] = Date.now();
    teamApi('edthumb', { k: k, img: th }).catch(function () { });
  });
}
/* はっきり保存したとき（クラウドへの保存など）：間をあけずに作る */
export function putThumbNow() { last = 0; putThumb(null, true); }
/* 開いたあと：素材が読み込まれるのを待ってから作る */
export function thumbSoon() { setTimeout(function () { last = 0; putThumb(); }, 4000); }
