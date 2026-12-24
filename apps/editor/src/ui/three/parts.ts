// @ts-nocheck
/* ================================================================
   モデルの材質：一覧（もとの値・見本の色）を作り、変更（core/modelEdit.ts）を描くときに当てる。
   もとの材質は変えず、クリップごとの写し（model.ts の node）だけを変える
   ================================================================ */
import { M } from '../project';
import { imgFor } from '../engine';
import { drawOrder, editOf, editedKeys } from '../../core/modelEdit';

var hex = function (c) { return '#' + c.getHexString(); }, NONE = {};
function kindOf(m) { return m.isMMDToonMaterial ? 'mmd' : m.isMToonMaterial ? 'mt' : m.isMeshStandardMaterial ? 'std' : 'other'; }
function specOf(m) { return Math.max(m.specular.r, m.specular.g, m.specular.b); }

/** 読み込んだモデル r の材質の一覧。{ list: [{ i, n, k 種類, base もとの値, line 輪郭線があるか, sw 見本の色 }], at: 材質 → 番号 } */
export function partsOf(L, r) {
  if (r.parts) return r.parts; var list = [], at = new Map(), name = {}, lines = [];
  r.root.traverse(function (o) {
    if (!o.isMesh) return; var L0 = Array.isArray(o.material) ? o.material : [o.material], own = null;
    L0.forEach(function (m, j) {
      if (m.isOutline) { lines.push([m, m.mline ? m.mline.toon : own]); return; } own = m; if (at.has(m)) return;
      var k = kindOf(m), nk = m.name ? k + '/' + m.name : ''; if (nk && k !== 'mmd' && name[nk] != null) { at.set(m, name[nk]); return; }
      var i = list.length, b = { mtN: m.name || '材質 ' + (i + 1), mtH: 0, mtD: m.side === L.DoubleSide ? 1 : 0, mtO: Math.round(m.opacity * 100), mtP: i + 1, mtC: hex(m.color || new L.Color(1, 1, 1)), mtI: '', mtT: '', mtL: 0, mtLC: '#000000', mtLW: 100 };
      if (k === 'mt') b.mtS = hex(m.shadeColorFactor); if (k === 'std') b.mtG = Math.round((1 - m.roughness) * 100); if (k === 'mmd') b.mtG = Math.round(Math.min(1, specOf(m)) * 100);
      at.set(m, i); if (nk) name[nk] = i; list.push({ i: i, n: b.mtN, k: k, base: b, line: false, pic: !!m.map, sw: swatch(m, o.geometry, j, L0.length > 1), tri: 0 });
    });
    var g = o.geometry, all = g.index ? g.index.count : g.attributes.position.count, add = function (m, n) { var i = at.get(m); if (i != null) list[i].tri += Math.floor(n / 3); };
    if (L0.length > 1 && g.groups.length) g.groups.forEach(function (q) { add(L0[q.materialIndex], Math.min(q.count, all)); }); else add(L0[0], all);
  });
  lines.forEach(function (x) { var i = at.get(x[1]); if (i == null) return; at.set(x[0], i); var b = list[i].base, d = x[0].mline; list[i].line = true;
    b.mtL = d ? (d.a > 0 ? 1 : 0) : 1; b.mtLC = d ? hex(x[0].color) : hex(x[0].outlineColorFactor); });
  return (r.parts = { list: list, at: at });
}
/* 一覧に出す色：色 × 画像の平均（その材質が使っている所だけを拾う） */
var PIX = new WeakMap();
function pixels(im) {
  if (PIX.has(im)) return PIX.get(im); var r = null;
  try { var w = Math.min(128, im.width), h = Math.min(128, im.height), v = document.createElement('canvas'), src = im; v.width = w; v.height = h;
    if (im.data) { src = document.createElement('canvas'); src.width = im.width; src.height = im.height; src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(im.data), im.width, im.height), 0, 0); }
    var x = v.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, w, h); r = { w: w, h: h, d: x.getImageData(0, 0, w, h).data }; } catch (e) { r = null; }
  PIX.set(im, r); return r;
}
function swatch(m, g, j, many) {
  var c = m.color ? m.color.clone() : null; if (!c) return '#ffffff'; var uv = g.attributes.uv, p = m.map && m.map.image && uv && pixels(m.map.image); if (!p) return hex(c);
  var a = 0, n = g.index ? g.index.count : uv.count, s = [0, 0, 0], k = 0; if (many) g.groups.forEach(function (q) { if (q.materialIndex === j) { a = q.start; n = Math.min(q.count, n - a); } });
  for (var i = 0; i < 160; i++) { var t = a + Math.floor(i / 160 * n), v = g.index ? g.index.getX(t) : t, u = uv.getX(v), w = uv.getY(v); u -= Math.floor(u); w -= Math.floor(w); if (m.map.flipY) w = 1 - w;
    var q = (Math.min(p.h - 1, Math.floor(w * p.h)) * p.w + Math.min(p.w - 1, Math.floor(u * p.w))) * 4; if (p.d[q + 3] < 40) continue; s[0] += p.d[q]; s[1] += p.d[q + 1]; s[2] += p.d[q + 2]; k++; }
  if (!k) return hex(c); var f = [c.r, c.g, c.b].map(function (x) { return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055; });
  return '#' + s.map(function (x, i) { return ('0' + Math.round(x / k * f[i]).toString(16)).slice(-2); }).join('');
}

