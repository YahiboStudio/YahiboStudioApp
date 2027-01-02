// @ts-nocheck
/* ================================================================
   3D の書き出し（デスクトップ版）：プレビューと同じ描画でコマを作り、中間ファイルにする。
   書き出しの本体（matsuko-core）には、3D のクリップの代わりに、そのファイルをふつうの映像として渡す
   ================================================================ */
import { C, M, P, T, cEnd } from '../project';
import { is3d, isAux } from '../../core/scene3';
import { flat3, scene3, skinAt } from './scene';
import { hidden3, skinIds } from '../../core/skin3';
import { isSolid } from '../../core/solid';
import { threeReady } from './load';
import { modelReady } from './model';
import { motsReady } from './mots';
import { isModel } from '../../core/model3';
import { flush3, free3, pixels3 } from './render';
import { mattesAt, pairAt, transAt } from '../engine';
import { blendOp } from '../../core/blend';
import { mixTransition } from '../transitions';
import { transView } from '../../core/transObj';

export function uses3() { return P.clips.some(is3d); }
/**
 * 書き出す範囲で、先に描いておくもの。engine.ts の drawFrame・drawTracks と同じ順に、区間ごとに調べる
 *   { a, b（フレーム）, tr 置くトラック, list（下から上へ）, own（合成モード・トラックマットを引き継ぐクリップ）,
 *     side トランジションのオブジェクトの a・b と、その範囲 s・e（秒）, pair つなぎ目のトランジション }
 */
export function plan3(from, to, fps, skip) {
  var f = function (s) { return Math.round(s * fps); }, a = f(from), b = f(to), cut = {}, out = [], open = {}, HD = hidden3(P.clips);
  var vis = {}; P.tracks.forEach(function (x) { if (x.kind === 'v' && !x.hide) vis[x.id] = 1; });
  var add = function (s) { var n = f(s); if (n > a && n < b) cut[n] = 1; };
  (skip || []).forEach(function (r) { [r.a, r.b].forEach(function (n) { if (n > a && n < b) cut[n] = 1; }); });
  cut[a] = cut[b] = 1; P.clips.forEach(function (c) { if (!vis[c.tr]) return; add(c.start); add(cEnd(c)); if (c.xin) { var q = pairAt(c.start, c.tr); if (q) { add(q.w0); add(q.w1); } } });
  var k = Object.keys(cut).map(Number).sort(function (x, y) { return x - y; });
  for (var i = 0; i + 1 < k.length; i++) {
    if (skip && skip.some(function (r) { return k[i] >= r.a && k[i] < r.b; })) { open = {}; continue; }
    var A = k[i], B = k[i + 1], mid = (A + B) / 2 / fps, now = {}, obj = transAt(mid), MT = mattesAt(mid), L = obj ? obj.L : P.tracks.filter(function (x) { return x.kind === 'v'; });
    var put = function (o) {
      o.skin = []; o.list.forEach(function (c) { skinIds(c).forEach(function (id) { if (o.skin.indexOf(id) < 0 && skinAt(id, mid)) o.skin.push(id); }); });
      o.a = A; o.b = B; var key = [o.tr, o.side || '', o.pair ? 'x' : '', o.own ? 1 : 0].concat(o.list.map(function (c) { return c.id; }), '+', o.skin).join('|'), was = open[key];
      if (was && was.b === A) { was.b = B; o = was; } else out.push(o); now[key] = o;
    };
    var walk = function (tracks, side) {
      var view = side ? function (c) { return transView(c, obj.c.start, cEnd(obj.c), side); } : null, cur = [];
      var base = function (o) { if (side) { o.side = side; o.s = obj.c.start; o.e = cEnd(obj.c); } put(o); }, flush = function () { if (cur.length) base({ tr: cur[0].tr, list: cur }); cur = []; };
      tracks.slice().reverse().forEach(function (tr) {
        if (tr.hide) return; var mat = MT.on[tr.id] || MT.use[tr.id]; if (mat) flush();
        var q = side ? null : pairAt(mid, tr.id);
        if (q) { flush(); if (is3d(q.a) || is3d(q.b)) base({ tr: tr.id, list: [q.a, q.b], pair: q, own: [q.a, q.b].filter(function (c) { return mid >= c.start && mid < cEnd(c); })[0] }); }
        P.clips.forEach(function (c0) {
          if (c0.tr !== tr.id || c0.type === 'trans' || q && (c0 === q.a || c0 === q.b)) return; var c = view ? view(c0) : c0;
          if (!c || mid < c.start || mid >= cEnd(c) || isAux(c) || HD[c.id]) return;
          if (!is3d(c)) { flush(); return; }
          if (mat || blendOp(c.bm)) { flush(); base({ tr: tr.id, list: [c0], own: c0 }); } else cur.push(c0);
        });
        if (mat) flush();
      });
      flush();
    };
    if (obj) { walk(L.slice(obj.ti + 1), 'a'); walk(L.slice(obj.ti + 1), 'b'); walk(L.slice(0, obj.ti + 1), null); } else walk(L, null);
    open = now;
  }
  return out;
}
/* 書き出しの本体に渡すクリップの時刻。トランジションのオブジェクトの A・B の選び方（trans_view）に、余計なものが掛からないように、端をわずかにずらす */
function spanOf(s, fps) {
  var a = s.a / fps, b = s.b / fps, S = a, E = b, G = 2e-6;
  if (s.side === 'a') { S = s.s; E = s.e; } else if (s.side === 'b') { S = s.s + G; E = s.e + 2 * G; }
  else P.clips.forEach(function (c) { if (c.type !== 'trans') return; var e = cEnd(c); if (Math.round(e * fps) === s.a) S = Math.max(S, e + G); if (Math.round(c.start * fps) === s.b) E = Math.min(E, c.start); });
  return { start: S, in: S - a, out: E - a };
}
/** io：{ layer(n, clip, a, b), read(n) → Uint8Array, out(n), write(n, bytes), done(n) → 場所 }。
    draw(cx, W, H, clip, t)：テロップ・画像の絵。each(進み具合 0〜1) が false を返したら中止 */
