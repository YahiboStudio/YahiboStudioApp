// @ts-nocheck
// 絵コンテを描く画面（Scenario Writer に埋め込む。scripts/build-shell.mjs が YSD という名前で書き込む）
// - 使う側は open() に、カードの読み書きをする関数を渡す。ここは画面と線のデータだけを持つ
// - 線のデータは、このブラウザの IndexedDB（ysw-draw）に、描くたびに新しい番号で残す。前の番号のものは消さないので、カードを「元に戻す」と線も戻る
import { CAMS, RATIO, camName, camOf, clock, hold as holdF, secOf, sum } from './flow';
import { play } from './player';
import { ID, about, at as mapAt, flood, isId, mul, outline, shift, snap } from './geo';
import { MAXL, bounds, bySpeed, curve, evenInk, firstOf, hasInk, newDoc, okDoc, pencilWidth, penWidth, realPressure, smooth } from './stroke';

export { play, camName, secOf, clock };
/* ---------- 保存 ---------- */
let dbp = null;
const db = () => dbp || (dbp = new Promise((ok, ng) => { const r = indexedDB.open('ysw-draw', 1); r.onupgradeneeded = () => r.result.createObjectStore('d'); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); }).catch((e) => { dbp = null; throw e; }));
const tx = (mode, f) => db().then((d) => new Promise((ok, ng) => { const t = d.transaction('d', mode), q = f(t.objectStore('d')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => ng(t.error); }));
export const newRev = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const bgKey = {};
/** 線のデータを残す。元の画像は大きいので、同じものは 1 回だけ書く */
export async function write(rev, doc) {
  const { bg, ...d } = doc; let k = '';
  if (bg) { k = bgKey[bg]; if (k && !(await tx('readonly', (s) => s.getKey(k)))) k = ''; if (!k) { k = 'b' + newRev(); await tx('readwrite', (s) => s.put(bg, k)); bgKey[bg] = k; } }
  await tx('readwrite', (s) => s.put({ ...d, ...(k ? { bk: k } : {}) }, rev));
}
export async function read(rev) {
  if (!rev) return null;
  const r = await tx('readonly', (s) => s.get(rev)); if (!r) return null;
  const { bk, ...d } = r;
  if (bk) { d.bg = await tx('readonly', (s) => s.get(bk)); if (!d.bg) return null; bgKey[d.bg] = bk; }
  return okDoc(d);
}
/** ファイルから開いたとき：まだないものだけを残す */
export const has = (rev) => tx('readonly', (s) => s.getKey(rev)).then((k) => !!k, () => false);
export async function adopt(rev, d) { const o = okDoc(d); if (o && /^d[a-z0-9]{6,40}$/.test(rev) && !(await tx('readonly', (s) => s.getKey(rev)))) await write(rev, o); }

/* ---------- 線を描く ---------- */
const RES = 2, mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
let grain = null;
function grainTile() {
  if (grain) return grain;
  grain = mk(192, 192); const g = grain.getContext('2d'), d = g.createImageData(192, 192); let r = 20240713;
  for (let i = 3; i < d.data.length; i += 4) { r = (r * 16807) % 2147483647; const v = r / 2147483647; d.data[i] = v * v * 210; }
  g.putImageData(d, 0, 0); return grain;
}
function dots(g, q, w) {
  // 丸と、丸をつなぐ四角を 1 つの形にして塗る（重なっても濃くならない）
  g.beginPath();
  q.forEach((b, i) => {
    const r = w(b) / 2; g.moveTo(b[0] + r, b[1]); g.arc(b[0], b[1], r, 0, 6.2832);
    const a = q[i - 1]; if (!a) return;
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 0.01) return;
    const s = w(a) / 2, x = dy / l, y = -dx / l;
    g.moveTo(a[0] + x * s, a[1] + y * s); g.lineTo(b[0] + x * r, b[1] + y * r); g.lineTo(b[0] - x * r, b[1] - y * r); g.lineTo(a[0] - x * s, a[1] - y * s); g.closePath();
  });
  g.fill();
}
/** 1 本の線を描く。g の座標は用紙の px */
const FONT = '"Noto Sans JP","Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif', LH = 1.35;
const isShape = (t) => t === 'line' || t === 'arrow' || t === 'rect' || t === 'oval';
const XY = (p) => { const o = []; for (let i = 0; i + 3 < p.length; i += 4) o.push([p[i] / 10, p[i + 1] / 10]); return o; };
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
function lift(cv, P, W, H) {
  const B = bounds(P, () => 0), x = Math.max(0, Math.floor(B[0])), y = Math.max(0, Math.floor(B[1])), x1 = Math.min(W, Math.ceil(B[2])), y1 = Math.min(H, Math.ceil(B[3])); if (!(x1 > x && y1 > y)) return null;
  const c = mk((x1 - x) * RES, (y1 - y) * RES), g = c.getContext('2d'); g.setTransform(RES, 0, 0, RES, -x * RES, -y * RES); loop(g, P); g.clip(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(cv, -x * RES, -y * RES); return { c, x, y, w: x1 - x, h: y1 - y };
}
const hole = (g, P) => { g.save(); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out'; loop(g, P); g.fill(); g.restore(); };
const drop = (g, I, m) => { g.save(); g.transform(...m); g.imageSmoothingQuality = 'high'; g.drawImage(I.c, I.x, I.y, I.w, I.h); g.restore(); };
function paint(g, k, W, H) {
  if (k.t === 'xf') { const P = XY(k.p), I = k.m && lift(g.canvas, P, W, H); if (!k.u) hole(g, P); if (I) drop(g, I, k.m); return; }
  if (k.t === 'fill') { g.save(); g.globalAlpha = k.o; g.fillStyle = k.c; g.beginPath(); for (const d of k.d) { for (let i = 0; i < d.length; i += 2) if (i) g.lineTo(d[i] / 10, d[i + 1] / 10); else g.moveTo(d[0] / 10, d[1] / 10); g.closePath(); } g.fill('evenodd'); g.restore(); return; }
  if (isShape(k.t) || k.t === 'text') { g.save(); if (k.t === 'text') paintText(g, k); else paintShape(g, k); g.restore(); return; }
  const q = smooth(k.p, k.t === 'pencil' ? Math.max(0.7, k.s * 0.22) : k.t === 'pen' ? 1.5 : 2.5, k.t === 'pencil' ? 24 : 10); if (!q.length) return;
  g.save();
  if (k.t === 'era') { g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; dots(g, q, (z) => penWidth(k.s, z[2])); }
  else if (k.t === 'pen') { g.globalAlpha = k.o; g.fillStyle = k.c; dots(g, q, (z) => penWidth(k.s, z[2])); }
  else {
    const w = (z) => pencilWidth(k.s, z[2], z[3]), B = bounds(q, w), x = Math.max(0, Math.floor(B[0])), y = Math.max(0, Math.floor(B[1])), x1 = Math.min(W, Math.ceil(B[2])), y1 = Math.min(H, Math.ceil(B[3]));
    if (x1 > x && y1 > y) {
      const c = mk((x1 - x) * RES, (y1 - y) * RES), t = c.getContext('2d'); t.setTransform(RES, 0, 0, RES, -x * RES, -y * RES); t.fillStyle = k.c;
      const E = evenInk(q, Math.max(0.7, k.s * 0.22)); q.forEach((z, i) => { t.globalAlpha = E[i] * Math.min(0.75, 0.05 + 0.5 * z[2] * z[2]) / (1 + Math.max(0, z[3] - 30) / 40); t.beginPath(); t.arc(z[0], z[1], w(z) / 2, 0, 6.2832); t.fill(); });
      t.globalAlpha = 1; t.globalCompositeOperation = 'destination-out'; t.fillStyle = t.createPattern(grainTile(), 'repeat'); t.setTransform(1, 0, 0, 1, -x * RES, -y * RES); t.fillRect(x * RES, y * RES, c.width, c.height);
      g.globalAlpha = k.o; g.drawImage(c, x, y, x1 - x, y1 - y);
    }
  }
  g.restore();
}
function put(g, s, a, b, W, H) { for (let i = a; i < b; i++) { if (s[i].t === 'clr') { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.restore(); } else paint(g, s[i], W, H); } }
const loadImg = (u) => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ng(new Error('画像を読み込めませんでした')); i.src = u; });
/** カードに入れる 1 枚の画像にする。線がなければ、元の画像をそのまま返す */
export async function flatten(doc) { return !hasInk(doc) && doc.bg ? doc.bg : (await canvasOf(doc, 1)).toDataURL('image/jpeg', 0.86); }
async function canvasOf(doc, z) {
  const im = doc.bg ? await loadImg(doc.bg) : null, k = im ? Math.max(1, Math.min(1600, im.naturalWidth) / doc.w) : z, out = mk(doc.w * k, doc.h * k), g = out.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height); if (im) g.drawImage(im, 0, 0, out.width, out.height);
  for (const l of doc.L) { if (l.h || firstOf(l.s) >= l.s.length) continue; const c = mk(doc.w * RES, doc.h * RES), t = c.getContext('2d'); t.setTransform(RES, 0, 0, RES, 0, 0); put(t, l.s, firstOf(l.s), l.s.length, doc.w, doc.h); g.imageSmoothingQuality = 'high'; g.globalAlpha = l.o ?? 1; g.drawImage(c, 0, 0, out.width, out.height); g.globalAlpha = 1; }
  return out;
}
/** 書き出し用の絵。線のデータがあれば線から、なければカードの画像から作る。cam：カメラワークの枠も描く */
export async function picture(c, cam) {
  let d = null; try { d = await read(c.dw); } catch { /* 画像で続ける */ }
  let o = d && hasInk(d) ? await canvasOf(d, 1.5) : null; if (!o) { if (!c.img) return null; const im = await loadImg(c.img); o = mk(im.naturalWidth, im.naturalHeight); const g = o.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height); g.drawImage(im, 0, 0); }
  const v = cam && camOf(c.cam); if (v) { const g = o.getContext('2d'), z = Math.max(1, Math.max(o.width, o.height) / 800); g.save(); g.scale(z, z); camDraw(g, v, ([x, y]) => [x * o.width / z, y * o.height / z], false); g.restore(); }
  return o;
}