/* 差し替える画像。向き・繰り返しは、もとの画像に合わせる */
var TEX = new Map();
function texOf(L, id, a, flip) {
  var m = M(id), e = m && m.url ? imgFor(m) : null; if (!e || !e.complete || !e.naturalWidth) return null;
  var f = a ? a.flipY : flip, ws = a ? a.wrapS : L.RepeatWrapping, wt = a ? a.wrapT : L.RepeatWrapping, ch = a ? a.channel : 0, k = [id, f, ws, wt, ch].join('/'), t = TEX.get(k);
  if (!t || t.image !== e) { if (t) t.dispose(); t = new L.Texture(e); t.colorSpace = L.SRGBColorSpace; t.flipY = f; t.wrapS = ws; t.wrapT = wt; t.channel = ch; t.anisotropy = 8; t.needsUpdate = true; TEX.set(k, t); }
  if (TEX.size > 60) { var x = TEX.keys().next().value; if (x !== k) { TEX.get(x).dispose(); TEX.delete(x); } } return t;
}
/** 書き出しの前に、差し替えた画像を読み終えるのを待つ */
export function partPics(m) {
  return Promise.all(editedKeys(m).map(function (k) { var i = m[k].mtI, q = i && i !== '-' && M(i); if (!q || !q.url) return null; var e = imgFor(q); return e.complete ? null : new Promise(function (ok) { e.addEventListener('load', ok); e.addEventListener('error', ok); }); }));
}
/* 影の付き方（MMD）：左が影、右が光の当たる所 */
var RAMP = {};
function ramp(L, k) {
  if (RAMP[k]) return RAMP[k]; var n = 32, d = new Uint8Array(n * 4); for (var i = 0; i < n; i++) { var u = i / (n - 1), v = k === 'none' ? 1 : k === 'hard' ? (u > 0.5 ? 1 : 0) : Math.max(0, Math.min(1, (u - 0.2) / 0.6)), s = Math.round(178 + 77 * v); d[i * 4] = s; d[i * 4 + 1] = Math.round(s - (1 - v) * 10); d[i * 4 + 2] = s; d[i * 4 + 3] = 255; }
  var t = new L.DataTexture(d, n, 1, L.RGBAFormat, L.UnsignedByteType); t.colorSpace = L.SRGBColorSpace; t.minFilter = t.magFilter = k === 'hard' ? L.NearestFilter : L.LinearFilter; t.needsUpdate = true; return (RAMP[k] = t);
}

var CA, CB;
/* いまの色 now に、変更（rest から to へ）を足す。表情で色が変わるモデルでも、両方が効く */
function shift(L, out, now, rest, to) { CA = CA || new L.Color(); CB = CB || new L.Color(); if (!to || to === rest) { out.copy(now); return; } CA.set(to); CB.set(rest); out.setRGB(Math.max(0, now.r + CA.r - CB.r), Math.max(0, now.g + CA.g - CB.g), Math.max(0, now.b + CA.b - CB.b)); }
function swap(m, k, t) { if (m[k] === t) return; if (!m[k] !== !t) m.needsUpdate = true; m[k] = t; }

