// @ts-nocheck
/* ================================================================
   スタイルのエフェクト（M6）：縁取り・シャドー・クリッピング・マスク・グラデーション・凸エッジ（映像・画像のクリップ）
   - 縁取り・グラデーション・凸エッジは「上に重ねる絵」、クリッピング・マスクは「見える範囲（白＝見える）」として、
     クリップの 100% の大きさの絵を作る。プレビューはこの絵を canvas で合成し、書き出しは同じ絵を PNG にして FFmpeg に渡す
     （overlay と alphamerge。プレビューと同じ見た目）
   - シャドーは、拡大・回転・不透明度のあとの形（透明なところを除く）から作る。プレビューは canvas の影、書き出しは
     同じ大きさ（1080p の画面での px）のぼかし（gblur）
   値はクリップに平らに持つ（数値の欄・キーフレームと同じ形）
   ================================================================ */

import { PM_DEF } from './maskDraw';
import { boneHost } from './poseUi';
import { MD_DEF } from '../core/model3';
import { EX_DEF } from '../core/solid';
import { shapePath } from './shapes';
import { chromaKey, chromaOpt } from '../core/chroma';
import { extraUnit } from './fxExtra';
import { C, M } from './project';
import { E, imgFor } from './engine';
import { FXN, FXN_BY, FXN_IDS, FXN_DEF, fvals, fxnOn } from './fxNew';
import { PIX, colorVals } from '../core/fxPix';
import { pixUnit } from './fxGL';
import { customUnit } from './fxCustom';
import { offKeys } from '../core/fxToggle';

/* ---------- 同じエフェクトを重ねる ----------
   1 つ目の値はクリップに平らに持ち、2 つ目からは c.fxx に { 'stShadow~2': { shOp: 60, ... } } の形で持つ。
   掛ける順（c.fxOrder）には 'stShadow~2' のように入る。画面の欄では、クリップの id に '::' と鍵を付けたもの（'c3::stShadow~2'）で値を読み書きする */
export var MULTI = { sel: 1, rblur: 1, lblur: 1, fxblur: 1, fxmosaic: 1, vig: 1, stBorder: 1, stGrad: 1, stBevel: 1, stCrop: 1, stMask: 1, pm: 1, stShadow: 1 };
FXN.forEach(function (d) { if (d.kind === 'pix' || d.kind === 'pth' || d.kind === 'ani' || d.kind === 'ctl' || d.kind === 'cus' && !d.kf0) MULTI[d.id] = 1; });
export function baseOf(key) { return String(key).split('~')[0]; }
/** そのエフェクトの値を持つもの（1 つ目はクリップ、2 つ目からは c.fxx の中） */
export function paramsOf(c, key) { return key.indexOf('~') < 0 ? c : (c.fxx && c.fxx[key]) || null; }
/** '::' 付きの id から、値を持つものを探す（数値の欄・色の欄が使う） */
/** モデルの材質（'mt:素材:番号'）の値を持つもの。モデルの編集画面（modelEdit.ts）が入れる */
export var MATHOST = { get: function () { return null; } };
export function hostById(cid) {
  cid = String(cid); if (cid.slice(0, 3) === 'mt:') return MATHOST.get(cid); if (cid.slice(0, 3) === 'bn:') return boneHost(cid); var i = cid.indexOf('::');
  if (i < 0) return C(cid);
  var c = C(cid.slice(0, i)); return c && c.fxx ? c.fxx[cid.slice(i + 2)] || null : null;
}
/** 同じエフェクトをもう 1 つ足す（新しい鍵を返す）。値は既定の値から */
export function addInstance(c, u, init) {
  c.fxx = c.fxx || {};
  var n = 2; while (c.fxx[u + '~' + n] || c.fxOff && c.fxOff[u + '~' + n]) n++;
  var key = u + '~' + n; c.fxx[key] = Object.assign({}, init || {});
  /* 前に同じ番号で付けていたもののキーフレームが残っていれば捨てる */
  if (c.kf) Object.keys(c.kf).forEach(function (k) { if (k.indexOf(key + '/') === 0) delete c.kf[k]; });
  return key;
}

/** 既定の値 */
export var DECO_DEF = {
  slS: '', slX: 0, slY: 0, slW: 30, slH: 30, slR: 0, slF: 8, slE: 0, slInv: 0, slA: 'color', slC: '#3c8c3c', slT: 15,
  fxBlurAsp: 100, fxMosAsp: 100, fxMosT: 'sq', fxMosG: 2, fxMosGo: 50,
  bdW: 0, bdC: '#ffffff', bdT: 'color', bdC2: '#ff8a00', bdAng: 90, bdImg: '', bdJ: '',
  shOp: 0, shX: 12, shY: 12, shB: 16, shC: '#000000',
  cpL: 0, cpR: 0, cpT: 0, cpB: 0,
  mkS: '', mkX: 0, mkY: 0, mkW: 60, mkH: 60, mkF: 20, mkInv: 0, mkR: 0, mkN: 5, mkIn: 45,
  grOp: 0, grA: '#ff8a00', grB: '#6a00ff', grAng: 90, grT: 'linear', grX: 0, grY: 0, grS: 100, grAo: 100, grBo: 100,
  bvW: 0, bvL: 60,
  rbA: 0, rbX: 0, rbY: 0, lbR: 0,
  rsOn: 0, rsW: 100, rsH: 100, flOn: 0, flH: 1, flV: 0, lpOn: 0, lpX: 0, lpY: 0, lpN: 2,
  ckOn: 0, ckC: '#00ff00', ckT: 30, ckB: 10, ckSp: 50,
  glS: 0, glR: 20, flA: 0, flC: '#ffffff', dcOn: 0, dcA: 0, dcP: 0, dcF: 0, srA: 0, rpA: 0, rpL: 80, rpS: 1, rpX: 0, rpY: 0, caA: 0, caD: 0, fdI: 0, fdO: 0, moS: 0, moC: '#ffffff', moF: 0, icM: '', icO: 100, icB: 'normal', sgM: '', sgA: 20, sgI: 0, fcM: '', fcA: 24, fcC: '#000000',
};
Object.assign(DECO_DEF, FXN_DEF);
export function dv(c, k) { var v = c && c[k]; return v == null || v === '' ? DECO_DEF[k] : v; }
Object.assign(DECO_DEF, EX_DEF, MD_DEF, PM_DEF);
export function hasOver(c) { return dv(c, 'bdW') > 0 || dv(c, 'grOp') > 0 || dv(c, 'bvW') > 0; }
export function hasMask(c) { return !!dv(c, 'mkS') || dv(c, 'cpL') > 0 || dv(c, 'cpR') > 0 || dv(c, 'cpT') > 0 || dv(c, 'cpB') > 0; }
export function hasShadow(c) { return dv(c, 'shOp') > 0; }
export function hasDeco(c) { return !!c && (hasOver(c) || hasMask(c) || hasShadow(c)); }
/** 掛ける順を変えた・スタイルがある（書き出しに順を渡す） */
export function needsOrder(c) { return !!c && (FXN_IDS.some(function (u) { return fxnOn(c, u); }) || !!c.slS || !!+c.pmS || Object.keys(c.fxx || {}).some(function (k) { return /^(sel|pm)~/.test(k); }) || hasOver(c) || hasMask(c) || (+c.rbA || 0) >= 0.5 || (+c.lbR || 0) >= 0.5 || !!+c.rsOn || !!+c.flOn || !!+c.lpOn || !!+c.ckOn || (+c.glS || 0) > 0 || (+c.flA || 0) > 0 || !!+c.dcOn || (+c.srA || 0) > 0 || (+c.rpA || 0) > 0 || (+c.caA || 0) > 0 || (+c.moS || 0) > 0 || !!c.icM || !!c.sgM || !!c.fcM || !!(c.fxOrder && c.fxOrder.length) || !!(c.fxx && Object.keys(c.fxx).length)); }

