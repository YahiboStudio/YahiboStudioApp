// @ts-nocheck
// 絵コンテを描く画面（Scenario Writer に埋め込む。scripts/build-shell.mjs が YSD という名前で書き込む）
// - 使う側は open() に、カードの読み書きをする関数を渡す。ここは画面と線のデータだけを持つ
// - 線のデータは、このブラウザの IndexedDB（ysw-draw）に、描くたびに新しい番号で残す。前の番号のものは消さないので、カードを「元に戻す」と線も戻る
import { bounds, bySpeed, curve, evenInk, firstOf, hasInk, newDoc, okDoc, pencilWidth, penWidth, realPressure, smooth } from './stroke';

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
function paint(g, k, W, H) {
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
export async function flatten(doc) {
  if (!hasInk(doc)) { if (doc.bg) return doc.bg; }
  const im = doc.bg ? await loadImg(doc.bg) : null, k = im ? Math.max(1, Math.min(1600, im.naturalWidth) / doc.w) : 1, out = mk(doc.w * k, doc.h * k), g = out.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height); if (im) g.drawImage(im, 0, 0, out.width, out.height);
  for (const l of doc.L) { const c = mk(doc.w * RES, doc.h * RES), t = c.getContext('2d'); t.setTransform(RES, 0, 0, RES, 0, 0); put(t, l.s, firstOf(l.s), l.s.length, doc.w, doc.h); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, out.width, out.height); }
  return out.toDataURL('image/jpeg', 0.86);
}

