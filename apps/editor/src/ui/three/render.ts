// @ts-nocheck
/* ================================================================
   3D の描画（three.js）。プレビューと書き出しで、同じものを使う。
   描くものは、どれも { mat：置き方, op：不透明度 } と、次のどれか
     tex  … 平らな絵（canvas・映像のコマ）。ライトがなければ、色を変えずにそのまま描く
     node … three.js の物（立体の文字・3D モデル）。ライトの影響を受ける
   lit（光を受ける）・cast（影を落とす）・recv（影を受ける）・gloss（つや）は core/light3.ts の litOf
   平らな絵は、不透明なところを前後を見て描き、半透明なところを奥から順に重ねる
   ================================================================ */
import { BASE_H, apply, camAxes, orthoDist } from '../../core/scene3';
import { castMat, litPlane, placeLights, resetLights } from './lit';
import { boxPts } from '../../core/light3';

var R = null, CV = null, SC = null, ROOT = null, LOST = false, GEO = null, POOL = {}, LIGHTS = null, ENV = null;
/* psh：見た目を変えずに、前後の判定だけを psh だけ奥にする（文字ごとの 3D の背景が、自分の文字を隠さないように） */
var VS = 'uniform float psh;varying vec2 vUv;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;if(psh>0.){vec4 qz=projectionMatrix*(mv-vec4(0.,0.,psh,0.));gl_Position.z=qz.z/qz.w*gl_Position.w;}}';
var FS = 'uniform sampler2D map;uniform float op,cut;varying vec2 vUv;void main(){vec4 c=texture2D(map,vUv)*op;if(c.a<cut)discard;if(c.a<.002)discard;gl_FragColor=c;}';

function init(L) {
  if (R) return true; if (LOST) return false;
  try {
    CV = document.createElement('canvas');
    R = new L.WebGLRenderer({ canvas: CV, antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: false });
  } catch (e) { LOST = true; return false; }
  R.setClearColor(0, 0); R.setPixelRatio(1); R.sortObjects = true; R.shadowMap.enabled = true; R.shadowMap.type = L.PCFShadowMap;
  CV.addEventListener('webglcontextlost', function (e) { e.preventDefault(); R = null; POOL = {}; resetLights(); });
  SC = new L.Scene(); ROOT = new L.Group(); ROOT.rotation.x = Math.PI; SC.add(ROOT);
  LIGHTS = new L.Group(); LIGHTS.add(new L.HemisphereLight(0xffffff, 0x8a8a92, 0.9)); var d = new L.DirectionalLight(0xffffff, 2.4); d.position.set(-0.55, 0.75, 1); LIGHTS.add(d); SC.add(LIGHTS);
  /* 映り込みの絵（金属・つやのある質感に使う）：明るい上・暗い下に、横長の照明を 3 つ置いた部屋 */
  try { var ew = 128, eh = 64, ed = new Float32Array(ew * eh * 4), box = [[.12, .62, .16, .2, 7], [.55, .7, .1, .16, 5], [.82, .55, .05, .3, 4]];
    for (var y = 0; y < eh; y++) for (var x = 0; x < ew; x++) { var v = y / eh, u = x / ew, e = v > .5 ? .6 + (v - .5) * 1.1 : .22 + v * .76, p = (y * ew + x) * 4; box.forEach(function (b) { var dx = Math.abs(u - b[0]), dy = Math.abs(v - b[1]); if (dx > .5) dx = 1 - dx; e += b[4] * Math.max(0, Math.min(1, (b[2] / 2 - dx) * 30)) * Math.max(0, Math.min(1, (b[3] / 2 - dy) * 30)); }); ed[p] = e * .98; ed[p + 1] = e; ed[p + 2] = e * 1.04; ed[p + 3] = 1; }
    var et = new L.DataTexture(ed, ew, eh, L.RGBAFormat, L.FloatType); et.mapping = L.EquirectangularReflectionMapping; et.minFilter = et.magFilter = L.LinearFilter; et.needsUpdate = true;
    var pm = new L.PMREMGenerator(R); ENV = pm.fromEquirectangular(et).texture; et.dispose(); /* 立体の物だけに使う（場面全体に付けると、平らな絵まで明るくなる） */ } catch (e) { console.warn('3D env', e); }
  /* 平らな板：幅・高さ 1。Y は下向き、表は手前（Z のマイナス側） */
  GEO = new L.BufferGeometry();
  GEO.setAttribute('position', new L.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
  GEO.setAttribute('uv', new L.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); GEO.setAttribute('normal', new L.BufferAttribute(new Float32Array([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1]), 3)); GEO.setIndex([0, 2, 1, 0, 3, 2]);
  return true;
}
function over(L, m) { m.blending = L.CustomBlending; m.blendEquation = L.AddEquation; m.blendSrc = L.OneFactor; m.blendDst = L.OneMinusSrcAlphaFactor; m.blendSrcAlpha = L.OneFactor; m.blendDstAlpha = L.OneMinusSrcAlphaFactor; return m; }
function drop(q) { if (q.tex) q.tex.dispose(); [q.a, q.b].forEach(function (o) { o.userData.raw.dispose(); if (o.userData.lit) o.userData.lit.dispose(); }); if (q.c) q.c.dispose(); }
function plane(L, key) {
  var q = POOL[key]; if (q) return q;
  var mk = function (cut) {
    var m = new L.ShaderMaterial({ uniforms: { map: { value: null }, op: { value: 1 }, cut: { value: cut }, psh: { value: 0 } }, vertexShader: VS, fragmentShader: FS, side: L.DoubleSide, transparent: !cut, depthWrite: !!cut, polygonOffset: true });
    var o = new L.Mesh(GEO, over(L, m)); o.userData.raw = m; o.userData.cut = cut; o.frustumCulled = false; o.matrixAutoUpdate = false; return o;
  };
  return (POOL[key] = { a: mk(0.998), b: mk(0), tex: null, c: null, used: 0 });
}
/* 絵を GPU へ。src：canvas・画像、または { data, width, height }（書き出しで FFmpeg から受け取った rgba） */
function texture(L, q, src) {
  var raw = !!src.data, t = q.tex;
  q.src = src; if (!t || t._w !== src.width || t._h !== src.height || t._raw !== raw) {
    if (t) t.dispose();
    t = raw ? new L.DataTexture(src.data, src.width, src.height, L.RGBAFormat, L.UnsignedByteType) : new L.CanvasTexture(src);
    t._w = src.width; t._h = src.height; t._raw = raw; t._src = null;
    t.flipY = false; t.premultiplyAlpha = true; t.generateMipmaps = true; t.minFilter = L.LinearMipmapLinearFilter; t.magFilter = L.LinearFilter; t.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy());
    q.tex = t;
  }
  t.image = src; t.needsUpdate = true; return t;
}
function mat4(L, m, sx, sy) { return new L.Matrix4().set(m[0] * sx, m[1] * sy, m[2], m[3], m[4] * sx, m[5] * sy, m[6], m[7], m[8] * sx, m[9] * sy, m[10], m[11], 0, 0, 0, 1); }

