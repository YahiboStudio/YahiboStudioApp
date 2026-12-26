// @ts-nocheck
/* ================================================================
   3D の物を描く：基本の形と、読み込んだ 3D モデル（glTF・VRM・OBJ・STL）。値の意味は core/model3.ts。
   ファイルは素材ごとに 1 回だけ読み、クリップごとに写しを持つ（形と絵は共有する）。姿勢は時刻だけから決める
   ================================================================ */
import { motsOf } from '../../core/motion';
import { withMot } from './mots';
import { M } from '../project';
import { fxEval } from '../fxkf';
import { fadeOp } from '../fxExtra';
import { colsAt } from './hits';
import { animAt, animOf, isPrim, modelSize, mv } from '../../core/model3';
import { place3 } from './scene';
import { clipPic, picture } from './solid';
import { castMat, softShadows } from './lit';
import { chainsOf, driveVrm, hasVrm, prepVrm } from './vrm';
import { driveMmd, idMat, lineMat, parseMmd, preMat } from './mmd';
import { driveBones, prepBones, rigBones } from './bones';
import { bonesOf, editGltf, withJson } from '../../core/gltfBones';
import { toast } from '../menus';
import { isFbx, parseFbx } from './fbx';
import { withPacked } from './packed';
import { parentsOf, structSig } from '../../core/modelEdit';
import { applyParts, idDress, partPics, partsOf } from './parts';

var FILES = {}, GEO = {}, NODE = new Map(), HID = null;

