// @ts-nocheck
/* ================================================================
   文字と図形の立体化（描画）。項目の意味は core/solid.ts、形の作り方は core/extrude.ts。
   テロップを今までと同じ描き方で絵にして → 輪郭から形を作り → 面ごとの質感で描く。
   絵・距離・形は覚えておき、位置・回転・質感・不透明度を変えただけのときは作り直さない
   ================================================================ */
import { M } from '../project';
import { E, drawKey, imgFor } from '../engine';
import { fxEval } from '../fxkf';
import { fadeOp } from '../fxExtra';
import { alphaBox } from '../deco';
import { buildSolid, field, slopeMap } from '../../core/extrude';
import { ev, exMat } from '../../core/solid';
import { BASE_H } from '../../core/scene3';
import { flat3, place3 } from './scene';
import { mul } from '../../core/scene3';
import { castMat, softShadows } from './lit';

/* 文字ごとの 3D では、文字の数だけ形を持つ */
var MANY = 0; export function manySolids(n) { MANY = Math.max(n, MANY * 0.99); }
var RAS = new Map(), GEO = new Map(), NODE = new Map(), IMG = new Map(), BOX = null;
function keep(map, k, v, n, drop) { n += Math.ceil(MANY); map.delete(k); map.set(k, v); while (map.size > n) { var k0 = map.keys().next().value; if (k0 === k) break; drop(map.get(k0)); map.delete(k0); } return v; }
/* 縁取りを立体にしないとき：文字の本体だけにする（色は残す） */
function plain(k) { k = Object.assign({}, k || { fill: '#ffffff' }); ['strokes', 'shadow', 'glow', 'news'].forEach(function (x) { delete k[x]; }); return k; }
function strip(c) { var o = flat3(c); Object.keys(o).forEach(function (k) { if (k.slice(0, 2) === 'ex') delete o[k]; }); delete o.d3; delete o.fin; delete o.fout; if (!+ev(c, 'exOl')) { if (c.st === 'shape') o.spSW = 0; else { o.look = plain(o.look); if (o.runs) o.runs = o.runs.map(function (q) { return q.st && q.st.look ? Object.assign({}, q, { st: Object.assign({}, q.st, { look: plain(q.st.look) }) }) : q; }); } o.bdW = 0; } return o; }

/* 絵と、ふちからの距離。f：1080p の 1 画素を何画素で描くか（大きな文字ほど小さく、小さな文字ほど細かく） */
function raster(L, c, t, asp, drawFlat) {
  var dk = drawKey(strip(c), t), th = ev(c, 'exT') / 100, k = dk.key + '|' + asp.toFixed(4) + '|' + th, r = RAS.get(k); if (r) return keep(RAS, k, r, 10, dropRas);
  var W = Math.round(BASE_H * asp / 2), H = BASE_H / 2, o = strip(c); BOX = BOX || document.createElement('canvas'); BOX.width = W; BOX.height = H; var bx = BOX.getContext('2d', { willReadFrequently: true }); drawFlat(bx, W, H, o, t);
  var b = alphaBox(bx, W, H); if (!b) return null;
  var f = Math.min(c._ch != null ? 2 : 3, Math.sqrt((dk.dyn && E.playing ? 3e5 : 1.1e6) / Math.max(1, b[2] * b[3] * 4))), P = 5, x0 = Math.floor((b[0] - 1) * 2 * f) - P, y0 = Math.floor((b[1] - 1) * 2 * f) - P, w = Math.ceil((b[2] + 2) * 2 * f) + P * 2, h = Math.ceil((b[3] + 2) * 2 * f) + P * 2;
  var cv = document.createElement('canvas'); cv.width = w; cv.height = h; var x = cv.getContext('2d', { willReadFrequently: true }), FW = Math.round(BASE_H * asp * f), FH = Math.round(BASE_H * f); f = FH / BASE_H;
  x.setTransform(1, 0, 0, 1, -x0, -y0); drawFlat(x, FW, FH, o, t); x.setTransform(1, 0, 0, 1, 0, 0);
  var px = x.getImageData(0, 0, w, h).data, fd = field(px, w, h, th), soft = false; for (var i = 0; i < fd.d.length; i += 3) if (fd.d[i] < -3 && px[i * 4 + 3] > 8) { soft = true; break; }
  return keep(RAS, k, { id: k, f: fd, w: w, h: h, k: f, ox: FW / 2 - x0, oy: FH / 2 - y0, cv: cv, soft: soft, tex: null }, 10, dropRas);
}
function dropRas(r) { if (r.tex) r.tex.dispose(); if (r.slp) r.slp.dispose(); }
/* ふちからの向きの表（角の面の光を、画素ごとに計算する） */
function slopeTex(L, r) { if (r.slp) return r.slp; var s = slopeMap(r.f), n = s.v.length, a = new Uint16Array(n); for (var i = 0; i < n; i++) a[i] = L.DataUtils.toHalfFloat(s.v[i]); var t = new L.DataTexture(a, s.w, s.h, L.RGFormat, L.HalfFloatType); t.minFilter = t.magFilter = L.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return (r.slp = t); }
function rasTex(L, r) { if (!r.tex) r.tex = tex(L, new L.CanvasTexture(r.cv)); return r.tex; }
function tex(L, t) { t.flipY = false; t.premultiplyAlpha = true; t.generateMipmaps = true; t.minFilter = L.LinearMipmapLinearFilter; t.magFilter = L.LinearFilter; t.wrapS = t.wrapT = L.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; return t; }

