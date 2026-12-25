// @ts-nocheck
/* ================================================================
   図形（M6）：編集ページの「図形」タブから置く。クリップの種類はテロップ（type: 'title'、st: 'shape'）で、
   描き方だけが図形になる（エフェクト・キーフレーム・アニメーション・書き出しの画像はテロップと同じ仕組み）。
   値（大きさなどは 1080p の画面での px）：spK 形、spW・spH 幅・高さ、spR 角丸、spSW 線の太さ、spFill・spStroke 色、spFillOn 塗る、
   spN 星の先の数・多角形の頂点の数、spIn 星の内側の大きさ（%）
   ================================================================ */
import { motList } from './motion';
import { S } from './state';
import { isChara, poseGallery } from './poseUi';
import { exprGallery } from './exprUi';
import { pic3 } from './three/pics';
import { canDir } from './glb';
import { A, h } from './util';
import { C, M, P } from './project';
import { imgFor } from './engine';

export var SHAPES = [
  ['rect', '四角形'], ['tri', '三角形'], ['pent', '五角形'], ['hex', '六角形'], ['oct', '八角形'], ['star', '星'], ['circle', '円'], ['diamond', 'ひし形'], ['poly', '多角形'],
  ['rrect', '角丸四角形'],
  ['arR', '右矢印'], ['arLR', '左右矢印'], ['arU', '上矢印'], ['arChev', 'シェブロン'], ['arPent', 'ホームベース'],
  ['ln', '線'], ['lnA', '矢印線'], ['lnAA', '両矢印線'], ['lnD', '丸付きの線'], ['lnDD', '両端が丸の線'], ['lnDA', '丸と矢印の線'],
];
/** 線（幅が長さ、高さが線の太さ。始点・終点の形）：n なし・a 矢印・d 丸 */
var LINES = { ln: ['n', 'n'], lnA: ['n', 'a'], lnAA: ['a', 'a'], lnD: ['n', 'd'], lnDD: ['d', 'd'], lnDA: ['d', 'a'] };
export function isLine(k) { return !!LINES[k]; }
export var SHAPE_DEF = { spK: 'rect', spW: 420, spH: 420, spR: 0, spSW: 0, spFill: '#ffffff', spStroke: '#ffffff', spFillOn: 1, spN: 5, spIn: 45, spStT: 'color', spStroke2: '#ff8a00', spStAng: 90, spStImg: '' };
/** 形を変える。線・矢印・そのほかで大きさの意味が違う（線は高さが太さ）ので、種類が変わったら幅・高さを、その種類の初めの大きさにする */
export function setShapeKind(c, k) {
  var grp = function (x) { return LINES[x] ? 'ln' : x === 'arU' ? 'arU' : /^ar/.test(x) ? 'ar' : 'o'; }, was = grp(sv(c, 'spK'));
  c.spK = k;
  if (grp(k) === was && c.spW != null) return;
  var g = grp(k);
  if (g === 'ln') { c.spW = 600; c.spH = 14; } else if (g === 'ar') { c.spW = 520; c.spH = 300; } else if (g === 'arU') { c.spW = 300; c.spH = 520; } else { c.spW = 420; c.spH = 420; }
}
export function sv(c, k) { var v = c && c[k]; return v == null || v === '' ? SHAPE_DEF[k] : v; }
export function isShape(c) { return !!c && c.type === 'title' && c.st === 'shape'; }

