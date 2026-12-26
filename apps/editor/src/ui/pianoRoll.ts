// @ts-nocheck
/* ピアノロール（docs/plugin-plan.md の「MIDI」M3）。オーディオページの下のパネルで、ミキサーと切り替えて使う。
   - 左に鍵盤、上に小節・拍の目盛り、真ん中にノート、下にベロシティ。canvas に描く
   - S.roll … 開いているクリップと見えている範囲。保存しない
   - 指の操作：何もない所のドラッグで移動、2 本指で拡大・縮小（横は時間、縦は鍵盤の高さ）、長押しでメニュー。選んだノートの右のつまみで長さ。
     範囲選択は道具（rng）を使う。スマホでは、道具を下の道具バーに出す（phone.ts の rollBar）
   - 操作：何もない所をダブルクリック（鉛筆ならドラッグ）で追加、ドラッグで移動、端で長さ、Alt でそろえずに動かす */
import { C, P, T, cEnd, cLen } from './project';
import { S } from './state';
import { E, audioInit, setProg, sync } from './engine';
import { HIST, changed, mark } from './store';
import { A, btn, ibt, h, ibtn, ic } from './util';
import { ACT } from './actions';
import { openCx, toast } from './menus';
import { draw, go } from './render';
import { nextStart } from './pointer';
import { atl, paintTrack } from './audioTl';
import { setPw, pw } from './panels';
import { midiTap } from './midiPlay';
import { midName, meter } from './midi';
import { wheelPx, wheelZoom } from './wheel';
import { keyOf } from './keys';
import { t as tn } from './i18n';
import { PHONE, touchUi } from './phone';
import { GRIDS, barSec, barSteps, beatSec, cleanNote, gridSec, isBlack, noteName, sortNotes } from '../core/midi';
import { INSTS, drumOf, isDrum } from '../core/synth';

var KW = 64, RH = 20, VH = 54, SEL = [], CLIPB = null, D = null, FOCUS = false, REF = null, G = { W: 0, H: 0 };
/** いまの道具（phone.ts の道具バー） */
export function rollTool() { return P0.tool; }
export function roll() { return S.roll || null; }
export function rollClip() { var r = S.roll, c = r && C(r.cid); return c && c.nt ? c : null; }
export function rollGone() { if (S.roll && !rollClip()) S.roll = null; }
var P0 = { grid: '16', snap: true, tool: 'sel', kh: 12, vel: 100 };
function pref() { if (!P0.on) { P0.on = 1; try { var o = JSON.parse(localStorage.getItem('matsuko.roll') || '{}'); ['grid', 'snap', 'kh'].forEach(function (k) { if (o[k] != null) P0[k] = o[k]; else if (k === 'kh' && touchUi()) P0.kh = 20; }); } catch (e) {} } return P0; }
function savePref() { try { localStorage.setItem('matsuko.roll', JSON.stringify({ grid: P0.grid, snap: P0.snap, kh: P0.kh })); } catch (e) {} }

/** クリップを開く（オーディオページの下のパネル） */
export function openRoll(id) {
  var c = C(id); if (!c || !c.nt) return;
  pref(); var L = c.nt, lo = 127, hi = 0; L.forEach(function (n) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); });
  if (lo > hi) { var dr = isDrum((T(c.tr) || {}).inst); lo = dr ? 36 : 55; hi = dr ? 51 : 76; }
  S.roll = { cid: id, t0: c.start, pps: null, top: Math.min(127, Math.round((lo + hi) / 2) + 11), fit: true }; SEL = []; REF = c.nt; FOCUS = true;
  S.sel = [id]; S.mxSel = c.tr; S.audRt = 'tr'; S.audLow = 'roll'; setPw('audMix', 1); if (PHONE) { S.phSheet = 'roll'; S.phPg = 'audio'; }
  if (S.page !== 'audio') go('audio'); else draw();
}
function ro(c) { var t = c && T(c.tr); return !t || t.lock; }

