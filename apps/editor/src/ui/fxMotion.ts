// @ts-nocheck
/* ================================================================
   動きのエフェクト：リピーター・残像・ランダムな揺れ・音に反応。
   絵そのものは変えず、「どこに、どの大きさ・向き・濃さで置くか」を時刻から決める（motionLayers）。
   プレビューは、同じクリップを何度か描く。書き出しは、1 フレームごとの値をキーフレームに焼き込んだクリップ（個数分）に直す（bakeMotion）
   ================================================================ */
import { rawAt, valueAt } from '../core/keyframes';
import { ID, applyS, invS, isSim, loops2, mulS } from '../core/link2';
import { bakeExprs, withAsp } from './link';
import { C } from './project';
import { simplify } from '../core/pix';
import { fval, fxnKeys, fxnOn } from './fxNew';
import { fxEval } from './fxkf';
import { audioLevel } from './fxAudio';
import { isPath } from '../core/maskPath';
import { ruler } from '../core/pathOps';
import { seqWH } from './projectSettings';
import { heldSec, holdHz, holdT, lagOn } from './srcFrames';

var IDS = ['zrp', 'zec', 'zwg', 'zau', 'zmp'], P5 = ['x', 'y', 'scale', 'rot', 'op'];
export function hasMotionFx(c) { return !!c && (c.type === 'media' || c.type === 'title') && (hasPa(c) || IDS.some(function (u) { return fxnOn(c, u); })); }
/** 2D の親に付いている（または、親を解除したあとの置き方が残っている） */
export function hasPa(c) { return !!c && (!!c.pa || isSim(c.pam)); }

/* なめらかな乱数（−1〜1）：速さの違う波を重ねる */
function wob(t, s) { return (Math.sin(t * 6.2832 + s * 1.7) + 0.7 * Math.sin(t * 6.2832 * 1.73 + s * 2.9 + 1) + 0.5 * Math.sin(t * 6.2832 * 0.61 + s * 4.3 + 2)) / 2.2; }

/* ---------- パスに沿って移動（zmp） ----------
   zmpP：パス（クリップの位置を中心にした、画面に対する %）。クリップの位置 X・Y は、パス全体の位置になる */
var RUL = new Map();
/** 初めのパス：左から右へ、ゆるい S 字 */
export var MOVE_PATH = [-30, 12, 0, 0, 14, -34, 30, -12, -14, 34, 0, 0];
function pathAdd(c, T) {
  var e = fxEval(c, T), p = isPath(e.zmpP) ? e.zmpP : MOVE_PATH, z = seqWH(), ar = z[0] / z[1], key = ar + (+e.zmpO ? 'c' : 'o') + p.join(), r = RUL.get(key);
  if (!r) { r = ruler({ p: p.map(function (v, i) { return i % 2 ? v : v * ar; }), o: !+e.zmpO }); if (RUL.size > 400) RUL.clear(); RUL.set(key, r); }
  var q = r.at(r.L * fval(e, 'zmpV') / 100); return { x: q.x / ar, y: q.y, rot: +fval(e, 'zmpR') ? q.a * 180 / Math.PI + +fval(e, 'zmpA') : 0 };
}
/** パスの分を位置・回転に足したクリップの写し（選択の枠・パスの表示が、見えている絵に合うように） */
export function pathFlat(c, T) {
  var zm = c && fxnOn(c, 'zmp'), pr = hasPa(c); if (!c || !(c.type === 'media' || c.type === 'title') || !zm && !pr && !c.xpr) return c; c = fxEval(c, T);
  var m = {}; P5.forEach(function (p) { m[p] = valueAt(c, p, T); }); if (zm) { var a = pathAdd(c, T); m.x += a.x; m.y += a.y; m.rot += a.rot; } if (pr) paPut(c, m, T);
  var o = Object.assign({}, c, m, { zmpOn: 0 }); delete o.pa; delete o.pam; delete o.xpr;
  if (c.kf) { o.kf = Object.assign({}, c.kf); P5.forEach(function (p) { delete o.kf[p]; }); } return o;
}

