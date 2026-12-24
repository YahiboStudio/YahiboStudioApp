// @ts-nocheck
/* ================================================================
   3D の物を描く：基本の形と、読み込んだ 3D モデル（glTF・VRM・OBJ・STL）。値の意味は core/model3.ts。
   ファイルは素材ごとに 1 回だけ読み、クリップごとに写しを持つ（形と絵は共有する）。姿勢は時刻だけから決める
   ================================================================ */
import { M } from '../project';
import { fxEval } from '../fxkf';
import { fadeOp } from '../fxExtra';
import { animAt, animOf, isPrim, modelSize, mv } from '../../core/model3';
import { place3 } from './scene';
import { picture } from './solid';
import { castMat, softShadows } from './lit';
import { driveVrm, hasVrm, prepVrm } from './vrm';
import { driveMmd, idMat, lineMat, parseMmd, preMat } from './mmd';
import { driveBones, prepBones, rigBones } from './bones';
import { applyParts, idDress, partPics, partsOf } from './parts';

var FILES = {}, GEO = {}, NODE = new Map(), HID = null;

/* ---------- 読み込み ---------- */
function extOf(n) { return (/\.([a-z0-9]+)$/i.exec(n || '') || ['', ''])[1].toLowerCase(); }
/** ファイルの中身から、{ root, clips } を作る（three.js の座標。中心を原点にそろえる） */
export function parseModel(L, buf, name, pick) {
  var e = extOf(name), text = function () { return new TextDecoder().decode(buf); };
  return Promise.resolve().then(function () {
    if (e === 'zip') return parseMmd(L, buf, pick);
    if (e === 'obj') { var ob = new L.OBJLoader().parse(text()), gray = new L.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.6, metalness: 0, side: L.DoubleSide }), rm = []; ob.traverse(function (o) { if (o.isLine || o.isPoints) rm.push(o); if (o.isMesh) { gray.vertexColors = gray.vertexColors || !!o.geometry.attributes.color; o.material = gray; if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); } }); rm.forEach(function (o) { o.parent.remove(o); }); return { scene: ob, animations: [] }; }
    if (e === 'stl') { var g = new L.STLLoader().parse(buf); g.rotateX(-Math.PI / 2); if (!g.attributes.normal) g.computeVertexNormals(); return { scene: new L.Group().add(new L.Mesh(g, new L.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.6, metalness: 0 }))), animations: [] }; }
    var js = null; if (e === 'gltf') js = JSON.parse(text()); else { var v = new DataView(buf); if (buf.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error(e === 'vrm' ? 'VRM のファイルではありません' : 'GLB のファイルではありません'); js = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, v.getUint32(12, true)))); }
    if (js.buffers && js.buffers.concat(js.images || []).some(function (x) { return x.uri && !/^data:/.test(x.uri); })) throw new Error('ほかのファイルを参照する glTF です。1 つにまとめた GLB で書き出してください');
    var need = js.extensionsRequired || []; if (need.some(function (x) { return /draco|meshopt|basisu/i.test(x); })) throw new Error('圧縮された形式（Draco・Meshopt・KTX2）です。圧縮なしの GLB で書き出してください');
    var ld = new L.GLTFLoader(), ch = hasVrm(js); if (ch) ld.register(function (p) { return new L.VRMLoaderPlugin(p); });
    return ld.parseAsync(e === 'gltf' ? text() : buf, '').then(function (g) { if (ch) g.vx = prepVrm(L, g); return g; });
  }).then(function (r) {
    var s = r.scene || (r.scenes && r.scenes[0]); if (!s) throw new Error('形が入っていません');
    /* 中に入っているカメラとライトは使わない */
    var off = []; s.traverse(function (o) { if (o.isLight || o.isCamera) off.push(o); }); off.forEach(function (o) { if (o.parent) o.parent.remove(o); });
    s.updateMatrixWorld(true); var b = new L.Box3().setFromObject(s, true); if (b.isEmpty()) throw new Error('形が入っていません');
    var sz = b.getSize(new L.Vector3()), ct = b.getCenter(new L.Vector3()), tri = 0, box = new L.Group(); s.position.sub(ct); box.add(s); if (r.rig && r.rig.j.hips) { var ho = r.rig.j.hips.off; r.rig.j.hips.off = [ho[0] - ct.x, ho[1] - ct.y, ho[2] - ct.z]; }
    s.traverse(function (o) { if (!o.isMesh) return; var g = o.geometry; tri += Math.floor((g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3) * (o.isInstancedMesh ? o.count : 1); });
    if (r.fin) r.fin();
    var gb = r.vx ? null : prepBones(L, { root: box });
    var clips = (r.animations || []).filter(function (a) { return a.duration > 0; });
    return { root: box, clips: clips, flip: e === 'obj' || e === 'stl', vrm: r.vx && r.userData ? r.userData.vrm : null, mm: r.mm, rig: r.rig || null, gb: gb, vx: r.vx, meta: Object.assign({ x: +sz.x.toPrecision(6), y: +sz.y.toPrecision(6), z: +sz.z.toPrecision(6), tri: tri, an: clips.map(function (a, i) { return { n: a.name || '動き ' + (i + 1), d: +a.duration.toFixed(4) }; }) }, r.vx ? { vrm: r.vx } : {}) };
  });
}
export function remember(id, r) { FILES[id] = { st: 'ok', r: r, wait: Promise.resolve(r) }; }
function file(L, m) {
  var q = FILES[m.id]; if (q && (q.st !== 'err' || q.url === m.url)) return q;
  q = FILES[m.id] = { st: 'load', url: m.url };
  q.wait = (m.url ? fetch(m.url).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); }) : Promise.reject(new Error('ファイルがありません'))).then(function (b) { return parseModel(L, b, m.f || m.path || '', m.glb && m.glb.vrm && m.glb.vrm.f); })
    .then(function (r) { q.st = 'ok'; q.r = r; return r; }, function (e) { q.st = 'err'; q.e = e; throw e; });
  q.wait.catch(function () {}); return q;
}
/** 書き出しの前に、モデルを読み終えるのを待つ */
export function modelReady(L, m) { return file(L, m).wait.then(function (r) { return partPics(m).then(function () { return r; }); }).catch(function (e) { throw new Error('3D モデル「' + m.n + '」を読み込めませんでした：' + (e && e.message || e)); }); }

