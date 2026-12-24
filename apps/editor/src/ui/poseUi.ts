// @ts-nocheck
/* ================================================================
   キャラクター（VRM・PMX・PMD）のポーズを付ける画面。計算と値の意味は core/pose3.ts
   - プレビュー：3D の道具の帯の「ポーズ」を押すと、骨と関節の点を出す。点をドラッグすると親の骨が回り、手・足首は腕・足ごと付いてくる（IK）。
     選んだ関節には、回転の輪が出る
   - インスペクタ：関節を選んで、曲げ・ひねり・開きを数で決める。左右の反転、コピー、貼り付け
   - 3D のタブ：ポーズの見本と、自分で保存したポーズ（保存先はこのブラウザ・PC）
   ================================================================ */
import { S } from './state';
import { C, M, P } from './project';
import { redrawProg } from './engine';
import { changed, mark } from './store';
import { draw } from './render';
import { ask, toast } from './menus';
import { t as tr } from './i18n';
import { A, btn, h } from './util';
import { locked } from './editOps';
import { nameDlg } from './myTemplates';
import { PROPS, numRow, propPct, propTxt } from './pages/edit';
import { dragPlane, v3s, wm, sizeOf, spin } from './view3';
import { modelRig } from './three/model';
import { pic3 } from './three/pics';
import { three } from './three/load';
import { apply, inv, project } from '../core/scene3';
import { isModel } from '../core/model3';
import { segment, unitAt } from '../core/view3d';
import { BONES, LIMB, POSES, aimBone, boneLabel, boneOf, flipPose, fromAngles, hasPose, hipsOf, isFinger, isLimb, moveHips, poseKey, pull, putPose, qi, qm, axisQ, rot, setBone, setHips, setWorld, solve, takePose, toAngles } from '../core/pose3';

/** ポーズを付けられるクリップか（ファイルの中に人の骨があるもの） */
export function isChara(c) { return !!(c && c.type === 'media' && isModel(c) && ((M(c.m) || {}).glb || {}).vrm); }
function rig(c, done) { var L = three(done); return L && isChara(c) ? modelRig(L, M(c.m), done) : null; }
/** そのクリップにポーズを付けている最中か */
export function poseOn(c) { return !!v3s().pose && isChara(c); }
function bone(r) { var n = v3s().bone; return r && r.j[n] ? n : ''; }
function shown(r) { var b = bone(r), s = b && (/Hand/.test(b) || isFinger(b)) ? b.replace(/^(left|right).*/, '$1') : ''; return BONES.map(function (x) { return x[0]; }).filter(function (n) { return r.j[n] && (!isFinger(n) || s && n.indexOf(s) === 0); }); }

