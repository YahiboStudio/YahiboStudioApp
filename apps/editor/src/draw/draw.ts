// @ts-nocheck
// 絵コンテを描く画面（Scenario Writer に埋め込む。scripts/build-shell.mjs が YSD という名前で書き込む）
// - 使う側は open() に、カードの読み書きをする関数を渡す。ここは画面と線のデータだけを持つ
// - 線のデータは、このブラウザの IndexedDB（ysw-draw）に、描くたびに新しい番号で残す。前の番号のものは消さないので、カードを「元に戻す」と線も戻る
import { CAMS, RATIO, camName, camOf, clock, hold as holdF, secOf, sum } from './flow';
import { play } from './player';
import { ID, about, at as mapAt, flood, isId, mul, outline, shift, snap } from './geo';
import { FONT, LH, RES, XY, drop, hole, isShape, lift, loadImg, mk, paint, put } from './ink';
import { COL, FINGER_ASK, I, LINE_BTN, LINE_PANEL, add, ask, btn, darkOf, fillRange, finger, gDown, gMove, gUp, helpUi, isEra, lineInput, lineSync, lineUi, loadSet, loc, meter, note, press, say, slim, sv, touches } from './kit';
import { MAXL, bounds, firstOf, hasInk, newDoc, okDoc } from './stroke';