function rgb(hex) { var m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); var v = m ? parseInt(m[1], 16) : 0; return [v >> 16 & 255, v >> 8 & 255, v & 255]; }
function rgba(hex, a) { var c = rgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

var CACHE = {}, KEYS = [];
function cached(key, make) { if (CACHE[key]) return CACHE[key]; var v = make(); CACHE[key] = v; KEYS.push(key); if (KEYS.length > 40) delete CACHE[KEYS.shift()]; return v; }

/* ---------- エフェクトの順番 ----------
   色補正（color）・ぼかし（fxblur）・モザイク（fxmosaic）・周辺を暗く（vig）・縁取り・グラデーション・凸エッジ・クリッピング・マスクは、
   c.fxOrder の順に掛ける（エフェクトコントロールでドラッグして変える）。モーションとシャドーは最後（拡大・回転のあと） */
/* 変形：リサイズ（rsz）は拡大率と同じくエフェクトのあと（モーションの段。engine.ts・書き出しの scale）に掛けるので、順番の欄には並ぶが絵の上では何もしない。
   左右反転（flip）・画像ループ（loop）は、ほかのエフェクトと同じく順に掛ける（絵の大きさは変えない） */
export var UNITS = ['sel', 'color', 'fxblur', 'fxmosaic', 'rblur', 'lblur', 'mblur', 'vig', 'stBorder', 'stGrad', 'stBevel', 'stCrop', 'stMask', 'pm', 'stShadow', 'rsz', 'flip', 'loop', 'chroma', 'glow', 'flash', 'dclip', 'sharp', 'ripple', 'rgbs', 'mono', 'icomp', 'seg', 'face', 'fade'].concat(FXN_IDS);
export var OVER_UNITS = { stBorder: 1, stGrad: 1, stBevel: 1 }, MASK_UNITS = { stCrop: 1, stMask: 1 };
export function styleOn(c, key) {
  return key === 'stBorder' ? dv(c, 'bdW') > 0 : key === 'stShadow' ? dv(c, 'shOp') > 0 : key === 'stCrop' ? (dv(c, 'cpL') > 0 || dv(c, 'cpR') > 0 || dv(c, 'cpT') > 0 || dv(c, 'cpB') > 0) :
    key === 'stMask' ? !!dv(c, 'mkS') : key === 'stGrad' ? dv(c, 'grOp') > 0 : key === 'stBevel' ? dv(c, 'bvW') > 0 : false;
}
export function unitOn(c, key, colorOn) {
  var u = baseOf(key); c = paramsOf(c, key); if (!c) return false;
  if (u === 'color') return !!colorOn;
  if (u === 'sel') return !!c.slS;
  if (u === 'pm') return !!+c.pmS;
  if (u === 'fxblur') return (+c.fxBlur || 0) >= 0.05;
  if (u === 'fxmosaic') return (+c.fxMosaic || 0) >= 1;
  if (u === 'vig') return (+c.fxVig || 0) >= 0.5;
  if (u === 'rblur') return (+c.rbA || 0) >= 0.5;
  /* モーションブラーは動き全体に掛かる（engine.ts の mbDraw）。順番の欄には並ぶが、絵の上では何もしない */
  if (u === 'mblur') return (+c.mb || 0) > 0;
  if (u === 'lblur') return (+c.lbR || 0) >= 0.5;
  if (u === 'rsz') return !!+c.rsOn;
  if (u === 'flip') return !!+c.flOn;
  if (u === 'loop') return !!+c.lpOn;
  if (u === 'chroma') return !!+c.ckOn;
  if (u === 'glow') return (+c.glS || 0) > 0;
  if (u === 'flash') return (+c.flA || 0) > 0;
  if (u === 'dclip') return !!+c.dcOn;
  if (u === 'sharp') return (+c.srA || 0) > 0;
  if (u === 'ripple') return (+c.rpA || 0) > 0;
  if (u === 'rgbs') return (+c.caA || 0) > 0;
  if (u === 'mono') return (+c.moS || 0) > 0;
  /* 素材をまだ選んでいない（''）ときも欄は表示し、「画像・動画ファイルを読み込み」から選べるようにする。削除すると icM がなくなる */
  if (u === 'icomp') return c.icM != null;
  if (u === 'seg') return !!c.sgM;
  if (u === 'face') return !!c.fcM;
  /* フェードは不透明度に掛ける（engine.ts）。順番の欄には並ぶが、絵の上では何もしない */
  if (u === 'fade') return (+c.fdI || 0) > 0 || (+c.fdO || 0) > 0;
  if (FXN_BY[u]) return fxnOn(c, u);
  return styleOn(c, u);
}
/** 掛ける順（付いていないものも含む） */
export function fxOrder(c) {
  var extra = Object.keys(c && c.fxx || {}).concat(offKeys(c).filter(function (k) { return k.indexOf('~') > 0; }));
  var o = (c && c.fxOrder || []).filter(function (u, i, a) { return (UNITS.indexOf(u) >= 0 || extra.indexOf(u) >= 0) && a.indexOf(u) === i; });
  /* モザイクは前の版ではぼかしと 1 つ（fxblur）だったので、並びにないときは、ぼかしのすぐあとに入れる */
  UNITS.concat(extra).forEach(function (u) { if (o.indexOf(u) >= 0) return; var b = u === 'fxmosaic' ? o.indexOf('fxblur') : -1; if (b >= 0) o.splice(b + 1, 0, u); else o.push(u); });
  return o;
}
/** 付いているものを、掛ける順に */
export function activeOrder(c, colorOn) { return fxOrder(c).filter(function (u) { var d = FXN_BY[baseOf(u)]; return !(d && d.kind === 'ctl') && unitOn(c, u, colorOn); }); } /* 制御（スライダーなど）は絵を変えないので除く */
/** 欄に並べるもの：付いているものと、無効にしているもの */
export function shownOrder(c, colorOn) { var off = offKeys(c); return fxOrder(c).filter(function (u) { return unitOn(c, u, colorOn) || off.indexOf(u) >= 0; }); }
/** u を、付いているものの最後に回す（新しく付けたとき） */
export function moveLast(c, u) { var o = fxOrder(c).filter(function (x) { return x !== u; }); o.push(u); c.fxOrder = o; }
/** u を before の前に移す（before が null なら最後） */
export function moveBefore(c, u, before) { var o = fxOrder(c).filter(function (x) { return x !== u; }), i = before ? o.indexOf(before) : -1; if (i < 0) o.push(u); else o.splice(i, 0, u); c.fxOrder = o; }

var OVER_KEYS = { stBorder: ['bdW', 'bdC', 'bdT', 'bdC2', 'bdAng', 'bdImg', 'bdJ'], stGrad: ['grOp', 'grA', 'grB', 'grAng', 'grT', 'grX', 'grY', 'grS', 'grAo', 'grBo'], stBevel: ['bvW', 'bvL'] }, MASK_KEYS = { stCrop: ['cpL', 'cpR', 'cpT', 'cpB'], stMask: ['mkS', 'mkX', 'mkY', 'mkW', 'mkH', 'mkF', 'mkInv', 'mkR', 'mkN', 'mkIn'] };
function keyOf(c, keys, w, h, k) { return keys.map(function (x) { return dv(c, x); }).join('|') + '@' + w + 'x' + h + '@' + k.toFixed(4); }

/** 縁取りの色を塗る：単色・グラデーション（2 色と角度）・画像（素材の画像を範囲いっぱいに）。
    ctx の今の合成のしかた（source-in など）で、範囲 x0・y0・w・h に塗る。画像がまだ読み込めていなければ単色 */
function borderImg(c) { var id = dv(c, 'bdImg'), m = id && M(id); if (!m || !m.url) return null; var im = imgFor(m); return im.complete && im.naturalWidth ? im : null; }
export function paintBorder(ctx, c, x0, y0, w, h) {
  var t = dv(c, 'bdT');
  if (t === 'image') { var im = borderImg(c); if (im) { var s = Math.max(w / im.naturalWidth, h / im.naturalHeight), iw = im.naturalWidth * s, ih = im.naturalHeight * s; ctx.drawImage(im, x0 + (w - iw) / 2, y0 + (h - ih) / 2, iw, ih); return; } }
  if (t === 'grad') {
    var a = dv(c, 'bdAng') * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), L = Math.abs(w * dx) + Math.abs(h * dy), cx0 = x0 + w / 2, cy0 = y0 + h / 2;
    var g = ctx.createLinearGradient(cx0 - dx * L / 2, cy0 - dy * L / 2, cx0 + dx * L / 2, cy0 + dy * L / 2);
    g.addColorStop(0, rgba(dv(c, 'bdC'), 1)); g.addColorStop(1, rgba(dv(c, 'bdC2'), 1)); ctx.fillStyle = g; ctx.fillRect(x0, y0, w, h); return;
  }
  ctx.fillStyle = rgba(dv(c, 'bdC'), 1); ctx.fillRect(x0, y0, w, h);
}
/** 上に重ねる絵（w×h、k は 1080p に対する倍率）。u：stBorder・stGrad・stBevel */
export function overCanvas(c, u, w, h, k) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  return cached('o' + u + keyOf(c, OVER_KEYS[u], w, h, k) + (u === 'stBorder' && dv(c, 'bdT') === 'image' ? (borderImg(c) ? '+' : '-') : ''), function () {
    /* 縁取りは絵の外側に付ける：絵より上下左右に縁の太さ（borderPad）だけ大きい絵 */
    var bp = u === 'stBorder' ? borderPad(c, k) : 0;
    var cv = document.createElement('canvas'); cv.width = w + 2 * bp; cv.height = h + 2 * bp; var x = cv.getContext('2d');
    if (u === 'stGrad') { x.putImageData(gradData(x, c, w, h), 0, 0); }
    else if (u === 'stBevel') {
      var bw = Math.min(dv(c, 'bvW') * k, w / 2, h / 2), bl = dv(c, 'bvL') / 100;
      var poly = function (pts, col) { x.beginPath(); pts.forEach(function (p, i) { if (i) x.lineTo(p[0], p[1]); else x.moveTo(p[0], p[1]); }); x.closePath(); x.fillStyle = col; x.fill(); };
      poly([[0, 0], [w, 0], [w - bw, bw], [bw, bw]], 'rgba(255,255,255,' + 0.75 * bl + ')');
      poly([[0, 0], [bw, bw], [bw, h - bw], [0, h]], 'rgba(255,255,255,' + 0.45 * bl + ')');
      poly([[w, 0], [w, h], [w - bw, h - bw], [w - bw, bw]], 'rgba(0,0,0,' + 0.45 * bl + ')');
      poly([[0, h], [bw, h - bw], [w - bw, h - bw], [w, h]], 'rgba(0,0,0,' + 0.75 * bl + ')');
    } else {
      /* 縁の形を描いてから、その形の中だけを色・グラデーション・画像で塗る */
      x.lineWidth = bp; x.lineJoin = 'miter'; x.strokeStyle = '#fff'; x.strokeRect(bp / 2, bp / 2, w + bp, h + bp);
      x.globalCompositeOperation = 'source-in'; paintBorder(x, c, 0, 0, w + 2 * bp, h + 2 * bp); x.globalCompositeOperation = 'source-over';
    }
    return cv;
  });
}