/* 音符の絵：全音符・2 分・4 分・8 分・16 分・32 分。3 連は右下に 3 を付ける（len：拍の数） */
function noteIc(k, len) {
  var tri = /t$/.test(k), b = tri ? len * 1.5 : len, f = Math.max(0, Math.round(-Math.log2(b))), i, x = tri ? 7.5 : 10;
  var o = b >= 4 ? '<path fill-rule="evenodd" d="M' + (x - 6) + ' 14a6 4 0 1 0 12 0a6 4 0 1 0-12 0zM' + (x - 2.6) + ' 14a2.6 2.9 0 1 1 5.2 0a2.6 2.9 0 1 1-5.2 0z"/>'
    : '<g transform="rotate(-22 ' + x + ' 18.5)"><path fill-rule="evenodd" d="M' + (x - 4.4) + ' 18.5a4.4 3.1 0 1 0 8.8 0a4.4 3.1 0 1 0-8.8 0z' + (b >= 2 ? 'M' + (x - 3.2) + ' 18.5a3.2 1.5 0 1 1 6.4 0a3.2 1.5 0 1 1-6.4 0z' : '') + '"/></g><path d="M' + (x + 2.7) + ' 2.5h1.5V17h-1.5z"/>';
  for (i = 0; i < f; i++) o += '<path d="M' + (x + 4.2) + ' ' + (2.5 + i * 3.9) + 'c.4 2.7 4.8 3.4 4.3 7.6c-.9-2.3-2.5-3-4.3-3.3z"/>';
  if (tri) o += '<text x="' + (x + 7) + '" y="23" font-size="10" font-weight="700" font-family="sans-serif">3</text>';
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + o + '</svg>';
}
/* ---- 組み立て ---- */
var TBX = 0;
export function rollPart(H) {
  pref(); rollGone(); var c = rollClip();
  if (!c) return '<div class="mu" style="padding:18px 16px">MIDI クリップをダブルクリックすると、ここにピアノロールが表示されます。</div>';
  /* 描き直しても、道具の帯の横の位置を保つ */
  setTimeout(function () { var q = document.querySelector('.prl-tb'); if (q) { q.scrollLeft = TBX; var on = q.querySelector('.prn .on'), o = on && on.getBoundingClientRect(), w = q.getBoundingClientRect(); if (o && o.right > w.right) q.scrollLeft += (o.right - w.right) * q.clientWidth / w.width + 24; q.onscroll = function () { TBX = q.scrollLeft; }; } paintRoll(); }, 0);
  var tb = function (k, i, l) { var on = P0.tool === k; return '<button class="ib' + (on ? ' on' : '') + '" aria-pressed="' + on + '" aria-label="' + l + '" title="' + l + '"' + A('prTool', k) + '>' + ic(i) + '</button>'; };
  var tc = touchUi(), eb = function (a, i, l) { return ibtn(i, l, a); };
  return '<div class="prl" data-prl><div class="prl-tb"><b class="prl-nm">' + h(midName(c)) + '</b><span class="mu">' + h(c.tr) + '</span>' + (PHONE ? '' : tb('sel', 'select', '選択') + tb('pen', 'pen', '鉛筆') + (tc ? tb('rng', 'marq', '範囲選択') + '<span class="vsep"></span>' + eb('prDel', 'trash', '削除') + ibt('複製', 'prDup', '', 's') + ibt('コピー', 'prCopy', '', 's') + ibt('貼り付け', 'prPaste', '', 's') : '') + '<span class="vsep"></span>') +
    '<button class="b s' + (P0.snap ? ' on' : '') + '" aria-pressed="' + !!P0.snap + '" title="Alt キーを押している間は、そろえずに動かせます"' + A('prSnap') + '>そろえる</button>' +
    '<span class="prn" role="group" aria-label="グリッド">' + GRIDS.map(function (g) { var on = g[0] === P0.grid; return '<button class="ib' + (on ? ' on' : '') + '" aria-pressed="' + on + '" aria-label="' + g[1] + '" title="' + g[1] + '"' + A('prGrid', g[0]) + '>' + noteIc(g[0], g[2]) + '</button>'; }).join('') + '</span>' +
    (PHONE ? '' : btn('クオンタイズ', 'prQuant', '', 's')) + '<span class="vsep"></span><label class="row" style="gap:6px">ベロシティ<input class="inp" type="number" min="1" max="127" step="1" data-in="prVel" aria-label="ベロシティ" style="width:62px"></label>' +
    '<span class="mu" data-prinfo></span><span class="grow"></span>' + ibtn('zin', '拡大', 'prZin') + ibtn('zout', '縮小', 'prZout') + ibtn('zfit', '全体を表示', 'prFit') + '</div>' +
    '<div class="prl-v" data-prv tabindex="0" aria-label="ピアノロール"><canvas data-prc></canvas></div></div>';
}

/* ---- 座標（px）と、時間（タイムラインの秒）・高さ ---- */
function xOf(t) { return KW + (t - S.roll.t0) * S.roll.pps; }
function tOf(x) { return S.roll.t0 + (x - KW) / S.roll.pps; }
function yOf(p) { return RH + (S.roll.top - p) * P0.kh; }
function pOf(y) { return Math.max(0, Math.min(127, Math.ceil(S.roll.top - (y - RH) / P0.kh))); }
function gridH() { return G.H - RH - VH; }
function clampView() {
  var r = S.roll, rows = gridH() / P0.kh; r.top = Math.max(Math.min(rows - 1, 127), Math.min(127, r.top)); r.t0 = Math.max(-0.02, r.t0);
}
function snapT(t, e) { if (!P0.snap || e && e.altKey) return Math.max(0, t); var g = gridSec(P0.grid, meter()); return Math.max(0, Math.round(t / g) * g); }
function floorT(t, e) { if (!P0.snap || e && e.altKey) return Math.max(0, t); var g = gridSec(P0.grid, meter()); return Math.max(0, Math.floor(t / g + 1e-6) * g); }

