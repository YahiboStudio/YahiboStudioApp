// @ts-nocheck
// ボードの画面（Scenario Writer に埋め込む。YSD.board として使う）
// - 上の帯・線の設定・筆圧・ジェスチャー・線の描き方は、絵コンテと同じ部品（../draw/kit.ts・ink.ts）を使う
// - 用紙に端がないので、見えている範囲とその周りだけを 1 枚の絵（base）に描いておき、動かすときはずらして足りない所だけを描く
import { FONT, XY, isShape, mk, paint, trail } from '../draw/ink';
import { COL, FINGER_ASK, LINE_BTN, LINE_PANEL, add, ask, btn, finger, gDown, gMove, gUp, helpUi, isEra, lineInput, lineSync, lineUi, loadSet, loc, meter, note, press, say, slim, sv, touches, I as IC } from '../draw/kit';
import { snap } from '../draw/geo';
import { penWidth, smooth } from '../draw/stroke';
import { LAB, MAXN, NOTE, apply, area, boxOf, canLink, chain, clone, curveOf, ends, fitTo, group, hit, hitCurve, ink, inOrder, inside, isLine, join, meet, okBoard, rebased, seqOf, shape, shapeP, units, within, words, wrap } from './model';
import * as co from './co';
import { pdf } from './pdf';
import * as store from './store';

export { co, store };
const CKEY = 'ysw.board.set', INK = '#26282b';
const DEF = { tool: 'pen', pen: { s: 4, o: 1, c: COL[0] }, pencil: { s: 5, o: 1, c: COL[0] }, era: { s: 24 }, fill: {}, shape: { s: 3, o: 1, c: COL[0], k: 'arrow' }, text: { s: 24, o: 1, c: COL[0] }, cc: '#2f9e58', k: 3, pr: true, fg: '', nc: 'y' };
IC.ptr = '<path d="M6 3.500l12.500 8.500-5.700 1.200L9.600 18.500z"/>'; IC.note = '<path d="M4 4h16v10l-6 6H4z"/><path d="M20 14h-6v6"/>'; IC.front = '<path d="M5 4h14M12 20V8M6.500 13.500L12 8l5.500 5.500"/>'; IC.rear = '<path d="M5 20h14M12 4v12M6.500 10.500L12 16l5.500-5.500"/>';
IC.img = '<rect x="3.500" y="5" width="17" height="14"/><path d="M4 16l5-5 4 4 3-3 4.500 4"/><circle cx="15.500" cy="9" r="1.200"/>'; IC.link = '<circle cx="5.500" cy="18.500" r="2.500"/><circle cx="18.500" cy="5.500" r="2.500"/><path d="M7.500 16.500l9-9"/>'; IC.frame = '<path d="M7 3v18M17 3v18M3 7h18M3 17h18"/>';
IC.seq = '<rect x="3" y="7" width="7" height="10"/><rect x="14" y="7" width="7" height="10"/><path d="M10 12h4"/>'; IC.seqx = IC.seq + '<path d="M4 21L20 3"/>'; IC.copy = '<path d="M8 5H5v16h14V5h-3"/><rect x="8" y="3" width="8" height="4"/>'; IC.turn = '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>'; IC.chain = '<circle cx="5" cy="6" r="2.200"/><circle cx="5" cy="18" r="2.200"/><path d="M5 8.200v7.600M11 6h9M11 12h9M11 18h9"/>';
IC.conv = '<path d="M4 12a8 8 0 0113.500-5.800L20 8.500M20 4v4.500h-4.500M20 12a8 8 0 01-13.500 5.800L4 15.500M4 20v-4.500h4.500"/>';
IC.out = '<path d="M12 3v12M7.500 10.500L12 15l4.500-4.500M4 15v5h16v-5"/>';
let D = null, CLIP = null;
export const isOpen = () => !!D, icon = sv;
/** ほかのタブで開いているか */
export const inUse = async (id) => { if (!navigator.locks) return false; const q = await navigator.locks.query(); return (q.held || []).some((l) => l.name === 'ysw-board-' + id); };