/* ---------- 2D の親子（core/link2.ts） ---------- */
function ratio() { var z = seqWH(); return z[0] / z[1]; }
var DEEP = 0;
/** クリップの、画面での置き方 [横, 縦, 大きさ, 回転]（高さ 100 の単位。揺れ・パス・親の動きを含む） */
export function simAt(c, T) { if (DEEP > 32) return ID; DEEP++; try { var m = baseAt(c, T); return [m.x * ratio(), m.y, m.scale / 100, m.rot]; } finally { DEEP--; } }
/** 親からの動き。クリップの位置・大きさ・回転の前に掛ける */
export function paSim(c, T) { var s = isSim(c.pam) ? c.pam : ID, p = c.pa && c.pa !== c.id ? C(c.pa) : null; return p ? mulS(simAt(p, T), s) : s; }
function paPut(c, m, T) { var s = paSim(c, T), r = ratio(), p = applyS(s, m.x * r, m.y); m.x = p[0] / r; m.y = p[1]; m.scale *= s[2]; m.rot += s[3]; }
/** 親にできるクリップか */
export function canPa(p) { return !!p && (p.type === 'media' || p.type === 'title' && p.st !== 'credit' || p.type === 'adj' && !!p.nul); }
/** 親を付ける（いまの見た目は変えない）。付けられないときは false */
export function bind2(c, id, T) {
  var p = C(id); if (!canPa(p) || loops2(id, c.id, C)) return false; var now = paSim(c, T), q = invS(simAt(p, T)); if (!q) return false;
  c.pa = id; c.pam = mulS(q, now).map(function (v) { return +v.toFixed(6); }); return true;
}
/** 親を解除する（いまの見た目は変えない）。動きのないクリップは位置・拡大率・回転の値に直し、動きのあるものは置き方だけを残す */
export function release2(c, T) {
  if (!hasPa(c)) return; var s = paSim(c, T), K = ['x', 'y', 'scale', 'rot'], m = {}; delete c.pa; delete c.pam;
  if (K.some(function (k) { return c.kf && c.kf[k] && c.kf[k].length || c.xpr && (c.xpr[k] || c.xpr['@pos']); }) || fxnOn(c, 'zmp')) { if (Math.abs(s[0]) + Math.abs(s[1]) + Math.abs(s[2] - 1) + Math.abs(s[3]) > 1e-4) c.pam = s.map(function (v) { return +v.toFixed(6); }); return; }
  K.forEach(function (k) { m[k] = valueAt(c, k, T); }); c.pam = s; paPut(c, m, T); delete c.pam; c.x = +m.x.toFixed(3); c.y = +m.y.toFixed(3); c.scale = +m.scale.toFixed(3); c.rot = +m.rot.toFixed(3);
}

