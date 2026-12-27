// @ts-nocheck
// ボードの画面（Scenario Writer に埋め込む。YSD.board として使う）
// - 上の帯・線の設定・筆圧・ジェスチャー・線の描き方は、絵コンテと同じ部品（../draw/kit.ts・ink.ts）を使う
// - 用紙に端がないので、見えている範囲とその周りだけを 1 枚の絵（base）に描いておき、動かすときはずらして足りない所だけを描く
import { FONT, XY, isShape, mk, paint, trail } from '../draw/ink';
import { COL, FINGER_ASK, LINE_BTN, LINE_PANEL, add, ask, btn, finger, gDown, gMove, gUp, helpUi, isEra, lineInput, lineSync, lineUi, loadSet, loc, meter, note, press, say, slim, sv, touches, I as IC } from '../draw/kit';
import { snap } from '../draw/geo';
import { penWidth, smooth } from '../draw/stroke';
import { MAXN, NOTE, apply, area, boxOf, ends, fitTo, hit, ink, inside, isLine, join, meet, shape, shapeP, wrap } from './model';
import * as store from './store';

export { store };
const CKEY = 'ysw.board.set', INK = '#26282b';
const DEF = { tool: 'pen', pen: { s: 4, o: 1, c: COL[0] }, pencil: { s: 5, o: 1, c: COL[0] }, era: { s: 24 }, fill: {}, shape: { s: 3, o: 1, c: COL[0], k: 'arrow' }, text: { s: 24, o: 1, c: COL[0] }, cc: '#2f9e58', k: 3, pr: true, fg: '', nc: 'y' };
IC.ptr = '<path d="M6 3.500l12.500 8.500-5.700 1.200L9.600 18.500z"/>'; IC.note = '<path d="M4 4h16v10l-6 6H4z"/><path d="M20 14h-6v6"/>'; IC.front = '<path d="M5 4h14M12 20V8M6.500 13.500L12 8l5.500 5.500"/>'; IC.rear = '<path d="M5 20h14M12 4v12M6.500 10.500L12 16l5.500-5.500"/>';
let D = null;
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
function pencilPic(i) {
  let v = pics.get(i.p); if (v) { pics.delete(i.p); pics.set(i.p, v); return v; }
  const r = Math.min(2, Math.sqrt(5e6 / (i.w0 * i.h0))), c = mk(i.w0 * r, i.h0 * r), g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); paint(g, { t: 'pencil', p: i.p, c: i.c, s: i.s, o: 1, g: i.g }, i.w0, i.h0);
  v = { c, k: i.c }; pics.set(i.p, v); picN += c.width * c.height; for (const [k, o] of pics) { if (picN < 24e6 || o === v) break; pics.delete(k); picN -= o.c.width * o.c.height; } return v;
}
function draw(g, i) {
  g.save(); g.translate(i.x, i.y);
  if (i.k === 'note') {
    g.fillStyle = (NOTE[i.c] || NOTE.y)[1]; g.fillRect(0, 0, i.w, i.h); if (i.c === 'w') { g.strokeStyle = '#b3b3b3'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, i.w - 1, i.h - 1); }
    g.fillStyle = INK; g.textBaseline = 'middle'; noteL(i).forEach((l, n) => { g.font = `${l.b ? 600 : 400} ${FS}px ${FONT}`; g.fillText(l.t, PAD, PAD + NL * (n + 0.5)); });
  } else if (i.k === 'text') { g.globalAlpha = i.o; g.fillStyle = i.c; g.font = `${i.s}px ${FONT}`; g.textBaseline = 'middle'; i.t.split('\n').forEach((t, n) => g.fillText(t, 0, i.s * 1.35 * (n + 0.5))); }
  else if (i.k === 'shape') paint(g, { t: i.t, p: shapeP(i), c: i.c, s: i.s, o: i.o }, Infinity, Infinity);
  else if (i.k === 'ink') {
    g.scale(i.w / i.w0, i.h / i.h0); g.globalAlpha = i.o;
    if (i.t === 'pen') { let p = lay.get(i.p); if (!p) { p = new Path2D(); trail(p, smooth(i.p, 1.5, 10), (z) => penWidth(i.s, z[2])); lay.set(i.p, p); } g.fillStyle = i.c; g.fill(p); }
    else { let v = pencilPic(i); if (v.k !== i.c) { pics.delete(i.p); picN -= v.c.width * v.c.height; v = pencilPic(i); } g.imageSmoothingQuality = 'high'; g.drawImage(v.c, 0, 0, i.w0, i.h0); }
  }
  g.restore();
}
const order = () => D.ord || (D.ord = Object.entries(D.items).sort((a, b) => a[1].z - b[1].z || (a[0] < b[0] ? -1 : 1)));
const world = (B, a, b, c, d) => [(a - B.x) / B.s, (b - B.y) / B.s, (c - B.x) / B.s, (d - B.y) / B.s];
/** base の一部（px の四角）を描き直す */
function redo(B, a, b, c, d) {
  a = Math.max(0, Math.floor(a)); b = Math.max(0, Math.floor(b)); c = Math.min(B.cv.width, Math.ceil(c)); d = Math.min(B.cv.height, Math.ceil(d)); if (c <= a || d <= b) return;
  const g = B.g, k = D.k, R = world(B, a / k, b / k, c / k, d / k); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.rect(a, b, c - a, d - b); g.clip(); g.clearRect(a, b, c - a, d - b); g.setTransform(k * B.s, 0, 0, k * B.s, k * B.x, k * B.y);
  for (const [id, i] of order()) if (!D.hide.has(id) && meet(area(i), R)) draw(g, i); g.restore();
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
function damage(L) { const B = D.base, k = D.k; if (B && L.length) for (const a of L.length > 6 ? [join(L)] : L) redo(B, (a[0] * B.s + B.x) * k - 2, (a[1] * B.s + B.y) * k - 2, (a[2] * B.s + B.x) * k + 2, (a[3] * B.s + B.y) * k + 2); dirty(); }
function hideSet(ids) { const n = new Set(ids), L = []; for (const id of new Set([...D.hide, ...n])) if (D.hide.has(id) !== n.has(id) && D.items[id]) L.push(area(D.items[id])); D.hide = n; damage(L); }
function dirty() { if (!D) return; if (D.ta) fitText(); if (!D.raf) D.raf = requestAnimationFrame(frame); }
function frame() {
  D.raf = 0; const g = D.g, k = D.k, v = D.v; if (!D.items) return; let B = D.base;
  const out = () => { const x = v.x - B.x, y = v.y - B.y; return x > 0 || y > 0 || x + B.cv.width / k < D.bw || y + B.cv.height / k < D.bh; };
  if (!B || (B.s === v.s && out())) { rebase(); B = D.base; } else if (B.s !== v.s && !D.rt) D.rt = setTimeout(() => { if (!D) return; D.rt = 0; if (D.zt && performance.now() - D.zt < 80) { dirty(); return; } rebase(); dirty(); }, 90);
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, D.cv.width, D.cv.height);
  let q = 28; while (q * v.s < 18) q *= 2; while (q * v.s > 60) q /= 2; const d = q * v.s; g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = '#dcdcdc'; for (let y = ((v.y % d) + d) % d; y < D.bh; y += d) for (let x = ((v.x % d) + d) % d; x < D.bw; x += d) g.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
  const z = v.s / B.s; g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingQuality = 'high'; const X = (v.x - B.x * z) * k, Y = (v.y - B.y * z) * k; if (z === 1) g.drawImage(B.cv, Math.round(X), Math.round(Y)); else g.drawImage(B.cv, X, Y, B.cv.width * z, B.cv.height * z);
  g.setTransform(k * v.s, 0, 0, k * v.s, k * v.x, k * v.y);
  const o = D.op, L = D.live, mv = o && o.now; if (mv) for (const [id, i] of order()) if (mv[id]) draw(g, mv[id]);
  if (L && L.k.t !== 'era' && L.k.p.length) paint(g, { ...L.k, p: L.more ? L.k.p.concat(L.more) : L.k.p }, Infinity, Infinity);
  g.setTransform(k, 0, 0, k, 0, 0); const scr = (a) => [a[0] * v.s + v.x, a[1] * v.s + v.y];
  if (o && o.t === 'mar') box(g, scr([Math.min(o.x, o.x1), Math.min(o.y, o.y1)]), scr([Math.max(o.x, o.x1), Math.max(o.y, o.y1)]), true); if (o && o.t === 'las') { const P = o.P.map(scr); for (const [c, w] of [['#fff', 3], [INK, 1.2]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke(); } }
  if (D.sel.size && !D.ta) { const S = picked(); if (S.length) { const b = boxOf(S), l = S.length === 1 && isLine(S[0]); if (!l) { if (S.length > 1 && S.length < 200) for (const i of S) box(g, scr([i.x, i.y]), scr([i.x + i.w, i.y + i.h])); box(g, scr([b[0], b[1]]), scr([b[2], b[3]])); } for (const p of knobs(S).map(scr)) { g.fillStyle = '#fff'; g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.rect(p[0] - 5, p[1] - 5, 10, 10); g.fill(); g.stroke(); } } }
  if (D.hov && !D.pan && /^(pen|pencil|era)$/.test(D.eraHov ? 'era' : tool())) { const r = Math.max(1.5, D.set[D.eraHov ? 'era' : tool()].s / 2 * v.s); for (const [c, w] of [['#fff', 2.5], [INK, 1]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(D.hov[0], D.hov[1], r, 0, 6.2832); g.stroke(); } }
  D.el.querySelector('.ydz span').textContent = Math.round(v.s * 100) + '%';
}
function box(g, a, b, f) { const x = a[0], y = a[1], w = b[0] - x, h = b[1] - y; if (f) { g.fillStyle = 'rgba(38,40,43,.06)'; g.fillRect(x, y, w, h); } for (const [c, l] of [['#fff', 3], [INK, 1.2]]) { g.strokeStyle = c; g.lineWidth = l; g.strokeRect(x, y, w, h); } }
/** 一覧に出す小さな絵 */
function thumb() {
  const L = order().map((x) => x[1]); if (!L.length) return ''; const c = mk(480, 270), g = c.getContext('2d'), B = join(L.map(area)), s = Math.min(1, 456 / (B[2] - B[0]), 246 / (B[3] - B[1])); g.fillStyle = '#fff'; g.fillRect(0, 0, 480, 270);
  g.setTransform(s, 0, 0, s, 240 - (B[0] + B[2]) / 2 * s, 135 - (B[1] + B[3]) / 2 * s); L.forEach((i) => draw(g, i)); return c.toDataURL('image/jpeg', 0.82);
}

/* ---------- 開く・保存・元に戻す ---------- */
/** h：toast(文) / closed() 閉じたあと */
export async function open(h, id) {
  if (D) return; D = { h, id, set: loadSet(CKEY, DEF), v: { s: 1, x: 0, y: 0 }, P: new Map(), sel: new Set(), hide: new Set(), H: [], hi: 0, wait: true }; const me = D; let meta, doc;
  if (navigator.locks) { const ok = await new Promise((r) => { navigator.locks.request('ysw-board-' + id, { ifAvailable: true }, (l) => { if (!l) { r(false); return null; } r(true); return new Promise((f) => { me.free = f; }); }).catch(() => r(true)); }); if (!ok) { D = null; h.toast('このボードは、ほかのタブで開いています'); return; } }
  try { meta = await store.get(id); doc = await store.read(id); } catch { /* 下で知らせる */ }
  if (!meta || !doc) { me.free?.(); D = null; h.toast('ボードを読み込めませんでした'); h.closed(); return; }
  const el = document.createElement('div'); el.id = 'ydw'; el.className = 'ydbo'; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'ボード'); D.el = el;
  const tb = document.querySelector('#mtb,.mtb,.mtb-bar'); if (tb) { const r = tb.getBoundingClientRect(); if (r.top <= 0 && r.height && r.height < 60) el.style.top = r.bottom + 'px'; }
  el.innerHTML = `<div class="ydt"><span class="ydtl">${btn('close', 'back', 'ボードの一覧に戻る')}<i class="yds"></i>${btn('undo', 'un', '元に戻す（Ctrl+Z）')}${btn('redo', 're', 'やり直す（Ctrl+Y）')}<i class="yds"></i>${LINE_BTN}</span><span class="ydn"><input type="text" class="ydbn" maxlength="60" aria-label="ボードの名前" title="ボードの名前"></span><span class="ydtr"></span></div>
<div class="ydl">${btn('ptr', 'ptr', '選択して移動（V）')}${btn('hand', 'hand', '用紙を移動（H・スペース）')}<i></i>${btn('note', 'note', '付箋（K）')}${btn('text', 'text', '文字（T）')}${btn('shape', 'shape', '図形（U）')}<i></i>${btn('pen', 'pen', 'ペン（P）')}${btn('pencil', 'pencil', '鉛筆（N）')}${btn('era', 'era', '消しゴム（E）')}${btn('las', 'sel', '囲んで選択（Q）')}</div>
<div class="ydm"><canvas></canvas><button type="button" class="b ydbx" data-yd="bare" hidden>メニューを表示</button><span class="ydst" role="status"></span>${FINGER_ASK}<div class="ydb" hidden></div><div class="ydkh" role="dialog" aria-label="操作の一覧" hidden></div><div class="ydz">${btn('keys', 'help', '操作の一覧（?）', ' aria-expanded="false"')}${btn('zo', 'minus', '縮小')}<span></span>${btn('zi', 'plus', '拡大')}${btn('fit', 'fit', '全体を表示（0）')}</div><div class="ydp" hidden></div>${LINE_PANEL}</div>`;
  document.body.appendChild(el); document.activeElement?.blur?.();
  D.cv = el.querySelector('canvas'); D.g = D.cv.getContext('2d'); D.box = el.querySelector('.ydm'); D.st = el.querySelector('.ydst'); D.pp = el.querySelector('.ydp'); D.kh = el.querySelector('.ydkh'); D.pn = el.querySelector('.ydpn'); D.nm = el.querySelector('.ydbn');
  D.items = { ...doc.items }; D.name = D.nm.value = meta.name; if (!/^(note|text|shape|pen|pencil|ptr)$/.test(D.set.tool)) D.set.tool = 'pen'; D.wait = false;
  bind(); D.ro = new ResizeObserver(size); D.ro.observe(D.box); size(); fit(); ui(); el.focus({ preventScroll: true });
}
const put = (P) => { const L = P.flatMap(([, a, b]) => [a, b]).filter(Boolean).map(area); D.ord = null; for (const [id, , b] of P) if (!b) D.sel.delete(id); damage(L); D.chg = true; ui(); save(); };
/** ch：ID → 新しい中身（削除は null）。自分の操作だけを記録し、元に戻せるようにする */
function change(ch) {
  const P = Object.entries(ch).map(([id, b]) => [id, D.items[id] || null, b]).filter(([, a, b]) => a !== b); if (!P.length) return;
  apply(D.items, P); D.H.length = D.hi; D.H.push(P); if (D.H.length > 300) D.H.shift(); D.hi = D.H.length; put(P);
}
function step(d) { const P = D.H[d < 0 ? D.hi - 1 : D.hi]; if (!P || D.op || D.live) return; D.hi += d; apply(D.items, P, d < 0); put(P); }
/** 0.4 秒に 1 回、まとめて保存する */
function save() { if (!D.sv) { const me = D; D.sv = setTimeout(() => { me.sv = 0; write(me); }, 400); } }
function write(me, o = {}) {
  if (!me.chg && !Object.keys(o).length) return me.job || Promise.resolve(true); const doc = me.chg ? { v: 1, items: { ...me.items } } : null; me.chg = false; clearTimeout(me.sv); me.sv = 0;
  return me.job = (me.job || Promise.resolve()).then(() => store.save(me.id, { ...o, ...(doc ? { n: Object.keys(doc.items).length } : {}) }, doc)).then((ok) => { if (!ok) throw new Error('NONE'); me.edit = me.edit || !!doc; if (D === me && me.st.classList.contains('bad')) say(me, ''); return true; })
    .catch((e) => { if (doc) me.chg = true; if (D === me) say(me, String(e.message) === 'NONE' ? 'このボードは削除されているため、保存できませんでした' : '変更を保存できませんでした。ブラウザの空き容量を確認してください', true); return false; });
}
export async function close(force) {
  const me = D; if (!me || me.closing || me.wait) return; me.closing = true; endText(); cancel(); me.nm.blur(); const chg = me.chg || me.edit; let t = null; if (chg) try { t = thumb(); } catch { /* 小さな絵がなくても閉じる */ }
  const ok = await write(me, t === null ? {} : { thumb: t }); if (!ok && !force) { me.closing = false; me.h.toast('保存できていない変更があります。もう一度閉じると、変更を残さずに閉じます'); me.nope = true; return; }
  me.free?.(); me.ro.disconnect(); cancelAnimationFrame(me.raf); clearTimeout(me.rt); clearTimeout(me.sv); clearTimeout(me.sayT); me.off.forEach((f) => f()); me.el.remove(); D = null; pics.clear(); picN = 0; me.h.closed();
}

/* ---------- 選ぶ・置く ---------- */
const now = (id) => D.op?.now?.[id] || D.items[id], picked = () => [...D.sel].map(now).filter(Boolean), top = () => { const L = order(); return L.length ? L[L.length - 1][1].z + 1 : 1; };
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
  if (keep || S.some(([, i]) => i.k !== 'note' && i.k !== 'shape')) sx = sy = Math.max(sx, sy);
  if (one && one.k === 'note') { sx = Math.max(sx, 60 / w); sy = Math.max(sy, noteH(one.t, w * sx) / h); }
  const nw = w * sx, nh = h * sy, B = [l ? fx - nw : fx, u ? fy - nh : fy, l ? fx : fx + nw, u ? fy : fy + nh]; for (const [id, i] of S) { out[id] = fitTo(i, A, B); if (i.k === 'note' && !one) out[id].h = Math.max(out[id].h, noteH(i.t, out[id].w)); } return out;
}
const restyle = (o) => { const ch = {}; for (const id of D.sel) { const i = D.items[id]; if (!i) continue; if (o.n ? i.k === 'note' : i.k !== 'note') ch[id] = { ...i, c: o.n || o.c }; } change(ch); if (o.n) { D.set.nc = o.n; keep(); } ui(); };
const del = () => { if (D.sel.size) change(Object.fromEntries([...D.sel].map((id) => [id, null]))); };
function dup() { const S = [...D.sel].filter((id) => D.items[id]).sort((a, b) => D.items[a].z - D.items[b].z); if (!S.length || !room(S.length)) return; let z = top(); const ch = {}; for (const id of S) { const i = D.items[id]; ch[newId() + z.toString(36).replace(/\W/g, '')] = { ...i, x: i.x + 24, y: i.y + 24, z: z++ }; } D.sel = new Set(Object.keys(ch)); change(ch); }
function stack(d) { const S = [...D.sel].filter((id) => D.items[id]).sort((a, b) => D.items[a].z - D.items[b].z); if (!S.length) return; let z = d > 0 ? top() : order()[0][1].z - S.length; change(Object.fromEntries(S.map((id) => [id, { ...D.items[id], z: z++ }]))); }
const nudge = (x, y) => change(Object.fromEntries([...D.sel].filter((id) => D.items[id]).map((id) => [id, { ...D.items[id], x: D.items[id].x + x, y: D.items[id].y + y }])));

