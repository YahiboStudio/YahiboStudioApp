// @ts-nocheck
/* ================================================================
   FBX の読み込み（three.js の FBXLoader）。モデルとしても、人の動きのファイルとしても使う。
   - 質感は、ほかのモデルと同じ物理ベースの質感に直す（置いたライトと環境光が、同じように効くように）
   - 画像は、FBX の中に入っているものか、いっしょに ZIP に入っているものを使う。見つからない画像は miss で知らせる
   ================================================================ */
import { finder, zipFiles } from '../../core/mmd3';
import { fromBones } from '../../core/motion';
import { unpack } from './mmd';

var NONE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export function isFbx(n) { return /\.fbx$/i.test(n || ''); }
/** ZIP の中の FBX */
export function fbxIn(buf) { return zipFiles(new Uint8Array(buf)).map(function (x) { return x.p; }).filter(isFbx); }
function quiet(f) { var w = console.warn; console.warn = function () {}; try { return f(); } catch (e) { var s = String(e && e.message || e); throw new Error(/version/i.test(s) ? '古い形式の FBX です。FBX 7.4 以降で書き出してください' : 'FBX の内容を読み込めませんでした' + (s ? '：' + s : '')); } finally { console.warn = w; } }

/** pick：ZIP の中の FBX の名前（ZIP でないときは空） */
export function parseFbx(L, buf, pick) {
  var urls = [], miss = [], put = function (b) { var u = URL.createObjectURL(new Blob([b])); urls.push(u); return u; }, end = function () { urls.forEach(function (u) { URL.revokeObjectURL(u); }); };
  return (pick ? Promise.all(zipFiles(new Uint8Array(buf)).filter(function (x) { return x.p === pick || /\.(png|jpe?g|bmp|gif|webp|tga)$/i.test(x.p); }).map(function (x) { return unpack(x.e).then(function (b) { return { p: x.p, b: b }; }); })) : Promise.resolve([])).then(function (F) {
    var find = finder(F, pick || ''), me = pick ? F.filter(function (x) { return x.p === pick; })[0] : null; if (pick && !me) throw new Error('ZIP の中にモデルが見つかりません');
    var man = new L.LoadingManager(); man.addHandler(/\.tga$/i, new L.TGALoader(man));
    man.setURLModifier(function (u) { if (/^(blob|data):/.test(u)) return u; try { u = decodeURIComponent(u); } catch (e) { /* そのまま */ } var f = find(u); if (f) return put(f.b); var n = u.split(/[\\/]/).pop(); if (n && miss.indexOf(n) < 0) miss.push(n); return NONE; });
    var root, wait = new Promise(function (ok) { man.itemStart('fbx'); man.onLoad = ok; }); try { root = quiet(function () { var b = me ? me.b.slice().buffer : buf; return new L.FBXLoader(man).parse(b, ''); }); } catch (e) { end(); throw e; } man.itemEnd('fbx');
    return wait.then(function () { end(); look(L, root, miss); return { scene: root, animations: root.animations || [], miss: miss }; });
  });
}
/* 質感をそろえる */
function look(L, root, miss) {
  var made = new Map(), rm = [], tex = function (t) { var i = t && t.image; return i && (i.data || i.width > 1 || i.height > 1) ? t : null; };
  var conv = function (m) {
    if (made.has(m)) return made.get(m); var s = m.shininess == null ? 0 : +m.shininess, sp = m.specular ? Math.max(m.specular.r, m.specular.g, m.specular.b) : 0, map = tex(m.map), al = tex(m.alphaMap);
    if (m.map && !map && !miss.length) miss.push('材質「' + (m.name || '名前なし') + '」の画像');
    var n = new L.MeshStandardMaterial({ name: m.name, color: m.color || 0xffffff, map: map, normalMap: tex(m.normalMap), bumpMap: tex(m.bumpMap), emissive: m.emissive || 0, emissiveMap: tex(m.emissiveMap), alphaMap: al, opacity: m.opacity, transparent: m.opacity < 1 || !!al, vertexColors: m.vertexColors, side: L.DoubleSide, metalness: 0, roughness: sp > 0.02 ? Math.max(0.25, Math.min(0.95, Math.sqrt(2 / (s + 2)))) : 0.9 });
    if (m.map && !map && n.color.r + n.color.g + n.color.b < 0.05) n.color.set(0xc9ced6); if (m.emissiveIntensity != null) n.emissiveIntensity = m.emissiveIntensity; if (m.normalScale) n.normalScale.copy(m.normalScale); if (m.bumpScale != null) n.bumpScale = m.bumpScale;
    made.set(m, n); return n; };
  root.traverse(function (o) { if (o.isLine || o.isPoints) rm.push(o); if (!o.isMesh) return; if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material); });
  rm.forEach(function (o) { if (o.parent) o.parent.remove(o); });
}
/** 形（面）が入っているか。入っていないものは、動きのファイルとして使う */
export function hasShape(r) { var y = false; r.scene.traverse(function (o) { if (o.isMesh) y = true; }); return y; }
/** 人の動きとして読む（core/motion.ts の Motion） */
export function fbxMotion(L, buf) {
  var man = new L.LoadingManager(); man.setURLModifier(function () { return NONE; }); var root = quiet(function () { return new L.FBXLoader(man).parse(buf, ''); }), a = (root.animations || []).slice().sort(function (x, y) { return y.tracks.length * y.duration - x.tracks.length * x.duration; })[0];
  if (!a || !(a.duration > 0)) throw new Error('FBX にモーションが入っていません');
  root.updateMatrixWorld(true); var O = [], N = [], by = {}, sc = new L.Vector3(); root.traverse(function (o) { by[o.name] = by[o.name] == null ? O.length : by[o.name]; by[o.uuid] = O.length; O.push(o); });
  O.forEach(function (o) { var k = [1, 1, 1], v = o.position.toArray(); if (o.parent && O.indexOf(o.parent) >= 0) k = o.parent.getWorldScale(sc).toArray(); N.push({ n: o.name || '', bone: !!o.isBone, par: o.parent ? O.indexOf(o.parent) : -1, q: o.quaternion.toArray(), p: v.map(function (x, i) { return x * k[i]; }), k: k }); });
  a.tracks.forEach(function (t) { var i = t.name.lastIndexOf('.'), n = N[by[t.name.slice(0, i)]], w = t.name.slice(i + 1), f = t.createInterpolant(); if (!n) return; if (w === 'quaternion') n.rq = function (s) { return Array.from(f.evaluate(s)); }; else if (w === 'position') n.rp = function (s) { var r = f.evaluate(s); return [r[0] * n.k[0], r[1] * n.k[1], r[2] * n.k[2]]; }; });
  /* 骨でないもの（まとめるための入れ物）の名前は、部位を当てるのに使わない */
  return fromBones(N, N.map(function (n) { return n.bone || !N.some(function (x) { return x.bone; }) ? n.n : ''; }), a.duration, 'fbx');
}