/** 変更を、写し q に当てる（driveMmd・driveVrm のあと、質感の用意の前） */
export function applyParts(L, q, r, m, solo) {
  /* 選んだ材質だけを表示する（編集の画面だけ） */
  if (solo != null) { var m0 = m; m = { id: m0.id }; partsOf(L, r).list.forEach(function (p) { m['mt' + p.i] = Object.assign({}, editOf(m0, p.i), { mtH: p.i === solo ? 0 : 1 }); }); }
  var on = editedKeys(m).length > 0; if (!on && !q.edited) return; var ps = partsOf(L, r), ord = drawOrder(m, ps.list.length), rank = null; q.edited = on;
  if (ord) { rank = []; ord.forEach(function (i, n) { rank[i] = n; }); }
  q.list.forEach(function (x) {
    x.own.forEach(function (n, j) {
      var a = x.src[j], i = ps.at.get(a); if (i == null) return; var p = ps.list[i], b = p.base, e = editOf(m, i) || NONE, u = n.userData, mmd = p.k === 'mmd'; if (!u.v0) u.v0 = { o: u.o, glass: u.glass, vis: n.visible };
      if (e === NONE && !u.ed) return; u.ed = e !== NONE;
      var up = e.mtO == null ? 0 : (e.mtO - b.mtO) / 100;
      if (n.mline) { var o = e.mtO == null ? 1 : Math.min(1, Math.max(0, e.mtO / 100)); n.visible = !e.mtH && !!(e.mtL == null ? b.mtL : e.mtL) && a.mline.toon.opacity + up > 0.001; n.color.set(e.mtLC || b.mtLC); n.lineW.value = a.mline.w * (e.mtLW == null ? 1 : e.mtLW / 100) || (e.mtL ? 0.0096 * (e.mtLW == null ? 1 : e.mtLW / 100) * 3 : 0); u.o = (a.mline.a || 1) * o; u.glass = u.o < 0.995; return; }
      var op = Math.max(0, Math.min(1, (mmd ? a.opacity : u.v0.o) + up)); u.o = op; u.glass = (mmd ? a.transparent : u.v0.glass) || op < 0.995;
      n.visible = !e.mtH && (mmd ? op > 0.001 : u.v0.vis);
      if (n.isOutline) { n.visible = !e.mtH && (e.mtL == null || !!+e.mtL); n.outlineWidthFactor = a.outlineWidthFactor * (e.mtLW == null ? 1 : e.mtLW / 100); shift(L, n.outlineColorFactor, a.outlineColorFactor, b.mtLC, e.mtLC); }
      else { var sd = e.mtD == null ? a.side : +e.mtD ? L.DoubleSide : L.FrontSide; if (n.side !== sd) { n.side = sd; n.needsUpdate = true; } }
      if (n.color) shift(L, n.color, a.color, b.mtC, e.mtC);
      if (p.k !== 'other' || a.map !== undefined) { var t = e.mtI === '-' ? null : e.mtI ? texOf(L, e.mtI, a.map, mmd || !r.flip ? false : true) || a.map : a.map; swap(n, 'map', t); if (p.k === 'mt') swap(n, 'shadeMultiplyTexture', e.mtI ? t : a.shadeMultiplyTexture); }
      if (p.k === 'mt') { shift(L, n.shadeColorFactor, a.shadeColorFactor, b.mtS, e.mtS); n.shadingToonyFactor = e.mtT === 'hard' ? 0.98 : e.mtT === 'soft' ? 0.2 : a.shadingToonyFactor; n.shadingShiftFactor = e.mtT === 'none' ? 1 : a.shadingShiftFactor; }
      if (mmd) { n.toonMap = e.mtT ? ramp(L, e.mtT) : a.toonMap; if (e.mtG != null) { var s0 = specOf(a), s1 = e.mtG / 100; if (s0 > 0.004) n.specular.copy(a.specular).multiplyScalar(s1 / s0); else n.specular.setScalar(s1); if (a.shininess < 1) n.shininess = 20; } else { n.specular.copy(a.specular); n.shininess = a.shininess; } }
      if (p.k === 'std') n.roughness = e.mtG == null ? a.roughness : 1 - e.mtG / 100;
    });
    /* 重ねる順番：1 つの形に複数の材質があるときは、描く組の順を入れ替える */
    var g0 = x.g0 || (x.g0 = x.o.geometry), sig = rank ? rank.join() : ''; if (x.gs !== sig) { x.gs = sig; var g = g0, first = ps.at.get(x.src[0]);
      if (rank && x.many && g0.groups.length > 1) { g = new L.BufferGeometry(); g.index = g0.index; g.attributes = g0.attributes; g.morphAttributes = g0.morphAttributes; g.morphTargetsRelative = g0.morphTargetsRelative; g.boundingBox = g0.boundingBox; g.boundingSphere = g0.boundingSphere;
        g.groups = g0.groups.map(function (y, n) { return [y, n, rank[ps.at.get(x.src[y.materialIndex])] || 0]; }).sort(function (y, z) { return y[2] - z[2] || y[1] - z[1]; }).map(function (y) { return y[0]; }); }
      x.o.geometry = g; if (x.ord0 == null) x.ord0 = x.o.userData.ord; x.o.userData.ord = x.ord0 + (rank && first != null ? rank[first] * 1e-5 : 0); }
  });
}

/* ---------- 選ぶ・強調するための、材質の番号の絵 ---------- */
/** 材質の番号を色にして描く質感（R・G：番号＋1、B：選んだもの） */
export function idDress(L, q, r, sel, mk) {
  var ps = partsOf(L, r);
  q.list.forEach(function (x) {
    if (x.pre) x.pre.visible = false; x.o.visible = !x.ln; x.o.userData.glass = false; if (x.ln) return; x.ids = x.ids || [];
    var use = x.own.map(function (n, j) { var i = ps.at.get(x.src[j]), f = x.ids[j] || (x.ids[j] = mk(n)); f.visible = !n.isOutline && n.visible && i != null; f.side = n.side; if (f.map !== (n.map || null)) { f.map = n.map || null; f.needsUpdate = true; } f.alphaTest = 0.3; f.color.setRGB(((i + 1) & 255) / 255, ((i + 1) >> 8) / 255, i === sel ? 1 : 0, L.SRGBColorSpace); return f; });
    x.o.material = x.many ? use : use[0]; x.o.customDepthMaterial = x.o.customDistanceMaterial = undefined;
  });
}
