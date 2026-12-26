// @ts-nocheck
/* ================================================================
   動きのファイル（VRMA・VMD・BVH）とポーズのファイル（VPD）の読み込みと、キャラクターへの付け方。読み方と計算は core/motion.ts、合成は three/mots.ts
   - 素材の種類は「画像」のままで、m.mot = { k 形式, d 長さ（秒）, n 動くボーンの数, ex 表情の数, cam 1 ならカメラだけ } を入れる。ファイルは元のまま
   - キャラクターのクリップには c.mos（使う動きの並び）を足す。カメラの動きは、カメラのクリップのキーフレームにする
   - VPD は素材にせず、保存したポーズに加える
   ================================================================ */
import { C, M, P, T, cEnd, uid } from './project';
import { S } from './state';
import { A, btn, ibt, h, hm } from './util';
import { IDB, changed, mark, saveP } from './store';
import { toast } from './menus';
import { HOST, ensureProject, mediaUrl } from './desktop';
import { nextCode } from './importWeb';
import { draw } from './render';
import { addAux3, locked } from './editOps';
import { addVpd, canPose, isChara } from './poseUi';
import { seqWH } from './projectSettings';
import { sizeOf, wm } from './view3';
import { three, threeReady } from './three/load';
import { fbxMotion } from './three/fbx';
import { isHuman, modelRig } from './three/model';
import { keepMot, motOf } from './three/mots';
import { pic3 } from './three/pics';
import { camKeys, isMotionFile, motsOf, parseMotion } from '../core/motion';
import { apply, camAxes } from '../core/scene3';
import { srcTime } from '../core/keyframes';

var KIND = { fbx: 'FBX', vrma: 'VRMA', vmd: 'VMD', bvh: 'BVH' };
function base(n) { return String(n).split(/[\\/]/).pop(); }
/** FBX の動き（three.js を読み込んでから） */
export function fbxMot(L, buf, name, file, path) { return make(buf, name, file, path, fbxMotion(L, buf)); }
function make(buf, name, file, path, fm) {
  var f = base(name), mo = fm || parseMotion(buf, f), n = f.replace(/\.[^.]+$/, ''); if (mo.k === 'vpd') { addVpd(n, mo); return null; }
  if (path && P.media.some(function (m) { return m.path === path; })) throw new Error('すでに読み込んである素材です');
  var cam = !mo.n && mo.cam && !mo.ex.length, m = { id: uid('m'), n: n, k: '画像', d: 0, c: nextCode('画像'), r: 'wn', sr: '—', f: f, size: buf.byteLength, res: (cam ? 'カメラのモーション' : 'モーション') + '・' + KIND[mo.k] + '・' + mo.d.toFixed(1) + ' 秒', px: -1, ho: '—', src: '読み込んだファイル', pm: '未入力', ex: '—', line: '—', rate: '未確認', file: 1,
    col: ['#3d4a5c', '#2b3442'], added: hm(), mot: Object.assign({ k: mo.k, d: +mo.d.toFixed(3), n: mo.n, ex: mo.ex.length }, cam ? { cam: 1 } : {}) };
  if (path) { m.path = path; m.pl = 1; m.np = 0; m.url = mediaUrl(m); } else { m.url = URL.createObjectURL(file); IDB.put('files', m.id, file); }
  keepMot(m.id, mo); return m;
}
function run(list, read, each, done) {
  var added = [], bad = 0;
  list.reduce(function (pr, x) {
    return pr.then(function () { return read(x); }).then(function (q) { return /\.fbx$/i.test(q.name) ? threeReady().then(function (L) { return fbxMot(L, q.buf, q.name, q.file, q.path); }) : make(q.buf, q.name, q.file, q.path); }).then(function (m) { if (!m) return; if (each) each(m); P.media.push(m); added.push(m); }).catch(function (e) { bad++; toast('「' + base(x.name || x) + '」を読み込めませんでした：' + (e && e.message || e)); });
  }, Promise.resolve()).then(function () {
    if (added.length) { S.media = added[0].id; S.bin = 'all'; if (!bad) toast(added.length + ' 件のモーションを読み込みました'); saveP(); draw(); } if (done) done(added);
  });
}
/** ブラウザ版：動きのファイルを分けて読み、残りを返す */
export function motFiles(files, each, done, fbx) {
  var L = files.filter(function (f) { return isMotionFile(f.name) || fbx && /\.fbx$/i.test(f.name); }); if (!L.length) return files;
  run(L, function (f) { return f.arrayBuffer().then(function (b) { return { buf: b, name: f.name, file: f }; }); }, each, done); return files.filter(function (f) { return L.indexOf(f) < 0; });
}
/** デスクトップ版：パスから */
export function motPaths(paths, each, done, fbx) {
  var L = paths.filter(function (p) { return isMotionFile(p) || fbx && /\.fbx$/i.test(p); }); if (!L.length || !HOST) return paths;
  ensureProject().then(function () { run(L, function (p) { return fetch(HOST.media.url(p)).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); }).then(function (b) { return { buf: b, name: p, path: p }; }); }, each, done); }).catch(function (e) { toast(String(e)); }); return paths.filter(function (p) { return L.indexOf(p) < 0; });
}
/** 「動きのファイルを読み込み」。cid：付けるクリップ */
export function pickMotion(cid) {
  var no = 'モーションのファイル（VRMA・VMD・BVH・FBX・VPD）を選んでください', put = function (L) { var c = cid && C(cid); (L || []).forEach(function (m) { if (c || S.sel.map(C).some(can)) useMotion(m, null, null, c); }); };
  if (HOST) return HOST.media.pick(true).then(function (L) { if (!L || !L.length) return; if (motPaths(L, null, put, 1).length) toast(no); }).catch(function (e) { toast(String(e)); });
  var i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.vrma,.vmd,.bvh,.fbx,.vpd'; i.onchange = function () { if (i.files && i.files.length && motFiles([].slice.call(i.files), null, put, 1).length) toast(no); }; i.click();
}