/* ---- 描く ---- */
export function paintRoll() {
  var box = document.querySelector('[data-prv]'), c = rollClip(); if (!box || !c) return;
  var cv = box.querySelector('canvas'), W = box.clientWidth, H = box.clientHeight, r = S.roll, dpr = Math.min(2, devicePixelRatio || 1); if (W < 100 || H < 60) return;
  var tc = touchUi(); RH = tc ? 28 : 20; VH = H < 230 ? 40 : tc ? 72 : 54; G.W = W; G.H = H; if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
  if (REF !== c.nt) { /* 元に戻す・共同編集で入れ替わったとき：同じノートを選び直す */ var ks = {}; SEL.forEach(function (n) { ks[n.p + '|' + n.t] = 1; }); SEL = c.nt.filter(function (n) { return ks[n.p + '|' + n.t]; }); REF = c.nt; }
  if (r.fit || !r.pps) { r.pps = Math.max(8, Math.min(1200, (W - KW - 16) / Math.max(cLen(c), 0.2))); r.t0 = c.start - 6 / r.pps; r.top = Math.round(r.top - 11 + gridH() / P0.kh / 2); r.fit = false; }
  clampView();
  var g = cv.getContext('2d'), st = getComputedStyle(box), v = function (n) { return st.getPropertyValue(n).trim(); }, bg = v('--bg2'), bg1 = v('--bg1'), ln = v('--ln'), dv = v('--dv'), tx = v('--tx'), mu = v('--mu'), lt = document.documentElement.dataset.theme === 'light';
  var col = lt ? '#c07a12' : '#f0a43b', sel = lt ? '#1a1a1a' : '#ffffff', kh = P0.kh, bot = H - VH, tr = T(c.tr) || {}, dr = isDrum(tr.inst), m = meter();
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.font = '10px ' + (st.fontFamily || 'sans-serif'); g.textBaseline = 'middle'; g.fillStyle = bg; g.fillRect(0, 0, W, H); g.save(); g.beginPath(); g.rect(0, RH, W, bot - RH); g.clip();
  for (var p = Math.min(127, Math.ceil(r.top)); p >= 0; p--) {
    var y = yOf(p); if (y > bot) break;
    if (isBlack(p) && !dr) { g.fillStyle = lt ? 'rgba(0,0,0,.055)' : 'rgba(0,0,0,.24)'; g.fillRect(KW, y, W - KW, kh); }
    g.fillStyle = dv; g.fillRect(KW, y + kh - 1, W - KW, 1); if (p % 12 === 0) { g.fillStyle = mu; g.globalAlpha = .55; g.fillRect(KW, y + kh - 1, W - KW, 1); g.globalAlpha = 1; }
  }
  g.restore();
  /* 線の間隔は、選んだ音符の長さ。拍の線は、選んだ音符がちょうど拍に収まるときだけ強くする（2 分音符なら、1 拍ごとの線は出さない）。
     縮小して細かくなりすぎるときは、2 倍ずつ間引く */
  var b = barSteps(m, r.pps), bar = barSec(m), be = beatSec(m), fine = gridSec(P0.grid, m), fit = Math.abs(be / fine - Math.round(be / fine)) < 1e-6 && be / fine > .99; while (fine * r.pps < 6) fine *= 2;
  var lines = function (st0, a, w) { g.fillStyle = mu; g.globalAlpha = a; for (var i = Math.max(0, Math.floor(r.t0 / st0)); ; i++) { var x = xOf(i * st0); if (x > W) break; if (x >= KW) g.fillRect(Math.round(x), RH, w, H - RH); } g.globalAlpha = 1; };
  lines(fine, .24, 1); if (fit && be * r.pps > 5) lines(be, .26, 1); if (bar * r.pps > 5) lines(bar, .5, 1);
  /* クリップの外は暗く */
  g.fillStyle = lt ? 'rgba(0,0,0,.10)' : 'rgba(0,0,0,.42)'; var xa = xOf(c.start), xb = xOf(cEnd(c)); if (xa > KW) g.fillRect(KW, RH, xa - KW, H - RH); if (xb < W) g.fillRect(Math.max(KW, xb), RH, W, H - RH);
  /* ノート */
  g.save(); g.beginPath(); g.rect(KW, RH, W - KW, H - RH); g.clip();
  c.nt.forEach(function (n) {
    var x = xOf(c.start + n.t - c.in), w = Math.max(3, n.d * r.pps), y = yOf(n.p); if (x + w < KW || x > W) return; var on = SEL.indexOf(n) >= 0, vh = (VH - 8) * n.v / 127;
    if (y > RH - kh && y < bot) {
      var h2 = Math.min(kh - 1, bot - y); g.fillStyle = col; g.globalAlpha = .4 + .6 * n.v / 127; g.fillRect(x, y, w - 1, h2); g.globalAlpha = 1;
      g.strokeStyle = on ? sel : lt ? 'rgba(0,0,0,.45)' : 'rgba(0,0,0,.55)'; g.lineWidth = on ? 1.6 : 1; g.strokeRect(x + .5, y + .5, w - 2, h2 - 1);
      if (kh >= 11 && w > 26 && !dr) { g.fillStyle = '#1a1a1a'; g.fillText(noteName(n.p), x + 4, y + kh / 2); }
    }
  });
  /* ベロシティ */
  g.fillStyle = bg1; g.fillRect(KW, bot, W - KW, VH); g.fillStyle = ln; g.fillRect(0, bot, W, 1);
  c.nt.forEach(function (n) { var x = xOf(c.start + n.t - c.in); if (x < KW - 6 || x > W) return; var on = SEL.indexOf(n) >= 0, vh = (VH - 8) * n.v / 127; g.fillStyle = on ? sel : col; g.fillRect(x, H - vh, 3, vh); g.fillRect(x - 1, H - vh - 2, 5, 4); });
  if (D && D.k === 'box' && D.x1 != null) { g.strokeStyle = tx; g.lineWidth = 1; g.globalAlpha = .8; g.strokeRect(Math.min(D.x0, D.x1) + .5, Math.min(D.y0, D.y1) + .5, Math.abs(D.x1 - D.x0), Math.abs(D.y1 - D.y0)); g.globalAlpha = 1; }
  /* 指：選んだノートの右に、長さのつまみを出す */
  if (tc) SEL.forEach(function (n) { var q = gripAt(c, n), y = yOf(n.p) + kh / 2; if (y < RH || y > bot || SEL.length > 40) return; g.fillStyle = sel; g.fillRect(q - 11, y - 1, 6, 2); g.beginPath(); g.arc(q, y, 7, 0, 7); g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.stroke(); });
  g.restore();
  /* 鍵盤（ドラムは音の名前） */
  g.fillStyle = bg1; g.fillRect(0, 0, KW, H); g.save(); g.beginPath(); g.rect(0, RH, KW, bot - RH); g.clip();
  for (p = Math.min(127, Math.ceil(r.top)); p >= 0; p--) {
    y = yOf(p); if (y > bot) break; var hit = D && D.key === p;
    if (dr) { var dn = drumOf(p); g.fillStyle = hit ? col : dn ? dv : bg1; g.fillRect(0, y, KW - 1, kh - 1); if (dn && kh >= 9) { g.fillStyle = tx; g.fillText(tn(dn.n), 3, y + kh / 2, KW - 6); } continue; }
    g.fillStyle = hit ? col : isBlack(p) ? '#2b2b2b' : '#f2f2f2'; g.fillRect(0, y, isBlack(p) ? KW * .62 : KW - 1, kh - (isBlack(p) ? 0 : 1)); if (isBlack(p)) { g.fillStyle = '#f2f2f2'; g.fillRect(KW * .62, y, KW * .38 - 1, kh); g.fillStyle = '#c9c9c9'; g.fillRect(KW * .62, y + kh / 2, KW * .38 - 1, 1); }
    if (p % 12 === 0 && kh >= 8) { g.fillStyle = '#444'; g.fillText(noteName(p), KW - 24, y + kh / 2); }
  }
  g.restore(); g.fillStyle = mu; g.fillText(tn('ベロシティ'), 8, bot + VH / 2);
  /* 目盛り */
  g.fillStyle = bg1; g.fillRect(KW, 0, W - KW, RH); g.fillStyle = ln; g.fillRect(0, RH - 1, W, 1); g.fillStyle = tx;
  for (var i = Math.max(0, Math.floor(r.t0 / b.major)); ; i++) { var x = xOf(i * b.major); if (x > W) break; if (x < KW) continue; var q = Math.round(i * b.major / be), br = Math.floor(q / m.n), bt = q % m.n; g.fillStyle = mu; g.fillRect(Math.round(x), RH - 7, 1, 7); g.fillStyle = tx; g.fillText(br + 1 + (bt ? '.' + (bt + 1) : ''), x + 4, RH / 2); }
  var hx = xOf(S.t.edit); if (hx >= KW && hx <= W) { g.fillStyle = '#ff453a'; g.fillRect(hx, 0, 1.5, H); }
  var inf = document.querySelector('[data-prinfo]'), ve = document.querySelector('[data-in="prVel"]'); if (inf) inf.textContent = SEL.length ? SEL.length + ' 個を選択' : '';
  if (ve && document.activeElement !== ve) { ve.value = SEL.length ? Math.round(SEL.reduce(function (a, n) { return a + n.v; }, 0) / SEL.length) : P0.vel; }
}
var RAF = 0;
function repaint() { if (RAF) return; RAF = requestAnimationFrame(function () { RAF = 0; paintRoll(); }); }
/** 再生位置が動いたとき（audioTlInput.ts から） */
export function rollHead(t, follow) {
  if (!rollClip() || !document.querySelector('[data-prv]')) return; var r = S.roll; if (!r.pps) return;
  if (follow) { var x = xOf(t), c = rollClip(); if (t >= c.start && t < cEnd(c) && (x > G.W - 20 || x < KW)) r.t0 = t - 20 / r.pps; }
  repaint();
}

