// @ts-nocheck
/* ================================================================
   絵コンテの画像の共有（サイトの functions/api の cimg）。Scenario Writer と同じ画像を使う
   - 一覧に画像のないカードがあるときだけ問い合わせる。2 回目からは、変わったものだけ受け取る
   ================================================================ */
import { teamApi } from './onedrive';

var C = {}; /* プロジェクトの ID → { at, img: { カードの ID: data URL（'' は削除） }, nm: { カードの ID: 受け取ったときの name }, no, done, busy, t } */
function box(id) { return C[id] || (C[id] = { at: 0, img: {}, nm: {}, no: {}, got: {}, done: false, busy: null, t: 0 }); }
function url(id) { return 'p/' + encodeURIComponent(id) + '/cimg'; }
export function cardImg(id, cid) { return box(id).img[cid] || ''; }
function pull(id) {
  var c = box(id); if (c.busy) return c.busy;
  var one = function () { return teamApi(url(id) + '?since=' + c.at).then(function (j) { (j.list || []).forEach(function (x) { c.at = Math.max(c.at, x.at); c.img[x.id] = x.img; c.got[x.id] = 1; }); return j.more ? one() : null; }); };
  return c.busy = one().then(function () { c.busy = null; c.done = true; }, function (e) { c.busy = null; throw e; });
}
/* 画像を差し替えると、カードの name（画像のファイル名）が変わる。name ごとに数える */
function key(x) { return x.id + '|' + (x.name || ''); }
/** cards の中に画像のないもの・差し替えられたものがあれば取りに行く。変わったら then を呼ぶ */
export function needImgs(id, cards, then) {
  var c = box(id), miss = cards.filter(function (x) { return (!(x.id in c.img) || c.nm[x.id] !== (x.name || '')) && (c.no[key(x)] || 0) < 2; });
  if (!miss.length || c.t || c.busy) return;
  /* 新しいカードは、画像があとから届く。少し待ってから、2 回まで */
  c.t = setTimeout(function () {
    c.t = 0; var first = !c.done, n = c.at;
    pull(id).then(function () { miss.forEach(function (x) { if (c.got[x.id]) c.nm[x.id] = x.name || ''; else c.no[key(x)] = first ? 2 : (c.no[key(x)] || 0) + 1; }); c.got = {}; if (c.at !== n || !first) then(); }, function () { miss.forEach(function (x) { c.no[key(x)] = 2; }); });
  }, !c.done ? 0 : miss.some(function (x) { return !c.no[key(x)]; }) ? 4000 : 25000);
}
/** 取り込むとき：いまの画像を全部そろえる。使えないときは、あるだけ */
export function allImgs(id) { return pull(id).catch(function () { }).then(function () { return Object.assign({}, box(id).img); }); }
export function putImg(id, cid, src, name) {
  return shrink(src).then(function (u) { return teamApi(url(id), { list: [{ id: cid, img: u }] }).then(function () { var c = box(id); c.img[cid] = u; c.nm[cid] = name || ''; }); });
}
/** カードを削除したとき。元に戻したら putImg で入れ直すため、画像を返す */
export function dropImg(id, cid) { var c = box(id), u = c.img[cid]; if (!u) return ''; delete c.img[cid]; teamApi(url(id), { del: [cid] }).catch(function () { }); return u; }
function shrink(src) {
  return new Promise(function (ok, ng) {
    var im = new Image(), own = typeof src !== 'string', u = own ? URL.createObjectURL(src) : src, end = function () { if (own) URL.revokeObjectURL(u); };
    im.onload = function () {
      try {
        var k = Math.min(1, 640 / Math.max(im.naturalWidth, im.naturalHeight)), q = .74;
        for (var i = 0; i < 7; i++) {
          var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
          var g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
          var d = cv.toDataURL('image/jpeg', q); if (d.length <= 88000) { end(); return ok(d); }
          if (q > .5) q -= .12; else k *= .8;
        }
        throw new Error('画像が大きすぎます');
      } catch (e) { end(); ng(e); }
    };
    im.onerror = function () { end(); ng(new Error('画像を読み込めませんでした')); };
    im.src = u;
  });
}