/* ---------- キャラクターに付ける ---------- */
/** 動きのファイルを使えるクリップか */
function can(c) { return isChara(c) || !!(c && canPose(c) && isHuman(M(c.m))); }
/** 動きの素材を使う：キャラクターのクリップに付ける。カメラだけの動きは、カメラにする。at・tid：タイムラインに落とした所 */
export function useMotion(m, at, tid, c) {
  if (m.missing || !m.url) return toast('素材が見つかりません');
  c = c || at != null && P.clips.filter(function (x) { return x.tr === tid && at >= x.start && at < cEnd(x) && can(x); })[0] || S.sel.map(C).filter(can)[0]; if (m.mot.cam) return toCam(m, c, at);
  if (!c) { var L = P.clips.filter(can); if (L.length === 1) c = L[0]; } if (!c) return toast('キャラクターのクリップを選んでから、モーションを付けてください');
  if (locked(c)) return toast('ロックされたトラックです');
  /* 1 つ目はクリップの頭から。2 つ目からは、再生ヘッド（落とした所）から、前の動きとなめらかにつなぐ */
  var had = motsOf(c), s = Math.max(c.in, Math.min(c.out - 0.1, srcTime(c, at != null ? at : S.t.edit))), t = had.length ? s : c.in, was = had.filter(function (e) { return Math.abs(e.t - t) < 0.02; })[0];
  mark(); var e = { id: uid('mo'), m: m.id, t: +t.toFixed(3) }; if (had.length && !was) e.x = 0.5; c.mos = had.filter(function (x) { return x !== was; }).concat([was ? Object.assign({}, was, { m: m.id }) : e]);
  if (M(c.m).glb.an && M(c.m).glb.an.length && !M(c.m).glb.vrm) c.mdA = -1; S.sel = [c.id]; S.open.mot3 = 1; if (S.page !== 'edit' && S.page !== 'fx') S.page = 'edit'; changed(); toast('「' + m.n + '」をキャラクターに付けました');
}
/* カメラの動きを、キーフレームにする。c：踊るキャラクター（あれば、その大きさと場所に合わせる） */
function toCam(m, c, at) {
  if (!motOf(m.id, function () { toCam(m, c, at); })) return;
  var mo = motOf(m.id), L = three(), wh = seqWH(), asp = wh[0] / wh[1], k = 30, org = [0, 300, 0], to = null, r = null;
  if (!c) c = P.clips.filter(isChara)[0];
  if (c) { r = L && modelRig(L, M(c.m), function () { toCam(m, c, at); }, c, c.start); if (!r && isChara(c)) { if (!L) three(function () { toCam(m, c, at); }); return; } }
  if (r && r.j.hips) { var g = M(c.m).glb, z = sizeOf(c), kk = z[0] / g.x || z[1] / g.y || z[2] / g.z || 1, mt = wm(c, c.start), o = r.j.hips.off, u = /^pm/.test(g.vrm && g.vrm.v) ? 1 : r.H / 11; to = function (v) { return apply(mt, [(o[0] + v[0] * u) * kk, -(o[1] - r.H + v[1] * u) * kk, -(o[2] + v[2] * u) * kk]); }; }
  else to = function (v) { return [org[0] + v[0] * k, org[1] - v[1] * k, org[2] - v[2] * k]; };
  var roll = function (p, a, x) { var q = { pos: p, at: a, roll: 0, fov: 40, ortho: false }, A0 = camAxes(q), dot = function (u, v) { return u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; }, d = Math.atan2(dot(x, A0[1]), dot(x, A0[0])) * 180 / Math.PI, A1 = camAxes(Object.assign({}, q, { roll: d })); return dot(A1[0], x) >= dot(A0[0], x) - 1e-9 ? d : -d; };
  var cam = S.sel.map(C).filter(function (x) { return x && x.cam && !locked(x); })[0], st = cam ? cam.start : c ? c.start : at != null ? at : S.t.edit;
  if (!cam) { addAux3('cam3', st); cam = C(S.sel[0]); } else mark();
  var len = c ? Math.max(1, cEnd(c) - cam.start) : mo.cam.d, next = Math.min.apply(null, P.clips.filter(function (x) { return x.tr === cam.tr && x !== cam && x.start >= cam.start; }).map(function (x) { return x.start; }).concat([1e9])); len = Math.min(Math.max(1, Math.min(len, Math.max(1, mo.cam.d))), next - cam.start);
  var K = camKeys(mo.cam, len, to, roll, function (f) { return 18 / asp / Math.tan(Math.max(1, Math.min(170, f)) * Math.PI / 360); }); cam.kf = Object.assign({}, cam.kf || {});
  Object.keys(K).forEach(function (q) { cam.kf[q] = K[q].map(function (x) { return Object.assign({}, x, { t: +(x.t + cam.in).toFixed(4) }); }); }); delete cam.c1; cam.out = cam.in + len; cam.label = m.n; S.sel = [cam.id]; S.open.cam3 = 1; changed();
  toast('「' + m.n + '」を、' + K.cx.length + ' か所のキーフレームのカメラにしました');
}