/** 見える範囲（w×h）。alpha：プレビュー用（白、見えるところほど不透明）、gray：書き出し用（明るいほど見える、不透明） */
export function maskCanvas(c, u, w, h, k, gray) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  return cached((gray ? 'g' : 'm') + u + keyOf(c, MASK_KEYS[u], w, h, k), function () {
    /* 絵と同じ細かさで計算する（縮めて計算して引き伸ばすと、ぼかしの少ない縁がガタガタになる）。とても大きい絵だけ 4096px まで */
    var s = Math.min(1, 4096 / Math.max(w, h)), mw = Math.max(1, Math.round(w * s)), mh = Math.max(1, Math.round(h * s));
    var sm = document.createElement('canvas'); sm.width = mw; sm.height = mh; var sx = sm.getContext('2d'), im = sx.createImageData(mw, mh), d = im.data;
    var shape = u === 'stMask' ? dv(c, 'mkS') : '', cx = (0.5 + dv(c, 'mkX') / 100) * w, cy = (0.5 + dv(c, 'mkY') / 100) * h, rx = Math.max(1, dv(c, 'mkW') / 200 * w), ry = Math.max(1, dv(c, 'mkH') / 200 * h);
    var f = Math.max(0.5, dv(c, 'mkF') * k), inv = !!+dv(c, 'mkInv');
    var cp = u === 'stCrop', l = cp ? dv(c, 'cpL') / 100 * w : 0, r = cp ? w - dv(c, 'cpR') / 100 * w : w, t = cp ? dv(c, 'cpT') / 100 * h : 0, b = cp ? h - dv(c, 'cpB') / 100 * h : h;
    var sstep = function (e) { return e <= 0 ? 0 : e >= 1 ? 1 : e * e * (3 - 2 * e); };
    /* 図形タブの形・角丸の四角：形を塗って、境界はぼかしで柔らかくする（四角・円は下の計算のまま） */
    var shA = null;
    if (shape && shape !== 'ellipse' && !(shape === 'rect' && !(dv(c, 'mkR') > 0))) {
      var pc = document.createElement('canvas'); pc.width = mw; pc.height = mh; var px2 = pc.getContext('2d');
      px2.filter = 'blur(' + (f * s / 3).toFixed(2) + 'px)'; px2.translate(cx * s, cy * s); px2.scale(s, s); px2.fillStyle = '#fff';
      px2.fill(shapePath(shape, rx * 2, ry * 2, dv(c, 'mkR') / 100 * Math.min(rx, ry), { spN: dv(c, 'mkN'), spIn: dv(c, 'mkIn') }));
      shA = px2.getImageData(0, 0, mw, mh).data;
    }
    for (var j = 0; j < mh; j++) for (var i = 0; i < mw; i++) {
      var px = (i + 0.5) / s, py = (j + 0.5) / s, v = px >= l && px < r && py >= t && py < b ? 1 : 0;
      if (v && shA) { var sa = shA[(j * mw + i) * 4 + 3] / 255; v *= inv ? 1 - sa : sa; }
      else if (v && shape) {
        var dist;
        if (shape === 'ellipse') { var ex = (px - cx) / rx, ey = (py - cy) / ry, rr = Math.sqrt(ex * ex + ey * ey); dist = (rr - 1) * Math.min(rx, ry); }
        else { var qx = Math.abs(px - cx) - rx, qy = Math.abs(py - cy) - ry; dist = qx > 0 || qy > 0 ? Math.sqrt(Math.max(qx, 0) * Math.max(qx, 0) + Math.max(qy, 0) * Math.max(qy, 0)) : Math.max(qx, qy); }
        var a = sstep(0.5 - dist / f);
        v *= inv ? 1 - a : a;
      }
      var o = (j * mw + i) * 4, g = Math.round(v * 255);
      if (gray) { d[o] = d[o + 1] = d[o + 2] = g; d[o + 3] = 255; } else { d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = g; }
    }
    sx.putImageData(im, 0, 0);
    if (mw === w && mh === h) return sm;
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h; var x = cv.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(sm, 0, 0, w, h);
    return cv;
  });
}