/* ---------- 描く ---------- */
const PAD = 14, FS = 16, NL = 24, M = 160, meas = mk(1, 1).getContext('2d');
const lay = new WeakMap(), pics = new Map(); let picN = 0;
const nw = (s, b) => { meas.font = `${b ? 600 : 400} ${FS}px ${FONT}`; return meas.measureText(s).width; };
const noteL = (i) => { let v = lay.get(i); if (!v) lay.set(i, v = wrap(i.t, i.w - PAD * 2, nw)); return v; };
const noteH = (t, w) => wrap(t, w - PAD * 2, nw).length * NL + PAD * 2;
const textBox = (t, s) => { meas.font = `${s}px ${FONT}`; const L = t.split('\n'); return [Math.ceil(Math.max(s * 0.5, ...L.map((x) => meas.measureText(x).width))), Math.ceil(L.length * s * 1.35)]; };
/** 鉛筆の線は描くのに時間がかかるので、絵にして取っておく（全部で 2,400 万 px まで） */
function pencilPic(i, col) {
  let v = pics.get(i.p); if (v) { pics.delete(i.p); pics.set(i.p, v); return v; }
  const r = Math.min(2, Math.sqrt(5e6 / (i.w0 * i.h0))), c = mk(i.w0 * r, i.h0 * r), g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); paint(g, { t: 'pencil', p: i.p, c: col, s: i.s, o: 1, g: i.g }, i.w0, i.h0);
  v = { c, k: col }; pics.set(i.p, v); picN += c.width * c.height; for (const [k, o] of pics) { if (picN < 24e6 || o === v) break; pics.delete(k); picN -= o.c.width * o.c.height; } return v;
}
/** 画像は、最初に描くときに読み込む。読み込めたら、使っている所を描き直す */
const IM = new Map();
function photo(f) {
  let v = IM.get(f); if (v) return v; v = { im: null, bad: false }; IM.set(f, v);
  const T = D && D.co && D.h.team, id = D && D.id; v.job = store.image(f).then((b) => b || (T ? co.fetchImage(T, id, f) : null)).then(async (b) => { if (!b) throw new Error('NONE'); v.u = URL.createObjectURL(b); const im = new Image(); im.src = v.u; await im.decode(); v.im = im; }).catch(() => { v.bad = true; }).then(() => { if (D && D.items) damage(Object.values(D.items).filter((i) => i.f === f).map(area)); }); return v;
}
/* ダークモード：画面だけ、用紙を黒系にする。保存する色は変えない。書き出し・小さな絵・変換は、いつも白い用紙（LT） */
let LT = 0;
const light = (f) => { LT++; try { return f(); } finally { LT--; } }, dark = () => !!D && D.dk && !LT, BG = () => (dark() ? '#141414' : '#fff'), FG = () => (dark() ? '#ebebeb' : INK), LINE = () => (dark() ? '#a8a8a8' : '#6e6e6e'), LW = 4;
const VIS = new Map();
/** 黒い用紙で見える色：黒・白・グレーは明るさを反対にし、暗い色は明るくする */
function vis(c) {
  let v = VIS.get(c); if (v) return v; const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c); if (!m) return c; const a = m.slice(1).map((x) => parseInt(x, 16) / 255), hi = Math.max(...a), lo = Math.min(...a), l = (hi + lo) / 2; let o;
  if (hi - lo < 0.12) o = a.map((x) => 0.98 - 0.8 * x); else if (l < 0.55) { const t = (0.55 - l) / (1 - l); o = a.map((x) => x + (1 - x) * t); } else o = a;
  v = '#' + o.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join(''); if (VIS.size > 500) VIS.clear(); VIS.set(c, v); return v;
}
/** 付箋・画像の上（真ん中が乗っている）にあるものは、元の色のまま描く */
function over(x, y, z) { const O = order(); if (D.cdo !== O) { D.cdo = O; D.cds = O.map((e) => e[1]).filter((i) => i.k === 'note' || i.k === 'img'); D.ovm = new Map(); } return D.cds.some((c) => c.z < z && x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h); }
function onCard(i) { order(); if (D.cdo !== D.ord) over(0, 0, -1); let v = D.ovm.get(i); if (v === undefined) D.ovm.set(i, v = over(i.x + i.w / 2, i.y + i.h / 2, i.z)); return v; }
const tone = (i, src = i) => (dark() && !onCard(src) ? vis(i.c) : i.c);
/** 配色が変わったら描き直す */
function shade() { if (!D || D.wait || !D.el) return; const m = (getComputedStyle(D.el).color.match(/[\d.]+/g) || []).map(Number), v = m[0] * 0.3 + m[1] * 0.6 + m[2] * 0.1 > 128; if (D.dk === v) return; D.dk = v; D.vis = v ? vis : null; D.base = null; D.tc = null; D.sig = ''; D.el.classList.toggle('yddk', v); if (D.items) { ui(); dirty(); } }
let WT = false;
function watch() { if (WT) return; WT = true; new MutationObserver(shade).observe(document.documentElement, { attributes: true }); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', shade); }
function draw(g, i, src) {
  g.save(); g.translate(i.x, i.y); const col = /^(text|shape|ink)$/.test(i.k) ? tone(i, src) : '';
  if (i.k === 'img') { const v = photo(i.f); if (v.im) { if (dark()) { g.fillStyle = '#fff'; g.fillRect(0, 0, i.w, i.h); } g.imageSmoothingQuality = 'high'; g.drawImage(v.im, 0, 0, i.w, i.h); } else { g.fillStyle = '#ececec'; g.fillRect(0, 0, i.w, i.h); if (v.bad) { g.fillStyle = '#6e6e6e'; g.font = `14px ${FONT}`; g.textBaseline = 'middle'; g.fillText('この端末に画像がありません', 10, i.h / 2); } } g.restore(); return; }
  if (i.k === 'frame') { g.strokeStyle = '#9a9a9a'; g.lineWidth = 1.5; g.strokeRect(0, 0, i.w, i.h); g.fillStyle = dark() ? '#b5b5b5' : '#555'; g.font = `600 14px ${FONT}`; g.textBaseline = 'middle'; g.fillText(i.t, 0, -LAB / 2); g.restore(); return; }
  if (i.k === 'note') {
    g.fillStyle = (NOTE[i.c] || NOTE.y)[1]; g.fillRect(0, 0, i.w, i.h); if (i.c === 'w') { g.strokeStyle = '#b3b3b3'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, i.w - 1, i.h - 1); }
    g.fillStyle = INK; g.textBaseline = 'middle'; noteL(i).forEach((l, n) => { g.font = `${l.b ? 600 : 400} ${FS}px ${FONT}`; g.fillText(l.t, PAD, PAD + NL * (n + 0.5)); });
  } else if (i.k === 'text') { g.globalAlpha = i.o; g.fillStyle = col; g.font = `${i.s}px ${FONT}`; g.textBaseline = 'middle'; i.t.split('\n').forEach((t, n) => g.fillText(t, 0, i.s * 1.35 * (n + 0.5))); }
  else if (i.k === 'shape') paint(g, { t: i.t, p: shapeP(i), c: col, s: i.s, o: i.o }, Infinity, Infinity);
  else if (i.k === 'ink') {
    g.scale(i.w / i.w0, i.h / i.h0); g.globalAlpha = i.o;
    if (i.t === 'pen') { let p = lay.get(i.p); if (!p) { p = new Path2D(); trail(p, smooth(i.p, 1.5, 10), (z) => penWidth(i.s, z[2])); lay.set(i.p, p); } g.fillStyle = col; g.fill(p); }
    else { let v = pencilPic(i, col); if (v.k !== col) { pics.delete(i.p); picN -= v.c.width * v.c.height; v = pencilPic(i, col); } g.imageSmoothingQuality = 'high'; g.drawImage(v.c, 0, 0, i.w0, i.h0); }
  }
  g.restore();
}
const links = () => (order(), D.lks), pathOf = (l) => { const a = now(l.a), b = now(l.b); return a && b ? curveOf(a, b) : null; };
function drawLink(g, c, col, w) { g.strokeStyle = col; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; const r = Math.atan2(c[7] - c[5], c[6] - c[4]) || 0, l = 9 + w * 2; g.beginPath(); g.moveTo(c[0], c[1]); g.bezierCurveTo(c[2], c[3], c[4], c[5], c[6], c[7]); for (const d of [2.6, -2.6]) { g.moveTo(c[6], c[7]); g.lineTo(c[6] + Math.cos(r + d) * l, c[7] + Math.sin(r + d) * l); } g.stroke(); }
/** つなぐ線を除いた、描く順の並び。つなぐ線は両端と一緒に動くので、base には入れずに毎回描く */
const order = () => D.ord || (D.lks = Object.entries(D.items).filter((e) => e[1].k === 'link'), D.ord = Object.entries(D.items).filter((e) => e[1].k !== 'link').sort((a, b) => a[1].z - b[1].z || (a[0] < b[0] ? -1 : 1)));
const world = (B, a, b, c, d) => [(a - B.x) / B.s, (b - B.y) / B.s, (c - B.x) / B.s, (d - B.y) / B.s];
/** base の一部（px の四角）を描き直す */
function redo(B, a, b, c, d) {
  a = Math.max(0, Math.floor(a)); b = Math.max(0, Math.floor(b)); c = Math.min(B.cv.width, Math.ceil(c)); d = Math.min(B.cv.height, Math.ceil(d)); if (c <= a || d <= b) return;
  const g = B.g, k = D.k, R = world(B, a / k, b / k, c / k, d / k); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.rect(a, b, c - a, d - b); g.clip(); g.clearRect(a, b, c - a, d - b); g.setTransform(k * B.s, 0, 0, k * B.s, k * B.x, k * B.y);
  for (const [id, i] of order()) if (!D.hide.has(id) && (!D.only || D.only.has(id)) && meet(area(i), R)) draw(g, i); g.restore();
}
function rebase() {
  const v = D.v, k = D.k, w = Math.ceil((D.bw + M * 2) * k), h = Math.ceil((D.bh + M * 2) * k), r = (n) => Math.round((n + M) * k) / k, x = r(v.x), y = r(v.y); let B = D.base; clearTimeout(D.rt); D.rt = 0;
  if (B && B.s === v.s && B.cv.width === w && B.cv.height === h) { // 同じ大きさ：ずらして、足りない所だけ描く
    const dx = Math.round((x - B.x) * k), dy = Math.round((y - B.y) * k);
    if (Math.abs(dx) < w && Math.abs(dy) < h) { const c = D.spare || (D.spare = mk(w, h)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.drawImage(B.cv, dx, dy); D.spare = B.cv; B = D.base = { cv: c, g, s: v.s, x, y }; if (dx) redo(B, dx > 0 ? 0 : w + dx, 0, dx > 0 ? dx : w, h); if (dy) redo(B, 0, dy > 0 ? 0 : h + dy, w, dy > 0 ? dy : h); return; }
  }
  const c = B ? B.cv : mk(w, h); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } D.base = { cv: c, g: c.getContext('2d'), s: v.s, x, y }; redo(D.base, 0, 0, w, h);
}
/** 変わった範囲だけ、描き直す */
function damage(L) { const B = D.base, k = D.k; if (D.dk && B && L.length && L.length <= 200) L = L.concat(order().filter(([, i]) => /^(text|shape|ink)$/.test(i.k) && L.some((a) => meet(area(i), a))).map((e) => area(e[1]))); if (B && L.length) for (const a of L.length > 6 ? [join(L)] : L) redo(B, (a[0] * B.s + B.x) * k - 2, (a[1] * B.s + B.y) * k - 2, (a[2] * B.s + B.x) * k + 2, (a[3] * B.s + B.y) * k + 2); dirty(); }
function hideSet(ids) { const n = new Set(ids), L = []; for (const id of new Set([...D.hide, ...n])) if (D.hide.has(id) !== n.has(id) && D.items[id]) L.push(area(D.items[id])); D.hide = n; damage(L); }
function dirty() { if (!D) return; if (D.ta) fitText(); if (!D.raf) D.raf = requestAnimationFrame(frame); }
function frame() {
  D.raf = 0; const g = D.g, k = D.k, v = D.v; if (!D.items) return; let B = D.base;
  const out = () => { const x = v.x - B.x, y = v.y - B.y; return x > 0 || y > 0 || x + B.cv.width / k < D.bw || y + B.cv.height / k < D.bh; };
  if (!B || (B.s === v.s && out())) { rebase(); B = D.base; } else if (B.s !== v.s && !D.rt) D.rt = setTimeout(() => { if (!D) return; D.rt = 0; if (D.zt && performance.now() - D.zt < 80) { dirty(); return; } rebase(); dirty(); }, 90);
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = BG(); g.fillRect(0, 0, D.cv.width, D.cv.height);
  if (!D.show) { let q = 28; while (q * v.s < 18) q *= 2; while (q * v.s > 60) q /= 2; const d = q * v.s; g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = D.dk ? '#3c3c3c' : '#dcdcdc'; for (let y = ((v.y % d) + d) % d; y < D.bh; y += d) for (let x = ((v.x % d) + d) % d; x < D.bw; x += d) g.fillRect(x - 0.75, y - 0.75, 1.5, 1.5); }
  const z = v.s / B.s; g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingQuality = 'high'; const X = (v.x - B.x * z) * k, Y = (v.y - B.y * z) * k; if (z === 1) g.drawImage(B.cv, Math.round(X), Math.round(Y)); else g.drawImage(B.cv, X, Y, B.cv.width * z, B.cv.height * z);
  g.setTransform(k * v.s, 0, 0, k * v.s, k * v.x, k * v.y);
  const o = D.op, L = D.live, mv = o && o.now; if (mv) for (const [id, i] of order()) if (mv[id]) draw(g, mv[id], i);
  if (D.show) return;
  const V = world(v, 0, 0, D.bw, D.bh), one = theLink(); for (const [id, l] of links()) { const c = pathOf(l); if (c && meet([Math.min(c[0], c[6]) - 20, Math.min(c[1], c[7]) - 20, Math.max(c[0], c[6]) + 20, Math.max(c[1], c[7]) + 20], V)) drawLink(g, c, id === one ? FG() : LINE(), id === one ? LW + 2 : LW); }
  if (o && o.t === 'link' && o.a) { const a = D.items[o.a]; drawLink(g, curveOf(a, o.b ? D.items[o.b] : { x: o.x1, y: o.y1, w: 0, h: 0 }), FG(), LW); }
  if (L && L.k.t !== 'era' && L.k.p.length) { const p = L.more ? L.k.p.concat(L.more) : L.k.p; let c = L.k.c; if (D.dk) { let a = 1 / 0, b = 1 / 0, x = -1 / 0, y = -1 / 0; for (const q of XY(p)) { a = Math.min(a, q[0]); b = Math.min(b, q[1]); x = Math.max(x, q[0]); y = Math.max(y, q[1]); } if (!over((a + x) / 2, (b + y) / 2, 1 / 0)) c = vis(c); } paint(g, { ...L.k, c, p }, Infinity, Infinity); }
  g.setTransform(k, 0, 0, k, 0, 0); const scr = (a) => [a[0] * v.s + v.x, a[1] * v.s + v.y];
  if (!D.fw.hidden) seqOf(D.items).forEach((id, n) => { const i = now(id), p = scr([i.x + i.w, i.y]); g.font = `12px ${FONT}`; const w = Math.max(20, g.measureText(n + 1).width + 10); g.fillStyle = FG(); g.fillRect(p[0] - w, p[1], w, 20); g.fillStyle = BG(); g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(n + 1, p[0] - w / 2, p[1] + 10.5); g.textAlign = 'left'; });
  for (const id in D.to) { const i = D.items[id] && now(id); if (!i || i.w * v.s < 70 || !meet(area(i), V)) continue; const t = ['s', 'r', 'c'].filter((k) => made(id, k)).map((k) => KIND[k][1]).join('・'); if (!t) continue; const p = scr([i.x + i.w, i.y + i.h]); g.font = `11px ${FONT}`; const w = g.measureText(t).width + 10; if (w > i.w * v.s) continue; g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(p[0] - w, p[1] - 18, w, 18); g.fillStyle = '#4a4a4a'; g.textBaseline = 'middle'; g.fillText(t, p[0] - w + 5, p[1] - 8.5); }
  for (const id of o && o.t === 'link' ? [o.a, o.b] : [D.lk]) { const i = id && D.items[id]; if (i) box(g, scr([i.x, i.y]), scr([i.x + i.w, i.y + i.h])); }
  if (o && (o.t === 'mar' || o.t === 'frame')) box(g, scr([Math.min(o.x, o.x1), Math.min(o.y, o.y1)]), scr([Math.max(o.x, o.x1), Math.max(o.y, o.y1)]), true); if (o && o.t === 'las') { const P = o.P.map(scr); for (const [c, w] of [[BG(), 3], [FG(), 1.2]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke(); } }
  if (D.sel.size && !D.ta) { const S = picked(); if (S.length) { const b = boxOf(S), l = S.length === 1 && isLine(S[0]); if (!l) { if (S.length > 1 && S.length < 200) for (const i of S) box(g, scr([i.x, i.y]), scr([i.x + i.w, i.y + i.h])); box(g, scr([b[0], b[1]]), scr([b[2], b[3]])); } for (const p of knobs(S).map(scr)) { g.fillStyle = BG(); g.strokeStyle = FG(); g.lineWidth = 1.5; g.beginPath(); g.rect(p[0] - 5, p[1] - 5, 10, 10); g.fill(); g.stroke(); } } }
  if (!o) drawGrips(g, scr);
  if (D.hov && !D.pan && /^(pen|pencil|era)$/.test(D.eraHov ? 'era' : tool())) { const r = Math.max(1.5, D.set[D.eraHov ? 'era' : tool()].s / 2 * v.s); for (const [c, w] of [[BG(), 2.5], [FG(), 1]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(D.hov[0], D.hov[1], r, 0, 6.2832); g.stroke(); } }
  if (D.co && D.co.peers.size) { mates(g, scr); aware(); }
  D.el.querySelector('.ydz span').textContent = Math.round(v.s * 100) + '%';
}
function box(g, a, b, f) { const x = a[0], y = a[1], w = b[0] - x, h = b[1] - y; if (f) { g.fillStyle = D.dk ? 'rgba(255,255,255,.08)' : 'rgba(38,40,43,.06)'; g.fillRect(x, y, w, h); } for (const [c, l] of [[BG(), 3], [FG(), 1.2]]) { g.strokeStyle = c; g.lineWidth = l; g.strokeRect(x, y, w, h); } }
/** つなぐための矢印：選択の道具のとき、カードの右端の真ん中に出す。ほかのカードに隠れているものと、小さく表示しているものは、選んでいるときだけ */
function grips() {
  if (D.ta || D.show || tool() !== 'ptr') return []; const O = order(), v = D.v; if (D.gpo !== O) { D.gpo = O; D.gps = new Map(); }
  const under = (n, x, y) => { const id = O[n][0]; let c = D.gps.get(id); if (c === undefined) { c = false; for (let m = n + 1; m < O.length && !c; m++) { const j = O[m][1]; c = x >= j.x && x <= j.x + j.w && y >= j.y && y <= j.y + j.h && canLink(j) && j.k !== 'frame'; } D.gps.set(id, c); } return c; }, out = [];
  O.forEach(([id, i], n) => { if (!canLink(i)) return; const x = i.x + i.w, y = i.y + i.h / 2, px = x * v.s + v.x, py = y * v.s + v.y; if (px > -20 && py > -20 && px < D.bw + 20 && py < D.bh + 20 && ((D.sel.size === 1 && D.sel.has(id)) || (Math.min(i.w, i.h) * v.s >= 44 && !under(n, x, y)))) out.push([id, x, y]); }); return out;
}
function gripAt(ev) { const [x, y] = pt(ev), m = (ev.pointerType === 'mouse' ? 13 : 20) / D.v.s; let b = null, d = m; for (const [id, a, c] of grips()) { const r = Math.hypot(a - x, c - y); if (r <= d) { d = r; b = id; } } return b; }
function drawGrips(g, scr) {
  for (const [id, x, y] of grips()) { const p = scr([x, y]), on = D.lk === id || D.gh === id; g.beginPath(); g.arc(p[0], p[1], 11, 0, 6.2832); g.fillStyle = on ? FG() : BG(); g.fill(); g.strokeStyle = on ? FG() : LINE(); g.lineWidth = 1.2; g.stroke(); g.strokeStyle = on ? BG() : FG(); g.lineWidth = 1.6; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(p[0] - 5, p[1]); g.lineTo(p[0] + 5, p[1]); g.moveTo(p[0] + 1, p[1] - 4); g.lineTo(p[0] + 5, p[1]); g.lineTo(p[0] + 1, p[1] + 4); g.stroke(); }
}
/** ほかのメンバーのカーソル・選んでいるもの */
function mates(g, scr) {
  for (const p of D.co.peers.values()) {
    const s = p.s; if (!s) continue; g.strokeStyle = p.c; g.lineWidth = 2; for (const id of Array.isArray(s.sel) ? s.sel.slice(0, 12) : []) { const i = D.items[id] && now(id); if (i && i.k !== 'link') { const a = scr([i.x, i.y]), b = scr([i.x + i.w, i.y + i.h]); g.strokeRect(a[0] - 2, a[1] - 2, b[0] - a[0] + 4, b[1] - a[1] + 4); } }
    if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue; const [x, y] = scr([s.x, s.y]); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 16); g.lineTo(x + 4.500, y + 12); g.lineTo(x + 11, y + 11.500); g.closePath(); g.fillStyle = p.c; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke();
    if (p.n) { g.font = `12px ${FONT}`; const w = Math.min(160, g.measureText(p.n).width + 12); g.fillStyle = p.c; g.fillRect(x + 11, y + 14, w, 20); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(p.n, x + 17, y + 24.500, w - 12); }
  }
}
/** 自分のカーソルと、選んでいるものを知らせる */
const aware = () => { if (!D.co || !D.co.peers.size) return; const h = D.hov, w = h && [(h[0] - D.v.x) / D.v.s, (h[1] - D.v.y) / D.v.s]; D.co.aware({ ...(w ? { x: Math.round(w[0]), y: Math.round(w[1]) } : {}), sel: [...D.sel].slice(0, 12) }); };
/** 一覧に出す小さな絵 */
const thumb = () => light(thumb0), shot = (...a) => light(() => shot0(...a));
function thumb0() {
  const L = order().map((x) => x[1]); if (!L.length) return ''; const c = mk(480, 270), g = c.getContext('2d'), B = join(L.map(area)), s = Math.min(1, 456 / (B[2] - B[0]), 246 / (B[3] - B[1])); g.fillStyle = '#fff'; g.fillRect(0, 0, 480, 270);
  g.setTransform(s, 0, 0, s, 240 - (B[0] + B[2]) / 2 * s, 135 - (B[1] + B[3]) / 2 * s); L.forEach((i) => draw(g, i)); for (const [, l] of links()) { const p = pathOf(l); if (p) drawLink(g, p, LINE(), LW); } return c.toDataURL('image/jpeg', 0.82);
}

/* ---------- 開く・保存・元に戻す ---------- */
/** 同時編集を始める。はじめて開くボードは、中身が届くのを待つ */
async function joinTeam(me, meta) {
  const alive = () => D === me, C = me.co = co.link(me.h.team, me.id, meta, {
    get: (k) => (k.startsWith('t:') ? me.to[k.slice(2)] : me.items[k]),
    doc: (all, to, pd) => { if (!me.items) return; const ch = { ...all }; for (const k in me.items) if (!(k in all) && !(k in pd)) ch[k] = null; me.to = { ...Object.fromEntries(Object.entries(me.to).filter(([k]) => 't:' + k in pd)), ...to }; remote(me, ch); },
    ops: (ch) => remote(me, ch), to: (ch) => { for (const k in ch) { if (ch[k]) me.to[k] = ch[k]; else delete me.to[k]; } if (alive()) dirty(); },
    name: (t) => { if (!t || !alive()) return; me.name = t; if (document.activeElement !== me.nm) me.nm.value = t; store.save(me.id, { name: t }); },
    peers: () => { if (alive() && me.el) who(me); }, state: (t) => { me.net = t; if (alive() && me.st) say(me, t, !!t); }, save: () => { me.chg = true; if (alive() && !me.wait) save(); },
    write: (w) => { me.view = !w; if (alive() && !me.wait) { cancel(); endText(true); me.sel = new Set(); mode(me); ui(); dirty(); } },
    gone: async () => { if (!alive() || me.wait) return; endText(); const keep = Object.keys(C.pd).length > 0; me.co = null; me.edit = false; me.dead = !keep; if (keep) await store.save(me.id, { sv: 0, ep: '', v: 0, pd: {} }); me.chg = keep; await close(true); me.h.toast(keep ? 'このボードは、ほかのメンバーが削除しました。送っていない変更があるため、このブラウザに残しました' : 'このボードは、ほかのメンバーが削除しました'); },
    deny: (r) => me.h.toast(r === 'big' ? 'ボードが大きすぎるため、この変更は保存できませんでした' : r === 'perm' ? 'ボードを編集する権限がないため、保存できませんでした' : 'この変更は保存できませんでした'),
  });
  me.view = !me.h.write; C.start(); if (C.ep) return true;
  return Promise.race([C.first, new Promise((r) => setTimeout(() => r(null), 12000))]);
}
/** ほかのメンバーが変えたもの。元に戻す記録には入れない */
function remote(me, ch) {
  const P = Object.entries(ch).map(([id, b]) => [id, me.items[id] || null, b]).filter(([, a, b]) => a !== b); if (!P.length) return; apply(me.items, P); if (D !== me || me.wait) return;
  D.ord = null; for (const [id, , b] of P) if (!b) { D.sel.delete(id); if (D.lk === id) D.lk = null; if (D.op?.t === 'link' && D.op.a === id) cancel(); else if (D.op?.b === id) D.op.b = null; } damage(P.flatMap(([, a, b]) => [a, b]).filter((i) => i && i.k !== 'link').map(area));
  if (D.show) { const o = D.show, id = o.L[o.i]; o.L = o.L.filter((k) => D.items[k]); if (!o.L.length) stop(); else { o.i = Math.max(0, o.L.includes(id) ? o.L.indexOf(id) : Math.min(o.i, o.L.length - 1)); look(); } } if (!D.ta) ui(); else dirty();
}
/** 今、同じボードを開いているメンバー */
function who(me) { const L = [...me.co.peers.values()], n = me.el.querySelector('.ydus'), N = [...new Map(L.map((p) => [p.u || p.id, p])).values()]; n.hidden = !N.length; n.title = N.map((p) => p.n || 'メンバー').join('、'); n.setAttribute('aria-label', 'このボードを開いているメンバー：' + n.title); n.replaceChildren(...N.slice(0, 4).map((p) => { const i = document.createElement('i'); i.style.background = p.c; i.textContent = [...(p.n || '？')][0]; return i; }), ...(N.length > 4 ? ['+' + (N.length - 4)] : [])); dirty(); }
/** 閲覧だけのとき：道具と、変える操作を隠す */
function mode(me) { me.el.classList.toggle('ydvo', !!me.view); me.nm.readOnly = !!me.view; me.nm.title = me.view ? '' : 'ボードの名前'; if (me.view) { press(me, false); lineUi(me, false); } size(); }
/** h：toast(文) / closed() 閉じたあと / team チームのとき（co.ts の T） / write 編集できるか。srv：チームのボードの一覧の欄（この端末だけのボードなら、なし） */
export async function open(h, id, srv) {
  if (D) return; D = { h, id, set: loadSet(CKEY, DEF), v: { s: 1, x: 0, y: 0 }, P: new Map(), sel: new Set(), hide: new Set(), H: [], hi: 0, wait: true }; const me = D; let meta, doc;
  if (navigator.locks) { const ok = await new Promise((r) => { navigator.locks.request('ysw-board-' + id, { ifAvailable: true }, (l) => { if (!l) { r(false); return null; } r(true); return new Promise((f) => { me.free = f; }); }).catch(() => r(true)); }); if (!ok) { D = null; h.toast('このボードは、ほかのタブで開いています'); return; } }
  try { meta = srv ? await store.mirror(h.team.key, srv) : await store.get(id); doc = await store.read(id); } catch { /* 下で知らせる */ }
  if (srv && meta && doc) {
    if (!meta.sv) { await store.save(id, { sv: 1, ep: '', v: 0, pd: {} }); meta = { ...meta, ep: '', v: 0, pd: {} }; } meta.name = srv.name || meta.name; D.items = { ...doc.items }; D.to = { ...doc.to }; if (!meta.ep) h.toast('ボードを読み込んでいます…');
    const ok = await joinTeam(me, meta); if (!ok) { me.co.stop(); me.free?.(); D = null; h.toast(ok === null ? 'サーバーに接続できないため、ボードを開けませんでした' : 'このボードは、ほかのメンバーが削除しました'); h.closed(); return; } doc = { v: 1, items: D.items, to: D.to };
  }
  if (!meta || !doc) { me.free?.(); D = null; h.toast('ボードを読み込めませんでした'); h.closed(); return; }
  const el = document.createElement('div'); el.id = 'ydw'; el.className = 'ydbo'; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'ボード'); D.el = el;
  const tb = document.querySelector('#mtb,.mtb,.mtb-bar'); if (tb) { const r = tb.getBoundingClientRect(); if (r.top <= 0 && r.height && r.height < 60) el.style.top = r.bottom + 'px'; }
  el.innerHTML = `<div class="ydt"><span class="ydtl">${btn('close', 'back', 'ボードの一覧に戻る')}<i class="yds"></i>${btn('undo', 'un', '元に戻す（Ctrl+Z）')}${btn('redo', 're', 'やり直す（Ctrl+Y）')}<i class="yds"></i>${LINE_BTN}</span><span class="ydn"><input type="text" class="ydbn" maxlength="60" aria-label="ボードの名前" title="ボードの名前"></span><span class="ydtr"><span class="ydus" role="img" hidden></span>${btn('out', 'out', '書き出し（Shift+S）', ' aria-expanded="false"')}${btn('flow', 'seq', 'カードの順番（O）', ' aria-expanded="false"')}</span></div>
<div class="ydl">${btn('ptr', 'ptr', '選択して移動（V）')}${btn('hand', 'hand', '用紙を移動（H・スペース）')}<i></i>${btn('note', 'note', '付箋（K）')}${btn('text', 'text', '文字（T）')}${btn('img', 'img', '画像・PDF を追加（G）')}${btn('shape', 'shape', '図形（U）')}${btn('link', 'link', 'カードをつなぐ（L）')}${btn('frame', 'frame', '枠（F）')}<i></i>${btn('pen', 'pen', 'ペン（P）')}${btn('pencil', 'pencil', '鉛筆（N）')}${btn('era', 'era', '消しゴム（E）')}${btn('las', 'sel', '囲んで選択（Q）')}</div>
<div class="ydm"><canvas></canvas><button type="button" class="b ydbx" data-yd="bare" hidden>メニューを表示</button><span class="ydst" role="status"></span>${FINGER_ASK}<div class="ydb" hidden></div><div class="ydkh" role="dialog" aria-label="操作の一覧" hidden></div><div class="ydz">${btn('keys', 'help', '操作の一覧（?）', ' aria-expanded="false"')}${btn('zo', 'minus', '縮小')}<span></span>${btn('zi', 'plus', '拡大')}${btn('fit', 'fit', '全体を表示（0）')}</div><div class="ydp" hidden></div>${LINE_PANEL}<div class="ydcv" role="dialog" aria-label="変換" hidden></div><div class="ydcv ydex" role="dialog" aria-label="書き出し" hidden></div><div class="ydpl" hidden>${btn('sprev', 'back', '前のカード（←）')}<span role="status"></span>${btn('snext', 'next', '次のカード（→）')}${btn('send', 'close', '終わる（Esc）')}</div></div>
<div class="ydw2" hidden><div class="ydk">${btn('play', 'play', '1 枚ずつ表示（Shift+Enter）')}${btn('chain', 'chain', 'つながりの順に並べる')}${btn('sout', 'seqx', '選んだカードを順番から削除')}${btn('mvl', 'left', '前へ移動')}${btn('mvr', 'right', '後へ移動')}${btn('cvq', 'conv', '順番のカードをまとめて変換')}<span></span></div><div class="ydsq" role="group" aria-label="カードの順番"></div></div><input type="file" class="ydfi" accept="image/*,.pdf,application/pdf" multiple hidden>`;
  document.body.appendChild(el); document.activeElement?.blur?.();
  D.cv = el.querySelector('canvas'); D.g = D.cv.getContext('2d'); D.box = el.querySelector('.ydm'); D.st = el.querySelector('.ydst'); D.pp = el.querySelector('.ydp'); D.kh = el.querySelector('.ydkh'); D.pn = el.querySelector('.ydpn'); D.nm = el.querySelector('.ydbn'); D.fw = el.querySelector('.ydw2'); D.sq = el.querySelector('.ydsq'); D.pl = el.querySelector('.ydpl'); D.cvp = el.querySelector('.ydcv'); D.exp = el.querySelector('.ydex'); D.fi = el.querySelector('.ydfi');
  D.items = { ...doc.items }; D.to = { ...doc.to }; D.name = D.nm.value = meta.name; if (!/^(note|text|shape|pen|pencil|ptr|link|frame)$/.test(D.set.tool)) D.set.tool = 'pen'; D.wait = false; watch(); shade();
  if (D.co) { who(D); if (D.net) say(D, D.net, true); }
  bind(); D.ro = new ResizeObserver(size); D.ro.observe(D.box); size(); if (D.view) mode(D); fit(); ui(); if (D.co) save(); el.focus({ preventScroll: true });
}
const put = (P) => { const L = P.flatMap(([, a, b]) => [a, b]).filter((i) => i && i.k !== 'link').map(area); D.ord = null; for (const [id, , b] of P) if (!b) D.sel.delete(id); damage(L); D.chg = D.own = true; D.co?.mark(P.map((p) => p[0])); ui(); save(); };
/** ch：ID → 新しい中身（削除は null）。自分の操作だけを記録し、元に戻せるようにする */
function change(ch) {
  if (D.view) return;
  for (const [id, l] of links()) if (ch[l.a] === null || ch[l.b] === null) ch[id] = null; // 相手を削除した線も削除する
  const P = Object.entries(ch).map(([id, b]) => [id, D.items[id] || null, b]).filter(([, a, b]) => a !== b); if (!P.length) return;
  apply(D.items, P); D.H.length = D.hi; D.H.push(P); if (D.H.length > 300) D.H.shift(); D.hi = D.H.length; put(P);
}
function step(d) { const R = D.H[d < 0 ? D.hi - 1 : D.hi]; if (!R || D.op || D.live || D.view) return; D.hi += d; const P = rebased(D.items, R, d < 0); apply(D.items, P); if (P.length) put(P); else ui(); }
/** 0.4 秒に 1 回、まとめて保存する */
function save() { if (!D.sv) { const me = D; D.sv = setTimeout(() => { me.sv = 0; write(me); }, 400); } }
function write(me, o = {}) {
  if (!me.chg && !Object.keys(o).length) return me.job || Promise.resolve(true); const doc = me.chg ? { v: 1, items: { ...me.items }, to: { ...me.to } } : null; me.chg = false; clearTimeout(me.sv); me.sv = 0;
  return me.job = (me.job || Promise.resolve()).then(() => store.save(me.id, { ...o, ...(doc ? { n: Object.keys(doc.items).length } : {}), ...(me.co ? { sv: 1, ep: me.co.ep, v: me.co.v, pd: structuredClone(me.co.pd) } : {}) }, doc)).then((ok) => { if (!ok) throw new Error('NONE'); me.edit = me.edit || (!!doc && (!me.co || me.own)); if (D === me && !me.net && me.st.classList.contains('bad')) say(me, ''); return true; })
    .catch((e) => { if (doc) me.chg = true; if (D === me) say(me, String(e.message) === 'NONE' ? 'このボードは削除されているため、保存できませんでした' : '変更を保存できませんでした。ブラウザの空き容量を確認してください', true); return false; });
}
export async function close(force) {
  const me = D; if (!me || me.closing || me.wait) return; me.closing = true; endText(); cancel(); me.nm.blur(); const chg = me.dead ? false : me.co ? me.own : me.chg || me.edit; let t = null; if (chg) try { t = thumb(); } catch { /* 小さな絵がなくても閉じる */ }
  if (me.co) { await me.co.end(); me.chg = true; }
  const ok = me.dead || await write(me, t === null ? {} : { thumb: t }); if (me.co && chg && !me.view && t !== null) me.h.team.api(`p/${me.h.team.pj}/bd`, { op: 'set', id: me.id, thumb: t.length <= 80000 ? t : '', n: Object.keys(me.items).length }).catch(() => {}).then(() => me.h.saved?.()); if (!ok && !force) { me.closing = false; me.h.toast('保存できていない変更があります。もう一度閉じると、変更を残さずに閉じます'); me.nope = true; return; }
  me.free?.(); me.ro.disconnect(); cancelAnimationFrame(me.raf); clearTimeout(me.rt); clearTimeout(me.sv); clearTimeout(me.sayT); me.off.forEach((f) => f()); me.el.remove(); D = null; pics.clear(); picN = 0; for (const v of IM.values()) if (v.u) URL.revokeObjectURL(v.u); IM.clear(); me.h.closed();
}

