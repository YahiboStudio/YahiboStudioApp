// @ts-nocheck
/* ================================================================
   MMD のモデル（PMX・PMD）。読み込みと骨の計算（IK・付与）は @moeru/three-mmd、揺れは剛体の情報から作った「揺れる骨」で計算する。
   計算役は素材ごとに 1 体だけで、クリップごとの写しへ移す（VRM と同じ。揺れの刻みと控えは vrm.ts の sway を使う）
   ================================================================ */
import { I, add, axisQ, between, boneOf, hipsOf, isFinger, legsFree, parentIn, poseKeys, qi, qm, rot, sub } from '../../core/pose3';
import { blinkAt, exKey, vr, vrNum } from '../../core/vrm3';
import { blinkOf, decodeJa, finder, isMmdFile, isReadme, limitsOf, morphList, baseOf, zipFiles } from '../../core/mmd3';
import { exWeights, offOf, parentsOf, rolesOf } from '../../core/modelEdit';
import { applyToPmx, toonBmp, writePmx } from '../../core/pmxOut';
import { worldMat } from '../../core/scene3';
import { C } from '../project';
import { inflateRaw } from '../scriptLink';
import { addExtras, chainsOf, restExtras, setOut, sway, swayEdits } from './vrm';
import { prepCols } from './hits';
import { mmdName } from '../../core/motion';
import { withLip } from './lip';
import { blinks, faceOf, withMot } from './mots';

var WHITE = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';
/** ZIP の中の 1 つのファイルを取り出す */
export function unpack(e) {
  if (e.enc) return Promise.reject(new Error('パスワード付きの ZIP です。展開してから、フォルダーごと読み込んでください'));
  if (e.method === 0) return Promise.resolve(e.data); if (e.method === 8) return inflateRaw(e.data);
  return Promise.reject(new Error('この圧縮形式の ZIP には対応していません。展開してから、フォルダーごと読み込んでください'));
}
/** ZIP の中の PMX・PMD の名前 */
export function mmdIn(buf) { return zipFiles(new Uint8Array(buf)).map(function (x) { return x.p; }).filter(isMmdFile); }

/* PMX・PMD の中身だけを読む */
function read(L, bytes, man) {
  var u = URL.createObjectURL(new Blob([bytes])), ld = new L.MMDLoader(man), build = ld.assembleMMD; ld.assembleMMD = function (p) { return { p: p, build: function () { return build.call(ld, p, 'mmd:/'); } }; };
  return ld.loadAsync(u).then(function (r) { URL.revokeObjectURL(u); return r; }, function (e) { URL.revokeObjectURL(u); throw new Error('PMX・PMD の内容を読み込めませんでした' + (e && e.message ? '：' + e.message : '')); });
}
/** モデルが使う画像の名前（1 つだけ選んだ PMX を、画像といっしょにまとめるとき） */
export function mmdRefs(L, bytes) { return read(L, bytes, new L.LoadingManager()).then(function (r) { return r.p.textures.slice(); }); }

/** 編集した結果の PMX と、いっしょに入れるファイル：{ name, list: [{ p, b }] }。ch：揺れるボーン → 束、pics：差し替えた画像 { 素材の id: { n 名前, b } } */
export function editedPmx(L, buf, m, ch, pics) {
  var files = zipFiles(new Uint8Array(buf)), pick = m.glb.vrm.f, mf = files.filter(function (f) { return f.p === pick; })[0] || files.filter(function (f) { return isMmdFile(f.p); })[0]; if (!mf) return Promise.reject(new Error('ZIP の中に PMX・PMD が見つかりません'));
  var dir = mf.p.slice(0, mf.p.lastIndexOf('/') + 1), base = baseOf(mf.p).replace(/\.[^.]+$/, '') + '_編集', add = {}, man = function () { return new L.LoadingManager(); };
  var free = function (n) { var s = n, i = 2; while (files.some(function (f) { return f.p.toLowerCase() === (dir + s).toLowerCase(); })) s = n.replace(/(\.[^.]+)$/, '_' + i++ + '$1'); return s; };
  return unpack(mf.e).then(function (b) { return read(L, b, man()); }).then(function (r) {
    var p = r.p, bo = editBones(p, m);
    applyToPmx(p, m, { hum: bo.hum, now: bo.now, std: NAMES(), ch: ch, H: m.glb.y, pic: function (id) { var q = pics[id]; if (!q) return ''; if (!q.f) { q.f = free(q.n); add[q.f] = q.b; } return q.f; }, toon: function (k) { var n = free('toon_edit_' + k + '.bmp'); add[n] = toonBmp(k); return n; } });
    var out = writePmx(p), n = [p.vertices, p.indices, p.materials, p.bones, p.morphs, p.rigidBodies, p.joints].map(function (x) { return x.length; }).join();
    /* 書いたものを読み直して、数が合うことを確かめてから渡す */
    return read(L, out, man()).then(function (x) { var q = x.p; if ([q.vertices, q.indices, q.materials, q.bones, q.morphs, q.rigidBodies, q.joints].map(function (y) { return y.length; }).join() !== n) throw new Error('書き出した PMX を読み直した結果が、もとと合いませんでした');
      var list = [{ p: dir + free(base + '.pmx'), b: out }].concat(Object.keys(add).map(function (k) { return { p: dir + k, b: add[k] }; })), seq = Promise.resolve();
      files.forEach(function (f) { if (!isMmdFile(f.p)) seq = seq.then(function () { return unpack(f.e); }).then(function (b) { list.push({ p: f.p, b: b }); }); });
      return seq.then(function () { return { name: base, list: list }; });
    });
  });
}