/* ---------- 文を書く ---------- */
function edit(id, fresh) { const i = D.items[id] || fresh; if (!i || !/^(note|text)$/.test(i.k)) return; endText(); const t = D.ta = document.createElement('textarea'); t.className = 'ydtx' + (i.k === 'note' ? ' ydnt' : ''); t.setAttribute('aria-label', i.k === 'note' ? '付箋の文' : '文字'); t.value = i.t; D.tk = { id, i, fresh: !!fresh }; D.box.insertBefore(t, D.box.children[1]); t.addEventListener('input', () => { fitText(); }); if (!fresh) hideSet([id]); fitText(); ui(); dirty(); t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); }
function fitText() {
  const t = D.ta, { i } = D.tk, v = D.v, n = i.k === 'note', s = n ? FS : i.s, b = n ? [i.w, Math.max(i.h, noteH(t.value, i.w))] : textBox(t.value, s);
  Object.assign(t.style, { left: i.x * v.s + v.x + 'px', top: i.y * v.s + v.y + 'px', width: b[0] + (n ? 0 : s) + 'px', height: b[1] + 'px', transform: `scale(${v.s})`, font: `${s}px/${n ? NL + 'px' : 1.35} ${FONT}`, color: n ? INK : i.c, background: n ? (NOTE[i.c] || NOTE.y)[1] : 'none' });
}
/** 書き終える。no：変えずにやめる */
function endText(no) {
  const t = D && D.ta; if (!t) return false; const { id, i, fresh } = D.tk, x = t.value.replace(/\s+$/, ''); D.ta = D.tk = null; t.remove(); if (!fresh) hideSet([]);
  const n = i.k === 'note', b = n ? [i.w, Math.max(i.h, noteH(x, i.w))] : textBox(x, i.s), v = { ...i, t: x, w: b[0], h: b[1] };
  if (fresh) { if ((x && !no) || (n && !no)) { if (room()) { D.sel = new Set(n ? [id] : []); change({ [id]: { ...v, z: top() } }); } } } else if (!no && (x !== i.t)) change({ [id]: !x && !n ? null : v });
  ui(); dirty(); D.el.focus({ preventScroll: true }); return true;
}