/* ---------- 3D のタブ ---------- */
export function motList() {
  var L = P.media.filter(function (m) { return m.mot; }), c = S.sel.map(C).filter(can)[0], ch = c ? M(c.m) : P.media.filter(function (m) { return m.glb && m.glb.vrm; })[0];
  return '<h4 class="tsh">モーション</h4>' + (L.length ? '<div class="tsg" role="list">' + L.map(function (m) { var k = 'mo:' + m.id + ':' + (ch ? ch.id : '');
    return '<button class="tsl" role="listitem" data-am="' + m.id + '" title="' + h(m.n) + '" aria-label="' + h(m.n) + '"' + A('moPut', m.id) + '><span class="tsb p3" data-p3="' + k + '">' + (pic3(k) ? '<img alt="" src="' + pic3(k) + '">' : '') + '</span><span class="tsn" data-noi18n>' + h(m.n) + '</span></button>'; }).join('') + '</div>' : '') +
    '<button class="b" style="width:100%;margin-top:8px"' + A('moPick', '') + '>モーションのファイルを読み込み</button><p class="mu" style="margin:8px 0 0">VRMA・VMD・BVH・FBX と、ポーズの VPD に対応しています。モーションは、VRM・PMX・PMD・FBX のどのキャラクターにも使えます。</p>';
}

