// @ts-nocheck
/* ================================================================
   パスに沿う文字（エフェクト ztp）。文字を 1 つずつ、パスの上の位置と向きに置く。
   形：arc 円弧・circle 円・wave 波は設定から作り、pen は ztpP（core/maskPath.ts の並び、画面に対する %）を使う。
   文字の描き方（スタイル・一部だけの見た目・1 文字ずつのアニメーション）は engine.ts の drawTitle から受け取る
   ================================================================ */
import { isPath } from '../core/maskPath';
import { arcSub, boundsOf, ellipseSub, reverse, ruler, waveSub } from '../core/pathOps';
import { drawCells } from './textAnimDraw';
import { drawLookText } from './titleStyles';

/** 設定から、文字を並べるパス（px、画面の中心が 0,0） */
export function textSub(v, P, open, W, H) {
  var k = H / 1080, t = v.ztpT;
  if (t === 'pen' && isPath(P)) return { p: P.map(function (a, i) { return a * (i % 2 ? H : W) / 100; }), o: !!open };
  if (t === 'circle') return ellipseSub(v.ztpQ * 2 * k, v.ztpQ * 2 * k);
  if (t === 'wave') return waveSub(v.ztpW * k, v.ztpH * k, +v.ztpN);
  return arcSub(v.ztpW * k, (t === 'pen' ? 40 : v.ztpB) / 100);
}
export function drawOnPath(cx, W, H, o) {
  var v = o.ti.path, k = H / 1080, s = textSub(v, o.ti.pathP, o.ti.pathO, W, H); if (+v.ztpR) s = reverse(s);
  var R = ruler(s), G = v.ztpG * k + o.LS, al = v.ztpA, S0 = [], n = 0, gi = 0, mode = o.ti.st === 'q' || o.ti.st === 'sub' ? 'plain' : 'outl', base = o.ti.st === 'q' ? '#1a1400' : '#fff';
  cx.save(); cx.textBaseline = 'middle'; cx.textAlign = 'center';
  var rows = o.lines.map(function (_, i) { var L = [], w = 0; o.segs(i).forEach(function (sg) { cx.save(); cx.font = o.font(sg.st); Array.from(sg.t).forEach(function (ch) { var a = cx.measureText(ch).width; L.push({ ch: ch, w: a, x: w + a / 2, sg: sg, sf: o.sfs(sg.st) }); w += a + G; n++; }); cx.restore(); }); return { L: L, w: Math.max(0, w - G) }; });
  /* 閉じたパスの中央揃えは、パスの始まり（円なら真上）が真ん中 */
  rows.forEach(function (r, i) {
    var at0 = R.L * v.ztpS / 100 + (al === 'left' ? 0 : al === 'right' ? R.L - r.w : (R.closed ? 0 : R.L / 2) - r.w / 2), up = v.ztpD * k + (o.lines.length - 1 - i) * o.lh;
    r.L.forEach(function (c) { var q = R.at(at0 + c.x), d = up + c.sf * 0.38, x = W / 2 + q.x + Math.sin(q.a) * d, y = H / 2 + q.y - Math.cos(q.a) * d, sz = Math.max(c.w, c.sf) * 1.3, z = o.st ? o.st(gi, c.ch, x, y, sz, n) : { a: 1, dy: 0 }; gi++; S0.push({ c: c, x: x, y: y, r: +v.ztpU ? 0 : q.a, a: z.a, dy: z.dy, line: i, at: function (s) { var q = R.at(at0 + c.x + s); return { x: W / 2 + q.x + Math.sin(q.a) * d, y: H / 2 + q.y - Math.cos(q.a) * d, r: +v.ztpU ? 0 : q.a }; } }); });
  });
  var b = boundsOf([s]), m = o.fs * 1.4; o.block(cx, o.an, [W / 2 + b[0] - m, H / 2 + b[1] - m, b[2] - b[0] + 2 * m, b[3] - b[1] + 2 * m], W, H);
  if (o.ani) { drawCells(cx, S0.map(function (e) { var c = e.c; return { ch: c.ch, x: e.x, y: e.y, r: e.r, w: c.w, h: c.sf, sf: c.sf, st: c.sg.st, mode: mode, base: base, line: e.line, a: e.a, dy: e.dy, al: al === 'left' ? 0 : al === 'right' ? 1 : 0.5, at: e.at }; }), o.ani); cx.restore(); return; }
  /* ふちが隣の文字に重ならないよう、全部のふちを描いてから、塗りを重ねる */
  [0, 1].forEach(function (ps) { S0.forEach(function (e) {
    if (e.a <= 0 || ps && e.a < 1) return; var c = e.c, L = o.look(c.sg.st), fill = c.sg.st && c.sg.st.fill, bw = o.BW * c.sf / o.fs;
    if (ps && (L ? !(L.strokes || []).length || !/^#[0-9a-f]{6}$/i.test(L.fill) : mode !== 'outl')) return;
    cx.save(); cx.globalAlpha *= e.a; cx.font = o.font(c.sg.st); cx.translate(e.x, e.y); cx.rotate(e.r); cx.translate(0, e.dy * o.fs); if (o.ITAL) cx.transform(1, 0, -0.21, 1, 0, 0);
    if (L) drawLookText(cx, c.ch, 0, 0, c.sf, ps ? Object.assign({}, L, { strokes: [], shadow: undefined, glow: undefined }) : L, bw);
    else { if (mode === 'outl' && !ps) { cx.lineJoin = 'round'; cx.lineWidth = c.sf * 0.18 + bw; cx.strokeStyle = 'rgba(0,0,0,.85)'; cx.strokeText(c.ch, 0, 0); } cx.fillStyle = fill || base; if (bw) { cx.lineWidth = bw; cx.strokeStyle = cx.fillStyle; cx.strokeText(c.ch, 0, 0); } cx.fillText(c.ch, 0, 0); }
    cx.restore(); }); });
  cx.restore();
}