/* ---------- 選ぶ・置く ---------- */
const now = (id) => D.op?.now?.[id] || D.items[id], ids = () => [...D.sel].filter((id) => D.items[id] && D.items[id].k !== 'link'), picked = () => ids().map(now), theLink = () => { const id = D.sel.size === 1 && [...D.sel][0]; return id && D.items[id]?.k === 'link' ? id : null; }, top = () => { const L = order(); return L.length ? L[L.length - 1][1].z + 1 : 1; };
const newId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const room = (n = 1) => { if (Object.keys(D.items).length + n <= MAXN) return true; note(D, `1 枚のボードに置けるのは ${MAXN.toLocaleString()} 個までです`); return false; };
function place(i, pick) { if (!room()) return null; const id = newId(); if (pick) D.sel = new Set([id]); change({ [id]: { ...i, z: top() } }); return id; }
const knobs = (S) => { if (S.length === 1 && isLine(S[0])) { const e = ends(S[0]); return [[e[0], e[1]], [e[2], e[3]]]; } const b = boxOf(S); return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]; };
const pt = (ev) => { const [x, y] = loc(D, ev); return [(x - D.v.x) / D.v.s, (y - D.v.y) / D.v.s]; };
const tol = (ev) => (ev.pointerType === 'mouse' ? 5 : 12) / D.v.s;
const at = (x, y, r) => { const L = order(); for (let n = L.length - 1; n >= 0; n--) if (hit(L[n][1], x, y, r)) return L[n][0]; return null; };
const pickSel = (L) => { D.sel = new Set(L); ui(); dirty(); };
function cancel() { if (D.op) { D.op = null; hideSet([]); } D.live = null; dirty(); }
/** 大きさを変える。付箋と図形だけなら縦横を自由に、線や文字が入っているときは比を保つ */
function resize(o, x, y, keep) {
  const S = Object.entries(o.from), one = S.length === 1 && S[0][1]; let out = {};
  if (one && isLine(one)) { const e = ends(one), a = o.i ? [e[0], e[1]] : [e[2], e[3]]; if (keep) [x, y] = snap('line', a[0], a[1], x, y); out[S[0][0]] = { ...one, f: undefined, ...(o.i ? shape(one.t, a[0], a[1], x, y, one) : shape(one.t, x, y, a[0], a[1], one)), z: one.z }; return out; }
  const A = o.box, l = o.i === 0 || o.i === 3, u = o.i < 2, fx = l ? A[2] : A[0], fy = u ? A[3] : A[1], w = A[2] - A[0], h = A[3] - A[1]; let sx = Math.max(0.02, (l ? fx - x : x - fx) / Math.max(1, w)), sy = Math.max(0.02, (u ? fy - y : y - fy) / Math.max(1, h));
  if (keep || S.some(([, i]) => !/^(note|shape|frame)$/.test(i.k))) sx = sy = Math.max(sx, sy);
  if (one && one.k === 'note') { sx = Math.max(sx, 60 / w); sy = Math.max(sy, noteH(one.t, w * sx) / h); }
  const nw = w * sx, nh = h * sy, B = [l ? fx - nw : fx, u ? fy - nh : fy, l ? fx : fx + nw, u ? fy : fy + nh]; for (const [id, i] of S) { out[id] = fitTo(i, A, B); if (i.k === 'note' && !one) out[id].h = Math.max(out[id].h, noteH(i.t, out[id].w)); } return out;
}
const restyle = (o) => { const ch = {}; for (const id of D.sel) { const i = D.items[id]; if (!i) continue; if (o.n ? i.k === 'note' : /^(text|ink|shape)$/.test(i.k)) ch[id] = { ...i, c: o.n || o.c }; } change(ch); if (o.n) { D.set.nc = o.n; keep(); } ui(); };
const del = () => { if (D.sel.size) change(Object.fromEntries([...D.sel].map((id) => [id, null]))); };
/** 枠を選んでいるときは、中に入っているものも一緒に扱う */
const deep = (L) => [...new Set(L.flatMap((id) => (D.items[id].k === 'frame' ? [id, ...within(D.items, D.items[id], id)] : [id])))];
function insert(N) { const L = Object.keys(N); if (!L.length || !room(L.length)) return false; D.sel = new Set(L.filter((k) => N[k].k !== 'link')); change(N); return true; }
const dup = () => insert(clone(D.items, deep(ids()), newId, 24, 24, top()));
/* コピー：ほかのボード・ほかのタブにも貼り付けられるように、クリップボードにも中身を入れる */
const MIME = 'text/x-ysw-board', clip = () => { const L = clone(D.items, deep(ids()), newId, 0, 0, 1); return Object.keys(L).length ? L : null; };
function paste(N, at) { if (!N) return; const b = join(Object.values(N).filter((i) => i.k !== 'link').map(area)), dx = Math.round(at[0] - (b[0] + b[2]) / 2), dy = Math.round(at[1] - (b[1] + b[3]) / 2); if (insert(clone(N, Object.keys(N), newId, dx, dy, top()))) { if (D.set.tool !== 'ptr') { D.set.tool = 'ptr'; keep(); } ui(); } }
const mid = () => { const h = D.hov && D.hov[0] > 0 && D.hov[1] > 0 && D.hov[0] < D.bw && D.hov[1] < D.bh ? D.hov : [D.bw / 2, D.bh / 2]; return [(h[0] - D.v.x) / D.v.s, (h[1] - D.v.y) / D.v.s]; };
/** PDF のページを、画像にして順に渡す（60 ページまで） */
const PAGES = 60;
async function pdfPages(f, each) {
  const lib = window.pdfjsLib; if (!lib) throw new Error('PDF'); const doc = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
  try { for (let n = 1; n <= Math.min(PAGES, doc.numPages); n++) { const g = await doc.getPage(n), v = g.getViewport({ scale: 1 }), w = g.getViewport({ scale: Math.min(4, 1600 / Math.max(v.width, v.height)) }), c = mk(w.width, w.height), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await g.render({ canvasContext: x, viewport: w }).promise; g.cleanup(); const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88)); c.width = c.height = 0; if (!b || await each(b, n, doc.numPages) === false) return doc.numPages; } return doc.numPages; } finally { doc.destroy(); }
}
/** 画像・PDF のファイルを置く。at は真ん中の位置。seq：カードの順番にも入れる。PDF は 1 ページが 1 枚になり、いつも順番に入る */
async function photos(files, at, seq) {
  const isP = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name), L = [...files].filter((f) => isP(f) || /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|svg|heic)$/i.test(f.name)), me = D, I = []; if (!me || me.view) return false; if (!L.length) { me.h.toast('画像か PDF のファイルを選んでください'); return false; } if (me.imp) { note(me, '読み込みが終わるまでお待ちください'); return false; } if (!room(L.length)) return false;
  me.imp = true; let bad = 0, cut = false, full = false; const put = async (b, q) => { const m = await store.addImage(b); if (D !== me) return false; if (Object.keys(me.items).length + I.length >= MAXN) { full = true; return false; } I.push({ m, q }); return true; };
  for (let n = 0; n < L.length && D === me && !full; n++) { say(me, L.length > 1 ? `読み込んでいます…（${n + 1} / ${L.length}）` : '読み込んでいます…'); try { if (isP(L[n])) { if (await pdfPages(L[n], (b, k, all) => { if (D === me) say(me, `PDF を読み込んでいます…（${k} / ${Math.min(PAGES, all)} ページ）`); return put(b, true); }) > PAGES) cut = true; } else await put(L[n], seq); } catch { bad++; } }
  me.imp = false; if (D !== me) return false; say(me, '');
  if (I.length) {
    const n = I.length, C = n <= 4 ? n : Math.min(8, Math.ceil(Math.sqrt(n * 1.4))), G = 24, S = n > 12 ? 320 : 420, N = {}; let z = top(), q = Math.max(0, ...seqOf(me.items).map((k) => me.items[k].q)), y = 0, W = 0;
    for (let a = 0; a < n; a += C) { let x = 0, h = 0; for (const { m, q: s } of I.slice(a, a + C)) { const k = Math.min(1, S / Math.max(m.w, m.h)), w = Math.max(1, Math.round(m.w * k)), t = Math.max(1, Math.round(m.h * k)); N[newId()] = { k: 'img', f: m.f, x, y, w, h: t, z: z++, ...(s ? { q: ++q } : {}) }; x += w + G; h = Math.max(h, t); } W = Math.max(W, x - G); y += h + G; }
    for (const k in N) N[k] = { ...N[k], x: Math.round(N[k].x + at[0] - W / 2), y: Math.round(N[k].y + at[1] - (y - G) / 2) }; D.set.tool = 'ptr'; keep(); insert(N); if (n > 4) fit();
  }
  if (bad) me.h.toast(`${bad} 個のファイルを読み込めませんでした`); else if (cut) me.h.toast(`PDF は、はじめの ${PAGES} ページだけを読み込みました`); else if (full) me.h.toast(`1 枚のボードに置けるのは ${MAXN.toLocaleString()} 個までです`); return I.length > 0;
}
/** ボードを開いたあとに、ファイルを入れる（一覧の「写真・PDF から作成」） */
export const add0 = (files) => (D ? photos(files, [0, 0], true) : Promise.resolve(false));
/* ---------- 書き出し ---------- */
/** 絵にする。iOS の上限（約 1,600 万 px）と、長い辺 8,192 px に収める */
function shot0(L, b, max) { const w = b[2] - b[0], h = b[3] - b[1], s = Math.min(max, 8192 / Math.max(w, h), Math.sqrt(16e6 / (w * h))), c = mk(w * s, h * s), g = c.getContext('2d'), S = new Set(L); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.setTransform(s, 0, 0, s, -b[0] * s, -b[1] * s); for (const [id, i] of order()) if (S.has(id)) draw(g, i); for (const [, l] of links()) if (S.has(l.a) && S.has(l.b)) { const p = pathOf(l); if (p) drawLink(g, p, LINE(), LW); } return c; }
const blobOf = (c, t, q) => new Promise((ok, ng) => c.toBlob((b) => { c.width = c.height = 0; if (b) ok(b); else ng(new Error('IMG')); }, t, q));
function exOpen() { const p = D.exp, on = p.hidden; cvShut(); p.hidden = !on; D.el.querySelector('[data-yd=out]').setAttribute('aria-expanded', on); if (!on) return; const n = seqOf(D.items).length, e = !order().length, s = !ids().length, b = (l, t, no) => `<button type="button" data-yd="ex" data-l="${l}"${no ? ' disabled title="' + no + '"' : ''}>${t}</button>`, q = n ? '' : 'カードの順番に、カードが入っていません', z = e ? 'ボードに何もありません' : ''; p.innerHTML = b('png', 'PNG（全体）', z) + (D.view ? '' : b('pngs', 'PNG（選んだもの）', s ? '書き出すものを選んでください' : '')) + b('zip', 'PNG（カードを 1 枚ずつ・ZIP）', q) + '<i></i>' + b('pdf', 'PDF（全体を 1 ページ）', z) + b('pdfq', 'PDF（カードを 1 枚ずつ）', q); p.querySelector('button:not(:disabled)')?.focus({ preventScroll: true }); }
const exShut = () => { if (!D.exp.hidden) exOpen(); };
async function exportAs(k) {
  const me = D; if (me.exb) return; exShut(); me.exb = true; say(me, '書き出しています…'); const name = me.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'ボード', all = order().map((e) => e[0]), box = (L, m) => { const b = join(L.map((x) => area(me.items[x]))); return [b[0] - m, b[1] - m, b[2] + m, b[3] + m]; };
  try {
    await Promise.all(Object.values(me.items).filter((i) => i.k === 'img').map((i) => photo(i.f).job)); if (D !== me) return; await new Promise((r) => setTimeout(r)); let out, ext = 'png';
    if (k === 'png' || k === 'pngs') { const L = k === 'png' ? all : deep(ids()); out = await blobOf(shot(L, box(L, 24), 2), 'image/png'); }
    else if (k === 'pdf') { const c = shot(all, box(all, 24), 3), w = c.width, h = c.height; out = new Blob([pdf([{ jpg: new Uint8Array(await (await blobOf(c, 'image/jpeg', 0.92)).arrayBuffer()), w, h }])], { type: 'application/pdf' }); ext = 'pdf'; }
    else {
      const Q = seqOf(me.items), P = [], z = k === 'zip' ? new window.JSZip() : null;
      for (let n = 0; n < Q.length; n++) { if (D !== me) return; const id = Q[n]; if (!me.items[id]) continue; say(me, `書き出しています…（${n + 1} / ${Q.length}）`); const L = group(me.items, id), i = me.items[id], b = i.k === 'frame' ? area(i) : [i.x, i.y, i.x + i.w, i.y + i.h], c = shot(L, b, Math.max(2, Math.min(6, 1920 / Math.max(b[2] - b[0], b[3] - b[1])))), w = c.width, h = c.height, x = await blobOf(c, z ? 'image/png' : 'image/jpeg', 0.92); if (z) z.file(`${name}_${String(n + 1).padStart(3, '0')}.png`, x, { compression: 'STORE' }); else P.push({ jpg: new Uint8Array(await x.arrayBuffer()), w, h }); }
      out = z ? await z.generateAsync({ type: 'blob' }) : new Blob([pdf(P)], { type: 'application/pdf' }); ext = z ? 'zip' : 'pdf';
    }
    if (D === me) say(me, ''); await me.h.save(`${name}.${ext}`, out);
  } catch { if (D === me) say(me, ''); me.h.toast('書き出せませんでした'); } finally { me.exb = false; }
}
function stack(d) { const S = ids().sort((a, b) => D.items[a].z - D.items[b].z); if (!S.length) return; let z = d > 0 ? top() : order()[0][1].z - S.length; change(Object.fromEntries(S.map((id) => [id, { ...D.items[id], z: z++ }]))); }
const nudge = (x, y) => change(Object.fromEntries(deep(ids()).map((id) => [id, { ...D.items[id], x: D.items[id].x + x, y: D.items[id].y + y }])));