/* ---------- インスペクタの「動き」 ---------- */
function num(c, e, k, l, v, u, o) { return '<div class="fg"><span>' + l + '</span><span class="row" style="gap:6px"><input class="inp" type="number" style="width:88px" data-in="mosN" data-cid="' + c.id + '" data-i="' + e.id + '" data-k="' + k + '" value="' + v + '" min="' + o[0] + '" max="' + o[1] + '" step="' + o[2] + '" aria-label="' + l + '"><span class="mu">' + u + '</span></span></div>'; }
export function motSec(c, sec) {
  if (!can(c)) return ''; var L = motsOf(c), M0 = P.media.filter(function (m) { return m.mot && !m.mot.cam; }), sel = function (e) { var gone = e && !M0.some(function (m) { return m.id === e.m; });
    return '<select class="inp" data-in="mosM" data-cid="' + c.id + '" data-i="' + (e ? e.id : '') + '" aria-label="モーション"' + (e || M0.length ? '' : ' disabled') + '>' + (e ? '' : '<option value="">' + (M0.length ? '（選ぶ）' : 'まだありません') + '</option>') + (gone ? '<option value="' + h(e.m) + '" selected>見つからないモーション</option>' : '') + M0.map(function (m) { return '<option value="' + m.id + '"' + (e && e.m === m.id ? ' selected' : '') + ' data-noi18n>' + h(m.n) + '</option>'; }).join('') + '</select>'; };
  var r = L.map(function (e, i) {
    var m = M(e.m), id = c.id + '|' + e.id;
    return '<div class="fsub' + (i ? '' : ' first') + '">モーション ' + (i + 1) + '</div><div class="fg"><span>モーション</span>' + sel(e) + '</div>' + (m && m.mot ? '<div class="fg"><span>長さ</span><span>' + m.mot.d.toFixed(1) + ' <span>秒</span></span></div>' : '') +
      num(c, e, 't', '始める時刻', +(e.t - c.in).toFixed(2), '秒', [0, 36000, 0.1]) + (i || e.x ? num(c, e, 'x', 'つなぎ', e.x || 0, '秒', [0, 10, 0.1]) : '') + num(c, e, 'v', '速さ', e.v == null ? 100 : e.v, '%', [1, 1000, 5]) + num(c, e, 'f', '使い始める位置', e.f || 0, '秒', [0, 36000, 0.1]) + num(c, e, 'w', '強さ', e.w == null ? 100 : e.w, '%', [0, 100, 5]) +
      '<div class="fg"><span>終わったあと</span><select class="inp" data-in="mosL" data-cid="' + c.id + '" data-i="' + e.id + '" aria-label="終わったあと"><option value="">繰り返す</option><option value="once"' + (e.l === 'once' ? ' selected' : '') + '>最後の姿勢で止める</option></select></div>' +
      '<div class="fg"><span>移動</span><label class="row" style="gap:6px"><input type="checkbox" data-in="mosP" data-cid="' + c.id + '" data-i="' + e.id + '"' + (+e.p ? ' checked' : '') + '>その場で動かす</label></div>' +
      '<div class="row" style="gap:6px;justify-content:flex-end;margin-top:6px">' + (m && m.mot && m.mot.d ? ibt('クリップの長さを合わせる', 'moFit', id, 's') : '') + ibt('モーションを削除', 'moDel', id, 's') + '</div>';
  }).join('');
  return sec('mot3', 'モーション', null, r + (L.length ? '<div class="fsub">モーションを追加</div>' : '') + '<div class="fg"><span>' + (L.length ? '次のモーション' : 'モーション') + '</span>' + sel(null) + '</div><div class="fg"><span></span>' + btn('モーションのファイルを読み込み', 'moPick', c.id, 's') + '</div>' + (L.length ? '<p class="mu" style="margin:6px 0 0">「ポーズ」で動かしたボーンは、モーションよりも優先されます。</p>' : ''), 1);
}
function edit(c, id, f) { c.mos = motsOf(c).map(function (e) { if (e.id !== id) return e; var n = Object.assign({}, e); f(n); return n; }); }
export function motDel(v) { var a = String(v).split('|'), c = C(a[0]); if (!c || locked(c)) return; mark(); c.mos = motsOf(c).filter(function (e) { return e.id !== a[1]; }); if (!c.mos.length) delete c.mos; changed(); }
/** クリップの長さを、その動きが終わるところまでにする（次のクリップには重ねない） */
export function motFit(v) {
  var a = String(v).split('|'), c = C(a[0]), e = c && motsOf(c).filter(function (x) { return x.id === a[1]; })[0], m = e && M(e.m); if (!m || !m.mot || locked(c)) return;
  var out = e.t + Math.max(0.1, (m.mot.d - (+e.f || 0)) / ((e.v == null ? 100 : +e.v) / 100)), nx = Math.min.apply(null, P.clips.filter(function (x) { return x.tr === c.tr && x !== c && x.start >= cEnd(c) - 1e-6; }).map(function (x) { return x.start; }).concat([1e9])), max = c.in + nx - c.start;
  mark(); c.out = Math.max(c.in + 0.1, Math.min(out, max)); changed(); if (out > max + 0.01) toast('次のクリップがあるため、その手前までにしました');
}
document.addEventListener('change', function (e) {
  var d = e.target.dataset, k = d && d.in, c; if (!k || k.slice(0, 3) !== 'mos' || !(c = C(d.cid))) return; if (locked(c)) { draw(); return toast('ロックされたトラックです'); }
  if (k === 'mosM' && !d.i) { var m = M(e.target.value); if (m) useMotion(m, null, null, c); return; }
  var v = +e.target.value; if (k === 'mosN') { if (e.target.value === '' || !isFinite(v)) return draw(); v = Math.max(+e.target.min, Math.min(+e.target.max, v)); }
  mark(); edit(c, d.i, function (n) { if (k === 'mosM') n.m = e.target.value; else if (k === 'mosL') { if (e.target.value) n.l = e.target.value; else delete n.l; } else if (k === 'mosP') { if (e.target.checked) n.p = 1; else delete n.p; } else if (d.k === 't') n.t = +(v + c.in).toFixed(3); else if (v === { x: 0, f: 0, v: 100, w: 100 }[d.k]) delete n[d.k]; else n[d.k] = v; }); changed();
});
