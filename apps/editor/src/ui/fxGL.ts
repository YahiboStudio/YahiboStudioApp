// @ts-nocheck
/* ================================================================
   画素ごとのエフェクト（core/fxPix.ts）を WebGL2 で掛ける。使えないときは、縮めた絵を CPU で計算する。
   色補正（colorGL.ts）とは別の画面を持つ：こちらは不透明度を掛けた形で受け渡しする（絵をずらしても、縁に黒がにじまない）
   ================================================================ */
import { toGlsl, runJs } from '../core/pix';
import { PIX, colorVals } from '../core/fxPix';

var GL = null, CV = null, BAD = false, TEX = null, PR = {}, OFF = false;
export function setFxGpuOff(v) { OFF = !!v; }
function gl() {
  if (OFF || BAD) return null; if (GL) return GL;
  CV = document.createElement('canvas'); GL = CV.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, alpha: true });
  if (!GL) { BAD = true; return null; }
  var b = GL.createBuffer(); GL.bindBuffer(GL.ARRAY_BUFFER, b); GL.bufferData(GL.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), GL.STATIC_DRAW);
  GL.enableVertexAttribArray(0); GL.vertexAttribPointer(0, 2, GL.FLOAT, false, 0, 0);
  TEX = GL.createTexture(); GL.bindTexture(GL.TEXTURE_2D, TEX);
  [GL.TEXTURE_WRAP_S, GL.TEXTURE_WRAP_T].forEach(function (k) { GL.texParameteri(GL.TEXTURE_2D, k, GL.CLAMP_TO_EDGE); });
  [GL.TEXTURE_MIN_FILTER, GL.TEXTURE_MAG_FILTER].forEach(function (k) { GL.texParameteri(GL.TEXTURE_2D, k, GL.LINEAR); });
  CV.addEventListener('webglcontextlost', function (e) { e.preventDefault(); GL = null; PR = {}; });
  return GL;
}
function prog(sp) {
  var key = JSON.stringify(sp), p = PR[key]; if (p) return p;
  var g = toGlsl(sp), sh = function (t, s) { var o = GL.createShader(t); GL.shaderSource(o, s); GL.compileShader(o); if (!GL.getShaderParameter(o, GL.COMPILE_STATUS)) throw new Error(GL.getShaderInfoLog(o) + '\n' + s); return o; };
  var o = GL.createProgram(); GL.attachShader(o, sh(GL.VERTEX_SHADER, '#version 300 es\nin vec2 p;out vec2 uv;void main(){uv=vec2((p.x+1.)*.5,(1.-p.y)*.5);gl_Position=vec4(p,0.,1.);}')); GL.attachShader(o, sh(GL.FRAGMENT_SHADER, g.src));
  GL.bindAttribLocation(o, 0, 'p'); GL.linkProgram(o); if (!GL.getProgramParameter(o, GL.LINK_STATUS)) throw new Error(GL.getProgramInfoLog(o));
  var L = {}; g.ids.forEach(function (n) { L[n] = GL.getUniformLocation(o, 'u_' + n); });
  return (PR[key] = { o: o, ids: g.ids, L: L, size: GL.getUniformLocation(o, 'size'), rect: GL.getUniformLocation(o, 'rect') });
}
var SC = null;
/** 式を、絵 buf（2D の canvas）に掛けて上書きする。vals(名前) → 数、r：絵の範囲 */
export function runPix(buf, x, sp, vals, r) {
  var w = buf.width, h = buf.height;
  if (gl()) {
    try {
      var p = prog(sp); if (CV.width !== w || CV.height !== h) { CV.width = w; CV.height = h; }
      GL.viewport(0, 0, w, h); GL.useProgram(p.o); GL.bindTexture(GL.TEXTURE_2D, TEX);
      GL.pixelStorei(GL.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); GL.texImage2D(GL.TEXTURE_2D, 0, GL.RGBA, GL.RGBA, GL.UNSIGNED_BYTE, buf);
      GL.uniform2f(p.size, w, h); GL.uniform4f(p.rect, r.x, r.y, r.w, r.h);
      p.ids.forEach(function (n) { var v = vals(n); if (v == null) throw new Error('値のない名前：' + n); GL.uniform1f(p.L[n], v); });
      GL.clearColor(0, 0, 0, 0); GL.clear(GL.COLOR_BUFFER_BIT); GL.drawArrays(GL.TRIANGLE_STRIP, 0, 4);
      put(x, CV, w, h); return;
    } catch (e) { if (GL && !GL.isContextLost()) console.warn(e); }
  }
  /* CPU：長い辺 480px まで縮めて計算する */
  var s = Math.min(1, 480 / Math.max(w, h)), sw = Math.max(1, Math.round(w * s)), sh = Math.max(1, Math.round(h * s));
  SC = SC || document.createElement('canvas'); SC.width = sw; SC.height = sh; var sx = SC.getContext('2d', { willReadFrequently: true }); sx.drawImage(buf, 0, 0, sw, sh);
  var a = sx.getImageData(0, 0, sw, sh), o = sx.createImageData(sw, sh);
  runJs(sp, function (n) { return n === 'k' ? vals(n) * s : vals(n); }, a.data, o.data, sw, sh, { x: r.x * s, y: r.y * s, w: r.w * s, h: r.h * s });
  sx.putImageData(o, 0, 0); put(x, SC, w, h);
}
function put(x, cv, w, h) { x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'copy'; x.imageSmoothingQuality = 'high'; x.drawImage(cv, 0, 0, w, h); x.restore(); }
/** 一覧のエフェクトを掛ける。p：値（fvals）、t：クリップの頭からの秒 */
export function pixUnit(buf, x, id, p, k, t, r) {
  var f = PIX[id], d = Object.assign(colorVals(p), f.derive ? f.derive(p, r.w, r.h, k) : {});
  runPix(buf, x, f.spec(p), function (n) { return n === 'k' ? k : n === 't' ? t : d[n] != null ? d[n] : p[n] != null ? +p[n] : null; }, r);
}