/* ---------- 選択範囲（sel） ----------
   その下に並んだエフェクト（次の選択範囲の前まで）を、範囲の中だけに掛ける。
   slS：rect・ellipse、slX・slY：中心のずれ（絵に対する %）、slW・slH：幅・高さ（%）、slR：回転（度）、
   slF：境界のぼかし（1080p の px）、slE：広げる・狭める（px）、slInv：範囲の外に掛ける */
var SEL_KEYS = ['slS', 'slX', 'slY', 'slW', 'slH', 'slR', 'slF', 'slE', 'slInv', 'slP'];
/** 選択範囲の形（w×h）。alpha：プレビュー用（白、範囲の中ほど不透明）、gray：書き出し用（明るいほど範囲の中） */
export function selCanvas(c, w, h, k, gray) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  return cached((gray ? 'sg' : 'sm') + keyOf(c, SEL_KEYS, w, h, k), function () {
    var s = Math.min(1, 2048 / Math.max(w, h)), mw = Math.max(1, Math.round(w * s)), mh = Math.max(1, Math.round(h * s));
    var cv = document.createElement('canvas'); cv.width = mw; cv.height = mh; var x = cv.getContext('2d'), im = x.createImageData(mw, mh), d = im.data;
    var cx = (0.5 + dv(c, 'slX') / 100) * w, cy = (0.5 + dv(c, 'slY') / 100) * h, e = dv(c, 'slE') * k;
    var rx = Math.max(0.5, dv(c, 'slW') / 200 * w + e), ry = Math.max(0.5, dv(c, 'slH') / 200 * h + e);
    var f = Math.max(0.5, dv(c, 'slF') * k), inv = !!+dv(c, 'slInv'), ell = dv(c, 'slS') === 'ellipse';
    var an = -dv(c, 'slR') * Math.PI / 180, ca = Math.cos(an), sa = Math.sin(an);
    var sstep = function (t) { return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); };
    /* パス：点（中心からの位置を、幅・高さの半分に対する割合で）を塗り、境界はぼかしで柔らかく、広げる・狭めるは縁の太さで */
    var P = dv(c, 'slS') === 'path' && Array.isArray(c.slP) && c.slP.length >= 3 ? c.slP : null, pa = null;
    if (P) {
      var hw0 = Math.max(0.5, dv(c, 'slW') / 200 * w), hh0 = Math.max(0.5, dv(c, 'slH') / 200 * h);
      var pc = document.createElement('canvas'); pc.width = mw; pc.height = mh; var px2 = pc.getContext('2d');
      px2.filter = f > 0.6 ? 'blur(' + (f * s / 3).toFixed(2) + 'px)' : 'none';
      px2.translate(cx * s, cy * s); px2.rotate(dv(c, 'slR') * Math.PI / 180); px2.scale(s, s);
      px2.beginPath(); P.forEach(function (q, n) { var X = q[0] * hw0, Y = q[1] * hh0; if (n) px2.lineTo(X, Y); else px2.moveTo(X, Y); }); px2.closePath();
      px2.fillStyle = '#fff'; px2.fill(); px2.lineJoin = 'round';
      if (e > 0) { px2.lineWidth = 2 * e; px2.strokeStyle = '#fff'; px2.stroke(); }
      else if (e < 0) { px2.globalCompositeOperation = 'destination-out'; px2.lineWidth = -2 * e; px2.strokeStyle = '#000'; px2.stroke(); }
      pa = px2.getImageData(0, 0, mw, mh).data;
    }
    for (var j = 0; j < mh; j++) for (var i = 0; i < mw; i++) {
      if (pa) { var a0 = pa[(j * mw + i) * 4 + 3] / 255; if (inv) a0 = 1 - a0; var o0 = (j * mw + i) * 4, g0 = Math.round(a0 * 255); if (gray) { d[o0] = d[o0 + 1] = d[o0 + 2] = g0; d[o0 + 3] = 255; } else { d[o0] = d[o0 + 1] = d[o0 + 2] = 255; d[o0 + 3] = g0; } continue; }
      var px = (i + 0.5) / s - cx, py = (j + 0.5) / s - cy, qx = px * ca - py * sa, qy = px * sa + py * ca, dist;
      if (ell) { var ex = qx / rx, ey = qy / ry; dist = (Math.sqrt(ex * ex + ey * ey) - 1) * Math.min(rx, ry); }
      else { var ax = Math.abs(qx) - rx, ay = Math.abs(qy) - ry; dist = ax > 0 || ay > 0 ? Math.hypot(Math.max(ax, 0), Math.max(ay, 0)) : Math.max(ax, ay); }
      var a = sstep(0.5 - dist / f); if (inv) a = 1 - a;
      var o = (j * mw + i) * 4, g = Math.round(a * 255);
      if (gray) { d[o] = d[o + 1] = d[o + 2] = g; d[o + 3] = 255; } else { d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = g; }
    }
    x.putImageData(im, 0, 0);
    if (mw === w && mh === h) return cv;
    var o2 = document.createElement('canvas'); o2.width = w; o2.height = h; var x2 = o2.getContext('2d'); x2.imageSmoothingQuality = 'high'; x2.drawImage(cv, 0, 0, w, h);
    return o2;
  });
}