/* ---------- 文を書く ---------- */
function edit(id, fresh) { const i = D.items[id] || fresh; if (!i || D.view || !/^(note|text|frame)$/.test(i.k)) return; endText(); const t = D.ta = document.createElement('textarea'); t.className = 'ydtx' + (i.k === 'note' ? ' ydnt' : ''); t.setAttribute('aria-label', { note: '付箋の文', text: '文字', frame: '枠の名前' }[i.k]); if (i.k === 'frame') t.rows = 1; t.value = i.t; D.tk = { id, i, fresh: !!fresh }; D.box.insertBefore(t, D.box.children[1]); t.addEventListener('input', () => { fitText(); }); if (!fresh) hideSet([id]); fitText(); ui(); dirty(); t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); }
function fitText() {
  const t = D.ta, { i } = D.tk, v = D.v, n = i.k === 'note', fr = i.k === 'frame', s = n ? FS : fr ? 14 : i.s, b = n ? [i.w, Math.max(i.h, noteH(t.value, i.w))] : textBox(t.value, s);
  Object.assign(t.style, { left: i.x * v.s + v.x + 'px', top: (i.y - (fr ? LAB / 2 + 9.5 : 0)) * v.s + v.y + 'px', width: b[0] + (n ? 0 : s) + 'px', height: b[1] + 'px', transform: `scale(${v.s})`, font: `${s}px/${n ? NL + 'px' : 1.35} ${FONT}`, color: n ? INK : fr ? FG() : tone(i, D.items[D.tk.id] || { ...i, z: 1 / 0 }), background: n ? (NOTE[i.c] || NOTE.y)[1] : 'none' });
}
/** 書き終える。no：変えずにやめる */
function endText(no) {
  const t = D && D.ta; if (!t) return false; const { id, i, fresh } = D.tk, x = t.value.replace(/\s+$/, ''); D.ta = D.tk = null; t.remove(); if (!fresh) hideSet([]); const c = (!fresh && D.items[id]) || i;
  if (i.k === 'frame') { const v = { ...c, t: x.replace(/\n/g, ' ').slice(0, 60) }; if (!no && v.t !== i.t) change({ [id]: v }); ui(); dirty(); D.el.focus({ preventScroll: true }); return true; }
  const n = i.k === 'note', b = n ? [c.w, Math.max(c.h, noteH(x, c.w))] : textBox(x, c.s), v = { ...c, t: x, w: b[0], h: b[1] };
  if (fresh) { if ((x && !no) || (n && !no)) { if (room()) { D.sel = new Set(n ? [id] : []); change({ [id]: { ...v, z: top() } }); } } } else if (!no && (x !== i.t)) change({ [id]: !x && !n ? null : v });
  ui(); dirty(); D.el.focus({ preventScroll: true }); return true;
}

