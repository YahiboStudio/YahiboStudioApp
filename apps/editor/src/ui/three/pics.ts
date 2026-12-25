// @ts-nocheck
/* ================================================================
   3D のタブに並べる見本：カメラ・ヌル・ライト・基本の形・読み込んだモデルを、プレビューと同じしくみで描く。
   マウスを乗せている間だけ、その 1 枚を回して見せる（ふだんは絵なので、重くならない）
   ================================================================ */
import { M } from '../project';
import { E } from '../engine';
import { three, threeReady } from './load';
import { render3 } from './render';
import { modelItems, modelRig } from './model';
import { poseById, poseFor } from '../poseUi';
import { exprById } from '../exprUi';
import { exKey } from '../../core/vrm3';
import { modelSize } from '../../core/model3';
import { hipsOf, putPose, solve } from '../../core/pose3';
import { motOf } from './mots';
import { BASE_H, camDist, layerMat, mul } from '../../core/scene3';
import { lightAt, newLight } from '../../core/light3';

var PIC = {}, ASK = false, W = 320, H = 200, ASP = W / H, LIT = { lit: true, cast: true, recv: true, gloss: 0 };
var CAM = { pos: [0, 0, -camDist(16 / 9)], at: [0, 0, 0], roll: 0, fov: 2 * Math.atan(BASE_H / 2 / camDist(16 / 9)) * 180 / Math.PI };

