// @ts-nocheck
/* ================================================================
   パスマスクを描く。続けて並んだパスマスクを 1 つの「見える範囲」にまとめる（上から順に、加算・減算・交差など）。
   値：pmS 付いている印、pmP 形（core/maskPath.ts）、pmM 重ね方、pmInv 反転、pmF 境界のぼかし（1080p の px）、pmFa ぼかしの縦横比、pmE 拡張、pmO 不透明度、
       pmC 線の色、pmN 名前、pmL ロック
   ================================================================ */
import { blurMask, isPath, mixMask, ptCount, startsFull } from '../core/maskPath';

export var PM_DEF = { pmS: 0, pmP: null, pmM: 'add', pmInv: 0, pmF: 0, pmFa: 100, pmE: 0, pmO: 100, pmC: '', pmN: '', pmL: 0 };
function val(p, k) { var v = p[k]; return v == null || v === '' ? PM_DEF[k] : v; }
/** 形を ctx に引く。sx・sy は 1 % の長さ、ox・oy は絵の中心 */
export function tracePath(x, P, ox, oy, sx, sy, open) {
  var n = ptCount(P); x.beginPath(); if (!n) return; x.moveTo(ox + P[0] * sx, oy + P[1] * sy);
  for (var i = 0; i < (open ? n - 1 : n); i++) { var a = i * 6, b = ((i + 1) % n) * 6;
    if (!P[a + 4] && !P[a + 5] && !P[b + 2] && !P[b + 3]) x.lineTo(ox + P[b] * sx, oy + P[b + 1] * sy);
    else x.bezierCurveTo(ox + (P[a] + P[a + 4]) * sx, oy + (P[a + 1] + P[a + 5]) * sy, ox + (P[b] + P[b + 2]) * sx, oy + (P[b + 1] + P[b + 3]) * sy, ox + P[b] * sx, oy + P[b + 1] * sy); }
  if (!open) x.closePath();
}
var CA = new Map(), PX = 0;
/** 見える範囲の絵（w×h、白・不透明度が見える量）。m は絵の左上の余白、w0・h0 は絵の大きさ、k は 1080p に対する倍率。効くマスクがなければ null */
export function matte(list, w, h, m, w0, h0, k) {
  list = list.filter(function (p) { return isPath(p.pmP) && val(p, 'pmM') !== 'none'; }); if (!list.length) return null;
  var key = [w, h, m, w0, h0, k.toFixed(4)].join() + JSON.stringify(list.map(function (p) { return [p.pmP, val(p, 'pmM'), +val(p, 'pmInv'), +val(p, 'pmF'), +val(p, 'pmFa'), +val(p, 'pmE'), +val(p, 'pmO')]; })), hit = CA.get(key);
  if (hit) { CA.delete(key); CA.set(key, hit); return hit; }
  var cv = mk(w, h), x = cv.getContext('2d');
  if (startsFull(val(list[0], 'pmM'))) { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); }
  list.forEach(function (p) {
    var o = one(p, w, h, m, w0, h0, k), md = val(p, 'pmM'), op = { add: 'source-over', sub: 'destination-out', int: 'destination-in', dif: 'xor' }[md];
    if (op) { x.globalCompositeOperation = op; x.drawImage(o, 0, 0, w, h); x.globalCompositeOperation = 'source-over'; return; }
    /* 比較（明・暗）は canvas の合成にないので、画素ごとに */
    var t = o.width === w && o.height === h ? o : (function () { var z = mk(w, h); z.getContext('2d').drawImage(o, 0, 0, w, h); return z; })(), A = x.getImageData(0, 0, w, h), B = t.getContext('2d').getImageData(0, 0, w, h).data, d = A.data;
    for (var i = 3; i < d.length; i += 4) { d[i] = Math.round(mixMask(md, d[i] / 255, B[i] / 255) * 255); d[i - 1] = d[i - 2] = d[i - 3] = 255; } x.putImageData(A, 0, 0);
  });
  CA.set(key, cv); PX += w * h; while (CA.size > 1 && (PX > 24e6 || CA.size > 12)) { var k0 = CA.keys().next().value, v0 = CA.get(k0); PX -= v0.width * v0.height; CA.delete(k0); }
  return cv;
}
function mk(w, h) { var c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; }
/* 1 つのマスク（不透明度・反転・拡張・ぼかしまで済ませた、見える量の絵） */
function one(p, w, h, m, w0, h0, k) {
  var fy = Math.max(0.01, +val(p, 'pmFa') / 100), sx = +val(p, 'pmF') * k / 3, sy = sx * fy, big = Math.max(sx, sy), ex = +val(p, 'pmE') * k, op = Math.max(0, Math.min(1, +val(p, 'pmO') / 100)), inv = !!+val(p, 'pmInv');
  var blur = big >= 0.3, s = blur ? Math.min(1, 6 / Math.max(0.3, Math.min(sx, sy) < 0.3 ? 6 : Math.min(sx, sy))) : 1, pad = blur ? Math.ceil(big * 3.2) + 2 : 0;
  /* 縮めて計算するときも、縮め方が横・縦で同じになるように、整数の大きさから倍率を出す */
  var W = Math.max(1, Math.round((w + 2 * pad) * s)), H = Math.max(1, Math.round((h + 2 * pad) * s)), ax = W / (w + 2 * pad), ay = H / (h + 2 * pad), c = mk(W, H), x = c.getContext('2d', { willReadFrequently: blur });
  x.scale(ax, ay); x.translate(pad + m + w0 / 2, pad + m + h0 / 2); x.fillStyle = x.strokeStyle = '#fff'; x.lineJoin = 'round';
  tracePath(x, p.pmP, 0, 0, w0 / 100, h0 / 100); x.fill();
  if (Math.abs(ex) > 0.05) { x.lineWidth = Math.abs(ex) * 2; if (ex < 0) x.globalCompositeOperation = 'destination-out'; x.stroke(); x.globalCompositeOperation = 'source-over'; }
  x.setTransform(1, 0, 0, 1, 0, 0);
  if (!blur) {
    if (!inv && op >= 1) return c; var o = mk(w, h), y = o.getContext('2d'); if (inv) { y.fillStyle = '#fff'; y.fillRect(0, 0, w, h); y.globalCompositeOperation = 'destination-out'; } y.drawImage(c, 0, 0);
    if (op < 1) { y.globalCompositeOperation = 'destination-in'; y.fillStyle = 'rgba(0,0,0,' + op + ')'; y.fillRect(0, 0, w, h); } return o;
  }
  var im = x.getImageData(0, 0, W, H), d = im.data, a = new Float32Array(W * H), i; for (i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  a = blurMask(a, W, H, sx * ax, sy * ay);
  for (i = 0; i < a.length; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = Math.round((inv ? 255 - a[i] : a[i]) * op); } x.putImageData(im, 0, 0);
  var r = mk(w, h), z = r.getContext('2d'); z.imageSmoothingQuality = 'high'; z.drawImage(c, pad * ax, pad * ay, w * ax, h * ay, 0, 0, w, h); return r;
}
