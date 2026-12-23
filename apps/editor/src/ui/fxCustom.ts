// @ts-nocheck
/* ================================================================
   決まった作り方のエフェクト：放射光・輪郭抽出／ネオン・パーティクル・カウンター・線を描く。
   画素の式と、ぼかし・加算などを組み合わせる。書き出しの FFmpeg のフィルター（fxExport.ts）と同じ作り方
   ================================================================ */
import { toGeq } from '../core/pix';
import { colorVals } from '../core/fxPix';
import { runPix } from './fxGL';

/* ---------- 放射光 ----------
   明るいところを、中心から外へ引き伸ばして足す。縮めて計算する */
var RN = 28;
/* 縮める割合：540p で 1/4、1080p で 1/8（プレビューと書き出しで、光の細かさをそろえる） */
export function rayDiv(k) { return 4 * Math.max(1, k * 2); }
export function raySpec(ex) {
  var o = function (C, q) {
    var s = []; for (var i = 0; i < RN; i++) s.push(((RN - i) / RN).toFixed(4) + '*max(0,' + C + '(ex+dx*(1-ln*' + (i / RN).toFixed(4) + '),ey+dy*(1-ln*' + (i / RN).toFixed(4) + '))-th)');
    return 'zryS/100*zryC_' + q + '/(1-th)*' + (2.4 / RN).toFixed(5) + '*(' + s.join('+') + ')';
  };
  return { pre: true, v: [['th', 'zryT/100'], ['ln', 'zryL/100'], ['ex', 'w*(0.5+zryX/100)'], ['ey', 'h*(0.5+zryY/100)'], ['dx', 'x-ex'], ['dy', 'y-ey'], ['ra', o('R', 'r')], ['ga', o('G', 'g')], ['ba', o('B', 'b')]], r: 'ra', g: 'ga', b: 'ba', a: ex ? '1' : 'max(ra,max(ga,ba))' };
}
var SM = null, T2 = null, T3 = null;
function cvs(v, w, h) { v = v || document.createElement('canvas'); if (v.width !== w || v.height !== h) { v.width = w; v.height = h; } var x = v.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; return v; }
/* 元の絵の見える形に切り抜く（光は、絵の外へは出さない。文字・図形は、まわりへ広がるように切り抜かない） */
function keepShape(x, src) { x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-over'; }
function rays(buf, x, p, k, r, title) {
  var w = buf.width, h = buf.height, D = rayDiv(k), sw = Math.max(2, Math.round(w / D)), sh = Math.max(2, Math.round(h / D));
  SM = cvs(SM, sw, sh); var s = SM.getContext('2d'); s.drawImage(buf, 0, 0, sw, sh);
  var d = colorVals(p); runPix(SM, s, raySpec(), function (n) { return n === 'k' ? k / D : d[n] != null ? d[n] : p[n] != null ? +p[n] : null; }, { x: r.x / D, y: r.y / D, w: r.w / D, h: r.h / D });
  T2 = cvs(T2, w, h); T2.getContext('2d').drawImage(buf, 0, 0);
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'lighter'; x.imageSmoothingQuality = 'high'; x.drawImage(SM, 0, 0, w, h); if (!title) keepShape(x, T2); x.restore();
}
/* ---------- 輪郭抽出・ネオン ----------
   明るさの変わり目（ソーベル）を線にする。太さは、縮めた絵で計算して広げることで変える */
var L = function (dx, dy) { return '(0.299*R(x+' + dx + ',y+' + dy + ')+0.587*G(x+' + dx + ',y+' + dy + ')+0.114*B(x+' + dx + ',y+' + dy + '))'; };
export var SOBEL = { pre: true, v: [['a1', L(-1, -1)], ['a2', L(0, -1)], ['a3', L(1, -1)], ['b1', L(-1, 0)], ['b3', L(1, 0)], ['c1', L(-1, 1)], ['c2', L(0, 1)], ['c3', L(1, 1)],
  ['m', 'clamp(zedS/100*hypot(a3+2*b3+c3-a1-2*b1-c1,c1+2*c2+c3-a1-2*a2-a3),0,1)']], r: 'zedC_r*m', g: 'zedC_g*m', b: 'zedC_b*m', a: 'm' };
export function edgeDiv(p, k) { return Math.max(1, +p.zedW * k); }
function edges(buf, x, p, k, r, title) {
  var w = buf.width, h = buf.height, D = edgeDiv(p, k), sw = Math.max(2, Math.round(w / D)), sh = Math.max(2, Math.round(h / D));
  /* 透明なところは黒として見る（文字や図形は、形のふちが線になる） */
  SM = cvs(SM, sw, sh); var s = SM.getContext('2d'); s.drawImage(buf, 0, 0, sw, sh);
  var d = colorVals(p); runPix(SM, s, SOBEL, function (n) { return d[n] != null ? d[n] : p[n] != null ? +p[n] : null; }, { x: 0, y: 0, w: sw, h: sh });
  T2 = cvs(T2, w, h); T2.getContext('2d').drawImage(buf, 0, 0);
  var b = Math.max(0, Math.min(1, p.zedB / 100)); T3 = cvs(T3, w, h); var g = T3.getContext('2d'); g.globalAlpha = 1; if (!title) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); } g.globalAlpha = b; g.drawImage(buf, 0, 0); g.globalAlpha = 1;
  g.drawImage(SM, 0, 0, w, h);
  var G = p.zedG * k, l = p.zedL / 100;
  if (G >= 0.5 && l > 0) { var q = blur(SM, w, h, G); g.globalCompositeOperation = 'lighter'; while (l > 0) { g.globalAlpha = Math.min(1, l); g.drawImage(q, 0, 0, w, h); l -= 1; } }
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'copy'; x.drawImage(T3, 0, 0); if (!title) keepShape(x, T2); x.restore();
}
/* ガウスに近いぼかし：式で横・縦に掛ける。半径に合わせて縮めてから行う */
var BL = null;
function gs(dir, s) { var o = function (C) { var a = [], t = 0; for (var i = -8; i <= 8; i++) { var q = Math.exp(-i * i / (2 * s * s)); t += q; a.push([i, q]); } return a.map(function (v) { return (v[1] / t).toFixed(6) + '*' + C + '(x+' + (dir ? 0 : v[0]) + ',y+' + (dir ? v[0] : 0) + ')'; }).join('+'); }; return { pre: true, r: o('R'), g: o('G'), b: o('B'), a: o('A') }; }
function blur(src, w, h, sig) {
  var D = Math.max(1, sig / 2.5), sw = Math.max(1, Math.round(w / D)), sh = Math.max(1, Math.round(h / D)), s = Math.round(sig / D * 10) / 10;
  BL = cvs(BL, sw, sh); var x = BL.getContext('2d'); x.drawImage(src, 0, 0, sw, sh);
  [0, 1].forEach(function (d) { runPix(BL, x, gs(d, s), function () { return null; }, { x: 0, y: 0, w: sw, h: sh }); }); return BL;
}
/* ---------- パーティクル ----------
   粒の場所は、番号と時刻だけから決まる（何度再生しても同じ）。10 秒でちょうど一回りする（書き出しは 10 秒分の絵をくり返す） */