/** プレビュー：重ねる絵・見える範囲を 1 つ掛ける（buf は w×h の 2D canvas） */
/* ---------- 透けている絵へのスタイル ----------
   縁取り・グラデーション・凸エッジは、上に並んだエフェクトを掛けたあとの形（透けていない所）に掛ける。
   透ける所のない四角い絵は、これまでどおり四角の枠・面取りで描く */
var CUTS = { pm: 1, chroma: 1, stCrop: 1, stMask: 1, dclip: 1, ripple: 1, stBorder: 1, stShadow: 1, zlk: 1 }, AL = {};
/** 素材そのものに透けている所があるか（素材ごとに 1 回だけ、小さく描いて調べる） */
export function mediaAlpha(c) {
  var m = c && c.type === 'media' && M(c.m); if (!m) return false; if (m.psd || m.seq) return true; if (!m.url) return false;
  var key = m.id + '|' + m.url; if (AL[key] != null) return AL[key];
  var src = null;
  if (m.k === '画像') { var im = imgFor(m); if (im.complete && im.naturalWidth) src = im; }
  else if (m.k === '映像') { if (/\.(mp4|m4v|mpe?g|ts|m2ts|wmv|flv|3gp)$/i.test(m.n || m.file || '')) return AL[key] = false; var v = E.els[c.id]; if (E.feed && E.feed.v[c.id]) src = E.feed.v[c.id]; else if (v && v.readyState >= 2 && v.videoWidth) src = v; else if (E.last[c.id]) src = E.last[c.id]; }
  if (!src) return false;
  try { var cv = document.createElement('canvas'); cv.width = cv.height = 128; var x = cv.getContext('2d'); x.drawImage(src, 0, 0, 128, 128); var d = x.getImageData(0, 0, 128, 128).data, n = 0; for (var i = 3; i < d.length; i += 4) if (d[i] < 250) n++; return AL[key] = n > 0; } catch (e) { return AL[key] = false; }
}
/** key のエフェクトを、絵の形（透けていない所）に沿って掛けるか */
export function shaped(c, key) {
  if (mediaAlpha(c)) return true;
  var o = activeOrder(c, false), i = o.indexOf(key);
  return o.slice(0, i < 0 ? 0 : i).some(function (q) { var u = baseOf(q), p = paramsOf(c, q); return CUTS[u] || u === 'seg' && dv(p, 'sgM') === 'cut' || !!(PIX[u] && PIX[u].pad); });
}
export function applyUnit(buf, c0, key, k, title, rect, t, full) {
  var u = baseOf(key), c = paramsOf(c0, key); if (!c) return;
  var x = buf.getContext('2d'), r = rect || { x: 0, y: 0, w: buf.width, h: buf.height };
  if (u === 'stShadow') return shadowUnit(buf, x, c, k);
  if (title && (u === 'stBorder' || u === 'stGrad' || u === 'stBevel')) return titleUnit(buf, x, c, u, k, null);
  if (OVER_UNITS[u] && shaped(c0, key)) return titleUnit(buf, x, c, u, k, full || r);
  if (u === 'mblur' || u === 'rsz' || u === 'fade' || u === 'sel') return;
  /* 追加したエフェクト（fxNew.ts）。動き・切り抜き・文字の描き方を変えるものは、絵の上では何もしない */
  if (FXN_BY[u]) { var kd = FXN_BY[u].kind; if (kd === 'pix') pixUnit(buf, x, u, fvals(c, u), k, t || 0, r); else if (kd === 'cus') customUnit(buf, x, u, fvals(c, u), k, t || 0, u === 'zpt' && title ? { x: 0, y: 0, w: buf.width, h: buf.height } : r, title); return; }
  if (extraUnit(buf, x, c, u, k, r, c0, t)) return;
  if (u === 'chroma') { var im = x.getImageData(0, 0, buf.width, buf.height); chromaKey(im.data, chromaOpt(dv(c, 'ckC'), dv(c, 'ckT'), dv(c, 'ckB'), dv(c, 'ckSp'))); x.putImageData(im, 0, 0); return; }
  if (u === 'flip' || u === 'loop') {
    /* テロップは、文字のある範囲を中心に反転・敷き詰める（画面全体で反転すると、位置まで反対側へ動くため） */
    if (title) { var bb = alphaBox(x, buf.width, buf.height); if (!bb) return; r = { x: bb[0], y: bb[1], w: bb[2], h: bb[3] }; }
    return geoUnit(buf, x, c, u, r);
  }
  if (u === 'rblur' || u === 'lblur') return blurUnit(buf, x, c, u, k, title, r);
  x.save();
  if (OVER_UNITS[u]) { var bp = u === 'stBorder' ? borderPad(c, k) : 0; x.globalCompositeOperation = 'source-over'; x.drawImage(overCanvas(c, u, r.w, r.h, k), r.x - bp, r.y - bp); }
  else if (MASK_UNITS[u]) { x.globalCompositeOperation = 'destination-in'; x.drawImage(maskCanvas(c, u, r.w, r.h, k, false), r.x, r.y); }
  x.restore();
}
/* ---------- グラデーション ----------
   1 画素ずつ計算して、ディザ（ごく小さな揺らぎ）を加えてから 8 bit にする。canvas のグラデーションは
   色の段がそのまま縞に見える（特に不透明度を下げたとき）ので使わない。書き出しも、この絵（PNG）を使う。
   grT：linear（線形）・radial（円形）、grX・grY：中心のずれ（%）、grS：広がり（%）、grA・grB と grAo・grBo：両端の色と不透明度、grOp：全体の不透明度 */
function lin(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
function gam(v) { return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; }
/* リニア → sRGB（0〜255 の小数）の表（4096 段。画素ごとに pow を計算しない） */
var GAM = null;
function gamT() { if (!GAM) { GAM = new Float32Array(4097); for (var i = 0; i <= 4096; i++) GAM[i] = 255 * gam(i / 4096); } return GAM; }
export function gradData(x, c, w, h) {
  var im = x.createImageData(w, h), d = im.data, A = rgb(dv(c, 'grA')), B = rgb(dv(c, 'grB'));
  var op = Math.max(0, Math.min(1, dv(c, 'grOp') / 100)), aA = op * Math.max(0, Math.min(1, dv(c, 'grAo') / 100)), aB = op * Math.max(0, Math.min(1, dv(c, 'grBo') / 100));
  /* 色は光の強さ（リニア）で混ぜる：sRGB のまま混ぜると、真ん中がくすむ */
  var la = A.map(lin), lb = B.map(lin), G = gamT();
  var radial = dv(c, 'grT') === 'radial', sc = Math.max(0.05, dv(c, 'grS') / 100);
  var cx = w * (0.5 + dv(c, 'grX') / 100), cy = h * (0.5 + dv(c, 'grY') / 100);
  var an = dv(c, 'grAng') * Math.PI / 180, dx = Math.cos(an), dy = Math.sin(an), L = (Math.abs(w * dx) + Math.abs(h * dy)) * sc, R = Math.hypot(w, h) / 2 * sc;
  for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
    var px = i + 0.5 - cx, py = j + 0.5 - cy, t = radial ? Math.hypot(px, py) / R : (px * dx + py * dy) / L + 0.5;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    /* ディザ：画素ごとに決まった揺らぎ（interleaved gradient noise）。±0.5 段 */
    var n = (52.9829189 * ((0.06711056 * i + 0.00583715 * j) % 1)) % 1 - 0.5, o = (j * w + i) * 4;
    d[o] = Math.round(G[Math.round((la[0] + (lb[0] - la[0]) * t) * 4096)] + n);
    d[o + 1] = Math.round(G[Math.round((la[1] + (lb[1] - la[1]) * t) * 4096)] + n);
    d[o + 2] = Math.round(G[Math.round((la[2] + (lb[2] - la[2]) * t) * 4096)] + n);
    d[o + 3] = Math.round(255 * (aA + (aB - aA) * t) + n);
  }
  return im;
}
/* ---------- 放射ブラー・レンズブラー ----------
   書き出し（matsuko-core の units_chain）と同じ作り方：ずらした・拡大した絵を何枚か重ねて平均する */