/* ---------- 読み込み ---------- */
function extOf(n) { return (/\.([a-z0-9]+)$/i.exec(n || '') || ['', ''])[1].toLowerCase(); }
/** ファイルの中身から、{ root, clips } を作る（three.js の座標。中心を原点にそろえる） */
export function parseModel(L, buf, name, pick, md) {
  var e = extOf(name), text = function () { return new TextDecoder().decode(buf); };
  return Promise.resolve().then(function () {
    if (e === 'zip') return isFbx(pick) ? parseFbx(L, buf, pick) : parseMmd(L, buf, pick, md); if (e === 'fbx') return parseFbx(L, buf, '');
    if (e === 'obj') { var ob = new L.OBJLoader().parse(text()), gray = new L.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.6, metalness: 0, side: L.DoubleSide }), rm = []; ob.traverse(function (o) { if (o.isLine || o.isPoints) rm.push(o); if (o.isMesh) { gray.vertexColors = gray.vertexColors || !!o.geometry.attributes.color; o.material = gray; if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); } }); rm.forEach(function (o) { o.parent.remove(o); }); return { scene: ob, animations: [] }; }
    if (e === 'stl') { var g = new L.STLLoader().parse(buf); g.rotateX(-Math.PI / 2); if (!g.attributes.normal) g.computeVertexNormals(); return { scene: new L.Group().add(new L.Mesh(g, new L.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.6, metalness: 0 }))), animations: [] }; }
    var js = null; if (e === 'gltf') js = JSON.parse(text()); else { var v = new DataView(buf); if (buf.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error(e === 'vrm' ? 'VRM のファイルではありません' : 'GLB のファイルではありません'); js = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, v.getUint32(12, true)))); }
    if (js.buffers && js.buffers.concat(js.images || []).some(function (x) { return x.uri && !/^data:/.test(x.uri); })) throw new Error('ほかのファイルを参照する glTF です。1 つにまとめた GLB で書き出してください');
    var ld = new L.GLTFLoader(), ch = hasVrm(js); if (ch) ld.register(function (p) { return new L.VRMLoaderPlugin(p); });
    /* ボーンの変更は、読み込む前の JSON に当てる。もとの一覧は、編集の画面で使う */
    var B0 = bonesOf(js), ed = B0.node.length && md && md.glb && structSig(md) !== '[]' ? editGltf(js, md, md.glb.y) : null, B1 = ed ? bonesOf(js) : B0, no = {}; B0.node.forEach(function (n, i) { no[n] = i; }); var hum = {}; Object.keys(B1.hum).forEach(function (r) { hum[r] = no[B1.node[B1.hum[r]]]; });
    return withPacked(L, ld, js).then(function () { return ld.parseAsync(ed ? (e === 'gltf' ? JSON.stringify(js) : withJson(buf, js)) : e === 'gltf' ? text() : buf, ''); }).then(function (g) {
      var as = g.parser.associations, nm = {}; g.scene.traverse(function (o) { var a = as.get(o), n = a && a.nodes; if (n == null) return; if (o.isBone && no[n] != null) o.userData.mbi = no[n]; if (ed && ed.mv[n]) nm[o.name || o.uuid] = ed.mv[n]; });
      if (ed) { var sk = new Set(); g.scene.traverse(function (o) { if (o.isSkinnedMesh) sk.add(o.skeleton); }); sk.forEach(function (s) { s.bones.forEach(function (b, i) { var a = as.get(b), f = a && ed.fix[a.nodes]; if (f) s.boneInverses[i].premultiply(new L.Matrix4().fromArray(f)); }); });
        g.animations.forEach(function (a) { a.tracks.forEach(function (t) { var d = /\.position$/.test(t.name) && nm[t.name.slice(0, -9)]; if (d) t.values = t.values.map(function (v, i) { return v + d[i % 3]; }); }); }); }
      if (ed && g.userData.vrm && g.userData.vrm.nodeConstraintManager) { /* 動かしたボーンの方を向く骨は、もとの位置を向いたままにする（見た目を変えないため） */
        var mv0 = {}; Object.keys(ed.fix).forEach(function (n) { mv0[n] = ed.at0[n]; }); g.scene.updateMatrixWorld(true);
        Array.from(g.userData.vrm.nodeConstraintManager.constraints).forEach(function (q) { var a = q.source && as.get(q.source), w = a && mv0[a.nodes]; if (!w || !q.source.parent || !q.aimAxis) return; var t = new L.Group(), up = q.source.parent; up.add(t); t.position.copy(up.worldToLocal(new L.Vector3().fromArray(w))); t.updateMatrixWorld(true); g.userData.vrm.nodeConstraintManager.deleteConstraint(q); q.source = t; g.userData.vrm.nodeConstraintManager.addConstraint(q); }); }
      if (ch) g.vx = prepVrm(L, g, hum); if (B0.node.length) g.bones = { list: B0.list, hum: ch ? B0.hum : null }; return g;
    });
  }).then(function (r) {
    var s = r.scene || (r.scenes && r.scenes[0]); if (!s) throw new Error('形が入っていません');
    /* 中に入っているカメラとライトは使わない */
    var off = []; s.traverse(function (o) { if (o.isLight || o.isCamera) off.push(o); }); off.forEach(function (o) { if (o.parent) o.parent.remove(o); });
    s.updateMatrixWorld(true); var b = new L.Box3().setFromObject(s, true); if (b.isEmpty()) throw new Error('形が入っていません');
    var sz = b.getSize(new L.Vector3()), ct = md && md.mct && structSig(md) !== '[]' ? new L.Vector3().fromArray(md.mct) : b.getCenter(new L.Vector3()) /* ボーンを変えても、置き場所の中心は動かさない */, tri = 0, box = new L.Group(); s.position.sub(ct); box.add(s); if (r.rig && r.rig.j.hips) { var ho = r.rig.j.hips.off; r.rig.j.hips.off = [ho[0] - ct.x, ho[1] - ct.y, ho[2] - ct.z]; }
    s.traverse(function (o) { if (!o.isMesh) return; var g = o.geometry; tri += Math.floor((g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3) * (o.isInstancedMesh ? o.count : 1); });
    if (r.fin) r.fin();
    var gb = r.vx ? null : prepBones(L, { root: box });
    if (r.bones) { r.bones.ct = ct.toArray(); var jt = r.mm ? r.mm.phys : r.userData && r.userData.vrm && r.userData.vrm.springBoneManager, cs = jt ? chainsOf(Array.from(jt.joints)) : [], cn = {}; cs.forEach(function (i) { if (i >= 0) cn[i] = (cn[i] || 0) + 1; }); r.bones.sway = Object.keys(cn).map(function (i) { return [+i, cn[i]]; }); r.bones.col = r.cols ? r.cols.list.map(function (x) { return { k: x.k, b: x.b, cap: !!x.c }; }) : []; r.bones.ch = {}; if (jt) Array.from(jt.joints).forEach(function (j, n) { if (j.bone.userData.mbi != null) r.bones.ch[j.bone.userData.mbi] = cs[n]; }); }
    var clips = (r.animations || []).filter(function (a) { return a.duration > 0; });
    return { root: box, clips: clips, flip: e === 'obj' || e === 'stl', vrm: r.vx && r.userData ? r.userData.vrm : null, mm: r.mm, rig: r.rig || null, cols: r.cols || null, gb: gb, bones: r.bones || null, vx: r.vx, meta: Object.assign({ x: +sz.x.toPrecision(6), y: +sz.y.toPrecision(6), z: +sz.z.toPrecision(6), tri: tri, an: clips.map(function (a, i) { return { n: a.name || 'モーション ' + (i + 1), d: +a.duration.toFixed(4) }; }) }, r.vx ? { vrm: r.vx } : {}, isFbx(pick) ? { f: pick } : {}), miss: r.miss };
  });
}
export function remember(id, r) { FILES[id] = { st: 'ok', sig: '[]', r: r, wait: Promise.resolve(r) }; }
function file(L, m) {
  var q = FILES[m.id], sg = structSig(m); if (q && (q.st !== 'err' || q.url === m.url)) {
    /* ボーンの変更があったら読み込み直す。終わるまでは、前の形を表示しておく */
    if (q.st === 'ok' && q.sig !== sg && !q.next) { q.next = fetch1(L, m).then(function (r) { drop(q.r); q.r = r; q.sig = sg; q.next = null; return r; }, function (e) { q.sig = sg; q.next = null; console.error('モデルのボーンの変更を反映できませんでした', e); toast('ボーンの変更をモデルに反映できませんでした'); }); q.next.then(function () { (q.redo || []).splice(0).forEach(function (f) { f(); }); }); } return q; }
  q = FILES[m.id] = { st: 'load', url: m.url, sig: sg };
  q.wait = fetch1(L, m)
    .then(function (r) { q.st = 'ok'; q.r = r; return r; }, function (e) { q.st = 'err'; q.e = e; throw e; });
  q.wait.catch(function () {}); return q;
}
/* 使い終わった形と絵を、GPU から消す（まだ使う写しがあれば、描くときに自動で戻る） */
function drop(r) { r.root.traverse(function (o) { if (!o.isMesh) return; o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { Object.keys(m).forEach(function (k) { if (m[k] && m[k].isTexture) m[k].dispose(); }); m.dispose(); }); }); }
/** ボーンの変更の読み込み直しが終わったら f を呼ぶ */
function whenNew(q, f) { q.redo = q.redo || []; if (f && q.redo.length < 4) q.redo.push(f); }
/* ファイルを読んで組み立てる */
function fetch1(L, m) {
  return (m.url ? fetch(m.url).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); }) : Promise.reject(new Error('ファイルがありません'))).then(function (b) { return parseModel(L, b, m.f || m.path || '', m.glb && (m.glb.vrm && m.glb.vrm.f || m.glb.f), m); });
}
/** 書き出しの前に、モデルを読み終えるのを待つ */
export function modelReady(L, m) { var now = function () { var q = file(L, m); return q.next ? q.next.then(now) : q.r; }; return file(L, m).wait.then(now).then(function (r) { return partPics(m).then(function () { return r; }); }).catch(function (e) { throw new Error('3D モデル「' + m.n + '」を読み込めませんでした：' + (e && e.message || e)); }); }

