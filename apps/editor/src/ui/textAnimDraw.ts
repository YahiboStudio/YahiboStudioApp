// @ts-nocheck
/* ================================================================
   テキストアニメーター（エフェクト zta、fxNew.ts）の描画とプリセット。計算は core/textAnim.ts。
   engine.ts（横書き・縦書き）と textPath.ts（パスに沿う文字）が、文字を 1 つずつ cells に入れて渡す：
     { ch, x, y（文字の中心）, w, h, sf（文字の大きさ px）, st（一部だけの見た目）, mode, base, line, a, dy, al（揃え 0・0.5・1）, ax（並ぶ向き 'x' | 'y'）, u（縦書きの字）, r（傾き）, at(ずらす量)（パス） }
   ================================================================ */
import { amounts, swapChar, wordIndex } from '../core/textAnim';
import { drawLookText } from './titleStyles';

/** o：{ani: 値の組の並び, t: クリップの中の秒, k: H/1080, fs, BW, ITAL, font, look} */
export function drawCells(cx, cells, o) {
  var k = o.k, lines = {}, wi = {}, wn = 0, ci = 0, ln = 0; if (!cells.length) return;
  cells.forEach(function (c) { (lines[c.line] = lines[c.line] || []).push(c); });
  /* 文字・単語・行の番号（空白は数えず、前の番号に入れる） */
  Object.keys(lines).forEach(function (q) { var L = lines[q], W = wordIndex(L.map(function (c) { return c.ch; }).join('')), p = 0, last = -1; if (!L.some(function (c) { return c.ch.trim(); })) { L.forEach(function (c) { c.n = [Math.max(0, ci - 1), Math.max(0, wn - 1), Math.max(0, ln - 1)]; }); return; }
    L.forEach(function (c) { var sp = !c.ch.trim(); c.n = [sp ? Math.max(0, ci - 1) : ci++, wn + (W[p] || 0), ln]; p += c.ch.length; last = Math.max(last, W[p - 1] || 0); }); wn += last + 1; ln++; });
  var N = [ci, wn, ln];
  cells.forEach(function (c) { c.v = { x: 0, y: 0, sx: 1, sy: 1, r: 0, k: 0, o: 1, b: 0, g: 0, f: [], l: null, s: c.ch }; c.gy = 0; c.gr = 0; });
  o.ani.forEach(function (v) {
    var ui = v.ztaU === 'word' ? 1 : v.ztaU === 'line' ? 2 : 0, A = amounts(N[ui], v, o.t);
    cells.forEach(function (c, i) { var s = A[c.n[ui]] || 0, e = c.v, s1 = Math.max(0, Math.min(1, Math.abs(s))); if (v.ztaG !== 'char') c.gr = Math.max(c.gr, v.ztaG === 'word' ? 1 : 2); if (+v.ztaGY) c.gy = +v.ztaGY / 100; if (!s) return;
      e.x += v.ztaPX * s * k; e.y += v.ztaPY * s * k; e.sx *= Math.max(0, 1 + (v.ztaPS / 100 - 1) * s); e.sy *= Math.max(0, 1 + (v.ztaPT / 100 - 1) * s); e.r += v.ztaPR * s; e.k += v.ztaPK * s; e.o *= 1 + (v.ztaPO / 100 - 1) * s1; e.b += v.ztaPB * s1 * k; e.g += v.ztaPG * s * k;
      if (+v.ztaPF) e.f.push([v.ztaPC, s1]); if (+v.ztaPL) e.l = [v.ztaPD, v.ztaPL * s1 * k];
      if (+v.ztaPN && s1 > 0.02) e.s = c.u && c.u.k !== 'up' && c.ch.length > 1 ? c.ch : swapChar(c.ch, +v.ztaQ, i, Math.floor(o.t * v.ztaPM)); });
  });
  /* 字間：行の中で足していき、揃えに合わせて寄せ直す */
  Object.keys(lines).forEach(function (q) { var L = lines[q], sum = L.slice(0, -1).reduce(function (a, c) { return a + c.v.g; }, 0), p = 0; if (!L.some(function (c) { return c.v.g; })) return; L.forEach(function (c) { var d = p - c.al * sum; p += c.v.g; if (c.at) Object.assign(c, c.at(d)); else c[c.ax || 'x'] += d; }); });
  /* 基準点：文字・単語・行の真ん中。パスに沿う文字は、いつも文字ごと */
  var G = {}; cells.forEach(function (c) { var g = c.at ? 0 : c.gr; c.gk = g ? g + ':' + c.n[g] : ''; if (!g) return; var b = G[c.gk] = G[c.gk] || [1e9, 1e9, -1e9, -1e9]; b[0] = Math.min(b[0], c.x - c.w / 2); b[1] = Math.min(b[1], c.y - c.h / 2); b[2] = Math.max(b[2], c.x + c.w / 2); b[3] = Math.max(b[3], c.y + c.h / 2); });
  cx.save(); cx.textBaseline = 'middle'; cx.textAlign = 'center'; cx.lineJoin = 'round'; var FI = 'filter' in cx;
  /* 0：ふちと塗り、1：塗りだけをもう一度（ふちが隣の文字に重ならないように） */
  [0, 1].forEach(function (ps) { cells.forEach(function (c) {
    var e = c.v, a = c.a * Math.max(0, Math.min(1, e.o)), L = o.look(c.st), fill = c.st && c.st.fill || c.base, bw = o.BW * c.sf / o.fs; if (!(a > 0) || !(e.sx > 0) || !(e.sy > 0) || !e.s.trim() || ps && (a < 1 || e.b > 0.1)) return;
    var two = a >= 1 && !(e.b > 0.1) && (L ? !!(L.strokes || []).length && /^#[0-9a-f]{6}$/i.test(L.fill) : c.mode === 'outl' || !!e.l); if (ps && !two) return;
    cx.save(); cx.globalAlpha *= a; cx.font = o.font(c.st);
    var g = c.gk && G[c.gk], X = g ? (g[0] + g[2]) / 2 : c.x, Y = (g ? (g[1] + g[3]) / 2 : c.y) + c.gy * (g ? (g[3] - g[1]) / 2 : c.sf / 2);
    if (c.at) { cx.translate(c.x, c.y); cx.rotate(c.r); cx.translate(0, c.gy * c.sf / 2); X = c.x; Y = c.y + c.gy * c.sf / 2; } else cx.translate(X, Y);
    cx.translate(e.x, e.y); cx.rotate(e.r * Math.PI / 180); if (e.k) cx.transform(1, 0, -Math.tan(Math.max(-80, Math.min(80, e.k)) * Math.PI / 180), 1, 0, 0); cx.scale(e.sx, e.sy); cx.translate(c.x - X, c.y - Y + c.dy * o.fs);
    if (c.u) { cx.translate(c.u.dx * c.sf, c.u.dy * c.sf); if (c.u.k === 'rot') { cx.rotate(Math.PI / 2); if (c.u.flip) cx.scale(1, -1); } else if (c.u.k === 'tcy' && c.tw > c.sf * 1.05) cx.scale(c.sf * 1.05 / c.tw, 1); }
    if (o.ITAL) cx.transform(1, 0, -0.21, 1, 0, 0);
    if (e.b > 0.1) { if (FI) cx.filter = 'blur(' + e.b.toFixed(2) + 'px)'; else { /* filter が使えないブラウザ：画面の外に描き、影だけを見せる */ cx.shadowColor = L && /^#/.test(L.fill) ? L.fill : fill; cx.shadowBlur = e.b * 2; cx.shadowOffsetX = 20000; var m = cx.getTransform(); cx.setTransform(m.a, m.b, m.c, m.d, m.e - 20000, m.f); cx.fillText(e.s, 0, 0); cx.restore(); return; } }
    if (!ps && e.l && e.l[1] > 0.05) { cx.save(); cx.strokeStyle = e.l[0]; cx.lineWidth = (L ? ((L.strokes || []).reduce(function (z, q) { return Math.max(z, q[1]); }, 0)) * c.sf : c.mode === 'outl' ? c.sf * 0.18 : 0) + bw + e.l[1] * 2; cx.strokeText(e.s, 0, 0); cx.restore(); }
    if (L) drawLookText(cx, e.s, 0, 0, c.sf, ps ? Object.assign({}, L, { strokes: [], shadow: undefined, glow: undefined }) : L, bw);
    else { if (c.mode === 'outl' && !ps) { cx.lineWidth = c.sf * 0.18 + bw; cx.strokeStyle = 'rgba(0,0,0,.85)'; cx.strokeText(e.s, 0, 0); } cx.fillStyle = fill; if (bw) { cx.lineWidth = bw; cx.strokeStyle = fill; cx.strokeText(e.s, 0, 0); } cx.fillText(e.s, 0, 0); }
    /* 色：元の塗りの上に、量だけ重ねる（グラデーションの文字にも効く） */
    if (ps || !two) e.f.forEach(function (q) { cx.save(); cx.globalAlpha *= q[1]; cx.shadowColor = 'transparent'; cx.fillStyle = q[0]; if (bw) { cx.lineWidth = bw; cx.strokeStyle = q[0]; cx.strokeText(e.s, 0, 0); } cx.fillText(e.s, 0, 0); cx.restore(); });
    cx.restore(); }); });
  cx.restore();
}

/* ---------- プリセット ----------
   [id, 名前, 値, キーフレーム [鍵, 初め, 終わり, 秒], 置く場所（in：クリップの始まり・out：終わり・なし：くり返し）] */
var IN = function (w, d) { return ['ztaO', -w, 100, d]; }, OUT = function (w, d) { return ['ztaO', -w, 100, d]; };
export var ZTA_PRE = [
  ['rise', '下から順に現れる', { ztaE: 40, ztaPY: 80, ztaPO: 0, ztaL: 60 }, IN(40, 1.2), 'in'],
  ['drop', '落ちて弾む', { ztaE: 60, ztaPY: -300, ztaPO: 0, ztaI: 'bnc' }, IN(60, 1.8), 'in'],
  ['pop', '順に飛び出す', { ztaE: 45, ztaPS: 0, ztaPT: 0, ztaI: 'back' }, IN(45, 1.2), 'in'],
  ['spin', '回転して現れる', { ztaE: 45, ztaPR: -180, ztaPS: 0, ztaPT: 0, ztaPO: 0, ztaL: 60 }, IN(45, 1.3), 'in'],
  ['blur', 'ぼけて現れる', { ztaE: 60, ztaPB: 30, ztaPO: 0, ztaPS: 140, ztaPT: 140, ztaL: 40 }, IN(60, 1.6), 'in'],
  ['slide', '傾いて滑り込む', { ztaE: 50, ztaPX: 400, ztaPK: 35, ztaPO: 0, ztaI: 'back' }, IN(50, 1.4), 'in'],
  ['rand', 'ランダムに現れる', { ztaE: 20, ztaPO: 0, ztaR: 'random' }, IN(20, 1.2), 'in'],
  ['mid', '中央から広がる', { ztaE: 50, ztaPS: 0, ztaPT: 0, ztaPO: 0, ztaR: 'center', ztaL: 50 }, IN(50, 1.1), 'in'],
  ['code', '解読するように現れる', { ztaE: 50, ztaPN: 1, ztaPF: 1, ztaPC: '#39f0a0' }, IN(50, 1.6), 'in'],
  ['word', '単語ごとに現れる', { ztaU: 'word', ztaG: 'word', ztaE: 60, ztaPY: 50, ztaPO: 0, ztaPS: 80, ztaPT: 80, ztaL: 60 }, IN(60, 1.4), 'in'],
  ['line', '1 行ずつ滑り込む', { ztaU: 'line', ztaE: 70, ztaPX: -500, ztaPO: 0, ztaL: 80 }, IN(70, 1.4), 'in'],
  ['space', '字間が縮まる', { ztaF: 'sq', ztaPG: 90, ztaPO: 0, ztaPB: 6 }, ['ztaA', 100, 0, 1.6], 'in'],
  ['outup', '上へ順に消える', { ztaF: 'dn', ztaE: 40, ztaPY: -80, ztaPO: 0, ztaL: 60 }, OUT(40, 1), 'out'],
  ['outfall', '崩れて落ちる', { ztaF: 'dn', ztaE: 60, ztaPY: 500, ztaPR: 90, ztaPO: 0, ztaR: 'random', ztaL: 70 }, OUT(60, 1.6), 'out'],
  ['outblur', 'ぼけて消える', { ztaF: 'dn', ztaE: 60, ztaPB: 30, ztaPO: 0, ztaL: 40 }, OUT(60, 1.2), 'out'],
  ['wave', '波打つ', { ztaF: 'smo', ztaPY: -50, ztaV: 0.6 }, null, ''],
  ['pulse', '順に大きくなる', { ztaF: 'smo', ztaE: 40, ztaPS: 135, ztaPT: 135, ztaV: 0.5 }, null, ''],
  ['glow', '色が流れる', { ztaF: 'smo', ztaE: 50, ztaPF: 1, ztaPC: '#ffb020', ztaV: 0.5 }, null, ''],
  ['shake', '小刻みに揺れる', { ztaF: 'sq', ztaPX: 8, ztaPY: 12, ztaPR: 10, ztaW: 100, ztaZ: 6 }, null, ''],
];
export function ztaPreset(id) { var q = ZTA_PRE.filter(function (x) { return 'zta:' + x[0] === id; })[0] || ZTA_PRE[0]; return q; }
/** プリセットのキーフレーム（素材の秒）。短いクリップでは、長さの 8 割に収める */
export function ztaKf(q, c) { if (!q[3]) return null; var len = Math.max(0.1, c.out - c.in), d = Math.min(q[3][3], len * 0.8), t = q[4] === 'out' ? c.out - d : c.in; return { k: q[3][0], v: [{ t: +t.toFixed(4), v: q[3][1] }, { t: +(t + d).toFixed(4), v: q[3][2] }] }; }
