// @ts-nocheck
/* ================================================================
   時間のエフェクト（FX6）で使う、素材の「今の時刻以外のコマ」。
   - 残像（中身も遅らせる）：少し前のコマを重ねる
   - コマ落とし：区切りの頭のコマで止める
   - フレーム補間：前後のコマを合成する（動きから作る方式は書き出しだけで、プレビューは合成で代わりに見せる）
   止まっているときは、隠した video を目当ての時刻へ動かして取り出す。再生中は、描いたコマを少しの間だけ覚えておいて使う。
   書き出し（bakeFrame.ts）では、FFmpeg から順に来るコマを覚えておく（E.feed.h）
   ================================================================ */
import { E, idleRedraw } from './engine';
import { HOST } from './desktop';
import { M } from './project';
import { holdSec, mediaAt, rateAt } from '../core/speed';
import { needFrame } from '../core/needFrame';
import { fval, fxnOn } from './fxNew';
import { fxMoves, activeOrder } from './deco';
import { colorOf } from '../core/color';

/** コマ落としの 1 秒の枚数（付いていなければ 0） */
export function holdHz(c) { return c && fxnOn(c, 'zhd') ? Math.max(1, +fval(c, 'zhdF')) : 0; }
/** クリップの秒 s を、コマ落としの区切りにそろえる */
export function heldSec(c, s) { var f = holdHz(c); return f ? holdSec(s, f) : s; }
/** 動き・エフェクトもコマ落としするとき、時刻 t を区切りにそろえる */
export function holdT(c, t) { var f = holdHz(c); if (!f || !+fval(c, 'zhdM')) return t; return Math.max(c.start, c.start + holdSec(c.in + (t - c.start), f) - c.in); }
/** 残像の中身も遅らせるか */
export function lagOn(c) { return !!c && c.type === 'media' && fxnOn(c, 'zec') && !!+fval(c, 'zecP'); }
/** 残像がさかのぼる最大の秒数 */
export function lagMax(c) { return lagOn(c) ? Math.round(+fval(c, 'zecN')) * +fval(c, 'zecD') : 0; }

/* ---------- 止まっているとき：隠した video から取り出す ---------- */
var PH = /Mobi|iP(ad|hone)/.test(navigator.userAgent), CAP = PH ? 16 : 48, LONG = PH ? 640 : 1280, V = {};
function box(m) {
  var b = V[m.id]; if (b && b.url === m.url) return b; if (b) drop(b);
  var v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; if (HOST) v.crossOrigin = 'anonymous'; v.src = m.url;
  b = V[m.id] = { url: m.url, v: v, L: [], Q: [], on: null, used: 0 };
  v.addEventListener('loadeddata', function () { next(b); });
  v.addEventListener('seeked', function () { if (b.on == null) return; put(b, b.on); b.on = null; next(b); if (!b.Q.length) idleRedraw(); });
  v.addEventListener('error', function () { b.Q = []; b.on = null; b.bad = 1; }); return b;
}
function drop(b) { try { b.v.removeAttribute('src'); b.v.load(); } catch (e) {} b.L = []; b.Q = []; b.on = null; }
function shrink(src, w, h, long) { var k = Math.min(1, long / Math.max(w, h)), o = document.createElement('canvas'); o.width = Math.max(1, Math.round(w * k)); o.height = Math.max(1, Math.round(h * k)); o.getContext('2d').drawImage(src, 0, 0, o.width, o.height); return o; }
function put(b, t) { var v = b.v; if (v.readyState < 2 || !v.videoWidth) return; try { var o = shrink(v, v.videoWidth, v.videoHeight, LONG); o._t = 's' + t.toFixed(4); b.L.push({ t: t, o: o }); while (b.L.length > CAP) b.L.shift(); } catch (e) { b.bad = 1; } }
function next(b) {
  if (b.on != null || b.v.readyState < 1 || !b.Q.length) return; b.on = b.Q.shift(); b.at = performance.now();
  /* 同じ位置へは seeked が来ないことがあるので、わずかにずらす */
  try { b.v.currentTime = Math.abs(b.v.currentTime - b.on) < 1e-4 ? b.on + 0.0005 : b.on; } catch (e) { b.on = null; }
}
/* 素材 m の t 秒のコマ。まだなければ取り出しを頼み、近いコマ（なければ null）を返す */
function grab(m, t) {
  var b = box(m), i, best = null, d = 1e9; b.used = performance.now(); t = Math.max(0, Math.min((m.d || 1e9) - 0.04, t));
  for (i = 0; i < b.L.length; i++) { var q = Math.abs(b.L[i].t - t); if (q < d) { d = q; best = b.L[i]; } }
  if (d < 0.002) { b.L.splice(b.L.indexOf(best), 1); b.L.push(best); return best.o; }
  if (!b.bad && !b.Q.some(function (x) { return Math.abs(x - t) < 0.002; }) && !(b.on != null && Math.abs(b.on - t) < 0.002)) { b.Q.push(t); while (b.Q.length > 24) b.Q.shift(); next(b); }
  return d < 0.25 ? best.o : null;
}
/** 取り出し待ちか（先読みプレビューが待つ） */
export function framesBusy() { var n = performance.now(); return Object.keys(V).some(function (k) { var b = V[k]; return !b.bad && (b.Q.length || b.on != null) && n - (b.at || n) < 4000; }); }
function sweep() { var n = performance.now(); Object.keys(V).forEach(function (k) { if (n - V[k].used > 30000) { drop(V[k]); delete V[k]; } }); Object.keys(H).forEach(function (k) { if (n - H[k].used > 10000) delete H[k]; }); }
setInterval(sweep, 10000);