/* ---- 編集 ---- */
/** 変える前：記録して、ノートの写しを作る（選んでいるものも写しに付け替える） */
function begin(c) { mark(); var old = c.nt; c.nt = old.map(function (n) { return { p: n.p, t: n.t, d: n.d, v: n.v }; }); SEL = SEL.map(function (n) { return c.nt[old.indexOf(n)]; }).filter(Boolean); REF = c.nt; }
function cancel(c, old) { HIST.pop(); SEL = SEL.map(function (n) { return old[c.nt.indexOf(n)]; }).filter(Boolean); c.nt = old; REF = old; }
function commit(c) {
  /* 値を丸める。クリップの終わりより後ろまで伸びていたら、小節の終わりまでクリップも伸ばす */
  c.nt.forEach(function (n) { Object.assign(n, cleanNote(n)); }); c.nt = sortNotes(c.nt.slice()); REF = c.nt;
  var end = SEL.reduce(function (a, n) { return Math.max(a, n.t + n.d); }, 0); if (end > c.out + 1e-4) { var bar = barSec(meter()), e = c.start + end - c.in, to = Math.min(Math.ceil(e / bar - 1e-3) * bar, nextStart(c)); if (to > cEnd(c)) c.out = Math.round((to - c.start + c.in) * 1e5) / 1e5; }
  changed(); sync(S.t.edit, E.playing);
}
function edit(fn) { var c = rollClip(); if (!c) return; if (ro(c)) return toast('ロックされたトラックは編集できません'); begin(c); if (fn(c) === false) { HIST.pop(); return; } commit(c); }
function del() { if (!SEL.length) return; edit(function (c) { c.nt = c.nt.filter(function (n) { return SEL.indexOf(n) < 0; }); SEL = []; }); }
function quant() { edit(function (c) { var g = gridSec(P0.grid, meter()), L = SEL.length ? SEL : c.nt, of = c.start - c.in; if (!L.length) return false; L.forEach(function (n) { n.t = Math.round((n.t + of) / g) * g - of; }); }); }
function shift(dt, dp) { if (!SEL.length) return; edit(function () { SEL.forEach(function (n) { n.t += dt; n.p = Math.max(0, Math.min(127, n.p + dp)); }); }); if (dp && !E.playing) tapN(SEL[0]); }
function copy() { if (!SEL.length) return; var t0 = Math.min.apply(null, SEL.map(function (n) { return n.t; })), t1 = Math.max.apply(null, SEL.map(function (n) { return n.t + n.d; })); CLIPB = { L: SEL.map(function (n) { return { p: n.p, t: n.t - t0, d: n.d, v: n.v }; }), len: t1 - t0 }; }
function put(L, t) { edit(function (c) { SEL = L.map(function (n) { return { p: n.p, t: n.t + t, d: n.d, v: n.v }; }); c.nt = c.nt.concat(SEL); }); }
function paste() { var c = rollClip(); if (!CLIPB || !c) return; put(CLIPB.L, Math.max(c.in, S.t.edit - c.start + c.in)); }
function dup() { if (!SEL.length) return; var keep = CLIPB, t0 = Math.min.apply(null, SEL.map(function (n) { return n.t; })); copy(); var g = gridSec(P0.grid, meter()), len = P0.snap ? Math.ceil(CLIPB.len / g - 1e-3) * g : CLIPB.len; put(CLIPB.L, t0 + len); CLIPB = keep; }
function tapN(n) { var c = rollClip(); if (!c) return; audioInit(); midiTap(c.tr, n.p, n.v, Math.min(0.5, Math.max(0.12, n.d || 0.2))); }

