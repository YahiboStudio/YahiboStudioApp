// @ts-nocheck
/* ================================================================
   図形（M6）：編集ページの「図形」タブから置く。クリップの種類はテロップ（type: 'title'、st: 'shape'）で、
   描き方だけが図形になる（エフェクト・キーフレーム・アニメーション・書き出しの画像はテロップと同じ仕組み）。
   値（大きさなどは 1080p の画面での px）：spK 形、spW・spH 幅・高さ、spR 角丸、spSW 線の太さ、spFill・spStroke 色、spFillOn 塗る、
   spN 星の先の数・多角形の頂点の数、spIn 星の内側の大きさ（%）
   ================================================================ */
import { A, h } from './util';
import { M } from './project';
import { imgFor } from './engine';

export var SHAPES = [
  ['rect', '四角形'], ['tri', '三角形'], ['pent', '五角形'], ['hex', '六角形'], ['oct', '八角形'], ['star', '星'], ['circle', '円'], ['diamond', 'ひし形'], ['poly', '多角形'],
];
export var SHAPE_DEF = { spK: 'rect', spW: 420, spH: 420, spR: 0, spSW: 0, spFill: '#ffffff', spStroke: '#ffffff', spFillOn: 1, spN: 5, spIn: 45, spStT: 'color', spStroke2: '#ff8a00', spStAng: 90, spStImg: '' };
export function sv(c, k) { var v = c && c[k]; return v == null || v === '' ? SHAPE_DEF[k] : v; }
export function isShape(c) { return !!c && c.type === 'title' && c.st === 'shape'; }