/** 素材のモデルの材質の一覧（まだ読み込んでいなければ null） */
export function modelParts(L, m) { var f = file(L, m); return f.st === 'ok' ? partsOf(L, f.r) : null; }

/** キャラクターの骨組み（まだ読み込んでいなければ null。読み終えたら done） */
/** 人型でないモデルに骨があるか（読み終えるまでは false） */
export function hasBones(m) { var f = m && FILES[m.id]; return !!(f && f.st === 'ok' && f.r.gb); }
export function modelRig(L, m, done, c, T) { var f = file(L, m); if (f.st === 'load' && done) f.wait.then(done, function () {}); if (f.st === 'ok' && f.r.gb) return rigBones(L, f.r, c, T, animOf(c, m.glb)); return f.st === 'ok' && f.r.rig && f.r.rig.j.hips ? f.r.rig : null; }

/* ---------- 物 ---------- */
function prim(L, c, s) {
  var k = c.md; if (k === 'tor') { var r = Math.min(0.495, s[2] / Math.max(1, Math.min(s[0], s[1])) / 2); k += r.toFixed(3); }
  if (GEO[k]) return GEO[k]; if (Object.keys(GEO).length > 60) { Object.keys(GEO).forEach(function (x) { if (x.slice(0, 3) === 'tor') { GEO[x].dispose(); delete GEO[x]; } }); }
  /* 幅・高さ・奥行き 1 の形（大きさは拡大で合わせる）。ドーナツ形は、太さも形に入れる */
  return (GEO[k] = c.md === 'sph' ? new L.SphereGeometry(0.5, 64, 40) : c.md === 'cyl' ? new L.CylinderGeometry(0.5, 0.5, 1, 72) : c.md === 'cone' ? new L.ConeGeometry(0.5, 1, 72) : c.md === 'pln' ? new L.PlaneGeometry(1, 1) : c.md === 'tor' ? new L.TorusGeometry(0.5 - r, r, 40, 96) : new L.BoxGeometry(1, 1, 1));
}
/* 影の描き方を差し替える（VRM の質感は、自分の差し替えも持っているので、続けて行う） */
function soft(m) { var a = m.isMToonMaterial || m.isMMDToonMaterial ? m.onBeforeCompile : null, k = a ? m.customProgramCacheKey : null; m.onBeforeCompile = function (s, r) { if (a) a.call(m, s, r); s.fragmentShader = softShadows(s.fragmentShader); }; m.customProgramCacheKey = function () { return 'model' + (k ? k.call(m) : ''); }; return m; }
function node(L, id, src, r) {
  var q = NODE.get(id); if (q && q.src === src) { NODE.delete(id); NODE.set(id, q); return q; } if (q) dropNode(q);
  q = { src: src, root: new L.Group(), in: new L.Group(), list: [] }; q.root.add(q.in); q.in.rotation.x = Math.PI; /* three.js の座標（Y は上・手前が＋）へ */
  if (r) { q.obj = L.cloneSkinned(r.root); q.mix = r.clips.length ? new L.AnimationMixer(q.obj) : null; } else { q.obj = new L.Group(); q.obj.add(new L.Mesh(undefined, new L.MeshStandardMaterial({ side: src === 'pln' ? L.DoubleSide : 0 }))); }
  q.in.add(q.obj);
  var all = []; q.obj.traverse(function (o) { if (o.isMesh) all.push(o); });
  all.forEach(function (o) { o.frustumCulled = false; o.userData = Object.assign({}, o.userData, { part: 1, ord: 0.1 + (o.renderOrder || 0) * 0.002 });
    var many = Array.isArray(o.material), L0 = many ? o.material : [o.material], own = L0.map(function (m) { var n = m.mline ? lineMat(L, m.mline) : soft(m.clone()); n.userData = { o: m.opacity, glass: m.transparent || m.transmission > 0 || m.opacity < 0.995, dw: m.depthWrite }; return n; });
    /* 薄くしたとき、自分の奥の面が透けて重ならないように、先に奥行きだけを描く */
    var ln = own[0].isOutline && !!own[0].mline, d = o.isInstancedMesh || ln ? null : o.clone(false); if (d) { d.position.set(0, 0, 0); d.quaternion.set(0, 0, 0, 1); d.scale.set(1, 1, 1); d.updateMatrix(); d.matrixAutoUpdate = true; d.userData = { ord: 0, pre: 1 }; d.name = ''; d.material = own[0].isMMDToonMaterial ? preMat(L, own[0]) : new L.MeshBasicMaterial({ colorWrite: false, transparent: true, side: own[0].side }); if (o.morphTargetInfluences) d.morphTargetInfluences = o.morphTargetInfluences; d.visible = false; d.frustumCulled = false; o.add(d); }
    q.list.push({ o: o, pre: d, src: L0, own: own, many: many, ln: ln, over: null, flat: null, pm: d && d.material });
  });
  NODE.set(id, q); while (NODE.size > 40) { var k0 = NODE.keys().next().value; dropNode(NODE.get(k0)); NODE.delete(k0); } return q;
}
function dropNode(q) { if (q.mix) q.mix.stopAllAction(); q.list.forEach(function (x) { x.own.concat(x.over || [], x.flat || [], x.cast || [], x.pm || [], x.ids || []).forEach(function (m) { m.dispose(); }); }); }