export var PT_LOOP = 10;
var CONF = ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#b388ff', '#ff9f1c'];
function h1(i, s) { var v = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); }
export function drawParticles(cx, r, p, k, t) {
  var n = Math.round(+p.zptN), ty = p.zptT, E = +p.zptE, S0 = p.zptS * k, V = p.zptV / 100, u = t / PT_LOOP, W = r.w, H = r.h, tau = Math.PI * 2;
  cx.save(); cx.translate(r.x, r.y); cx.beginPath(); cx.rect(0, 0, W, H); cx.clip(); var al = Math.max(0, Math.min(1, p.zptO / 100));
  for (var i = 0; i < n; i++) {
    var a = h1(i, E), b = h1(i, E + 1), c = h1(i, E + 2), d = h1(i, E + 3), sz = S0 * (0.45 + 0.9 * c);
    /* 10 秒の間に画面を通る回数（整数）にそろえて、つなぎ目をなくす */
    var base = { conf: 3, snow: 1.4, spark: 7, bub: 1.8, lite: 1 }[ty], cyc = Math.max(1, Math.round(base * V * (0.7 + 0.8 * d))), q = (u * cyc + b) % 1, up = ty === 'spark' || ty === 'bub' || ty === 'lite', m = sz * 2;
    var y = up ? H + m - q * (H + 2 * m) : -m + q * (H + 2 * m), sway = Math.sin(tau * (u * Math.max(1, Math.round(4 + 5 * a)) + c)) * W * (ty === 'spark' ? 0.012 : 0.022);
    var x = (a * (W + 2 * m) + p.zptW / 100 * W * (q - 0.5) + sway + 4 * (W + 2 * m)) % (W + 2 * m) - m;
    cx.save(); cx.translate(x, y);
    if (ty === 'conf') { cx.globalAlpha = al; cx.rotate(tau * (u * Math.round(3 + 8 * d) + a)); cx.scale(1, Math.cos(tau * (u * Math.round(8 + 14 * c) + b))); cx.fillStyle = CONF[i % CONF.length]; cx.fillRect(-sz / 2, -sz * 0.32, sz, sz * 0.64); }
    else {
      cx.fillStyle = cx.strokeStyle = p.zptC;
      if (ty === 'bub') { cx.globalAlpha = al * 0.75; cx.lineWidth = Math.max(1, sz * 0.09); cx.beginPath(); cx.arc(0, 0, sz * 0.8, 0, tau); cx.stroke(); cx.globalAlpha = al * 0.2; cx.fill(); cx.globalAlpha = al * 0.8; cx.beginPath(); cx.arc(-sz * 0.3, -sz * 0.3, sz * 0.14, 0, tau); cx.fill(); }
      else {
        var f = ty === 'snow' ? 0.9 : ty === 'spark' ? Math.pow(1 - q, 0.7) : 0.5 + 0.5 * Math.sin(tau * (u * Math.round(5 + 9 * d) + c)), R = sz * (ty === 'spark' ? 0.5 : ty === 'lite' ? 1.3 : 0.6);
        /* 中心が濃く、外へ薄くなる丸 */
        for (var j = 4; j > 0; j--) { cx.globalAlpha = al * f * (ty === 'snow' ? 0.42 : 0.34); cx.beginPath(); cx.ellipse(0, 0, R * j / 4, R * j / 4 * (ty === 'spark' ? 2.2 : 1), 0, 0, tau); cx.fill(); }
      }
    }
    cx.restore();
  }
  cx.restore();
}
/** 1 つ掛ける。扱ったら true */
export function customUnit(buf, x, id, p, k, t, r, title) {
  if (id === 'zry') { rays(buf, x, p, k, r, title); return true; }
  if (id === 'zed') { edges(buf, x, p, k, r, title); return true; }
  if (id === 'zpt') { drawParticles(x, r, p, k, t); return true; }
  return true;
}
/* ---------- カウンター ----------
   テロップの最初の数字を「ゴールの値」として、開始の値から進み（%）の分だけ動かす。桁区切り・小数の桁は、書いてある形に合わせる */
