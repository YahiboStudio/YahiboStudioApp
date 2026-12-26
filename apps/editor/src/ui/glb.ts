// @ts-nocheck
/* ================================================================
   3D モデル（GLB・glTF・VRM・PMX・PMD・FBX・OBJ・STL）の読み込み。素材のファイルは元のまま持つので、クラウド・共有・同時編集は、ほかの素材と同じに動く。
   素材の種類は「画像」のままで、m.glb に大きさと動きの一覧を入れる（core/model3.ts）。
   MMD（PMX・PMD）は、モデル・画像・Readme をまとめた ZIP を 1 つの素材にする（core/mmd3.ts）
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
import { baseOf, finder, isMmdFile, isMmdPart, isReadme, isZipFile, packZip } from '../core/mmd3';
import { mmdIn, mmdRefs } from './three/mmd';
import { fbxIn, hasShape, isFbx, parseFbx } from './three/fbx';
import { fbxMot } from './motion';
import { h } from './util';

var LIC = [], MISS = [];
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
function make(L, buf, name, file, path, pick, many) {
  if (path && P.media.some(function (m) { return m.path === path && (!pick || m.glb && (m.glb.vrm && m.glb.vrm.f || m.glb.f) === pick); })) return Promise.reject(new Error('すでに読み込んである素材です'));
  /* 形が入っていない FBX は、動きのファイルとして使う */
  return (isFbx(name) ? parseFbx(L, buf, '').then(function (x) { return !hasShape(x) && x.animations.length; }) : Promise.resolve(false)).then(function (mot) { return mot ? fbxMot(L, buf, name, file, path) : model(L, buf, name, file, path, pick, many); });
}
function model(L, buf, name, file, path, pick, many) {
  return parseModel(L, buf, name, pick).then(function (r) {
    var g = r.meta, m = { id: uid('m'), n: (many ? baseOf(pick) : name).replace(/\.[^.]+$/, ''), k: '画像', d: 0, c: nextCode('画像'), r: 'wn', sr: '—', f: name, size: buf.byteLength, res: '3D・ポリゴン ' + triText(g.tri), px: -1, ho: '—', src: '読み込んだファイル', pm: '未入力', ex: '—', line: '—', rate: '未確認', file: 1,
      col: ['#3a3d42', '#2a2d31'], thumb: picOf(L, r), added: hm(), glb: g };
    var au = g.vrm && g.vrm.lic.filter(function (x) { return x[0] === '作者'; })[0]; if (au) m.ho = au[1];
    if (path) { m.path = path; m.pl = 1; m.np = 0; m.url = mediaUrl(m); } else { m.url = URL.createObjectURL(file); IDB.put('files', m.id, file); }
    remember(m.id, r);
    if (g.vrm && (g.vrm.tx || g.vrm.lic.some(function (x) { return x[2]; }))) LIC.push(m.n);
    if (g.vrm && g.vrm.miss) MISS.push([m.n, g.vrm.miss]); if (r.miss && r.miss.length) MISS.push([m.n, r.miss]);
    if (g.tri > TRI_WARN) toast('「' + m.n + '」はポリゴンが ' + triText(g.tri) + ' 個あります。プレビューや書き出しに時間がかかることがあります');
    return m;
  });
}
function run(list, read, each, done) {
  toast(list.length > 1 ? list.length + ' 件の 3D モデルを読み込んでいます' : '3D モデルを読み込んでいます');
  var added = [];
  threeReady().then(function (L) {
    return list.reduce(function (pr, x) {
      return pr.then(function () { return read(x, L); }).then(function (q) {
        if (!isZipFile(q.name)) return make(L, q.buf, q.name, q.file, q.path);
        var n = mmdIn(q.buf).concat(fbxIn(q.buf)); if (!n.length) throw new Error('ZIP の中に PMX・PMD・FBX が見つかりません');
        return choose(q.name, n).then(function (p) { return p && make(L, q.buf, q.name, q.file, q.path, p, n.length > 1); });
      }).then(function (m) { if (!m) return; if (each) each(m); P.media.push(m); added.push(m); },
        function (e) { toast('「' + nameOf(x) + '」を読み込めませんでした：' + (e && e.message || e)); });
    }, Promise.resolve());
  }).then(function () {
    if (added.length) { S.media = added[0].id; S.bin = 'all'; if (!added.some(function (m) { return m.glb && m.glb.tri > TRI_WARN; })) toast(added.length + ' 件の 3D モデルを読み込みました'); saveP(); }
    draw(); if (done) done(added);
    /* 使い方に条件があるときは、読み込みの知らせの代わりに出す */
    if (LIC.length) { toast('「' + LIC[0] + '」' + (LIC.length > 1 ? 'など ' + LIC.length + ' 件' : '') + 'の利用条件を、素材の詳細で確認してください'); LIC = []; }
    if (MISS.length) { toast('「' + MISS[0][0] + '」の画像 ' + MISS[0][1].length + ' 件が見つかりません：' + MISS[0][1].slice(0, 3).join('、')); MISS = []; }
    shareNote(null, added);
  }, function (e) { toast(String(e && e.message || e)); });
}
/* ZIP・フォルダーに、モデルがいくつも入っているとき：1 つ選ぶ（選ばなければ ''） */
function choose(name, list) {
  if (list.length === 1) return Promise.resolve(list[0]);
  return new Promise(function (ok) {
    var d = document.getElementById('dlg');
    d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT" style="width:480px;max-width:calc(100vw - 32px)"><h2 id="dlgT">モデルの選択</h2><p><span data-noi18n>「' + h(name) + '」</span>には、モデルが ' + list.length + ' 個入っています。読み込むモデルを選んでください。</p>' +
      '<div class="odl" style="max-height:300px;overflow:auto;margin-bottom:12px">' + list.map(function (p, i) { return '<button class="odr" style="width:100%;text-align:left" data-mmdp="' + i + '"><span class="odn" data-noi18n><b>' + h(baseOf(p)) + '</b>' + (/\//.test(p) ? '<span class="mu">' + h(p.slice(0, p.lastIndexOf('/'))) + '</span>' : '') + '</span></button>'; }).join('') + '</div>' +
      '<div class="row" style="gap:8px;justify-content:flex-end"><button class="b sec" data-mmdp="">キャンセル</button></div></div>';
    d.hidden = false; var b = d.querySelector('[data-mmdp]'); if (b) b.focus();
    var end = function (v) { d.hidden = true; d.removeEventListener('click', on); removeEventListener('keydown', key, true); ok(v === '' ? '' : list[+v]); };
    var on = function (e) { var x = e.target.closest && e.target.closest('[data-mmdp]'); if (x) { e.stopPropagation(); end(x.dataset.mmdp); } }, key = function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(''); } };
    d.addEventListener('click', on); addEventListener('keydown', key, true);
  });
}
/** 再配布が禁止されていることが多い・禁止と書いてあるモデルを、ほかのメンバーに渡す前に知らせる（1 つにつき 1 回） */
var TOLD = {};
export function shareNote(team, list) {
  var o = S.od; if (!team && !(o && o.p === P && (o.pv === 'tm' || o.sh))) return;
  var L = (list || P.media).filter(function (m) { var v = m.glb && m.glb.vrm; return v && !TOLD[m.id] && (v.tx || v.lic.some(function (x) { return x[2] && /再配布|ライセンス|使用できる人/.test(x[0]); })); }); if (!L.length) return;
  L.forEach(function (m) { TOLD[m.id] = 1; });
  toast('「' + L[0].n + '」' + (L.length > 1 ? 'など ' + L.length + ' 件' : '') + 'は、ほかのメンバーにもファイルが共有されます。再配布できるモデルか、利用条件を確認してください');
}
/** フォルダーの中のファイル（File。rel は場所）を、1 つの ZIP にまとめる */
export function packFiles(files, name) {
  var L = files.filter(function (f) { return isMmdPart(f.rel || f.webkitRelativePath || f.name); }), sz = L.reduce(function (a, f) { return a + f.size; }, 0);
  if (!L.some(function (f) { return isMmdFile(f.name); })) return Promise.reject(new Error('フォルダーの中に PMX・PMD が見つかりません'));
  if (sz > 1e9 || L.length > 5000) return Promise.reject(new Error('フォルダーが大きすぎます。モデルのフォルダーだけを選んでください'));
  return Promise.all(L.map(function (f) { return f.arrayBuffer().then(function (b) { return { p: String(f.rel || f.webkitRelativePath || f.name).normalize('NFC'), b: new Uint8Array(b) }; }); })).then(function (a) { a.sort(function (x, y) { return x.p < y.p ? -1 : 1; }); return new File(packZip(a), name.replace(/\.zip$/i, '') + '.zip', { type: 'application/zip' }); });
}
/** ドロップしたフォルダー（ブラウザ版）を読み、モデルの ZIP にする */
export function dirZips(dirs) {
  var walk = function (d, at, out) { return new Promise(function (ok, ng) { var r = d.createReader(), all = []; (function more() { r.readEntries(function (e) { if (e.length) { all = all.concat(e); more(); } else ok(all); }, ng); })(); }).then(function (es) {
    return es.reduce(function (pr, e) { return pr.then(function () { if (out.length > 20000) return; if (e.isDirectory) return walk(e, at + e.name + '/', out); if (!isMmdPart(e.name)) return; return new Promise(function (ok, ng) { e.file(function (f) { f.rel = at + e.name; out.push(f); ok(); }, ng); }); }); }, Promise.resolve()); }).then(function () { return out; }); };
  return Promise.all(dirs.map(function (d) { return walk(d, d.name + '/', []).then(function (L) { return packFiles(L, d.name); }).catch(function (e) { toast('「' + d.name + '」を読み込めませんでした：' + (e && e.message || e)); return null; }); })).then(function (L) { return L.filter(Boolean); });
}
function nameOf(x) { return (typeof x === 'string' ? x : x.name).replace(/[\\/]+$/, '').split(/[\\/]/).pop(); }
/** ブラウザ版：3D モデルを分けて読み、残りのファイルを返す */
export function modelFiles(files, each, done, imp) {
  var L = files.filter(function (f) { return isModelFile(f.name); }), rest = files.filter(function (f) { return !isModelFile(f.name); }); if (!L.length) return files;
  /* PMX・PMD と画像をいっしょに選んだとき：モデルが使う画像と Readme だけを、モデルといっしょにまとめる */
  var mm = L.filter(function (f) { return isMmdFile(f.name); });
  if (mm.length) {
    L = L.filter(function (f) { return mm.indexOf(f) < 0; }); var im = rest.filter(function (f) { return isMmdPart(f.name); }); rest = rest.filter(function (f) { return im.indexOf(f) < 0; });
    threeReady().then(function (T) {
      return Promise.all(mm.map(function (f) { return f.arrayBuffer().then(function (b) { return mmdRefs(T, b); }).catch(function () { return []; }); })).then(function (refs) {
        var use = [], F = im.map(function (f) { return { p: f.name, f: f }; });
        mm.forEach(function (f, i) { var fd = finder(F, f.name), u = im.filter(function (x) { return isReadme(x.name); }); refs[i].forEach(function (x) { var g = fd(x); if (g && u.indexOf(g.f) < 0) u.push(g.f); }); use.push(u); });
        var left = im.filter(function (f) { return !use.some(function (u) { return u.indexOf(f) >= 0; }); });
        return Promise.all(mm.map(function (f, i) { return packFiles([f].concat(use[i]), f.name.replace(/\.[^.]+$/, '')); })).then(function (z) { if (left.length && imp) imp(left, each); modelFiles(z, each, done); });
      });
    }).catch(function (e) { toast(String(e && e.message || e)); });
    if (!L.length) return rest;
  }
  run(L, function (f) { return f.arrayBuffer().then(function (b) { return { buf: b, name: f.name, file: f }; }); }, each, done);
  return rest;
}
/** デスクトップ版：パスから */
export function modelPaths(paths, each, done) {
  /* 終わりが「/」のものはフォルダー（MMD のモデルが入っているものだけ、Rust が渡す） */
  var isD = function (p) { return /[\\/]$/.test(p); }, L = paths.filter(function (p) { return isD(p) || isModelFile(p); }); if (!L.length || !HOST) return paths;
  var have = L.filter(function (p) { return !isZipFile(p) && P.media.some(function (m) { return m.path === p; }); }), go = L.filter(function (p) { return have.indexOf(p) < 0; });
  var bytes = function (p) { return fetch(HOST.media.url(p)).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); }); };
  var packed = function (p, T) { return isD(p) ? HOST.media.modelPack(p, []) : bytes(p).then(function (b) { return mmdRefs(T, b); }).then(function (r) { return HOST.media.modelPack(p, r.filter(Boolean)); }); };
  if (!go.length) { S.media = P.media.filter(function (m) { return m.path === have[0]; })[0].id; draw(); toast('すでに読み込んである素材です'); }
  else ensureProject().then(function () { run(go, function (p, T) { return (isD(p) || isMmdFile(p) ? packed(p, T) : Promise.resolve(p)).then(function (q) { return bytes(q).then(function (b) { return { buf: b, name: nameOf(q), path: q }; }); }); }, each, done); }).catch(function (e) { toast(String(e)); });
  return paths.filter(function (p) { return L.indexOf(p) < 0; });
}
/** 素材のモデルを、時刻 t に置く */
export function placeModel(m, t, tid) {
  mark(); var tr = tid || freeTrack(null, [[t, t + 5]], []).id, made = placeMedia(m, tr, t, 0, 5, false) || [];
  S.sel = made.map(function (c) { return c.id; }); S.open.md3 = 1; changed(); toast('「' + m.n + '」を ' + tr + ' に追加しました'); return made;
}
/** 3D のタブの「読み込み」：選んだモデルを読み込んで、再生ヘッドの位置に置く */
export function pickModel() {
  var put = function (L) { var t = S.t.edit; (L || []).forEach(function (m) { if (m.glb) placeModel(m, t); }); };
  if (HOST) return HOST.media.pick(true).then(function (L) { L = (L || []).filter(isModelFile); if (L.length) modelPaths(L, null, put); else toast('GLB・glTF・VRM・PMX・PMD・FBX・OBJ・STL か、モデルが入った ZIP を選んでください'); });
  var i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.glb,.gltf,.vrm,.pmx,.pmd,.zip,.png,.jpg,.jpeg,.bmp,.tga,.sph,.spa,.txt,.fbx,.obj,.stl,model/gltf-binary,model/gltf+json,model/obj,model/stl'; i.onchange = function () { if (i.files && i.files.length) { var bad = modelFiles([].slice.call(i.files), null, put); if (bad.length) toast('GLB・glTF・VRM・PMX・PMD・FBX・OBJ・STL か、モデルが入った ZIP を選んでください'); } }; i.click();
}
/** フォルダーを選べるか（iPhone・iPad・Android のブラウザは選べない） */
export function canDir() { return !!HOST || 'webkitdirectory' in document.createElement('input') && !matchMedia('(pointer:coarse)').matches; }
/** 3D のタブの「フォルダーを読み込み」：MMD のモデルのフォルダーを選ぶ */
export function pickModelDir() {
  var put = function (L) { var t = S.t.edit; (L || []).forEach(function (m) { if (m.glb) placeModel(m, t); }); };
  if (HOST) return HOST.media.modelDir().then(function (p) { if (p) modelPaths([p], null, put); }).catch(function (e) { toast(String(e)); });
  var i = document.createElement('input'); i.type = 'file'; i.webkitdirectory = true;
  i.onchange = function () { var L = [].slice.call(i.files || []); if (!L.length) return; toast('フォルダーを読み込んでいます'); packFiles(L, String(L[0].webkitRelativePath || '').split('/')[0] || 'モデル').then(function (z) { modelFiles([z], null, put); }).catch(function (e) { toast(String(e && e.message || e)); }); }; i.click();
}
