// @ts-nocheck
// 絵コンテとボードで共通の部品：道具の設定、線の設定のパネル、筆圧、指のジェスチャー、操作の一覧
// D は開いている画面。el（全体）・set（設定）・v（表示位置）・P（触れている指とペン）・rect・pn・pp・st・kh を持つ
import { bySpeed, curve, realPressure } from './stroke';

/* ---------- 設定 ---------- */
export const COL = ['#26282b', '#8b9097', '#d6d8da', '#d0342c', '#4a8fd0'];
export const DEF = { tool: 'pen', pen: { s: 6, o: 1, c: COL[0] }, pencil: { s: 5, o: 1, c: COL[0] }, era: { s: 40 }, fill: { s: 6, o: 1, c: COL[2] }, shape: { s: 6, o: 1, c: COL[0], k: 'arrow' }, text: { s: 40, o: 1, c: COL[0] }, lay: null, flow: null, onion: false, third: false, safe: false, rt: '16:9', cc: '#2f9e58', k: 3, pr: true, fg: '' };
export const loadSet = (key, DEF0 = DEF) => { try { const j = JSON.parse(localStorage.getItem(key) || '{}'); return { ...DEF0, ...j, pen: { ...DEF0.pen, ...j.pen }, pencil: { ...DEF0.pencil, ...j.pencil }, era: { ...DEF0.era, ...j.era }, fill: { ...DEF0.fill, ...j.fill }, shape: { ...DEF0.shape, ...j.shape }, text: { ...DEF0.text, ...j.text } }; } catch { return JSON.parse(JSON.stringify(DEF0)); } };

export const I = {
  help: '<path d="M8.500 9a3.500 3.500 0 116 2.500c-1.200 1-2.500 1.500-2.500 3.500"/><path d="M12 18.500v.500"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', pen: '<path d="M4 20l1.2-4.6L16.4 4.2l3.4 3.4L8.6 18.8z"/><path d="M14 6.6l3.4 3.4"/>', pencil: '<path d="M8 3h8v12l-4 6-4-6z"/><path d="M8 15h8M12 3v9"/>',
  era: '<path d="M9 19l-5-5 9.500-9.500 6 6L11 19z"/><path d="M8.600 9.400l6 6M9 19h11"/>', hand: '<path d="M12 3v18M3 12h18M12 3l-2.500 2.500M12 3l2.500 2.500M12 21l-2.500-2.500M12 21l2.500-2.500M3 12l2.500-2.500M3 12l2.500 2.500M21 12l-2.500-2.500M21 12l-2.500 2.500"/>',
  fill: '<path d="M11 4l8 8-7.500 7.500a1.500 1.500 0 01-2.100 0L4 14.100a1.500 1.500 0 010-2.100z"/><path d="M4 13h14M9 2l4 4"/><path d="M21 15.500s1.500 2 1.500 3a1.500 1.500 0 01-3 0c0-1 1.500-3 1.500-3z"/>', shape: '<rect x="3.500" y="3.500" width="11" height="11"/><circle cx="15" cy="15" r="6"/>', text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>', sel: '<path d="M12 4c5 0 8.500 2.500 8.500 6S17 16 12 16s-8.500-2.500-8.500-6S7 4 12 4z"/><path d="M8 15.500c-2.500.5-3 3 .5 4.500"/>',
  line: '<path d="M4 20L20 4"/>', arrow: '<path d="M4 20L20 4M11 4h9v9"/>', rect: '<rect x="4" y="5" width="16" height="14"/>', oval: '<ellipse cx="12" cy="12" rx="9" ry="7"/>',
  lay: '<path d="M12 4l9 5-9 5-9-5zM3 14l9 5 9-5"/>', eye: '<path d="M2 12s3.600-6 10-6 10 6 10 6-3.600 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.800"/>', eyex: '<path d="M4 9.500c1.600 2.300 4.300 4 8 4s6.400-1.700 8-4M12 13.500V17M6.500 12.500L4.800 15.500M17.500 12.500l1.700 3"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>', dup: '<rect x="8" y="8" width="12" height="12"/><path d="M16 8V4H4v12h4"/>', flip: '<path d="M12 3v18M9 7L3 17h6zM15 7l6 10h-6z"/>', ok: '<path d="M4 12.500l5 5L20 6.500"/>',
  cam: '<path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4"/><rect x="8" y="8.500" width="8" height="7"/>', flow: '<rect x="3" y="5" width="18" height="14"/><path d="M3 9h18M3 15h18M9 9v6M15 9v6"/>', play: '<path d="M7 4.500v15l12-7.500z"/>', onion: '<rect x="3" y="4" width="13" height="10"/><rect x="8" y="10" width="13" height="10"/>', info: '<path d="M4 6h16M4 12h16M4 18h10"/>', left: '<path d="M20 12H5M11 6l-6 6 6 6"/>', right: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  un: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5 5 0 010 10h-4"/>', re: '<path d="M16 5l4 4-4 4"/><path d="M20 9H10a5 5 0 000 10h4"/>', clr: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', fit: '<path d="M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4"/>',
};
export const sv = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
export const btn = (a, k, t, x = '') => `<button type="button" class="ydi" data-yd="${a}" title="${t}" aria-label="${t.replace(/（.*/, '')}"${x}>${sv(k)}</button>`;