/* 形。鍵は、絵と、形に関わる値 */
function solidOf(L, r, c) {
  var o = { ox: r.ox, oy: r.oy, k: r.k, depth: Math.max(0, +ev(c, 'exD')), z0: 0, bevel: ev(c, 'exK'), bw: +ev(c, 'exW'), bh: +ev(c, 'exH'), seg: E.playing && c.kf && (c.kf.exW || c.kf.exH) ? 3 : +ev(c, 'exN'), backBevel: !!+ev(c, 'exBk') };
  var k = r.id + JSON.stringify([o.depth, o.bevel, o.bevel === 'none' ? 0 : [o.bw, o.bh, o.seg, o.backBevel]]), g = GEO.get(k); if (g) return keep(GEO, k, g, 14, dropGeo);
  var s = buildSolid(r.f, o, function (a, h) { return L.ShapeUtils.triangulateShape(a, h); }); g = {};
  ['front', 'bevel', 'side', 'back'].forEach(function (n) {
    var p = s[n], q = new L.BufferGeometry(); if (!p.idx.length) return;
    q.setAttribute('position', new L.BufferAttribute(p.pos, 3)); q.setAttribute('normal', new L.BufferAttribute(p.nor, 3)); q.setAttribute('uv', new L.BufferAttribute(p.uv, 2)); q.setAttribute('grd', new L.BufferAttribute(p.g, 1)); q.setAttribute('slp', new L.BufferAttribute(p.s, 1)); q.setIndex(new L.BufferAttribute(p.idx, 1)); g[n] = q;
  });
  return keep(GEO, k, g, 14, dropGeo);
}
function dropGeo(g) { Object.keys(g).forEach(function (n) { g[n].dispose(); }); }