/* 部品 1 つ：形・大きさ・場所・色・自分の傾き */
function part(L, n, md, size, pos, col, o) {
  var c = Object.assign({ id: 'pic', type: 'title', st: 'shape', md: md, start: 0, in: 0, out: 9e5, mdW: size[0], mdH: size[1], mdD: size[2], mdK: size[2], mdC: col || '#c9ced6' }, o), it = modelItems(L, c, 0, W, H, { c: c, t: 0, cam: CAM, lit: o && o.L ? LIT : null, key: 'pic/' + n })[0];
  it.mat = it.mat.slice(); it.mat[3] = pos[0]; it.mat[7] = pos[1]; it.mat[11] = pos[2]; return it;
}
function shapes(L, id) {
  var n = 0, p = function (md, s, at, col, o) { return part(L, n++, md, s, at, col, o); };
  switch (id) {
    case 'cam3': return [p('box', [300, 300, 480], [0, 60, 60], '#6f7884'), p('cyl', [210, 90, 210], [0, -190, -90], '#8d96a3', { rot: 90 }), p('cyl', [210, 90, 210], [0, -190, 150], '#8d96a3', { rot: 90 }), p('cone', [260, 200, 260], [0, 60, -260], '#4a515b', { rx: 90 })];
    case 'null3': return [p('box', [90, 90, 90], [0, 0, 0], '#e6e9ee')].concat([['#ff5a4f', [1, 0, 0], { rot: 90 }], ['#5fd35f', [0, -1, 0], {}], ['#4b9bff', [0, 0, -1], { rx: 90 }]].reduce(function (a, x) {
      var v = x[1], at = function (d) { return [v[0] * d, v[1] * d, v[2] * d]; }; return a.concat(p('cyl', [26, 300, 26], at(180), x[0], x[2]), p('cone', [90, 130, 90], at(380), x[0], x[2])); }, []));
    default: return /^md:/.test(id) ? [p(id.slice(3), id === 'md:pln' ? [620, 620, 0] : id === 'md:sph' ? [640, 640, 640] : id === 'md:tor' ? [760, 760, 210] : [560, 560, 560], [0, 0, 0])] : [p('pln', [4200, 4200, 0], [0, 270, 0], '#8b929c', { rx: 90, L: 1 }), p('sph', [470, 470, 470], [0, 35, 0], '#d9dde3', { L: 1 })];
  }
}
function lightsOf(id) {
  if (id.slice(0, 4) !== 'lgt:') return null; var k = id.slice(4);
  var c = Object.assign(newLight(k, { id: 'pic', tr: '', start: 0, out: 9e5 }), k === 'dir' ? { cx: -900, cy: -1300, cz: -700 } : k === 'spot' ? { cx: -350, cy: -1500, cz: -450, ty: 150, lgA: 34, lgF: 25, lgI: 110 } : k === 'point' ? { cx: -430, cy: -330, cz: -330, lgI: 90, lgK: 's', lgR: 1100 } : { lgI: 42 });
  var L = [lightAt(c, 0, ASP, function () { return null; })]; if (k !== 'amb') L.push(lightAt(Object.assign(newLight('amb', { id: 'pa', tr: '', start: 0, out: 9e5 }), { lgI: 14 }), 0, ASP, function () { return null; })); return L;
}
/* id の見本を描く。a：回した角度、t：モデルの動きの時刻 */
function paint(L, id, a, t, redraw) {
  var its, LT = null, tilt = id === 'cam3' ? -14 : id === 'md:tor' ? -38 : -20, y0 = id === 'cam3' ? 50 : id === 'md:tor' ? 25 : id === 'md:pln' ? -28 : id === 'null3' ? -32 : 30;
  if (id.slice(0, 2) === 'g:') {
    var m = M(id.slice(2)); if (!m || !m.glb) return null; var c = { id: 'pic', type: 'media', md: 'glb', m: m.id, mdS: 820, start: 0, in: 0, out: 9e5 };
    its = modelItems(L, c, t, W, H, { c: c, t: t, cam: CAM, lit: null, key: 'pic/g', redraw: redraw }); if (!its.length) return null; tilt = -10; y0 = 30;
  } else if (id.slice(0, 3) === 'pz:') {
    var z = id.split(':'), zm = M(z.slice(2).join(':')), d = poseById(z[1]), n0; if (!zm || !zm.glb || !d) return null; var zc = { id: 'pic', type: 'media', md: 'glb', m: zm.id, mdS: 900, start: 0, in: 0, out: 9e5, vrB: 'off', vrS: 'off' }; n0 = zm.glb.vrm && /^pm/.test(zm.glb.vrm.v); putPose(zc, poseFor(d, function (n) { return n !== 'lowerBody' || n0; })); zc.y = hipsOf(zc)[1] * 42; /* しゃがんだ分だけ上げて、枠に収める */
    its = modelItems(L, zc, 0, W, H, { c: zc, t: 0, cam: CAM, lit: null, key: 'pic/g', redraw: redraw }); if (!its.length) return null; tilt = -6; y0 = 22;
  } else if (id.slice(0, 3) === 'ez:') {
    /* 表情：首から上だけを大きく描く */
    var f = id.split(':'), fm = M(f.slice(2).join(':')), fe = fm && fm.glb && exprById(f[1], fm); if (!fe) return null; var fc = { id: 'pic', type: 'media', md: 'glb', m: fm.id, mdS: 900, start: 0, in: 0, out: 9e5, vrB: 'off', vrS: 'off' }; Object.keys(fe).forEach(function (n) { fc[exKey(n)] = fe[n]; });
    var fr = modelRig(L, fm, redraw, fc, 0); if (!fr) return null; var fb = solve(fc, fr), nk = fb.neck || fb.head, hd = fb.head || fb.neck; if (!hd) return null; var g = fm.glb, top = g.y / 2, k0 = modelSize(fc, 0, g)[1] / g.y, hh = Math.max(g.y * 0.05, top - nk.p[1]), kk = 860 / hh; fc.mdS = 900 * kk / k0;
    its = modelItems(L, fc, 0, W, H, { c: fc, t: 0, cam: CAM, lit: null, key: 'pic/g', redraw: redraw }); if (!its.length) return null; var fy = (top + nk.p[1]) / 2; its.forEach(function (it) { it.mat = it.mat.slice(); it.mat[3] -= hd.p[0] * kk; it.mat[7] += fy * kk; it.mat[11] += hd.p[2] * kk; }); tilt = 0; y0 = 12; a = Math.sin(a * Math.PI / 180) * 28;
  } else if (id.slice(0, 3) === 'mo:') {
    /* 動き：そのキャラクターが動くところ。カメラだけの動きは、カメラの絵 */
    var y = id.split(':'), ym = M(y[1]), cm = M(y[2]), mo = ym && motOf(ym.id, redraw); if (!mo) return null;
    if (ym.mot.cam || !cm || !cm.glb) return paint(L, ym.mot.cam ? 'cam3' : 'null3', a, t, redraw);
    var yc = { id: 'pic', type: 'media', md: 'glb', m: cm.id, mdS: 820, start: 0, in: 0, out: 9e5, vrS: 'off', mos: [{ id: 'p', m: ym.id, t: 0, p: 1 }] }, yt = Math.min(mo.d * 0.35, 6) + t; its = modelItems(L, yc, yt, W, H, { c: yc, t: yt, cam: CAM, lit: null, key: 'pic/g', redraw: redraw }); if (!its.length) return null; tilt = -6; y0 = 22; a = 0;
  } else { its = shapes(L, id); LT = lightsOf(id); if (LT) y0 = 0; }
  var spin = layerMat({ x: 0, y: 0, scale: 100, rot: 0, rx: tilt, ry: 0 }, 0, ASP), turn = layerMat({ x: 0, y: 0, scale: 100, rot: 0, rx: 0, ry: y0 + a }, 0, ASP), S = mul(spin, turn);
  its.forEach(function (it) { it.mat = mul(S, it.mat); });
  /* ライトは、物と一緒に傾けず、回すときは光の向きを回す */
  if (LT) LT.forEach(function (l) { l.pos = turned(S, l.pos); l.at = turned(S, l.at); });
  return render3(L, its, CAM, W, H, LT);
}
/** 回せるプレビュー（mediaPlayer.ts）。v：{ ry 向き, rx 傾き, z 大きさ, an 動きの番号（-1 なし）, t その時刻, w・h 描く大きさ } */
export function turn3(L, m, v, redraw) {
  var c = { id: 'pic', type: 'media', md: 'glb', m: m.id, mdS: 820, mdA: v.an, vrS: 'off', start: 0, in: 0, out: 9e5 }, asp = v.w / v.h, its = modelItems(L, c, v.t, v.w, v.h, { c: c, t: v.t, cam: CAM, lit: null, key: 'pic/v', redraw: redraw }); if (!its.length) return null;
  var S = mul(layerMat({ x: 0, y: 0, scale: 100 * v.z, rot: 0, rx: v.rx, ry: 0 }, 0, asp), layerMat({ x: 0, y: 0, scale: 100, rot: 0, rx: 0, ry: v.ry }, 0, asp)); its.forEach(function (it) { it.mat = mul(S, it.mat); }); return render3(L, its, CAM, v.w, v.h, null);
}
function turned(m, p) { return [0, 1, 2].map(function (i) { return m[i * 4] * p[0] + m[i * 4 + 1] * p[1] + m[i * 4 + 2] * p[2] + m[i * 4 + 3]; }); }
function copy(cv, to) { to = to || document.createElement('canvas'); if (to.width !== W) { to.width = W; to.height = H; } var x = to.getContext('2d'); x.clearRect(0, 0, W, H); x.drawImage(cv, 0, 0); return to; }

