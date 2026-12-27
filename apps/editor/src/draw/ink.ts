// @ts-nocheck
// 線・図形・文字を canvas に描く部品（絵コンテとボードで共通）
import { bounds, evenInk, pencilWidth, penWidth, smooth } from './stroke';

/* ---------- 線を描く ---------- */
export const RES = 2, mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
let grain = null;
function grainTile() {
  if (grain) return grain;
  grain = mk(192, 192); const g = grain.getContext('2d'), d = g.createImageData(192, 192); let r = 20240713;
  for (let i = 3; i < d.data.length; i += 4) { r = (r * 16807) % 2147483647; const v = r / 2147483647; d.data[i] = v * v * 210; }
  g.putImageData(d, 0, 0); return grain;
}
/** 丸と、丸をつなぐ四角を 1 つの形にする（重なっても濃くならない）。g は Path2D でもよい */
export function trail(g, q, w) {
  q.forEach((b, i) => {
    const r = w(b) / 2; g.moveTo(b[0] + r, b[1]); g.arc(b[0], b[1], r, 0, 6.2832);
    const a = q[i - 1]; if (!a) return;
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 0.01) return;
    const s = w(a) / 2, x = dy / l, y = -dx / l;
    g.moveTo(a[0] + x * s, a[1] + y * s); g.lineTo(b[0] + x * r, b[1] + y * r); g.lineTo(b[0] - x * r, b[1] - y * r); g.lineTo(a[0] - x * s, a[1] - y * s); // 塗るだけなので閉じない（closePath は、線が長いと遅い）
  });
}
const dots = (g, q, w) => { g.beginPath(); trail(g, q, w); g.fill(); };
/** 1 本の線を描く。g の座標は用紙の px */
export const FONT = '"Noto Sans JP","Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif', LH = 1.35;
export const isShape = (t) => t === 'line' || t === 'arrow' || t === 'rect' || t === 'oval';
export const XY = (p) => { const o = []; for (let i = 0; i + 3 < p.length; i += 4) o.push([p[i] / 10, p[i + 1] / 10]); return o; };
const loop = (g, P) => { g.beginPath(); P.forEach((z, i) => (i ? g.lineTo(z[0], z[1]) : g.moveTo(z[0], z[1]))); g.closePath(); };
function paintShape(g, k) {
  const P = XY(k.p); g.globalAlpha = k.o; g.strokeStyle = k.c; g.lineWidth = k.s; g.lineCap = g.lineJoin = 'round'; g.beginPath();
  if (k.t === 'rect') { P.forEach((z, i) => (i ? g.lineTo(z[0], z[1]) : g.moveTo(z[0], z[1]))); g.closePath(); }
  else if (k.t === 'oval') { const [a, b, c] = P, o = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], u = [(b[0] - a[0]) / 2, (b[1] - a[1]) / 2], v = [(c[0] - b[0]) / 2, (c[1] - b[1]) / 2], q = 0.5523, f = (x, y) => [o[0] + u[0] * x + v[0] * y, o[1] + u[1] * x + v[1] * y]; g.moveTo(...f(1, 0)); for (const [x1, y1, x2, y2, x, y] of [[1, q, q, 1, 0, 1], [-q, 1, -1, q, -1, 0], [-1, -q, -q, -1, 0, -1], [q, -1, 1, -q, 1, 0]]) g.bezierCurveTo(...f(x1, y1), ...f(x2, y2), ...f(x, y)); g.closePath(); }
  else { const [a, b] = P; g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); if (k.t === 'arrow') { const r = Math.atan2(b[1] - a[1], b[0] - a[0]), l = Math.min(Math.max(14, k.s * 3.6), Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.6); for (const d of [2.6, -2.6]) { g.moveTo(b[0], b[1]); g.lineTo(b[0] + Math.cos(r + d) * l, b[1] + Math.sin(r + d) * l); } } }
  g.stroke();
}
function paintText(g, k) {
  const [a, b] = XY(k.p), x = (b[0] - a[0]) / 100, y = (b[1] - a[1]) / 100; g.transform(x, y, -y, x, a[0], a[1]); g.globalAlpha = k.o; g.fillStyle = k.c; g.font = `${k.s}px ${FONT}`; g.textBaseline = 'middle'; k.x.split('\n').forEach((t, i) => g.fillText(t, 0, k.s * LH * (i + 0.5)));
}
/** 囲んだ所を切り出した絵。用紙の外は含まない */
export function lift(cv, P, W, H) {
  const B = bounds(P, () => 0), x = Math.max(0, Math.floor(B[0])), y = Math.max(0, Math.floor(B[1])), x1 = Math.min(W, Math.ceil(B[2])), y1 = Math.min(H, Math.ceil(B[3])); if (!(x1 > x && y1 > y)) return null;
  const c = mk((x1 - x) * RES, (y1 - y) * RES), g = c.getContext('2d'); g.setTransform(RES, 0, 0, RES, -x * RES, -y * RES); loop(g, P); g.clip(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(cv, -x * RES, -y * RES); return { c, x, y, w: x1 - x, h: y1 - y };
}
export const hole = (g, P) => { g.save(); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out'; loop(g, P); g.fill(); g.restore(); };
export const drop = (g, I, m) => { g.save(); g.transform(...m); g.imageSmoothingQuality = 'high'; g.drawImage(I.c, I.x, I.y, I.w, I.h); g.restore(); };
export function paint(g, k, W, H) {
  if (k.t === 'xf') { const P = XY(k.p), I = k.m && lift(g.canvas, P, W, H); if (!k.u) hole(g, P); if (I) drop(g, I, k.m); return; }
  if (k.t === 'fill') { g.save(); g.globalAlpha = k.o; g.fillStyle = k.c; g.beginPath(); for (const d of k.d) { for (let i = 0; i < d.length; i += 2) if (i) g.lineTo(d[i] / 10, d[i + 1] / 10); else g.moveTo(d[0] / 10, d[1] / 10); g.closePath(); } g.fill('evenodd'); g.restore(); return; }
  if (isShape(k.t) || k.t === 'text') { g.save(); if (k.t === 'text') paintText(g, k); else paintShape(g, k); g.restore(); return; }
  const q = smooth(k.p, k.t === 'pencil' ? Math.max(0.7, k.s * 0.22) : k.t === 'pen' ? 1.5 : 2.5, k.t === 'pencil' ? 24 : 10); if (!q.length) return;
  g.save();
  if (k.t === 'era') { g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; dots(g, q, (z) => penWidth(k.s, z[2])); }
  else if (k.t === 'pen') { g.globalAlpha = k.o; g.fillStyle = k.c; dots(g, q, (z) => penWidth(k.s, z[2])); }
  else {
    const w = (z) => pencilWidth(k.s, z[2], z[3]), B = bounds(q, w), lo = W === Infinity ? -Infinity : 0, x = Math.max(lo, Math.floor(B[0])), y = Math.max(lo, Math.floor(B[1])), x1 = Math.min(W, Math.ceil(B[2])), y1 = Math.min(H, Math.ceil(B[3])), [gx, gy] = k.g || [0, 0];
    if (x1 > x && y1 > y) {
      const c = mk((x1 - x) * RES, (y1 - y) * RES), t = c.getContext('2d'); t.setTransform(RES, 0, 0, RES, -x * RES, -y * RES); t.fillStyle = k.c;
      const E = evenInk(q, Math.max(0.7, k.s * 0.22)); q.forEach((z, i) => { t.globalAlpha = E[i] * Math.min(0.75, 0.05 + 0.5 * z[2] * z[2]) / (1 + Math.max(0, z[3] - 30) / 40); t.beginPath(); t.arc(z[0], z[1], w(z) / 2, 0, 6.2832); t.fill(); });
      t.globalAlpha = 1; t.globalCompositeOperation = 'destination-out'; t.fillStyle = t.createPattern(grainTile(), 'repeat'); t.setTransform(1, 0, 0, 1, -(x + gx) * RES, -(y + gy) * RES); t.fillRect((x + gx) * RES, (y + gy) * RES, c.width, c.height);
      g.globalAlpha = k.o; g.drawImage(c, x, y, x1 - x, y1 - y);
    }
  }
  g.restore();
}
export function put(g, s, a, b, W, H) { for (let i = a; i < b; i++) { if (s[i].t === 'clr') { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.restore(); } else paint(g, s[i], W, H); } }
export const loadImg = (u) => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ng(new Error('画像を読み込めませんでした')); i.src = u; });
