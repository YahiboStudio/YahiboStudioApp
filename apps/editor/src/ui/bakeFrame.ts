// @ts-nocheck
/* ================================================================
   プレビューと同じ描き方での書き出し（デスクトップ版。エフェクトページの強化 FX0）
   - どこを描くか：core/needFrame.ts に登録した機能のクリップが映っている間。「描画方法」が「プレビューと同じ」なら全部
   - その区間は、画面全体（下のトラックから一番上まで）を engine.ts の drawFrame で 1 コマずつ描き、中間の映像にする。
     書き出しには、いちばん上に重ねる 1 本の映像として渡す。重なり・調整レイヤー・トランジションも、プレビューと必ず同じになる
   - 映像の素材は、video 要素ではなく FFmpeg で順に取り出す（コマが正確で、落ちない）。エフェクトの前の絵を使うので、
     「raw-」を付けた、エフェクトなしの写しを用意して読む（書き出すプロジェクトには残さない）
   ================================================================ */
import { C, M, P, cEnd, vTracks } from './project';
import { DRAFT, E, NOBG, drawFrame, imgFor, setNoBg, trPairs, transAt } from './engine';
import { S } from './state';
import { feedSize, needsFrame, spans } from '../core/needFrame';
import { transView } from '../core/transObj';
import { mediaAt } from '../core/speed';
import { is3d, isAux } from '../core/scene3';
import { isModel } from '../core/model3';
import { skinIds } from '../core/skin3';
import { srcDims } from './tracking';
import { ready as psdReady } from './tachie';
import { maskWait } from './segment';
import { splitSpeedClips } from './exporter';
import { threeReady } from './three/load';
import { modelReady } from './three/model';
import { motsReady } from './three/mots';
import { flush3, pixels3 } from './three/render';
import { feedNote, holdHz, lagOn } from './srcFrames';

var RAW = 'raw-', INS = 'rawi-', TR = 'mxfull', NO = 1000;

/** 書き出すときに、フレームを描くクリップがあるか */
export function usesFrame() { return P.clips.some(needsFrame); }