/* モデルの中の座標と、空間の座標を行き来する */
function space(c, cam) {
  var g = M(c.m).glb, s = sizeOf(c), k = s[0] / g.x || s[1] / g.y || s[2] / g.z || 1, m = wm(c, null, cam), n = inv(m);
  return { to: function (p) { return apply(m, [p[0] * k, -p[1] * k, -p[2] * k]); }, from: function (p) { if (!n) return [0, 0, 0]; var q = apply(n, p); return [q[0] / k, -q[1] / k, -q[2] / k]; } };
}
var minus = function (a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }, plus = function (a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }, unit = function (a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function gizmo(p, c, r, B, sp) {
  var n = bone(r); if (!n) return null; var O = sp.to(B[n].p); if (!project(p.cam, O)) return null; var R = 46 * unitAt(p.cam, O) / p.k;
  return { n: n, O: O, R: R, scr: project(p.cam, O), ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(function (a) { return unit(minus(sp.to(plus(B[n].p, rot(B[n].q, a))), O)); }) };
}
function ring(g, i) { var a = g.ax[(i + 1) % 3], b = g.ax[(i + 2) % 3], L = []; for (var j = 0; j < 48; j++) { var w = j / 24 * Math.PI, u = Math.cos(w) * g.R, v = Math.sin(w) * g.R; L.push([g.O[0] + a[0] * u + b[0] * v, g.O[1] + a[1] * u + b[1] * v, g.O[2] + a[2] * u + b[2] * v]); } return L; }

var COL = ['#ff5a4f', '#5fd35f', '#4c9dff'], ON = '#ffb02e';
/** 骨・関節・回転の輪を描く（view3.ts の drawSel3 から） */
export function drawPose(x, o, p, c, hot) {
  var r = rig(c, function () { redrawProg(); }); if (!r) return; var B = solve(c, r), sp = space(c, p.cam), L = shown(r), at = {}, b = bone(r); L.forEach(function (n) { at[n] = sp.to(B[n].p); });
  var seg = function (n, col, w) { var q = r.j[n].par; if (q && at[q]) o.seg(at[q], at[n], col, w); };
  L.forEach(function (n) { seg(n, 'rgba(0,0,0,.5)', isFinger(n) ? 3 : 5); }); L.forEach(function (n) { seg(n, r.j[n].par === b ? ON : '#bfe3ff', isFinger(n) ? 1.25 : 2.25); });
  L.slice().sort(function (m, n) { return (m === b) - (n === b); }).forEach(function (n) { var hi = hot === 'pb:' + n, z = isFinger(n) ? 3 : n === 'hips' || LIMB[n] ? 5.5 : 4; o.dot(at[n], hi ? z + 1.5 : z, n === b ? ON : hi ? '#ffd21f' : '#fff', LIMB[n] || n === 'hips'); });
  var g = gizmo(p, c, r, B, sp); if (!g) return;
  [0, 1, 2].forEach(function (i) { var q = ring(g, i), mid = g.scr[2]; q.forEach(function (v, j) { var s = project(p.cam, v); x.globalAlpha = s && s[2] > mid + g.R * 0.02 ? 0.35 : 1; o.seg(v, q[(j + 1) % 48], hot === 'pr:' + i ? '#fff' : COL[i], hot === 'pr:' + i ? 3 : 2); }); }); x.globalAlpha = 1;
}
function near(pt, a, b) { var dx = b[0] - a[0], dy = b[1] - a[1], u = Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(pt[0] - a[0] - dx * u, pt[1] - a[1] - dy * u); }
/** 押した所の、関節・輪・骨（view3.ts の partAt から） */
export function posePart(p, pt, slack, c) {
  var r = rig(c); if (!r) return null; var B = solve(c, r), sp = space(c, p.cam), tol = slack / p.k, L = shown(r), best = null, d = tol * 1.1, at = {};
  L.forEach(function (n) { at[n] = project(p.cam, sp.to(B[n].p)); }); L.forEach(function (n) { if (!at[n]) return; var e = Math.hypot(at[n][0] - pt[0], at[n][1] - pt[1]); if (e < d) { d = e; best = n; } });
  if (best) return { k: 'pb:' + best, n: best, c: c, pose: 1 };
  var g = gizmo(p, c, r, B, sp), i0 = -1; d = tol; if (g) { [0, 1, 2].forEach(function (i) { var q = ring(g, i).map(function (v) { return project(p.cam, v); }); q.forEach(function (a, j) { var b = q[(j + 1) % 48]; if (!a || !b) return; var e = near(pt, a, b) + (a[2] > g.scr[2] ? tol * 0.4 : 0); if (e < d) { d = e; i0 = i; } }); }); if (i0 >= 0) return { k: 'pr:' + i0, i: i0, n: g.n, g: g, c: c, pose: 1, cur: 'grab' }; }
  d = tol * 0.8; L.forEach(function (n) { var q = r.j[n].par; if (!q || !at[q] || !at[n]) return; var e = near(pt, at[q], at[n]); if (e < d) { d = e; best = q; } });
  return best ? { k: 'pb:' + best, n: best, c: c, pose: 1, sel: 1, cur: 'pointer' } : null;
}
function pick(n) { v3s().bone = n; draw(); }
/** 押したあとの動き（view3.ts の dragPart から） */
export function poseDrag(p, e, a) {
  var c = a.c, r = rig(c); if (!r) return; var sp = space(c, p.cam), was = takePose(c), n = a.n, sel = function () { pick(n); }, back = function () { putPose(c, was); };
  if (a.sel) return sel();
  if (a.g) { var G = solve(c, r)[n].q, ax = [0, 0, 0]; ax[a.i] = 1; ax = rot(G, ax); return spin(p, e, a.g.O, a.g.ax[a.i], a.g.R, function (deg) { back(); setWorld(c, r, n, qm(axisQ(ax, deg * Math.PI / 180), G)); sync(c); }); }
  var ik = v3s().ik !== false, B = solve(c, r), O = sp.to(B[n].p); v3s().bone = n; redrawProg();
  dragPlane(p, e, O, function (d) {
    back(); var to = sp.from(plus(O, d)); if (n === 'hips') moveHips(c, r, to, ik); else if (ik && isLimb(r, n)) pull(c, r, n, to, /Foot/.test(n) ? B[n].q : null); else if (!/UpperLeg|lowerBody|spine/.test(n)) aimBone(c, r, n, to); sync(c);
  }, 'grabbing', { click: sel });
}

/* ---------- 数の欄 ---------- */
/** 'bn:クリップ:ボーン' の値を持つもの（deco.ts の hostById から） */
export function boneHost(id) { var a = String(id).split(':'), n = a[a.length - 1], c = C(a.slice(1, -1).join(':')), r = c && rig(c); return r && r.j[n] ? host(c, r, n) : null; }
var KS = ['bnB', 'bnT', 'bnO'], HS = ['bnX', 'bnY', 'bnZ'], ANG = { id: '' };
/* 角度は、直前に決めた 3 つの値を覚えておく（真横まで曲げたときに、別の組み合わせの数へ飛ばないように） */
function angles(c, r, n) { var q = boneOf(c, r, n), s = c.id + '|' + n + '|' + q.map(function (v) { return v.toFixed(4); }).join(); return ANG.id === s ? ANG.a : toAngles(n, q); }
function host(c, r, n) {
  return new Proxy({}, {
    get: function (_, k) { if (k === 'id') return 'bn:' + c.id + ':' + n; var i = KS.indexOf(k), j = HS.indexOf(k); return i >= 0 ? +angles(c, r, n)[i].toFixed(1) : j >= 0 ? +(hipsOf(c)[j] * 100).toFixed(1) : undefined; },
    set: function (_, k, v) { var i = KS.indexOf(k), j = HS.indexOf(k); if (i >= 0) { var a = angles(c, r, n).slice(); a[i] = +v; setBone(c, n, fromAngles(n, a)); ANG = { id: c.id + '|' + n + '|' + boneOf(c, r, n).map(function (w) { return w.toFixed(4); }).join(), a: a }; } if (j >= 0) { var w = hipsOf(c).slice(); w[j] = +v / 100; setHips(c, w); } return true; },
  });
}
/* ドラッグの間も、欄の数を合わせる */
function sync(c) { var r = rig(c); document.querySelectorAll('[data-cid^="bn:' + c.id + ':"]').forEach(function (e) { var n = e.dataset.cid.split(':').pop(), k = e.dataset.k; if (!r.j[n] || !PROPS[k]) return; var v = host(c, r, n)[k]; if (e.type === 'range') { e.value = v; e.style.setProperty('--p', propPct(k, v) + '%'); } else if (e.hasAttribute('data-hot') && e.firstChild) { e.firstChild.nodeValue = propTxt(k, v); e.setAttribute('aria-valuenow', v); } }); }

/** インスペクタの「ポーズ」 */
export function poseForm(c) {
  var on = poseOn(c), r = rig(c, function () { draw(); }), base = '<div class="fg"><span>もとの姿勢</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="vrP" aria-label="もとの姿勢"><option value="">自然に立つ</option><option value="t"' + (c.vrP === 't' ? ' selected' : '') + '>' + (String(((M(c.m).glb || {}).vrm || {}).v).indexOf('pm') ? 'T ポーズ' : 'モデルのまま') + '</option></select></div>';
  if (!r) return base + '<p class="mu" style="margin:0">ポーズは、モデルの読み込みが終わると付けられます。</p>';
  var n = bone(r), L = BONES.filter(function (b) { return r.j[b[0]]; }), out = base + '<div class="fg"><span>プレビュー</span><button class="b s"' + A('poseOn') + ' aria-pressed="' + on + '" style="justify-self:start">' + (on ? '編集を終了' : 'ポーズを編集') + '</button></div>' +
    '<div class="fg"><span>ボーン</span><select class="inp" data-in="poseBone" aria-label="ボーン"><option value="">選んでいません</option>' + L.map(function (b) { return '<option value="' + b[0] + '"' + (b[0] === n ? ' selected' : '') + '>' + b[1] + '</option>'; }).join('') + '</select></div>';
  if (n) { var q = host(c, r, n), side = /^(left|right)/.test(n); out += numRow('曲げ', q, 'bnB') + numRow('ひねり', q, 'bnT') + numRow(side ? '開き' : '傾き', q, 'bnO') + (n === 'hips' ? numRow('左右', q, 'bnX') + numRow('上下', q, 'bnY') + numRow('前後', q, 'bnZ') : ''); }
  out += '<div class="fg"><span>IK</span><label class="row" style="gap:6px"><input type="checkbox" data-in="poseIk"' + (v3s().ik !== false ? ' checked' : '') + '>手足を引っぱって動かす</label></div>';
  return out + '<div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end;margin-top:6px">' + btn('左右を反転', 'poseFlip', c.id, 's') + btn('コピー', 'poseCopy', c.id, 's') + (KEEP ? btn('貼り付け', 'posePaste', c.id, 's') : '') + (n && (c[poseKey(n)] || n === 'hips' && c.bp_hips) ? btn('このボーンを元に戻す', 'poseBack', c.id + '|' + n, 's') : '') + (hasPose(c) ? btn('すべて元に戻す', 'poseBack', c.id, 's') : '') + '</div>';
}
var KEEP = null;

/* ---------- 見本と、保存したポーズ ---------- */
var KEY = 'matsuko.myPoses';
function mine() { try { var L = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(L) ? L.filter(function (x) { return x && x.id && x.d && x.d.b; }) : []; } catch (e) { return []; } }
function store(L) { try { localStorage.setItem(KEY, JSON.stringify(L)); return true; } catch (e) { toast('ポーズを保存できませんでした（保存できる量を超えた可能性があります）'); return false; } }
export function poseById(id) { var a = POSES.filter(function (x) { return x.k === id; })[0]; if (a) return a.d; var m = mine().filter(function (x) { return x.id === id; })[0]; return m ? m.d : null; }
function target() { return S.sel.map(C).filter(function (c) { return isChara(c) && !locked(c); }); }
export function poseGallery() {
  var ms = P.media.filter(function (m) { return m.glb && m.glb.vrm; }); if (!ms.length) return ''; var c = S.sel.map(C).filter(isChara)[0], id = c ? c.m : ms[0].id;
  var one = function (k, n, my) { var key = 'pz:' + k + ':' + id; return '<button class="tsl" role="listitem"' + (my ? ' data-pz="' + h(k) + '" data-noi18n' : '') + ' title="' + h(n) + '" aria-label="' + h(n) + '"' + A('posePut', k) + '><span class="tsb p3" data-p3="' + h(key) + '">' + (pic3(key) ? '<img alt="" src="' + pic3(key) + '">' : '') + '</span><span class="tsn">' + h(n) + '</span></button>'; };
  return '<div class="tsh row" style="justify-content:space-between"><span>ポーズ</span>' + btn('今のポーズを保存', 'poseSave', '', 's') + '</div><div class="tsg" role="list">' + POSES.map(function (x) { return one(x.k, x.n); }).join('') + mine().map(function (x) { return one(x.id, x.name, 1); }).join('') + '</div>';
}

export var POSE_ACT = {
  poseOn: function () { var s = v3s(); s.pose = !s.pose; if (s.pose) { if (!S.sel.map(C).some(isChara)) toast('キャラクターのクリップを選ぶと、ボーンが表示されます'); if (s.tool !== 'move' && s.tool !== 'rot' && s.tool !== 'scale') s.tool = 'move'; } draw(); },
  poseFlip: function (v) { var c = C(v); if (!c || locked(c)) return; mark(); flipPose(c); changed(); },
  poseCopy: function (v) { var c = C(v); if (!c) return; KEEP = takePose(c); draw(); toast('ポーズをコピーしました'); },
  posePaste: function (v) { var c = C(v); if (!c || !KEEP || locked(c)) return; mark(); putPose(c, KEEP); changed(); },
  poseBack: function (v) { var a = String(v).split('|'), c = C(a[0]); if (!c || locked(c)) return; mark(); if (a[1]) { delete c[poseKey(a[1])]; if (a[1] === 'hips') delete c.bp_hips; } else putPose(c, { p: c.vrP, b: {} }); changed(); },
  posePut: function (k) { var d = poseById(k), L = target(); if (!d) return; if (!L.length) return toast('キャラクターのクリップを選んでください'); mark(); L.forEach(function (c) { putPose(c, d); }); changed(); },
  poseSave: function () { var c = S.sel.map(C).filter(isChara)[0]; if (!c) return toast('キャラクターのクリップを選んでください'); nameDlg('今のポーズを保存', 'ポーズ ' + (mine().length + 1), '保存', function (n) { var L = mine(); L.push({ id: 'pz' + Date.now().toString(36), name: n, d: takePose(c) }); if (store(L)) { draw(); toast('「' + n + '」を保存しました'); } }); },
  poseRen: function (id) { var q = mine().filter(function (x) { return x.id === id; })[0]; if (q) nameDlg('名前を変更', q.name, '変更', function (n) { var L = mine(); L.forEach(function (x) { if (x.id === id) x.name = n; }); if (store(L)) draw(); }); },
  poseDel: function (id) { var q = mine().filter(function (x) { return x.id === id; })[0]; if (q) ask('ポーズを削除', '「' + q.name + '」を削除します。使っているクリップは変わりません。', '削除', function () { store(mine().filter(function (x) { return x.id !== id; })); draw(); }); },
};
document.addEventListener('change', function (e) { var k = e.target.dataset && e.target.dataset.in; if (k === 'poseBone') { v3s().bone = e.target.value; if (e.target.value) v3s().pose = true; draw(); } else if (k === 'poseIk') { v3s().ik = e.target.checked; } });
/** プレビューの帯に出すボタン（キャラクターを選んでいるときだけ） */
export function poseBtn() { return S.sel.map(C).some(isChara) ? '<button class="b s' + (v3s().pose ? ' pri' : '') + '" aria-pressed="' + !!v3s().pose + '" title="' + h(tr('ボーンを動かして、ポーズを付ける')) + '"' + A('poseOn') + '>ポーズ</button><span class="vsep"></span>' : ''; }