/* ---------- 表示 ---------- */
function size() { if (!D) return; const r = D.box.getBoundingClientRect(), k = Math.min(3, devicePixelRatio || 1), w = D.bw; D.k = k; D.cv.width = Math.max(1, Math.round(r.width * k)); D.cv.height = Math.max(1, Math.round(r.height * k)); D.bw = r.width; D.bh = r.height; if (w && Math.abs(w - r.width) > 1) D.v.x += (r.width - w) / 2; D.base = D.spare = null; dirty(); }
function fit() { const L = Object.values(D.items); if (!L.length) D.v = { s: 1, x: Math.round(D.bw / 2), y: Math.round(D.bh / 2) }; else { const b = join(L.map(area)), p = 40, s = Math.min(1, Math.max(0.05, Math.min((D.bw - p * 2) / (b[2] - b[0]), (D.bh - p * 2) / (b[3] - b[1])))); D.v = { s, x: (D.bw - (b[0] + b[2]) * s) / 2, y: (D.bh - (b[1] + b[3]) * s) / 2 }; } dirty(); }
function zoom(k, x = D.bw / 2, y = D.bh / 2) { let s = Math.min(8, Math.max(0.05, D.v.s * k)); const r = s / D.v.s; D.v = { s, x: x - (x - D.v.x) * r, y: y - (y - D.v.y) * r }; D.zt = performance.now(); dirty(); }
const pan = (x, y) => { D.v.x += x; D.v.y += y; dirty(); };
const tool = () => D.hold || D.set.tool, TOOLS = ['ptr', 'hand', 'note', 'text', 'shape', 'pen', 'pencil', 'era', 'las'];
const keep = () => { try { localStorage.setItem(CKEY, JSON.stringify(D.set)); } catch { /* 設定は残せなくても使える */ } };
function pick(t) { endText(); if (t !== 'ptr' && t !== 'hand') D.sel = new Set(); D.set.tool = t; keep(); ui(); dirty(); }
function ui() {
  const s = D.set, t = s.tool, q = (x) => D.el.querySelector(x); D.el.dataset.tool = tool(); TOOLS.forEach((k) => q(`[data-yd=${k}]`).setAttribute('aria-pressed', t === k)); lineSync(D);
  q('[data-yd=undo]').disabled = !D.ta && D.hi <= 0; q('[data-yd=redo]').disabled = !!D.ta || D.hi >= D.H.length;
  const S = D.ta ? [] : [...D.sel].map((id) => D.items[id]).filter(Boolean), n = S.filter((i) => i.k === 'note').length, sw = (a, c, x, on) => `<button type="button" class="ydcs" data-yd="${a}" data-l="${c}" style="background:${x[1]}" title="${x[0]}" aria-label="色：${x[0]}" aria-pressed="${on}"></button>`, all = (c) => S.every((i) => i.c === c), b = q('.ydb');
  const html = S.length ? (n === S.length ? Object.entries(NOTE).map(([k, x]) => sw('nc', k, x, all(k))).join('') + '<i class="yds"></i>' : !n ? COL.map((c, k) => sw('ic', c, [['黒', 'グレー', '薄いグレー', '赤', '青'][k], c], all(c))).join('') + '<i class="yds"></i>' : '') + (S.length === 1 && /note|text/.test(S[0].k) ? btn('edit', 'pen', '文を編集（Enter）') : '') + btn('dup', 'dup', '複製（Ctrl+D）') + btn('front', 'front', '最前面へ（]）') + btn('rear', 'rear', '最背面へ（[）') + btn('del', 'clr', '削除（Delete）')
    : t === 'shape' ? [['line', '直線'], ['arrow', '矢印'], ['rect', '四角'], ['oval', '円']].map(([k, x]) => btn('k-' + k, k, x, ` aria-pressed="${s.shape.k === k}"`)).join('') : t === 'note' ? Object.entries(NOTE).map(([k, x]) => sw('nc', k, x, s.nc === k)).join('') : '';
  if (b.dataset.h !== html) { b.dataset.h = html; b.innerHTML = html; } b.hidden = !html;
}
const KEYS = [['指のジェスチャー', [['2 本指でタップ', '元に戻す'], ['3 本指でタップ', 'やり直す'], ['4 本指でタップ', 'メニューを隠す・表示'], ['2 本指で動かす', '移動・拡大・縮小'], ['1 本指で長押し（ペン・鉛筆）', '色を取得'], ['付箋・文字を 2 回タップ', '文を編集']]],
  ['道具', [['V ・ H', '選択・用紙を移動'], ['スペース（押している間）', '用紙を移動'], ['K ・ T ・ U', '付箋・文字・図形'], ['Shift+U', '図形の種類を切り替え'], ['P ・ N ・ E', 'ペン・鉛筆・消しゴム'], ['X', '消しゴムと前の道具を切り替え'], ['Q', '囲んで選択'], ['S', '色・太さ・濃さ'], ['1〜5', '色を選ぶ'], ['I ・ Alt+クリック', '色を取得']]],
  ['編集', [['Ctrl+Z', '元に戻す'], ['Ctrl+Y ・ Ctrl+Shift+Z', 'やり直す'], ['Ctrl+A', 'すべて選択'], ['Shift+クリック', '選択に追加・解除'], ['Ctrl+D', '複製'], ['Delete', '削除'], ['矢印キー', '選んだものを移動'], ['] ・ [', '最前面・最背面へ（選んでいるとき）'], ['[ ・ ]', '太さ（ペンなど）'], ['Enter', '文を編集']]],
  ['表示', [['Ctrl++ ・ Ctrl+-', '拡大・縮小'], ['0', '全体を表示'], ['Shift+F', 'メニューを隠す・表示'], ['?', '操作の一覧'], ['Esc', '選択を解除・閉じる']]]];

