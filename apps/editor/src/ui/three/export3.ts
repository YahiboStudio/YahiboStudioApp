// @ts-nocheck
/* ================================================================
   3D の書き出し（デスクトップ版）：プレビューと同じ描画でコマを作り、中間ファイルにする。
   書き出しの本体（matsuko-core）には、3D のクリップの代わりに、そのファイルをふつうの映像として渡す
   ================================================================ */
import { M, P, T, cEnd } from '../project';
import { camAt, groups3, is3d, isCam } from '../../core/scene3';
import { camClip, flat3, place3 } from './scene';
import { isSolid } from '../../core/solid';
import { solidItems } from './solid';
import { threeReady } from './load';
import { free3, pixels3, render3 } from './render';

export function uses3() { return P.clips.some(is3d); }
/** 書き出す範囲を、3D のまとまりが変わらない区間に分ける → [{ a, b（フレーム）, list（下から上へ）}] */
export function plan3(from, to, fps) {
  var f = function (s) { return Math.round(s * fps); }, a = f(from), b = f(to), cut = {}, out = [];
  var tr = P.tracks.filter(function (x) { return x.kind === 'v' && !x.hide; }).reverse(), ok = {}; tr.forEach(function (x) { ok[x.id] = 1; });
  cut[a] = cut[b] = 1; P.clips.forEach(function (c) { if (ok[c.tr]) [f(c.start), f(cEnd(c))].forEach(function (n) { if (n > a && n < b) cut[n] = 1; }); });
  var k = Object.keys(cut).map(Number).sort(function (x, y) { return x - y; });
  for (var i = 0; i + 1 < k.length; i++) {
    var mid = (k[i] + k[i + 1]) / 2 / fps, shown = [];
    tr.forEach(function (x) { P.clips.forEach(function (c) { if (c.tr === x.id && !isCam(c) && c.start <= mid && mid < cEnd(c)) shown.push(c); }); });
    groups3(shown, is3d).forEach(function (g) { out.push({ a: k[i], b: k[i + 1], list: g }); });
  }
  return out;
}
/** io：{ layer(n, clip, a, b), read(n) → Uint8Array, out(n), write(n, bytes), done(n) → 場所 }。
    draw(cx, W, H, clip, t)：テロップ・画像の絵。each(進み具合 0〜1) が false を返したら中止 */
export async function bake3(req, fps, io, draw, each) {
  var S = plan3(req.from, req.to, fps), W = req.width, H = req.height, proj = req.project; if (!S.length) return req;
  var L = await threeReady(), total = S.reduce(function (n, s) { return n + s.b - s.a; }, 0), done = 0, rn = 0, made = [];
  for (var si = 0; si < S.length; si++) {
    var s = S[si], lay = []; free3('x');
    for (var i = 0; i < s.list.length; i++) {
      var c = s.list[i], m = c.type === 'media' ? M(c.m) : null;
      if (m && m.k === '映像') { await io.layer(++rn, c.id, s.a, s.b); lay.push({ c: c, n: rn }); }
      else if (isSolid(c)) lay.push({ c: c, s: 1 });
      else { var v = document.createElement('canvas'); v.width = W; v.height = H; lay.push({ c: c, v: v }); }
    }
    await io.out(si);
    /* 次のコマの読み込みと、前のコマの書き込みは、描いている間に進める */
    var ask = function () { return Promise.all(lay.map(function (q) { return q.n ? io.read(q.n) : null; })); }, next = ask(), wr = null;
    for (var fr = s.a; fr < s.b; fr++) {
      var t = fr / fps + 1e-6, got = await next; next = fr + 1 < s.b ? ask() : null; if (next) next.catch(function () {});
      var items = []; lay.forEach(function (q, j) {
        if (q.s) { items = items.concat(solidItems(L, q.c, t, W, H, draw)); return; }
        var src = q.v;
        if (q.n) { if (!got[j] || !got[j].length) throw new Error('3D に置く映像を読めませんでした'); src = { data: got[j], width: W, height: H }; }
        else { var x = q.v.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); draw(x, W, H, flat3(q.c), t); }
        items.push(place3(q.c, t, W, H, src, 'x' + j));
      });
      if (!render3(L, items, camAt(camClip(t), t, W / H), W, H)) throw new Error('この環境では 3D を描けません（WebGL が使えません）');
      var px = pixels3(W, H); await wr; wr = io.write(si, px); wr.catch(function () {}); done++; if (each && each(done / total) === false) throw new Error('中止しました');
    }
    await wr; made.push({ s: s, path: await io.done(si) });
  }
  free3('x');
  /* 3D のクリップとカメラを、できた映像に置き換える */
  var drop = {}; P.clips.forEach(function (c) { if ((is3d(c) || isCam(c)) && T(c.tr)) drop[c.id] = 1; });
  proj.clips = proj.clips.filter(function (c) { return !drop[String(c.id).split('~')[0]]; });
  made.forEach(function (q, i) {
    var d = (q.s.b - q.s.a) / fps, id = 'three' + i;
    proj.media.push({ id: id, n: '3D', k: '映像', d: d, path: q.path, file: 1, w: W, h: H, col: [] });
    proj.clips.push({ id: id, type: 'media', m: id, tr: q.s.list[0].tr, start: q.s.a / fps, in: 0, out: d });
  });
  return req;
}