/** 素材のモデルの材質の一覧（まだ読み込んでいなければ null） */
export function modelParts(L, m) { var f = file(L, m); return f.st === 'ok' ? partsOf(L, f.r) : null; }

/** モデルのボーンの一覧（編集の画面用。まだ読み込んでいなければ null）：{ list もとの一覧, hum もとの対応, par 今の親, sway 揺れの束 [番号, 数], ch 骨 → 束 } */
export function modelBones(L, m) {
  var f = file(L, m), b = f.st === 'ok' && f.r.bones; if (!b) return null; var s = structSig(m); if (b.sg !== s) { b.sg = s; b.par = parentsOf(m, b.list); } return b;
}
/** いまの計算役の、骨の位置（番号 → [x, y, z]。モデルの中心から、three.js の向き） */
export function bonesNow(L, m) { var f = file(L, m), o = {}; if (f.st !== 'ok') return o; var R = f.r.root; R.updateWorldMatrix(true, true); var I = new L.Matrix4().copy(R.matrixWorld).invert(), v = new L.Vector3(); R.traverse(function (x) { if (x.userData.mbi != null) o[x.userData.mbi] = v.setFromMatrixPosition(x.matrixWorld).applyMatrix4(I).toArray(); }); return o; }
/** いまの計算役の、体の当たりの場所（bonesNow と同じ座標） */
export function hitsNow(L, m) { var f = file(L, m); if (f.st !== 'ok' || !f.r.ms) return []; var R = f.r.root; R.updateWorldMatrix(true, true); return colsAt(L, f.r.ms, new L.Matrix4().copy(R.matrixWorld).invert()); }
/** キャラクターの骨組み（まだ読み込んでいなければ null。読み終えたら done） */
/** 動きのファイルを使えるモデルか（キャラクターか、人の形の骨組みの GLB。読み終えるまでは false） */
export function isHuman(m) { var f = m && FILES[m.id], r = f && f.st === 'ok' && f.r; return !!(r && (r.rig && r.rig.j.hips || r.gb && r.gb.hu)); }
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
  var q = NODE.get(id); if (q && q.src === src && q.r === r) { NODE.delete(id); NODE.set(id, q); return q; } if (q) dropNode(q);
  q = { src: src, r: r, root: new L.Group(), in: new L.Group(), list: [] }; q.root.add(q.in); q.in.rotation.x = Math.PI; /* three.js の座標（Y は上・手前が＋）へ */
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
function dropNode(q) { if (q.mix) q.mix.stopAllAction(); if (q.uvg) { q.uvg.index = null; q.uvg.attributes = { uv: q.uvg.attributes.uv }; q.uvg.dispose(); } /* 共有している形は消さない */ q.list.forEach(function (x) { x.own.concat(x.over || [], x.flat || [], x.cast || [], x.pm || [], x.ids || []).forEach(function (m) { m.dispose(); }); }); }

