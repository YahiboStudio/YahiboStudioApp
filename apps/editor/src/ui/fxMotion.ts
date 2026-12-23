// @ts-nocheck
/* ================================================================
   動きのエフェクト：リピーター・残像・ランダムな揺れ・音に反応。
   絵そのものは変えず、「どこに、どの大きさ・向き・濃さで置くか」を時刻から決める（motionLayers）。
   プレビューは、同じクリップを何度か描く。書き出しは、1 フレームごとの値をキーフレームに焼き込んだクリップ（個数分）に直す（bakeMotion）
   ================================================================ */
import { valueAt } from '../core/keyframes';
import { simplify } from '../core/pix';
import { fval, fxnKeys, fxnOn } from './fxNew';
import { fxEval } from './fxkf';
import { audioLevel } from './fxAudio';

var IDS = ['zrp', 'zec', 'zwg', 'zau'], P5 = ['x', 'y', 'scale', 'rot', 'op'];
export function hasMotionFx(c) { return !!c && (c.type === 'media' || c.type === 'title') && IDS.some(function (u) { return fxnOn(c, u); }); }

/* なめらかな乱数（−1〜1）：速さの違う波を重ねる */
function wob(t, s) { return (Math.sin(t * 6.2832 + s * 1.7) + 0.7 * Math.sin(t * 6.2832 * 1.73 + s * 2.9 + 1) + 0.5 * Math.sin(t * 6.2832 * 0.61 + s * 4.3 + 2)) / 2.2; }

/* 1 つの時刻の動き（揺れと音の反応を足したもの） */
function baseAt(c, T) {
  var m = {}; P5.forEach(function (p) { m[p] = valueAt(c, p, T); });
  if (fxnOn(c, 'zwg')) {
    var e = fxEval(c, T), t = (T - c.start) * fval(e, 'zwgF'), s = +fval(e, 'zwgE') * 7.3, a = +fval(e, 'zwgP'), r = +fval(e, 'zwgR'), z = +fval(e, 'zwgS');
    m.x += wob(t, s) * a / 19.2; m.y += wob(t, s + 11) * a / 10.8; m.rot += wob(t, s + 23) * r;
    m.scale *= 1 + wob(t, s + 37) * z / 100;
    if (+fval(e, 'zwgZ')) m.scale *= 1 + 2 * a / 1080 + Math.sin(Math.min(90, r) * Math.PI / 180) * 1.78 + z / 100;
  }
  if (fxnOn(c, 'zau')) {
    var q = fxEval(c, T), v = audioLevel(T, +fval(q, 'zauG') / 100, +fval(q, 'zauR')) * fval(q, 'zauA') / 100, k = fval(q, 'zauT');
    if (k === 'scale') m.scale *= Math.max(0, 1 + v); else if (k === 'op') m.op = Math.max(0, Math.min(100, v < 0 ? m.op * (1 + v) : m.op * Math.min(1, v))); else if (k === 'y') m.y -= v * 50; else m.rot += v * 90;
  }
  return m;
}
/** 置く場所の一覧（先頭がいちばん手前）。asp は画面の横÷縦 */
export function motionLayers(c, T, asp) {
  var e = fxEval(c, T), out = [], en = fxnOn(c, 'zec') ? Math.round(+fval(e, 'zecN')) : 0, ed = +fval(e, 'zecD'), eo = fval(e, 'zecO') / 100;
  var rp = fxnOn(c, 'zrp'), n = rp ? Math.max(1, Math.round(+fval(e, 'zrpN'))) : 1, ty = fval(e, 'zrpT'), C = Math.max(1, Math.round(+fval(e, 'zrpC'))), X = +fval(e, 'zrpX'), Y = +fval(e, 'zrpY'), D = +fval(e, 'zrpD'), sc = fval(e, 'zrpS') / 100, lo = fval(e, 'zrpO') / 100;
  for (var j = 0; j <= en; j++) for (var i = 0; i < n; i++) {
    var m = baseAt(c, T - j * ed - i * D); m.op *= Math.pow(eo, j);
    if (rp) {
      if (ty === 'circle') { var a = (i / n * 360 + +fval(e, 'zrpA')) * Math.PI / 180, R = +fval(e, 'zrpQ'); m.x += Math.sin(a) * R / asp; m.y -= Math.cos(a) * R; if (+fval(e, 'zrpF')) m.rot += a * 180 / Math.PI; }
      else if (ty === 'grid') { var rows = Math.ceil(n / C), cols = Math.min(n, C); m.x += (i % C - (cols - 1) / 2) * X; m.y += (Math.floor(i / C) - (rows - 1) / 2) * (Y || X * asp); }
      else { m.x += i * X; m.y += i * Y; }
      m.rot += i * fval(e, 'zrpR'); m.scale *= Math.pow(sc, i); if (n > 1) m.op *= 1 + (lo - 1) * i / (n - 1);
    }
    out.push(m);
  }
  return out;
}
/** 動きのエフェクトとキーフレームを除き、決まった位置に置くクリップの写し（エフェクトのキーフレームは残す） */
export function layerClip(c, m) {
  var o = Object.assign({}, c, m); IDS.forEach(function (u) { fxnKeys(u).forEach(function (k) { delete o[k]; }); });
  delete o.kfRep;
  if (c.kf) { o.kf = {}; Object.keys(c.kf).forEach(function (k) { if (P5.indexOf(k) < 0 && IDS.indexOf(k.slice(0, 3)) < 0) o.kf[k] = c.kf[k]; }); if (!Object.keys(o.kf).length) delete o.kf; }
  return o;
}
/** 書き出し：動きのエフェクトを、キーフレームの付いたクリップに直す */
export function bakeMotion(clips, fps, asp) {
  var out = [];
  clips.forEach(function (c) {
    if (!hasMotionFx(c)) { out.push(c); return; }
    var nf = Math.max(1, Math.ceil((c.out - c.in) * fps)), F = [], n = 0, i;
    for (i = 0; i <= nf; i++) { F.push(motionLayers(c, c.start + Math.min(i / fps, c.out - c.in), asp)); n = Math.max(n, F[i].length); }
    /* 奥のものから並べる。もとのクリップ（0 番）は id をそのまま使う */
    for (var L = n - 1; L >= 0; L--) {
      var o = JSON.parse(JSON.stringify(layerClip(c, {}))), last = null; o.kf = o.kf || {};
      P5.forEach(function (p) {
        var v = F.map(function (f) { var m = f[L]; if (m) last = m; return m ? m[p] : p === 'op' ? 0 : last ? last[p] : f[0][p]; }), tol = p === 'rot' ? 0.02 : 0.01, at = simplify(v, tol);
        if (at.length === 2 && Math.abs(v[at[0]] - v[at[1]]) <= tol) { o[p] = +v[0].toFixed(4); return; }
        o.kf[p] = at.map(function (q) { return { t: +(c.in + q / fps).toFixed(5), v: +v[q].toFixed(4), e: 'linear' }; });
      });
      /* テロップは、動きを付けない 1 枚の画像を個数分重ねるので、必ずキーフレームの形にする */
      if (c.type === 'title') P5.forEach(function (p) { if (!o.kf[p]) o.kf[p] = [{ t: c.in, v: o[p] }]; });
      if (!Object.keys(o.kf).length) delete o.kf;
      if (L) { o.id = c.id + '~r' + L; o.out -= 0.002; delete o.xin; delete o.xa; delete o.link; }
      out.push(o);
    }
  });
  return out;
}