/* ---------- 再生中・書き出し：描いたコマを覚えておく（クリップの秒で引く） ---------- */
var H = {};
function note(h, s, src, w, hh, keep, long, step) {
  var L = h.L, z = L[L.length - 1]; if (z && (s < z.s || s - z.s > 0.4)) { L.length = 0; z = null; }
  if (z && s - z.s < step) return; var o = L.length && L[0].s < s - keep ? L.shift().o : null;
  var k = Math.min(1, long / Math.max(w, hh)), W = Math.max(1, Math.round(w * k)), G = Math.max(1, Math.round(hh * k));
  if (!o) o = document.createElement('canvas'); if (o.width !== W || o.height !== G) { o.width = W; o.height = G; }
  try { var x = o.getContext('2d'); x.globalCompositeOperation = 'copy'; x.drawImage(src, 0, 0, W, G); x.globalCompositeOperation = 'source-over'; } catch (e) { return; }
  o._t = 'h' + s.toFixed(4); L.push({ s: s, o: o });
}
function find(h, s, tol) { var best = null, d = tol; h && h.L.forEach(function (q) { var e = Math.abs(q.s - s); if (e <= d) { d = e; best = q.o; } }); return best; }
/** 書き出しの 1 コマを覚える（h：E.feed.h に入れる入れ物） */
export function feedNote(h, c, s, v, fps) { var b = h[c.id] || (h[c.id] = { L: [] }), m = lagMax(c), n = Math.ceil(m * fps) + 2; note(b, s, v, v.width, v.height, m + 1.5 / fps, Math.min(Math.max(v.width, v.height), Math.max(480, Math.sqrt(4e8 / (n * 4) * 16 / 9))), 0.2 / fps); }

var MIX = {};
/** drawClip から：今のコマの代わりに使う絵。null なら今のコマのまま、false なら描かない */
export function pickSrc(c, m, src, w, hh, t) {
  var lag = +c._lag || 0, s = c.in + (t - c.start) - lag;
  if (E.feed) return lag ? find(E.feed.h && E.feed.h[c.id], s, 0.5) || false : null;
  var hz = holdHz(c), lo = lagOn(c);
  if (E.playing) {
    if (!lo && !hz) return null; var h = H[c.id] || (H[c.id] = { L: [] }), now = c.in + (E.now - c.start); h.used = performance.now();
    if (!lag) note(h, now, src, w, hh, Math.max(lagMax(c), hz ? 1 / hz : 0) + 0.1, lagMax(c) > 1 ? 640 : LONG, 0.012);
    if (lag) return find(h, heldSec(c, s), 0.12) || false; return hz ? find(h, heldSec(c, s), 0.06) : null;
  }
  if (lag) return grab(m, mediaAt(c, heldSec(c, s))) || false;
  if (!c.itp || hz) return null; var r = Math.abs(rateAt(c, s)); if (r < 0.01 || r > 0.95) return null;
  /* 前後のコマを、時刻の割合で合成する（素材のフレームレートは分からないので、30 とみなす） */
  var mt = mediaAt(c, s), f = Math.floor(mt * 30 + 1e-3), u = mt * 30 - f; if (u < 0.03) return null;
  var a = grab(m, (f + 0.5) / 30), b = grab(m, (f + 1.5) / 30); if (!a || !b) return a || null;
  var o = MIX[c.id] || (MIX[c.id] = document.createElement('canvas')); if (o.width !== a.width || o.height !== a.height) { o.width = a.width; o.height = a.height; }
  var x = o.getContext('2d'); x.globalAlpha = 1; x.globalCompositeOperation = 'copy'; x.drawImage(a, 0, 0); x.globalCompositeOperation = 'source-over'; x.globalAlpha = u; x.drawImage(b, 0, 0, o.width, o.height); x.globalAlpha = 1; o._t = 'm' + a._t + b._t + u.toFixed(3); return o;
}

/* 動くエフェクト（パーティクルなど）も一緒にコマ落としするときは、プレビューと同じ描き方で書き出す */
needFrame('hold', function (c) { return !!holdHz(c) && !!+fval(c, 'zhdM') && c.type === 'media' && fxMoves(c, activeOrder(c, !!colorOf(c))); });
