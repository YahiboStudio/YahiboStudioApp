// @ts-nocheck
/* ================================================================
   追加したエフェクト（fxNew.ts）の書き出し：クリップごとの FFmpeg のフィルター（decos の filters）・余白（pads）・
   くり返す絵（seqs）と、トラックマットの指定（mattes）を作る。crates/matsuko-core の units_chain・stack が使う。
   フィルターの中の {t} は鎖の名前の頭、{t0} はクリップの頭からの秒、{pad} はまわりの余白（px）に、あとで置き換わる
   ================================================================ */
import { CO, timeExpr, toExpr, toGeq } from '../core/pix';
import { fastFilter } from '../core/fastGeq';
import { PIX, colorVals } from '../core/fxPix';
import { valueAt } from '../core/keyframes';
import { FXN_BY, fval, fvals, fxnOn } from './fxNew';
import { baseOf, paramsOf, pixPad } from './deco';
import { PT_LOOP, rayDiv, SOBEL, drawParticles, edgeDiv, raySpec } from './fxCustom';
import { C, P } from './project';

/** 値の変化を式で書き出せるもの（キーフレームがあっても、クリップを分けなくてよい） */
export function smoothKey(k) { var i = k.indexOf('/'), d = FXN_BY[(i < 0 ? k : k.slice(i + 1)).slice(0, 3)]; return !!d && (d.kind === 'pix' || d.id === 'zry'); }