/* 時刻 t に映っているクリップ（トランジションの間は、クリップの外にはみ出す分も）。pairs は trPairs() */
export function shown(t, pairs) {
  var to = transAt(t), vis = {}, below = {}, two = {}, out = [], has = {};
  vTracks().forEach(function (x, i) { if (x.hide) return; vis[x.id] = 1; if (to && i > to.ti) below[x.id] = 1; });
  pairs.forEach(function (q) { if (t >= q.w0 - 1e-9 && t < q.w1) two[q.a.id] = two[q.b.id] = 1; });
  var put = function (c) { if (c && !has[c.id]) { has[c.id] = 1; out.push(c); } };
  P.clips.forEach(function (c) {
    if (!vis[c.tr] || c.type === 'trans') return;
    var on = t >= c.start - 1e-9 && t < cEnd(c) || two[c.id];
    if (to && below[c.tr]) on = ['a', 'b'].some(function (k) { var v = transView(c, to.c.start, cEnd(to.c), k); return v && t >= v.start - 1e-9 && t < cEnd(v); });
    if (!on) return; put(c);
    /* 3D の面に貼るクリップは、画面に出ていなくても使う */
    if (is3d(c)) skinIds(c).forEach(function (id) { put(C(id)); });
  });
  return out;
}
/** 描く区間：[{ a, b（コマ）, use: { クリップの id: [初めのコマ, 終わりのコマ] } }] */
export function planFrames(from, to, fps, all) {
  var a = Math.round(from * fps), b = Math.round(to * fps), on = [], at = [], pairs = trPairs(); if (!all && !usesFrame()) return [];
  for (var f = a; f < b; f++) { var L = shown(f / fps + 1e-6, pairs); at.push(L); on.push(all || L.some(needsFrame)); }
  return spans(a, on, 15).map(function (r) {
    var use = {}; for (var f = r[0]; f < r[1]; f++) at[f - a].forEach(function (c) { var u = use[c.id] || (use[c.id] = [f, f + 1]); u[1] = f + 1; });
    return { a: r[0], b: r[1], use: use };
  });
}
/* 「画像・動画の合成」で重ねる動画（2 つ目からのエフェクトも） */
function inserts(c) {
  var L = [c.icM]; Object.keys(c.fxx || {}).forEach(function (k) { L.push(c.fxx[k] && c.fxx[k].icM); });
  return L.filter(function (id, i) { var m = id && M(id); return m && m.k === '映像' && m.url && !m.seq && L.indexOf(id) === i; });
}
/** three_begin に渡す内容：エフェクトの前の絵を読むための写しを足したもの（req は変えない） */
export function withRaw(req, fps, SG) {
  var add = [], seen = {};
  SG.forEach(function (s) {
    Object.keys(s.use).forEach(function (id) {
      var c = C(id), m = c && c.type === 'media' && M(c.m); if (!c || seen[id]) return; seen[id] = 1;
      if (m && m.k === '映像') {
        var o = { id: RAW + id, type: 'media', m: c.m, tr: c.tr, start: c.start, in: c.in, out: c.out };
        ['spd', 'sa', 'ms', 'rate', 'itp'].forEach(function (k) { if (c[k] != null) o[k] = c[k]; }); if (c.kf && (c.kf.spd || c.kf.trm)) o.kf = { spd: c.kf.spd, trm: c.kf.trm };
        if (holdHz(c)) o.hz = holdHz(c);
        add = add.concat(splitSpeedClips([o], fps));
      }
      /* 合成する動画は、クリップの頭から、終わったら初めに戻って繰り返す */
      inserts(c).forEach(function (mid) {
        var d = Math.max(0.1, +M(mid).d || 0), n = Math.min(2000, Math.ceil((c.out - c.in) / d));
        for (var i = 0; i < n; i++) add.push({ id: INS + id + '-' + mid + '~v' + i, type: 'media', m: mid, tr: c.tr, start: c.start + i * d, in: 0, out: Math.min(d, c.out - c.in - i * d) });
      });
    });
  });
  return add.length ? Object.assign({}, req, { project: Object.assign({}, req.project, { clips: req.project.clips.concat(add) }) }) : req;
}
function zoomOf(c) {
  var z = Math.max(0, +c.scale || (c.scale === 0 ? 0 : 100)); ((c.kf || {}).scale || []).forEach(function (k) { z = Math.max(z, +k.v || 0); });
  var r = +c.rsOn ? Math.max(Math.abs(+c.rsW || 100), Math.abs(+c.rsH || 100)) / 100 : 1; return z / 100 * r * (is3d(c) ? 1.5 : 1);
}
function imgReady(m) {
  var e = imgFor(m); if (e.complete) return null;
  return new Promise(function (ok) { var t = setTimeout(ok, 20000), f = function () { clearTimeout(t); ok(); }; e.addEventListener('load', f); e.addEventListener('error', f); });
}
/* 区間で使う、読み込みの要るもの（画像・立ち絵・3D モデル） */
function* gather(s, L) {
  var cs = Object.keys(s.use).map(C).filter(Boolean), txt = JSON.stringify(cs), i, j;
  for (i = 0; i < P.media.length; i++) { var m = P.media[i]; if (m.k === '画像' && txt.indexOf('"' + m.id + '"') >= 0) { if (m.psd) yield psdReady(m); else if (m.url) yield imgReady(m); } }
  for (j = 0; j < cs.length; j++) for (var c = cs[j], n = 0; c && n < 32; c = c.par ? C(c.par) : null, n++) { var q = M(c.m); if (isModel(c) && q) { yield modelReady(L, q); yield motsReady(c); } }
}

/** 区間 SG を描いて、書き出しの内容 req を書き換える。
    o：{ alpha 背景を透明に（ネストしたシーケンス）, all 全部の区間を描く }。io・each は three/export3.ts と同じ */