/* ---------- 表示 ---------- */
function size() { if (!D) return; const r = D.box.getBoundingClientRect(), k = Math.min(3, devicePixelRatio || 1), w = D.bw; D.k = k; D.cv.width = Math.max(1, Math.round(r.width * k)); D.cv.height = Math.max(1, Math.round(r.height * k)); D.bw = r.width; D.bh = r.height; if (w && Math.abs(w - r.width) > 1) D.v.x += (r.width - w) / 2; D.base = D.spare = null; if (D.show) look(); dirty(); }
function fit() { const L = order().map((e) => e[1]); if (!L.length) D.v = { s: 1, x: Math.round(D.bw / 2), y: Math.round(D.bh / 2) }; else { const b = join(L.map(area)), p = 40, s = Math.min(1, Math.max(0.05, Math.min((D.bw - p * 2) / (b[2] - b[0]), (D.bh - p * 2) / (b[3] - b[1])))); D.v = { s, x: (D.bw - (b[0] + b[2]) * s) / 2, y: (D.bh - (b[1] + b[3]) * s) / 2 }; } dirty(); }
function zoom(k, x = D.bw / 2, y = D.bh / 2) { let s = Math.min(8, Math.max(0.05, D.v.s * k)); const r = s / D.v.s; D.v = { s, x: x - (x - D.v.x) * r, y: y - (y - D.v.y) * r }; D.zt = performance.now(); dirty(); }
const pan = (x, y) => { D.v.x += x; D.v.y += y; dirty(); };
const tool = () => D.hold || (D.view ? 'hand' : D.set.tool), TOOLS = ['ptr', 'hand', 'note', 'text', 'shape', 'link', 'frame', 'pen', 'pencil', 'era', 'las'];
const keep = () => { try { localStorage.setItem(CKEY, JSON.stringify(D.set)); } catch { /* 設定は残せなくても使える */ } };
function pick(t) { endText(); if (t !== 'ptr' && t !== 'hand') D.sel = new Set(); D.set.tool = t; D.lk = D.pasteBar = null; keep(); ui(); dirty(); }
function ui() {
  const s = D.set, t = s.tool, q = (x) => D.el.querySelector(x); D.el.dataset.tool = tool(); TOOLS.forEach((k) => q(`[data-yd=${k}]`).setAttribute('aria-pressed', t === k)); lineSync(D);
  q('[data-yd=undo]').disabled = !D.ta && D.hi <= 0; q('[data-yd=redo]').disabled = !!D.ta || D.hi >= D.H.length;
  const S = D.ta ? [] : ids().map((id) => D.items[id]), lk = theLink(), pen = S.every((i) => /^(text|ink|shape)$/.test(i.k)), inq = S.length > 0 && S.every((i) => i.q !== undefined), n = S.filter((i) => i.k === 'note').length, sw = (a, c, x, on) => `<button type="button" class="ydcs" data-yd="${a}" data-l="${c}" style="background:${x[1]}" title="${x[0]}" aria-label="色：${x[0]}" aria-pressed="${on}"></button>`, all = (c) => S.every((i) => i.c === c), b = q('.ydb');
  const html = S.length ? (n === S.length ? Object.entries(NOTE).map(([k, x]) => sw('nc', k, x, all(k))).join('') + '<i class="yds"></i>' : pen ? COL.map((c, k) => sw('ic', c, [(D.dk ? ['白', 'グレー', '濃いグレー', '赤', '青'] : ['黒', 'グレー', '薄いグレー', '赤', '青'])[k], D.dk ? vis(c) : c], all(c))).join('') + '<i class="yds"></i>' : '') + (S.length === 1 && /note|text|frame/.test(S[0].k) ? btn('edit', 'pen', S[0].k === 'frame' ? '名前を変更（Enter）' : '文を編集（Enter）') : '') + (S.some(canLink) ? btn(inq ? 'sout' : 'sin', inq ? 'seqx' : 'seq', inq ? '順番から削除' : '順番に追加') : '') + btn('cv', 'conv', '変換（M）') + btn('copy', 'copy', 'コピー（Ctrl+C）') + btn('dup', 'dup', '複製（Ctrl+D）') + btn('front', 'front', '最前面へ（]）') + btn('rear', 'rear', '最背面へ（[）') + btn('del', 'clr', '削除（Delete）')
    : lk ? btn('turn', 'turn', '向きを反対にする') + btn('del', 'clr', '線を削除（Delete）') : t === 'ptr' && D.pasteBar ? '<button type="button" class="b" data-yd="paste">貼り付け</button>'
    : t === 'link' ? `<span>${D.lk ? 'つなぐ先のカードを選びます' : 'カードからカードへドラッグします'}</span>` : t === 'shape' ? [['line', '直線'], ['arrow', '矢印'], ['rect', '四角'], ['oval', '円']].map(([k, x]) => btn('k-' + k, k, x, ` aria-pressed="${s.shape.k === k}"`)).join('') : t === 'note' ? Object.entries(NOTE).map(([k, x]) => sw('nc', k, x, s.nc === k)).join('') : '';
  if (b.dataset.h !== html) { b.dataset.h = html; b.innerHTML = html; } b.hidden = !html; if (D.cvs && D.cvs !== cvKey()) cvShut(); strip();
}
/* ---------- 変換 ----------
   写しを、構成・台本・絵コンテに作る（中身は、開いた側の h.conv が入れる）。ボードのカードは残り、変換したものの ID を D.to に覚える */
const KIND = { s: ['構成のシーン', '構成', 'シーンを開く'], r: ['台本の行', '台本', '台本の行を開く'], c: ['絵コンテのコマ', '絵コンテ', 'コマを開く'] };
const cvKey = () => [...D.sel].join() + '|' + !!D.ta + D.hi, made = (id, k) => { const x = D.to[id]?.[k]; return x && D.h.has(k, x) ? x : null; };
function cvShut() { if (D.cvs) { D.cvs = ''; D.cvL = null; D.cvp.hidden = true; } }
/** seq：カードの順番に入っているものをまとめて。選んだものにカードがないとき（線だけなど）は、全部で 1 つのコマにする */
function cvOpen(seq) {
  if (D.cvs) { cvShut(); return; } const S = seq ? seqOf(D.items) : ids(); if (!S.length) return; const C = seq ? S : inOrder(D.items, units(D.items, S));
  D.cvL = C.length ? C.map((k) => [k]) : [S]; D.cvn = !C.length; D.cvs = cvKey(); D.cvp.classList.toggle('ydcq', !!seq); cvUi();
}
function cvUi(k) {
  const L = D.cvL, n = L.length, one = n === 1 && !D.cvn && L[0][0], b = (a, l, t, no) => `<button type="button" data-yd="${a}" data-l="${l}"${no ? ' disabled title="' + no + '"' : ''}>${t}</button>`;
  if (k) { const m = L.filter(([id]) => made(id, k)).length; D.cvp.innerHTML = `<p>${n === 1 ? 'このカードは、変換済みです。' : `${n} 枚のうち ${m} 枚は、変換済みです。`}${k === 'c' ? '書き換えると、コマに描き足した線も置き換わります。' : ''}</p>` + b('cvo', k, n === m ? '変換したものを書き換える' : '変換済みのものは書き換え、残りは追加') + b('cva', k, n === 1 ? '新しく追加' : 'すべて新しく追加'); }
  else D.cvp.innerHTML = (n > 1 ? `<p>${n} 枚を、${D.cvp.classList.contains('ydcq') || L.every(([id]) => D.items[id].q !== undefined) ? 'カードの順番' : '並んでいる順'}に変換します。</p>` : '') + Object.entries(KIND).map(([x, v]) => b('cvk', x, v[0] + 'にする', !D.h.can(x) ? '編集する権限がないため、変換できません' : D.cvn && x !== 'c' ? '文のあるカードを選んでください' : '')).join('') + (one ? ['s', 'r', 'c'].filter((x) => made(one, x)).map((x, i) => (i ? '' : '<i></i>') + b('cvg', x, KIND[x][2])).join('') : '');
  D.cvp.hidden = false; D.cvp.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}
