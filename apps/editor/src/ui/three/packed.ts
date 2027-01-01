// @ts-nocheck
/* ================================================================
   圧縮された GLB（Draco・Meshopt・KTX2）を展開する。部品（public/decoders.js、scripts/build-decoders.mjs）は大きいので、
   そういうモデルを開いたときだけ読み込む。デスクトップ版は同じ場所のファイル、ブラウザ版はこのページの隣のファイル
   ================================================================ */
import { HOST } from '../desktop';

var KIND = /draco|meshopt|basisu/i, WAIT = null, DR = null, BA = null, SRC = '';
export function packedIn(js) { return (js.extensionsRequired || []).concat(js.extensionsUsed || []).filter(function (x) { return KIND.test(x); }); }
function parts() {
  if (window.__MDEC) return Promise.resolve(window.__MDEC); if (WAIT) return WAIT;
  var run = function (set) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.onload = ok; s.onerror = no; set(s); document.head.appendChild(s); if (!s.src) ok(); }); }, url = new URL('decoders.js', location.href).href;
  WAIT = (HOST ? run(function (s) { SRC = s.src = url; }) : fetch(url).then(function (r) { if (!r.ok || /text\/html/i.test(r.headers.get('content-type') || '')) throw 0; return r.text(); }).then(function (t) { SRC = URL.createObjectURL(new Blob([t], { type: 'text/javascript' })); return run(function (s) { s.textContent = t; }); }))
    .then(function () { if (!window.__MDEC) throw 0; return window.__MDEC; }).catch(function () { WAIT = null; throw new Error('圧縮されたモデルを開くためのコンポーネントを読み込めませんでした。ネットワーク接続を確認してください'); });
  return WAIT;
}
/** GLTFLoader に、展開する役を付ける。js：glTF の JSON */
export function withPacked(L, ld, js) {
  var k = packedIn(js).join(' '); if (!k) return Promise.resolve(ld);
  return parts().then(function (D) {
    if (/meshopt/i.test(k)) ld.setMeshoptDecoder(D.meshopt); var w = [];
    if (/draco/i.test(k)) w.push((DR = DR || D.draco()).then(function (x) { ld.setDRACOLoader({ preload: function () {}, decodeDracoFile: function (b, ok, ids, types, cs, no) { try { ok(geom(L, x.m, new Int8Array(b), ids, types)); } catch (e) { no(e); } } }); }));
    if (/basisu/i.test(k)) ld.setKTX2Loader({ load: function (u, ok, _, no) { fetch(u).then(function (r) { return r.arrayBuffer(); }).then(function (b) { return pic(L, new Uint8Array(b)); }).then(ok).catch(function (e) { console.warn('KTX2', e); no(e); }); } });
    return Promise.all(w).then(function () { return ld; });
  });
}
var TYPE = { Float32Array: [Float32Array, 'DT_FLOAT32'], Int8Array: [Int8Array, 'DT_INT8'], Int16Array: [Int16Array, 'DT_INT16'], Int32Array: [Int32Array, 'DT_INT32'], Uint8Array: [Uint8Array, 'DT_UINT8'], Uint16Array: [Uint16Array, 'DT_UINT16'], Uint32Array: [Uint32Array, 'DT_UINT32'] };
function geom(L, m, a, ids, types) {
  var d = new m.Decoder(), g = null;
  try {
    var tri = d.GetEncodedGeometryType(a) === m.TRIANGULAR_MESH; g = tri ? new m.Mesh() : new m.PointCloud(); var st = tri ? d.DecodeArrayToMesh(a, a.byteLength, g) : d.DecodeArrayToPointCloud(a, a.byteLength, g); if (!st.ok() || !g.ptr) throw new Error('Draco の形状を展開できませんでした');
    var o = new L.BufferGeometry(), n = g.num_points();
    Object.keys(ids).forEach(function (k) { var at = d.GetAttributeByUniqueId(g, ids[k]), T = TYPE[types[k]] || TYPE.Float32Array, w = at.num_components(), sz = n * w * T[0].BYTES_PER_ELEMENT, p = m._malloc(sz); d.GetAttributeDataArrayForAllPoints(g, at, m[T[1]], sz, p); o.setAttribute(k, new L.BufferAttribute(new T[0](m.HEAPF32.buffer, p, n * w).slice(), w)); m._free(p); });
    if (tri) { var c = g.num_faces() * 3, q = m._malloc(c * 4); d.GetTrianglesUInt32Array(g, c * 4, q); o.setIndex(new L.BufferAttribute(new Uint32Array(m.HEAPF32.buffer, q, c).slice(), 1)); m._free(q); }
    return o;
  } finally { if (g) m.destroy(g); m.destroy(d); }
}
/* 画像は、ふつうの画像（RGBA）に戻す。質感の差し替えや一覧の絵で、ほかの画像と同じに扱えるように。
   大きな画像は数秒かかるので Worker で行い、Worker を作れない所では、その場で行う */
var MAX = 3, POOL = [], Q = [], IDLE = 0, NOW = false;
function pump() {
  while (Q.length) {
    var w = POOL.filter(function (x) { return !x.job; })[0]; if (!w) { if (POOL.length >= Math.min(MAX, Math.max(1, (navigator.hardwareConcurrency || 2) - 1))) return; w = make(); if (!w) return; }
    var j = w.job = Q.shift(); w.postMessage(j.b.slice().buffer); /* 失敗したときのために、写しを渡す */
  }
  clearTimeout(IDLE); if (!POOL.some(function (x) { return x.job; })) IDLE = setTimeout(function () { POOL.splice(0).forEach(function (x) { x.terminate(); }); }, 20000);
}
function make() {
  var w; try { w = new Worker(SRC); } catch (e) { NOW = true; Q.splice(0).forEach(here); return null; } POOL.push(w);
  var end = function () { var j = w.job; w.job = null; return j; };
  w.onmessage = function (e) { var j = end(); if (j) { if (e.data.err) j.no(new Error('KTX2 の画像を展開できませんでした')); else j.ok(e.data); } pump(); };
  w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); var j = end(); POOL.splice(POOL.indexOf(w), 1); w.terminate(); NOW = true; if (j) here(j); Q.splice(0).forEach(here); }; return w;
}
function here(j) { (BA = BA || window.__MDEC.basis()).then(function (x) { j.ok(window.__MDEC.ktx(x.m, j.b)); }).catch(function () { j.no(new Error('KTX2 の画像を展開できませんでした')); }); }
function pic(L, b) {
  return new Promise(function (ok, no) { var j = { b: b, ok: ok, no: no }; if (NOW || !window.Worker) here(j); else { Q.push(j); pump(); } }).then(function (r) {
    var c = document.createElement('canvas'); c.width = r.w; c.height = r.h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.o.buffer, r.o.byteOffset, r.w * r.h * 4), r.w, r.h), 0, 0); var t = new L.CanvasTexture(c); t.flipY = false; return t; });
}