/** 見た目。own はファイルの質感のまま、col・img は 1 つの質感で塗る。光を受けないときは、色だけで描く */
function dress(L, q, c, op, lt, skin) {
  var mode = mv(c, 'mdM'), pic = mode === 'img' ? picture(L, mv(c, 'mdI'), true) : mode === 'clip' ? clipPic(L, skin && skin(mv(c, 'mdQ'), mv(c, 'mdC')), true) : null, a = Math.max(0, Math.min(1, +mv(c, 'mdO') / 100)) * op, dark = !!(lt && !lt.lit);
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
  if (!p) { if (!m || !g) return []; var f = file(L, m); if (f.st === 'load' && o.redraw) { if (!f.ask) { f.ask = 1; f.wait.then(o.redraw, function (e) { if (o.fail) o.fail(m, e); }); } } if (f.st !== 'ok') return []; if (f.next && o.redraw) whenNew(f, o.redraw); r = f.r; }
  var it = place3(o.c, o.t, W, H, null, o.key, o.cam), op = it.op * fadeOp(c0, t - c0.start, c0.out - c0.in); if (op <= 0) return [];
  var s = modelSize(c, o.t, g), q = node(L, o.key, p ? c.md : m.id, r);
  if (p) { q.list[0].o.geometry = prim(L, c, s); if (c.md === 'tor') q.in.scale.set(s[0], s[1], Math.min(s[0], s[1])); else q.in.scale.set(s[0], s[1], s[2] || 1); }
  else { var k = s[0] / g.x || s[1] / g.y || s[2] / g.z || 1; q.in.scale.setScalar(k); if (r.vrm || r.mm) (r.mm ? driveMmd : driveVrm)(L, q, r, c0, c, o.t, { mat: it.mat, cam: o.cam, md: m, k: k, redraw: o.redraw, asp: W / H, exact: o.key[0] === 'x' || o.exact }); else driveBones(q, r, r.gb && r.gb.hu ? withMot(c, o.t, { hu: r.gb.hu, g: 1, j: {} }, o.redraw) : c, function () { pose(q, r, c, g, o.t); }); }
  if (!p) applyParts(L, q, r, m, o.solo);
  if (o.ids != null && !p) idDress(L, q, r, o.ids, function (n) { return idMat(L, n); }); else dress(L, q, c, op, o.lit, o.skin);
  /* 影を写す範囲には、動きで広がる分の余裕を持たせる */
  var pad = r && motsOf(c).length ? 2.4 : q.now || r && (r.vrm || r.mm || r.gb) ? 1.6 : 1;
  return [Object.assign({ node: q.root, mat: it.mat, op: op, box: [s[0] * pad, s[1] * pad, -s[2] / 2 * pad, s[2] / 2 * pad] }, o.lit)];
}