export * as board from '../board/board';
export { play, camName, secOf, clock, fillRange };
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
let D = null; // 開いている画面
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
  D = { h, el, id, set: loadSet(CKEY), v: { s: 1, x: 0, y: 0 }, P: new Map(), live: null, fit: true, H: [], hi: 0, C: new Map(), meta: { ...meta }, after: meta?.after || null, busy: 0 };
  const tb = document.querySelector('#mtb,.mtb,.mtb-bar'); if (tb) { const r = tb.getBoundingClientRect(); if (r.top <= 0 && r.height && r.height < 60) el.style.top = r.bottom + 'px'; }
  el.innerHTML = `<div class="ydt"><span class="ydtl">${btn('close', 'back', '絵コンテに戻る')}<i class="yds"></i>${btn('undo', 'un', '元に戻す（Ctrl+Z）')}${btn('redo', 're', 'やり直す（Ctrl+Y）')}<i class="yds"></i>${LINE_BTN}</span><span class="ydn"><button type="button" class="ydi" data-yd="prev" title="前のコマ（,）" aria-label="前のコマ">${sv('back')}</button><b></b><button type="button" class="ydi" data-yd="next" title="次のコマ（.）" aria-label="次のコマ">${sv('next')}</button></span><span class="ydtr">${btn('add', 'plus', '新しいコマ（Shift+N）')}${btn('lay', 'lay', 'レイヤー（L）', ' aria-expanded="false"')}${btn('flow', 'flow', 'コマの並び（F）', ' aria-expanded="false"')}</span></div>
<div class="ydl">${btn('pen', 'pen', 'ペン（P）')}${btn('pencil', 'pencil', '鉛筆（N）')}${btn('era', 'era', '消しゴム（E）')}${btn('fill', 'fill', '塗りつぶし（G）')}${btn('shape', 'shape', '図形（U）')}${btn('text', 'text', '文字（T）')}<i></i>${btn('sel', 'sel', '選択して移動・拡大・回転（V）')}${btn('cam', 'cam', 'カメラワークの枠（C）')}${btn('hand', 'hand', '移動（H・スペース）')}<i></i>${btn('clr', 'clr', 'このレイヤーをすべて消す')}</div>
<div class="ydm"><canvas></canvas><button type="button" class="b ydbx" data-yd="bare" hidden>メニューを表示</button><span class="ydst" role="status"></span><span class="ydwh" role="status" hidden></span>${FINGER_ASK}<div class="ydb" hidden></div><div class="ydkh" role="dialog" aria-label="操作の一覧" hidden></div><div class="ydz">${btn('keys', 'help', '操作の一覧（?）', ' aria-expanded="false"')}${btn('zo', 'minus', '縮小')}<span></span>${btn('zi', 'plus', '拡大')}${btn('fit', 'fit', '全体を表示（0）')}</div><div class="ydp" hidden></div><div class="ydp ydy" hidden></div><div class="ydp ydx1" hidden></div>${LINE_PANEL}</div>
<div class="ydw2" hidden><div class="ydk">${btn('play', 'play', '続けて再生（Enter）')}${btn('onion', 'onion', '前のコマを薄く表示（O）')}${btn('info', 'info', 'コマの情報（M）', ' aria-expanded="false"')}${btn('dup', 'dup', 'コマを複製（Ctrl+D）')}${btn('mvl', 'left', 'コマを前へ移動')}${btn('mvr', 'right', 'コマを後へ移動')}<span></span></div><div class="ydsq" role="group" aria-label="コマの並び"></div></div>`;
  document.body.appendChild(el);
  document.activeElement?.blur?.();
  D.cv = el.querySelector('canvas'); D.g = D.cv.getContext('2d'); D.box = el.querySelector('.ydm'); D.st = el.querySelector('.ydst'); D.pp = el.querySelector('.ydp'); D.ly = el.querySelector('.ydy'); D.nf = el.querySelector('.ydx1'); D.fw = el.querySelector('.ydw2'); D.sq = el.querySelector('.ydsq'); D.kh = el.querySelector('.ydkh'); D.pn = el.querySelector('.ydpn');
  if (D.set.tool === 'hand') D.set.tool = 'pen';
  D.ly.hidden = !(D.set.lay ?? innerWidth > 1240) || innerWidth < 900; D.fw.hidden = !(D.set.flow ?? (innerWidth >= 900 && innerHeight >= 700));
  D.side = () => { D.ly.hidden = D.nf.hidden = true; D.el.querySelector('[data-yd=lay]').setAttribute('aria-expanded', false); };
  watch(); bind(); ui(); D.ro = new ResizeObserver(size); D.ro.observe(D.box); size(); el.focus({ preventScroll: true });
  await load(id);
}
const keyOf = (c) => (c ? (c.dw || '') + '|' + (c.name || '') : '');
async function load(id, from) {
  const me = D; me.busy++; me.live = me.tap = me.las = me.sel = me.drag = null; me.P.clear(); if (me.ta) { me.ta.remove(); me.ta = null; }
  let doc = null, c = id ? me.h.get(id) : null;
  try {
    if (c && c.dw) { doc = await read(c.dw).catch(() => null); if (!doc && me.h.fetch) { say(D, '線のデータを読み込んでいます…'); if (await me.h.fetch(c.dw)) doc = await read(c.dw).catch(() => null); if (!doc && D === me) me.h.toast('このコマの線のデータがないため、画像の上に描きます'); } if (D !== me) return; }
    if (!doc && c && c.img) { const im = await loadImg(c.img); doc = newDoc(1280, Math.max(1, Math.round(1280 * im.naturalHeight / im.naturalWidth)), c.img); }
  } catch { me.h.toast('画像を読み込めませんでした。新しい用紙を開きます'); }
  if (D !== me) return;
  // 前に開いたときの「元に戻す」は残さない。すべて消したより前の線も、ここで落とす（保存してあるものは変えない）
  const rt = from || RATIO.find((r) => r[0] === me.set.rt)?.slice(1) || [1280, 720]; doc = doc || newDoc(rt[0], rt[1]); doc.L = doc.L.map((l) => ({ ...l, s: l.s.slice(firstOf(l.s)) }));
  me.free?.(); me.id = id; me.doc = doc; me.act = (doc.L.filter((l) => !l.h).pop() || doc.L[doc.L.length - 1]).id; me.H = [{ L: doc.L, a: me.act, w: doc.w, h: doc.h }]; me.hi = 0; me.C.clear(); me.rev = newRev(); me.free = lock(me.rev); me.dirty = false; me.saved = Promise.resolve(); me.base = keyOf(id && me.h.get(id)); me.h.at?.(id);
  me.bg = doc.bg ? await loadImg(doc.bg).catch(() => null) : null; if (D !== me) return;
  if (id) { me.meta = {}; me.after = null; } me.prev = null; me.busy--; under(); shade(); dirty(); fit(); ui(); info(); say(D, '');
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
const can = () => { if (!lay().h) return true; say(D, '非表示のレイヤーには描けません。レイヤーを表示するか、別のレイヤーを選んでください', true); clearTimeout(D.sayT); D.sayT = setTimeout(() => D && say(D, ''), 5000); return false; };
function touch() { D.dirty = true; ui(); save(); }
function save() {
  const me = D, rev = me.rev, doc = { ...me.doc };
  // 前の保存が終わってから書く（順番が入れ替わらないように）。待っている間に増えた分は、最後の 1 回にまとめる
  me.want = doc; if (me.saving) return me.saved;
  me.saving = true;
  return me.saved = (async () => {
    await null;
    while (me.want) { const d = me.want; me.want = null; try { await write(rev, d); me.h.mark({ id: me.id, dw: rev }); me.bad = false; if (D === me && !me.want && me.st.classList.contains('bad')) say(D, ''); } catch { me.bad = true; if (D === me) say(D, '描いた線を保存できませんでした。ブラウザの空き容量を確認してください', true); } }
    me.saving = false;
  })();
}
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
/* ダークモード：画面だけ、用紙を黒系にする。線のデータ・書き出す画像・小さな絵・塗りつぶしと色の取得の計算は、いつも白い用紙のまま。
   写真などの上に描くコマは、そのままの色で表示する。色は、色合いを残して明るさだけを反対にする（画面の用紙は night、パネルの色の見本は vis。同じ計算） */
const PK = [0x14, 0xeb];
export function vis(c) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c); if (!m) return c; const a = m.slice(1).map((x) => parseInt(x, 16) / 255), lum = (v) => v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11, l = 1 - lum(a), b = a.map((x) => x + l - lum(a)), lo = Math.min(...b), hi = Math.max(...b);
  const o = b.map((x) => (lo < 0 ? l + (x - l) * l / (l - lo) : hi > 1 ? l + (x - l) * (1 - l) / (hi - l) : x)); return '#' + o.map((x) => Math.min(PK[1], Math.max(PK[0], Math.round(x * 255))).toString(16).padStart(2, '0')).join('');
}
/** 用紙の範囲（画面の座標）の明るさを反対にする */
function night(g, x, y, w, h) {
  const X = Math.ceil(x), Y = Math.ceil(y), X1 = Math.floor(x + w), Y1 = Math.floor(y + h), x0 = Math.max(0, X), y0 = Math.max(0, Y), W = Math.min(D.cv.width, X1) - x0, H = Math.min(D.cv.height, Y1) - y0; if (W < 1 || H < 1) return;
  const t = D.nt = D.nt && D.nt.width === W && D.nt.height === H ? D.nt : mk(W, H), q = t.getContext('2d'); q.clearRect(0, 0, W, H); q.drawImage(D.cv, x0, y0, W, H, 0, 0, W, H);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); const op = (o, c) => { g.globalCompositeOperation = o; g.fillStyle = c; g.fillRect(x0, y0, W, H); }; op('difference', '#fff'); g.globalCompositeOperation = 'hue'; g.drawImage(t, x0, y0); op('lighten', '#141414'); op('darken', '#ebebeb');
  // 端の半端な画素は消して、用紙の端が分かるように細い線で囲む
  g.globalCompositeOperation = 'source-over'; const e = Math.max(1, Math.round(D.k)); for (const r of [[X - e, Y - e, X1 - X + e * 2, e], [X - e, Y1, X1 - X + e * 2, e], [X - e, Y, e, Y1 - Y], [X1, Y, e, Y1 - Y]]) { g.clearRect(...r); g.fillStyle = '#4a4a4a'; g.fillRect(...r); } g.restore();
}
/** 配色や用紙が変わったとき、見本の色も合わせる */
function shade() { if (!D || !D.el) return; const v = !!D.doc && !D.doc.bg && darkOf(D.el); if (v === !!D.vis) return; D.vis = v ? vis : null; ui(); dirty(); }
let WT = false;
function watch() { if (WT) return; WT = true; new MutationObserver(shade).observe(document.documentElement, { attributes: true }); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', shade); }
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
  g.restore(); if (D.vis) night(g, k * v.x, k * v.y, k * v.s * W, k * v.s * H);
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
function ui() {
  const s = D.set, t = s.tool, el = D.el, q = (x) => el.querySelector(x), c = s[t];
  el.dataset.tool = tool();
  ['pen', 'pencil', 'era', 'fill', 'shape', 'text', 'sel', 'cam', 'hand'].forEach((k) => { const b = q(`[data-yd=${k}]`); b.setAttribute('aria-pressed', t === k); });
  lineSync(D); q('.ydt [data-yd=add]').hidden = !D.fw.hidden;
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
const CKEY = 'ysw.draw.set', keep = () => { try { localStorage.setItem(CKEY, JSON.stringify(D.set)); } catch { /* 設定は残せなくても描ける */ } };
function pick(t) { endText(); drop0(); D.set.tool = t; keep(); ui(); dirty(); }

/* ---------- 入力 ---------- */
function begin(ev, t) {
  const c = D.set[t], [cx, cy] = loc(D, ev), x = (cx - D.v.x) / D.v.s, y = (cy - D.v.y) / D.v.s;
  const L = D.live = { pid: ev.pointerId, touch: ev.pointerType === 'touch', x, y, rx: x, ry: y, at: ev.timeStamp, pr: 0.5, pp: 0.5, k: { t, ...(t === 'era' ? {} : { c: c.c, o: c.o }), s: c.s, p: [] } };
  if (t === 'shape') { L.k.t = c.k; return; }
  meter(D, ev, add(D, ev, [ev], L)); eraLive(L); dirty();
}
/* 消しゴムは、描きながら用紙に当てる */
function eraLive(L) { if (L.k.t !== 'era') return; const p = L.k.p, a = Math.max(0, (L.done || 0) - 8); if (p.length > (L.done || 0)) { const c = pic(lay()); if (c) { paint(c.g, { ...L.k, p: p.slice(a) }, D.doc.w, D.doc.h); L.wet = c; } L.done = p.length; } }
function end(pid, cancel, ev) {
  const L = D.live; if (!L || L.pid !== pid) return; D.live = null; L.more = null;
  if (L.wet) L.wet.list = null; // 描きながら消した分は、記録から描き直す
  if (cancel) { dirty(); return; }
  if (isShape(L.k.t)) { if (L.k.p.length && Math.hypot(L.k.p[4] - L.k.p[0], L.k.p[5] - L.k.p[1]) + (L.k.p[9] ? Math.abs(L.k.p[9] - L.k.p[1]) : 0) > 30) commit(L.k); dirty(); return; }
  if (ev && L.k.p.length > 4) { const [cx, cy] = loc(D, ev), x = (cx - D.v.x) / D.v.s, y = (cy - D.v.y) / D.v.s; if (Math.hypot(x - L.x, y - L.y) > 0.3) { const n = L.k.p.length; L.k.p.push(Math.round(x * 10), Math.round(y * 10), L.k.p[n - 2], L.k.p[n - 1]); } }
  if (L.k.t === 'era' && blank(lay())) { dirty(); return; }
  commit(L.k);
}
/* ---------- 塗りつぶし・図形・文字 ---------- */
const pt = (ev) => { const [x, y] = loc(D, ev); return [(x - D.v.x) / D.v.s, (y - D.v.y) / D.v.s]; };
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
  Object.assign(t.style, { left: k.p[0] / 10 * z + D.v.x + 'px', top: k.p[1] / 10 * z + D.v.y + 'px', color: D.vis ? D.vis(k.c) : k.c, font: `${k.s}px ${FONT}`, lineHeight: LH, width: w + k.s * 1.2 + 'px', height: t.value.split('\n').length * k.s * LH + 'px', transform: `scale(${z})` });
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
  if (e < 0) { say(D, '囲んだ所に、このレイヤーの線がありません'); clearTimeout(D.sayT); D.sayT = setTimeout(() => D && say(D, ''), 4000); ui(); dirty(); return; }
  const t = mk(e - a + 1, f - b + 1); t.getContext('2d').drawImage(I.c, -a, -b); const u = sheet(); u.drawImage(c.g.canvas, 0, 0, D.doc.w, D.doc.h); hole(u, P);
  D.sel = { P, m: ID, u: 0, under: u.canvas, I: { c: t, x: I.x + a / RES, y: I.y + b / RES, w: (e - a + 1) / RES, h: (f - b + 1) / RES } }; say(D, ''); ui(); dirty();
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
  if (D.ta) { D.tk.k = { ...D.tk.k, c: v }; fitText(); } keep(); ui(); dirty(); note(D, '色を取得しました');
}
const KEYS = [['指のジェスチャー', [['2 本指でタップ', '元に戻す'], ['3 本指でタップ', 'やり直す'], ['4 本指でタップ', 'メニューを隠す・表示'], ['3 本指で左右にスワイプ', '次・前のコマ'], ['2 本指で動かす', '移動・拡大・縮小'], ['1 本指で長押し', '色を取得']]],
  ['ツール', [['P・N・E', 'ペン・鉛筆・消しゴム'], ['X', '消しゴムと前のツールを切り替え'], ['G・U・T', '塗りつぶし・図形・文字'], ['Shift+U', '図形の種類を切り替え'], ['V・C・H', '選択・カメラワーク・移動'], ['スペース（押している間）', '移動'], ['S', '色・太さ・濃さ'], ['[ ・ ]', '太さ'], ['Shift+[ ・ Shift+]', '濃さ'], ['1〜5', '色を選ぶ'], ['I ・ Alt+クリック', '色を取得']]],
  ['編集', [['Ctrl+Z', '元に戻す'], ['Ctrl+Y ・ Ctrl+Shift+Z', 'やり直す'], ['Ctrl+A', 'すべて選択'], ['Delete', '選んだ所を削除'], ['Ctrl+Delete', 'レイヤーの線をすべて削除'], ['矢印キー', '選んだ所を移動'], ['↑・↓（選択していないとき）', 'レイヤーを選ぶ'], ['Shift+L', 'レイヤーを追加']]],
  ['コマ', [[', ・ .', '前・次のコマ'], ['Shift+N', '新しいコマ'], ['Ctrl+D', 'コマを複製'], ['Enter', '続けて再生'], ['O', '前のコマを薄く表示'], ['M', 'コマの情報']]],
  ['表示', [['Ctrl++ ・ Ctrl+-', '拡大・縮小'], ['0', '全体を表示'], ['L ・ F', 'レイヤー・コマの並び'], ['Shift+F', 'メニューを隠す・表示'], ['?', '操作の一覧'], ['Esc', '閉じる']]]];
function bind() {
  const cv = D.cv, el = D.el, off = D.off = [], on = (t, k, f, o) => { t.addEventListener(k, f, o); off.push(() => t.removeEventListener(k, f, o)); };
  const held = () => { const at = D.heldAt; if (D.live) end(D.live.pid, true); D.tap = null; pickColor(...at); };
  const down = (ev) => {
    if (!D.doc || D.busy || D.closing) return; ev.preventDefault(); D.rect = cv.getBoundingClientRect(); try { cv.setPointerCapture(ev.pointerId); } catch { /* 取り込めなくても描ける */ }
    if (!D.pn.hidden && slim()) lineUi(D, false); // 狭い画面では、描き始めたら閉じる
    const had = !!D.ta; if (had) endText(); else el.focus({ preventScroll: true });
    if (ev.pointerType === 'pen') { D.penAt = performance.now(); clearTimeout(D.lp); if (D.ge) D.ge.ok = false; ask(D, false); if (!D.pen) { D.pen = true; if (!D.pp.hidden) press(D, true); } }
    const [x, y] = loc(D, ev), pen = [...D.P.values()].some((p) => p.t === 'pen'); D.P.set(ev.pointerId, { t: ev.pointerType, x, y });
    if (ev.pointerType === 'touch') {
      if (pen) return; // ペンで描いている間は、手のひらや指を無視する
      D.heldAt = pt(ev); gDown(D, ev, x, y, held);
      if (touches(D).length > 1) { if (D.live && D.live.touch) end(D.live.pid, true); D.tap = D.las = D.camd = null; if (D.drag) { D.sel.m = D.drag.m; D.drag = null; } D.pan = 'touch'; D.pin = null; dirty(); return; }
      if (!finger(D) || tool() === 'hand') { if (tool() !== 'hand') ask(D, true); D.pan = 'touch'; D.pin = null; return; }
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
    if (!D.doc) return; if (!D.P.size) D.rect = cv.getBoundingClientRect(); const p = D.P.get(ev.pointerId), [x, y] = loc(D, ev);
    if (ev.pointerType === 'pen') D.penAt = performance.now(); if (ev.pointerType === 'touch') gMove(D, ev, x, y); if (ev.pointerType !== 'touch') { D.hov = [x, y]; D.eraHov = isEra(ev); dirty(); } else D.hov = null;
    if (!p) return; const px = p.x, py = p.y; p.x = x; p.y = y;
    if (D.las && D.las.pid === ev.pointerId) { const q = pt(ev), z = D.las.P[D.las.P.length - 1]; if (Math.hypot(q[0] - z[0], q[1] - z[1]) * D.v.s > 3) D.las.P.push(q); dirty(); return; }
    if (D.drag && D.drag.pid === ev.pointerId) { pull(ev); return; }
    if (D.camd && D.camd.pid === ev.pointerId) { camPull(ev); return; }
    if (D.live && D.live.pid === ev.pointerId) {
      if (isShape(D.live.k.t)) { shapeTo(D.live, ev); dirty(); return; }
      let c = ev.getCoalescedEvents ? ev.getCoalescedEvents() : []; if (!c.length) c = [ev]; meter(D, ev, add(D, ev, c, D.live));
      if (D.live.k.t === 'era') eraLive(D.live); else { const L = D.live, n = L.k.p.length, f = ev.getPredictedEvents ? ev.getPredictedEvents().slice(0, 2) : []; L.more = [];
        for (const q of f.length ? f : [ev]) { const [a, b] = loc(D, q); L.more.push(Math.round((a - D.v.x) / D.v.s * 10), Math.round((b - D.v.y) / D.v.s * 10), L.k.p[n - 2], L.k.p[n - 1]); } }
      dirty(); return;
    }
    if (D.pan === ev.pointerId) { D.v.x += x - px; D.v.y += y - py; hold(); return; }
    if (D.pan === 'touch' && p.t === 'touch') {
      const T = touches(D).slice(0, 2), m = T.length > 1 ? { x: (T[0].x + T[1].x) / 2, y: (T[0].y + T[1].y) / 2, d: Math.hypot(T[0].x - T[1].x, T[0].y - T[1].y), n: 2 } : { x: T[0].x, y: T[0].y, d: 0, n: 1 }, o = D.pin; D.pin = m;
      if (!o || o.n !== m.n) return; D.v.x += m.x - o.x; D.v.y += m.y - o.y; if (o.d > 8 && m.d > 8) zoom(m.d / o.d, m.x, m.y); else hold();
    }
  };
  const up = (ev, cancel) => { if (!D.P.has(ev.pointerId)) return; D.P.delete(ev.pointerId);
    if (D.las && D.las.pid === ev.pointerId) { const P = D.las.P; D.las = null; if (!cancel) select(P); }
    if (D.drag && D.drag.pid === ev.pointerId) { if (cancel) D.sel.m = D.drag.m; D.drag = null; }
    if (D.camd && D.camd.pid === ev.pointerId) { const v = D.camd.v; D.camd = null; if (!cancel) setCard({ cam: v }); }
    if (D.tap && D.tap.pid === ev.pointerId) { const a = D.tap, [x, y] = pt(ev); D.tap = null; if (!cancel && x >= 0 && y >= 0 && x < D.doc.w && y < D.doc.h) { if (a.t === 'fill') fillAt(x, y); else textAt(x, y); } }
    if (D.live && D.live.pid === ev.pointerId) end(ev.pointerId, cancel, cancel ? null : ev); if (D.pan === ev.pointerId) D.pan = null; if (D.pan === 'touch') { D.pin = null; if (!touches(D).length) D.pan = null; } if (ev.pointerType === 'touch') gUp(D, cancel, act); else if (ev.pointerType === 'pen') D.penAt = performance.now(); dirty(); };
  on(cv, 'pointerdown', down); on(cv, 'pointermove', move); on(cv, 'pointerup', (e) => up(e, false)); on(cv, 'pointercancel', (e) => up(e, e.pointerType === 'touch')); on(cv, 'pointerleave', () => { D.hov = null; dirty(); });
  on(el, 'contextmenu', (e) => e.preventDefault()); for (const k of ['touchstart', 'touchmove']) on(cv, k, (e) => e.preventDefault(), { passive: false }); for (const k of ['gesturestart', 'gesturechange']) on(el, k, (e) => e.preventDefault(), { passive: false });
  on(D.box, 'wheel', (e) => { if (e.target.closest('.ydp')) return; e.preventDefault(); if (!D.doc || D.live) return; const r = cv.getBoundingClientRect(), u = e.deltaMode ? 30 : 1; if (e.ctrlKey || e.metaKey || !(e.shiftKey || (e.deltaX && !e.deltaMode))) zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * u)) * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top); else { D.v.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * u; D.v.y -= (e.shiftKey ? 0 : e.deltaY) * u; hold(); } }, { passive: false });
  const act = {
    close, undo: () => { if (D.live) return; if (D.ta) endText(true); else if (D.sel) { D.sel = D.drag = null; ui(); dirty(); } else step(-1); }, redo: () => { if (!D.sel && !D.ta) step(1); },
    finger: () => { D.set.fg = 'on'; keep(); ask(D, false); if (!D.pp.hidden) press(D, true); }, clr: () => { D.sel = null; if (!blank(lay())) commit({ t: 'clr' }); },
    lay: () => { const on = D.ly.hidden; press(D, false); if (innerWidth < 900) lineUi(D, false); D.nf.hidden = true; D.ly.hidden = !on; D.set.lay = on; keep(); ui(); },
    flow: () => { D.fw.hidden = !D.fw.hidden; D.set.flow = !D.fw.hidden; D.sig = ''; if (D.fw.hidden) D.nf.hidden = true; keep(); ui(); }, info: () => { const on = D.nf.hidden; press(D, false); if (innerWidth < 900) lineUi(D, false); D.ly.hidden = true; D.nf.hidden = !on; info(); ui(); }, onion: () => { D.set.onion = !D.set.onion; keep(); under(); ui(); dirty(); },
    to: (id) => { if (id === (D.id || '')) return; hop(() => load(id)); }, dup: () => hop((me) => { const n = me.id && me.h.dup(me.id); return n && load(n); }), mvl: () => mv(-1), mvr: () => mv(1),
    play: () => hop((me) => { ui(); if (me.id) me.after = null; play(me.h, me.id || me.after); }), cam: () => pick('cam'),
    lsel: (id) => { endText(); drop0(); D.act = id; ui(); dirty(); }, leye: (id) => { endText(); drop0(); change(D.doc.L.map((l) => { if (l.id !== id) return l; const { h, ...o } = l; return h ? o : { ...o, h: 1 }; })); },
    ladd: () => { endText(); drop0(); const L = D.doc.L, i = L.indexOf(lay()); if (L.length >= MAXL) return; let n = L.length + 1; while (L.some((l) => l.n === 'レイヤー ' + n)) n++; const l = { id: 'l' + Date.now().toString(36), n: 'レイヤー ' + n, s: [] }; change([...L.slice(0, i + 1), l, ...L.slice(i + 1)], l.id); },
    ldel: () => { endText(); D.sel = null; const L = D.doc.L, i = L.indexOf(lay()); if (L.length < 2) return; const N = L.filter((_, j) => j !== i); change(N, N[Math.max(0, i - 1)].id); },
    lup: () => swap(1), ldn: () => swap(-1), sdup: copy, sdel: () => drop0(true), sok: () => drop0(), sflip: () => { const [x, y] = mid(); warp(about(x, y, -1, 1, 0)); }, sall: () => { if (can()) select([[0, 0], [D.doc.w, 0], [D.doc.w, D.doc.h], [0, D.doc.h]]); },
    fill: () => pick('fill'), shape: () => pick('shape'), text: () => pick('text'), sel: () => pick('sel'), press: () => press(D), prev: () => go(-1), next: () => go(1), add: () => go(0), zi: () => zoom(1.25), zo: () => zoom(0.8), fit, pen: () => pick('pen'), pencil: () => pick('pencil'), era: () => pick('era'), hand: () => pick('hand'),
  };
  act.keys = () => helpUi(D, D.kh.hidden, KEYS); act.bare = () => { const on = el.classList.toggle('ydbr'); el.querySelector('[data-yd=bare]').hidden = !on; if (on) { press(D, false); D.kh.hidden = true; } };
  act.line = () => { if (D.set[D.set.tool]) lineUi(D); };
  act.dirty = dirty; act.canUndo = () => !!D.sel || D.hi > 0; act.canRedo = () => !D.sel && D.hi < D.H.length - 1;
  act.wipe = () => { drop0(); act.clr(); };
  const mv = (d) => { if (!D.id || D.busy) return; D.h.move(D.id, d); under(); ui(); };
  const swap = (d) => { endText(); drop0(); const L = [...D.doc.L], i = L.indexOf(lay()), j = i + d; if (!L[j]) return; [L[i], L[j]] = [L[j], L[i]]; change(L); };
  for (const k of ['line', 'arrow', 'rect', 'oval']) act['k-' + k] = () => { D.set.shape.k = k; keep(); ui(); };
  on(el, 'click', (e) => { const b = e.target.closest('[data-yd],[data-ydc]'); if (!b || b.disabled || (!D.doc && b.dataset.yd !== 'close')) return; if (b.dataset.ydc) { D.set[D.set.tool].c = b.dataset.ydc; if (D.ta) { D.tk.k = { ...D.tk.k, c: b.dataset.ydc }; fitText(); D.ta.focus(); } keep(); ui(); if (slim() && !D.ta) lineUi(D, false); return; } if (D.busy && b.dataset.yd !== 'close') return; act[b.dataset.yd](b.dataset.l); });
  on(el, 'input', (e) => {
    const t = e.target, s = D.set; if (t === D.ta) return; if (t.type === 'range') fillRange(t.parentNode);
    if (t.dataset.ydf || t.dataset.ydcam !== undefined) return;
    if (t.dataset.ydv) { if (t.dataset.ydv === 'o') t.nextElementSibling.textContent = t.value + '%'; const A = lay(), v = t.dataset.ydv === 'o' ? { o: +t.value / 100 } : { n: t.value.trim() || A.n }; D.doc.L = D.doc.L.map((l) => (l === A ? { ...l, ...v } : l)); D.lv = true; dirty(); return; }
    lineInput(D, t); if (D.ta && t.dataset.ydr === 's') { D.tk.k = { ...D.tk.k, s: s.text.s }; fitText(); }
    keep(); dirty();
  });
  on(el, 'change', (e) => {
    const t = e.target, k = t.dataset.ydf; if (t.dataset.ydcam !== undefined) { if (t.value === 'own') return; const c = CAMS.find((x) => x[0] === t.value); setCard({ cam: c ? [...c[2]] : undefined }); D.el.focus({ preventScroll: true }); return; } if (!k) return;
    if (k === 'third' || k === 'safe') { D.set[k] = t.checked; keep(); dirty(); } else if (k === 'rt') ratio(t.value); else if (k === 'sec') { const v = secOf(t.value); t.value = v; setCard({ sec: v }); } else setCard({ [k]: t.value });
  });
  on(el, 'change', (e) => { if (!e.target.dataset.ydv || !D.lv) return; D.lv = false; const L = D.doc.L, n = e.target.dataset.ydv === 'n'; change(L); if (!n) return; const b = D.ly.querySelector('.on .ydnm'); if (b) b.textContent = lay().n; });
  const near = (d) => { const L = D.doc.L, l = L[L.indexOf(lay()) + d]; if (l) { act.lsel(l.id); note(D, 'レイヤー：' + (l.n || 'レイヤー')); } };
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
    else f = { p: act.pen, b: act.pen, n: act.pencil, e: act.era, g: act.fill, u: act.shape, t: act.text, v: act.sel, l: act.lay, f: act.flow, c: act.cam, ...(D.sel ? { delete: act.sdel, backspace: act.sdel, arrowleft: () => warp([1, 0, 0, 1, e.shiftKey ? -10 : -1, 0]), arrowright: () => warp([1, 0, 0, 1, e.shiftKey ? 10 : 1, 0]), arrowup: () => warp([1, 0, 0, 1, 0, e.shiftKey ? -10 : -1]), arrowdown: () => warp([1, 0, 0, 1, 0, e.shiftKey ? 10 : 1]) } : { arrowup: () => near(1), arrowdown: () => near(-1) }), h: act.hand, 0: fit, pageup: act.prev, pagedown: act.next, ',': act.prev, '.': act.next, o: act.onion, m: act.info, s: act.line, enter: act.play, i: () => { if (D.hov) pickColor((D.hov[0] - D.v.x) / D.v.s, (D.hov[1] - D.v.y) / D.v.s); }, x: () => { const t = D.set.tool; if (t === 'era') pick(D.last || 'pen'); else { D.last = t; pick('era'); } }, '?': act.keys, escape: () => (!D.kh.hidden ? helpUi(D, false) : el.classList.contains('ydbr') ? act.bare() : D.sel ? act.sok() : !D.pp.hidden ? press(D, false) : !D.pn.hidden ? lineUi(D, false) : close()) }[k];
    if (f) { e.preventDefault(); if (!D.busy) f(); }
  }, true);
  on(window, 'keyup', (e) => { if (e.key === ' ' && D.hold) { D.hold = null; ui(); dirty(); } }, true); on(window, 'blur', () => { D.hold = null; ui(); });
}