/* 長さのつまみの横の位置（指で操作するとき） */
function gripAt(c, n) { return xOf(c.start + n.t + n.d - c.in) + 11; }
/* 指：つまみ → ノートの中 → 近くのノート（低い鍵盤でも押せるように、上下左右に余裕を見る） */
function hitT(c, x, y) {
  var best = null, bd = 22, kh = P0.kh; SEL.forEach(function (n) { var d = Math.hypot(gripAt(c, n) + 3 - x, yOf(n.p) + kh / 2 - y); if (d < bd) { bd = d; best = n; } }); var ht = hitN(c, x, y); /* 短いノートでも動かせるように、選んだノートの上ではノートを優先する */
  if (best && !(ht && SEL.indexOf(ht.n) >= 0)) return { n: best, side: 'r' };
  if (ht) return { n: ht.n, side: '' };
  bd = 1; c.nt.forEach(function (n) { var a = xOf(c.start + n.t - c.in), b = a + n.d * S.roll.pps, dx = Math.max(a - x, x - b, 0) / 12, dy = Math.max(yOf(n.p) - y, y - yOf(n.p) - kh, 0) / Math.max(1, (30 - kh) / 2), d = Math.max(dx, dy); if (d < bd) { bd = d; best = n; } }); return best && { n: best, side: '' };
}
function hitN(c, x, y) {
  for (var i = c.nt.length - 1; i >= 0; i--) { var n = c.nt[i], a = xOf(c.start + n.t - c.in), b = a + Math.max(5, n.d * S.roll.pps), ny = yOf(n.p); if (x >= a - 2 && x <= b + 2 && y >= ny && y < ny + P0.kh) return { n: n, side: b - a > 14 ? (x > b - 6 ? 'r' : x < a + 5 ? 'l' : '') : x > b - 2 ? 'r' : '' }; }
  return null;
}
function hitV(c, x, w) { var best = null, bd = w || 7; c.nt.forEach(function (n) { var d = Math.abs(xOf(c.start + n.t - c.in) + 1.5 - x); if (d < bd || d === bd && SEL.indexOf(n) >= 0) { bd = d; best = n; } }); return best; }
function xy(e) { var cv = document.querySelector('[data-prc]'), r = cv.getBoundingClientRect(), k = cv.clientWidth / Math.max(1, r.width); return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; }
var LAST = null;
function onDown(e) {
  var inn = e.target.closest && e.target.closest('[data-prl]'); FOCUS = !!inn; if (e.button !== 0 || !inn || !e.target.closest('[data-prv]')) return;
  var c = rollClip(); if (!c) return; e.preventDefault(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  var q = xy(e), x = q[0], y = q[1], bot = G.H - VH, of = c.start - c.in, dbl = LAST && Date.now() - LAST.t < 420 && Math.abs(LAST.x - x) + Math.abs(LAST.y - y) < (e.pointerType === 'touch' ? 26 : 7), tc = e.pointerType === 'touch'; LAST = { t: Date.now(), x: x, y: y };
  audioInit(); if (E.ctx && E.ctx.state === 'suspended') E.ctx.resume();
  if (x < KW) { if (y > RH && y < bot) { D = { k: 'keys', key: pOf(y) }; midiTap(c.tr, D.key, P0.vel, 0.5); repaint(); } return; }
  if (y < RH) { D = { k: 'head' }; setProg(Math.max(0, tOf(x))); return; }
  var lock = ro(c), old = c.nt;
  if (y >= bot) {
    var vn = hitV(c, x, tc ? 18 : 0); if (!vn || lock) return; if (SEL.indexOf(vn) < 0) SEL = [vn]; var vi = SEL.indexOf(vn); begin(c); D = { k: 'vel', old: old, y0: y, n: SEL[vi], v0: SEL.map(function (n) { return n.v; }), moved: false }; repaint(); return;
  }
  if (P0.tool === 'rng' && !dbl) { D = { k: 'box', x0: x, y0: y, keep: [] }; SEL = []; repaint(); return; }
  var ht = tc ? hitT(c, x, y) : hitN(c, x, y), add = e.shiftKey || e.ctrlKey || e.metaKey;
  if (ht) {
    if (dbl && !lock && !tc) { SEL = [ht.n]; LAST = null; del(); return; }
    if (add) { var i = SEL.indexOf(ht.n); if (i >= 0) SEL.splice(i, 1); else SEL.push(ht.n); repaint(); return; }
    var was = SEL.indexOf(ht.n) >= 0; if (!was) SEL = [ht.n]; if (!ht.side || !tc) tapN(ht.n); if (lock) { repaint(); return; }
    var si = SEL.indexOf(ht.n); begin(c);
    D = { k: ht.side ? 'len' + ht.side : 'move', old: old, x0: x, y0: y, n: SEL[si], was: was, base: SEL.map(function (n) { return { p: n.p, t: n.t, d: n.d }; }), ni: si, moved: false, tol: tc ? 8 : 3, del: tc && dbl && !ht.side }; /* 指のダブルタップは、動かさずに離したときに削除する（続けてドラッグしたら移動） */ repaint(); return;
  }
  if ((P0.tool === 'pen' || dbl) && !lock) {
    LAST = null; begin(c); var g = gridSec(P0.grid, meter()), n = { p: pOf(y), t: floorT(tOf(x), e) - of, d: g, v: P0.vel }; c.nt.push(n); SEL = [n]; tapN(n);
    D = { k: 'lenr', old: old, x0: x, y0: y, n: n, base: [{ p: n.p, t: n.t, d: n.d }], ni: 0, moved: true, made: true }; repaint(); return;
  }
  if (tc) { D = { k: 'pan', x0: x, y0: y, t0: S.roll.t0, top: S.roll.top, moved: false }; return; }
  D = { k: 'box', x0: x, y0: y, keep: add ? SEL.slice() : [], x: tOf(x) }; if (!add) SEL = []; repaint();
}
function onMove(e) {
  if (!D) { hover(e); return; } var c = rollClip(); if (!c) { D = null; return; }
  var q = xy(e), x = q[0], y = q[1], of = c.start - c.in;
  if (D.k === 'keys') { var k = pOf(y); if (k !== D.key) { D.key = k; midiTap(c.tr, k, P0.vel, 0.4); repaint(); } return; }
  if (D.k === 'head') { setProg(Math.max(0, tOf(Math.max(KW, x)))); return; }
  if (D.k === 'pan') { if (!D.moved && Math.hypot(x - D.x0, y - D.y0) < 6) return; D.moved = true; S.roll.t0 = D.t0 - (x - D.x0) / S.roll.pps; S.roll.top = D.top + (y - D.y0) / P0.kh; repaint(); return; }
  if (D.k === 'box') {
    D.x1 = Math.max(KW, x); D.y1 = Math.max(RH, Math.min(G.H - VH, y)); var a = tOf(Math.min(D.x0, x)) - of, b = tOf(Math.max(D.x0, x)) - of, hi = pOf(Math.min(D.y0, y)), lo = pOf(Math.max(D.y0, y));
    SEL = D.keep.concat(c.nt.filter(function (n) { return D.keep.indexOf(n) < 0 && n.t < b && n.t + n.d > a && n.p >= lo && n.p <= hi; })); repaint(); return;
  }
  var tol = D.tol || 3; if (!D.moved && Math.abs(x - D.x0 || 0) < tol && Math.abs(y - D.y0) < tol) return; D.moved = true;
  if (D.k === 'vel') { var dv = Math.round((D.y0 - y) / (VH - 8) * 127); SEL.forEach(function (n, i) { n.v = Math.max(1, Math.min(127, D.v0[i] + dv)); }); repaint(); return; }
  var dt = (x - D.x0) / S.roll.pps, b0 = D.base[D.ni], min = 0.01;
  if (D.k === 'move') {
    dt = snapT(b0.t + of + dt, e) - of - b0.t; var dp = Math.round((D.y0 - y) / P0.kh), mn = Math.min.apply(null, D.base.map(function (n) { return n.t; })) + of; if (mn + dt < 0) dt = -mn;
    D.base.forEach(function (n) { dp = Math.max(-n.p, Math.min(127 - n.p, dp)); }); if (e.shiftKey) { if (Math.abs(x - D.x0) > Math.abs(y - D.y0)) dp = 0; else dt = 0; }
    if (dp !== D.dp && dp !== undefined && D.dp != null || dp && D.dp == null) tapN({ p: b0.p + dp, v: D.n.v, d: 0.2 }); D.dp = dp;
    SEL.forEach(function (n, i) { n.t = D.base[i].t + dt; n.p = D.base[i].p + dp; });
  } else if (D.k === 'lenr') {
    if (D.made && Math.abs(x - D.x0) < 4) return; var g = P0.snap && !e.altKey ? gridSec(P0.grid, meter()) : min, to = D.made ? floorT(tOf(x), e) + g : snapT(b0.t + b0.d + of + dt, e), dd = to - of - b0.t - b0.d; SEL.forEach(function (n, i) { n.d = Math.max(P0.snap && !e.altKey ? Math.min(g, D.base[i].d) : min, D.base[i].d + dd); });
  } else { var ds = snapT(b0.t + of + dt, e) - of - b0.t; SEL.forEach(function (n, i) { var z = Math.min(ds, D.base[i].d - min); n.t = D.base[i].t + z; n.d = D.base[i].d - z; }); }
  repaint(); paintTrack(c.tr);
}
function hover(e) {
  var v = e.target.closest && e.target.closest('[data-prv]'); if (!v) return; var c = rollClip(); if (!c || !S.roll.pps) return; var q = xy(e), cu = '';
  if (q[0] < KW) cu = 'pointer'; else if (q[1] > G.H - VH) cu = 'ns-resize'; else if (q[1] > RH) { var ht = hitN(c, q[0], q[1]); cu = ht ? ht.side ? 'ew-resize' : 'grab' : P0.tool === 'pen' ? 'crosshair' : ''; }
  v.style.cursor = cu;
}
function onUp(e) {
  if (!D) return; var d = D, c = rollClip(); D = null; if (!c) return;
  if (d.k === 'pan') { if (!d.moved && e.isTrusted) SEL = []; repaint(); return; }
  if (d.k === 'keys' || d.k === 'head' || d.k === 'box') { repaint(); return; }
  if (!d.moved && d.del && e.isTrusted) { LAST = null; cancel(c, d.old); var dn = c.nt.find(function (n) { return n.p === d.n.p && n.t === d.n.t; }); if (dn) { SEL = [dn]; del(); } return; }
  if (!d.moved) { cancel(c, d.old); if (d.was && d.k === 'move' && SEL.length > 1) SEL = [d.old[d.old.length ? d.old.findIndex(function (n) { return n.p === d.n.p && n.t === d.n.t; }) : 0]].filter(Boolean); repaint(); return; }
  if (d.k === 'vel') P0.vel = d.n.v; commit(c);
}
function onWheel(e) {
  if (!e.target.closest || !e.target.closest('[data-prv]') || !rollClip() || !S.roll.pps) return; e.preventDefault(); var r = S.roll, q = xy(e), dx = wheelPx(e, e.deltaX), dy = wheelPx(e, e.deltaY);
  if (e.ctrlKey || e.metaKey) return zoom(wheelZoom(e), tOf(q[0]));
  if (e.altKey) { var p = S.roll.top - (q[1] - RH) / P0.kh; P0.kh = Math.max(6, Math.min(28, P0.kh + ((e.deltaY || e.deltaX) < 0 ? 1 : -1))); r.top = p + (q[1] - RH) / P0.kh; savePref(); repaint(); return; }
  if (e.shiftKey && !dx) { dx = dy; dy = 0; } r.t0 += dx / r.pps; r.top -= dy / P0.kh; repaint();
}
function zoom(k, at) { var r = S.roll; if (!r || !r.pps) return; if (at == null) at = S.t.edit >= tOf(KW) && S.t.edit <= tOf(G.W) ? S.t.edit : tOf((KW + G.W) / 2); var x = xOf(at) - KW; r.pps = Math.max(4, Math.min(3000, r.pps * k)); r.t0 = at - x / r.pps; repaint(); }
/** 2 本指（touch.ts・trackpad.ts）：fx は時間、fy は鍵盤の高さの倍率。dx・dy は動いた量（画面の px） */
export function rollPinch(fx, fy, cx, cy, dx, dy) {
  var r = S.roll, cv = document.querySelector('[data-prc]'); if (!r || !r.pps || !cv) return; var b = cv.getBoundingClientRect(), k = cv.clientWidth / Math.max(1, b.width), x = Math.max(KW, (cx - b.left) * k), y = (cy - b.top) * k, t = tOf(x), p = r.top - (y - RH) / P0.kh;
  r.pps = Math.max(4, Math.min(3000, r.pps * fx)); P0.kh = Math.max(6, Math.min(44, P0.kh * fy)); r.t0 = t - (x - KW + dx * k) / r.pps; r.top = p + (y - RH + dy * k) / P0.kh; clampView(); if (fy !== 1) savePref(); repaint();
}
/** 2 本目の指が触れたとき：1 本目で始まった編集を取り消す */
export function rollAbort() { var d = D, c = rollClip(); D = null; LAST = null; if (d && d.old && c) { cancel(c, d.old); repaint(); } }
/* 右クリック・長押しのメニュー */
function onCx(e) {
  if (!e.target.closest || !e.target.closest('[data-prv]')) return; e.preventDefault(); e.stopPropagation(); var c = rollClip(); if (!c || !S.roll.pps) return; var q = xy(e); if (q[0] < KW || q[1] < RH) return;
  var ht = touchUi() ? hitT(c, q[0], q[1]) : hitN(c, q[0], q[1]); if (ht && SEL.indexOf(ht.n) < 0) { SEL = [ht.n]; repaint(); } if (P0.tool === 'pen' && touchUi()) return;
  var L = SEL.length ? [['コピー', 'prCopy', keyOf('copy')], ['複製', 'prDup', keyOf('dup')], ['削除', 'prDel', 'Delete'], '-', ['1 オクターブ上へ', 'prShift@12'], ['1 オクターブ下へ', 'prShift@-12'], ['クオンタイズ', 'prQuant', 'Q'], '-'] : [];
  if (CLIPB) L.push(['貼り付け', 'prPaste', keyOf('paste')]); L.push(['すべて選択', 'prAll', '']); openCx(e.clientX, e.clientY, L);
}
function onKey(e) {
  if (S.page !== 'audio' || !FOCUS || !rollClip() || !document.querySelector('[data-prv]')) return; var t = e.target; if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return; if (!document.getElementById('dlg').hidden) return;
  var k = e.key, cm = e.ctrlKey || e.metaKey, g = gridSec(P0.grid, meter()), c = rollClip(), f = null, lk = k.toLowerCase();
  if (k === 'Delete' || k === 'Backspace') f = del;
  else if (cm && !e.shiftKey && lk === 'a') f = function () { SEL = c.nt.slice(); repaint(); };
  else if (cm && !e.shiftKey && lk === 'c') f = copy; else if (cm && !e.shiftKey && lk === 'x') f = function () { copy(); del(); }; else if (cm && !e.shiftKey && lk === 'v') f = paste; else if (cm && !e.shiftKey && lk === 'd') f = dup;
  else if (!cm && !e.altKey && k === 'ArrowUp' && SEL.length) f = function () { shift(0, e.shiftKey ? 12 : 1); }; else if (!cm && !e.altKey && k === 'ArrowDown' && SEL.length) f = function () { shift(0, e.shiftKey ? -12 : -1); };
  else if (!cm && !e.altKey && k === 'ArrowLeft' && SEL.length) f = function () { shift(-g, 0); }; else if (!cm && !e.altKey && k === 'ArrowRight' && SEL.length) f = function () { shift(g, 0); };
  else if (!cm && !e.altKey && lk === 'q') f = quant; else if (k === 'Escape' && SEL.length) f = function () { SEL = []; repaint(); };
  if (!f) return; e.preventDefault(); e.stopImmediatePropagation(); f();
}
function onChange(e) {
  var k = e.target.dataset && e.target.dataset.in; if (k === 'prVel') { var v = Math.max(1, Math.min(127, Math.round(+e.target.value) || 100)); P0.vel = v; if (SEL.length) edit(function () { SEL.forEach(function (n) { n.v = v; }); }); }
}
export function rollActs() {
  return {
    /* 音符を選ぶ：グリッドと、これから置くノートの長さがこの音符になる。細かくて見えないときは、見えるところまで拡大する */
    prGrid: function (k) { P0.grid = k; P0.snap = true; savePref(); var r = S.roll, w = gridSec(k, meter()); if (r && r.pps && w * r.pps < 9) { r.pps = Math.min(3000, 10 / w); } draw(); },
    prTool: function (k) { P0.tool = k; draw(); }, prSnap: function () { P0.snap = !P0.snap; savePref(); draw(); }, prQuant: quant,
    prDel: del, prDup: dup, prCopy: function () { if (SEL.length) { copy(); toast('コピーしました'); } }, prPaste: paste, prShift: function (v) { shift(0, +v); }, prAll: function () { var c = rollClip(); if (c) { SEL = c.nt.slice(); repaint(); } },
    prClose: function () { if (S.phSheet === 'roll') S.phSheet = null; draw(); },
    prZin: function () { zoom(1.4); }, prZout: function () { zoom(1 / 1.4); }, prFit: function () { var c = rollClip(); if (c) openRoll(c.id); },
    prLow: function (k) { if (S.audLow === k && pw('audMix')) setPw('audMix', 0); else { S.audLow = k; setPw('audMix', 1); } draw(); },
  };
}
export function initRoll() {
  document.addEventListener('pointerdown', onDown); document.addEventListener('pointermove', onMove); document.addEventListener('pointerup', onUp); document.addEventListener('pointercancel', onUp);
  document.addEventListener('wheel', onWheel, { passive: false }); window.addEventListener('keydown', onKey, true); document.addEventListener('change', onChange); document.addEventListener('contextmenu', onCx, true);
  window.addEventListener('resize', function () { if (S.page === 'audio') repaint(); });
}