/* ---------- 設定 ---------- */
const CKEY = 'ysw.draw.set', COL = ['#26282b', '#8b9097', '#d6d8da', '#d0342c', '#4a8fd0'];
const DEF = { tool: 'pen', pen: { s: 6, o: 1, c: COL[0] }, pencil: { s: 5, o: 1, c: COL[0] }, era: { s: 40 }, cc: '#2f9e58', k: 3, pr: true, fg: '' };
const loadSet = () => { try { const j = JSON.parse(localStorage.getItem(CKEY) || '{}'); return { ...DEF, ...j, pen: { ...DEF.pen, ...j.pen }, pencil: { ...DEF.pencil, ...j.pencil }, era: { ...DEF.era, ...j.era } }; } catch { return JSON.parse(JSON.stringify(DEF)); } };
const I = {
  back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', pen: '<path d="M4 20l1.2-4.6L16.4 4.2l3.4 3.4L8.6 18.8z"/><path d="M14 6.6l3.4 3.4"/>', pencil: '<path d="M8 3h8v12l-4 6-4-6z"/><path d="M8 15h8M12 3v9"/>',
  era: '<path d="M9 19l-5-5 9.500-9.500 6 6L11 19z"/><path d="M8.600 9.400l6 6M9 19h11"/>', hand: '<path d="M12 3v18M3 12h18M12 3l-2.500 2.500M12 3l2.500 2.500M12 21l-2.500-2.500M12 21l2.500-2.500M3 12l2.500-2.500M3 12l2.500 2.500M21 12l-2.500-2.500M21 12l-2.500 2.500"/>',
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
 *  ids() カードの ID の並び / get(id) → { img, dw, title } / put(id か null, img, dw) → 入れたカードの ID / mark({id, dw} か null) 描きかけの印 / toast(文) / closed()
 */
export async function open(h, id = null) {
  if (D) return;
  const el = document.createElement('div'); el.id = 'ydw'; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', '絵コンテを描く');
  D = { h, el, id, set: loadSet(), v: { s: 1, x: 0, y: 0 }, P: new Map(), live: null, fit: true, redo: [], busy: 0 };
  const tb = document.querySelector('#mtb,.mtb,.mtb-bar'); if (tb) { const r = tb.getBoundingClientRect(); if (r.top <= 0 && r.height && r.height < 60) el.style.top = r.bottom + 'px'; }
  el.innerHTML = `<div class="ydt"><button type="button" class="b" data-yd="close" aria-label="絵コンテに戻る"><span class="ydk0">絵コンテに</span>戻る</button>${btn('undo', 'un', '元に戻す（Ctrl+Z）')}${btn('redo', 're', 'やり直す（Ctrl+Y）')}<i class="yds"></i><label class="ydr">太さ<input type="range" min="0" max="100" data-ydr="s"><output></output></label><label class="ydr ydo">濃さ<input type="range" min="5" max="100" step="5" data-ydr="o"><output></output></label><i class="yds"></i><div class="ydc"></div><i class="yds"></i><button type="button" class="b" data-yd="press" aria-expanded="false">筆圧</button><span class="ydg"></span><span class="ydn"><button type="button" class="ydi" data-yd="prev" title="前のコマ" aria-label="前のコマ">${sv('back')}</button><b></b><button type="button" class="ydi" data-yd="next" title="次のコマ" aria-label="次のコマ">${sv('next')}</button>${btn('add', 'plus', '新しいコマ')}</span></div>
<div class="ydl">${btn('pen', 'pen', 'ペン（P）')}${btn('pencil', 'pencil', '鉛筆（N）')}${btn('era', 'era', '消しゴム（E）')}<i></i>${btn('hand', 'hand', '移動（H・スペース）')}<i></i>${btn('clr', 'clr', '描いた線をすべて消す')}</div>
<div class="ydm"><canvas></canvas><span class="ydst" role="status"></span><div class="ydf" hidden><span>指は移動と拡大に使います</span><button type="button" class="b" data-yd="finger">指で描く</button></div><div class="ydz">${btn('zo', 'minus', '縮小')}<span></span>${btn('zi', 'plus', '拡大')}${btn('fit', 'fit', '全体を表示（0）')}</div><div class="ydp" hidden></div></div>`;
  document.body.appendChild(el);
  document.activeElement?.blur?.();
  D.cv = el.querySelector('canvas'); D.g = D.cv.getContext('2d'); D.box = el.querySelector('.ydm'); D.st = el.querySelector('.ydst'); D.pp = el.querySelector('.ydp');
  if (D.set.tool === 'hand') D.set.tool = 'pen';
  bind(); ui(); D.ro = new ResizeObserver(size); D.ro.observe(D.box); size(); el.focus({ preventScroll: true });
  await load(id);
}
async function load(id) {
  const me = D; me.busy++; me.live = null; me.P.clear();
  let doc = null, c = id ? me.h.get(id) : null;
  try {
    if (c && c.dw) doc = await read(c.dw).catch(() => null);
    if (!doc && c && c.img) { const im = await loadImg(c.img); doc = newDoc(1280, Math.max(1, Math.round(1280 * im.naturalHeight / im.naturalWidth)), c.img); }
  } catch { me.h.toast('画像を読み込めませんでした。新しい用紙を開きます'); }
  if (D !== me) return;
  // 前に開いたときの「元に戻す」は残さない。すべて消したより前の線も、ここで落とす（保存してあるものは変えない）
  doc = doc || newDoc(); doc.L.forEach((l) => { l.s = l.s.slice(firstOf(l.s)); });
  me.free?.(); me.id = id; me.doc = doc; me.S = doc.L[doc.L.length - 1].s; me.rev = newRev(); me.free = lock(me.rev); me.redo = []; me.base0 = me.S.length; me.dirty = false; me.saved = Promise.resolve();
  me.bg = doc.bg ? await loadImg(doc.bg).catch(() => null) : null; if (D !== me) return;
  me.base = mk(doc.w * RES, doc.h * RES); me.b = me.base.getContext('2d'); me.b.setTransform(RES, 0, 0, RES, 0, 0);
  me.ck = mk(doc.w * RES, doc.h * RES); me.ckg = me.ck.getContext('2d'); me.ckg.setTransform(RES, 0, 0, RES, 0, 0); me.ckn = 0;
  me.under = null; if (doc.L.length > 1) { me.under = mk(doc.w * RES, doc.h * RES); const u = me.under.getContext('2d'); u.setTransform(RES, 0, 0, RES, 0, 0); for (const l of doc.L.slice(0, -1)) { const c = mk(doc.w * RES, doc.h * RES), t = c.getContext('2d'); t.setTransform(RES, 0, 0, RES, 0, 0); put(t, l.s, 0, l.s.length, doc.w, doc.h); u.drawImage(c, 0, 0, doc.w, doc.h); } }
  me.busy--; rebuild(); fit(); ui(); say('');
}
/* 元に戻すを速くするため、20 本前までの絵を別に持つ */
function rebuild() {
  const n = D.S.length, W = D.doc.w, H = D.doc.h, clr = (g) => { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.restore(); };
  if (D.ckn > n) { clr(D.ckg); D.ckn = 0; }
  const to = Math.max(D.ckn, n - 20); put(D.ckg, D.S, D.ckn, to, W, H); D.ckn = to;
  clr(D.b); D.b.drawImage(D.ck, 0, 0, W, H); put(D.b, D.S, to, n, W, H); dirty();
}
function commit(k) { D.S.push(k); D.redo = []; if (D.S.length - D.ckn > 45) { const to = D.S.length - 20; put(D.ckg, D.S, D.ckn, to, D.doc.w, D.doc.h); D.ckn = to; } touch(); }
function touch() { D.dirty = true; ui(); save(); }
function save() {
  const me = D, rev = me.rev, doc = { ...me.doc, L: me.doc.L.map((l) => ({ ...l, s: l.s.slice() })) };
  // 前の保存が終わってから書く（順番が入れ替わらないように）。待っている間に増えた分は、最後の 1 回にまとめる
  me.want = doc; if (me.saving) return me.saved;
  me.saving = true;
  return me.saved = (async () => {
    await null;
    while (me.want) { const d = me.want; me.want = null; try { await write(rev, d); me.h.mark({ id: me.id, dw: rev }); me.bad = false; if (D === me && !me.want) say(''); } catch { me.bad = true; if (D === me) say('描いた線を保存できませんでした。ブラウザの空き容量を確認してください', true); } }
    me.saving = false;
  })();
}
const say = (t, bad) => { D.st.textContent = t; D.st.classList.toggle('bad', !!bad); };
/** 描いたものをカードに入れる */
async function flush() {
  const me = D; if (!me.doc) return; if (me.live) end(me.live.pid, false);
  if (!me.dirty) return;
  me.busy++; ui();
  try {
    await me.saved;
    if (!me.id && !me.doc.bg && !hasInk(me.doc)) { me.h.mark(null); me.dirty = false; return; } // 何も描いていない新しいコマは、カードにしない
    const img = await flatten(me.doc); me.id = me.h.put(me.id, img, me.bad ? '' : me.rev); me.dirty = false; me.h.mark(null);
    me.free?.(); me.rev = newRev(); me.free = lock(me.rev);
  } finally { me.busy--; }
}
export async function close() {
  const me = D; if (!me || me.closing) return; me.closing = true;
  try { await flush(); } catch { me.closing = false; me.h.toast('カードに入れられませんでした。もう一度お試しください'); return; }
  me.free?.(); me.ro.disconnect(); cancelAnimationFrame(me.raf); me.off.forEach((f) => f()); me.el.remove(); D = null; me.h.closed(me.id);
}
async function go(d) { // d：-1 前・1 次・0 新しいコマ
  const me = D; if (me.busy) return;
  try { await flush(); } catch { me.h.toast('カードに入れられませんでした。もう一度お試しください'); return; }
  const L = me.h.ids(), i = me.id ? L.indexOf(me.id) : L.length, j = i + d; if (d && !L[j]) { ui(); return; }
  await load(d ? L[j] : null);
}

/* ---------- 表示 ---------- */
function size() { if (!D) return; const r = D.box.getBoundingClientRect(), k = Math.min(3, devicePixelRatio || 1); D.k = k; D.cv.width = Math.max(1, Math.round(r.width * k)); D.cv.height = Math.max(1, Math.round(r.height * k)); D.bw = r.width; D.bh = r.height; if (D.fit) fit(); else dirty(); }
function fit() { if (!D.doc) return; const p = Math.min(28, D.bw * 0.03), s = Math.max(0.05, Math.min((D.bw - p * 2) / D.doc.w, (D.bh - p * 2) / D.doc.h)); D.v = { s, x: (D.bw - D.doc.w * s) / 2, y: (D.bh - D.doc.h * s) / 2 }; D.fit = true; dirty(); }
function zoom(k, x = D.bw / 2, y = D.bh / 2) { const s = Math.min(16, Math.max(0.05, D.v.s * k)), r = s / D.v.s; D.v = { s, x: x - (x - D.v.x) * r, y: y - (y - D.v.y) * r }; hold(); }
/** 用紙が画面の外に出てしまわないようにする */
function hold() { const m = 60, v = D.v; v.x = Math.min(D.bw - m, Math.max(m - D.doc.w * v.s, v.x)); v.y = Math.min(D.bh - m, Math.max(m - D.doc.h * v.s, v.y)); D.fit = false; dirty(); }
function dirty() { if (D && !D.raf) D.raf = requestAnimationFrame(frame); }
function frame() {
  D.raf = 0; const g = D.g, k = D.k, v = D.v; if (!D.doc || !D.base) return;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, D.cv.width, D.cv.height); g.setTransform(k * v.s, 0, 0, k * v.s, k * v.x, k * v.y);
  const W = D.doc.w, H = D.doc.h; g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip(); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
  if (D.bg) g.drawImage(D.bg, 0, 0, W, H); if (D.under) g.drawImage(D.under, 0, 0, W, H); g.drawImage(D.base, 0, 0, W, H);
  const L = D.live; if (L && L.k.t !== 'era') paint(g, L.more ? { ...L.k, p: L.k.p.concat(L.more) } : L.k, W, H);
  g.restore();
  if (D.hov && !D.pan && tool() !== 'hand') { const r = Math.max(1.5, cur().s / 2 * v.s); g.setTransform(k, 0, 0, k, 0, 0); for (const [c, w] of [['#fff', 2.5], ['#26282b', 1]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(D.hov[0], D.hov[1], r, 0, 6.2832); g.stroke(); } }
  D.el.querySelector('.ydz span').textContent = Math.round(v.s * 100) + '%';
}
const tool = () => D.hold || D.set.tool, cur = () => D.set[D.live?.k.t === 'era' || D.eraHov ? 'era' : tool()] || D.set.pen;
const toSize = (v) => Math.max(1, Math.round(Math.pow(v / 100, 2) * 149 + 1)), fromSize = (s) => Math.round(Math.sqrt((s - 1) / 149) * 100);
function ui() {
  const s = D.set, t = s.tool, el = D.el, q = (x) => el.querySelector(x), c = s[t];
  el.dataset.tool = tool();
  ['pen', 'pencil', 'era', 'hand'].forEach((k) => { const b = q(`[data-yd=${k}]`); b.setAttribute('aria-pressed', t === k); });
  const rs = q('[data-ydr=s]'), ro = q('[data-ydr=o]'); rs.disabled = !c; ro.disabled = !c || c.o === undefined; if (c) { rs.value = fromSize(c.s); rs.nextElementSibling.textContent = c.s + ' px'; if (c.o !== undefined) { ro.value = c.o * 100; ro.nextElementSibling.textContent = Math.round(c.o * 100) + '%'; } }
  const col = c && c.c, own = col && !COL.includes(col);
  if (el.dataset.col !== String(col) + s.cc) { el.dataset.col = String(col) + s.cc; q('.ydc').innerHTML = COL.map((x, i) => `<button type="button" data-ydc="${x}" style="background:${x}" aria-label="${['黒', 'グレー', '薄いグレー', '赤', '青'][i]}" aria-pressed="${x === col}"${col ? '' : ' disabled'}></button>`).join('') + `<label style="background:${s.cc}"${own ? ' class="on"' : ''} title="カスタムカラー"><input type="color" value="${s.cc}" aria-label="カスタムカラー"${col ? '' : ' disabled'}></label>`; }
  const L = D.h.ids(), i = D.id ? L.indexOf(D.id) : -1; q('.ydn b').textContent = i < 0 ? (innerWidth < 561 ? '新規' : '新しいコマ') : `${i + 1} / ${L.length}`;
  const dis = (k, v) => { q(`[data-yd=${k}]`).disabled = !!v; }; const S = D.S || [];
  dis('undo', S.length <= (D.base0 || 0)); dis('redo', !D.redo.length); dis('clr', !D.doc || firstOf(S) >= S.length); dis('prev', D.busy || (i < 0 ? !L.length : i === 0)); dis('next', D.busy || i < 0 || i >= L.length - 1); dis('add', D.busy || (i < 0 && !S.length));
}
const keep = () => { try { localStorage.setItem(CKEY, JSON.stringify(D.set)); } catch { /* 設定は残せなくても描ける */ } };
function pick(t) { D.set.tool = t; keep(); ui(); dirty(); }
function press(on) {
  const b = D.el.querySelector('[data-yd=press]'); on = on ?? D.pp.hidden; D.pp.hidden = !on; b.setAttribute('aria-expanded', on); if (!on) return;
  const s = D.set; D.pp.innerHTML = `<b>筆圧</b><label><input type="checkbox" data-ydk="pr"${s.pr ? ' checked' : ''}> 筆圧で太さと濃さを変える</label><label class="ydr">感度<input type="range" min="1" max="5" data-ydk="k" value="${6 - s.k}"><output>${['かたい', '少しかたい', '標準', '少しやわらかい', 'やわらかい'][5 - s.k]}</output></label><label><input type="checkbox" data-ydk="finger"${finger() ? ' checked' : ''}> 指で描く</label><p>ペンを使うと、「指で描く」は自動でオフになり、指は移動と拡大に使えます。描く画面を開き直すと、元に戻ります。</p><b>筆圧の確認</b><p>用紙に線を描くと、ここに表示されます。</p><div class="ydq"><i></i></div><p class="ydx">入力：なし</p>`;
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
  meter(ev, add(ev, [ev], L)); eraLive(L); dirty();
}
/* 消しゴムは、描きながら用紙に当てる */
function eraLive(L) { if (L.k.t !== 'era') return; const p = L.k.p, a = Math.max(0, (L.done || 0) - 8); if (p.length > (L.done || 0)) { paint(D.b, { ...L.k, p: p.slice(a) }, D.doc.w, D.doc.h); L.done = p.length; } }
function end(pid, cancel, ev) {
  const L = D.live; if (!L || L.pid !== pid) return; D.live = null; L.more = null;
  if (cancel) { if (L.k.t === 'era') rebuild(); dirty(); return; }
  if (ev && L.k.p.length > 4) { const [cx, cy] = loc(ev), x = (cx - D.v.x) / D.v.s, y = (cy - D.v.y) / D.v.s; if (Math.hypot(x - L.x, y - L.y) > 0.3) { const n = L.k.p.length; L.k.p.push(Math.round(x * 10), Math.round(y * 10), L.k.p[n - 2], L.k.p[n - 1]); } }
  if (L.k.t !== 'era') paint(D.b, L.k, D.doc.w, D.doc.h);
  commit(L.k); if (L.k.t === 'era') rebuild(); dirty();
}
const touches = () => [...D.P.values()].filter((p) => p.t === 'touch');
function bind() {
  const cv = D.cv, el = D.el, off = D.off = [], on = (t, k, f, o) => { t.addEventListener(k, f, o); off.push(() => t.removeEventListener(k, f, o)); };
  const down = (ev) => {
    if (!D.doc || D.busy || D.closing) return; ev.preventDefault(); D.rect = cv.getBoundingClientRect(); try { cv.setPointerCapture(ev.pointerId); } catch { /* 取り込めなくても描ける */ }
    el.focus({ preventScroll: true });
    if (ev.pointerType === 'pen') { ask(false); if (!D.pen) { D.pen = true; if (!D.pp.hidden) press(true); } }
    const [x, y] = loc(ev), pen = [...D.P.values()].some((p) => p.t === 'pen'); D.P.set(ev.pointerId, { t: ev.pointerType, x, y });
    if (ev.pointerType === 'touch') {
      if (pen) return; // ペンで描いている間は、手のひらや指を無視する
      if (touches().length > 1) { if (D.live && D.live.touch) end(D.live.pid, true); D.pan = 'touch'; D.pin = null; return; }
      if (!finger() || tool() === 'hand') { if (tool() !== 'hand') ask(true); D.pan = 'touch'; D.pin = null; return; }
    } else if (ev.pointerType === 'pen') { if (D.live && D.live.touch) end(D.live.pid, true); D.pan = null; }
    if (tool() === 'hand' || ev.button === 1) { D.pan = ev.pointerId; dirty(); return; }
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (!D.live) begin(ev, isEra(ev) ? 'era' : tool());
  };
  const move = (ev) => {
    if (!D.doc) return; if (!D.P.size) D.rect = cv.getBoundingClientRect(); const p = D.P.get(ev.pointerId), [x, y] = loc(ev);
    if (ev.pointerType !== 'touch') { D.hov = [x, y]; D.eraHov = isEra(ev); dirty(); } else D.hov = null;
    if (!p) return; const px = p.x, py = p.y; p.x = x; p.y = y;
    if (D.live && D.live.pid === ev.pointerId) {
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
  const up = (ev, cancel) => { if (!D.P.has(ev.pointerId)) return; D.P.delete(ev.pointerId); if (D.live && D.live.pid === ev.pointerId) end(ev.pointerId, cancel, cancel ? null : ev); if (D.pan === ev.pointerId) D.pan = null; if (D.pan === 'touch') { D.pin = null; if (!touches().length) D.pan = null; } dirty(); };
  on(cv, 'pointerdown', down); on(cv, 'pointermove', move); on(cv, 'pointerup', (e) => up(e, false)); on(cv, 'pointercancel', (e) => up(e, e.pointerType === 'touch')); on(cv, 'pointerleave', () => { D.hov = null; dirty(); });
  on(el, 'contextmenu', (e) => e.preventDefault()); for (const k of ['touchstart', 'touchmove']) on(cv, k, (e) => e.preventDefault(), { passive: false }); for (const k of ['gesturestart', 'gesturechange']) on(el, k, (e) => e.preventDefault(), { passive: false });
  on(D.box, 'wheel', (e) => { if (e.target.closest('.ydp')) return; e.preventDefault(); if (!D.doc || D.live) return; const r = cv.getBoundingClientRect(), u = e.deltaMode ? 30 : 1; if (e.ctrlKey || e.metaKey || !(e.shiftKey || (e.deltaX && !e.deltaMode))) zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * u)) * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top); else { D.v.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * u; D.v.y -= (e.shiftKey ? 0 : e.deltaY) * u; hold(); } }, { passive: false });
  const act = {
    close, undo: () => { if (D.live || D.S.length <= D.base0) return; D.redo.push(D.S.pop()); rebuild(); touch(); }, redo: () => { if (D.live || !D.redo.length) return; const k = D.redo.pop(); D.S.push(k); rebuild(); touch(); },
    finger: () => { D.set.fg = 'on'; keep(); ask(false); if (!D.pp.hidden) press(true); }, clr: () => { commit({ t: 'clr' }); rebuild(); }, press: () => press(), prev: () => go(-1), next: () => go(1), add: () => go(0), zi: () => zoom(1.25), zo: () => zoom(0.8), fit, pen: () => pick('pen'), pencil: () => pick('pencil'), era: () => pick('era'), hand: () => pick('hand'),
  };
  on(el, 'click', (e) => { const b = e.target.closest('[data-yd],[data-ydc]'); if (!b || b.disabled || (!D.doc && b.dataset.yd !== 'close')) return; if (b.dataset.ydc) { D.set[D.set.tool].c = b.dataset.ydc; keep(); ui(); return; } if (D.busy && b.dataset.yd !== 'close') return; act[b.dataset.yd](); });
  on(el, 'input', (e) => {
    const t = e.target, s = D.set;
    if (t.dataset.ydr === 's') { s[s.tool].s = toSize(+t.value); t.nextElementSibling.textContent = s[s.tool].s + ' px'; } else if (t.dataset.ydr === 'o') { s[s.tool].o = +t.value / 100; t.nextElementSibling.textContent = t.value + '%'; }
    else if (t.type === 'color') { s.cc = s[s.tool].c = t.value; t.parentNode.style.background = t.value; t.parentNode.classList.add('on'); el.querySelectorAll('[data-ydc]').forEach((b) => b.setAttribute('aria-pressed', 'false')); el.dataset.col = t.value + t.value; }
    else if (t.dataset.ydk === 'k') { s.k = 6 - +t.value; t.nextElementSibling.textContent = ['かたい', '少しかたい', '標準', '少しやわらかい', 'やわらかい'][5 - s.k]; } else if (t.dataset.ydk === 'finger') { s.fg = t.checked ? 'on' : 'off'; ask(false); } else if (t.dataset.ydk) s[t.dataset.ydk] = t.checked;
    keep(); dirty();
  });
  // 本体のショートカット（元に戻すなど）が、裏で動かないようにする
  on(window, 'keydown', (e) => {
    if (e.isComposing) return; const k = e.key.toLowerCase(), m = e.ctrlKey || e.metaKey, rng = e.target.matches?.('input[type=range]') && /^(arrow|home|end|page)/.test(k); if (rng || k === 'tab' || ((k === 'enter' || k === ' ') && e.target.closest?.('#ydw button,#ydw input'))) { e.stopImmediatePropagation(); return; }
    if (e.altKey || /^f\d/.test(k)) return; e.stopImmediatePropagation(); if (!D.doc) return;
    let f = null; if (m) f = k === 'z' ? (e.shiftKey ? act.redo : act.undo) : k === 'y' ? act.redo : k === '0' ? fit : k === 's' ? () => save() : k === '+' || k === '=' || k === ';' ? act.zi : k === '-' ? act.zo : k === 'o' || k === 'p' ? () => {} : null;
    else if (k === ' ') { f = () => { if (!D.hold && !D.live) { D.hold = 'hand'; ui(); dirty(); } }; } else if (k === '[' || k === ']') f = () => { const c = D.set[D.set.tool]; if (c) { c.s = Math.min(150, Math.max(1, c.s + (k === ']' ? 1 : -1) * Math.max(1, Math.round(c.s * 0.15)))); keep(); ui(); dirty(); } };
    else f = { p: act.pen, b: act.pen, n: act.pencil, e: act.era, h: act.hand, 0: fit, pageup: act.prev, pagedown: act.next, escape: () => (D.pp.hidden ? close() : press(false)) }[k];
    if (f) { e.preventDefault(); if (!D.busy) f(); }
  }, true);
  on(window, 'keyup', (e) => { if (e.key === ' ' && D.hold) { D.hold = null; ui(); dirty(); } }, true); on(window, 'blur', () => { D.hold = null; ui(); });
}