/* ---------- 入力 ---------- */
function pickColor([x, y]) {
  const c = D.set[D.set.tool]; if (!c || !c.c) return; const g = mk(1, 1).getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1, 1); g.translate(-x, -y); for (const [, i] of order()) if (meet(area(i), [x, y, x + 1, y + 1])) draw(g, i);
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
  const [x, y] = pt(ev), S = [...D.sel].filter((id) => D.items[id]), r = (ev.pointerType === 'mouse' ? 9 : 20) / D.v.s, base = { pid: ev.pointerId, touch: ev.pointerType === 'touch', x, y, sx: ev.clientX, sy: ev.clientY, from: {} };
  if (S.length) { const K = knobs(S.map((id) => D.items[id])).map((z) => Math.hypot(z[0] - x, z[1] - y)), i = K.indexOf(Math.min(...K)); if (K[i] < r && !ev.shiftKey) { D.op = { ...base, t: 'size', i, ids: S, box: boxOf(S.map((id) => D.items[id])) }; return; } }
  const id = at(x, y, tol(ev)), b = S.length > 0 && boxOf(S.map((k) => D.items[k])), inb = b && !(S.length === 1 && isLine(D.items[S[0]])) && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
  if (ev.shiftKey) { if (id) { const n = new Set(D.sel); if (n.has(id)) n.delete(id); else n.add(id); pickSel(n); return; } } else if (id && D.sel.has(id) || inb) { D.op = { ...base, t: 'move', ids: S, hit: id }; return; } else if (id) { pickSel([id]); D.op = { ...base, t: 'move', ids: [id], hit: id }; return; }
  if (ev.pointerType === 'touch') { D.op = { ...base, t: 'tap', none: true }; D.pan = 'touch'; D.pin = null; return; } D.op = { ...base, t: 'mar', x1: x, y1: y, was: ev.shiftKey ? [...D.sel] : [] }; if (!ev.shiftKey) pickSel([]);
}
function drag(o, ev) {
  const [x, y] = pt(ev);
  if (o.t === 'mar') { o.x1 = x; o.y1 = y; const b = [Math.min(o.x, x), Math.min(o.y, y), Math.max(o.x, x), Math.max(o.y, y)]; D.sel = new Set([...o.was, ...order().filter(([, i]) => meet([i.x, i.y, i.x + Math.max(1, i.w), i.y + Math.max(1, i.h)], b)).map((e) => e[0])]); dirty(); return; }
  if (o.t === 'las') { const z = o.P[o.P.length - 1]; if (Math.hypot(x - z[0], y - z[1]) * D.v.s > 3) o.P.push([x, y]); dirty(); return; } if (o.t === 'era') { rub(o, x, y); return; }
  if (!o.on) { if (Math.hypot(ev.clientX - o.sx, ev.clientY - o.sy) < (ev.pointerType === 'mouse' ? 3 : 9)) return; o.on = true; if (o.t === 'tap') return; for (const id of o.ids) if (D.items[id]) o.from[id] = D.items[id]; hideSet(o.ids); D.el.querySelector('.ydb').style.visibility = 'hidden'; }
  if (o.t === 'move') { let dx = x - o.x, dy = y - o.y; if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } dx = Math.round(dx * 10) / 10; dy = Math.round(dy * 10) / 10; o.now = Object.fromEntries(Object.entries(o.from).map(([id, i]) => [id, { ...i, x: i.x + dx, y: i.y + dy }])); if (!o.keepLay) for (const id in o.now) { const l = lay.get(o.from[id]); if (l) lay.set(o.now[id], l); } } else if (o.t === 'size') o.now = resize(o, x, y, ev.shiftKey);
  dirty();
}
function drop(o, ev) {
  const N = o.now, [x, y] = pt(ev); D.op = null; D.el.querySelector('.ydb').style.visibility = '';
  if (o.t === 'era') { const L = [...o.del]; D.hide = new Set(); if (L.length) change(Object.fromEntries(L.map((id) => [id, null]))); return; }
  if (o.t === 'las') { const L = o.P.length > 2 ? order().filter(([, i]) => inside(o.P, i.x + i.w / 2, i.y + i.h / 2)).map((e) => e[0]) : []; if (L.length) { D.set.tool = 'ptr'; pickSel(L); } else note(D, '囲んだ所に、選べるものがありません'); return; }
  if (o.t === 'mar') { ui(); return; }
  if (N) { D.hide = new Set(); change(N); for (const id in N) if (D.items[id] !== N[id]) damage([area(D.items[id])]); return; }
  if (D.hide.size) hideSet([]); if (o.on) return;
  if (o.t === 'tap') { if (o.none) { pickSel([]); return; } const s = D.set, id = newId(); if (o.k === 'note') { s.tool = 'ptr'; edit(id, { k: 'note', t: '', x: Math.round(x - 100), y: Math.round(y - 60), w: 200, h: 120, c: s.nc }); } else { s.tool = 'ptr'; edit(id, { k: 'text', t: '', x: Math.round(x), y: Math.round(y - s.text.s * 0.7), w: 0, h: 0, c: s.text.c, s: s.text.s, o: s.text.o }); } return; }
  if (o.t === 'move') { const id = at(x, y, tol(ev)), t = performance.now(); if (id && D.tapd && D.tapd.id === id && t - D.tapd.t < 400 && /note|text/.test(D.items[id].k)) { D.tapd = null; pickSel([id]); edit(id); return; } D.tapd = { id, t }; if (o.ids.length > 1) pickSel(id ? [id] : []); else if (!id) pickSel([]); }
}
function bind() {
  const cv = D.cv, el = D.el, off = D.off = [], on = (t, k, f, o) => { t.addEventListener(k, f, o); off.push(() => t.removeEventListener(k, f, o)); };
  const act = {
    close: () => close(D.nope), dirty, canUndo: () => !!D.ta || D.hi > 0, canRedo: () => !D.ta && D.hi < D.H.length, undo: () => { if (D.ta) endText(true); else step(-1); }, redo: () => { if (!D.ta) step(1); }, line: () => { if (D.set[D.set.tool]?.s) lineUi(D); }, press: () => press(D), finger: () => { D.set.fg = 'on'; keep(); ask(D, false); if (!D.pp.hidden) press(D, true); },
    keys: () => helpUi(D, D.kh.hidden, KEYS), bare: () => { const v = el.classList.toggle('ydbr'); el.querySelector('[data-yd=bare]').hidden = !v; if (v) { press(D, false); D.kh.hidden = true; } }, zi: () => zoom(1.25), zo: () => zoom(0.8), fit,
    nc: (c) => { if (D.sel.size) restyle({ n: c }); else { D.set.nc = c; keep(); ui(); } }, ic: (c) => restyle({ c }), edit: () => { const id = [...D.sel][0]; if (D.sel.size === 1) edit(id); }, dup, del, front: () => stack(1), rear: () => stack(-1),
  };
  for (const k of TOOLS) act[k] = () => pick(k); for (const k of ['line', 'arrow', 'rect', 'oval']) act['k-' + k] = () => { D.set.shape.k = k; keep(); ui(); };
  const held = () => { cancel(); pickColor(D.heldAt); };
  const down = (ev) => {
    if (D.closing) return; ev.preventDefault(); D.nope = false; D.rect = cv.getBoundingClientRect(); try { cv.setPointerCapture(ev.pointerId); } catch { /* 取り込めなくても描ける */ }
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
    if (t === 'ptr') { if (had && !at(wx, wy, tol(ev))) { pickSel([]); return; } grab(ev); return; } if (t === 'note' || t === 'text') { if (had) return; D.op = { ...o, t: 'tap', k: t }; if (o.touch) { D.pan = 'touch'; D.pin = null; } return; }
    if (t === 'era') { D.op = { ...o, t: 'era', del: new Set() }; rub(D.op, wx, wy); return; } if (t === 'las') { D.op = { ...o, t: 'las', P: [[wx, wy]] }; return; } begin(ev, t);
  };
  const move = (ev) => {
    if (!D.P.size) D.rect = cv.getBoundingClientRect(); const p = D.P.get(ev.pointerId), [x, y] = loc(D, ev); if (ev.pointerType === 'pen') D.penAt = performance.now(); if (ev.pointerType === 'touch') gMove(D, ev, x, y); if (ev.pointerType !== 'touch') { D.hov = [x, y]; D.eraHov = isEra(ev); if (/^(pen|pencil|era)$/.test(tool()) || D.eraHov) dirty(); } else D.hov = null;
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
    if (!D.P.has(ev.pointerId)) return; D.P.delete(ev.pointerId); const L = D.live, o = D.op; if (L && L.pid === ev.pointerId) { if (no) cancel(); else finish(L, ev); } if (o && o.pid === ev.pointerId) { if (no) { cancel(); D.el.querySelector('.ydb').style.visibility = ''; } else drop(o, ev); }
    if (D.pan === ev.pointerId) D.pan = null; if (D.pan === 'touch') { D.pin = null; if (!touches(D).length) D.pan = null; } if (ev.pointerType === 'touch') gUp(D, no, act); else if (ev.pointerType === 'pen') D.penAt = performance.now(); dirty();
  };
  on(cv, 'pointerdown', down); on(cv, 'pointermove', move); on(cv, 'pointerup', (e) => up(e, false)); on(cv, 'pointercancel', (e) => up(e, e.pointerType === 'touch')); on(cv, 'pointerleave', () => { D.hov = null; dirty(); });
  on(el, 'contextmenu', (e) => { if (!e.target.closest('textarea,input')) e.preventDefault(); }); for (const k of ['touchstart', 'touchmove']) on(cv, k, (e) => e.preventDefault(), { passive: false }); for (const k of ['gesturestart', 'gesturechange']) on(el, k, (e) => e.preventDefault(), { passive: false });
  on(D.box, 'wheel', (e) => { if (e.target.closest('.ydp,.ydkh')) return; e.preventDefault(); if (D.live) return; const r = cv.getBoundingClientRect(), u = e.deltaMode ? 30 : 1; if (e.ctrlKey || e.metaKey || !(e.shiftKey || (e.deltaX && !e.deltaMode))) zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * u)) * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top); else pan(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * u, -(e.shiftKey ? 0 : e.deltaY) * u); }, { passive: false });
  on(el, 'click', (e) => { const b = e.target.closest('[data-yd],[data-ydc]'); if (!b || b.disabled) return; if (b.dataset.yd !== 'close') D.nope = false; if (b.dataset.ydc) { D.set[D.set.tool].c = b.dataset.ydc; keep(); ui(); if (slim()) lineUi(D, false); return; } if (D.ta && b.dataset.yd !== 'undo') { endText(); if (b.dataset.yd === 'close') { act.close(); return; } } act[b.dataset.yd]?.(b.dataset.l); });
  on(el, 'input', (e) => { const t = e.target; if (t === D.ta || t === D.nm) return; lineInput(D, t); keep(); dirty(); });
  on(D.nm, 'change', () => { const n = D.nm.value.trim(); if (!n || n === D.name) { D.nm.value = D.name; return; } D.name = D.nm.value = n; write(D, { name: n }); });
  on(document, 'visibilitychange', () => { if (document.hidden) write(D); }); on(window, 'pagehide', () => { endText(); write(D); });
  on(window, 'keydown', (e) => {
    const quiet = e.isComposing || e.keyCode === 229;
    if (e.target === D.ta) { e.stopImmediatePropagation(); if (!quiet && (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey)))) { e.preventDefault(); endText(); } return; }
    if (e.target === D.nm) { e.stopImmediatePropagation(); if (!quiet && (e.key === 'Enter' || e.key === 'Escape')) { if (e.key === 'Escape') D.nm.value = D.name; D.nm.blur(); el.focus(); } return; }
    if (quiet) return; const k = e.key.toLowerCase(), m = e.ctrlKey || e.metaKey, S = D.sel.size > 0; if ((e.target.matches?.('input[type=range]') && /^(arrow|home|end|page)/.test(k)) || k === 'tab' || ((k === 'enter' || k === ' ') && e.target.closest?.('#ydw button,#ydw input'))) { e.stopImmediatePropagation(); return; }
    if (e.altKey || /^f\d/.test(k)) return; e.stopImmediatePropagation(); const n = e.shiftKey ? 10 : 1, thick = (d) => { const c = D.set[D.set.tool]; if (c && c.s) { c.s = Math.min(150, Math.max(1, c.s + d * Math.max(1, Math.round(c.s * 0.15)))); keep(); ui(); dirty(); } }; let f = null;
    if (m) f = k === 'z' ? (e.shiftKey ? act.redo : act.undo) : k === 'y' ? act.redo : k === '0' ? fit : k === 'a' ? () => { pick('ptr'); pickSel(Object.keys(D.items)); } : k === 's' ? () => write(D) : k === '+' || k === '=' || k === ';' ? act.zi : k === '-' ? act.zo : k === 'o' || k === 'p' ? () => {} : k === 'd' ? dup : null;
    else if (e.shiftKey && (k === 'f' || k === 'u')) f = k === 'f' ? act.bare : () => { const K = ['line', 'arrow', 'rect', 'oval'], c = D.set.shape; if (tool() === 'shape') c.k = K[(K.indexOf(c.k) + 1) % 4]; pick('shape'); };
    else if (/^[1-5]$/.test(k)) f = () => { const c = D.set[D.set.tool]; if (c && c.c) { c.c = COL[k - 1]; keep(); ui(); dirty(); } else if (S) { const N = [...D.sel].every((id) => D.items[id]?.k === 'note'); if (N) { const v = Object.keys(NOTE)[k - 1]; if (v) restyle({ n: v }); } else restyle({ c: COL[k - 1] }); } };
    else if (k === ' ') f = () => { if (!D.hold && !D.live && !D.op) { D.hold = 'hand'; ui(); dirty(); } };
    else f = { v: act.ptr, h: act.hand, k: act.note, t: act.text, u: act.shape, p: act.pen, b: act.pen, n: act.pencil, e: act.era, q: act.las, s: act.line, 0: fit, '?': act.keys, x: () => { const t = D.set.tool; if (t === 'era') pick(D.last || 'pen'); else { D.last = t; pick('era'); } }, i: () => { if (D.hov) pickColor([(D.hov[0] - D.v.x) / D.v.s, (D.hov[1] - D.v.y) / D.v.s]); },
      ']': () => (S ? stack(1) : thick(1)), '[': () => (S ? stack(-1) : thick(-1)), escape: () => (!D.kh.hidden ? helpUi(D, false) : el.classList.contains('ydbr') ? act.bare() : S ? pickSel([]) : !D.pp.hidden ? press(D, false) : !D.pn.hidden ? lineUi(D, false) : act.close()), ...(S ? { delete: del, backspace: del, enter: act.edit, arrowleft: () => nudge(-n, 0), arrowright: () => nudge(n, 0), arrowup: () => nudge(0, -n), arrowdown: () => nudge(0, n) } : {}) }[k];
    if (f) { e.preventDefault(); if (!D.op && !D.live) f(); }
  }, true);
  on(window, 'keyup', (e) => { if (e.key === ' ' && D.hold) { D.hold = null; ui(); dirty(); } }, true); on(window, 'blur', () => { D.hold = null; ui(); });
}