/* ---------- 質感 ---------- */
/* SDEF（関節がやせない曲げ方）の計算を、ほかの質感にも付ける。トゥーンの質感が持つ書き換えを、頂点の側だけ借りる */
var SEAM = '#include <common>\n#include <map_fragment>\n#include <lights_phong_pars_fragment>\n#include <lights_phong_fragment>\nvec3 totalEmissiveRadiance = emissive;\nvec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;\n#include <lights_fragment_maps>\n#include <envmap_fragment>';
function sdefV(toon, vs) { var s = { uniforms: {}, vertexShader: vs, fragmentShader: SEAM }; toon.onBeforeCompile(s, null); return s.vertexShader; }
/** 輪郭線の質感（面を裏返し、少しふくらませて描く） */
export function lineMat(L, d) {
  var m = new L.MeshBasicMaterial({ color: new L.Color().setRGB(d.c[0], d.c[1], d.c[2], L.SRGBColorSpace), opacity: d.a, transparent: d.a < 0.995, side: L.BackSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
  m.isOutline = true; m.mline = d; m.lineW = { value: d.w }; m.visible = d.a > 0; m.defines = { MMD_USE_SDEF: d.sdef };
  m.onBeforeCompile = function (s) { s.uniforms.lineW = m.lineW; s.vertexShader = sdefV(d.toon, s.vertexShader).replace('#include <common>', '#include <common>\nuniform float lineW;attribute float lineE;').replace('#include <morphtarget_vertex>', '#include <morphtarget_vertex>\ntransformed+=normal*(lineW*lineE);'); };
  m.customProgramCacheKey = function () { return 'mmdline'; }; return m;
}
/** 材質の番号を描く質感（モデルの編集で、選ぶときに使う）。透けている所は選ばない */
export function idMat(L, m) {
  var a = m.isMMDToonMaterial ? preMat(L, m) : new L.MeshBasicMaterial(), v = m.isMMDToonMaterial ? a.onBeforeCompile : null; a.colorWrite = true; a.transparent = false;
  a.onBeforeCompile = function (s) { if (v) v.call(a, s); s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n diffuseColor.a*=texture2D(map,vMapUv).a;\n#endif'); }; a.customProgramCacheKey = function () { return 'mdlid' + (v ? 'm' : ''); }; return a;
}
/** 奥行きだけを描く質感（薄くしたとき） */
export function preMat(L, m) { var a = new L.MeshBasicMaterial({ colorWrite: false, transparent: true, side: m.side }); a.defines = { MMD_USE_SDEF: m.defines.MMD_USE_SDEF }; a.onBeforeCompile = function (s) { s.vertexShader = sdefV(m, s.vertexShader); }; a.customProgramCacheKey = function () { return 'mmdpre'; }; return a; }

/* ---------- 読み込み ---------- */
/** ZIP から、{ scene, animations, vx, mm, fin } を作る。pick：ZIP の中のモデルの名前（なければ最初のもの） */
export function parseMmd(L, buf, pick, md) {
  var files = zipFiles(new Uint8Array(buf)), mf = files.filter(function (f) { return f.p === pick; })[0] || files.filter(function (f) { return isMmdFile(f.p); })[0];
  if (!mf) throw new Error('ZIP の中に PMX・PMD が見つかりません');
  var find = finder(files, mf.p), urls = {}, miss = [], man = new L.LoadingManager(), txt = [];
  man.setURLModifier(function (u) { return u.indexOf('mmd:/') === 0 ? urls[decodeURI2(u.slice(5))] || WHITE : u; });
  var free = function () { Object.keys(urls).forEach(function (k) { URL.revokeObjectURL(urls[k]); }); };
  return unpack(mf.e).then(function (b) { return read(L, b, man); }).then(function (r) {
    var p = r.p, seq = Promise.resolve(), ok = {};
    tones(p); var bo = editBones(p, md);
    /* 使っている画像だけを取り出す。見つからない画像は、使わないことにする（白く塗りつぶされたり、光ったりしないように） */
    var used = {}; p.materials.forEach(function (m) { [m.textureIndex, m.sphereTextureMode ? m.sphereTextureIndex : -1, m.isSharedToonTexture ? -1 : m.toonTextureIndex].forEach(function (i) { if (i >= 0) used[i] = 1; }); });
    p.textures.forEach(function (t, i) {
      if (!used[i] || !t) return; var f = find(t); if (!f) { miss.push(baseOf(t)); return; }
      var k = i + (/\.tga$/i.test(f.p) ? '.tga' : '.img'); seq = seq.then(function () { return unpack(f.e); }).then(function (b) { urls[k] = URL.createObjectURL(new Blob([b])); ok[i] = 1; p.textures[i] = k; });
    });
    files.filter(function (f) { return isReadme(f.p) && /\.(txt|md)$|(^|\/)[^.]+$/i.test(f.p) && f.e.data.length < 400000; }).sort(function (a, b) { return a.p.length - b.p.length; }).slice(0, 3).forEach(function (f) { seq = seq.then(function () { return unpack(f.e); }).then(function (b) { var t = decodeJa(b).replace(/\r\n?/g, '\n').trim(); if (t) txt.push({ n: baseOf(f.p), t: t.slice(0, 6000) + (t.length > 6000 ? '…' : '') }); }); });
    return seq.then(function () {
      p.materials.forEach(function (m) { if (!ok[m.textureIndex]) m.textureIndex = -1; if (!ok[m.sphereTextureIndex]) m.sphereTextureIndex = -1; if (!m.isSharedToonTexture && m.toonTextureIndex >= 0 && !ok[m.toonTextureIndex]) m.toonTextureIndex = -1; });
      /* 画像を全部読み終えるのを待つ（モデル本体の読み込みも同じ係が数えるので、ここから待ち始める） */
      var d, wait = new Promise(function (ok) { man.itemStart('mmd'); man.onLoad = ok; d = r.build(); man.itemEnd('mmd'); });
      return wait.then(function () { free(); return finish(L, d, p, mf.p, miss, txt, bo); });
    });
  }).catch(function (e) { free(); throw e; });
}
/* MMD の見た目は「環境色＋拡散色×0.6」。1 つの色にまとめて、置いたライトの明るさがそのまま効くようにする */
function tones(p) {
  var mix = function (m, max) { for (var i = 0; i < 3; i++) { var v = m.diffuse[i] * 0.6 + m.ambient[i]; m.diffuse[i] = max ? Math.min(1, Math.max(0, v)) : v; m.ambient[i] = 0; } };
  p.materials.forEach(function (m) { m.diffuse = Array.from(m.diffuse); m.ambient = Array.from(m.ambient); mix(m, 1); });
  p.morphs.forEach(function (m) { if (m.type === 8) m.elements.forEach(function (e) { e.diffuse = Array.from(e.diffuse); e.ambient = Array.from(e.ambient); if (e.type === 1) mix(e, 0); }); });
}
/* ボーンの変更（位置・親・人型の対応）を、組み立てる前に当てる。返す値：もとの一覧と、もとの対応 */
function editBones(p, m) {
  var B = p.bones.map(function (b) { return { n: b.name, p: b.parentBoneIndex >= 0 && b.parentBoneIndex < p.bones.length ? b.parentBoneIndex : -1, at: Array.from(b.position) }; }), bi = {}; B.forEach(function (b, i) { var n = b.n.normalize('NFKC'); if (bi[n] == null) bi[n] = i; });
  var hum = {}; Object.keys(NAMES()).forEach(function (r) { var i = bi[NAMES()[r]]; if (i != null) hum[r] = i; }); if (!m || !m.glb) return { list: B, hum: hum, now: hum };
  parentsOf(m, B).forEach(function (q, i) { p.bones[i].parentBoneIndex = q; var o = offOf(m, i, m.glb.y); if (o) p.bones[i].position = [B[i].at[0] + o[0], B[i].at[1] + o[1], B[i].at[2] + o[2]]; });
  return { list: B, hum: hum, now: rolesOf(m, hum, B.length) };
}
function decodeURI2(s) { return s.replace(/^\/+/, ''); }

function finish(L, d, p, name, miss, txt, bo) {
  var mesh = d.mesh, g = mesh.geometry, mats = mesh.material, T = { g: 0, v: 1, b: 2, u: 3, m: 8, f: 9 };
  /* 開けなかった画像（壊れている・対応していない形式） */
  var bad = function (t) { return t && !(t.image && (t.image.width || t.image.data)); };
  mats.forEach(function (m, i) { if (bad(m.map)) { miss.push('材質「' + p.materials[i].name + '」の画像'); m.map = null; } if (bad(m.sphereMap)) { m.sphereMap = null; m.sphereBlendMode = null; m.defines.MMD_SPHERE_BLEND_MODE = 0; } m.blending = L.NormalBlending; m.needsUpdate = true; });
  /* モーフ：頂点を動かすものだけを形に残す（全部を残すと、何倍ものメモリーを使う） */
  var ms = p.morphs, W = new Array(ms.length).fill(0), kid = function (i, t) { var m = ms[i]; return m.type === t || (m.type === T.g || t !== T.v && m.type === T.f) && Array.from(m.indices).some(function (j) { return ms[j] && ms[j].type === t; }); }, sub = [];
  ms.forEach(function (m, i) { if (kid(i, T.v)) sub.push(i); });
  if (g.morphAttributes.position) { var all = g.morphAttributes.position; if (sub.length) g.morphAttributes.position = sub.map(function (i) { return all[i]; }); else delete g.morphAttributes.position; }
  mesh.morphTargetInfluences = sub.map(function () { return 0; }); mesh.morphTargetDictionary = {};
  d.materialMorphs.mesh = { material: mats, morphTargetInfluences: W };
  var by = function (t) { var r = []; ms.forEach(function (m, i) { if (m.type === t) r.push([i, 1, m]); else if (m.type === T.g) m.indices.forEach(function (j, n) { if (ms[j] && ms[j].type === t) r.push([i, m.ratios[n], ms[j]]); }); }); return r; }, bm = by(T.b);
  /* フリップ：強さに合わせて、中の表情を 1 つだけ選ぶ */
  var fl = []; ms.forEach(function (m, i) { if (m.type === T.f && m.indices.length) fl.push([i, Array.from(m.indices), Array.from(m.ratios)]); }); var flip = function (i) { return ms[i].type === T.f && Array.from(ms[i].indices).some(function (j) { return ms[j] && ms[j].type !== T.f && kid(j, T.v); }); };
  var li = morphList(ms, function (i) { return kid(i, T.v) || kid(i, T.b) || kid(i, T.m) || kid(i, T.u) || flip(i); }), at = {}; li.ex.forEach(function (n) { at[n] = ms.findIndex(function (m) { return m.name === n; }); });

  /* 骨 */
  var B = mesh.skeleton.bones, bi = {}; p.bones.forEach(function (b, i) { var n = b.name.normalize('NFKC'); if (bi[n] == null) bi[n] = i; });
  Object.keys(NAMES()).forEach(function (r) { if (bo.now[r] !== bo.hum[r]) { if (bo.now[r] == null) delete bi[NAMES()[r]]; else bi[NAMES()[r]] = bo.now[r]; } });
  B.forEach(function (b, i) { b.matrixAutoUpdate = true; b.userData.mbi = i; });
  var bone = function (n) { return bi[n] == null ? null : B[bi[n]]; }, eyes = bone('両目') ? [bone('両目')] : [bone('左目'), bone('右目')].filter(Boolean);
  var mm = { d: d, mesh: mesh, W: W, sub: sub, at: at, bm: bm, um: by(T.u), fl: fl, B: B, rest: B.map(function (b) { return b.position.clone(); }), eyes: eyes, head: bone('頭'), arm: [], key: null, phys: null, nm: p.bones.map(function (b) { return mmdName(b.name); }) };
  mesh.updateMatrixWorld(true);
  /* 自然に立つ：上腕を、下へ 68°まで下ろす */
  [['左', 1], ['右', -1]].forEach(function (s) { var a = bone(s[0] + '腕'), e = bone(s[0] + 'ひじ'); if (!a || !e) return; var u = a.getWorldPosition(new L.Vector3()), v = e.getWorldPosition(new L.Vector3()).sub(u), now = Math.atan2(v.y, v.x * s[1]), z = -68 * Math.PI / 180 - now; if (v.length() > 1e-6 && z < 0 && z > -1.9) mm.arm.push([a, z * s[1]]); });
  if (p.rigidBodies.some(function (b) { return b.physicsMode !== 0 && b.boneIndex >= 0; })) {
    var h = L.MMDSpringBonePhysics(d).createHelper(), jo = h.jointHelpers.map(function (x) { return x.springBone; });
    h.jointHelpers.concat(h.colliderHelpers).forEach(function (x) { if (x.dispose) x.dispose(); });
    if (jo.length) { var sm = new L.VRMSpringBoneManager(); jo.forEach(function (j) { sm.addJoint(j); }); mm.phys = sm; d.physics = { affectsIK: true, update: function () {} }; }
  }
  /* 体の当たり：もとの剛体の番号と結びつける（骨ごとに、剛体の並びの順で付いている） */
  var cols = null; if (mm.phys) { var cn = {}, use = new Set(mm.phys.colliders), cl = []; p.rigidBodies.forEach(function (b, i) { if (b.physicsMode !== 0 || b.boneIndex < 0 || b.boneIndex >= B.length || b.collisionMask === 0) return; var n = cn[b.boneIndex] = (cn[b.boneIndex] || 0) + 1, o = B[b.boneIndex].children.filter(function (y) { return y.shape && y.colliderMatrix; })[n - 1]; if (o && use.has(o)) cl.push([i, o]); }); cols = prepCols(L, mesh, cl); }
  mm.rig = rigMmd(L, mm, bi, p); if (mm.rig && mm.phys) addExtras(L, mm.rig, Array.from(mm.phys.joints), Object.keys(mm.rig.no).map(function (n) { return [B[mm.rig.no[n]], n]; }), function (b) { return p.bones[b.userData.mbi].name; });
  put(mm, {}); d.afterPhysics(); mesh.updateMatrixWorld(true);

  /* 輪郭線（材質ごとの色と太さ、頂点ごとの倍率） */
  var line = p.materials.map(function (m, i) { var o = mats[i].userData.outlineParameters; return lineMat(L, { c: o.color, a: o.visible ? o.alpha : 0, w: o.thickness * 300 * 0.032, sdef: mats[i].defines.MMD_USE_SDEF, toon: mats[i] }); }), scene = new L.Group(); scene.add(mesh);
  g.setAttribute('lineE', new L.BufferAttribute(Float32Array.from(p.vertices, function (v) { return v.edgeScale == null ? 1 : v.edgeScale; }), 1));
  var fin = function () { var o = new L.SkinnedMesh(g, line); o.name = 'line'; o.morphTargetInfluences = mesh.morphTargetInfluences; o.bind(mesh.skeleton, mesh.bindMatrix); o.frustumCulled = false; scene.add(o); };

  var note = [p.header.comment || p.header.englishComment || ''].join('').replace(/\r\n?/g, '\n').trim(); if (note) txt.push({ n: 'モデルの説明', t: note.slice(0, 3000) });
  var lim = limitsOf(txt.map(function (x) { return x.t; }).join('。\n')), lic = [['モデル名', String(p.header.modelName || baseOf(name)).slice(0, 200)]]; if (lim.length) lic.push(['制限の記載', lim.join('、'), 1]);
  var v = /\.pmd$/i.test(name) ? 'pmd' : 'pmx', bl = blinkOf(li.ex);
  /* 使い終わった大きな表を手放す */
  p.vertices = []; p.indices = []; ms.forEach(function (m) { if (m.type === T.v) { m.positions = null; m.indices = []; } });
  return { scene: scene, animations: [], fin: fin, cols: cols, mm: mm, bones: bo, rig: mm.rig, vx: Object.assign({ v: v, f: name, ex: li.ex, eg: li.eg, look: eyes.length ? 1 : 0, sp: mm.phys ? mm.phys.joints.size : 0, lic: lic, tx: txt }, bl ? { bl: bl } : {}, miss.length ? { miss: miss.filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 20) } : {}) };
}

/* ---------- 姿勢 ---------- */
/* もとの形に戻してから、腕・ボーンのモーフ・視線を入れ、IK と付与を計算する（揺れる骨は、あとから入れる） */
var Q0, Q1;
/* 骨の名前（MMD → 人型）。指は 0・1・2 か 1・2・3 */
var MB = { spine: '上半身', chest: '上半身2', upperChest: '上半身3', neck: '首', head: '頭', lowerBody: '下半身' }, MS = { Shoulder: '肩', UpperArm: '腕', LowerArm: 'ひじ', Hand: '手首', UpperLeg: '足', LowerLeg: 'ひざ', Foot: '足首', Toes: 'つま先', ThumbMetacarpal: '親指0', ThumbProximal: '親指1', ThumbDistal: '親指2' };
[['Index', '人指'], ['Middle', '中指'], ['Ring', '薬指'], ['Little', '小指']].forEach(function (f) { ['Proximal', 'Intermediate', 'Distal'].forEach(function (p, i) { MS[f[0] + p] = f[1] + (i + 1); }); });
/* 人型の部位 → MMD のボーンの名前 */
var NM = null; function NAMES() { if (NM) return NM; NM = Object.assign({ hips: 'センター' }, MB); [['left', '左'], ['right', '右']].forEach(function (s) { Object.keys(MS).forEach(function (n) { NM[s[0] + n] = s[1] + MS[n]; }); }); return NM; }
/* 骨組み。MMD の腕は斜めに下がった形で作られているので、T ポーズにそろえる回転 z を持つ：もとの骨の回転 = 親の z の逆 × ポーズ × 自分の z */
function rigMmd(L, mm, bi, p) {
  var no = {}, at = {}, r = { H: 1, j: {}, z: {}, std: {}, raw: {}, no: no }, P = mm.B.map(function (b) { return b.getWorldPosition(new L.Vector3()).toArray(); });
  Object.keys(MB).forEach(function (n) { if (bi[MB[n]] != null) no[n] = bi[MB[n]]; }); [['left', '左'], ['right', '右']].forEach(function (s) { Object.keys(MS).forEach(function (n) { if (bi[s[1] + MS[n]] != null) no[s[0] + n] = bi[s[1] + MS[n]]; }); });
  var ct = bi['センター'], lg = [no.leftUpperLeg, no.rightUpperLeg]; if (ct == null || lg[0] == null || lg[1] == null) return null;
  /* 腰は、足の付け根のまん中。回すのは「センター」なので、ずれる分は位置で合わせる */
  no.hips = ct; r.ix = no; r.pv = sub(add(P[lg[0]], sub(P[lg[1]], P[lg[0]]), 0.5), P[ct]); Object.keys(no).forEach(function (n) { at[n] = P[no[n]]; }); at.hips = add(P[ct], r.pv); r.H = Math.max(1e-3, at.hips[1]);
  [['left', 1], ['right', -1]].forEach(function (s) { var A = at[s[0] + 'UpperArm'], M = at[s[0] + 'LowerArm'], E = at[s[0] + 'Hand'], X = [s[1], 0, 0]; if (!A || !M) return; r.z[s[0] + 'UpperArm'] = between(sub(M, A), X); var f = E ? between(sub(E, M), X) : r.z[s[0] + 'UpperArm']; Object.keys(no).forEach(function (n) { if (n.indexOf(s[0]) === 0 && (/LowerArm|Hand/.test(n) || isFinger(n))) r.z[n] = f; }); });
  var has = function (x) { return !!at[x]; }, un = {}; Object.keys(at).forEach(function (n) { var q = parentIn(has, n), o = q ? sub(at[n], at[q]) : at[n]; r.j[n] = { par: q, off: q && r.z[q] ? rot(r.z[q], o) : o }; });
  mm.arm.forEach(function (a) { un[mm.B.indexOf(a[0])] = axisQ([0, 0, 1], a[1]); });
  Object.keys(at).forEach(function (n) { r.raw[n] = toCan(r, n, I); r.std[n] = toCan(r, n, un[no[n]] || I); });
  mm.ik = p.bones.map(function (b, i) { return b.ik && /(足|つま先)IK/.test(b.name.normalize('NFKC')) ? i : -1; }).filter(function (i) { return i >= 0; }); return r;
}
function zOf(r, n) { return r.z[n] || I; }
function toCan(r, n, q) { return qm(qm(zOf(r, r.j[n].par), q), qi(zOf(r, n))); }
/* VMD の値を、そのままボーンに入れる。手で付けたポーズがある腕では、捩りなどの補助のボーンは使わない */
function rawIn(mm, c, w) {
  if (!mm.nx) { mm.nx = {}; mm.nm.forEach(function (n, i) { if (mm.nx[n] == null) mm.nx[n] = i; }); }
  Object.keys(w.b).forEach(function (n) { var i = mm.nx[n], b = i != null && mm.B[i]; if (!b) return; var s = n[0] === '左' ? 'left' : n[0] === '右' ? 'right' : ''; if (s && (/^.(肩C|腕捩)/.test(n) && c['bq_' + s + 'UpperArm'] || /^.手捩/.test(n) && c['bq_' + s + 'LowerArm'] || /^.肩P/.test(n) && c['bq_' + s + 'Shoulder'])) return; var v = w.b[n]; b.quaternion.fromArray(v.q); b.position.x += v.p[0]; b.position.y += v.p[1]; b.position.z += v.p[2]; });
}
function posed(mm, c) {
  var r = mm.rig, w = c._raw; if (w) rawIn(mm, c, w); if (!r) return; var free = legsFree(c); mm.ik.forEach(function (i) { var on = !free && (!w || w.ik(mm.nm[i])); if (mm.d.ikSolver.isEnabled(i) !== on) mm.d.ikSolver.setEnabled(i, on); });
  poseKeys(c).forEach(function (k) { var n = k.slice(3), b = r.j[n] && k !== 'bp_hips' && mm.B[r.no[n]]; if (b) b.quaternion.fromArray(qm(qm(qi(zOf(r, r.j[n].par)), boneOf(c, r, n)), zOf(r, n))); });
  if (c.bq_hips || c.bp_hips) { var o = mm.B[r.no.hips], h = hipsOf(c), m = sub(r.pv, rot(boneOf(c, r, 'hips'), r.pv)); o.position.x += h[0] * r.H + m[0]; o.position.y += h[1] * r.H + m[1]; o.position.z += h[2] * r.H + m[2]; }
}
function put(mm, c, look) {
  var raw = vr(c, 'vrP') === 't';
  var d = mm.d; d.beforeUpdate(); mm.B.forEach(function (b, i) { b.position.copy(mm.rest[i]); b.quaternion.set(0, 0, 0, 1); });
  if (!raw && !(c._raw && c._raw.b['左腕'])) mm.arm.forEach(function (a) { a[0].rotation.z = a[1]; });
  posed(mm, c);
  if (!Q0) { Q0 = mm.B[0].quaternion.clone(); Q1 = Q0.clone(); }
  if (look !== undefined) mm.bm.forEach(function (x) { var w = mm.W[x[0]] * x[1]; if (!w) return; var m = x[2]; m.indices.forEach(function (b, n) { var o = mm.B[b]; if (!o) return; o.position.x += m.positions[n * 3] * w; o.position.y += m.positions[n * 3 + 1] * w; o.position.z -= m.positions[n * 3 + 2] * w; Q1.set(-m.rotations[n * 4], -m.rotations[n * 4 + 1], m.rotations[n * 4 + 2], m.rotations[n * 4 + 3]); o.quaternion.multiply(Q0.identity().slerp(Q1, w)); }); });
  if (look) mm.eyes.forEach(function (e) { e.rotation.set(look[0], look[1], 0, 'YXZ'); });
  d.beforePhysics();
}
function master(L, r) {
  if (r.ms) return r.ms; var mm = r.mm, out = new L.Group(), sm = mm.phys, all = [], J = sm ? Array.from(sm.joints) : [], hit = new Set();
  out.matrixAutoUpdate = false; out.add(r.root); r.root.traverse(function (o) { all.push(o); });
  if (sm) sm.colliders.forEach(function (o) { for (; o && o !== out; o = o.parent) hit.add(o); });
  /* wk：風の強さの倍率（1 は約 8 cm）、k2：硬さを 100% より上げたときに足す分 */
  return (r.ms = { L: L, cols: r.cols, v: { springBoneManager: sm }, out: out, J: J, all: all, hit: all.filter(function (o) { return hit.has(o); }), set: J.map(function (j) { var s = j.settings; return { k: s.stiffness, g: s.gravityDir.clone().multiplyScalar(s.gravityPower), d: s.dragForce, r: s.hitRadius }; }), ch: chainsOf(J), sim: {}, wk: 1.63, k2: 1.63, q: new L.Vector3(), M: new L.Matrix4(), t: new L.Quaternion() });
}
var VEC = ['textureMultiplicativeColor', 'textureAdditiveColor', 'sphereTextureMultiplicativeColor', 'sphereTextureAdditiveColor', 'toonTextureMultiplicativeColor', 'toonTextureAdditiveColor'];
/* 絵の位置（UV）を動かす表情。形はクリップの写しどうしで共有しているので、使う写しにだけ、自分の UV を持たせる */
function uvs(L, q, mm, W) {
  var on = mm.um.filter(function (x) { return W[x[0]]; }), key = on.map(function (x) { return x[0] + ':' + (W[x[0]] * x[1]).toFixed(4); }).join(); if ((q.uvk || '') === key) return; q.uvk = key;
  if (!q.uvg) { var g = mm.mesh.geometry, n = q.uvg = new L.BufferGeometry(); n.index = g.index; Object.assign(n.attributes, g.attributes); n.attributes.uv = new L.BufferAttribute(g.attributes.uv.array.slice(), 2); Object.assign(n.morphAttributes, g.morphAttributes); n.morphTargetsRelative = g.morphTargetsRelative; g.groups.forEach(function (x) { n.addGroup(x.start, x.count, x.materialIndex); }); n.boundingBox = g.boundingBox; n.boundingSphere = g.boundingSphere;
    q.list.forEach(function (y) { if (y.o.geometry === g) y.o.geometry = n; if (y.pre && y.pre.geometry === g) y.pre.geometry = n; }); }
  var a = q.uvg.attributes.uv, o = mm.mesh.geometry.attributes.uv.array; a.array.set(o); on.forEach(function (x) { var w = W[x[0]] * x[1], m = x[2]; m.indices.forEach(function (v, i) { a.array[v * 2] += m.offsets[i * 4] * w; a.array[v * 2 + 1] += m.offsets[i * 4 + 1] * w; }); }); a.needsUpdate = true;
}
/** driveVrm と同じ役目（MMD のモデル用） */
export function driveMmd(L, q, r, c0, c, T, o) {
  var ms = master(L, r), mm = r.mm, cm = withMot(c, T, mm.rig, o.redraw, 1), W = mm.W, s = T - (c0.start || 0) + (c0.in || 0), x = r.vx, sv = null;
  W.fill(0); swayEdits(ms, o.md);
  if (ms.J.length && vr(c, 'vrS') !== 'off' && c0.id) { put(mm, cm); restExtras(ms, mm.rig, cm); sway(L, ms, c0, o.k, o.asp, T, o.exact, function (w, t) { var g = withMot(w, t, mm.rig, null, 1); put(mm, g); restExtras(ms, mm.rig, g); }); sv = ms.J.map(function (j) { return j.bone.quaternion.clone(); }); }
  /* 表情 */
  var mw = faceOf(cm, x.ex), V = exWeights(o.md, x.ex, withLip(c, T, x.ex, function (n) { return Math.max(+c[exKey(n)] || 0, (mw[n] || 0) * 100); })); Object.keys(V).forEach(function (n) { if (mm.at[n] != null) W[mm.at[n]] = V[n]; });
  if (x.bl && vr(c, 'vrB') !== 'off' && !blinks(cm)) W[mm.at[x.bl]] = Math.max(W[mm.at[x.bl]], blinkAt(String(c0.id || ''), s));
  mm.fl.forEach(function (f) { var w = W[f[0]]; W[f[0]] = 0; if (!(w > 0)) return; var j = Math.min(f[1].length, Math.ceil(w * f[1].length)) - 1; if (W[f[1][j]] != null) W[f[1][j]] += f[2][j]; });
  if (mm.um.length) uvs(L, q, mm, W);
  mm.sub.forEach(function (i, n) { mm.mesh.morphTargetInfluences[n] = W[i]; });
  /* 視線：目は少ししか動かないので、向きを控えめに移す */
  var l = vr(c, 'vrL'), look = null; if (mm.eyes.length) {
    var yaw = 0, up = 0; if (l === 'man') { yaw = vrNum(c, 'vrX', T); up = vrNum(c, 'vrY', T); }
    else if (l === 'cam' && o.cam) { setOut(L, ms, o.mat, o.k); ms.out.updateMatrixWorld(true); var e = mm.eyes[0].getWorldPosition(ms.q).clone(); if (mm.eyes[1]) e.add(mm.eyes[1].getWorldPosition(ms.q)).multiplyScalar(0.5);
      var v = ms.q.set(o.cam.pos[0] / o.k, -o.cam.pos[1] / o.k, -o.cam.pos[2] / o.k).sub(e).applyQuaternion((mm.head || mm.mesh).getWorldQuaternion(ms.t).invert()); yaw = Math.atan2(v.x, v.z) * 180 / Math.PI; up = Math.atan2(v.y, Math.hypot(v.x, v.z)) * 180 / Math.PI; }
    look = [-Math.max(-7.5, Math.min(7.5, up * 0.3)) * Math.PI / 180, Math.max(-12, Math.min(12, yaw * 0.35)) * Math.PI / 180];
  }
  /* 動きに目の向きが入っているときは、それを使う */
  if (l !== 'man' && l !== 'cam' && cm._raw && (cm._raw.b['両目'] || cm._raw.b['左目'])) look = null;
  put(mm, cm, look);
  if (sv) ms.J.forEach(function (j, i) { j.bone.quaternion.copy(sv[i]); });
  mm.d.afterPhysics();
  if (!q.pairs) { q.pairs = []; var i = 0; q.obj.traverse(function (y) { if (y.userData.pre) return; q.pairs.push([ms.all[i++], y]); y.matrixAutoUpdate = true; }); }
  q.pairs.forEach(function (y) { var a = y[0], b = y[1]; b.position.copy(a.position); b.quaternion.copy(a.quaternion); b.scale.copy(a.scale); if (a.morphTargetInfluences) for (var j = 0; j < a.morphTargetInfluences.length; j++) b.morphTargetInfluences[j] = a.morphTargetInfluences[j]; });
  /* モーフで変わる材質（色・不透明度・絵の濃さ）。不透明度 0 の材質は、線も含めて描かない */
  var src = mm.mesh.material;
  q.list.forEach(function (y) { y.own.forEach(function (m, j) { var a = src[j]; if (!a) return; if (m.mline) { m.visible = m.mline.a > 0 && a.opacity > 0.001; return; }
    m.visible = a.opacity > 0.001; m.color.copy(a.color); m.specular.copy(a.specular); m.ambient.copy(a.ambient); m.shininess = a.shininess; VEC.forEach(function (k) { m[k].copy(a[k]); });
    if (m.alphaTest !== a.alphaTest) { m.alphaTest = a.alphaTest; m.needsUpdate = true; } m.userData.o = a.opacity; m.userData.glass = a.transparent; }); });
}