export var RB_N = 12;
/** 放射ブラー：i 枚目の拡大率（1 から 1＋量/200 まで） */
export function rbScale(c, i) { return 1 + (+dv(c, 'rbA') / 100) * 0.5 * i / (RB_N - 1); }
/** レンズブラー：ずらす量（px、整数）。真ん中＋半径の半分に 6 つ＋半径に 12 個 */
export function lbOffsets(c, k) {
  var R = Math.max(0, +dv(c, 'lbR') * k), o = [[0, 0]];
  [[0.5, 6], [1, 12]].forEach(function (q) { for (var i = 0; i < q[1]; i++) { var a = (i / q[1]) * Math.PI * 2 + (q[1] === 6 ? Math.PI / 6 : 0); o.push([Math.round(Math.cos(a) * R * q[0]), Math.round(Math.sin(a) * R * q[0])]); } });
  return o;
}
var BT = null, BP = null;
function blurUnit(buf, x, c, u, k, title, r) {
  var w = buf.width, h = buf.height;
  BT = BT || document.createElement('canvas'); if (BT.width !== w || BT.height !== h) { BT.width = w; BT.height = h; }
  var t = BT.getContext('2d'); t.clearRect(0, 0, w, h); t.drawImage(buf, 0, 0);
  x.save(); x.clearRect(0, 0, w, h); x.globalCompositeOperation = 'lighter';
  if (u === 'rblur') {
    var px = r.x + r.w * (0.5 + dv(c, 'rbX') / 100), py = r.y + r.h * (0.5 + dv(c, 'rbY') / 100);
    x.globalAlpha = 1 / RB_N;
    for (var i = 0; i < RB_N; i++) { var s = rbScale(c, i); x.drawImage(BT, px - px * s, py - py * s, w * s, h * s); }
  } else {
    /* 端は外側へ引き延ばす（書き出しの fillborders=smear と同じ） */
    var L = lbOffsets(c, k), P = 0; L.forEach(function (o) { P = Math.max(P, Math.abs(o[0]), Math.abs(o[1])); });
    BP = BP || document.createElement('canvas'); if (BP.width !== w + 2 * P || BP.height !== h + 2 * P) { BP.width = w + 2 * P; BP.height = h + 2 * P; }
    var b = BP.getContext('2d'); b.clearRect(0, 0, BP.width, BP.height); b.drawImage(BT, P, P);
    if (P > 0) { b.drawImage(BT, 0, 0, 1, h, 0, P, P, h); b.drawImage(BT, w - 1, 0, 1, h, w + P, P, P, h); b.drawImage(BP, 0, P, w + 2 * P, 1, 0, 0, w + 2 * P, P); b.drawImage(BP, 0, h + P - 1, w + 2 * P, 1, 0, h + P, w + 2 * P, P); }
    x.globalAlpha = 1 / L.length;
    L.forEach(function (o) { x.drawImage(BP, -P - o[0], -P - o[1]); });
  }
  x.restore();
  /* 映像・画像は、見える形（不透明度）は元のまま（書き出しと同じ。色だけぶらす） */
  /* 透けている所と混ざって薄くなった分を戻してから、元の形で切り抜く */
  if (!title) { x.save(); x.globalCompositeOperation = 'destination-over'; for (var q = 0; q < 3; q++) x.drawImage(buf, 0, 0); x.globalCompositeOperation = 'destination-in'; x.drawImage(BT, 0, 0); x.restore(); }
}
/* ---------- 左右反転・画像ループ（書き出しの hflip・vflip、タイルの並べ方と同じ） ---------- */
/** リサイズの倍率 [横, 縦]（付いていなければ [1, 1]） */
export function rsScale(c) { return c && +c.rsOn ? [Math.max(0, dv(c, 'rsW') / 100), Math.max(0, dv(c, 'rsH') / 100)] : [1, 1]; }
/** 画像ループの枚数（1〜5） */
export function loopN(c) { return Math.max(1, Math.min(5, Math.round(+dv(c, 'lpN') || 1))); }
function geoUnit(buf, x, c, u, r) {
  var w = buf.width, h = buf.height;
  TMP = TMP || document.createElement('canvas'); if (TMP.width !== w || TMP.height !== h) { TMP.width = w; TMP.height = h; }
  var t = TMP.getContext('2d'); t.clearRect(0, 0, w, h); t.drawImage(buf, 0, 0);
  x.save(); x.clearRect(0, 0, w, h);
  if (u === 'flip') {
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    x.translate(cx, cy); x.scale(+dv(c, 'flH') ? -1 : 1, +dv(c, 'flV') ? -1 : 1); x.translate(-cx, -cy); x.drawImage(TMP, 0, 0);
  } else {
    /* 画像ループ：絵を 1/枚数 に縮めて敷き詰め、ずらし（絵の幅・高さに対する %）の分だけ、端から反対側へ回して動かす */
    var N = loopN(c), T = r.w / N, U = r.h / N, mod = function (a, b) { return ((a % b) + b) % b; };
    var sx = mod(-dv(c, 'lpX') / 100 * r.w, T), sy = mod(-dv(c, 'lpY') / 100 * r.h, U);
    x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip();
    for (var j = 0; j <= N; j++) for (var i = 0; i <= N; i++) x.drawImage(TMP, r.x, r.y, r.w, r.h, r.x - sx + i * T, r.y - sy + j * U, T, U);
  }
  x.restore();
}
/** 縁取りの太さ（px、整数）：絵の外側に広げる分（書き出しの pad と同じ） */
export function borderPad(c, k) { return Math.max(0, Math.round(dv(c, 'bdW') * k)); }
/** シャドーの余白（px）：影がはみ出す分だけ、絵のまわりを広げる（書き出しの pad と同じ計算） */
export function shadowPad(c, k) {
  var dx = Math.round(dv(c, 'shX') * k), dy = Math.round(dv(c, 'shY') * k), sig = Math.max(0, dv(c, 'shB') * k / 2);
  return Math.floor((Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) + 3 * sig) + 2) / 2) * 2;
}
/* シャドー：今の絵の形の影を後ろに置く（canvas の影。ぼかしの shadowBlur は、書き出しの gblur の sigma の 2 倍） */
function shadowUnit(buf, x, c, k) {
  var w = buf.width, h = buf.height;
  TMP = TMP || document.createElement('canvas'); if (TMP.width !== w || TMP.height !== h) { TMP.width = w; TMP.height = h; }
  var t = TMP.getContext('2d'); t.clearRect(0, 0, w, h); t.drawImage(buf, 0, 0);
  x.save(); x.clearRect(0, 0, w, h); setShadow(x, c, k); x.shadowOffsetX = Math.round(dv(c, 'shX') * k); x.shadowOffsetY = Math.round(dv(c, 'shY') * k); x.drawImage(TMP, 0, 0); x.restore();
}
/* テロップ：縁取りは文字の形に沿ったふち（後ろに、まわりへずらした形を重ねる）、グラデーションは文字の部分だけ（文字の範囲に合わせる） */
var TMP = null, BR = null;
/** 透明でない範囲（4 分の 1 に縮めて調べる）：[左, 上, 幅, 高さ] */
export function alphaBox(ctx, w, h) {
  var q = Math.max(1, Math.round(w / 4)), qh = Math.max(1, Math.round(h / 4)), sm = document.createElement('canvas'); sm.width = q; sm.height = qh; var sx = sm.getContext('2d'); sx.drawImage(ctx.canvas, 0, 0, q, qh);
  var d = sx.getImageData(0, 0, q, qh).data, x0 = q, y0 = qh, x1 = -1, y1 = -1;
  for (var j = 0; j < qh; j++) for (var i = 0; i < q; i++) if (d[(j * q + i) * 4 + 3] > 8) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
  return x1 < 0 ? null : [x0 * 4, y0 * 4, (x1 - x0 + 1) * 4, (y1 - y0 + 1) * 4];
}
/* 形を四角に広げる（角縁取り）：横、縦の順に、ずらして重ねる。1 回ごとに 3 倍に広がるので、太くても数回で済む */
function growSq(cv, r) {
  var x = cv.getContext('2d'), w = cv.width, h = cv.height, B = document.createElement('canvas'); B.width = w; B.height = h; var b = B.getContext('2d');
  [[1, 0], [0, 1]].forEach(function (d) { for (var e = 0; e < r - 0.01;) { var s = Math.min(r - e, 2 * e + 1); b.globalCompositeOperation = 'copy'; b.drawImage(cv, 0, 0); x.drawImage(B, -s * d[0], -s * d[1]); x.drawImage(B, s * d[0], s * d[1]); e += s; } });
}
/* full：映像・画像のとき、今の絵の範囲（グラデーション・縁の塗りを合わせる）。テロップは null（文字のある範囲に合わせる） */
function titleUnit(buf, x, c, u, k, full) {
  var w = buf.width, h = buf.height;
  TMP = TMP || document.createElement('canvas'); if (TMP.width !== w || TMP.height !== h) { TMP.width = w; TMP.height = h; }
  var t = TMP.getContext('2d');
  if (u === 'stBorder') {
    var r = dv(c, 'bdW') * k; if (r < 0.25) return;
    /* 文字の形をまわりへずらして重ね（ふちの形）、その中を色・グラデーション・画像で塗って、文字の後ろに置く */
    t.save(); t.clearRect(0, 0, w, h); t.drawImage(buf, 0, 0); t.globalCompositeOperation = 'source-in'; t.fillStyle = '#fff'; t.fillRect(0, 0, w, h); t.restore();
    BR = BR || document.createElement('canvas'); if (BR.width !== w || BR.height !== h) { BR.width = w; BR.height = h; }
    var rb = BR.getContext('2d'); rb.save(); rb.clearRect(0, 0, w, h);
    var n = Math.max(16, Math.min(48, Math.round(r * 2)));
    if (dv(c, 'bdJ') === 'sq') { rb.drawImage(TMP, 0, 0); growSq(BR, r); }
    else for (var rr = r; rr > 0; rr -= Math.max(1, r / 3)) for (var i = 0; i < n; i++) { var a = i / n * Math.PI * 2; rb.drawImage(TMP, Math.cos(a) * rr, Math.sin(a) * rr); }
    var fp = Math.ceil(r), bb = full ? [full.x - fp, full.y - fp, full.w + 2 * fp, full.h + 2 * fp] : alphaBox(rb, w, h);
    rb.globalCompositeOperation = 'source-in';
    if (bb) paintBorder(rb, c, bb[0], bb[1], bb[2], bb[3]); else paintBorder(rb, c, 0, 0, w, h);
    rb.restore();
    x.save(); x.globalCompositeOperation = 'destination-over'; x.drawImage(BR, 0, 0); x.restore();
    return;
  }
  if (u === 'stBevel') {
    /* 凸エッジ：文字の左上の縁を明るく、右下の縁を暗く（文字の形をずらして、はみ出した部分を縁にする） */
    var bw = dv(c, 'bvW') * k, bl = dv(c, 'bvL') / 100; if (bw < 0.5) return;
    var rim = function (dx, dy, col, a) {
      t.save(); t.clearRect(0, 0, w, h); t.drawImage(buf, 0, 0); t.globalCompositeOperation = 'source-in'; t.fillStyle = col; t.fillRect(0, 0, w, h);
      t.globalCompositeOperation = 'destination-out'; t.drawImage(buf, dx, dy); t.restore();
      x.save(); x.globalCompositeOperation = 'source-atop'; x.globalAlpha = a; x.drawImage(TMP, 0, 0); x.restore();
    };
    rim(bw, bw, '#ffffff', 0.75 * bl); rim(-bw, -bw, '#000000', 0.75 * bl);
    return;
  }
  if (full) { x.save(); x.globalCompositeOperation = 'source-atop'; x.drawImage(overCanvas(c, 'stGrad', full.w, full.h, k), full.x, full.y); x.restore(); return; }
  /* グラデーション：文字のある範囲（4 分の 1 に縮めて調べる） */
  var q = Math.max(1, Math.round(w / 4)), qh = Math.max(1, Math.round(h / 4));
  t.clearRect(0, 0, w, h); t.drawImage(buf, 0, 0, q, qh);
  var d = t.getImageData(0, 0, q, qh).data, x0 = q, y0 = qh, x1 = -1, y1 = -1;
  for (var j = 0; j < qh; j++) for (var i2 = 0; i2 < q; i2++) if (d[(j * q + i2) * 4 + 3] > 8) { if (i2 < x0) x0 = i2; if (i2 > x1) x1 = i2; if (j < y0) y0 = j; if (j > y1) y1 = j; }
  if (x1 < 0) return;
  var bx = x0 * 4, by = y0 * 4, bw = (x1 - x0 + 1) * 4, bh = (y1 - y0 + 1) * 4;
  x.save(); x.globalCompositeOperation = 'source-atop'; x.drawImage(overCanvas(c, 'stGrad', bw, bh, k), bx, by); x.restore();
}
/** プレビュー：シャドーを付けて描く準備（cx に影の設定をする）。k は 1080p に対する倍率 */
export function setShadow(cx, c, k) {
  if (!hasShadow(c)) return;
  cx.shadowColor = rgba(dv(c, 'shC'), dv(c, 'shOp') / 100);
  cx.shadowBlur = dv(c, 'shB') * k; cx.shadowOffsetX = dv(c, 'shX') * k; cx.shadowOffsetY = dv(c, 'shY') * k;
}
/** 書き出し：付いているものの順と、重ねる絵・見える範囲の PNG（大きさは書き出しの画面に合わせた 100% の大きさ） */
export function decoImages(c, w, h, k, colorOn) {
  var order = activeOrder(c, colorOn), files = {}, extra = {}, pads = {}, shape = {};
  /* 素材そのものが透けているとき：書き出しで不透明度を残す印 */
  if (mediaAlpha(c)) pads['@alpha'] = 1;
  order.forEach(function (key) {
    var u = baseOf(key), p = paramsOf(c, key);
    if (key !== u) extra[key] = p;
    if (OVER_UNITS[u] && shaped(c, key)) {
      shape[key] = shapeFilter(p, u, k);
      if (u === 'stGrad') files[key] = overCanvas(p, u, w, h, k).toDataURL('image/png');
      if (u === 'stBorder') { var bp = borderPad(p, k); pads[key] = bp; if (dv(p, 'bdT') !== 'color') { var pc = document.createElement('canvas'); pc.width = Math.round(w) + 2 * bp; pc.height = Math.round(h) + 2 * bp; paintBorder(pc.getContext('2d'), p, 0, 0, pc.width, pc.height); files[key] = pc.toDataURL('image/png'); } }
      return;
    }
    if (OVER_UNITS[u]) files[key] = overCanvas(p, u, w, h, k).toDataURL('image/png');
    if (u === 'stBorder') pads[key] = borderPad(p, k);
    else if (MASK_UNITS[u]) files[key] = maskCanvas(p, u, w, h, k, true).toDataURL('image/png');
    else if (u === 'sel' && dv(p, 'slS') !== 'auto') files[key] = selCanvas(p, w, h, k, true).toDataURL('image/png');
  });
  return { order: order, files: files, extra: extra, pads: pads, shape: shape };
}
/** 書き出し：形に沿った縁取り・グラデーション・凸エッジのフィルター（上の titleUnit と同じ見た目）。
    {i} は塗りの PNG（グラデーション・画像）の入力の番号。まわりの余白（縁の太さ）は、このフィルターの前に付いている */