export function countText(s, from, pct) {
  var z = String(s).replace(/[０-９．，]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xfee0); }), m = /[-−]?\d[\d,]*(?:\.\d+)?/.exec(z);
  if (!m) return s;
  var dec = (m[0].split('.')[1] || '').length, to = parseFloat(m[0].replace(/,/g, '').replace('−', '-')), v = +from + (to - from) * pct / 100, a = Math.abs(v).toFixed(dec), i = a.split('.');
  if (/,/.test(m[0]) || Math.abs(to) < 1000 && Math.abs(from) >= 1000) i[0] = i[0].replace(/\B(?=(\d{3})+$)/g, ',');
  return String(s).slice(0, m.index) + (v < 0 && +a !== 0 ? '-' : '') + i.join('.') + String(s).slice(m.index + m[0].length);
}
/* ---------- 線を描く ----------
   文字・図形の「塗り」を、途中までの線に置き換えて描く。draw(cx)：いつもの描き方 */
/** 線だけを描く紙。文字は、字の形の外側にはみ出した分だけを残す
    （字の形は、重なり合う線でできていることがあり、そのままなぞると「た」「を」などの重なりの中にも線が出るため） */
var TRC = null;
export function traceDraw(cx, p, k, len, draw, text) {
  var f = Math.max(0, Math.min(1, p.zldF / 100)), s = Math.min(p.zldS, p.zldE) / 100, e = Math.max(p.zldS, p.zldE) / 100;
  if (f > 0) { cx.save(); cx.globalAlpha *= f; draw(cx); cx.restore(); }
  if (e - s < 0.0005) return;
  var P = CanvasRenderingContext2D.prototype, on = function (go) {
    this.save(); this.strokeStyle = p.zldC; this.lineWidth = Math.max(0.5, p.zldW * k); this.lineCap = 'round'; this.lineJoin = 'round'; this.shadowColor = 'transparent';
    if (e - s < 0.9995) { this.setLineDash([len * (e - s), len * 3]); this.lineDashOffset = -len * s; } go.call(this); this.restore(); };
  if (text) {
    var cv = cx.canvas, v = TRC || (TRC = document.createElement('canvas')); if (v.width !== cv.width || v.height !== cv.height) { v.width = cv.width; v.height = cv.height; }
    var l = v.getContext('2d'), none = function () {}, pass = function (go) {
      l.save(); l.setTransform(cx.getTransform()); l.font = cx.font; l.fillText = go; l.fill = l.stroke = l.strokeText = l.fillRect = none;
      try { draw(l, true); } finally { delete l.fillText; delete l.fill; delete l.stroke; delete l.strokeText; delete l.fillRect; l.restore(); } };
    l.setTransform(1, 0, 0, 1, 0, 0); l.globalAlpha = 1; l.globalCompositeOperation = 'source-over'; l.clearRect(0, 0, v.width, v.height);
    /* 2 倍の太さでなぞり、字の形の中を抜く（見える太さは設定どおり） */
    pass(function (t, x, y) { on.call(this, function () { this.lineWidth *= 2; P.strokeText.call(this, t, x, y); }); });
    pass(function (t, x, y) { this.save(); this.globalCompositeOperation = 'destination-out'; this.globalAlpha = 1; this.shadowColor = 'transparent'; this.fillStyle = '#000'; P.fillText.call(this, t, x, y); this.restore(); });
    cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.drawImage(v, 0, 0); cx.restore();
    return;
  }
  /* この絵に描く間だけ、描く命令を差し替える */
  cx.fillText = function (t, x, y) { on.call(this, function () { P.strokeText.call(this, t, x, y); }); };
  /* 図形（Path2D）だけを線にする。背景の四角などは、塗りの不透明度のほうで見せる */
  cx.fill = function (a) { if (a instanceof Path2D) on.call(this, function () { P.stroke.call(this, a); }); };
  cx.strokeText = cx.stroke = cx.fillRect = function () {};
  try { cx.save(); draw(cx, true); cx.restore(); } finally { delete cx.fillText; delete cx.fill; delete cx.strokeText; delete cx.stroke; delete cx.fillRect; }
}
/** 書き出しの放射光の式（縮めた絵に掛ける geq） */
export function rayGeq(p) { var d = colorVals(p); return toGeq(raySpec(true), function (n) { return d[n] != null ? d[n] : p[n] != null ? +p[n] : null; }); }