/** 見た目。own はファイルの質感のまま、col・img は 1 つの質感で塗る。光を受けないときは、色だけで描く */
function dress(L, q, c, op, lt) {
  var mode = mv(c, 'mdM'), pic = mode === 'img' ? picture(L, mv(c, 'mdI'), true) : null, a = Math.max(0, Math.min(1, +mv(c, 'mdO') / 100)) * op, dark = !!(lt && !lt.lit);
  q.list.forEach(function (x) {
    var use = x.own; if (x.ln) x.o.visible = mode === 'own' && !dark && x.own.some(function (m) { return m.visible; }); else x.o.visible = true;
    if (mode !== 'own') {
      var m = x.over || (x.over = soft(new L.MeshStandardMaterial({ side: isPrim(c) && c.md !== 'pln' ? 0 : L.DoubleSide }))), map = pic ? pic.tex : null; if (m.map !== map) { m.map = map; m.needsUpdate = true; }
      m.color.set(pic ? '#ffffff' : mv(c, 'mdC')); m.roughness = Math.max(0.04, +mv(c, 'mdR') / 100); m.metalness = +mv(c, 'mdT') / 100;
      var e = +mv(c, 'mdE') / 100; m.emissive.copy(m.color); if (m.emissiveMap !== map) { m.emissiveMap = map; m.needsUpdate = true; } m.emissiveIntensity = e; m.userData = { o: 1, glass: false, dw: true }; use = [m];
    }
    if (dark) use = use.map(function (m, i) { var f = (x.flat = x.flat || [])[i] || (x.flat[i] = new L.MeshBasicMaterial()); f.color.copy(m.color); if (f.map !== (m.map || null)) { f.map = m.map || null; f.needsUpdate = true; } f.side = m.side; f.alphaTest = m.alphaTest || 0; f.vertexColors = !!m.vertexColors; f.visible = !m.isOutline && m.visible; f.userData = Object.assign({}, m.userData); return f; });
    var glass = false; use.forEach(function (m) { var u = m.userData, t = u.glass || a < 0.999; m.opacity = u.o * a; m.depthWrite = u.glass ? !!(m.isMToonMaterial || m.isMMDToonMaterial) && u.dw && a > 0.999 : true; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } if (m.isMToonMaterial) m._uploadUniformsWorkaround(); if (u.glass) glass = true; });
    if (x.pre) { x.pre.visible = !glass && a < 0.999; x.pre.geometry = x.o.geometry; if (x.pm) { x.pm.side = use.some(function (m) { return m.side === L.DoubleSide; }) ? L.DoubleSide : use[0].side;
      /* 隠している材質の奥行きは描かない */
      x.pre.material = x.many && mode === 'own' ? use.map(function (m) { return m.visible && !m.isOutline ? x.pm : HID || (HID = new L.MeshBasicMaterial({ visible: false })); }) : x.pm; } }
    x.o.material = x.many && mode === 'own' ? use : use[0]; x.o.userData.glass = glass;
    /* 薄くしたものの影も薄くする（動く形は、three.js の影の描き方のまま） */
    if (!x.o.isSkinnedMesh && !x.o.isInstancedMesh && !(x.o.geometry && x.o.geometry.morphAttributes && Object.keys(x.o.geometry.morphAttributes).length) && a < 0.999) { x.cast = x.cast || castMat(L); x.cast.uniforms.op2.value = a; x.o.customDepthMaterial = x.o.customDistanceMaterial = x.cast; } else { x.o.customDepthMaterial = x.o.customDistanceMaterial = undefined; }
  });
}
function pose(q, r, c, g, t) {
  if (!q.mix) return; var a = animOf(c, g), i = a ? a.i : -1;
  if (q.act !== i) { q.mix.stopAllAction(); q.act = i; q.now = i >= 0 && r.clips[i] ? q.mix.clipAction(r.clips[i]).play() : null; }
  if (!q.now) return; q.now.time = Math.min(animAt(c, t, a.d), a.d - 1e-5); q.mix.update(0);
}

