// @ts-nocheck
/* ================================================================
   3D モデル（GLB・glTF・VRM・OBJ・STL）の読み込み。素材のファイルは元のまま持つので、クラウド・共有・同時編集は、ほかの素材と同じに動く。
   素材の種類は「画像」のままで、m.glb に大きさと動きの一覧を入れる（core/model3.ts）
   ================================================================ */
import { P, uid } from './project';
import { S } from './state';
import { hm } from './util';
import { IDB, changed, mark, saveP } from './store';
import { toast } from './menus';
import { HOST, ensureProject, mediaUrl } from './desktop';
import { freeTrack, placeMedia } from './editOps';
import { nextCode } from './importWeb';
import { draw } from './render';
import { threeReady } from './three/load';
import { parseModel, remember } from './three/model';
import { render3 } from './three/render';
import { BASE_H, camDist } from '../core/scene3';
import { TRI_WARN, isModelFile } from '../core/model3';

var LIC = [];
export function isGlb(m) { return !!(m && m.glb); }
export function triText(n) { return n >= 10000 ? (Math.round(n / 1000) / 10) + ' 万' : String(n); }

/* 一覧に出す絵：少し斜め上から見たところ */
function picOf(L, r) {
  var g = r.meta, root = new L.Group(), inn = new L.Group(), k = 640 / Math.max(g.x, g.y, g.z, 1e-9), a = r.root.parent; root.add(inn); inn.add(r.root); inn.rotation.set(Math.PI + 0.32, -0.6, 0); inn.scale.setScalar(k);
  r.root.traverse(function (o) { if (o.isMesh) o.userData.part = 1; });
  try { var cv = render3(L, [{ node: root, mat: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], op: 1 }], { pos: [0, 0, -camDist(16 / 9)], at: [0, 0, 0], roll: 0, fov: 2 * Math.atan(BASE_H / 2 / camDist(16 / 9)) * 180 / Math.PI }, 480, 270); if (!cv) return null;
    var o = document.createElement('canvas'); o.width = 240; o.height = 135; var x = o.getContext('2d'); x.fillStyle = '#3a3d42'; x.fillRect(0, 0, 240, 135); x.drawImage(cv, 0, 0, 240, 135); return o.toDataURL('image/jpeg', 0.8);
  } finally { inn.remove(r.root); if (a) a.add(r.root); r.root.traverse(function (q) { if (q.isMesh) delete q.userData.part; }); }
}
/* buf から素材を作る。file：ブラウザ版のファイル、path：デスクトップ版の場所 */
function make(L, buf, name, file, path) {
  return parseModel(L, buf, name).then(function (r) {
    var g = r.meta, m = { id: uid('m'), n: name.replace(/\.[^.]+$/, ''), k: '画像', d: 0, c: nextCode('画像'), r: 'wn', sr: '—', f: name, size: buf.byteLength, res: '3D・三角形 ' + triText(g.tri), px: -1, ho: '—', src: '読み込んだファイル', pm: '未入力', ex: '—', line: '—', rate: '未確認', file: 1,
      col: ['#3a3d42', '#2a2d31'], thumb: picOf(L, r), added: hm(), glb: g };
    var au = g.vrm && g.vrm.lic.filter(function (x) { return x[0] === '作者'; })[0]; if (au) m.ho = au[1];
    if (path) { m.path = path; m.pl = 1; m.np = 0; m.url = mediaUrl(m); } else { m.url = URL.createObjectURL(file); IDB.put('files', m.id, file); }
    remember(m.id, r);
    if (g.vrm && g.vrm.lic.some(function (x) { return x[2]; })) LIC.push(m.n);
    if (g.tri > TRI_WARN) toast('「' + m.n + '」は三角形が ' + triText(g.tri) + ' 個あります。プレビューや書き出しに時間がかかることがあります');
    return m;
  });
}
function run(list, read, each, done) {
  toast(list.length > 1 ? list.length + ' 件の 3D モデルを読み込んでいます' : '3D モデルを読み込んでいます');
  var added = [];
  threeReady().then(function (L) {
    return list.reduce(function (pr, x) {
      return pr.then(function () { return read(x); }).then(function (q) { return make(L, q.buf, q.name, q.file, q.path); }).then(function (m) { if (each) each(m); P.media.push(m); added.push(m); },
        function (e) { toast('「' + nameOf(x) + '」を読み込めませんでした：' + (e && e.message || e)); });
    }, Promise.resolve());
  }).then(function () {
    if (added.length) { S.media = added[0].id; S.bin = 'all'; if (!added.some(function (m) { return m.glb.tri > TRI_WARN; })) toast(added.length + ' 件の 3D モデルを読み込みました'); saveP(); }
    draw(); if (done) done(added);
    /* 使い方に条件があるときは、読み込みの知らせの代わりに出す */
    if (LIC.length) { toast('「' + LIC[0] + '」' + (LIC.length > 1 ? 'など ' + LIC.length + ' 件' : '') + 'の利用条件を、素材の詳細で確認してください'); LIC = []; }
  }, function (e) { toast(String(e && e.message || e)); });
}
function nameOf(x) { return (typeof x === 'string' ? x : x.name).split(/[\\/]/).pop(); }
/** ブラウザ版：3D モデルを分けて読み、残りのファイルを返す */
export function modelFiles(files, each, done) {
  var L = files.filter(function (f) { return isModelFile(f.name); }); if (!L.length) return files;
  run(L, function (f) { return f.arrayBuffer().then(function (b) { return { buf: b, name: f.name, file: f }; }); }, each, done);
  return files.filter(function (f) { return !isModelFile(f.name); });
}
/** デスクトップ版：パスから */
export function modelPaths(paths, each, done) {
  var L = paths.filter(isModelFile); if (!L.length || !HOST) return paths;
  var have = L.filter(function (p) { return P.media.some(function (m) { return m.path === p; }); }), go = L.filter(function (p) { return have.indexOf(p) < 0; });
  if (!go.length) { S.media = P.media.filter(function (m) { return m.path === have[0]; })[0].id; draw(); toast('すでに読み込んである素材です'); }
  else ensureProject().then(function () { run(go, function (p) { return fetch(HOST.media.url(p)).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); }).then(function (b) { return { buf: b, name: nameOf(p), path: p }; }); }, each, done); }).catch(function (e) { toast(String(e)); });
  return paths.filter(function (p) { return !isModelFile(p); });
}
/** 素材のモデルを、時刻 t に置く */
export function placeModel(m, t, tid) {
  mark(); var tr = tid || freeTrack(null, [[t, t + 5]], []).id, made = placeMedia(m, tr, t, 0, 5, false) || [];
  S.sel = made.map(function (c) { return c.id; }); S.open.md3 = 1; changed(); toast('「' + m.n + '」を ' + tr + ' に追加しました'); return made;
}
/** 3D のタブの「読み込み」：選んだモデルを読み込んで、再生ヘッドの位置に置く */
export function pickModel() {
  var put = function (L) { var t = S.t.edit; (L || []).forEach(function (m) { if (m.glb) placeModel(m, t); }); };
  if (HOST) return HOST.media.pick(true).then(function (L) { L = (L || []).filter(isModelFile); if (L.length) modelPaths(L, null, put); else toast('GLB・glTF・VRM・OBJ・STL のファイルを選んでください'); });
  var i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.glb,.gltf,.vrm,.obj,.stl,model/gltf-binary,model/gltf+json,model/obj,model/stl'; i.onchange = function () { if (i.files && i.files.length) { var bad = modelFiles([].slice.call(i.files), null, put); if (bad.length) toast('GLB・glTF・VRM・OBJ・STL のファイルを選んでください'); } }; i.click();
}