/* 被写界深度：レンズの上の点を少しずつ変えて何枚も描き、平均する。足す先は小数で持つ（半精度では、足すたびの丸めで色がずれるので、できるだけ単精度） */
var AC = null, PASS = 4;
/** レンズの 1 枚を描くのにかかる時間（ms。描くたびに測り直す）。プレビューの枚数を決めるのに使う */
export function passMs() { return PASS; }
function accum(L, W, H) {
  if (AC && AC.r === R && AC.w === W && AC.h === H) return AC; if (AC) { AC.rt.dispose(); AC.tx.dispose(); }
  var mk = function (bl) { return new L.ShaderMaterial({ uniforms: { m: { value: null }, k: { value: 1 } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy*2.,0.,1.);}', fragmentShader: 'uniform sampler2D m;uniform float k;varying vec2 v;void main(){gl_FragColor=texture2D(m,v)*k;}', depthTest: false, depthWrite: false, transparent: true, side: L.DoubleSide, blending: bl ? L.CustomBlending : L.NoBlending, blendSrc: L.OneFactor, blendDst: L.OneFactor, blendSrcAlpha: L.OneFactor, blendDstAlpha: L.OneFactor, toneMapped: false }); };
  var full = R.extensions.has('EXT_color_buffer_float') && R.extensions.has('EXT_float_blend'), fl = full || R.extensions.has('EXT_color_buffer_float') || R.extensions.has('EXT_color_buffer_half_float'), g = GEO, one = function (m) { var o = new L.Mesh(g, m), s = new L.Scene(); o.frustumCulled = false; s.add(o); return { m: m, s: s }; };
  var tx = new L.FramebufferTexture(W, H); tx.minFilter = tx.magFilter = L.NearestFilter; tx.generateMipmaps = false;
  return (AC = { r: R, w: W, h: H, tx: tx, rt: new L.WebGLRenderTarget(W, H, { type: full ? L.FloatType : fl ? L.HalfFloatType : L.UnsignedByteType, minFilter: L.NearestFilter, magFilter: L.NearestFilter, depthBuffer: false }), add: one(mk(1)), put: one(mk(0)), cam: new L.Camera() });
}
function throughLens(L, c, cam, lens, W, H) {
  var T0 = performance.now(), a = accum(L, W, H), n = lens.pts.length, M = c.matrix.clone(), Q = c.projectionMatrix.clone(), ac = R.autoClear, V = new L.Matrix4();
  R.setRenderTarget(a.rt); R.clear(); R.setRenderTarget(null);
  lens.pts.forEach(function (q, i) {
    var x = q[0] * lens.r, y = q[1] * lens.r;
    /* 目をずらし、ピントの面が動かないように画面の側もずらす */
    c.matrix.copy(M).multiply(V.makeTranslation(x, y, 0)); c.matrixWorldNeedsUpdate = true; c.updateMatrixWorld(true);
    c.projectionMatrix.copy(Q); c.projectionMatrix.elements[8] -= Q.elements[0] * x / lens.d; c.projectionMatrix.elements[9] -= Q.elements[5] * y / lens.d; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    R.shadowMap.autoUpdate = !i; R.render(SC, c); R.copyFramebufferToTexture(a.tx);
    a.add.m.uniforms.m.value = a.tx; a.add.m.uniforms.k.value = 1 / n; R.autoClear = false; R.setRenderTarget(a.rt); R.render(a.add.s, a.cam); R.setRenderTarget(null); R.autoClear = ac;
  });
  R.shadowMap.autoUpdate = true; a.put.m.uniforms.m.value = a.rt.texture; R.render(a.put.s, a.cam);
  if (lens.time) { var g = R.getContext(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); PASS = PASS * 0.4 + (performance.now() - T0) / n * 0.6; }
}

/** 描いて、その canvas を返す（次に描くまで使える）。items は下のトラックから上へ。lights は core/light3.ts の lightAt の並び。
    lens：被写界深度（{ r 半径, d ピントの面までの距離, pts レンズの上の点（-1〜1） }）。なければ、すべてにピントが合う */
export function render3(L, items, cam, W, H, lights, lens) {
  if (!init(L)) return null;
  if (CV.width !== W || CV.height !== H) R.setSize(W, H, false);
  while (ROOT.children.length) ROOT.remove(ROOT.children[0]);
  var ax = camAxes(cam), asp = W / H, near = 5, far = 5e5, lit = false;
  /* カメラからの距離（半透明なところを奥から順に重ねる） */
  var dep = items.map(function (it) { var p = apply(it.mat, [0, 0, 0]); return (p[0] - cam.pos[0]) * ax[2][0] + (p[1] - cam.pos[1]) * ax[2][1] + (p[2] - cam.pos[2]) * ax[2][2]; });
  /* under：あとに続く under 個（自分の文字）より先に重ねる背景 */
  items.forEach(function (it, i) { for (var j = 1; j <= (it.under || 0); j++) dep[i] = Math.max(dep[i], dep[i + j] + 1); });
  var ord = items.map(function (_, i) { return i; }).sort(function (a, b) { return dep[b] - dep[a] || a - b; }), rank = {}; ord.forEach(function (i, r) { rank[i] = r; });
  /* ライト：影を写す範囲は、影を落とすものと、映るもの全部の大きさから決める */
  var on = !!(lights && lights.length), cst = [], all = [];
  if (on) items.forEach(function (it) { if (it.op <= 0) return; var p = it.box ? boxPts(it.mat, it.box[0], it.box[1], it.box[2], it.box[3]) : it.tex ? boxPts(it.mat, it.w, it.h) : []; all = all.concat(p); if (it.cast) cst = cst.concat(p); });
  var amb = placeLights(L, SC, on ? lights : null, cst, all); var glow = on ? Math.min(1.5, amb) * 1.6 : 0.75;
  items.forEach(function (it, i) {
    if (it.node) { lit = true; it.node.traverse(function (o) { if (o.isMesh && o.userData.part) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { if (!m.isMeshStandardMaterial) return; if (m.envMap !== ENV) { m.envMap = ENV; m.needsUpdate = true; } m.envMapIntensity = glow; }); o.castShadow = on && !!it.cast; o.receiveShadow = on && it.recv !== false; } }); it.node.matrixAutoUpdate = false; it.node.matrix.copy(mat4(L, it.mat, 1, 1)); it.node.matrixWorldNeedsUpdate = true; it.node.traverse(function (o) { if (o.isMesh && o.userData.ord != null) o.renderOrder = (it.op < 0.999 || o.userData.glass ? 100000 + rank[i] : -1) + o.userData.ord; }); ROOT.add(it.node); return; }
    if (it.op <= 0 || !it.tex) return;
    var q = plane(L, it.key), fr = it.from && POOL[it.from], t = fr && fr.tex ? fr.tex : (it.keep || it.same && q.src === it.tex) && q.tex ? q.tex : texture(L, q, it.tex), M = mat4(L, it.mat, it.w, it.h); q.used = Date.now();
    [q.a, q.b].forEach(function (o, j) {
      if (!j && it.op < 0.998) return;
      var shade = on && it.lit, U = o.userData; if (shade && !U.lit) U.lit = over(L, litPlane(L, U.cut)); o.material = shade ? U.lit : U.raw;
      if (shade) { o.material.uniforms.map2.value = t; o.material.uniforms.op2.value = it.op; o.material.specular.setScalar((it.gloss || 0) * 0.12); }
      (shade ? U.lit : U.raw).uniforms.psh.value = it.push || 0;
      o.receiveShadow = shade && it.recv !== false; o.castShadow = !!(j && on && it.cast);
      if (o.castShadow) { if (!q.c) q.c = castMat(L); o.customDepthMaterial = o.customDistanceMaterial = q.c; q.c.uniforms.map2.value = t; q.c.uniforms.op2.value = it.op; q.c.uniforms.has.value = 1; }
      o.matrix.copy(M); o.matrixWorldNeedsUpdate = true; if (!shade) { var u = o.material.uniforms; u.map.value = t; u.op.value = it.op; }
      /* 同じ奥行きの面は、上のトラックを手前にする */
      o.material.polygonOffsetFactor = 0; o.material.polygonOffsetUnits = -i * 16;
      o.renderOrder = j ? 100000 + rank[i] : -rank[i]; ROOT.add(o);
    });
  });
  LIGHTS.visible = lit && !on;
  var c;
  if (cam.ortho) { var hh = Math.tan(cam.fov * Math.PI / 360) * orthoDist(cam); c = new L.OrthographicCamera(-hh * asp, hh * asp, hh, -hh, -far, far); }
  else c = new L.PerspectiveCamera(cam.fov, asp, near, far);
  /* 計算の座標（Y は下、Z は奥）から three.js（Y は上、Z は手前）へ */
  var r = ax[0], d = ax[1], f = ax[2], p = cam.pos;
  c.matrixAutoUpdate = false; c.matrix.set(r[0], -d[0], -f[0], p[0], -r[1], d[1], f[1], -p[1], -r[2], d[2], f[2], -p[2], 0, 0, 0, 1); c.matrixWorldNeedsUpdate = true; c.updateMatrixWorld(true);
  c.updateProjectionMatrix(); if (lens && !cam.ortho) throughLens(L, c, cam, lens, W, H); else R.render(SC, c); sweep(); return CV;
}
/** 2D で重ねた絵 v を、そのままの大きさで描く（pixels3 で読むため） */
export function flush3(L, v, W, H) { if (v === CV) return; render3(L, [{ key: 'xflush', tex: v, w: BASE_H * W / H, h: BASE_H, mat: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], op: 1 }], { pos: [0, 0, -1000], at: [0, 0, 0], roll: 0, fov: 2 * Math.atan(BASE_H / 2000) * 180 / Math.PI, ortho: true }, W, H); }
/** いま描いた絵の画素（下の行から。色には不透明度が掛かっている） */
export function pixels3(W, H, out) { var g = R.getContext(), b = out || new Uint8Array(W * H * 4); g.readPixels(0, 0, W, H, g.RGBA, g.UNSIGNED_BYTE, b); return b; }
/* しばらく使っていない絵を片付ける */
export function rendererOf() { return R; }
function sweep() { var n = Date.now(), k = Object.keys(POOL); if (k.length < 24) return; k.forEach(function (x) { var q = POOL[x]; if (n - q.used > 10000) { drop(q); delete POOL[x]; } }); }
export function free3(prefix) { Object.keys(POOL).forEach(function (x) { if (x.indexOf(prefix) === 0) { drop(POOL[x]); delete POOL[x]; } }); }
export { BASE_H };