async function convert(k, over) {
  const me = D, L = me.cvL; if (!L || me.cvb || !me.h.can(k)) return; me.cvb = true; const none = me.cvn; cvShut();
  try {
    const G = L.map((g) => (g.length > 1 ? g : group(me.items, g[0]))); if (k === 'c') { say(me, '画像を作成しています…'); await Promise.all(G.flat().map((x) => me.items[x]).filter((i) => i && i.k === 'img').map((i) => photo(i.f).job)); if (D !== me) return; }
    const E = []; for (let n = 0; n < L.length; n++) { const id = L[n][0]; if (!me.items[id]) continue; E.push({ id, to: over && !none ? made(id, k) : null, ...(none ? { t: '', x: '' } : words(me.items, id)), s: none ? null : made(id, 's'), img: k === 'c' ? small(G[n].filter((x) => me.items[x]), 1280, 720, 6, 24) : null }); if (k === 'c' && n % 4 === 3) { await new Promise((r) => setTimeout(r)); if (D !== me) return; } }
    const N = me.h.conv(k, E); if (!N) return; if (!none) { E.forEach((e, n) => { me.to = { ...me.to, [e.id]: { ...me.to[e.id], [k]: N[n] } }; }); me.chg = me.own = true; me.co?.mark(E.map((e) => 't:' + e.id)); save(); }
    const up = E.filter((e) => e.to).length, add = E.length - up, u = k === 's' ? 'シーン' : k === 'r' ? '行' : 'コマ'; say(me, ''); note(me, `${KIND[k][1]}${add ? `に ${add} ${u}を追加しました` : `の ${up} ${u}を書き換えました`}${add && up ? `（${up} ${u}は書き換え）` : ''}`); ui(); dirty();
  } catch { if (D === me) { say(me, ''); me.h.toast('変換できませんでした'); } } finally { me.cvb = false; }
}
/* ---------- カードの順番・1 枚ずつ表示 ---------- */
const setSeq = (L) => { const ch = {}; for (const id of seqOf(D.items)) if (!L.includes(id)) { const { q, ...i } = D.items[id]; ch[id] = i; } L.forEach((id, n) => { if (D.items[id].q !== n + 1) ch[id] = { ...D.items[id], q: n + 1 }; }); change(ch); };
/** カードと、その上にあるものの絵 */
const small = (L, w, h, max = 1.2, pad = 4) => (max > 2 ? light(() => small0(L, w, h, max, pad)) : small0(L, w, h, max, pad));
function small0(L, w, h, max, pad) { const c = mk(w, h), g = c.getContext('2d'), I = L.map((k) => D.items[k]).sort((a, b) => a.z - b.z), b = max > 2 && !canLink(D.items[L[0]]) ? join(I.map(area)) : area(D.items[L[0]]), s = Math.min(max, (w - pad * 2) / (b[2] - b[0]), (h - pad * 2) / (b[3] - b[1])); g.fillStyle = BG(); g.fillRect(0, 0, w, h); g.setTransform(s, 0, 0, s, w / 2 - (b[0] + b[2]) / 2 * s, h / 2 - (b[1] + b[3]) / 2 * s); I.forEach((i) => draw(g, i)); return c.toDataURL('image/jpeg', max > 2 ? 0.86 : 0.8); }
function strip() {
  D.el.querySelector('[data-yd=flow]').setAttribute('aria-expanded', !D.fw.hidden); if (D.fw.hidden) return; const L = seqOf(D.items), G = L.map((id) => group(D.items, id)), key = G.flatMap((g) => g.map((k) => D.items[k])), sel = ids(), sig = L.join() + '|' + sel.join() + [...IM.values()].filter((v) => v.im).length, q = (k) => D.fw.querySelector(`[data-yd=${k}]`), n = sel.length === 1 ? L.indexOf(sel[0]) : -1;
  q('play').disabled = !L.length; q('cvq').disabled = !L.length || D.view; q('chain').disabled = !links().length || D.view; q('sout').disabled = !sel.some((k) => L.includes(k)); q('mvl').disabled = n <= 0; q('mvr').disabled = n < 0 || n >= L.length - 1; D.fw.querySelector('.ydk span').textContent = L.length + ' 枚';
  if (sig === D.sig && key.length === D.skey.length && key.every((x, i) => x === D.skey[i])) return; const T = D.tc || (D.tc = new Map()); D.sig = sig; D.skey = key;
  D.sq.innerHTML = L.map((id, i) => { const I = G[i].map((k) => D.items[k]), wait = I.some((x) => x.k === 'img' && !photo(x.f).im); let t = T.get(id); if (!t || wait || t.I.length !== I.length || t.I.some((x, j) => x !== I[j])) { t = { I: wait ? [] : I, u: small(G[i], 224, 126) }; T.set(id, t); } return `<button type="button" class="ydth" data-yd="see" data-l="${id}" aria-label="${i + 1} 枚目"${D.sel.has(id) ? ' aria-current="true"' : ''}><i style="background-image:url(${t.u})"></i><span>${i + 1}</span></button>`; }).join('') || '<p class="ydno">カードを選んで「順番に追加」を押すと、ここに並びます。カードをつないであるときは、「つながりの順に並べる」も使えます。</p>';
  const a = D.sq.querySelector('[aria-current]'); if (a) { const x = a.offsetLeft - D.sq.offsetLeft; if (x < D.sq.scrollLeft || x + a.offsetWidth > D.sq.scrollLeft + D.sq.clientWidth) D.sq.scrollLeft = x - D.sq.clientWidth / 2 + a.offsetWidth / 2; }
}
/** カードが画面の外なら、真ん中に出す */
function see(id) { const i = D.items[id]; if (!i) return; if (!D.view) D.sel = new Set([id]); if (!D.view && D.set.tool !== 'ptr') { D.set.tool = 'ptr'; keep(); } const v = D.v, x = i.x * v.s + v.x, y = i.y * v.s + v.y; if (x < 0 || y < 0 || x + i.w * v.s > D.bw || y + i.h * v.s > D.bh) { const s = Math.min(v.s, (D.bw - 80) / i.w, (D.bh - 80) / i.h); D.v = { s, x: D.bw / 2 - (i.x + i.w / 2) * s, y: D.bh / 2 - (i.y + i.h / 2) * s }; } ui(); dirty(); }
function play() { endText(); const L = seqOf(D.items); if (!L.length) { note(D, '順番に入っているカードがありません'); return; } const n = ids().map((k) => L.indexOf(k)).find((k) => k >= 0); D.show = { L, i: n > 0 ? n : 0, v: { ...D.v } }; press(D, false); lineUi(D, false); D.kh.hidden = true; D.el.classList.add('ydbr'); D.el.querySelector('[data-yd=bare]').hidden = true; D.pl.hidden = false; look(); }
function look() { const o = D.show, id = o.L[o.i], b = area(D.items[id]), m = Math.min(60, D.bw * 0.05), s = Math.min(5, (D.bw - m * 2) / (b[2] - b[0]), (D.bh - m * 2 - 50) / (b[3] - b[1])); D.only = new Set(group(D.items, id)); D.v = { s, x: (D.bw - (b[0] + b[2]) * s) / 2, y: (D.bh - 50 - (b[1] + b[3]) * s) / 2 }; D.base = null; D.pl.querySelector('span').textContent = `${o.i + 1} / ${o.L.length}`; D.pl.querySelector('[data-yd=sprev]').disabled = !o.i; D.pl.querySelector('[data-yd=snext]').disabled = o.i >= o.L.length - 1; dirty(); }
const turn = (d) => { const o = D.show, i = o.i + d; if (i < 0 || i >= o.L.length) return; o.i = i; look(); };
function stop() { if (!D.show) return; D.v = D.show.v; D.show = D.only = null; D.base = null; D.pl.hidden = true; D.el.classList.remove('ydbr'); ui(); dirty(); D.el.focus({ preventScroll: true }); }
const KEYS = [['指のジェスチャー', [['2 本指でタップ', '元に戻す'], ['3 本指でタップ', 'やり直す'], ['4 本指でタップ', 'メニューを隠す・表示'], ['2 本指で動かす', '移動・拡大・縮小'], ['1 本指で長押し（ペン・鉛筆）', '色を取得'], ['カードの右端の矢印をドラッグ', 'ほかのカードにつなぐ'], ['付箋・文字を 2 回タップ', '文を編集'], ['1 枚ずつ表示中にタップ', '左側は前、右側は次のカード']]],
  ['道具', [['V ・ H', '選択・用紙を移動'], ['スペース（押している間）', '用紙を移動'], ['K ・ T ・ U', '付箋・文字・図形'], ['Shift+U', '図形の種類を切り替え'], ['G ・ L ・ F', '画像・PDF を追加・カードをつなぐ・枠'], ['P ・ N ・ E', 'ペン・鉛筆・消しゴム'], ['X', '消しゴムと前の道具を切り替え'], ['Q', '囲んで選択'], ['S', '色・太さ・濃さ'], ['1〜5', '色を選ぶ'], ['I ・ Alt+クリック', '色を取得']]],
  ['編集', [['Ctrl+Z', '元に戻す'], ['Ctrl+Y ・ Ctrl+Shift+Z', 'やり直す'], ['Ctrl+A', 'すべて選択'], ['Shift+クリック', '選択に追加・解除'], ['Ctrl+C ・ X ・ V', 'コピー・切り取り・貼り付け（画像と文も）'], ['Ctrl+D', '複製'], ['M', '構成・台本・絵コンテに変換'], ['Delete', '削除'], ['矢印キー', '選んだものを移動'], ['] ・ [', '最前面・最背面へ（選んでいるとき）'], ['[ ・ ]', '太さ（ペンなど）'], ['Enter', '文を編集']]],
  ['表示', [['Ctrl++ ・ Ctrl+-', '拡大・縮小'], ['0', '全体を表示'], ['O', 'カードの順番'], ['Shift+Enter', '1 枚ずつ表示'], ['Shift+S', '書き出し'], ['Shift+F', 'メニューを隠す・表示'], ['?', '操作の一覧'], ['Esc', '選択を解除・閉じる']]]];