function* bake(req, fps, io, draw, each, skip) {
  var S = plan3(req.from, req.to, fps, skip), W = req.width, H = req.height, proj = req.project, mixC = {}, sheetOf = function (k) { var v = mixC[k] || (mixC[k] = document.createElement('canvas')); v.width = W; v.height = H; var x = v.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, W, H); return v; }; if (!S.length) return req;
  var L = yield threeReady(), total = S.reduce(function (n, s) { return n + s.b - s.a; }, 0), done = 0, rn = 0, made = [];
  for (var si = 0; si < S.length; si++) {
    var s = S[si], lay = []; free3('x');
    /* 面に貼るクリップ（s.skin）の絵も、いっしょに用意する。合わせ方の決まりは scene.ts の skinOf */
    var all = s.list.concat(s.skin.map(C).filter(function (c) { return s.list.indexOf(c) < 0; }));
    for (var i = 0; i < all.length; i++) {
      var c = all[i], m = c.type === 'media' ? M(c.m) : null;
      if (isModel(c)) { if (m) { yield modelReady(L, m); yield motsReady(c); } lay.push({ c: c, s: 1 }); }
      else if (m && m.k === '映像') { yield io.layer(++rn, c.id, s.a, s.b); lay.push({ c: c, n: rn }); }
      else if (isSolid(c)) lay.push({ c: c, s: 1 });
      else { var v = document.createElement('canvas'); v.width = W; v.height = H; lay.push({ c: c, v: v }); }
    }
    /* 物を手に付けているときは、そのキャラクターの骨も使う（画面に出ていなくても） */
    for (var hi = 0; hi < s.list.length; hi++) for (var hc = s.list[hi], hn = 0; hc && hn < 32; hc = hc.par ? C(hc.par) : null, hn++) { var hp = hc.parb && C(hc.par), hm = hp && M(hp.m); if (hm && hm.glb) { yield modelReady(L, hm); yield motsReady(hp); } }
    yield io.out(si);
    /* 次のコマの読み込みと、前のコマの書き込みは、描いている間に進める */
    var ask = function () { return Promise.all(lay.map(function (q) { return q.n ? io.read(q.n) : null; })); }, next = ask(), wr = null;
    for (var fr = s.a; fr < s.b; fr++) {
      var t = fr / fps + 1e-6, got = yield next; next = fr + 1 < s.b ? ask() : null; if (next) next.catch(function () {});
      var src = function (c) {
        var j = lay.findIndex(function (q) { return q.c.id === c.id; }), q = lay[j];
        if (q.n) { if (!got[j] || !got[j].length) throw new Error('3D に置く映像を読めませんでした'); return { data: got[j], width: W, height: H }; }
        var x = q.v.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, W, H); draw(x, W, H, flat3(c), t); return q.v;
      };
      var view = s.side ? function (c) { return transView(c, s.s, s.e, s.side); } : null, shot = function (list, o) { var r = scene3(L, view ? list.map(view) : list, t, W, H, src, draw, Object.assign({ pre: 'x', view: view }, o)); if (!r) throw new Error('この環境では 3D を描けません（WebGL が使えません）'); return r; };
      if (s.pair) {
        /* つなぎ目のトランジション：前と後ろを、それぞれ黒の上に描いてから切り替える（engine.ts の drawPair と同じ） */
        var p = s.pair, two = [p.a, p.b].map(function (c, n) { var v = sheetOf(n); v.getContext('2d').drawImage(shot([c], { pre: 'x' + n, std: !is3d(c) }), 0, 0); return v; }), mx = sheetOf('m');
        mixTransition(mx.getContext('2d'), p.k, two[0], two[1], Math.max(0, Math.min(1, (t - p.w0) / p.d)), W, H, p.b.xc); flush3(L, mx, W, H);
      } else flush3(L, shot(s.list, {}), W, H);
      var px = pixels3(W, H); yield wr; wr = io.write(si, px); wr.catch(function () {}); done++; if (each && each(done / total) === false) throw new Error('中止しました');
    }
    yield wr; made.push({ s: s, path: yield io.done(si) });
  }
  free3('x');
  /* 3D のクリップとカメラ・ヌルを、できた映像に置き換える。相手が 3D のトランジションは、もう掛かっているので外す（できた映像を、同じトラックのいちばん上に重ねる） */
  var drop = {}, cutx = {}, HD = hidden3(P.clips); P.clips.forEach(function (c) { if ((is3d(c) || isAux(c) || HD[c.id]) && T(c.tr)) drop[c.id] = 1; }); S.forEach(function (s) { if (s.pair) cutx[s.pair.b.id] = 1; });
  var root = function (c) { return String(c.id).split('~')[0]; };
  proj.clips = proj.clips.filter(function (c) { return !drop[root(c)]; }); proj.clips.forEach(function (c) { if (cutx[root(c)]) delete c.xin; });
  made.forEach(function (q, i) {
    var s = q.s, id = 'three' + i, n = { id: id, type: 'media', m: id, tr: s.tr };
    Object.assign(n, spanOf(s, fps)); if (s.own && s.own.bm && !s.pair) n.bm = s.own.bm;
    if (s.own && req.mattes && req.mattes[s.own.id]) { req.mattes[id] = req.mattes[s.own.id]; if (s.own.bm) n.bm = s.own.bm; }
    proj.media.push({ id: id, n: '3D', k: '映像', d: (s.b - s.a) / fps, path: q.path, file: 1, w: W, h: H, col: [] });
    proj.clips.push(n);
  });
  return req;
}
/** run：P を使う処理を包む（ネストしたシーケンスを書き出すとき）。await の間は、P を元に戻しておく */
export function bake3(req, fps, io, draw, each, run, skip) { return drive(function () { return bake(req, fps, io, draw, each, skip); }, run); }
/** make() が作る、途中で待つ処理（yield で Promise を渡す）を最後まで進める */
export async function drive(make, run) {
  var go = run || function (f) { return f(); }, g = go(make), v, bad = false;
  for (;;) {
    var r = go(function () { return bad ? g.throw(v) : g.next(v); }); if (r.done) return r.value;
    bad = false; try { v = await r.value; } catch (e) { v = e; bad = true; }
  }
}