/* 質感。1 つのシェーダーで、単色・グラデーション・絵をまかなう。uM：0 色・1 絵に光を当てる・2 絵のまま（光の影響なし） */
function material(L) {
  var u = { uM: { value: 0 }, uA: { value: new L.Color() }, uB: { value: new L.Color() }, uT: { value: null }, uV: { value: [1, 1, 0, 0] }, uE: { value: 0 }, uU: { value: 0 }, uD: { value: null } };
  var m = new L.MeshStandardMaterial({ transparent: true }); m.userData.u = u;
  m.onBeforeCompile = function (s) {
    Object.assign(s.uniforms, u);
    s.vertexShader = 'attribute float grd,slp;varying float vGr,vSl,vNz;varying vec2 vTx;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGr=grd;vTx=uv;vSl=slp;vNz=normal.z;');
    s.fragmentShader = softShadows('uniform float uM,uE,uU;uniform vec3 uA,uB;uniform sampler2D uT;uniform vec4 uV;uniform sampler2D uD;uniform mat3 normalMatrix;varying float vGr,vSl,vNz;varying vec2 vTx;\n' + s.fragmentShader)
      .replace('#include <map_fragment>', 'vec3 sPic=vec3(0.);if(uM>.5){vec4 q=texture2D(uT,vTx*uV.xy+uV.zw);sPic=q.a>.004?min(q.rgb/q.a,1.):vec3(0.);diffuseColor.rgb=mix(pow((sPic+.055)/1.055,vec3(2.4)),sPic/12.92,vec3(lessThanEqual(sPic,vec3(.04045))));}else diffuseColor.rgb=mix(uA,uB,vGr);')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif(vSl>=0.){vec2 g=texture2D(uD,vTx).xy;float gl=length(g);g=gl>.02?g/max(gl,.35):vec2(0.);normal=normalize(normalMatrix*vec3(-g*sin(vSl),(vNz<0.?-1.:1.)*max(cos(vSl),.001)));nonPerturbedNormal=normal;}')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*uE;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif(uM>1.5)gl_FragColor=vec4(sPic,opacity);else if(uU>.5)gl_FragColor=vec4(mix(pow(diffuseColor.rgb,vec3(.41666))*1.055-.055,diffuseColor.rgb*12.92,vec3(lessThanEqual(diffuseColor.rgb,vec3(.0031308)))),opacity);');
  };
  return m;
}
/* 画像の質感：縦横の比を保って面いっぱいに広げる */
/* std：three.js の決まりの向きと色で使う（3D の物） */
export function picture(L, id, std) { var key = id; if (std) id = id && 's:' + id; var m = key && M(key), e = m && m.url ? imgFor(m) : null; if (!e || !e.complete || !e.naturalWidth) return null; var q = IMG.get(id); if (!q || q.e !== e) q = { e: e, a: e.naturalWidth / e.naturalHeight, tex: std ? stdTex(L, e) : tex(L, new L.Texture(e)) }; return keep(IMG, id, q, 12, function (o) { o.tex.dispose(); }); }
/* 面に貼るクリップの絵（scene.ts の skinOf が毎回描いたもの）。k：置き場所の名前 */
var CLP = new Map();
export function clipPic(L, sk, std) { if (!sk) return null; var id = (std ? 's:' : '') + sk.k, q = CLP.get(id); if (!q || q.e !== sk.v || q.w !== sk.v.width || q.h !== sk.v.height) { if (q) q.tex.dispose(); q = { e: sk.v, w: sk.v.width, h: sk.v.height, n: sk.n, a: sk.v.width / sk.v.height, tex: std ? stdTex(L, sk.v) : tex(L, new L.CanvasTexture(sk.v)) }; } else if (q.n !== sk.n) { q.n = sk.n; q.tex.needsUpdate = true; } return keep(CLP, id, q, 12, function (o) { o.tex.dispose(); }); }
function stdTex(L, e) { var t = new L.Texture(e); t.colorSpace = L.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t; }
var PART = { front: ['F', 3], bevel: ['B', 2], side: ['S', 1], back: ['K', 0] };
function dress(L, q, c, r, op, lt, skin) {
  var glass = false; Object.keys(PART).forEach(function (n) { if (exMat(c, PART[n][0]).o < 0.995) glass = true; });
  Object.keys(PART).forEach(function (n) {
    var v = exMat(c, PART[n][0]), o = q.mesh[n], m = o.material, u = m.userData.u, pic = v.m === 'img' ? picture(L, v.i) : v.m === 'clip' ? clipPic(L, skin && skin(v.q, v.c)) : null, a = r.w / r.h;
    u.uA.value.set(v.c); u.uB.value.set(v.m === 'gr' ? v.d : v.c); u.uE.value = v.e; u.uU.value = lt && !lt.lit ? 1 : 0; q.cast[n].uniforms.op2.value = v.o * op;
    if (pic) { u.uM.value = 1; u.uT.value = pic.tex; u.uV.value = n === 'side' ? [1 / pic.a, 1, 0, 0] : a > pic.a ? [1, pic.a / a, 0, (1 - pic.a / a) / 2] : [a / pic.a, 1, (1 - a / pic.a) / 2, 0]; }
    else if (v.m === 'tex' || v.m === 'lit') { u.uM.value = v.m === 'tex' ? 2 : 1; u.uT.value = rasTex(L, r); u.uV.value = [1, 1, 0, 0]; }
    else { u.uM.value = 0; u.uT.value = rasTex(L, r); }
    if (n === 'bevel') u.uD.value = slopeTex(L, r); else u.uD.value = r.slp || u.uT.value;
    m.roughness = Math.max(0.04, v.r); m.metalness = v.t; m.opacity = v.o * op; m.depthWrite = !glass;
    var sd = glass || n === 'bevel' ? L.DoubleSide : 0; if (m.side !== sd) { m.side = sd; m.needsUpdate = true; }
    o.userData.glass = glass; q.pre[n].visible = !glass && op < 0.999;
  });
}
function node(L, id) {
  var q = NODE.get(id); if (q) return keep(NODE, id, q, 40, dropNode);
  q = { root: new L.Group(), in: new L.Group(), mesh: {}, pre: {}, cast: {} }; q.root.add(q.in);
  Object.keys(PART).forEach(function (n) {
    var o = q.mesh[n] = new L.Mesh(undefined, material(L)), d = q.pre[n] = new L.Mesh(undefined, new L.MeshBasicMaterial({ colorWrite: false, transparent: true }));
    q.cast[n] = o.customDepthMaterial = o.customDistanceMaterial = castMat(L); o.userData.part = 1; o.userData.ord = 0.1 + PART[n][1] * 0.1; d.userData.ord = 0; [o, d].forEach(function (x) { x.frustumCulled = false; q.in.add(x); });
  });
  return keep(NODE, id, q, 40, dropNode);
}
function dropNode(q) { ['mesh', 'pre'].forEach(function (g) { Object.keys(q[g]).forEach(function (n) { q[g][n].material.dispose(); }); }); Object.keys(q.cast).forEach(function (n) { q.cast[n].dispose(); }); }