export function shapeFilter(c, u, k) {
  var i, T = function (s) { return s.replace(/#/g, '{t}'); };
  if (u === 'stGrad') return T(',format=rgba,split[#a][#b];[#b]alphaextract[#l];[{i}:v]format=rgba[#o];[#o][#a]scale2ref[#p][#q];[#q][#p]overlay=format=auto:eof_action=repeat,format=rgba[#r];[#r][#l]alphamerge');
  if (u === 'stBorder') {
    /* 膨張（dilation）を縁の太さだけくり返す。角縁取りは 8 方向（四角）、ふつうの縁取りは 4 方向と 8 方向を混ぜて円に近づける */
    var r = borderPad(c, k), g = [], sq = dv(c, 'bdJ') === 'sq', col = rgb(dv(c, 'bdC'));
    for (i = 1; i <= r; i++) g.push(sq || Math.round(i * 0.4142) > Math.round((i - 1) * 0.4142) ? 'dilation' : 'dilation=coordinates=90');
    if (!r) return ',null';
    var solid = dv(c, 'bdT') === 'color';
    return T(',format=rgba,split=3[#a][#b][#c];[#b]alphaextract,' + g.join(',') + '[#m];' +
      (solid ? '[#c]lutrgb=r=' + col[0] + ':g=' + col[1] + ':b=' + col[2] + '[#d];' : '[{i}:v]format=rgba[#o];[#o][#c]scale2ref[#d][#n];[#n]nullsink;') +
      '[#d][#m]alphamerge[#e];[#e][#a]overlay=format=auto:shortest=1,format=rgba');
  }
  /* 凸エッジ：形をずらして、はみ出した所を縁にする */
  var n = Math.max(1, Math.round(dv(c, 'bvW') * k)), bl = (0.75 * dv(c, 'bvL') / 100).toFixed(4);
  return T(',format=rgba,split=4[#a][#b][#w][#k];[#b]alphaextract,split=4[#1][#2][#3][#4];' +
    '[#3]pad=iw+' + n + ':ih+' + n + ':' + n + ':' + n + ':color=black,crop=iw-' + n + ':ih-' + n + ':0:0[#5];[#4]pad=iw+' + n + ':ih+' + n + ':0:0:color=black,crop=iw-' + n + ':ih-' + n + ':' + n + ':' + n + '[#6];' +
    '[#1][#5]blend=all_mode=subtract,lut=y=val*' + bl + '[#7];[#2][#6]blend=all_mode=subtract,lut=y=val*' + bl + '[#8];' +
    '[#w]lutrgb=r=255:g=255:b=255[#W];[#W][#7]alphamerge[#x];[#k]lutrgb=r=0:g=0:b=0[#K];[#K][#8]alphamerge[#y];' +
    '[#a][#x]overlay=format=auto[#z];[#z][#y]overlay=format=auto,format=rgba');
}
/** 絵の外へはみ出す分の余白（px）。絵を縮めたり動かしたりして置いているときだけ付ける（画面いっぱいのときは見えないので、付けない） */
export function pixPad(c, key, w, h, k) {
  var u = baseOf(key), f = PIX[u]; if (!f || !f.pad || !floats(c)) return 0;
  if (Object.keys(c.fxx || {}).concat(c.slS ? ['sel'] : []).some(function (q) { return baseOf(q) === 'sel'; })) return 0;
  var p = paramsOf(c, key); return p ? Math.ceil(Math.max(0, Math.min(Math.max(w, h) * 0.5, f.pad(fvals(p, u), w, h, k)))) : 0;
}
export function floats(c) {
  var kf = c.kf || {}; return ['x', 'y', 'scale', 'rot'].some(function (q) { return kf[q] && kf[q].length; }) || (c.scale != null && +c.scale < 100) || !!+c.x || !!+c.y || !!+c.rot || !!+c.rsOn || ['zrp', 'zec', 'zwg', 'zau'].some(function (u) { return fxnOn(c, u); });
}
/** 時間が進むだけで絵が変わるエフェクトが付いているか */
export function fxMoves(c, ord) {
  return ord.some(function (key) { var u = baseOf(key), p = paramsOf(c, key), d = FXN_BY[u]; if (!p) return false;
    if (u === 'ripple') return !!+dv(p, 'rpS'); if (!d) return false; return d.kind === 'pix' ? !!(PIX[u].moves && PIX[u].moves(fvals(p, u))) : typeof d.moves === 'function' ? !!d.moves(fvals(p, u)) : !!d.moves; });
}
export function rgbOf(hex) { return rgb(hex); }