export function* bakeFrames(req, fps, io, SG, o, each) {
  var W = req.width, H = req.height, proj = req.project, L = yield threeReady(), total = SG.reduce(function (n, s) { return n + s.b - s.a; }, 0), done = 0, rn = NO, made = [];
  var cv = document.createElement('canvas'); cv.width = W; cv.height = H; var cx = cv.getContext('2d');
  for (var si = 0; si < SG.length; si++) {
    var s = SG[si], Q = []; yield* gather(s, L);
    Object.keys(s.use).forEach(function (id) {
      var c = C(id), m = c && c.type === 'media' && M(c.m), u = s.use[id]; if (!c) return;
      var add = function (key, kind, md, zoom, dims) { if (!proj.media.some(function (x) { return x.id === md.id; })) return; var z = feedSize(dims[0], dims[1], W, H, zoom), v = document.createElement('canvas'); v.width = z[0]; v.height = z[1]; Q.push({ key: key, kind: kind, c: c, mid: md.id, a: u[0], b: u[1], z: z, v: v, x: v.getContext('2d'), n: 0, next: null }); };
      if (m && m.k === '映像' && (m.url || m.seq)) add(RAW + id, 'v', m, zoomOf(c), srcDims(c));
      inserts(c).forEach(function (mid) { var k = M(mid), r = String(k.res || '').split(/[×x]/); add(INS + id + '-' + mid, 'i', k, zoomOf(c), +r[0] && +r[1] ? [+r[0], +r[1]] : [W, H]); });
    });
    var n0 = NO + si, wr = null, hist = {}; yield io.out(n0);
    for (var fr = s.a; fr < s.b; fr++) {
      var t = fr / fps + 1e-6, feed = { v: {}, i: {}, h: hist }, i, q;
      /* 素材は、使う少し前に開く（長い区間でも、同時に開く数を増やさない） */
      for (i = 0; i < Q.length; i++) { q = Q[i]; if (!q.n && fr >= q.a - 12 && fr < q.b) { q.n = ++rn; yield io.layer(q.n, q.key, q.a, q.b, q.z); q.next = io.read(q.n); q.next.catch(function () {}); } }
      for (i = 0; i < Q.length; i++) {
        q = Q[i]; if (fr < q.a || fr >= q.b) continue;
        var b = yield q.next; if (!b || b.length !== q.z[0] * q.z[1] * 4) throw new Error('「' + (M(q.mid) || {}).n + '」の映像を読めませんでした');
        q.next = fr + 1 < q.b ? io.read(q.n) : null; if (q.next) q.next.catch(function () {});
        q.x.putImageData(new ImageData(new Uint8ClampedArray(b.buffer, b.byteOffset, b.length), q.z[0], q.z[1]), 0, 0);
        q.v._t = q.kind === 'v' ? mediaAt(q.c, q.c.in + (t - q.c.start)) : t;
        if (q.kind === 'v') { feed.v[q.c.id] = q.v; if (lagOn(q.c)) feedNote(hist, q.c, q.c.in + (t - q.c.start), q.v, fps); } else feed.i[q.mid + '|' + q.c.id] = q.v;
      }
      /* 人物・顔のマスク */
      var ms = Object.keys(s.use); for (i = 0; i < ms.length; i++) { var mc = C(ms[i]), u = s.use[ms[i]]; if (!mc || fr < u[0] || fr >= u[1]) continue; var lt = mediaAt(mc, mc.in + (t - mc.start)); if (mc.sg && mc.sgM) yield maskWait(mc.sg, lt); if (mc.fc && mc.fcM) yield maskWait(mc.fc, lt); }
      still(t, feed, !!o.alpha, function () { cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; cx.clearRect(0, 0, W, H); drawFrame(cx, W, H, t, null); flush3(L, cv, W, H); });
      var px = pixels3(W, H); yield wr; wr = io.write(n0, px); wr.catch(function () {}); done++; if (each && each(done / total) === false) throw new Error('中止しました');
    }
    yield wr; made.push({ s: s, path: yield io.done(n0) });
  }
  place(req, fps, made, o); return req;
}
/* 描いている間だけ、プレビューの状態を「止まっていて、エフェクトをすべて掛ける」にする。画面のプレビューには影響しない */
function still(t, feed, alpha, fn) {
  var k = { t: S.t.edit, p: E.playing, n: E.noFx, r: E.prevTr, d: DRAFT.on, b: NOBG };
  S.t.edit = t; E.playing = false; E.noFx = null; E.prevTr = null; DRAFT.on = false; E.feed = feed; setNoBg(alpha);
  try { fn(); } finally { S.t.edit = k.t; E.playing = k.p; E.noFx = k.n; E.prevTr = k.r; DRAFT.on = k.d; E.feed = null; setNoBg(k.b); }
}
/* できた映像を、いちばん上のトラックに置く。その区間に収まっているクリップは、もう描いてあるので、書き出しから抜く */
function place(req, fps, made, o) {
  var proj = req.project, v = {}, top = (proj.tracks || []).filter(function (x) { return x.kind === 'v' && !x.hide; })[0];
  proj.tracks.forEach(function (x) { if (x.kind === 'v') v[x.id] = 1; });
  /* 一番上のトラックのトラックマットは、形に使うトラックがないので効かない。上に 1 本足しても効かないままにする */
  if (top && req.mattes) P.clips.forEach(function (c) { if (c.tr === top.id) delete req.mattes[c.id]; });
  proj.clips = proj.clips.filter(function (c) {
    if (!v[c.tr]) return true; if (o.all) return false; if (c.type === 'trans') return true;
    var e = c.start + (c.out - c.in); return !made.some(function (q) { return c.start >= q.s.a / fps - 1e-6 && e <= q.s.b / fps + 1e-6; });
  });
  proj.tracks = [{ id: TR, kind: 'v' }].concat(proj.tracks);
  made.forEach(function (q, i) {
    var id = 'mxfull' + i, d = (q.s.b - q.s.a) / fps;
    proj.media.push({ id: id, n: '描いた映像', k: '映像', d: d, path: q.path, file: 1, noAudio: 1, w: req.width, h: req.height, col: [] });
    proj.clips.push({ id: id, type: 'media', m: id, tr: TR, start: q.s.a / fps, in: 0, out: d });
  });
}