/** 立体化したクリップを、render3 に渡す物にする（中身がなければ空） */
export function solidItems(L, c0, t, W, H, drawFlat, o) {
  var c = fxEval(c0, t), r = raster(L, c, t, W / H, drawFlat); if (!r) return [];
  var it = place3(o.c, o.t, W, H, null, o.key, o.cam), op = it.op * (o.op == null ? 1 : o.op) * fadeOp(c0, t - c0.start, c0.out - c0.in), D = Math.max(0, +ev(c, 'exD')), b = ev(c, 'exB'), z = b === 'f' ? 0 : b === 'b' ? -D : -D / 2, xy = Math.max(0.001, +ev(c, 'exS') / 100);
  if (op <= 0) return []; if (o.post) it.mat = mul(it.mat, o.post);
  var g = solidOf(L, r, c), q = node(L, o.key); q.in.scale.set(xy, xy, 1); q.in.position.z = z;
  Object.keys(PART).forEach(function (n) { var on = !!g[n]; if (on) q.mesh[n].geometry = q.pre[n].geometry = g[n]; q.mesh[n].visible = on; });
  dress(L, q, c, r, op, o.lit, o.skin); Object.keys(PART).forEach(function (n) { if (!g[n]) q.pre[n].visible = false; });
  var out = [Object.assign({ node: q.root, mat: it.mat, op: op, box: [2 * Math.max(r.ox, r.w - r.ox) / r.k * xy, 2 * Math.max(r.oy, r.h - r.oy) / r.k * xy, z, z + D] }, o.lit)];
  /* 影・光・ぼかしなど、輪郭の外にはみ出す部分は、厚みの真ん中に平らな絵として残す */
  if (r.soft && +ev(c, 'exG')) { var m = it.mat, cx = (r.w / 2 - r.ox) / r.k * xy, cy = (r.h / 2 - r.oy) / r.k * xy, cz = z + D / 2, n = m.slice(); [0, 4, 8].forEach(function (i) { n[i + 3] = m[i] * cx + m[i + 1] * cy + m[i + 2] * cz + m[i + 3]; }); out.unshift({ key: 'g' + o.key, tex: r.cv, w: r.w / r.k * xy, h: r.h / r.k * xy, mat: n, op: op * 0.997 }); }
  return out;
}