/* ---------- 入力 ---------- */
function pickColor([x, y]) {
  const c = D.set[D.set.tool]; if (!c || !c.c) return; const g = mk(1, 1).getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1); g.translate(-x, -y); for (const [, i] of order()) if (meet(area(i), [x, y, x + 1, y + 1])) light(() => draw(g, i));
  const v = '#' + [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join(''); c.c = v; if (!COL.includes(v)) D.set.cc = v; keep(); ui(); note(D, '色を取得しました');
}
function begin(ev, t) { const c = D.set[t], [x, y] = pt(ev), L = D.live = { pid: ev.pointerId, touch: ev.pointerType === 'touch', x, y, rx: x, ry: y, at: ev.timeStamp, pr: 0.5, pp: 0.5, k: { t, c: c.c, o: c.o, s: c.s, p: [] } }; if (t === 'shape') { L.k.t = c.k; return; } meter(D, ev, add(D, ev, [ev], L)); dirty(); }
function finish(L, ev) {
  D.live = null; L.more = null; const k = L.k; if (isShape(k.t)) { const P = XY(k.p), b = P[k.t === 'line' || k.t === 'arrow' ? 1 : 2]; if (b && Math.hypot(b[0] - P[0][0], b[1] - P[0][1]) * D.v.s > 6) { const id = place(shape(k.t, P[0][0], P[0][1], b[0], b[1], k), true); if (id) { D.set.tool = 'ptr'; ui(); } } return; }
  if (k.p.length > 4) { const [x, y] = pt(ev); if (Math.hypot(x - L.x, y - L.y) > 0.3) { const n = k.p.length; k.p.push(Math.round(x * 10), Math.round(y * 10), k.p[n - 2], k.p[n - 1]); } } const i = ink(k); if (i) place(i);
}
/** 消しゴム：触れた線を 1 本ずつ消す */
function rub(o, x, y) { const r = D.set.era.s / 2, n = Math.max(1, Math.ceil(Math.hypot(x - o.x, y - o.y) / Math.max(1, r * 0.7))), A = []; for (let j = 1; j <= n; j++) { const a = o.x + (x - o.x) * j / n, b = o.y + (y - o.y) * j / n; for (const [id, i] of order()) if (i.k === 'ink' && !o.del.has(id) && hit(i, a, b, r)) { o.del.add(id); A.push(id); } } o.x = x; o.y = y; if (A.length) hideSet(o.del); }
function grab(ev) {
  const [x, y] = pt(ev), S = ids(), r = (ev.pointerType === 'mouse' ? 9 : 20) / D.v.s, base = { pid: ev.pointerId, touch: ev.pointerType === 'touch', x, y, sx: ev.clientX, sy: ev.clientY, from: {} };
  if (S.length) { const K = knobs(S.map((id) => D.items[id])).map((z) => Math.hypot(z[0] - x, z[1] - y)), i = K.indexOf(Math.min(...K)); if (K[i] < r && !ev.shiftKey) { D.op = { ...base, t: 'size', i, ids: S, box: boxOf(S.map((id) => D.items[id])) }; return; } }
  const id = at(x, y, tol(ev)), b = S.length > 0 && boxOf(S.map((k) => D.items[k])), inb = b && !(S.length === 1 && isLine(D.items[S[0]])) && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
  if (ev.shiftKey) { if (id) { const n = new Set(D.sel); if (n.has(id)) n.delete(id); else n.add(id); pickSel(n); return; } } else if (id && D.sel.has(id) || (inb && !id)) { D.op = { ...base, t: 'move', ids: S, hit: id }; return; } else if (id) { pickSel([id]); D.op = { ...base, t: 'move', ids: [id], hit: id }; return; }
  if (!id && !ev.shiftKey) { const l = links().find(([, l]) => { const c = pathOf(l); return c && hitCurve(c, x, y, tol(ev) + 3 / D.v.s); }); if (l) { pickSel([l[0]]); return; } }
  if (ev.pointerType === 'touch') { D.op = { ...base, t: 'tap', none: true }; D.pan = 'touch'; D.pin = null; return; } D.op = { ...base, t: 'mar', x1: x, y1: y, was: ev.shiftKey ? [...D.sel] : [] }; if (!ev.shiftKey) pickSel([]);
}
/** 押した所の、つなげるもの。枠は、中のカードより後に見る */
const card = (x, y, ev) => { const id = at(x, y, tol(ev)); if (id && canLink(D.items[id])) return id; const L = order(); for (let n = L.length - 1; n >= 0; n--) { const i = L[n][1]; if (canLink(i) && i.k !== 'frame' && x >= i.x && y >= i.y && x <= i.x + i.w && y <= i.y + i.h) return L[n][0]; } return null; };
function tie(a, b) { D.lk = null; if (!D.items[a] || !D.items[b]) { ui(); return; } if (links().some(([, l]) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) { note(D, 'この 2 つは、つながっています'); ui(); return; } if (room()) change({ [newId()]: { k: 'link', a, b, x: 0, y: 0, w: 0, h: 0, z: 0 } }); }
function drag(o, ev) {
  const [x, y] = pt(ev);
  if (o.t === 'mar') { o.x1 = x; o.y1 = y; const b = [Math.min(o.x, x), Math.min(o.y, y), Math.max(o.x, x), Math.max(o.y, y)]; D.sel = new Set([...o.was, ...order().filter(([, i]) => meet([i.x, i.y, i.x + Math.max(1, i.w), i.y + Math.max(1, i.h)], b)).map((e) => e[0])]); dirty(); return; }
  if (o.t === 'frame') { o.x1 = x; o.y1 = y; dirty(); return; } if (o.t === 'link') { o.x1 = x; o.y1 = y; const b = card(x, y, ev); o.b = b && b !== o.a ? b : null; if (Math.hypot(ev.clientX - o.sx, ev.clientY - o.sy) > 9) o.on = true; dirty(); return; }
  if (o.t === 'las') { const z = o.P[o.P.length - 1]; if (Math.hypot(x - z[0], y - z[1]) * D.v.s > 3) o.P.push([x, y]); dirty(); return; } if (o.t === 'era') { rub(o, x, y); return; }
  if (!o.on) { if (Math.hypot(ev.clientX - o.sx, ev.clientY - o.sy) < (ev.pointerType === 'mouse' ? 3 : 9)) return; o.on = true; if (o.t === 'tap') return; if (o.t === 'move') o.ids = deep(o.ids.filter((k) => D.items[k])); for (const id of o.ids) if (D.items[id]) o.from[id] = D.items[id]; hideSet(o.ids); D.el.querySelector('.ydb').style.visibility = 'hidden'; }
  if (o.t === 'move') { let dx = x - o.x, dy = y - o.y; if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } dx = Math.round(dx * 10) / 10; dy = Math.round(dy * 10) / 10; o.now = Object.fromEntries(Object.entries(o.from).map(([id, i]) => [id, { ...i, x: i.x + dx, y: i.y + dy }])); if (!o.keepLay) for (const id in o.now) { const l = lay.get(o.from[id]); if (l) lay.set(o.now[id], l); } } else if (o.t === 'size') o.now = resize(o, x, y, ev.shiftKey);
  dirty();
}
function drop(o, ev) {
  const N = o.now, [x, y] = pt(ev); D.op = null; D.el.querySelector('.ydb').style.visibility = '';
  if (o.t === 'era') { const L = [...o.del]; D.hide = new Set(); if (L.length) change(Object.fromEntries(L.map((id) => [id, null]))); return; }
  if (o.t === 'las') { const L = o.P.length > 2 ? order().filter(([, i]) => inside(o.P, i.x + i.w / 2, i.y + i.h / 2)).map((e) => e[0]) : []; if (L.length) { D.set.tool = 'ptr'; pickSel(L); } else note(D, '囲んだ所に、選べるものがありません'); return; }
  if (o.t === 'mar') { ui(); return; }
  if (o.t === 'frame') { const w = Math.abs(o.x1 - o.x), h = Math.abs(o.y1 - o.y); if (Math.min(w, h) * D.v.s < 16) { note(D, '枠を置く範囲をドラッグします'); return; } const z = order()[0]?.[1].z ?? 1, id = newId(); if (!room()) return; D.set.tool = 'ptr'; keep(); D.sel = new Set([id]); change({ [id]: { k: 'frame', t: '枠', x: Math.round(Math.min(o.x, o.x1)), y: Math.round(Math.min(o.y, o.y1)), w: Math.round(w), h: Math.round(h), z: z - 1 } }); edit(id); D.ta.select(); return; }
  if (o.t === 'link') { if (o.on) { if (o.a && o.b) tie(o.a, o.b); else note(D, o.a ? 'つなぐ先のカードの上で離します' : 'カードの上から始めます'); } else if (o.a) { if (D.lk && D.lk !== o.a) tie(D.lk, o.a); else { D.lk = D.lk ? null : o.a; if (D.lk && tool() === 'ptr') note(D, 'つなぐ先のカードを選びます'); ui(); } } else { D.lk = null; ui(); } dirty(); return; }
  if (N) { for (const id in N) if (!D.items[id]) delete N[id]; D.hide = new Set(); change(N); for (const id in N) if (D.items[id] !== N[id]) damage([area(D.items[id])]); return; }
  if (D.hide.size) hideSet([]); if (o.on) return;
  if (o.t === 'tap') { if (o.none) { pickSel([]); return; } const s = D.set, id = newId(); if (o.k === 'note') { s.tool = 'ptr'; edit(id, { k: 'note', t: '', x: Math.round(x - 100), y: Math.round(y - 60), w: 200, h: 120, c: s.nc }); } else { s.tool = 'ptr'; edit(id, { k: 'text', t: '', x: Math.round(x), y: Math.round(y - s.text.s * 0.7), w: 0, h: 0, c: s.text.c, s: s.text.s, o: s.text.o }); } return; }
  if (o.t === 'move') { const id = at(x, y, tol(ev)), t = performance.now(); if (id && D.tapd && D.tapd.id === id && t - D.tapd.t < 400 && /note|text|frame/.test(D.items[id].k)) { D.tapd = null; pickSel([id]); edit(id); return; } D.tapd = { id, t }; if (o.ids.length > 1) pickSel(id ? [id] : []); else if (!id) pickSel([]); }
}
function bind() {
  const cv = D.cv, el = D.el, off = D.off = [], on = (t, k, f, o) => { t.addEventListener(k, f, o); off.push(() => t.removeEventListener(k, f, o)); };
  const act = {
    close: () => close(D.nope), dirty, canUndo: () => !!D.ta || D.hi > 0, canRedo: () => !D.ta && D.hi < D.H.length, undo: () => { if (D.ta) endText(true); else step(-1); }, redo: () => { if (!D.ta) step(1); }, line: () => { if (D.set[D.set.tool]?.s) lineUi(D); }, press: () => press(D), finger: () => { D.set.fg = 'on'; keep(); ask(D, false); if (!D.pp.hidden) press(D, true); },
    keys: () => helpUi(D, D.kh.hidden, KEYS), bare: () => { const v = el.classList.toggle('ydbr'); el.querySelector('[data-yd=bare]').hidden = !v; if (v) { press(D, false); D.kh.hidden = true; } }, zi: () => zoom(1.25), zo: () => zoom(0.8), fit,
    nc: (c) => { if (ids().length) restyle({ n: c }); else { D.set.nc = c; keep(); ui(); } }, ic: (c) => restyle({ c }), edit: () => { const id = [...D.sel][0]; if (D.sel.size === 1) edit(id); }, dup, del, front: () => stack(1), rear: () => stack(-1), img: () => { D.fi.value = ''; D.fi.click(); }, turn: () => { const id = theLink(), l = id && D.items[id]; if (l) change({ [id]: { ...l, a: l.b, b: l.a } }); },
    out: () => exOpen(), ex: (k) => exportAs(k), cv: () => { exShut(); cvOpen(); }, cvq: () => cvOpen(true), cvk: (k) => { if (!D.cvn && D.cvL.some(([id]) => made(id, k))) cvUi(k); else convert(k); }, cvo: (k) => convert(k, true), cva: (k) => convert(k), cvg: async (k) => { const id = made(D.cvL[0][0], k), h = D.h; await close(); if (!D && id) h.go(k, id); },
    copy: () => { CLIP = clip(); if (CLIP) { D.pasteBar = true; note(D, 'コピーしました'); } }, paste: () => { paste(CLIP, mid()); D.pasteBar = null; ui(); },
    flow: () => { D.fw.hidden = !D.fw.hidden; D.sig = ''; ui(); dirty(); }, sin: () => { const L = seqOf(D.items); setSeq([...L, ...ids().filter((k) => canLink(D.items[k]) && !L.includes(k)).sort((a, b) => D.items[a].y - D.items[b].y || D.items[a].x - D.items[b].x)]); if (D.fw.hidden) act.flow(); }, sout: () => setSeq(seqOf(D.items).filter((k) => !D.sel.has(k))),
    chain: () => { const L = chain(D.items); setSeq([...L, ...seqOf(D.items).filter((k) => !L.includes(k))]); }, mvl: () => mv(-1), mvr: () => mv(1), see, play, sprev: () => turn(-1), snext: () => turn(1), send: stop,
  };
  for (const k of TOOLS) act[k] = () => pick(k); for (const k of ['line', 'arrow', 'rect', 'oval']) act['k-' + k] = () => { D.set.shape.k = k; keep(); ui(); };
  const mv = (d) => { const L = seqOf(D.items), i = L.indexOf(ids()[0]); if (i < 0 || !L[i + d]) return; [L[i], L[i + d]] = [L[i + d], L[i]]; setSeq(L); };
  const held = () => { cancel(); pickColor(D.heldAt); };
  const down = (ev) => {
    if (D.closing) return; ev.preventDefault(); D.nope = false; cvShut(); exShut(); if (D.show) { if (ev.isPrimary && ev.button === 0) D.shp = [ev.clientX, ev.clientY]; return; } D.rect = cv.getBoundingClientRect(); try { cv.setPointerCapture(ev.pointerId); } catch { /* 取り込めなくても描ける */ }
    if (document.activeElement === D.nm) D.nm.blur(); if (!D.pn.hidden && slim()) lineUi(D, false); const had = endText(); if (!had) el.focus({ preventScroll: true });
    if (ev.pointerType === 'pen') { D.penAt = performance.now(); clearTimeout(D.lp); if (D.ge) D.ge.ok = false; ask(D, false); if (!D.pen) { D.pen = true; if (!D.pp.hidden) press(D, true); } }
    const [x, y] = loc(D, ev), pen = [...D.P.values()].some((p) => p.t === 'pen'), draws = /^(pen|pencil|era|shape|las)$/.test(tool()); D.P.set(ev.pointerId, { t: ev.pointerType, x, y });
    if (ev.pointerType === 'touch') {
      if (pen) return; D.heldAt = pt(ev); gDown(D, ev, x, y, held); if (touches(D).length > 1) { if (D.live?.touch || D.op?.touch) cancel(); D.el.querySelector('.ydb').style.visibility = ''; D.pan = 'touch'; D.pin = null; return; }
      if (tool() === 'hand' || (draws && !finger(D))) { if (tool() !== 'hand') ask(D, true); D.pan = 'touch'; D.pin = null; return; }
    } else if (ev.pointerType === 'pen') { if (D.live?.touch || D.op?.touch) cancel(); D.pan = null; }
    if (tool() === 'hand' || ev.button === 1) { D.pan = ev.pointerId; dirty(); return; } if (ev.pointerType === 'mouse' && ev.button !== 0) return; if (D.live || D.op) return;
    if (ev.altKey && ev.pointerType !== 'touch' && D.set[tool()]?.c) { pickColor(pt(ev)); return; }
    const t = isEra(ev) ? 'era' : tool(), [wx, wy] = pt(ev), o = { pid: ev.pointerId, touch: ev.pointerType === 'touch', x: wx, y: wy, sx: ev.clientX, sy: ev.clientY, ids: [], from: {} };
    if (t === 'ptr') { const gp = gripAt(ev); if (gp && !ev.shiftKey) { D.op = { ...o, t: 'link', a: gp, b: null, x1: wx, y1: wy }; dirty(); return; } if (D.lk) { const c = card(wx, wy, ev); if (c && c !== D.lk) { tie(D.lk, c); dirty(); return; } D.lk = null; dirty(); } if (had && !at(wx, wy, tol(ev))) { pickSel([]); return; } grab(ev); return; } if (t === 'note' || t === 'text') { if (had) return; D.op = { ...o, t: 'tap', k: t }; if (o.touch) { D.pan = 'touch'; D.pin = null; } return; }
    if (t === 'frame') { D.op = { ...o, t, x1: wx, y1: wy }; return; } if (t === 'link') { D.op = { ...o, t, a: card(wx, wy, ev), b: null, x1: wx, y1: wy }; return; }
    if (t === 'era') { D.op = { ...o, t: 'era', del: new Set() }; rub(D.op, wx, wy); return; } if (t === 'las') { D.op = { ...o, t: 'las', P: [[wx, wy]] }; return; } begin(ev, t);
  };
  const move = (ev) => {
    if (!D.P.size) D.rect = cv.getBoundingClientRect(); const p = D.P.get(ev.pointerId), [x, y] = loc(D, ev); if (ev.pointerType === 'pen') D.penAt = performance.now(); if (ev.pointerType === 'touch') gMove(D, ev, x, y); if (ev.pointerType !== 'touch') { D.hov = [x, y]; aware(); if (!D.op && !D.P.size) { const h = tool() === 'ptr' ? gripAt(ev) : null; if (h !== D.gh) { D.gh = h; cv.style.cursor = h ? 'crosshair' : ''; dirty(); } } D.eraHov = isEra(ev); if (/^(pen|pencil|era)$/.test(tool()) || D.eraHov) dirty(); } else D.hov = null;
    if (!p) return; const px = p.x, py = p.y; p.x = x; p.y = y; const L = D.live, o = D.op;
    if (L && L.pid === ev.pointerId) {
      if (isShape(L.k.t)) { let [a, b] = pt(ev); if (ev.shiftKey) [a, b] = snap(L.k.t, L.x, L.y, a, b); const q = (m, n) => [m * 10, n * 10, 0, 0]; L.k.p = L.k.t === 'line' || L.k.t === 'arrow' ? [...q(L.x, L.y), ...q(a, b)] : [...q(L.x, L.y), ...q(a, L.y), ...q(a, b), ...q(L.x, b)]; dirty(); return; }
      let c = ev.getCoalescedEvents ? ev.getCoalescedEvents() : []; if (!c.length) c = [ev]; meter(D, ev, add(D, ev, c, L)); const n = L.k.p.length, f = ev.getPredictedEvents ? ev.getPredictedEvents().slice(0, 2) : []; L.more = []; for (const q of f.length ? f : [ev]) { const [a, b] = pt(q); L.more.push(Math.round(a * 10), Math.round(b * 10), L.k.p[n - 2], L.k.p[n - 1]); } dirty(); return;
    }
    if (o && o.pid === ev.pointerId) { drag(o, ev); if (o.t !== 'tap') return; }
    if (D.pan === ev.pointerId) { pan(x - px, y - py); return; }
    if (D.pan === 'touch' && p.t === 'touch') { const T = touches(D).slice(0, 2), m = T.length > 1 ? { x: (T[0].x + T[1].x) / 2, y: (T[0].y + T[1].y) / 2, d: Math.hypot(T[0].x - T[1].x, T[0].y - T[1].y), n: 2 } : { x: T[0].x, y: T[0].y, d: 0, n: 1 }, q = D.pin; D.pin = m; if (!q || q.n !== m.n) return; pan(m.x - q.x, m.y - q.y); if (q.d > 8 && m.d > 8) zoom(m.d / q.d, m.x, m.y); }
  };
  const up = (ev, no) => {
    if (D.show) { const a = D.shp; D.shp = null; if (!a || no) return; const dx = ev.clientX - a[0], r = cv.getBoundingClientRect(); if (Math.abs(dx) > 40) turn(dx < 0 ? 1 : -1); else turn(ev.clientX - r.left > r.width / 2 ? 1 : -1); return; }
    if (!D.P.has(ev.pointerId)) return; D.P.delete(ev.pointerId); const L = D.live, o = D.op; if (L && L.pid === ev.pointerId) { if (no) cancel(); else finish(L, ev); } if (o && o.pid === ev.pointerId) { if (no) { cancel(); D.el.querySelector('.ydb').style.visibility = ''; } else drop(o, ev); }
    if (D.pan === ev.pointerId) D.pan = null; if (D.pan === 'touch') { D.pin = null; if (!touches(D).length) D.pan = null; } if (ev.pointerType === 'touch') gUp(D, no, act); else if (ev.pointerType === 'pen') D.penAt = performance.now(); dirty();
  };
  on(cv, 'pointerdown', down); on(cv, 'pointermove', move); on(cv, 'pointerup', (e) => up(e, false)); on(cv, 'pointercancel', (e) => up(e, e.pointerType === 'touch')); on(cv, 'pointerleave', () => { D.hov = null; dirty(); });
  on(el, 'contextmenu', (e) => { if (!e.target.closest('textarea,input')) e.preventDefault(); }); for (const k of ['touchstart', 'touchmove']) on(cv, k, (e) => e.preventDefault(), { passive: false }); for (const k of ['gesturestart', 'gesturechange']) on(el, k, (e) => e.preventDefault(), { passive: false });
  on(D.box, 'wheel', (e) => { if (e.target.closest('.ydp,.ydkh')) return; e.preventDefault(); if (D.live || D.show) return; const r = cv.getBoundingClientRect(), u = e.deltaMode ? 30 : 1; if (e.ctrlKey || e.metaKey || !(e.shiftKey || (e.deltaX && !e.deltaMode))) zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * u)) * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top); else pan(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * u, -(e.shiftKey ? 0 : e.deltaY) * u); }, { passive: false });
  on(el, 'click', (e) => { const b = e.target.closest('[data-yd],[data-ydc]'); if (!b || b.disabled) return; if (b.dataset.yd !== 'close') D.nope = false; if (b.dataset.ydc) { D.set[D.set.tool].c = b.dataset.ydc; keep(); ui(); if (slim()) lineUi(D, false); return; } if (D.ta && b.dataset.yd !== 'undo') { endText(); if (b.dataset.yd === 'close') { act.close(); return; } } act[b.dataset.yd]?.(b.dataset.l); });
  on(el, 'input', (e) => { const t = e.target; if (t === D.ta || t === D.nm || t === D.fi) return; lineInput(D, t); keep(); dirty(); });
  on(D.fi, 'change', () => { if (D.fi.files.length) photos(D.fi.files, [(D.bw / 2 - D.v.x) / D.v.s, (D.bh / 2 - D.v.y) / D.v.s]); });
  on(el, 'dragover', (e) => { e.preventDefault(); e.stopPropagation(); }); on(el, 'drop', (e) => { e.preventDefault(); e.stopPropagation(); if (D.show || D.view || !e.dataTransfer.files.length) return; D.rect = cv.getBoundingClientRect(); endText(); photos(e.dataTransfer.files, pt(e)); });
  const inText = (e) => D.show || D.view || D.ta || e.target.matches?.('input,textarea');
  const cut = (e, no) => { if (inText(e)) return; const N = clip(); if (!N) return; e.preventDefault(); e.stopImmediatePropagation(); CLIP = N; e.clipboardData.setData(MIME, JSON.stringify({ v: 1, items: N })); e.clipboardData.setData('text/plain', Object.values(N).filter((i) => i.k === 'note' || i.k === 'text').map((i) => i.t).join('\n\n')); if (no) del(); };
  on(document, 'copy', (e) => cut(e, false), true); on(document, 'cut', (e) => cut(e, true), true);
  on(document, 'paste', (e) => {
    if (inText(e)) return; e.preventDefault(); e.stopImmediatePropagation(); const c = e.clipboardData, m = c.getData(MIME); if (m) { let d = null; try { d = okBoard(JSON.parse(m)); } catch { /* 使えない中身 */ } if (d) paste(d.items, mid()); return; } if (c.files.length) { photos(c.files, mid()); return; }
    const t = c.getData('text/plain').replace(/\r/g, '').trim().slice(0, 4000); if (!t) return; const [x, y] = mid(), h = Math.max(120, noteH(t, 240)); D.set.tool = 'ptr'; keep(); place({ k: 'note', t, x: Math.round(x - 120), y: Math.round(y - h / 2), w: 240, h, c: D.set.nc }, true);
  }, true);
  on(D.nm, 'change', () => { const n = D.nm.value.trim(); if (!n || n === D.name) { D.nm.value = D.name; return; } D.name = D.nm.value = n; write(D, { name: n }); const me = D; if (me.co) me.h.team.api(`p/${me.h.team.pj}/bd`, { op: 'set', id: me.id, name: n }).then(() => me.co?.rename(n)).catch(() => me.h.toast('名前を保存できませんでした')); });
  on(document, 'visibilitychange', () => { if (document.hidden) write(D); }); on(window, 'pagehide', () => { endText(); write(D); });
  on(window, 'keydown', (e) => {
    const quiet = e.isComposing || e.keyCode === 229;
    if (e.target === D.ta) { e.stopImmediatePropagation(); if (!quiet && (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey)))) { e.preventDefault(); endText(); } return; }
    if (e.target === D.nm) { e.stopImmediatePropagation(); if (!quiet && (e.key === 'Enter' || e.key === 'Escape')) { if (e.key === 'Escape') D.nm.value = D.name; D.nm.blur(); el.focus(); } return; }
    if (quiet) return; const k = e.key.toLowerCase(), m = e.ctrlKey || e.metaKey, S = D.sel.size > 0; if ((e.target.matches?.('input[type=range]') && /^(arrow|home|end|page)/.test(k)) || k === 'tab' || ((k === 'enter' || k === ' ') && e.target.closest?.('#ydw button,#ydw input'))) { e.stopImmediatePropagation(); return; }
    if (e.altKey || /^f\d/.test(k)) return; e.stopImmediatePropagation(); if (m && /^[cxv]$/.test(k)) return;
    if (D.show) { const a = { arrowright: 1, arrowdown: 1, ' ': 1, enter: 1, pagedown: 1, arrowleft: -1, arrowup: -1, pageup: -1, backspace: -1 }[k]; if (a) turn(a); else if (k === 'escape') stop(); if (!m) e.preventDefault(); return; } const n = e.shiftKey ? 10 : 1, thick = (d) => { const c = D.set[D.set.tool]; if (c && c.s) { c.s = Math.min(150, Math.max(1, c.s + d * Math.max(1, Math.round(c.s * 0.15)))); keep(); ui(); dirty(); } }; let f = null;
    if (m) f = k === 'z' ? (e.shiftKey ? act.redo : act.undo) : k === 'y' ? act.redo : k === '0' ? fit : k === 'a' ? () => { pick('ptr'); pickSel(order().map((e) => e[0])); } : k === 's' ? () => write(D) : k === '+' || k === '=' || k === ';' ? act.zi : k === '-' ? act.zo : k === 'o' || k === 'p' ? () => {} : k === 'd' ? dup : null;
    else if (e.shiftKey && k === 'enter') f = play; else if (e.shiftKey && k === 's') f = act.out; else if (e.shiftKey && (k === 'f' || k === 'u')) f = k === 'f' ? act.bare : () => { const K = ['line', 'arrow', 'rect', 'oval'], c = D.set.shape; if (tool() === 'shape') c.k = K[(K.indexOf(c.k) + 1) % 4]; pick('shape'); };
    else if (/^[1-5]$/.test(k)) f = () => { const c = D.set[D.set.tool]; if (c && c.c) { c.c = COL[k - 1]; keep(); ui(); dirty(); } else if (S) { const N = [...D.sel].every((id) => D.items[id]?.k === 'note'); if (N) { const v = Object.keys(NOTE)[k - 1]; if (v) restyle({ n: v }); } else restyle({ c: COL[k - 1] }); } };
    else if (k === ' ') f = () => { if (!D.hold && !D.live && !D.op) { D.hold = 'hand'; ui(); dirty(); } };
    else f = { v: act.ptr, h: act.hand, k: act.note, t: act.text, u: act.shape, p: act.pen, b: act.pen, n: act.pencil, e: act.era, q: act.las, g: act.img, l: act.link, f: act.frame, o: act.flow, m: act.cv, s: act.line, 0: fit, '?': act.keys, x: () => { const t = D.set.tool; if (t === 'era') pick(D.last || 'pen'); else { D.last = t; pick('era'); } }, i: () => { if (D.hov) pickColor([(D.hov[0] - D.v.x) / D.v.s, (D.hov[1] - D.v.y) / D.v.s]); },
      ']': () => (S ? stack(1) : thick(1)), '[': () => (S ? stack(-1) : thick(-1)), escape: () => (!D.exp.hidden ? (exShut(), el.focus({ preventScroll: true })) : D.cvs ? (cvShut(), el.focus({ preventScroll: true })) : !D.kh.hidden ? helpUi(D, false) : el.classList.contains('ydbr') ? act.bare() : S || D.lk || D.pasteBar ? (D.lk = D.pasteBar = null, pickSel([])) : !D.pp.hidden ? press(D, false) : !D.pn.hidden ? lineUi(D, false) : act.close()), ...(S ? { delete: del, backspace: del, enter: act.edit, arrowleft: () => nudge(-n, 0), arrowright: () => nudge(n, 0), arrowup: () => nudge(0, -n), arrowdown: () => nudge(0, n) } : {}) }[k];
    if (D.view && !(/^(0|\?|o|escape)$/.test(k) || (m && /^[-+=;s]$/.test(k)) || (e.shiftKey && /^(enter|f|s)$/.test(k)) || k === ' ')) f = null; if (f) { e.preventDefault(); if (!D.op && !D.live) f(); }
  }, true);
  on(window, 'keyup', (e) => { if (e.key === ' ' && D.hold) { D.hold = null; ui(); dirty(); } }, true); on(window, 'blur', () => { D.hold = null; ui(); });
}