/** 見本の絵（まだなら空。用意ができたら、画面に出ている見本へ入れる） */
export function pic3(id) {
  if (PIC[id]) return PIC[id];
  if (!ASK) { ASK = true; setTimeout(function () { threeReady().then(fill, function () {}).then(function () { ASK = false; }); }, 0); }
  return '';
}
function fill(L) {
  document.querySelectorAll('[data-p3]').forEach(function (e) {
    var id = e.dataset.p3; if (id.slice(0, 2) === 'g:') return;
    if (!PIC[id]) { var cv = paint(L, id, 0, 0, function () { fill(L); }); if (!cv) return; PIC[id] = copy(cv).toDataURL('image/png'); }
    if (!e.querySelector('img')) e.innerHTML = '<img alt="" src="' + PIC[id] + '">';
  });
}

/* ---------- マウスを乗せている間、回す ---------- */
var CUR = null;
function stop() { if (CUR) { if (CUR.cv) CUR.cv.remove(); CUR = null; } }
document.addEventListener('mouseover', function (e) {
  var b = e.target.closest && e.target.closest('.tsl'), p = b && b.querySelector('[data-p3]'); if (CUR && CUR.p === p) return; stop(); if (!p || E.playing || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var q = CUR = { p: p, t0: 0, last: 0, cv: null };
  requestAnimationFrame(function step(now) {
    if (CUR !== q) return; if (!p.isConnected || E.playing) return stop(); requestAnimationFrame(step); if (now - q.last < 30) return; q.last = now;
    var L = three(); if (!L) return; if (!q.t0) q.t0 = now; var s = (now - q.t0) / 1000, cv = paint(L, p.dataset.p3, s * 50, s); if (!cv) { q.t0 = 0; return; }
    var o = copy(cv, q.cv); if (!q.cv) { q.cv = o; o.className = 'p3cv'; p.appendChild(o); }
  });
});