/* 1 つの時刻の動き（揺れと音の反応を足したもの） */
function baseAt(c, T) {
  var m = {}; P5.forEach(function (p) { m[p] = valueAt(c, p, T); });
  if (fxnOn(c, 'zmp')) { var pa = pathAdd(c, T); m.x += pa.x; m.y += pa.y; m.rot += pa.rot; }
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
  if (hasPa(c)) paPut(c, m, T);
  return m;
}
/** 置く場所の一覧（先頭がいちばん手前）。asp は画面の横÷縦 */
export function motionLayers(c, T, asp) {
  var e = fxEval(c, T), out = [], en = fxnOn(c, 'zec') ? Math.round(+fval(e, 'zecN')) : 0, ed = +fval(e, 'zecD'), eo = fval(e, 'zecO') / 100;
  var rp = fxnOn(c, 'zrp'), n = rp ? Math.max(1, Math.round(+fval(e, 'zrpN'))) : 1, ty = fval(e, 'zrpT'), C = Math.max(1, Math.round(+fval(e, 'zrpC'))), X = +fval(e, 'zrpX'), Y = +fval(e, 'zrpY'), D = +fval(e, 'zrpD'), sc = fval(e, 'zrpS') / 100, lo = fval(e, 'zrpO') / 100;
  var lp = lagOn(c);
  for (var j = 0; j <= en; j++) for (var i = 0; i < n; i++) {
    var m = baseAt(c, T - j * ed - i * D); m.op *= Math.pow(eo, j);
    /* 中身も遅らせるとき：クリップが始まる前の絵は出さない */
    if (j && lp) { m.lag = j * ed; if (T - j * ed < c.start - 1e-6) m.op = 0; }
    if (j) m.ech = 1;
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
/* 残像の重ね方 */
var ECB = { add: 1, screen: 1, lighten: 1, darken: 1 };
/** 残像の 1 枚に使う合成モード（重ね方が加算などのとき。なければ null） */
export function echoBm(c, m) { var b = m.ech ? fval(c, 'zecB') : null; return ECB[b] ? b : null; }
/** 描く順（奥から手前）に並べた番号。0 番がもとのクリップ */
export function paintOrder(c, n) { var L = []; for (var i = n - 1; i >= 0; i--) L.push(i); return fxnOn(c, 'zec') && fval(c, 'zecB') !== 'back' ? L.reverse() : L; }
/** コマ落とし：動き・エフェクトのキーフレームを、区切りごとに止まるキーフレームに直す（書き出し用） */
export function bakeHold(c, fps) {
  var f = holdHz(c); if (!f) return c; var o = Object.assign({}, c, { hz: f }); if (!+fval(c, 'zhdM') || !c.kf) return o;
  o.kf = {}; Object.keys(c.kf).forEach(function (k) {
    var l = c.kf[k]; if (!l || !l.length || k === 'trm' || k === 'spd' || l[0].q || l.length < 2 && !c.kfRep || typeof l[0].v !== 'number') { o.kf[k] = l; return; }
    var L = [], s = Math.max(c.in, heldSec(c, c.in)), z = null;
    for (var i = 0; s < c.out && i < 20000; i++) { var v = +rawAt(c, k, c.start + Math.max(c.in, s) - c.in).toFixed(4); if (v !== z) { L.push({ t: +Math.max(c.in, s).toFixed(5), v: v, e: 'hold' }); z = v; } s = heldSec(c, s + 1 / f + 1e-3 / f); }
    o.kf[k] = L;
  });
  delete o.kfRep; return o;
}
/** 動きのエフェクトとキーフレームを除き、決まった位置に置くクリップの写し（エフェクトのキーフレームは残す） */
export function layerClip(c, m, T) {
  if (T != null) c = withAsp(c, T);
  var o = Object.assign({}, c, m); delete o.lag; delete o.ech; if (m.lag) o._lag = m.lag; IDS.forEach(function (u) { fxnKeys(u).forEach(function (k) { delete o[k]; }); });
  delete o.kfRep; delete o.pa; delete o.pam;
  if (c.xpr) { o.xpr = {}; Object.keys(c.xpr).forEach(function (k) { if (P5.indexOf(k) < 0 && k !== '@pos' && IDS.indexOf(k.slice(0, 3)) < 0) o.xpr[k] = c.xpr[k]; }); }
  if (c.kf) { o.kf = {}; Object.keys(c.kf).forEach(function (k) { if (P5.indexOf(k) < 0 && IDS.indexOf(k.slice(0, 3)) < 0) o.kf[k] = c.kf[k]; }); if (!Object.keys(o.kf).length) delete o.kf; }
  return o;
}
/** 書き出し：動きのエフェクトを、キーフレームの付いたクリップに直す */
export function bakeMotion(clips, fps, asp) {
  var out = []; clips = bakeExprs(clips, fps);
  clips.forEach(function (c) {
    c = bakeHold(c, fps); if (!hasMotionFx(c)) { out.push(c); return; }
    var nf = Math.max(1, Math.ceil((c.out - c.in) * fps)), F = [], n = 0, i;
    for (i = 0; i <= nf; i++) { F.push(motionLayers(c, holdT(c, c.start + Math.min(i / fps, c.out - c.in)), asp)); n = Math.max(n, F[i].length); }
    /* 奥のものから並べる。もとのクリップ（0 番）は id をそのまま使う */
    paintOrder(c, n).forEach(function (L) {
      var o = JSON.parse(JSON.stringify(layerClip(c, {}))), last = null; o.kf = o.kf || {};
      P5.forEach(function (p) {
        var v = F.map(function (f) { var m = f[L]; if (m) last = m; return m ? m[p] : p === 'op' ? 0 : last ? last[p] : f[0][p]; }), tol = p === 'rot' ? 0.02 : 0.01, at = simplify(v, tol);
        if (at.length === 2 && Math.abs(v[at[0]] - v[at[1]]) <= tol) { o[p] = +v[0].toFixed(4); return; }
        o.kf[p] = at.map(function (q) { return { t: +(c.in + q / fps).toFixed(5), v: +v[q].toFixed(4), e: 'linear' }; });
      });
      /* テロップは、動きを付けない 1 枚の画像を個数分重ねるので、必ずキーフレームの形にする */
      if (c.type === 'title') P5.forEach(function (p) { if (!o.kf[p]) o.kf[p] = [{ t: c.in, v: o[p] }]; });
      if (!Object.keys(o.kf).length) delete o.kf;
      var lm = F[0][L] || {}, eb = echoBm(c, lm); if (lm.lag) o.lag = lm.lag; if (eb) o.bm = eb;
      if (L) { o.id = c.id + '~r' + L; o.out -= 0.002; delete o.xin; delete o.xa; delete o.link; }
      out.push(o);
    });
  });
  return out;
}