/* ---------- 設定 ---------- */
const CKEY = 'ysw.draw.set', COL = ['#26282b', '#8b9097', '#d6d8da', '#d0342c', '#4a8fd0'];
const DEF = { tool: 'pen', pen: { s: 6, o: 1, c: COL[0] }, pencil: { s: 5, o: 1, c: COL[0] }, era: { s: 40 }, fill: { s: 6, o: 1, c: COL[2] }, shape: { s: 6, o: 1, c: COL[0], k: 'arrow' }, text: { s: 40, o: 1, c: COL[0] }, lay: null, flow: null, onion: false, third: false, safe: false, rt: '16:9', cc: '#2f9e58', k: 3, pr: true, fg: '' };
const loadSet = () => { try { const j = JSON.parse(localStorage.getItem(CKEY) || '{}'); return { ...DEF, ...j, pen: { ...DEF.pen, ...j.pen }, pencil: { ...DEF.pencil, ...j.pencil }, era: { ...DEF.era, ...j.era }, fill: { ...DEF.fill, ...j.fill }, shape: { ...DEF.shape, ...j.shape }, text: { ...DEF.text, ...j.text } }; } catch { return JSON.parse(JSON.stringify(DEF)); } };
const I = {
  help: '<path d="M8.500 9a3.500 3.500 0 116 2.500c-1.200 1-2.500 1.500-2.500 3.500"/><path d="M12 18.500v.500"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', pen: '<path d="M4 20l1.2-4.6L16.4 4.2l3.4 3.4L8.6 18.8z"/><path d="M14 6.6l3.4 3.4"/>', pencil: '<path d="M8 3h8v12l-4 6-4-6z"/><path d="M8 15h8M12 3v9"/>',
  era: '<path d="M9 19l-5-5 9.500-9.500 6 6L11 19z"/><path d="M8.600 9.400l6 6M9 19h11"/>', hand: '<path d="M12 3v18M3 12h18M12 3l-2.500 2.500M12 3l2.500 2.500M12 21l-2.500-2.500M12 21l2.500-2.500M3 12l2.500-2.500M3 12l2.500 2.500M21 12l-2.500-2.500M21 12l-2.500 2.500"/>',
  fill: '<path d="M11 4l8 8-7.500 7.500a1.500 1.500 0 01-2.100 0L4 14.100a1.500 1.500 0 010-2.100z"/><path d="M4 13h14M9 2l4 4"/><path d="M21 15.500s1.500 2 1.500 3a1.500 1.500 0 01-3 0c0-1 1.500-3 1.500-3z"/>', shape: '<rect x="3.500" y="3.500" width="11" height="11"/><circle cx="15" cy="15" r="6"/>', text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>', sel: '<path d="M12 4c5 0 8.500 2.500 8.500 6S17 16 12 16s-8.500-2.500-8.500-6S7 4 12 4z"/><path d="M8 15.500c-2.500.5-3 3 .5 4.500"/>',
  line: '<path d="M4 20L20 4"/>', arrow: '<path d="M4 20L20 4M11 4h9v9"/>', rect: '<rect x="4" y="5" width="16" height="14"/>', oval: '<ellipse cx="12" cy="12" rx="9" ry="7"/>',
  lay: '<path d="M12 4l9 5-9 5-9-5zM3 14l9 5 9-5"/>', eye: '<path d="M2 12s3.600-6 10-6 10 6 10 6-3.600 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.800"/>', eyex: '<path d="M4 9.500c1.600 2.300 4.300 4 8 4s6.400-1.700 8-4M12 13.500V17M6.500 12.500L4.800 15.500M17.500 12.500l1.700 3"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>', dup: '<rect x="8" y="8" width="12" height="12"/><path d="M16 8V4H4v12h4"/>', flip: '<path d="M12 3v18M9 7L3 17h6zM15 7l6 10h-6z"/>', ok: '<path d="M4 12.500l5 5L20 6.500"/>',
  cam: '<path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4"/><rect x="8" y="8.500" width="8" height="7"/>', flow: '<rect x="3" y="5" width="18" height="14"/><path d="M3 9h18M3 15h18M9 9v6M15 9v6"/>', play: '<path d="M7 4.500v15l12-7.500z"/>', onion: '<rect x="3" y="4" width="13" height="10"/><rect x="8" y="10" width="13" height="10"/>', info: '<path d="M4 6h16M4 12h16M4 18h10"/>', left: '<path d="M20 12H5M11 6l-6 6 6 6"/>', right: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  un: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5 5 0 010 10h-4"/>', re: '<path d="M16 5l4 4-4 4"/><path d="M20 9H10a5 5 0 000 10h4"/>', clr: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', fit: '<path d="M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4"/>',
};
const sv = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
const btn = (a, k, t, x = '') => `<button type="button" class="ydi" data-yd="${a}" title="${t}" aria-label="${t.replace(/（.*/, '')}"${x}>${sv(k)}</button>`;

let D = null; // 開いている画面
/** 指で描くか。選んでいないとき（''）は、開いてからペンを使うまでは描ける */
const finger = () => (D.set.fg ? D.set.fg === 'on' : !D.pen);
export const isOpen = () => !!D;
const lock = (rev) => { if (!navigator.locks) return () => {}; let free; navigator.locks.request('ysw-draw-' + rev, () => new Promise((r) => { free = r; })).catch(() => {}); return () => free && free(); };
/** ほかのタブで描いているものかどうか */
export const inUse = async (rev) => { if (!navigator.locks) return false; const q = await navigator.locks.query(); return [...(q.held || []), ...(q.pending || [])].some((l) => l.name === 'ysw-draw-' + rev); };

/**
 * 開く。h は使う側の関数：
 *  ids() カードの ID の並び / get(id) → カード / put(id か null, img, dw, 新しいカードの欄（after：どのカードの次に入れるか）) → 入れたカードの ID / set(id, 欄) / dup(id) → 新しい ID / move(id, ±1) / scenes() → [ID, 名前] の並び / mark({id, dw} か null) 描きかけの印 / toast(文) / closed()
 */