/** 指で描くか。選んでいないとき（''）は、開いてからペンを使うまでは描ける */
export const finger = (D) => (D.set.fg ? D.set.fg === 'on' : !D.pen);

/** スライダーの塗り。--rg は、つまみの位置（0〜1） */
export function fillRange(root) { for (const e of root.querySelectorAll('input[type=range]')) { const a = +e.min || 0, b = e.max === '' ? 100 : +e.max; e.style.setProperty('--rg', String(b > a ? Math.min(1, Math.max(0, (+e.value - a) / (b - a))) : 0)); } }

export const toSize = (v) => Math.max(1, Math.round(Math.pow(v / 100, 2) * 149 + 1)), fromSize = (s) => Math.round(Math.sqrt((s - 1) / 149) * 100);

/** 配色が暗いか（文字の色が明るいか）で見る */
export function darkOf(el) { const m = (getComputedStyle(el).color.match(/[\d.]+/g) || []).map(Number); return m[0] * 0.3 + m[1] * 0.6 + m[2] * 0.1 > 128; }
/** 今の道具の色・太さ・濃さを、ボタンとパネルに表示する */
export function lineSync(D) {
  const s = D.set, t = s.tool, el = D.el, q = (x) => el.querySelector(x), c = s[t], gap = t === 'fill';
  const rs = q('[data-ydr=s]'), ro = q('[data-ydr=o]'); rs.disabled = !c; ro.disabled = !c || c.o === undefined; rs.previousElementSibling.textContent = gap ? 'すき間' : t === 'text' ? '大きさ' : '太さ'; rs.parentNode.title = gap ? '線がとぎれていても、この幅までのすき間はふさがっているものとして塗ります' : ''; if (c) { rs.value = gap ? c.s * 5 : fromSize(c.s); rs.nextElementSibling.textContent = c.s + ' px'; if (c.o !== undefined) { ro.value = c.o * 100; ro.nextElementSibling.textContent = Math.round(c.o * 100) + '%'; } }
  const V = D.vis || ((x) => x), dk = !!D.vis, col = c && c.c, own = col && !COL.includes(col);
  if (el.dataset.col !== String(col) + s.cc + dk) { el.dataset.col = String(col) + s.cc + dk; q('.ydc').innerHTML = COL.map((x, i) => `<button type="button" data-ydc="${x}" style="background:${V(x)}" aria-label="${(dk ? ['白', 'グレー', '濃いグレー', '赤', '青'] : ['黒', 'グレー', '薄いグレー', '赤', '青'])[i]}" aria-pressed="${x === col}"${col ? '' : ' disabled'}></button>`).join('') + `<label style="background:${V(s.cc)}"${own ? ' class="on"' : ''} title="カスタムカラー"><input type="color" value="${s.cc}" aria-label="カスタムカラー"${col ? '' : ' disabled'}></label>`; }
  const pb = q('[data-yd=line]'); pb.disabled = !c; pb.firstChild.style.background = col ? V(col) : 'transparent'; pb.lastChild.textContent = c ? c.s + ' px' : ''; if (!c) lineUi(D, false);
}