/** 3D の物のクリップを、render3 に渡す物にする（読み込み中・見つからないときは空） */
export function modelItems(L, c0, t, W, H, o) {
  var c = fxEval(c0, o.t), p = isPrim(c), m = p ? null : M(c.m), g = m && m.glb, r = null;
  if (!p) { if (!m || !g) return []; var f = file(L, m); if (f.st === 'load' && o.redraw) { if (!f.ask) { f.ask = 1; f.wait.then(o.redraw, function (e) { if (o.fail) o.fail(m, e); }); } } if (f.st !== 'ok') return []; r = f.r; }
  var it = place3(o.c, o.t, W, H, null, o.key, o.cam), op = it.op * fadeOp(c0, t - c0.start, c0.out - c0.in); if (op <= 0) return [];
  var s = modelSize(c, o.t, g), q = node(L, o.key, p ? c.md : m.id, r);
  if (p) { q.list[0].o.geometry = prim(L, c, s); if (c.md === 'tor') q.in.scale.set(s[0], s[1], Math.min(s[0], s[1])); else q.in.scale.set(s[0], s[1], s[2] || 1); }
  else { var k = s[0] / g.x || s[1] / g.y || s[2] / g.z || 1; q.in.scale.setScalar(k); if (r.vrm || r.mm) (r.mm ? driveMmd : driveVrm)(L, q, r, c0, c, o.t, { mat: it.mat, cam: o.cam, k: k, asp: W / H, exact: o.key[0] === 'x' || o.exact }); else driveBones(q, r, c, function () { pose(q, r, c, g, o.t); }); }
  if (!p) applyParts(L, q, r, m, o.solo);
  if (o.ids != null && !p) idDress(L, q, r, o.ids, function (n) { return idMat(L, n); }); else dress(L, q, c, op, o.lit);
  /* 影を写す範囲には、動きで広がる分の余裕を持たせる */
  var pad = q.now || r && (r.vrm || r.mm || r.gb) ? 1.6 : 1;
  return [Object.assign({ node: q.root, mat: it.mat, op: op, box: [s[0] * pad, s[1] * pad, -s[2] / 2 * pad, s[2] / 2 * pad] }, o.lit)];
}