export async function open(h, id = null, meta = null) {
  if (D) return;
  const el = document.createElement('div'); el.id = 'ydw'; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', '絵コンテを描く');
  D = { h, el, id, set: loadSet(), v: { s: 1, x: 0, y: 0 }, P: new Map(), live: null, fit: true, H: [], hi: 0, C: new Map(), meta: { ...meta }, after: meta?.after || null, busy: 0 };
  const tb = document.querySelector('#mtb,.mtb,.mtb-bar'); if (tb) { const r = tb.getBoundingClientRect(); if (r.top <= 0 && r.height && r.height < 60) el.style.top = r.bottom + 'px'; }
  el.innerHTML = `<div class="ydt"><span class="ydtl">${btn('close', 'back', '絵コンテに戻る')}<i class="yds"></i>${btn('undo', 'un', '元に戻す（Ctrl+Z）')}${btn('redo', 're', 'やり直す（Ctrl+Y）')}<i class="yds"></i><button type="button" class="ydpb" data-yd="line" title="色・太さ・濃さ（S）" aria-label="色・太さ・濃さ" aria-expanded="false"><i></i><span></span></button></span><span class="ydn"><button type="button" class="ydi" data-yd="prev" title="前のコマ（,）" aria-label="前のコマ">${sv('back')}</button><b></b><button type="button" class="ydi" data-yd="next" title="次のコマ（.）" aria-label="次のコマ">${sv('next')}</button></span><span class="ydtr">${btn('add', 'plus', '新しいコマ（Shift+N）')}${btn('lay', 'lay', 'レイヤー（L）', ' aria-expanded="false"')}${btn('flow', 'flow', 'コマの並び（F）', ' aria-expanded="false"')}</span></div>
<div class="ydl">${btn('pen', 'pen', 'ペン（P）')}${btn('pencil', 'pencil', '鉛筆（N）')}${btn('era', 'era', '消しゴム（E）')}${btn('fill', 'fill', '塗りつぶし（G）')}${btn('shape', 'shape', '図形（U）')}${btn('text', 'text', '文字（T）')}<i></i>${btn('sel', 'sel', '選択して移動・拡大・回転（V）')}${btn('cam', 'cam', 'カメラワークの枠（C）')}${btn('hand', 'hand', '移動（H・スペース）')}<i></i>${btn('clr', 'clr', 'このレイヤーをすべて消す')}</div>
<div class="ydm"><canvas></canvas><button type="button" class="b ydbx" data-yd="bare" hidden>メニューを表示</button><span class="ydst" role="status"></span><span class="ydwh" role="status" hidden></span><div class="ydf" hidden><span>指は移動と拡大に使います</span><button type="button" class="b" data-yd="finger">指で描く</button></div><div class="ydb" hidden></div><div class="ydkh" role="dialog" aria-label="操作の一覧" hidden></div><div class="ydz">${btn('keys', 'help', '操作の一覧（?）', ' aria-expanded="false"')}${btn('zo', 'minus', '縮小')}<span></span>${btn('zi', 'plus', '拡大')}${btn('fit', 'fit', '全体を表示（0）')}</div><div class="ydp" hidden></div><div class="ydp ydy" hidden></div><div class="ydp ydx1" hidden></div><div class="ydp ydpn" hidden><div class="ydc"></div><label class="ydr"><span>太さ</span><input type="range" min="0" max="100" data-ydr="s"><output></output></label><label class="ydr"><span>濃さ</span><input type="range" min="5" max="100" step="5" data-ydr="o"><output></output></label><button type="button" class="b" data-yd="press" aria-expanded="false">筆圧と指の設定…</button></div></div>
<div class="ydw2" hidden><div class="ydk">${btn('play', 'play', '続けて再生（Enter）')}${btn('onion', 'onion', '前のコマを薄く表示（O）')}${btn('info', 'info', 'コマの情報（M）', ' aria-expanded="false"')}${btn('dup', 'dup', 'コマを複製（Ctrl+D）')}${btn('mvl', 'left', 'コマを前へ移動')}${btn('mvr', 'right', 'コマを後へ移動')}<span></span></div><div class="ydsq" role="group" aria-label="コマの並び"></div></div>`;
  document.body.appendChild(el);
  document.activeElement?.blur?.();
  D.cv = el.querySelector('canvas'); D.g = D.cv.getContext('2d'); D.box = el.querySelector('.ydm'); D.st = el.querySelector('.ydst'); D.pp = el.querySelector('.ydp'); D.ly = el.querySelector('.ydy'); D.nf = el.querySelector('.ydx1'); D.fw = el.querySelector('.ydw2'); D.sq = el.querySelector('.ydsq'); D.kh = el.querySelector('.ydkh'); D.pn = el.querySelector('.ydpn');
  if (D.set.tool === 'hand') D.set.tool = 'pen';
  D.ly.hidden = !(D.set.lay ?? innerWidth > 1240) || innerWidth < 900; D.fw.hidden = !(D.set.flow ?? (innerWidth >= 900 && innerHeight >= 700));
  bind(); ui(); D.ro = new ResizeObserver(size); D.ro.observe(D.box); size(); el.focus({ preventScroll: true });
  await load(id);
}
const keyOf = (c) => (c ? (c.dw || '') + '|' + (c.name || '') : '');
async function load(id, from) {
  const me = D; me.busy++; me.live = me.tap = me.las = me.sel = me.drag = null; me.P.clear(); if (me.ta) { me.ta.remove(); me.ta = null; }
  let doc = null, c = id ? me.h.get(id) : null;
  try {
    if (c && c.dw) { doc = await read(c.dw).catch(() => null); if (!doc && me.h.fetch) { say('線のデータを読み込んでいます…'); if (await me.h.fetch(c.dw)) doc = await read(c.dw).catch(() => null); if (!doc && D === me) me.h.toast('このコマの線のデータがないため、画像の上に描きます'); } if (D !== me) return; }
    if (!doc && c && c.img) { const im = await loadImg(c.img); doc = newDoc(1280, Math.max(1, Math.round(1280 * im.naturalHeight / im.naturalWidth)), c.img); }
  } catch { me.h.toast('画像を読み込めませんでした。新しい用紙を開きます'); }
  if (D !== me) return;
  // 前に開いたときの「元に戻す」は残さない。すべて消したより前の線も、ここで落とす（保存してあるものは変えない）
  const rt = from || RATIO.find((r) => r[0] === me.set.rt)?.slice(1) || [1280, 720]; doc = doc || newDoc(rt[0], rt[1]); doc.L = doc.L.map((l) => ({ ...l, s: l.s.slice(firstOf(l.s)) }));
  me.free?.(); me.id = id; me.doc = doc; me.act = (doc.L.filter((l) => !l.h).pop() || doc.L[doc.L.length - 1]).id; me.H = [{ L: doc.L, a: me.act, w: doc.w, h: doc.h }]; me.hi = 0; me.C.clear(); me.rev = newRev(); me.free = lock(me.rev); me.dirty = false; me.saved = Promise.resolve(); me.base = keyOf(id && me.h.get(id)); me.h.at?.(id);
  me.bg = doc.bg ? await loadImg(doc.bg).catch(() => null) : null; if (D !== me) return;
  if (id) { me.meta = {}; me.after = null; } me.prev = null; me.busy--; under(); dirty(); fit(); ui(); info(); say('');
}
/* ---------- コマの流れ ---------- */
const card = () => (D.id && D.h.get(D.id)) || D.meta;
/** コマの欄を変える。まだカードになっていないコマは、カードになるときに入れる */
function setCard(o) { if (D.id) D.h.set(D.id, o); else Object.assign(D.meta, o); D.sig = ''; ui(); dirty(); }
/** 前のコマ（薄く表示する） */
function under() {
  const me = D; if (!me.set.onion || !me.doc) { me.prev = null; return; } const L = me.h.ids(), i = me.id ? L.indexOf(me.id) - 1 : me.after ? L.indexOf(me.after) : L.length - 1, c = i >= 0 && me.h.get(L[i]), key = c && c.img; if (!key) { me.prev = null; return; } if (me.prev?.key === key) return;
  me.prev = { key }; loadImg(key).then((im) => { if (D === me && me.prev?.key === key) { me.prev.im = im; dirty(); } }).catch(() => {});
}
/** 並びに出す小さな絵。元の画像は大きいので、1 枚ずつ縮めて使う */
const TH = new Map(); let thq = Promise.resolve();
function thumb(el, id, img) {
  const t = TH.get(id); if (t && t.img === img) { el.style.backgroundImage = `url(${t.u})`; return; } if (t) el.style.backgroundImage = `url(${t.u})`;
  const me = D; thq = thq.then(async () => { if (D !== me || !el.isConnected) return; const m = await loadImg(img), k = Math.min(1, 200 / Math.max(m.naturalWidth, m.naturalHeight)), c = mk(m.naturalWidth * k, m.naturalHeight * k), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(m, 0, 0, c.width, c.height); const u = c.toDataURL('image/jpeg', 0.8); TH.set(id, { img, u }); if (el.isConnected) el.style.backgroundImage = `url(${u})`; }).catch(() => {});
}
/** 同じコマ・ほかのコマを描いているメンバー（カードの ID → 名前） */
export function who() { const me = D; if (!me) return; me.sig = ''; ui(); }
function whoBar() { const m = D.h.who?.() || new Map(), n = D.id && m.get(D.id), b = D.el.querySelector('.ydwh'), t = n ? n.join('さん・') + 'さんも、このコマを描いています' : ''; if (b.textContent !== t) b.textContent = t; b.hidden = !t; return m; }
function strip() {
  const W = whoBar(), esc = (x) => String(x).replace(/[&<>"]/g, '');
  if (D.fw.hidden || !D.doc) return; const L = D.h.ids(), C = L.map((i) => D.h.get(i)), S = C.map((c) => secOf(c.sec)), at0 = D.id ? -1 : D.after ? L.indexOf(D.after) + 1 : L.length;
  const sig = L.map((i, k) => i + ':' + S[k] + ':' + (C[k].img || '').length + ':' + (C[k].name || '') + (W.get(i) || '') + (camOf(C[k].cam) ? 'c' : '')).join() + '|' + D.id + at0 + secOf(D.meta.sec) + D.busy + D.set.onion + !D.nf.hidden; if (sig === D.sig) return; D.sig = sig;
  const one = (id, k, sec, cam) => `<button type="button" class="ydth" data-yd="to" data-l="${id}" aria-label="コマ ${k + 1}（${sec} 秒）"${id === (D.id || '') ? ' aria-current="true"' : ''}><i>${W.get(id) ? `<u>${esc(W.get(id).join('・'))}</u>` : ''}</i><span>${id ? k + 1 : '新規'}<em>${cam ? `<svg viewBox="0 0 24 24" aria-hidden="true">${I.cam}</svg>` : ''}${sec} 秒</em></span></button>`, H = L.map((id, k) => one(id, k, S[k], camOf(C[k].cam)));
  if (at0 >= 0) H.splice(at0, 0, one('', at0, secOf(D.meta.sec), camOf(D.meta.cam))); D.sq.innerHTML = H.join('') + `<button type="button" class="ydth ydad" data-yd="add" aria-label="新しいコマ" title="新しいコマ">${sv('plus')}</button>`;
  const E = [...D.sq.querySelectorAll('.ydth')]; E.forEach((b) => { const id = b.dataset.l, c = id && D.h.get(id); if (c && c.img) thumb(b.firstChild, id, c.img); });
  const a = D.sq.querySelector('[aria-current]'); if (a) { const x = a.offsetLeft - D.sq.offsetLeft; if (x < D.sq.scrollLeft || x + a.offsetWidth > D.sq.scrollLeft + D.sq.clientWidth) D.sq.scrollLeft = x - D.sq.clientWidth / 2 + a.offsetWidth / 2; }
  const i = L.indexOf(D.id), q = (k) => D.fw.querySelector(`[data-yd=${k}]`); q('mvl').disabled = D.busy || i <= 0; q('mvr').disabled = D.busy || i < 0 || i >= L.length - 1; q('dup').disabled = D.busy || i < 0; q('play').disabled = D.busy || (!L.length && D.doc.L.every(blank)); q('onion').setAttribute('aria-pressed', !!D.set.onion); q('info').setAttribute('aria-expanded', !D.nf.hidden);
  D.fw.querySelector('.ydk span').textContent = `合計 ${clock(sum(S))}`;
}
/** コマの情報：シーン・秒数・メモ・用紙・補助線 */
function info() {
  if (D.nf.hidden || !D.doc) return; const c = card(), esc = (x) => String(x ?? '').replace(/[&<>"]/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[z]), r = RATIO.find((x) => x[1] * D.doc.h === x[2] * D.doc.w), chk = (k, n) => `<label><input type="checkbox" data-ydf="${k}"${D.set[k] ? ' checked' : ''}> ${n}</label>`;
  D.nf.innerHTML = `<b>コマの情報</b><label class="ydr">シーン<select data-ydf="sceneId"><option value="">（シーン未割り当て）</option>${D.h.scenes().map(([i, n]) => `<option value="${esc(i)}"${i === c.sceneId ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label><label class="ydr">秒数<input type="number" data-ydf="sec" min="0.1" max="600" step="0.5" value="${secOf(c.sec)}"></label><label class="ydr yda">メモ<textarea data-ydf="cap" rows="2">${esc(c.cap)}</textarea></label><label class="ydr"${D.bg ? ' title="読み込んだ画像のあるコマは変えられません"' : ''}>画面比率<select data-ydf="rt"${D.bg ? ' disabled' : ''}>${r ? '' : '<option selected>画像に合わせる</option>'}${RATIO.map((x) => `<option${x === r ? ' selected' : ''}>${x[0]}</option>`).join('')}</select></label>${chk('third', '三分割の線を表示')}${chk('safe', 'セーフエリアを表示')}`;
}
function ratio(n) {
  const r = RATIO.find((x) => x[0] === n); if (!r || D.bg) return; D.set.rt = n; keep(); const d = D.doc; if (d.w === r[1] && d.h === r[2]) return; endText(); drop0();
  const x = (r[1] - d.w) / 2, y = (r[2] - d.h) / 2; d.w = r[1]; d.h = r[2]; D.C.clear(); if (d.L.every(blank)) { D.H = [{ L: d.L, a: D.act, w: d.w, h: d.h }]; D.hi = 0; } else change(d.L.map((l) => ({ ...l, s: l.s.map((s) => shift(s, x, y)) }))); fit(); ui();
}
/** コマを移るときの共通の処理：今のコマをカードに入れてから、f で決めたコマを開く */
async function hop(f) { const me = D; if (me.busy || me.closing) return; try { await flush(); } catch { me.h.toast('カードに入れられませんでした。もう一度お試しください'); return; } if (D === me) await f(me); }

/* ---------- レイヤーと、元に戻す ----------
   レイヤーの並び（doc.L）と線の並び（s）は書き換えず、変えるたびに新しい並びを作る。元に戻すは、前の並びに戻すだけで済む */
const lay = () => D.doc.L.find((l) => l.id === D.act) || D.doc.L[D.doc.L.length - 1];
const pre = (a, b) => { if (!a || a.length > b.length) return false; for (let i = a.length - 1; i >= 0; i--) if (a[i] !== b[i]) return false; return true; };
const wipe = (g) => { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.restore(); };
const sheet = () => { const c = mk(D.doc.w * RES, D.doc.h * RES), g = c.getContext('2d'); g.setTransform(RES, 0, 0, RES, 0, 0); return g; };
/** レイヤーの絵。前に描いた分の続きだけを描く。描いているレイヤーは、20 回前までの絵も別に持ち、元に戻すを速くする */
function pic(l) {
  const W = D.doc.w, H = D.doc.h, s = l.s; let c = D.C.get(l.id); if (!c) { if (!s.length) return null; D.C.set(l.id, c = { g: sheet(), list: [], ck: null, cl: null }); }
  if (c.list === s) return c; const n = s.length;
  if (pre(c.list, s)) put(c.g, s, c.list.length, n, W, H);
  else {
    const to = Math.max(0, n - 20); wipe(c.g); let a = 0;
    if (c.ck && pre(c.cl, s)) a = c.cl.length; else if (l.id === D.act && to) { if (!c.ck) c.ck = sheet(); else wipe(c.ck); put(c.ck, s, 0, to, W, H); c.cl = s.slice(0, to); a = to; } else { c.ck = c.cl = null; }
    if (a) c.g.drawImage(c.ck.canvas, 0, 0, W, H); put(c.g, s, a, n, W, H);
  }
  c.list = s; if (c.ck && l.id !== D.act) c.ck = c.cl = null;
  if (c.ck && n - c.cl.length > 45) { put(c.ck, s, c.cl.length, n - 20, W, H); c.cl = s.slice(0, n - 20); }
  return c;
}
function change(L, act = D.act) { D.doc.L = L; D.act = act; D.H.length = D.hi + 1; D.H.push({ L, a: act, w: D.doc.w, h: D.doc.h }); if (D.H.length > 300) D.H.shift(); D.hi = D.H.length - 1; touch(); dirty(); }
const setS = (s) => change(D.doc.L.map((l) => (l === lay() ? { ...l, s } : l)));
const commit = (k) => setS([...lay().s, k]);
function step(d) { const h = D.H[D.hi + d]; if (!h || D.live) return; D.hi += d; D.doc.L = h.L; D.act = h.a; if (h.w !== D.doc.w || h.h !== D.doc.h) { D.doc.w = h.w; D.doc.h = h.h; D.C.clear(); fit(); info(); } for (const id of [...D.C.keys()]) if (!h.L.some((l) => l.id === id)) D.C.delete(id); touch(); dirty(); }
const blank = (l) => firstOf(l.s) >= l.s.length;
/** 非表示のレイヤーには描かせない */
const can = () => { if (!lay().h) return true; say('非表示のレイヤーには描けません。レイヤーを表示するか、別のレイヤーを選んでください', true); clearTimeout(D.sayT); D.sayT = setTimeout(() => D && say(''), 5000); return false; };
function touch() { D.dirty = true; ui(); save(); }
function save() {
  const me = D, rev = me.rev, doc = { ...me.doc };
  // 前の保存が終わってから書く（順番が入れ替わらないように）。待っている間に増えた分は、最後の 1 回にまとめる
  me.want = doc; if (me.saving) return me.saved;
  me.saving = true;
  return me.saved = (async () => {
    await null;
    while (me.want) { const d = me.want; me.want = null; try { await write(rev, d); me.h.mark({ id: me.id, dw: rev }); me.bad = false; if (D === me && !me.want && me.st.classList.contains('bad')) say(''); } catch { me.bad = true; if (D === me) say('描いた線を保存できませんでした。ブラウザの空き容量を確認してください', true); } }
    me.saving = false;
  })();
}
const say = (t, bad) => { D.st.textContent = t; D.st.classList.toggle('bad', !!bad); };
/** 描いたものをカードに入れる */
async function flush() {
  const me = D; if (!me.doc) return; if (me.live) end(me.live.pid, false); endText(); drop0();
  if (!me.dirty) return;
  me.busy++; ui();
  try {
    await me.saved;
    if (!me.id && !me.doc.bg && !hasInk(me.doc)) { me.h.mark(null); me.dirty = false; return; } // 何も描いていない新しいコマは、カードにしない
    const img = await flatten(me.doc), now = me.id && me.h.get(me.id);
    // 描いている間に、ほかのメンバーが同じコマを描き直していたら、上書きせずに別のコマとして残す
    if (now && keyOf(now) !== me.base) { const { sceneId, cap, sec, cam, rid } = now; me.meta = { sceneId, cap, sec, cam, rid }; me.after = me.id; me.id = null; me.h.toast('ほかのメンバーがこのコマを更新したため、別のコマとして追加しました'); }
    me.id = me.h.put(me.id, img, me.bad ? '' : me.rev, me.id ? null : { ...me.meta, after: me.after }); me.base = keyOf(me.h.get(me.id)); me.h.at?.(me.id); me.meta = {}; me.after = null; me.dirty = false; me.h.mark(null);
    me.free?.(); me.rev = newRev(); me.free = lock(me.rev);
  } finally { me.busy--; }
}
export async function close() {
  const me = D; if (!me || me.closing) return; document.activeElement?.matches?.('#ydw .ydx1 *') && document.activeElement.blur(); me.closing = true;
  try { await flush(); } catch { me.closing = false; me.h.toast('カードに入れられませんでした。もう一度お試しください'); return; }
  me.free?.(); me.ro.disconnect(); cancelAnimationFrame(me.raf); me.off.forEach((f) => f()); me.el.remove(); D = null; me.h.closed(me.id);
}
const go = (d) => hop(async (me) => { // d：-1 前・1 次・0 新しいコマ（今のコマの次に、同じシーン・同じ大きさで作る）
  const L = me.h.ids(), c = me.id && me.h.get(me.id); if (!d) { const w = me.doc.w, h = me.doc.h; me.after = me.id; me.meta = c ? { ...(c.sceneId && { sceneId: c.sceneId }), ...(c.rid && { rid: c.rid }) } : {}; await load(null, me.bg ? null : [w, h]); return; }
  const j = (me.id ? L.indexOf(me.id) : me.after ? L.indexOf(me.after) + (d < 0 ? 1 : 0) : L.length) + d; if (!L[j]) { ui(); return; } await load(L[j]);
});

/* ---------- 表示 ---------- */
function size() { if (!D) return; const r = D.box.getBoundingClientRect(), k = Math.min(3, devicePixelRatio || 1); D.k = k; D.cv.width = Math.max(1, Math.round(r.width * k)); D.cv.height = Math.max(1, Math.round(r.height * k)); D.bw = r.width; D.bh = r.height; if (D.fit) fit(); else dirty(); }
function fit() { if (!D.doc) return; const p = Math.min(28, D.bw * 0.03), s = Math.max(0.05, Math.min((D.bw - p * 2) / D.doc.w, (D.bh - p * 2) / D.doc.h)); D.v = { s, x: (D.bw - D.doc.w * s) / 2, y: (D.bh - D.doc.h * s) / 2 }; D.fit = true; dirty(); }
function zoom(k, x = D.bw / 2, y = D.bh / 2) { const s = Math.min(16, Math.max(0.05, D.v.s * k)), r = s / D.v.s; D.v = { s, x: x - (x - D.v.x) * r, y: y - (y - D.v.y) * r }; hold(); }
/** 用紙が画面の外に出てしまわないようにする */
function hold() { const m = 60, v = D.v; v.x = Math.min(D.bw - m, Math.max(m - D.doc.w * v.s, v.x)); v.y = Math.min(D.bh - m, Math.max(m - D.doc.h * v.s, v.y)); D.fit = false; dirty(); }
function dirty() { if (D && D.ta) fitText(); if (D && !D.raf) D.raf = requestAnimationFrame(frame); }
function frame() {
  D.raf = 0; const g = D.g, k = D.k, v = D.v; if (!D.doc) return;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, D.cv.width, D.cv.height); g.setTransform(k * v.s, 0, 0, k * v.s, k * v.x, k * v.y);
  const W = D.doc.w, H = D.doc.h; g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip(); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
  if (D.bg) g.drawImage(D.bg, 0, 0, W, H);
  if (D.prev?.im) { const m = D.prev.im, z = Math.min(W / m.naturalWidth, H / m.naturalHeight), w = m.naturalWidth * z, h = m.naturalHeight * z; g.save(); g.globalAlpha = 0.28; g.globalCompositeOperation = 'multiply'; g.drawImage(m, (W - w) / 2, (H - h) / 2, w, h); g.restore(); }
  const L = D.live, A = lay(), X = D.sel;
  for (const l of D.doc.L) {
    if (l.h) continue; const c = pic(l), o = l.o ?? 1; g.globalAlpha = o;
    if (l === A && X) { g.drawImage(X.under, 0, 0, W, H); drop(g, X.I, X.m); }
    else if (c) g.drawImage(c.g.canvas, 0, 0, W, H);
    g.globalAlpha = 1;
    if (l === A && L && L.k.t !== 'era' && L.k.p.length) paint(g, { ...L.k, o: L.k.o * o, p: L.more ? L.k.p.concat(L.more) : L.k.p }, W, H);
  }
  g.restore();
  g.setTransform(k, 0, 0, k, 0, 0); const scr = (z) => [z[0] * v.s + v.x, z[1] * v.s + v.y];
  guides(g, scr); cams(g, scr);
  if (D.las) line2(g, D.las.P.map(scr), false);
  if (D.sel) { const q = corners().map(scr); line2(g, q, true); for (const z of [...q, scr(knob())]) { g.fillStyle = '#fff'; g.strokeStyle = '#26282b'; g.lineWidth = 1.5; g.beginPath(); if (z === q[0] || z === q[1] || z === q[2] || z === q[3]) g.rect(z[0] - 5, z[1] - 5, 10, 10); else g.arc(z[0], z[1], 6, 0, 6.2832); g.fill(); g.stroke(); } }
  if (D.hov && !D.pan && /^(pen|pencil|era)$/.test(D.eraHov ? 'era' : tool())) { const r = Math.max(1.5, cur().s / 2 * v.s); g.setTransform(k, 0, 0, k, 0, 0); for (const [c, w] of [['#fff', 2.5], ['#26282b', 1]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(D.hov[0], D.hov[1], r, 0, 6.2832); g.stroke(); } }
  D.el.querySelector('.ydz span').textContent = Math.round(v.s * 100) + '%';
}
function guides(g, scr) {
  const W = D.doc.w, H = D.doc.h, l = (a, b) => { const p = scr(a), q = scr(b); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }; if (!D.set.third && !D.set.safe) return; g.strokeStyle = 'rgba(74,143,208,.75)'; g.lineWidth = 1; g.beginPath();
  if (D.set.third) for (const k of [1 / 3, 2 / 3]) { l([W * k, 0], [W * k, H]); l([0, H * k], [W, H * k]); }
  if (D.set.safe) for (const m of [0.035, 0.05]) { const a = [W * m, H * m], b = [W * (1 - m), H * m], c = [W * (1 - m), H * (1 - m)], d = [W * m, H * (1 - m)]; l(a, b); l(b, c); l(c, d); l(d, a); } // 動きの枠 93%・文字の枠 90%
  g.stroke();
}
const CC = ['#4a8fd0', '#d0342c'], curCam = () => D.camd?.v || camOf(card().cam);
const quad = (f, W = D.doc.w / 1000, H = D.doc.h / 1000) => { const [x, y, w] = f; return [[x * W, y * H], [(x + w) * W, y * H], [(x + w) * W, (y + w) * H], [x * W, (y + w) * H]]; };
function cams(g, scr) {
  const v = curCam(); if (v) camDraw(g, v, ([x, y]) => scr([x * D.doc.w, y * D.doc.h]), tool() === 'cam');
}
/** at：用紙を 1 とした位置 → 描く先の位置 */
function camDraw(g, v, at, on) {
  const Q = [v.slice(0, 3), v.slice(3)].map((f) => quad(f, 1 / 1000, 1 / 1000).map(at)); g.lineJoin = 'miter';
  Q.forEach((q, i) => { g.strokeStyle = CC[i]; g.lineWidth = on ? 2 : 1.5; g.strokeRect(q[0][0], q[0][1], q[2][0] - q[0][0], q[2][1] - q[0][1]); g.fillStyle = CC[i]; g.font = '12px ' + FONT; const n = ['開始', '終了'][i], w = g.measureText(n).width + 10, y = i ? q[2][1] - 18 : q[0][1], x = i ? q[2][0] - w : q[0][0]; g.fillRect(x, y, w, 18); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(n, x + 5, y + 9.5);
    if (on) for (const z of q) { g.fillStyle = '#fff'; g.lineWidth = 1.5; g.fillRect(z[0] - 5, z[1] - 5, 10, 10); g.strokeRect(z[0] - 5, z[1] - 5, 10, 10); } });
  const c = Q.map((q) => [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2]), dx = c[1][0] - c[0][0], dy = c[1][1] - c[0][1]; if (Math.hypot(dx, dy) > 24) { const r = Math.atan2(dy, dx); g.strokeStyle = CC[1]; g.lineWidth = 2; g.beginPath(); g.moveTo(...c[0]); g.lineTo(...c[1]); for (const k of [2.6, -2.6]) { g.moveTo(...c[1]); g.lineTo(c[1][0] + Math.cos(r + k) * 11, c[1][1] + Math.sin(r + k) * 11); } g.stroke(); }
}
/** 枠をつかむ。角 → 大きさ、中 → 移動。重なっている所では、小さいほうの枠を先に選ぶ */
function camGrab(ev) {
  const v = curCam(); if (!v) return; const [x, y] = pt(ev), r = (ev.pointerType === 'mouse' ? 10 : 20) / D.v.s, F = [v.slice(0, 3), v.slice(3)], Q = F.map((f) => quad(f)); let i = -1, k = -1, d0 = r;
  Q.forEach((q, a) => q.forEach((z, b) => { const d = Math.hypot(z[0] - x, z[1] - y); if (d <= d0) { d0 = d; i = a; k = b; } }));
  if (i < 0) { const L = [1, 0].filter((a) => x >= Q[a][0][0] && x <= Q[a][2][0] && y >= Q[a][0][1] && y <= Q[a][2][1]).sort((a, b) => F[a][2] - F[b][2]); if (!L.length) return; i = L[0]; }
  D.camd = { pid: ev.pointerId, touch: ev.pointerType === 'touch', i, k, x, y, f: F[i], v: [...v] };
}
function camPull(ev) {
  const c = D.camd, [x, y] = pt(ev), dx = (x - c.x) / D.doc.w * 1000, dy = (y - c.y) / D.doc.h * 1000, [a, b, w] = c.f; let f;
  if (c.k < 0) f = [a + dx, b + dy, w]; else { const sx = c.k === 1 || c.k === 2 ? 1 : -1, sy = c.k > 1 ? 1 : -1, n = Math.max(80, Math.min(w + (dx * sx + dy * sy) / 2, sx > 0 ? 1000 - a : a + w, sy > 0 ? 1000 - b : b + w)); f = [sx > 0 ? a : a + w - n, sy > 0 ? b : b + w - n, n]; }
  c.v.splice(c.i * 3, 3, ...holdF(f)); dirty();
}
const line2 = (g, P, close) => { for (const [c, w] of [['#fff', 3], ['#26282b', 1.2]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); P.forEach((z, i) => (i ? g.lineTo(z[0], z[1]) : g.moveTo(z[0], z[1]))); if (close) g.closePath(); g.stroke(); } };
const tool = () => D.hold || D.set.tool, cur = () => D.set[D.live?.k.t === 'era' || D.eraHov ? 'era' : tool()] || D.set.pen;
/** スライダーの塗り。--rg は、つまみの位置（0〜1） */
export function fillRange(root) { for (const e of root.querySelectorAll('input[type=range]')) { const a = +e.min || 0, b = e.max === '' ? 100 : +e.max; e.style.setProperty('--rg', String(b > a ? Math.min(1, Math.max(0, (+e.value - a) / (b - a))) : 0)); } }
const toSize = (v) => Math.max(1, Math.round(Math.pow(v / 100, 2) * 149 + 1)), fromSize = (s) => Math.round(Math.sqrt((s - 1) / 149) * 100);
function ui() {
  const s = D.set, t = s.tool, el = D.el, q = (x) => el.querySelector(x), c = s[t], gap = t === 'fill';
  el.dataset.tool = tool();
  ['pen', 'pencil', 'era', 'fill', 'shape', 'text', 'sel', 'cam', 'hand'].forEach((k) => { const b = q(`[data-yd=${k}]`); b.setAttribute('aria-pressed', t === k); });
  const rs = q('[data-ydr=s]'), ro = q('[data-ydr=o]'); rs.disabled = !c; ro.disabled = !c || c.o === undefined; rs.previousElementSibling.textContent = gap ? 'すき間' : t === 'text' ? '大きさ' : '太さ'; rs.parentNode.title = gap ? '線がとぎれていても、この幅までのすき間はふさがっているものとして塗ります' : ''; if (c) { rs.value = gap ? c.s * 5 : fromSize(c.s); rs.nextElementSibling.textContent = c.s + ' px'; if (c.o !== undefined) { ro.value = c.o * 100; ro.nextElementSibling.textContent = Math.round(c.o * 100) + '%'; } }
  const col = c && c.c, own = col && !COL.includes(col);
  if (el.dataset.col !== String(col) + s.cc) { el.dataset.col = String(col) + s.cc; q('.ydc').innerHTML = COL.map((x, i) => `<button type="button" data-ydc="${x}" style="background:${x}" aria-label="${['黒', 'グレー', '薄いグレー', '赤', '青'][i]}" aria-pressed="${x === col}"${col ? '' : ' disabled'}></button>`).join('') + `<label style="background:${s.cc}"${own ? ' class="on"' : ''} title="カスタムカラー"><input type="color" value="${s.cc}" aria-label="カスタムカラー"${col ? '' : ' disabled'}></label>`; }
  const pb = q('[data-yd=line]'); pb.disabled = !c; pb.firstChild.style.background = col || 'transparent'; pb.lastChild.textContent = c ? c.s + ' px' : ''; if (!c) lineUi(false); q('.ydt [data-yd=add]').hidden = !D.fw.hidden;
  const L = D.h.ids(), i = D.id ? L.indexOf(D.id) : -1; q('.ydn b').textContent = i < 0 ? '新規' : `${i + 1} / ${L.length}`;
  const dis = (k, v) => { q(`[data-yd=${k}]`).disabled = !!v; };
  dis('undo', !D.sel && !D.ta && D.hi <= 0); dis('redo', !!D.sel || D.hi >= D.H.length - 1); dis('clr', !D.doc || blank(lay())); dis('prev', D.busy || (i < 0 ? !L.length : i === 0)); dis('next', D.busy || i < 0 || i >= L.length - 1); dis('add', D.busy || (i < 0 && (!D.doc || D.doc.L.every(blank))));
  // 用紙の上の帯：図形の種類・選択の操作
  const b = q('.ydb'), ic = (a, k, n, x = '') => btn(a, k, n, x), cm = t === 'cam' && curCam(), cn = cm && (CAMS.find((x) => x[2].join() === cm.join())?.[0] || 'own'), key = t + (t === 'shape' ? c.k : t === 'sel' ? !!D.sel : cn || ''); if (b.dataset.k !== key) { b.dataset.k = key; b.innerHTML = t === 'shape' ? [['line', '直線'], ['arrow', '矢印'], ['rect', '四角'], ['oval', '円']].map(([k, n]) => ic('k-' + k, k, n, ` aria-pressed="${c.k === k}"`)).join('') : t === 'cam' ? `<select data-ydcam aria-label="カメラワーク"><option value="">カメラワークなし</option>${CAMS.map((x) => `<option value="${x[0]}"${x[0] === cn ? ' selected' : ''}>${x[1]}</option>`).join('')}${cn === 'own' ? `<option value="own" selected>${camName(cm)}（調整済み）</option>` : ''}</select>` : t !== 'sel' ? '' : D.sel ? ic('sdup', 'dup', '複製') + ic('sflip', 'flip', '左右反転') + ic('sdel', 'clr', '選んだ所を削除（Delete）') + ic('sok', 'ok', '選択を解除（Esc）') : '<span>囲んだ所を選びます</span><button type="button" class="b" data-yd="sall">すべて選ぶ</button>'; b.hidden = !b.innerHTML; }
  q('[data-yd=lay]').setAttribute('aria-expanded', !D.ly.hidden); q('[data-yd=flow]').setAttribute('aria-expanded', !D.fw.hidden); layers(); strip(); fillRange(el);
}
/** レイヤーの一覧（上にあるものを上に表示） */
function layers() {
  if (D.ly.hidden || !D.doc || D.ly.contains(document.activeElement) && document.activeElement.matches('input')) return; const L = D.doc.L, A = lay(), i = L.indexOf(A), esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), at0 = D.ly.querySelector('.ydu')?.scrollTop || 0, d = (v) => (v ? ' disabled' : ''), on = document.activeElement?.closest?.('.ydy [data-yd]')?.dataset, was = on && [on.yd, on.l];
  D.ly.innerHTML = `<div class="ydh"><b>レイヤー</b>${btn('ladd', 'plus', L.length < MAXL ? 'レイヤーを追加' : `レイヤーは ${MAXL} 枚までです`, d(L.length >= MAXL))}${btn('lup', 'up', '上へ', d(i >= L.length - 1))}${btn('ldn', 'down', '下へ', d(i <= 0))}${btn('ldel', 'clr', 'レイヤーを削除', d(L.length < 2))}</div><div class="ydu">${[...L].reverse().map((l) => `<div class="ydw1${l === A ? ' on' : ''}">${btn('leye', l.h ? 'eyex' : 'eye', l.h ? '表示' : '非表示', ` data-l="${esc(l.id)}"`)}<button type="button" class="ydnm" data-yd="lsel" data-l="${esc(l.id)}" aria-pressed="${l === A}">${esc(l.n || 'レイヤー')}</button></div>`).join('')}${D.bg ? '<div class="ydw1 ydbg"><span>読み込んだ画像</span></div>' : ''}</div><label class="ydr">名前<input type="text" data-ydv="n" maxlength="20" value="${esc(A.n || '')}"></label><label class="ydr">濃さ<input type="range" min="5" max="100" step="5" data-ydv="o" value="${Math.round((A.o ?? 1) * 100)}"><output>${Math.round((A.o ?? 1) * 100)}%</output></label>`;
  D.ly.querySelector('.ydu').scrollTop = at0; if (was) (D.ly.querySelector(`[data-yd="${was[0]}"]${was[1] ? `[data-l="${CSS.escape(was[1])}"]` : ''}`) || D.el).focus({ preventScroll: true });
}
const keep = () => { try { localStorage.setItem(CKEY, JSON.stringify(D.set)); } catch { /* 設定は残せなくても描ける */ } };
function pick(t) { endText(); drop0(); D.set.tool = t; keep(); ui(); dirty(); }
/** 色・太さ・濃さのパネル */
const slim = () => innerWidth < 1100 || matchMedia('(pointer:coarse)').matches;
function lineUi(on) { on = on ?? D.pn.hidden; D.pn.hidden = !on; D.el.querySelector('[data-yd=line]').setAttribute('aria-expanded', on); if (!on) return; press(false); if (innerWidth < 900) { D.ly.hidden = D.nf.hidden = true; D.el.querySelector('[data-yd=lay]').setAttribute('aria-expanded', false); } }
function press(on) {
  const b = D.el.querySelector('[data-yd=press]'); on = on ?? D.pp.hidden; D.pp.hidden = !on; b.setAttribute('aria-expanded', on); if (!on) return; D.ly.hidden = D.nf.hidden = D.pn.hidden = true; D.el.querySelector('[data-yd=line]').setAttribute('aria-expanded', false); ui();
  const s = D.set; D.pp.innerHTML = `<b>筆圧</b><label><input type="checkbox" data-ydk="pr"${s.pr ? ' checked' : ''}> 筆圧で太さと濃さを変える</label><label class="ydr">感度<input type="range" min="1" max="5" data-ydk="k" value="${6 - s.k}"><output>${['かたい', '少しかたい', '標準', '少しやわらかい', 'やわらかい'][5 - s.k]}</output></label><label><input type="checkbox" data-ydk="finger"${finger() ? ' checked' : ''}> 指で描く</label><label><input type="checkbox" data-ydk="ge"${gest() ? ' checked' : ''}> 指のジェスチャーを使う</label><p>ペンを使うと、「指で描く」は自動でオフになり、指は移動と拡大に使えます。描く画面を開き直すと、元に戻ります。</p><b>筆圧の確認</b><p>用紙に線を描くと、ここに表示されます。</p><div class="ydq"><i></i></div><p class="ydx">入力：なし</p>`;
  fillRange(D.pp);
}
function meter(ev, pr) {
  if (D.pp.hidden) return; const x = D.pp.querySelector('.ydx'), i = D.pp.querySelector('.ydq i'); if (!x) return; i.style.width = Math.round(pr * 100) + '%';
  const n = { pen: 'ペン', touch: '指', mouse: 'マウス' }[ev.pointerType] || ev.pointerType, tl = tilt(ev);
  x.textContent = `入力：${n}　筆圧：${ev.pointerType === 'pen' && D.real ? Math.round(ev.pressure * 100) + '%' : '届いていません（速さで太さを変えています）'}${ev.pointerType === 'pen' && tl ? '　傾き：' + Math.round(tl) + '°' : ''}`;
}

/* 指が移動になっているとき、その場で「指で描く」に変えられるようにする */
function ask(on) { const b = D.el.querySelector('.ydf'); clearTimeout(D.ft); b.hidden = !on; if (on) D.ft = setTimeout(() => { if (D) b.hidden = true; }, 6000); }

/* ---------- 入力 ---------- */
const tilt = (ev) => { if (ev.altitudeAngle !== undefined && ev.pointerType === 'pen') return Math.min(90, Math.max(0, 90 - ev.altitudeAngle * 57.2958)); const a = Math.tan((ev.tiltX || 0) / 57.2958), b = Math.tan((ev.tiltY || 0) / 57.2958); return Math.min(90, Math.atan(Math.hypot(a, b)) * 57.2958); };
const loc = (ev) => { const r = D.rect; return [ev.clientX - r.left, ev.clientY - r.top]; };
const isEra = (ev) => ev.pointerType === 'pen' && (ev.button === 5 || (ev.buttons & 32) || ev.button === 2 || (ev.buttons & 2));
/* 1 回に届いた点（まとめて届いたものを含む）を線に足す。
   まとめて届いた点は、時刻が全部同じだったり、筆圧が 0 だったりする端末がある。速さは「1 回分の長さ ÷ 前回からの時間」で測り、筆圧の抜けは前後でつなぐ */
function add(ev, list, L) {
  const v = D.v, at = (q) => { const [x, y] = loc(q); return [(x - v.x) / v.s, (y - v.y) / v.s]; }, isPen = ev.pointerType === 'pen', dt = Math.max(1, ev.timeStamp - L.at), from = L.pr;
  if (isPen && (realPressure(ev.pressure) || list.some((q) => realPressure(q.pressure)))) D.real = true;
  const use = isPen && D.real; let len = 0, px = L.rx, py = L.ry;
  for (const q of list) { const [x, y] = at(q); len += Math.hypot(x - px, y - py); px = x; py = y; } L.rx = px; L.ry = py; L.at = ev.timeStamp;
  if (!D.set.pr) L.pr = L.k.t === 'pencil' ? 0.6 : 1; else if (!use && L.k.p.length) L.pr = bySpeed(len * v.s / dt, L.pr, dt);
  if (L.k.t === 'era') L.pr = 1;
  list.forEach((q, i) => {
    const [x, y] = at(q), r = (i + 1) / list.length; let p = from + (L.pr - from) * r;
    if (use && D.set.pr && L.k.t !== 'era') { const w = q.pressure > 0 || !(ev.pressure > 0) ? curve(q.pressure, D.set.k) : from + (curve(ev.pressure, D.set.k) - from) * r; p = L.k.p.length ? L.pp + (w - L.pp) * 0.5 : w; }
    if (!L.k.p.length || !D.set.pr || L.k.t === 'era') p = use && D.set.pr && L.k.t !== 'era' ? p : L.pr;
    L.pp = p; if (use && D.set.pr && L.k.t !== 'era' && i === list.length - 1) L.pr = p;
    if (L.k.p.length && Math.hypot(x - L.x, y - L.y) * v.s < 1.6) return; // 近すぎる点は、手や画面の細かい揺れなので使わない
    L.x = x; L.y = y;
    L.k.p.push(Math.round(L.x * 10), Math.round(L.y * 10), Math.round(p * 255), Math.round(L.k.t === 'pencil' ? (L.tl = Math.max(tilt(q), tilt(ev)) || L.tl || 0) : 0)); // 傾きの抜けは、直前の値でつなぐ
  });
  return L.pp;
}
function begin(ev, t) {
  const c = D.set[t], [cx, cy] = loc(ev), x = (cx - D.v.x) / D.v.s, y = (cy - D.v.y) / D.v.s;
  const L = D.live = { pid: ev.pointerId, touch: ev.pointerType === 'touch', x, y, rx: x, ry: y, at: ev.timeStamp, pr: 0.5, pp: 0.5, k: { t, ...(t === 'era' ? {} : { c: c.c, o: c.o }), s: c.s, p: [] } };
  if (t === 'shape') { L.k.t = c.k; return; }
  meter(ev, add(ev, [ev], L)); eraLive(L); dirty();
}
/* 消しゴムは、描きながら用紙に当てる */
function eraLive(L) { if (L.k.t !== 'era') return; const p = L.k.p, a = Math.max(0, (L.done || 0) - 8); if (p.length > (L.done || 0)) { const c = pic(lay()); if (c) { paint(c.g, { ...L.k, p: p.slice(a) }, D.doc.w, D.doc.h); L.wet = c; } L.done = p.length; } }
function end(pid, cancel, ev) {
  const L = D.live; if (!L || L.pid !== pid) return; D.live = null; L.more = null;
  if (L.wet) L.wet.list = null; // 描きながら消した分は、記録から描き直す
  if (cancel) { dirty(); return; }
  if (isShape(L.k.t)) { if (L.k.p.length && Math.hypot(L.k.p[4] - L.k.p[0], L.k.p[5] - L.k.p[1]) + (L.k.p[9] ? Math.abs(L.k.p[9] - L.k.p[1]) : 0) > 30) commit(L.k); dirty(); return; }
  if (ev && L.k.p.length > 4) { const [cx, cy] = loc(ev), x = (cx - D.v.x) / D.v.s, y = (cy - D.v.y) / D.v.s; if (Math.hypot(x - L.x, y - L.y) > 0.3) { const n = L.k.p.length; L.k.p.push(Math.round(x * 10), Math.round(y * 10), L.k.p[n - 2], L.k.p[n - 1]); } }
  if (L.k.t === 'era' && blank(lay())) { dirty(); return; }
  commit(L.k);
}
/* ---------- 塗りつぶし・図形・文字 ---------- */
const pt = (ev) => { const [x, y] = loc(ev); return [(x - D.v.x) / D.v.s, (y - D.v.y) / D.v.s]; };
function fillAt(x, y) {
  const { w, h } = D.doc, c = mk(w, h), g = c.getContext('2d', { willReadFrequently: true }), f = D.set.fill; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); if (D.bg) g.drawImage(D.bg, 0, 0, w, h);
  g.imageSmoothingQuality = 'high'; for (const l of D.doc.L) { if (l.h) continue; const q = pic(l); if (q) { g.globalAlpha = l.o ?? 1; g.drawImage(q.g.canvas, 0, 0, w, h); } }
  const m = flood(g.getImageData(0, 0, w, h).data, w, h, x, y, f.s); if (!m) return; const d = outline(m, w, h); if (d.length) commit({ t: 'fill', c: f.c, o: f.o, p: [], d });
}
function shapeTo(L, ev) {
  let [x, y] = pt(ev); if (ev.shiftKey) [x, y] = snap(L.k.t, L.x, L.y, x, y); const q = (a, b) => [Math.round(a * 10), Math.round(b * 10), 0, 0];
  L.k.p = L.k.t === 'line' || L.k.t === 'arrow' ? [...q(L.x, L.y), ...q(x, y)] : [...q(L.x, L.y), ...q(x, L.y), ...q(x, y), ...q(L.x, y)];
}
const textBox = (k) => { D.g.save(); D.g.font = `${k.s}px ${FONT}`; const T = k.x.split('\n'), w = Math.max(...T.map((t) => D.g.measureText(t).width)); D.g.restore(); return [w, T.length * k.s * LH]; };
/** 文字を入れる。すでにある文字の上を押したときは、その文字を直す（動かしたあとの文字は、絵として動いているので直せない） */
function textAt(x, y) {
  const S = lay().s, f = D.set.text; let old = null;
  for (let i = S.length - 1; i >= 0 && !old && S[i].t !== 'xf' && S[i].t !== 'clr'; i--) { const k = S[i]; if (k.t !== 'text') continue; const [w, h] = textBox(k), dx = x - k.p[0] / 10, dy = y - k.p[1] / 10; if (dx > -6 && dy > -6 && dx < w + 6 && dy < h + 6) old = k; }
  const t = D.ta = document.createElement('textarea'), k = old || { t: 'text', c: f.c, o: f.o, s: f.s, x: '', p: [Math.round(x * 10), Math.round((y - f.s * LH / 2) * 10), 0, 0, Math.round(x * 10) + 1000, Math.round((y - f.s * LH / 2) * 10), 0, 0] };
  t.className = 'ydtx'; t.setAttribute('aria-label', '文字'); t.rows = 1; t.spellcheck = false; t.value = k.x; D.tk = { k, old }; D.box.insertBefore(t, D.el.querySelector('.ydb')); t.oninput = fitText; if (old) setS(S.filter((z) => z !== old)); fitText(); t.focus(); ui();
}
function fitText() {
  const t = D.ta; if (!t) return; const { k } = D.tk, z = D.v.s; const [w] = textBox({ ...k, x: t.value || '　' });
  Object.assign(t.style, { left: k.p[0] / 10 * z + D.v.x + 'px', top: k.p[1] / 10 * z + D.v.y + 'px', color: k.c, font: `${k.s}px ${FONT}`, lineHeight: LH, width: w + k.s * 1.2 + 'px', height: t.value.split('\n').length * k.s * LH + 'px', transform: `scale(${z})` });
}
function endText(cancel) {
  const t = D.ta; if (!t) return; const { k, old } = D.tk, x = t.value.replace(/\s+$/, ''); D.ta = D.tk = null; t.remove(); const n = k;
  if (old) { step(-1); D.H.length = D.hi + 1; if (!cancel && x !== old.x) setS(lay().s.flatMap((z) => (z !== old ? [z] : x ? [{ ...n, x }] : []))); } else if (!cancel && x) commit({ ...n, x });
  ui(); dirty(); D.el.focus({ preventScroll: true });
}

/* ---------- 選択して動かす ---------- */
const corners = () => { const { I, m } = D.sel; return [[I.x, I.y], [I.x + I.w, I.y], [I.x + I.w, I.y + I.h], [I.x, I.y + I.h]].map((z) => mapAt(m, ...z)); };
const mid = () => { const q = corners(); return [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2]; };
/** 回すつまみ。用紙の上に出てしまうときは、下に置く */
const knob = () => { const q = corners(), c = mid(), f = (a, b) => { const t = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], l = Math.hypot(t[0] - c[0], t[1] - c[1]) || 1, d = 26 / D.v.s; return [t[0] + (t[0] - c[0]) / l * d, t[1] + (t[1] - c[1]) / l * d]; }, a = f(q[0], q[1]); return a[1] * D.v.s + D.v.y < 14 ? f(q[2], q[3]) : a; };
/** P で囲んだ所を選ぶ。枠は、中に描いてあるものに合わせて縮める */
function select(P) {
  const c = pic(lay()), I = c && P.length > 2 && lift(c.g.canvas, P, D.doc.w, D.doc.h), d = I && I.c.getContext('2d').getImageData(0, 0, I.c.width, I.c.height).data; let a = 1e9, b = 1e9, e = -1, f = -1;
  if (d) for (let y = 0, i = 3; y < I.c.height; y++) for (let x = 0; x < I.c.width; x++, i += 4) if (d[i] > 8) { if (x < a) a = x; if (x > e) e = x; if (y < b) b = y; f = y; }
  if (e < 0) { say('囲んだ所に、このレイヤーの線がありません'); clearTimeout(D.sayT); D.sayT = setTimeout(() => D && say(''), 4000); ui(); dirty(); return; }
  const t = mk(e - a + 1, f - b + 1); t.getContext('2d').drawImage(I.c, -a, -b); const u = sheet(); u.drawImage(c.g.canvas, 0, 0, D.doc.w, D.doc.h); hole(u, P);
  D.sel = { P, m: ID, u: 0, under: u.canvas, I: { c: t, x: I.x + a / RES, y: I.y + b / RES, w: (e - a + 1) / RES, h: (f - b + 1) / RES } }; say(''); ui(); dirty();
}
/** 選択を確定して解除する。del のときは、選んだ所を消す */
function drop0(del) {
  const X = D.sel; if (!X) return; D.sel = D.drag = null; const p = X.P.flatMap((z) => [Math.round(z[0] * 10), Math.round(z[1] * 10), 0, 0]);
  if (del) { if (!X.u) commit({ t: 'xf', p }); } else if (X.u || !isId(X.m)) commit({ t: 'xf', p, m: X.m.map((v) => +v.toFixed(5)), ...(X.u ? { u: 1 } : {}) }); ui(); dirty();
}
function copy() {
  const X = D.sel, m = X.m, P = X.P.map((z) => mapAt(m, z[0], z[1])); if (X.u || !isId(m)) { drop0(); select(P); } if (!D.sel) return;
  D.sel.under = pic(lay()).g.canvas; D.sel.u = 1; D.sel.m = [1, 0, 0, 1, 24, 24]; ui(); dirty();
}
const warp = (m) => { D.sel.m = mul(m, D.sel.m); dirty(); };
function grab(ev) { // 押した所：角 → 拡大、つまみ → 回転、中 → 移動
  const [x, y] = pt(ev), r = (ev.pointerType === 'mouse' ? 10 : 20) / D.v.s, q = corners(), k = knob(), c = mid(), near = (z) => Math.hypot(z[0] - x, z[1] - y) < r; let a = 'move';
  if (near(k)) a = 'rot'; else { const i = q.map((z) => Math.hypot(z[0] - x, z[1] - y)).reduce((b, d, j, D0) => (d < D0[b] ? j : b), 0); if (near(q[i])) { a = 'size'; c.splice(0, 2, ...q[(i + 2) % 4]); } else { let s = 0; q.forEach((z, j) => { const w = q[(j + 1) % 4]; s += Math.sign((w[0] - z[0]) * (y - z[1]) - (w[1] - z[1]) * (x - z[0])); }); if (Math.abs(s) < 4) return false; } }
  D.drag = { pid: ev.pointerId, touch: ev.pointerType === 'touch', a, x, y, c, m: D.sel.m }; return true;
}
function pull(ev) {
  const d = D.drag, [x, y] = pt(ev), [cx, cy] = d.c; let m;
  if (d.a === 'move') m = [1, 0, 0, 1, x - d.x, y - d.y];
  else if (d.a === 'rot') { let r = Math.atan2(y - cy, x - cx) - Math.atan2(d.y - cy, d.x - cx); if (ev.shiftKey) r = Math.round(r / (Math.PI / 12)) * (Math.PI / 12); m = about(cx, cy, 1, 1, r); }
  else { const ux = d.x - cx, uy = d.y - cy, k = Math.max(0.05, ((x - cx) * ux + (y - cy) * uy) / Math.max(1e-6, ux * ux + uy * uy)); m = about(cx, cy, k, k, 0); }
  D.sel.m = mul(m, d.m); dirty();
}

/* ---------- 色の取得・指のジェスチャー・操作の一覧 ---------- */
/** 用紙の見えている色を、今の道具の色にする */
function pickColor(x, y) {
  const c = D.set[D.set.tool], { w, h } = D.doc; if (!c || !c.c || D.busy) return; if (x < 0 || y < 0 || x >= w || y >= h) return;
  const g = mk(1, 1).getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1); g.translate(-Math.floor(x), -Math.floor(y)); if (D.bg) g.drawImage(D.bg, 0, 0, w, h);
  for (const l of D.doc.L) { const q = !l.h && pic(l); if (q) { g.globalAlpha = l.o ?? 1; g.drawImage(q.g.canvas, 0, 0, w, h); } }
  const v = '#' + [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join(''); c.c = v; if (!COL.includes(v)) D.set.cc = v;
  if (D.ta) { D.tk.k = { ...D.tk.k, c: v }; fitText(); } keep(); ui(); dirty(); note('色を取得しました');
}
function note(t) { say(t); clearTimeout(D.sayT); const me = D; D.sayT = setTimeout(() => { if (D === me && me.st.textContent === t) say(''); }, 1500); }
const TAP = 350, SLOP = 14;
const gest = () => D.set.ge !== false;
/** 指を置いたとき。手のひらの誤動作を防ぐため、ペンを使った直後と、接している面が大きいときは数えない */
function gDown(ev, x, y) {
  const n = touches().length, now = performance.now(); clearTimeout(D.lp);
  if (n === 1) D.ge = { t: now, n: 1, ok: gest() && now - (D.penAt || -1e9) > 700, tap: true, v: { ...D.v }, fit: D.fit, P: new Map() };
  const G = D.ge; if (!G) return; G.n = Math.max(G.n, n); if (Math.max(ev.width || 0, ev.height || 0) > 70) G.ok = false; if (now - G.t > 250) G.tap = false; G.P.set(ev.pointerId, [x, y, x, y]);
  if (n === 1 && G.ok && D.set[D.set.tool]?.c) { const at = pt(ev), id = ev.pointerId; D.lp = setTimeout(() => { if (!D || D.ge !== G || G.n > 1 || !G.tap) return; G.ok = false; if (D.live && D.live.pid === id) end(id, true); D.tap = null; pickColor(...at); }, 550); }
}
function gMove(ev, x, y) { const G = D.ge, p = G && G.P.get(ev.pointerId); if (!p) return; p[2] = x; p[3] = y; if (G.tap && Math.hypot(x - p[0], y - p[1]) > SLOP) { G.tap = false; clearTimeout(D.lp); } }
/** 指を離したとき。すべて離れたら、何の操作だったかを決める */
function gUp(cancel, act) {
  const G = D.ge; clearTimeout(D.lp); if (!G) return; if (cancel) G.ok = false; if (touches().length) return; D.ge = null; if (!G.ok || G.n < 2 || D.busy) return;
  const ms = performance.now() - G.t, back = () => { D.v = G.v; D.fit = G.fit; dirty(); };
  if (G.tap && ms < TAP) {
    back(); if (G.n === 2) { const un = D.sel || D.hi > 0; act.undo(); note(un ? '元に戻しました' : '元に戻せる操作はありません'); }
    else if (G.n === 3) { const re = !D.sel && D.hi < D.H.length - 1; act.redo(); note(re ? 'やり直しました' : 'やり直せる操作はありません'); } else if (G.n === 4) act.bare();
  } else if (G.n === 3 && ms < 700) {
    const M = [...G.P.values()].map((p) => [p[2] - p[0], p[3] - p[1]]), dir = Math.sign(M[0][0]); if (M.length === 3 && M.every((m) => m[0] * dir > 50 && Math.abs(m[1]) < Math.abs(m[0]) * 0.6)) { back(); if (dir < 0) act.next(); else act.prev(); }
  }
}
const KEYS = [['指のジェスチャー', [['2 本指でタップ', '元に戻す'], ['3 本指でタップ', 'やり直す'], ['4 本指でタップ', 'メニューを隠す・表示'], ['3 本指で左右にスワイプ', '次・前のコマ'], ['2 本指で動かす', '移動・拡大・縮小'], ['1 本指で長押し', '色を取得']]],
  ['道具', [['P・N・E', 'ペン・鉛筆・消しゴム'], ['X', '消しゴムと前の道具を切り替え'], ['G・U・T', '塗りつぶし・図形・文字'], ['Shift+U', '図形の種類を切り替え'], ['V・C・H', '選択・カメラワーク・移動'], ['スペース（押している間）', '移動'], ['S', '色・太さ・濃さ'], ['[ ・ ]', '太さ'], ['Shift+[ ・ Shift+]', '濃さ'], ['1〜5', '色を選ぶ'], ['I ・ Alt+クリック', '色を取得']]],
  ['編集', [['Ctrl+Z', '元に戻す'], ['Ctrl+Y ・ Ctrl+Shift+Z', 'やり直す'], ['Ctrl+A', 'すべて選択'], ['Delete', '選んだ所を削除'], ['Ctrl+Delete', 'レイヤーの線をすべて削除'], ['矢印キー', '選んだ所を移動'], ['↑・↓（選択していないとき）', 'レイヤーを選ぶ'], ['Shift+L', 'レイヤーを追加']]],
  ['コマ', [[', ・ .', '前・次のコマ'], ['Shift+N', '新しいコマ'], ['Ctrl+D', 'コマを複製'], ['Enter', '続けて再生'], ['O', '前のコマを薄く表示'], ['M', 'コマの情報']]],
  ['表示', [['Ctrl++ ・ Ctrl+-', '拡大・縮小'], ['0', '全体を表示'], ['L ・ F', 'レイヤー・コマの並び'], ['Shift+F', 'メニューを隠す・表示'], ['?', '操作の一覧'], ['Esc', '閉じる']]]];
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');
function helpUi(on) {
  const b = D.kh; b.hidden = !on; D.el.querySelector('.ydz [data-yd=keys]').setAttribute('aria-expanded', !!on); if (!on) { D.el.focus({ preventScroll: true }); return; }
  D.pp.hidden = true; D.el.querySelector('[data-yd=press]').setAttribute('aria-expanded', false);
  if (!b.innerHTML) b.innerHTML = `<div class="ydh"><b>操作の一覧</b>${btn('keys', 'close', '閉じる（Esc）')}</div><div class="ydkl">${KEYS.map(([t, L]) => `<section><b>${t}</b><dl>${L.map(([k, n]) => `<dt>${MAC ? k.replace(/Ctrl/g, '⌘').replace(/Alt/g, 'Option') : k}</dt><dd>${n}</dd>`).join('')}</dl></section>`).join('')}</div>`; b.querySelector('button').focus({ preventScroll: true });
}

const touches = () => [...D.P.values()].filter((p) => p.t === 'touch');
function bind() {
  const cv = D.cv, el = D.el, off = D.off = [], on = (t, k, f, o) => { t.addEventListener(k, f, o); off.push(() => t.removeEventListener(k, f, o)); };
  const down = (ev) => {
    if (!D.doc || D.busy || D.closing) return; ev.preventDefault(); D.rect = cv.getBoundingClientRect(); try { cv.setPointerCapture(ev.pointerId); } catch { /* 取り込めなくても描ける */ }
    if (!D.pn.hidden && slim()) lineUi(false); // 狭い画面では、描き始めたら閉じる
    const had = !!D.ta; if (had) endText(); else el.focus({ preventScroll: true });
    if (ev.pointerType === 'pen') { D.penAt = performance.now(); clearTimeout(D.lp); if (D.ge) D.ge.ok = false; ask(false); if (!D.pen) { D.pen = true; if (!D.pp.hidden) press(true); } }
    const [x, y] = loc(ev), pen = [...D.P.values()].some((p) => p.t === 'pen'); D.P.set(ev.pointerId, { t: ev.pointerType, x, y });
    if (ev.pointerType === 'touch') {
      if (pen) return; // ペンで描いている間は、手のひらや指を無視する
      gDown(ev, x, y);
      if (touches().length > 1) { if (D.live && D.live.touch) end(D.live.pid, true); D.tap = D.las = D.camd = null; if (D.drag) { D.sel.m = D.drag.m; D.drag = null; } D.pan = 'touch'; D.pin = null; dirty(); return; }
      if (!finger() || tool() === 'hand') { if (tool() !== 'hand') ask(true); D.pan = 'touch'; D.pin = null; return; }
    } else if (ev.pointerType === 'pen') { if (D.live && D.live.touch) end(D.live.pid, true); D.pan = null; }
    if (tool() === 'hand' || ev.button === 1) { D.pan = ev.pointerId; dirty(); return; }
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (ev.altKey && ev.pointerType !== 'touch' && D.set[tool()]?.c && !D.live) { pickColor(...pt(ev)); return; }
    if (D.live || D.las || D.drag || D.camd) return; const t = isEra(ev) ? 'era' : tool();
    if (t === 'sel') { if (D.sel && grab(ev)) return; drop0(); if (can()) D.las = { pid: ev.pointerId, P: [pt(ev)] }; return; }
    if (t === 'cam') { camGrab(ev); return; }
    if (D.sel) drop0(); if (had && t === 'text') return; if (!can()) return;
    if (t === 'fill' || t === 'text') { D.tap = { pid: ev.pointerId, t, x, y }; return; }
    begin(ev, t);
  };
  const move = (ev) => {
    if (!D.doc) return; if (!D.P.size) D.rect = cv.getBoundingClientRect(); const p = D.P.get(ev.pointerId), [x, y] = loc(ev);
    if (ev.pointerType === 'pen') D.penAt = performance.now(); if (ev.pointerType === 'touch') gMove(ev, x, y); if (ev.pointerType !== 'touch') { D.hov = [x, y]; D.eraHov = isEra(ev); dirty(); } else D.hov = null;
    if (!p) return; const px = p.x, py = p.y; p.x = x; p.y = y;
    if (D.las && D.las.pid === ev.pointerId) { const q = pt(ev), z = D.las.P[D.las.P.length - 1]; if (Math.hypot(q[0] - z[0], q[1] - z[1]) * D.v.s > 3) D.las.P.push(q); dirty(); return; }
    if (D.drag && D.drag.pid === ev.pointerId) { pull(ev); return; }
    if (D.camd && D.camd.pid === ev.pointerId) { camPull(ev); return; }
    if (D.live && D.live.pid === ev.pointerId) {
      if (isShape(D.live.k.t)) { shapeTo(D.live, ev); dirty(); return; }
      let c = ev.getCoalescedEvents ? ev.getCoalescedEvents() : []; if (!c.length) c = [ev]; meter(ev, add(ev, c, D.live));
      if (D.live.k.t === 'era') eraLive(D.live); else { const L = D.live, n = L.k.p.length, f = ev.getPredictedEvents ? ev.getPredictedEvents().slice(0, 2) : []; L.more = [];
        for (const q of f.length ? f : [ev]) { const [a, b] = loc(q); L.more.push(Math.round((a - D.v.x) / D.v.s * 10), Math.round((b - D.v.y) / D.v.s * 10), L.k.p[n - 2], L.k.p[n - 1]); } }
      dirty(); return;
    }
    if (D.pan === ev.pointerId) { D.v.x += x - px; D.v.y += y - py; hold(); return; }
    if (D.pan === 'touch' && p.t === 'touch') {
      const T = touches().slice(0, 2), m = T.length > 1 ? { x: (T[0].x + T[1].x) / 2, y: (T[0].y + T[1].y) / 2, d: Math.hypot(T[0].x - T[1].x, T[0].y - T[1].y), n: 2 } : { x: T[0].x, y: T[0].y, d: 0, n: 1 }, o = D.pin; D.pin = m;
      if (!o || o.n !== m.n) return; D.v.x += m.x - o.x; D.v.y += m.y - o.y; if (o.d > 8 && m.d > 8) zoom(m.d / o.d, m.x, m.y); else hold();
    }
  };
  const up = (ev, cancel) => { if (!D.P.has(ev.pointerId)) return; D.P.delete(ev.pointerId);
    if (D.las && D.las.pid === ev.pointerId) { const P = D.las.P; D.las = null; if (!cancel) select(P); }
    if (D.drag && D.drag.pid === ev.pointerId) { if (cancel) D.sel.m = D.drag.m; D.drag = null; }
    if (D.camd && D.camd.pid === ev.pointerId) { const v = D.camd.v; D.camd = null; if (!cancel) setCard({ cam: v }); }
    if (D.tap && D.tap.pid === ev.pointerId) { const a = D.tap, [x, y] = pt(ev); D.tap = null; if (!cancel && x >= 0 && y >= 0 && x < D.doc.w && y < D.doc.h) { if (a.t === 'fill') fillAt(x, y); else textAt(x, y); } }
    if (D.live && D.live.pid === ev.pointerId) end(ev.pointerId, cancel, cancel ? null : ev); if (D.pan === ev.pointerId) D.pan = null; if (D.pan === 'touch') { D.pin = null; if (!touches().length) D.pan = null; } if (ev.pointerType === 'touch') gUp(cancel, act); else if (ev.pointerType === 'pen') D.penAt = performance.now(); dirty(); };
  on(cv, 'pointerdown', down); on(cv, 'pointermove', move); on(cv, 'pointerup', (e) => up(e, false)); on(cv, 'pointercancel', (e) => up(e, e.pointerType === 'touch')); on(cv, 'pointerleave', () => { D.hov = null; dirty(); });
  on(el, 'contextmenu', (e) => e.preventDefault()); for (const k of ['touchstart', 'touchmove']) on(cv, k, (e) => e.preventDefault(), { passive: false }); for (const k of ['gesturestart', 'gesturechange']) on(el, k, (e) => e.preventDefault(), { passive: false });
  on(D.box, 'wheel', (e) => { if (e.target.closest('.ydp')) return; e.preventDefault(); if (!D.doc || D.live) return; const r = cv.getBoundingClientRect(), u = e.deltaMode ? 30 : 1; if (e.ctrlKey || e.metaKey || !(e.shiftKey || (e.deltaX && !e.deltaMode))) zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * u)) * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top); else { D.v.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * u; D.v.y -= (e.shiftKey ? 0 : e.deltaY) * u; hold(); } }, { passive: false });
  const act = {
    close, undo: () => { if (D.live) return; if (D.ta) endText(true); else if (D.sel) { D.sel = D.drag = null; ui(); dirty(); } else step(-1); }, redo: () => { if (!D.sel && !D.ta) step(1); },
    finger: () => { D.set.fg = 'on'; keep(); ask(false); if (!D.pp.hidden) press(true); }, clr: () => { D.sel = null; if (!blank(lay())) commit({ t: 'clr' }); },
    lay: () => { const on = D.ly.hidden; press(false); if (innerWidth < 900) lineUi(false); D.nf.hidden = true; D.ly.hidden = !on; D.set.lay = on; keep(); ui(); },
    flow: () => { D.fw.hidden = !D.fw.hidden; D.set.flow = !D.fw.hidden; D.sig = ''; if (D.fw.hidden) D.nf.hidden = true; keep(); ui(); }, info: () => { const on = D.nf.hidden; press(false); if (innerWidth < 900) lineUi(false); D.ly.hidden = true; D.nf.hidden = !on; info(); ui(); }, onion: () => { D.set.onion = !D.set.onion; keep(); under(); ui(); dirty(); },
    to: (id) => { if (id === (D.id || '')) return; hop(() => load(id)); }, dup: () => hop((me) => { const n = me.id && me.h.dup(me.id); return n && load(n); }), mvl: () => mv(-1), mvr: () => mv(1),
    play: () => hop((me) => { ui(); if (me.id) me.after = null; play(me.h, me.id || me.after); }), cam: () => pick('cam'),
    lsel: (id) => { endText(); drop0(); D.act = id; ui(); dirty(); }, leye: (id) => { endText(); drop0(); change(D.doc.L.map((l) => { if (l.id !== id) return l; const { h, ...o } = l; return h ? o : { ...o, h: 1 }; })); },
    ladd: () => { endText(); drop0(); const L = D.doc.L, i = L.indexOf(lay()); if (L.length >= MAXL) return; let n = L.length + 1; while (L.some((l) => l.n === 'レイヤー ' + n)) n++; const l = { id: 'l' + Date.now().toString(36), n: 'レイヤー ' + n, s: [] }; change([...L.slice(0, i + 1), l, ...L.slice(i + 1)], l.id); },
    ldel: () => { endText(); D.sel = null; const L = D.doc.L, i = L.indexOf(lay()); if (L.length < 2) return; const N = L.filter((_, j) => j !== i); change(N, N[Math.max(0, i - 1)].id); },
    lup: () => swap(1), ldn: () => swap(-1), sdup: copy, sdel: () => drop0(true), sok: () => drop0(), sflip: () => { const [x, y] = mid(); warp(about(x, y, -1, 1, 0)); }, sall: () => { if (can()) select([[0, 0], [D.doc.w, 0], [D.doc.w, D.doc.h], [0, D.doc.h]]); },
    fill: () => pick('fill'), shape: () => pick('shape'), text: () => pick('text'), sel: () => pick('sel'), press: () => press(), prev: () => go(-1), next: () => go(1), add: () => go(0), zi: () => zoom(1.25), zo: () => zoom(0.8), fit, pen: () => pick('pen'), pencil: () => pick('pencil'), era: () => pick('era'), hand: () => pick('hand'),
  };
  act.keys = () => helpUi(D.kh.hidden); act.bare = () => { const on = el.classList.toggle('ydbr'); el.querySelector('[data-yd=bare]').hidden = !on; if (on) { press(false); D.kh.hidden = true; } };
  act.line = () => { if (D.set[D.set.tool]) lineUi(); };
  act.wipe = () => { drop0(); act.clr(); };
  const mv = (d) => { if (!D.id || D.busy) return; D.h.move(D.id, d); under(); ui(); };
  const swap = (d) => { endText(); drop0(); const L = [...D.doc.L], i = L.indexOf(lay()), j = i + d; if (!L[j]) return; [L[i], L[j]] = [L[j], L[i]]; change(L); };
  for (const k of ['line', 'arrow', 'rect', 'oval']) act['k-' + k] = () => { D.set.shape.k = k; keep(); ui(); };
  on(el, 'click', (e) => { const b = e.target.closest('[data-yd],[data-ydc]'); if (!b || b.disabled || (!D.doc && b.dataset.yd !== 'close')) return; if (b.dataset.ydc) { D.set[D.set.tool].c = b.dataset.ydc; if (D.ta) { D.tk.k = { ...D.tk.k, c: b.dataset.ydc }; fitText(); D.ta.focus(); } keep(); ui(); if (slim() && !D.ta) lineUi(false); return; } if (D.busy && b.dataset.yd !== 'close') return; act[b.dataset.yd](b.dataset.l); });
  on(el, 'input', (e) => {
    const t = e.target, s = D.set; if (t === D.ta) return; if (t.type === 'range') fillRange(t.parentNode);
    if (t.dataset.ydf || t.dataset.ydcam !== undefined) return;
    if (t.dataset.ydv) { if (t.dataset.ydv === 'o') t.nextElementSibling.textContent = t.value + '%'; const A = lay(), v = t.dataset.ydv === 'o' ? { o: +t.value / 100 } : { n: t.value.trim() || A.n }; D.doc.L = D.doc.L.map((l) => (l === A ? { ...l, ...v } : l)); D.lv = true; dirty(); return; }
    if (t.dataset.ydr === 's') { s[s.tool].s = s.tool === 'fill' ? Math.round(+t.value / 5) : toSize(+t.value); t.nextElementSibling.textContent = el.querySelector('.ydpb span').textContent = s[s.tool].s + ' px'; if (D.ta) { D.tk.k = { ...D.tk.k, s: s.text.s }; fitText(); } } else if (t.dataset.ydr === 'o') { s[s.tool].o = +t.value / 100; t.nextElementSibling.textContent = t.value + '%'; }
    else if (t.type === 'color') { s.cc = s[s.tool].c = t.value; t.parentNode.style.background = el.querySelector('.ydpb i').style.background = t.value; t.parentNode.classList.add('on'); el.querySelectorAll('[data-ydc]').forEach((b) => b.setAttribute('aria-pressed', 'false')); el.dataset.col = t.value + t.value; }
    else if (t.dataset.ydk === 'k') { s.k = 6 - +t.value; t.nextElementSibling.textContent = ['かたい', '少しかたい', '標準', '少しやわらかい', 'やわらかい'][5 - s.k]; } else if (t.dataset.ydk === 'finger') { s.fg = t.checked ? 'on' : 'off'; ask(false); } else if (t.dataset.ydk) s[t.dataset.ydk] = t.checked;
    keep(); dirty();
  });
  on(el, 'change', (e) => {
    const t = e.target, k = t.dataset.ydf; if (t.dataset.ydcam !== undefined) { if (t.value === 'own') return; const c = CAMS.find((x) => x[0] === t.value); setCard({ cam: c ? [...c[2]] : undefined }); D.el.focus({ preventScroll: true }); return; } if (!k) return;
    if (k === 'third' || k === 'safe') { D.set[k] = t.checked; keep(); dirty(); } else if (k === 'rt') ratio(t.value); else if (k === 'sec') { const v = secOf(t.value); t.value = v; setCard({ sec: v }); } else setCard({ [k]: t.value });
  });
  on(el, 'change', (e) => { if (!e.target.dataset.ydv || !D.lv) return; D.lv = false; const L = D.doc.L, n = e.target.dataset.ydv === 'n'; change(L); if (!n) return; const b = D.ly.querySelector('.on .ydnm'); if (b) b.textContent = lay().n; });
  const near = (d) => { const L = D.doc.L, l = L[L.indexOf(lay()) + d]; if (l) { act.lsel(l.id); note('レイヤー：' + (l.n || 'レイヤー')); } };
  // 本体のショートカット（元に戻すなど）が、裏で動かないようにする
  on(window, 'keydown', (e) => {
    if (D.ta && e.target === D.ta) { e.stopImmediatePropagation(); if (!e.isComposing && e.keyCode !== 229 && (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey)))) { e.preventDefault(); endText(e.key === 'Escape'); } return; }
    if (document.getElementById('ydv')) return;
    if (e.target.matches?.('#ydw input[type=text],#ydw input[type=number],#ydw textarea,#ydw select')) { e.stopImmediatePropagation(); if (!e.isComposing && e.keyCode !== 229 && ((e.key === 'Enter' && !e.target.matches('textarea,select')) || e.key === 'Escape')) { e.target.blur(); el.focus(); } return; }
    if (e.isComposing) return; const k = e.key.toLowerCase(), m = e.ctrlKey || e.metaKey, rng = e.target.matches?.('input[type=range]') && /^(arrow|home|end|page)/.test(k); if (rng || k === 'tab' || ((k === 'enter' || k === ' ') && e.target.closest?.('#ydw button,#ydw input'))) { e.stopImmediatePropagation(); return; }
    if (e.altKey || /^f\d/.test(k)) return; e.stopImmediatePropagation(); if (!D.doc) return;
    let f = null; if (m) f = k === 'z' ? (e.shiftKey ? act.redo : act.undo) : k === 'y' ? act.redo : k === '0' ? fit : k === 'a' ? () => { pick('sel'); act.sall(); } : k === 's' ? () => save() : k === '+' || k === '=' || k === ';' ? act.zi : k === '-' ? act.zo : k === 'o' || k === 'p' ? () => {} : k === 'd' ? act.dup : k === 'delete' || k === 'backspace' ? act.wipe : null;
    else if (e.shiftKey && { l: 1, n: 1, u: 1, f: 1 }[k]) f = { l: act.ladd, f: act.bare, n: () => { if (!el.querySelector('[data-yd=add]').disabled) act.add(); }, u: () => { const K = ['line', 'arrow', 'rect', 'oval'], c = D.set.shape; if (tool() === 'shape') c.k = K[(K.indexOf(c.k) + 1) % 4]; act.shape(); } }[k];
    else if (k === '{' || k === '}') f = () => { const c = D.set[D.set.tool]; if (c && c.o !== undefined) { c.o = Math.min(1, Math.max(0.1, Math.round(c.o * 10 + (k === '}' ? 1 : -1)) / 10)); keep(); ui(); dirty(); } };
    else if (/^[1-5]$/.test(k)) f = () => { const c = D.set[D.set.tool]; if (c && c.c) { c.c = COL[k - 1]; keep(); ui(); dirty(); } };
    else if (k === ' ') { f = () => { if (!D.hold && !D.live) { D.hold = 'hand'; ui(); dirty(); } }; } else if (k === '[' || k === ']') f = () => { const c = D.set[D.set.tool]; if (c) { c.s = Math.min(D.set.tool === 'fill' ? 20 : 150, Math.max(D.set.tool === 'fill' ? 0 : 1, c.s + (k === ']' ? 1 : -1) * Math.max(1, Math.round(c.s * 0.15)))); keep(); ui(); dirty(); } };
    else f = { p: act.pen, b: act.pen, n: act.pencil, e: act.era, g: act.fill, u: act.shape, t: act.text, v: act.sel, l: act.lay, f: act.flow, c: act.cam, ...(D.sel ? { delete: act.sdel, backspace: act.sdel, arrowleft: () => warp([1, 0, 0, 1, e.shiftKey ? -10 : -1, 0]), arrowright: () => warp([1, 0, 0, 1, e.shiftKey ? 10 : 1, 0]), arrowup: () => warp([1, 0, 0, 1, 0, e.shiftKey ? -10 : -1]), arrowdown: () => warp([1, 0, 0, 1, 0, e.shiftKey ? 10 : 1]) } : { arrowup: () => near(1), arrowdown: () => near(-1) }), h: act.hand, 0: fit, pageup: act.prev, pagedown: act.next, ',': act.prev, '.': act.next, o: act.onion, m: act.info, s: act.line, enter: act.play, i: () => { if (D.hov) pickColor((D.hov[0] - D.v.x) / D.v.s, (D.hov[1] - D.v.y) / D.v.s); }, x: () => { const t = D.set.tool; if (t === 'era') pick(D.last || 'pen'); else { D.last = t; pick('era'); } }, '?': act.keys, escape: () => (!D.kh.hidden ? helpUi(false) : el.classList.contains('ydbr') ? act.bare() : D.sel ? act.sok() : !D.pp.hidden ? press(false) : !D.pn.hidden ? lineUi(false) : close()) }[k];
    if (f) { e.preventDefault(); if (!D.busy) f(); }
  }, true);
  on(window, 'keyup', (e) => { if (e.key === ' ' && D.hold) { D.hold = null; ui(); dirty(); } }, true); on(window, 'blur', () => { D.hold = null; ui(); });
}