/** 色・太さ・濃さのパネル。D.side は、同じ場所に出るほかのパネルを閉じる関数 */
export const slim = () => innerWidth < 1100 || matchMedia('(pointer:coarse)').matches;
export function lineUi(D, on) { on = on ?? D.pn.hidden; D.pn.hidden = !on; D.el.querySelector('[data-yd=line]').setAttribute('aria-expanded', on); if (!on) return; press(D, false); if (innerWidth < 900) { D.side?.(); } }
export function press(D, on) {
  const b = D.el.querySelector('[data-yd=press]'); on = on ?? D.pp.hidden; D.pp.hidden = !on; b.setAttribute('aria-expanded', on); if (!on) return; D.side?.(); D.pn.hidden = true; D.el.querySelector('[data-yd=line]').setAttribute('aria-expanded', false); lineSync(D);
  const s = D.set; D.pp.innerHTML = `<b>筆圧</b><label><input type="checkbox" data-ydk="pr"${s.pr ? ' checked' : ''}> 筆圧で太さと濃さを変える</label><label class="ydr">感度<input type="range" min="1" max="5" data-ydk="k" value="${6 - s.k}"><output>${['かたい', '少しかたい', '標準', '少しやわらかい', 'やわらかい'][5 - s.k]}</output></label><label><input type="checkbox" data-ydk="finger"${finger(D) ? ' checked' : ''}> 指で描く</label><label><input type="checkbox" data-ydk="ge"${gest(D) ? ' checked' : ''}> 指のジェスチャーを使う</label><p>ペンを使うと、「指で描く」は自動でオフになり、指は移動と拡大に使えます。描く画面を開き直すと、元に戻ります。</p><b>筆圧の確認</b><p>用紙に線を描くと、ここに表示されます。</p><div class="ydq"><i></i></div><p class="ydx">入力：なし</p>`;
  fillRange(D.pp);
}
export function meter(D, ev, pr) {
  if (D.pp.hidden) return; const x = D.pp.querySelector('.ydx'), i = D.pp.querySelector('.ydq i'); if (!x) return; i.style.width = Math.round(pr * 100) + '%';
  const n = { pen: 'ペン', touch: '指', mouse: 'マウス' }[ev.pointerType] || ev.pointerType, tl = tilt(ev);
  x.textContent = `入力：${n}　筆圧：${ev.pointerType === 'pen' && D.real ? Math.round(ev.pressure * 100) + '%' : '届いていません（速さで太さを変えています）'}${ev.pointerType === 'pen' && tl ? '　傾き：' + Math.round(tl) + '°' : ''}`;
}


export function ask(D, on) { const b = D.el.querySelector('.ydf'); clearTimeout(D.ft); b.hidden = !on; if (on) D.ft = setTimeout(() => { b.hidden = true; }, 6000); }

/* ---------- 入力 ---------- */
export const tilt = (ev) => { if (ev.altitudeAngle !== undefined && ev.pointerType === 'pen') return Math.min(90, Math.max(0, 90 - ev.altitudeAngle * 57.2958)); const a = Math.tan((ev.tiltX || 0) / 57.2958), b = Math.tan((ev.tiltY || 0) / 57.2958); return Math.min(90, Math.atan(Math.hypot(a, b)) * 57.2958); };
export const loc = (D, ev) => { const r = D.rect; return [ev.clientX - r.left, ev.clientY - r.top]; };
export const isEra = (ev) => ev.pointerType === 'pen' && (ev.button === 5 || (ev.buttons & 32) || ev.button === 2 || (ev.buttons & 2));
/* 1 回に届いた点（まとめて届いたものを含む）を線に足す。
   まとめて届いた点は、時刻が全部同じだったり、筆圧が 0 だったりする端末がある。速さは「1 回分の長さ ÷ 前回からの時間」で測り、筆圧の抜けは前後でつなぐ */