/* クリップの頭からの秒を表す式。分けたクリップ（c3~v1 など）は、もとのクリップの頭から数える */
function timeRaw(c) { var o = C(String(c.id).split('~')[0]), d = o ? +(c.start - o.start).toFixed(4) : 0; return '(T+{t0}' + (d ? (d > 0 ? '+' : '') + d : '') + ')'; }
/* 値（数か、時刻の式）。キーフレームのあるエフェクトは、1 フレームごとに計算して折れ線にする */
function valsOf(c, key, u, w, h, k, fps, derive) {
  var p = paramsOf(c, key), v = fvals(p, u), pre = key === u ? '' : key + '/', ks = Object.keys(c.kf || {}).filter(function (q) { return c.kf[q] && c.kf[q].length && (pre ? q.indexOf(pre) === 0 : q.indexOf('/') < 0 && q.slice(0, 3) === u); });
  var all = function (o) { var d = Object.assign({}, colorVals(o)); Object.keys(o).forEach(function (q) { if (typeof o[q] !== 'string' || !isNaN(+o[q])) d[q] = +o[q]; }); return derive ? Object.assign(d, derive(o, w, h, k)) : d; };
  var out = {}, i;
  if (!ks.length) out = all(v);
  else {
    var n = Math.max(1, Math.ceil((c.out - c.in) * fps)), F = [];
    for (i = 0; i <= n; i++) { var o = Object.assign({}, v), T = c.start + Math.min(i / fps, c.out - c.in); ks.forEach(function (q) { o[pre ? q.slice(pre.length) : q] = valueAt(c, q, T); }); F.push(all(o)); }
    Object.keys(F[0]).forEach(function (q) { var L = F.map(function (f) { return f[q]; }), mx = L.reduce(function (a, b) { return Math.max(a, Math.abs(b)); }, 0); out[q] = timeExpr(L, fps, '(T+{t0})', Math.max(1e-9, mx * 2e-4)); });
  }
  out.k = k; out.t = { raw: timeRaw(c) };
  return function (q) { return out[q] == null ? null : out[q]; };
}
/** 1 つのエフェクトのフィルター（先頭に「,」） */
export function unitFilter(c, key, w, h, k, fps) {
  var u = baseOf(key), p = fvals(paramsOf(c, key), u);
  if (FXN_BY[u].kind === 'pix') { var sp0 = PIX[u].spec(p), v0 = valsOf(c, key, u, w, h, k, fps, PIX[u].derive); return fastFilter(u, sp0, p, v0, w, h, k) || toGeq(sp0, v0); }
  if (u === 'zry') {
    var D = rayDiv(k), g = toGeq(raySpec(true), valsOf(c, key, u, w, h, k / D, fps)).split('{pad}').join('({pad}/' + D + ')');
    return ",format=gbrap,split[{t}a][{t}b];[{t}b]scale=w='max(2,round(iw/" + D + "))':h='max(2,round(ih/" + D + "))':flags=area" + g + '[{t}c];[{t}c][{t}a]scale2ref=flags=bicubic[{t}d][{t}e];[{t}d]format=gbrap[{t}f];[{t}e]format=gbrap[{t}g];[{t}g][{t}f]blend=c0_mode=addition:c1_mode=addition:c2_mode=addition:c3_mode=normal';
  }
  if (u === 'zed') {
    var d = colorVals(p), E = edgeDiv(p, k), b = Math.max(0, Math.min(1, p.zedB / 100)).toFixed(4), G = p.zedG * k, l = p.zedL / 100;
    /* 輪郭の濃さは、明るさの 1 枚の絵から計算する（透明なところは黒） */
    var one = { v: SOBEL.v.map(function (q) { return q[0] === 'm' ? q : [q[0], 'R' + q[1].match(/R(\([^)]*\))/)[1]]; }) };
    var eg = ",colorchannelmixer=gr=0.299:gg=0.587:gb=0.114,format=gbrap,extractplanes=g,geq=lum='" + toExpr(one, '255*m', function (q) { return p[q] != null ? +p[q] : null; }, Object.assign({}, CO, { x: 'X', y: 'Y', smp: function (i, x, y) { return '(lum(' + x + ',' + y + ')/255)'; } })) + "',split[{t}m][{t}n];[{t}n]format=gbrap,lutrgb=r=" + (255 * d.zedC_r).toFixed(2) + ':g=' + (255 * d.zedC_g).toFixed(2) + ':b=' + (255 * d.zedC_b).toFixed(2) + '[{t}o];[{t}o][{t}m]alphamerge,format=gbrap';
    var s = ',format=gbrap,split[{t}a][{t}b];[{t}b]' + (E > 1 ? "scale=w='max(2,round(iw/" + E.toFixed(4) + "))':h='max(2,round(ih/" + E.toFixed(4) + "))':flags=area," : '') + 'premultiply=inplace=1' + eg + '[{t}c];[{t}c][{t}a]scale2ref=flags=bicubic[{t}d][{t}e];[{t}e]colorchannelmixer=rr=' + b + ':gg=' + b + ':bb=' + b + '[{t}f];[{t}d]format=gbrap';
    if (G < 0.5 || !(l > 0)) return s + '[{t}g];[{t}f][{t}g]overlay=format=gbrp,format=gbrap';
    return s + ',split[{t}g][{t}h];[{t}f][{t}g]overlay=format=gbrp,format=gbrap[{t}i];[{t}h]premultiply=inplace=1,gblur=sigma=' + G.toFixed(2) + ':steps=2,lutrgb=r=val*' + l + ':g=val*' + l + ':b=val*' + l + ',format=gbrap[{t}j];[{t}i][{t}j]blend=c0_mode=addition:c1_mode=addition:c2_mode=addition:c3_mode=normal';
  }
  return '';
}
/** decos に足す：filters・pads・seqs（くり返す絵の番号）。書き出しで絵に掛けないもの（動き・マットなど）は、順番から除く */
export function addNewFx(o, c, w, h, k, fps, seqs) {
  o.filters = Object.assign({}, o.shape || {}); delete o.shape; o.seqs = {};
  o.order = o.order.filter(function (key) {
    var u = baseOf(key), d = FXN_BY[u]; if (!d) return true;
    if (d.kind !== 'pix' && d.id !== 'zry' && d.id !== 'zed' && d.id !== 'zpt') return false;
    if (u === 'zpt') { o.seqs[key] = particleSeq(fvals(paramsOf(c, key), u), w, h, k, fps, seqs); var o0 = C(String(c.id).split('~')[0]), ms = o0 ? Math.round((c.start - o0.start) * 1000) : 0; if (ms) o.pads[key + '@ms'] = ms; return true; }
    o.filters[key] = unitFilter(c, key, w, h, k, fps); var pd = pixPad(c, key, w, h, k); if (pd) o.pads[key] = pd; return true;
  });
  return o;
}
/* パーティクル：10 秒でひと回りする絵を、半分の大きさで作る。同じ設定なら 1 回だけ */
function particleSeq(p, w, h, k, fps, seqs) {
  var id = JSON.stringify([p, Math.round(w), Math.round(h)]), i = seqs.map(function (s) { return s.id; }).indexOf(id); if (i >= 0) return i;
  var n = Math.round(PT_LOOP * fps), W = Math.max(2, Math.round(w / 2)), H = Math.max(2, Math.round(h / 2)), fr = [];
  for (var j = 0; j < n; j++) { var v = document.createElement('canvas'); v.width = W; v.height = H; drawParticles(v.getContext('2d'), { x: 0, y: 0, w: W, h: H }, p, k / 2, j / n * PT_LOOP); fr.push(v.toDataURL('image/png')); }
  seqs.push({ id: id, frames: fr }); return seqs.length - 1;
}
/** 切り抜き（トラックマット）を使うクリップ → 'a'・'l'（反転は後ろに i） */
export function matteReq() { var o = {}; P.clips.forEach(function (c) { if (fxnOn(c, 'zmt')) o[c.id] = fval(c, 'zmtT') + (+fval(c, 'zmtI') ? 'i' : ''); }); return o; }