/** 形の頂点（中心 0,0、幅 w・高さ h の中に収める） */
function points(k, w, h, c) {
  /* 多角形：頂点の数（spN）を自由に変えられる */
  var sides = k === 'poly' ? Math.max(3, Math.min(64, Math.round(sv(c, 'spN')))) : { tri: 3, pent: 5, hex: 6, oct: 8, diamond: 4 }[k], pts = [];
  if (k === 'rect') return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  if (k === 'star') {
    var n = Math.max(3, Math.round(sv(c, 'spN'))), ir = Math.max(5, Math.min(95, sv(c, 'spIn'))) / 100;
    for (var i = 0; i < n * 2; i++) { var a = -Math.PI / 2 + i * Math.PI / n, r = i % 2 ? ir : 1; pts.push([Math.cos(a) * r * w / 2, Math.sin(a) * r * h / 2]); }
    return pts;
  }
  /* 正多角形：八角形は辺が上下左右に来るように少し回す */
  var off = k === 'oct' ? Math.PI / 8 : k === 'hex' ? 0 : -Math.PI / 2;
  if (k === 'hex') off = Math.PI / 6 - Math.PI / 2;
  for (var j = 0; j < sides; j++) { var b = off + j * 2 * Math.PI / sides; pts.push([Math.cos(b) * w / 2, Math.sin(b) * h / 2]); }
  /* 幅と高さが同じなら正多角形（円に内接する形のまま。縦に引き伸ばさない） */
  return pts;
}
/** 角を丸めた多角形の道筋 */
function roundPoly(cx, pts, r) {
  var n = pts.length;
  if (!(r > 0)) { cx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < n; i++) cx.lineTo(pts[i][0], pts[i][1]); cx.closePath(); return; }
  var mid = function (a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }, m0 = mid(pts[n - 1], pts[0]);
  cx.moveTo(m0[0], m0[1]);
  for (var j = 0; j < n; j++) {
    var p = pts[j], q = pts[(j + 1) % n], o = pts[(j + n - 1) % n];
    var la = Math.hypot(p[0] - o[0], p[1] - o[1]), lb = Math.hypot(q[0] - p[0], q[1] - p[1]);
    cx.arcTo(p[0], p[1], q[0], q[1], Math.min(r, la / 2, lb / 2));
  }
  cx.closePath();
}
/** ストロークの塗り：単色・グラデーション（2 色と角度）・画像（素材の画像を、線の範囲いっぱいに）。座標は図形の真ん中が 0,0 */
function strokePaint(cx, c, w, hh, sw) {
  var t = sv(c, 'spStT'), W2 = w + sw * 2, H2 = hh + sw * 2;
  if (t === 'grad') {
    var a = sv(c, 'spStAng') * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), L = Math.abs(W2 * dx) + Math.abs(H2 * dy);
    var g = cx.createLinearGradient(-dx * L / 2, -dy * L / 2, dx * L / 2, dy * L / 2); g.addColorStop(0, sv(c, 'spStroke')); g.addColorStop(1, sv(c, 'spStroke2')); return g;
  }
  if (t === 'image') {
    var m = sv(c, 'spStImg') && M(sv(c, 'spStImg')), im = m && m.url ? imgFor(m) : null;
    if (im && im.complete && im.naturalWidth) {
      var p = cx.createPattern(im, 'repeat'), k = Math.max(W2 / im.naturalWidth, H2 / im.naturalHeight);
      if (p && p.setTransform) p.setTransform(new DOMMatrix([k, 0, 0, k, -im.naturalWidth * k / 2, -im.naturalHeight * k / 2]));
      if (p) return p;
    }
  }
  return sv(c, 'spStroke');
}
/** 形の道筋（中心 0,0、幅 w・高さ hh、角丸 r）。マスクでも使う。o は spN・spIn を持つもの */
export function shapePath(kind, w, hh, r, o) {
  var path = new Path2D();
  if (kind === 'circle' || kind === 'ellipse') path.ellipse(0, 0, w / 2, hh / 2, 0, 0, Math.PI * 2);
  else roundPoly(path, points(kind, w, hh, o || {}), Math.max(0, r || 0));
  return path;
}
/** 図形を描く（中心は画面の真ん中。位置・拡大率・回転は、呼ぶ側の変換で） */
export function drawShape(cx, W, H, c) {
  var k = H / 1080, w = Math.max(1, sv(c, 'spW') * k), hh = Math.max(1, sv(c, 'spH') * k), kind = sv(c, 'spK'), sw = Math.max(0, sv(c, 'spSW') * k);
  cx.save(); cx.translate(W / 2, H / 2);
  var path = shapePath(kind, w, hh, sv(c, 'spR') * k, c);
  if (+sv(c, 'spFillOn')) { cx.fillStyle = sv(c, 'spFill'); cx.fill(path); }
  /* ストローク（図形の線の太さ）：図形の外側に付ける（図形の大きさはそのままで、まわりに線が付く）。
     太さの 2 倍で描いて、図形の内側を切り抜く。角丸がなければ角をとがらせる（丸い角にすると、ぼやけて見える） */
  if (sw > 0) {
    cx.save();
    var out = new Path2D(); out.rect(-W, -H, W * 2, H * 2); out.addPath(path); cx.clip(out, 'evenodd');
    cx.lineWidth = sw * 2; cx.lineJoin = sv(c, 'spR') > 0 || kind === 'circle' ? 'round' : 'miter'; cx.miterLimit = 20; cx.strokeStyle = strokePaint(cx, c, w, hh, sw); cx.stroke(path);
    cx.restore();
  }
  cx.restore();
}
/** 図形の範囲（アニメーションの中心・ワイプの範囲） */
export function shapeRect(W, H, c) { var k = H / 1080, sw = Math.max(0, sv(c, 'spSW') * k), w = sv(c, 'spW') * k + sw * 2, hh = sv(c, 'spH') * k + sw * 2; return [W / 2 - w / 2, H / 2 - hh / 2, w, hh]; }

/* ---------- 左のパネルの一覧 ---------- */
var THUMB = {};
function thumb(k) {
  if (THUMB[k]) return THUMB[k];
  var cv = document.createElement('canvas'); cv.width = 96; cv.height = 96;
  drawShape(cv.getContext('2d'), 96, 96, { spK: k, spW: 680, spH: 680, spFill: '#9aa4b2', spFillOn: 1 });
  return (THUMB[k] = cv.toDataURL());
}
export function shapeGallery() {
  return '<div class="tsg" role="list">' + SHAPES.map(function (x) {
    return '<button class="tsl" role="listitem" title="' + h(x[1]) + 'を追加" aria-label="' + h(x[1]) + 'を追加"' + A('shapeAdd', x[0]) + '><span class="tsb"><img src="' + thumb(x[0]) + '" alt=""></span><span class="tsn">' + h(x[1]) + '</span></button>';
  }).join('') + '</div>';
}