export function add(D, ev, list, L) {
  const v = D.v, at = (q) => { const [x, y] = loc(D, q); return [(x - v.x) / v.s, (y - v.y) / v.s]; }, isPen = ev.pointerType === 'pen', dt = Math.max(1, ev.timeStamp - L.at), from = L.pr;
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

/* ---------- 指のジェスチャー・操作の一覧 ---------- */
export const say = (D, t, bad) => { clearTimeout(D.sayT); D.st.textContent = t; D.st.classList.toggle('bad', !!bad); };
export function note(D, t) { say(D, t); D.sayT = setTimeout(() => { if (D.st.textContent === t) say(D, ''); }, 1500); }
export const touches = (D) => [...D.P.values()].filter((p) => p.t === 'touch');
const TAP = 350, SLOP = 14;
export const gest = (D) => D.set.ge !== false;
/** 指を置いたとき。held は、1 本指で長押ししたときにすること。手のひらの誤動作を防ぐため、ペンを使った直後と、接している面が大きいときは数えない */
export function gDown(D, ev, x, y, held) {
  const n = touches(D).length, now = performance.now(); clearTimeout(D.lp);
  if (n === 1) D.ge = { t: now, n: 1, ok: gest(D) && now - (D.penAt || -1e9) > 700, tap: true, v: { ...D.v }, fit: D.fit, P: new Map() };
  const G = D.ge; if (!G) return; G.n = Math.max(G.n, n); if (Math.max(ev.width || 0, ev.height || 0) > 70) G.ok = false; if (now - G.t > 250) G.tap = false; G.P.set(ev.pointerId, [x, y, x, y]);
  if (n === 1 && G.ok && D.set[D.set.tool]?.c) { D.lp = setTimeout(() => { if (D.ge !== G || G.n > 1 || !G.tap) return; G.ok = false; held(); }, 550); }
}
export function gMove(D, ev, x, y) { const G = D.ge, p = G && G.P.get(ev.pointerId); if (!p) return; p[2] = x; p[3] = y; if (G.tap && Math.hypot(x - p[0], y - p[1]) > SLOP) { G.tap = false; clearTimeout(D.lp); } }
/** 指を離したとき。すべて離れたら、何の操作だったかを決める */
export function gUp(D, cancel, act) {
  const G = D.ge; clearTimeout(D.lp); if (!G) return; if (cancel) G.ok = false; if (touches(D).length) return; D.ge = null; if (!G.ok || G.n < 2 || D.busy) return;
  const ms = performance.now() - G.t, back = () => { D.v = G.v; D.fit = G.fit; act.dirty(); };
  if (G.tap && ms < TAP) {
    back(); if (G.n === 2) { const un = act.canUndo(); act.undo(); note(D, un ? '元に戻しました' : '元に戻せる操作はありません'); }
    else if (G.n === 3) { const re = act.canRedo(); act.redo(); note(D, re ? 'やり直しました' : 'やり直せる操作はありません'); } else if (G.n === 4) act.bare();
  } else if (G.n === 3 && ms < 700) {
    const M = [...G.P.values()].map((p) => [p[2] - p[0], p[3] - p[1]]), dir = Math.sign(M[0][0]); if (M.length === 3 && M.every((m) => m[0] * dir > 50 && Math.abs(m[1]) < Math.abs(m[0]) * 0.6)) { back(); if (dir < 0) act.next?.(); else act.prev?.(); }
  }
}

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');
export function helpUi(D, on, KEYS) {
  const b = D.kh; b.hidden = !on; D.el.querySelector('.ydz [data-yd=keys]').setAttribute('aria-expanded', !!on); if (!on) { D.el.focus({ preventScroll: true }); return; }
  D.pp.hidden = true; D.el.querySelector('[data-yd=press]').setAttribute('aria-expanded', false);
  if (!b.innerHTML) b.innerHTML = `<div class="ydh"><b>操作の一覧</b>${btn('keys', 'close', '閉じる（Esc）')}</div><div class="ydkl">${KEYS.map(([t, L]) => `<section><b>${t}</b><dl>${L.map(([k, n]) => `<dt>${MAC ? k.replace(/Ctrl/g, '⌘').replace(/Alt/g, 'Option') : k}</dt><dd>${n}</dd>`).join('')}</dl></section>`).join('')}</div>`; b.querySelector('button').focus({ preventScroll: true });
}

/** パネルの入力（太さ・濃さ・カスタムカラー・筆圧の設定）を、設定に入れる */
export function lineInput(D, t) {
  const s = D.set, el = D.el;
    if (t.dataset.ydr === 's') { s[s.tool].s = s.tool === 'fill' ? Math.round(+t.value / 5) : toSize(+t.value); t.nextElementSibling.textContent = el.querySelector('.ydpb span').textContent = s[s.tool].s + ' px'; } else if (t.dataset.ydr === 'o') { s[s.tool].o = +t.value / 100; t.nextElementSibling.textContent = t.value + '%'; }
    else if (t.type === 'color') { s.cc = s[s.tool].c = t.value; t.parentNode.style.background = el.querySelector('.ydpb i').style.background = D.vis ? D.vis(t.value) : t.value; t.parentNode.classList.add('on'); el.querySelectorAll('[data-ydc]').forEach((b) => b.setAttribute('aria-pressed', 'false')); el.dataset.col = t.value + t.value + !!D.vis; }
    else if (t.dataset.ydk === 'k') { s.k = 6 - +t.value; t.nextElementSibling.textContent = ['かたい', '少しかたい', '標準', '少しやわらかい', 'やわらかい'][5 - s.k]; } else if (t.dataset.ydk === 'finger') { s.fg = t.checked ? 'on' : 'off'; ask(D, false); } else if (t.dataset.ydk) s[t.dataset.ydk] = t.checked;
}

/* ---------- 画面の部品 ---------- */
export const LINE_BTN = '<button type="button" class="ydpb" data-yd="line" title="色・太さ・濃さ（S）" aria-label="色・太さ・濃さ" aria-expanded="false"><i></i><span></span></button>';
export const LINE_PANEL = '<div class="ydp ydpn" hidden><div class="ydc"></div><label class="ydr"><span>太さ</span><input type="range" min="0" max="100" data-ydr="s"><output></output></label><label class="ydr"><span>濃さ</span><input type="range" min="5" max="100" step="5" data-ydr="o"><output></output></label><button type="button" class="b" data-yd="press" aria-expanded="false">筆圧と指の設定…</button></div>';
export const FINGER_ASK = '<div class="ydf" hidden><span>指は移動と拡大に使います</span><button type="button" class="b" data-yd="finger">指で描く</button></div>';