/** 形の頂点（中心 0,0、幅 w・高さ h の中に収める） */
function points(k, w, h, c) {
  /* 多角形：頂点の数（spN）を自由に変えられる */
  var sides = k === 'poly' ? Math.max(3, Math.min(64, Math.round(sv(c, 'spN')))) : { tri: 3, pent: 5, hex: 6, oct: 8, diamond: 4 }[k], pts = [];
  if (k === 'rect' || k === 'rrect') return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  /* 矢印：幅・高さの中に収める（軸の太さは高さの 45%、矢じりの長さは幅の 40%・高さまで） */
  var X = w / 2, Y = h / 2, hl = Math.min(w * 0.4, h), t = h * 0.225;
  if (k === 'arR') return [[-X, -t], [X - hl, -t], [X - hl, -Y], [X, 0], [X - hl, Y], [X - hl, t], [-X, t]];
  if (k === 'arLR') { hl = Math.min(w * 0.3, h); return [[-X, 0], [-X + hl, -Y], [-X + hl, -t], [X - hl, -t], [X - hl, -Y], [X, 0], [X - hl, Y], [X - hl, t], [-X + hl, t], [-X + hl, Y]]; }
  if (k === 'arU') { var hv = Math.min(h * 0.4, w), tw = w * 0.225; return [[0, -Y], [X, -Y + hv], [tw, -Y + hv], [tw, Y], [-tw, Y], [-tw, -Y + hv], [-X, -Y + hv]]; }
  if (k === 'arChev') { var d = Math.min(w * 0.45, h * 0.6); return [[-X, -Y], [X - d, -Y], [X, 0], [X - d, Y], [-X, Y], [-X + d, 0]]; }
  if (k === 'arPent') { var e = Math.min(w * 0.35, h * 0.6); return [[-X, -Y], [X - e, -Y], [X, 0], [X - e, Y], [-X, Y]]; }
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
/** 線の道筋（塗りつぶす形）：太さ th の線と、両端の矢じり（太さの 3 倍）・丸（太さの 2.4 倍） */
function linePath(p, ends, w, th) {
  /* 矢じりは線の太さの 3 倍。ただし線の長さの 35% まで（太い線でも矢じりが線を食わない）。
     軸と矢じりは 1 つの輪郭で描く（重なりの向きが逆になって、つなぎ目に隙間が出ないように） */
  var X = w / 2, t = th / 2, A = Math.min(th * 3, w * 0.35), H2 = Math.max(A / 2, t * 1.6), D = Math.min(th * 1.2, w * 0.2);
  var L = ends[0], R = ends[1], x0 = L === 'd' ? -X + D : -X, x1 = R === 'd' ? X - D : X;
  if (L === 'a') { p.moveTo(-X, 0); p.lineTo(-X + A, -H2); p.lineTo(-X + A, -t); } else p.moveTo(x0, -t);
  if (R === 'a') { p.lineTo(X - A, -t); p.lineTo(X - A, -H2); p.lineTo(X, 0); p.lineTo(X - A, H2); p.lineTo(X - A, t); } else { p.lineTo(x1, -t); p.lineTo(x1, t); }
  if (L === 'a') { p.lineTo(-X + A, t); p.lineTo(-X + A, H2); } else p.lineTo(x0, t);
  p.closePath();
  if (L === 'd') { p.moveTo(-X + D * 2, 0); p.arc(-X + D, 0, D, 0, Math.PI * 2); }
  if (R === 'd') { p.moveTo(X, 0); p.arc(X - D, 0, D, 0, Math.PI * 2); }
}
/** 形の道筋（中心 0,0、幅 w・高さ hh、角丸 r）。マスクでも使う。o は spN・spIn を持つもの */
export function shapePath(kind, w, hh, r, o) {
  var path = new Path2D();
  if (kind === 'circle' || kind === 'ellipse') path.ellipse(0, 0, w / 2, hh / 2, 0, 0, Math.PI * 2);
  else if (LINES[kind]) linePath(path, LINES[kind], w, hh);
  else if (kind === 'rrect') roundPoly(path, points(kind, w, hh, o || {}), Math.max(r || 0, Math.min(w, hh) * 0.2));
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
export function shapeRect(W, H, c) { var k = H / 1080, sw = Math.max(0, sv(c, 'spSW') * k), w = sv(c, 'spW') * k + sw * 2, hh = sv(c, 'spH') * k * (LINES[sv(c, 'spK')] ? 3 : 1) + sw * 2; return [W / 2 - w / 2, H / 2 - hh / 2, w, hh]; }

/* ---------- 左のパネルの一覧 ---------- */
var THUMB = {};
function thumb(k) {
  if (THUMB[k]) return THUMB[k];
  var cv = document.createElement('canvas'); cv.width = 96; cv.height = 96;
  drawShape(cv.getContext('2d'), 96, 96, { spK: k, spW: 680, spH: LINES[k] ? 60 : /^ar/.test(k) && k !== 'arU' ? 420 : 680, spFill: '#9aa4b2', spFillOn: 1 });
  return (THUMB[k] = cv.toDataURL());
}
var CATS = [['基本図形', ['rect', 'rrect', 'circle', 'tri', 'diamond', 'star']], ['多角形', ['pent', 'hex', 'oct', 'poly']],
  ['矢印', ['arR', 'arLR', 'arU', 'arChev', 'arPent']], ['線', ['ln', 'lnA', 'lnAA', 'lnD', 'lnDD', 'lnDA']]];
/* 3D のもの：カメラ、ほかのクリップの親にするヌル（core/scene3.ts）、ライト（core/light3.ts） */
var AUX3 = [['cam3', 'カメラ', '<rect x="14" y="34" width="44" height="32" rx="2"/><path d="M58 46l24-12v32L58 54z"/>'], ['null3', 'ヌル', '<rect x="22" y="22" width="52" height="52"/><path d="M48 36v24M36 48h24"/>'],
  ['lgt:dir', '平行光', '<circle cx="30" cy="30" r="12"/><path d="M46 36l34 14M42 44l30 30M34 48l12 34"/>'], ['lgt:spot', 'スポットライト', '<path d="M40 16h16l6 18H34z"/><path d="M34 34L16 78M62 34l18 44"/><ellipse cx="48" cy="78" rx="32" ry="7"/>'],
  ['lgt:point', '点光源', '<circle cx="48" cy="48" r="13"/><path d="M48 14v12M48 70v12M14 48h12M70 48h12M24 24l8 8M64 64l8 8M72 24l-8 8M32 64l-8 8"/>'], ['lgt:amb', '環境光', '<circle cx="48" cy="48" r="28"/><path d="M48 20v56" /><path d="M58 24v48M68 30v36"/>']];
/* 基本の形（core/model3.ts） */
var PRIM3 = [['md:box', '立方体', '<path d="M48 14l30 17v34L48 82 18 65V31z"/><path d="M18 31l30 17 30-17M48 48v34"/>'], ['md:sph', '球', '<circle cx="48" cy="48" r="32"/><path d="M16 48c0 8 14 13 32 13s32-5 32-13"/>'],
  ['md:cyl', '円柱', '<ellipse cx="48" cy="24" rx="26" ry="9"/><path d="M22 24v48c0 5 12 9 26 9s26-4 26-9V24"/>'], ['md:cone', '円すい', '<path d="M22 72L48 14l26 58"/><path d="M22 72c0 5 12 9 26 9s26-4 26-9"/>'],
  ['md:tor', 'ドーナツ形', '<ellipse cx="48" cy="48" rx="34" ry="22"/><path d="M34 45c4 6 24 6 28 0"/><path d="M37 48c4-5 18-5 22 0"/>'], ['md:pln', '平面', '<path d="M30 28h52L66 68H14z"/>']];
/** エフェクトページの一覧に出す 3D のもの：[id, 名前] と、そのアイコン */
export function threeItems() { return AUX3.concat(PRIM3).map(function (x) { return ['d3:' + x[0], x[1], '']; }); }
export function threeIcon(id) { var x = AUX3.concat(PRIM3).filter(function (a) { return 'd3:' + a[0] === id; })[0]; return x ? '<svg class="fxico" viewBox="6 6 84 84" width="22" height="22" fill="none" stroke="currentColor" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + x[2] + '</svg>' : ''; }
export function shapeGallery() {
  return CATS.map(function (g) { return '<h4 class="tsh">' + h(g[0]) + '</h4>' + oneGallery(g[1].map(function (k) { return SHAPES.filter(function (x) { return x[0] === k; })[0]; })); }).join('');
}
/** 3D のタブ：カメラ・ヌル・ライト・基本の形・読み込んだ 3D モデル */
export function threeGallery() {
  /* キャラクターを選んでいるときは、ポーズを上に出す */
  var ch = S.sel.map(C).some(isChara), pz = poseGallery() + exprGallery();
  return (ch ? pz + motList() : '') + [['カメラ', AUX3.slice(0, 2)], ['ライト', AUX3.slice(2)], ['基本の形', PRIM3]].map(function (g) {
    return '<h4 class="tsh">' + h(g[0]) + '</h4><div class="tsg" role="list">' + g[1].map(function (x) {
      return '<button class="tsl" role="listitem" title="' + h(x[1]) + 'を追加" aria-label="' + h(x[1]) + 'を追加"' + A('shapeAdd', x[0]) + '><span class="tsb p3" data-p3="' + x[0] + '">' + (pic3(x[0]) ? '<img alt="" src="' + pic3(x[0]) + '">' : '') + '</span><span class="tsn">' + h(x[1]) + '</span></button>';
    }).join('') + '</div>';
  }).join('') + modelList() + (ch ? '' : pz + motList());
}
function modelList() {
  var L = P.media.filter(function (m) { return m.glb; });
  return '<h4 class="tsh">3D モデル</h4>' + (L.length ? '<div class="tsg" role="list">' + L.map(function (m) {
    return '<button class="tsl" role="listitem" data-am="' + m.id + '" title="' + h(m.n) + '" aria-label="' + h(m.n) + 'を追加"' + A('mdPut', m.id) + '><span class="tsb p3" data-p3="g:' + m.id + '">' + (m.thumb ? '<img src="' + h(m.thumb) + '" alt="" style="object-fit:cover">' : '') + '</span><span class="tsn" data-noi18n>' + h(m.n) + '</span></button>';
  }).join('') + '</div>' : '') + '<button class="b" style="width:100%;margin-top:8px"' + A('mdPick') + '>3D モデルを読み込み</button>' + (canDir() ? '<button class="b" style="width:100%;margin-top:6px"' + A('mdDir') + '>フォルダーを読み込み</button>' : '') + '<p class="mu" style="margin:8px 0 0">GLB・glTF・VRM・PMX・PMD・FBX・OBJ・STL に対応しています。画像が別のファイルになっているモデル（PMX・PMD・FBX）は、画像といっしょに入った ZIP のまま読み込んでください。PMX・PMD は、フォルダーのままでも読み込めます。</p>';
}
function oneGallery(L) {
  return '<div class="tsg" role="list">' + L.map(function (x) {
    return '<button class="tsl" role="listitem" title="' + h(x[1]) + 'を追加" aria-label="' + h(x[1]) + 'を追加"' + A('shapeAdd', x[0]) + '><span class="tsb"><img src="' + thumb(x[0]) + '" alt=""></span><span class="tsn">' + h(x[1]) + '</span></button>';
  }).join('') + '</div>';
}
