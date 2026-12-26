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
import { E, redrawProg } from './engine';
import { changed, mark } from './store';
import { draw } from './render';
import { ask, toast } from './menus';
import { t as tr } from './i18n';
import { A, btn, ibt, h } from './util';
import { locked } from './editOps';
import { nameDlg } from './myTemplates';
import { PROPS, numRow, propPct, propTxt } from './pages/edit';
import { dragPlane, v3s, wm, sizeOf, spin } from './view3';
import { hasBones, modelRig } from './three/model';
import { clearKf, delKf, kfList, setKf, srcTime } from '../core/keyframes';
import { GROUPS, POSE_ALL, boneKeys, commitPose, evalPose, groupKeys, groupOf, groupTimes, isGroup, keysAt, restore, snap } from '../core/boneKf';
import { TRI, diamond } from './util';
import { boneEd, structSig } from '../core/modelEdit';
import { setProg } from './engine';
import { cEnd } from './project';
import { pic3 } from './three/pics';
import { three } from './three/load';
import { apply, inv, project } from '../core/scene3';
import { isModel } from '../core/model3';
import { fit, motsOf } from '../core/motion';
import { withMot } from './three/mots';
import { segment, unitAt } from '../core/view3d';
import { LIMB, POSES, aimBone, boneLabel, boneOf, flipPose, fromAngles, hasPose, hipsOf, isExtra, isFinger, isLimb, isPk, listOf, poseKeys, moveHips, poseKey, pull, putPose, qi, qm, axisQ, rot, setBone, setHips, setWorld, solve, takePose, toAngles } from '../core/pose3';

/** ポーズを付けられるクリップか（ファイルの中に人の骨があるもの） */
export function isChara(c) { return !!(c && c.type === 'media' && isModel(c) && ((M(c.m) || {}).glb || {}).vrm); }
/** 骨のあるモデルか（キャラクターのほかに、骨の入った GLB。GLB は、読み終えるまでは分からない） */
export function canPose(c) { return isChara(c) || !!(c && c.type === 'media' && isModel(c) && hasBones(M(c.m))); }
/* 「モデルを編集」で決めた、ボーンの動かせる範囲に収める */
function limOf(c, r) {
  var m = M(c.m); return function (n, q) { var i = r.g ? +n.slice(1) : r.ix && r.ix[n], e = i == null || !m ? null : boneEd(m, i); if (!e || !e.mbL) return null;
    var a = toAngles(n, q), b = a.map(function (v, j) { var lo = e['mb' + 'ABC'[j] + 0], hi = e['mb' + 'ABC'[j] + 1]; lo = lo == null ? -180 : +lo; hi = hi == null ? 180 : +hi; return Math.max(Math.min(lo, hi), Math.min(Math.max(lo, hi), v)); });
    return a.some(function (v, j) { return Math.abs(v - b[j]) > 0.01; }) ? fromAngles(n, b) : null; };
}
function limit(c, r, was, w) { if (!r) return; var f = limOf(c, r); poseKeys(w).forEach(function (k) { if (k === 'bp_hips' || w[k] === was[k]) return; var q = f(k.slice(3), w[k]); if (q) setBone(w, k.slice(3), q); }); }
function rig(c, done) { var L = three(done); return L && canPose(c) ? modelRig(L, M(c.m), done, c, now(c)) : null; }
/* ポーズを付ける時刻：再生ヘッド（クリップの外にあるときは、クリップの端） */
function now(c) { return Math.max(c.start, Math.min(cEnd(c) - 1e-3, S.t.edit)); }
/* その時刻の姿勢 */
function at0(c) { return evAt(c, now(c)); }
/* 時刻 T の姿勢（動きのファイルの上に、手で付けた値を重ねたもの） */
function evAt(c, T, r) { return motsOf(c).length ? withMot(evalPose(c, T), T, r || rig(c)) : evalPose(c, T); }
function baseOf(c, r) { return function (k) { return k === 'bp_hips' ? [0, 0, 0] : (r && (c.vrP === 't' ? r.raw : r.std)[k.slice(3)]) || [0, 0, 0, 1]; }; }
/* 今の時刻の姿勢を f で変える。キーフレームがあれば、その時刻に置く */
function edit(c, r, f) { var was = at0(c), w = Object.assign({}, was); f(w); limit(c, r, was, w); commitPose(c, was, w, now(c), baseOf(c, r)); if (w.vrP !== c.vrP && !boneKeys(c).length) { if (w.vrP) c.vrP = w.vrP; else delete c.vrP; } }
/** そのクリップにポーズを付けている最中か */
export function poseOn(c) { return !!v3s().pose && canPose(c); }
function bone(r) { var n = v3s().bone; return r && r.j[n] ? n : ''; }
function shown(r) { var b = bone(r), s = b && (/Hand/.test(b) || isFinger(b)) ? b.replace(/^(left|right).*/, '$1') : ''; return listOf(r).map(function (x) { return x[0]; }).filter(function (n) { return r.j[n] && (!isExtra(n) || v3s().xb) && (!isFinger(n) || s && n.indexOf(s) === 0); }); }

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
  var r = rig(c, function () { redrawProg(); }); if (!r) return; var B = solve(at0(c), r), sp = space(c, p.cam), L = shown(r), at = {}, b = bone(r); if (!E.playing) around(o, c, r, sp, L, b, hot); L.forEach(function (n) { at[n] = sp.to(B[n].p); });
  var seg = function (n, col, w) { var q = r.j[n].par; if (q && at[q]) o.seg(at[q], at[n], col, w); };
  L.forEach(function (n) { seg(n, 'rgba(0,0,0,.5)', isFinger(n) ? 3 : 5); }); L.forEach(function (n) { seg(n, r.j[n].par === b ? ON : '#bfe3ff', isFinger(n) ? 1.25 : 2.25); });
  L.slice().sort(function (m, n) { return (m === b) - (n === b); }).forEach(function (n) { var hi = hot === 'pb:' + n, z = isFinger(n) ? 3 : n === 'hips' || LIMB[n] ? 5.5 : 4; o.dot(at[n], hi ? z + 1.5 : z, n === b ? ON : hi ? '#ffd21f' : '#fff', LIMB[n] || n === 'hips'); });
  var g = gizmo(p, c, r, B, sp); if (!g) return;
  [0, 1, 2].forEach(function (i) { var q = ring(g, i), mid = g.scr[2]; q.forEach(function (v, j) { var s = project(p.cam, v); x.globalAlpha = s && s[2] > mid + g.R * 0.02 ? 0.35 : 1; o.seg(v, q[(j + 1) % 48], hot === 'pr:' + i ? '#fff' : COL[i], hot === 'pr:' + i ? 3 : 2); }); }); x.globalAlpha = 1;
}
function near(pt, a, b) { var dx = b[0] - a[0], dy = b[1] - a[1], u = Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(pt[0] - a[0] - dx * u, pt[1] - a[1] - dy * u); }
/** 押した所の、関節・輪・骨（view3.ts の partAt から） */
export function posePart(p, pt, slack, c) {
  var r = rig(c); if (!r) return null; var B = solve(at0(c), r), sp = space(c, p.cam), tol = slack / p.k, L = shown(r), best = null, d = tol * 1.1, at = {};
  L.forEach(function (n) { at[n] = project(p.cam, sp.to(B[n].p)); }); L.forEach(function (n) { if (!at[n]) return; var e = Math.hypot(at[n][0] - pt[0], at[n][1] - pt[1]); if (e < d) { d = e; best = n; } });
  if (best) return { k: 'pb:' + best, n: best, c: c, pose: 1 };
  /* 通り道の点：その時刻へ移ってから、骨を動かす */
  if (PTH.on && PTH.id === c.id && PTH.b === bone(r)) { var pi = -1, pd = tol; PTH.d.forEach(function (q, i) { var s = project(p.cam, sp.to(q)), e = s ? Math.hypot(s[0] - pt[0], s[1] - pt[1]) : 1e9; if (e < pd) { pd = e; pi = i; } }); if (pi >= 0) return { k: 'pd:' + pi, n: PTH.b, at: PTH.T[pi], c: c, pose: 1, cur: 'move' }; }
  var g = gizmo(p, c, r, B, sp), i0 = -1; d = tol; if (g) { [0, 1, 2].forEach(function (i) { var q = ring(g, i).map(function (v) { return project(p.cam, v); }); q.forEach(function (a, j) { var b = q[(j + 1) % 48]; if (!a || !b) return; var e = near(pt, a, b) + (a[2] > g.scr[2] ? tol * 0.4 : 0); if (e < d) { d = e; i0 = i; } }); }); if (i0 >= 0) return { k: 'pr:' + i0, i: i0, n: g.n, g: g, c: c, pose: 1, cur: 'grab' }; }
  d = tol * 0.8; L.forEach(function (n) { var q = r.j[n].par; if (!q || !at[q] || !at[n]) return; var e = near(pt, at[q], at[n]); if (e < d) { d = e; best = q; } });
  return best ? { k: 'pb:' + best, n: best, c: c, pose: 1, sel: 1, cur: 'pointer' } : null;
}
function pick(n, c) { v3s().bone = n; if (c && boneKeys(c).length) { var k = poseKey(n); S.kfProp = kfList(c, k) && (S.kfG || {})[groupOf(k)] ? k : groupKeys(c, groupOf(k)).length ? groupOf(k) : POSE_ALL; } draw(); }
/** 押したあとの動き（view3.ts の dragPart から） */
export function poseDrag(p, e, a) {
  if (a.at != null) { setProg(a.at); a = { k: 'pb:' + a.n, n: a.n, c: a.c, pose: 1 }; }
  var c = a.c, r = rig(c); if (!r) return; if (!a.g && isExtra(a.n) && !isExtra(r.j[a.n].par)) a.sel = 1; /* 付け根の点を引っぱっても、頭や腰は動かさない */ var sp = space(c, p.cam), was = snap(c), n = a.n, w0 = at0(c), sel = function () { pick(n, c); }, move = function (f) { restore(c, was); edit(c, r, f); sync(c); };
  if (a.sel) return sel();
  if (a.g) { var G = solve(w0, r)[n].q, ax = [0, 0, 0]; ax[a.i] = 1; ax = rot(G, ax); return spin(p, e, a.g.O, a.g.ax[a.i], a.g.R, function (deg) { move(function (w) { setWorld(w, r, n, qm(axisQ(ax, deg * Math.PI / 180), G)); }); }); }
  var ik = v3s().ik !== false, B = solve(w0, r), O = sp.to(B[n].p); v3s().bone = n; redrawProg();
  dragPlane(p, e, O, function (d) {
    var to = sp.from(plus(O, d)); move(function (w) { if (n === 'hips') moveHips(w, r, to, ik, limOf(c, r)); else if (ik && isLimb(r, n)) pull(w, r, n, to, /Foot/.test(n) ? B[n].q : null, limOf(c, r)); else if (!/UpperLeg|lowerBody|spine/.test(n)) aimBone(w, r, n, to); });
  }, 'grabbing', { click: sel });
}

/* ---------- 数の欄 ---------- */
/** 'bn:クリップ:ボーン' の値を持つもの（deco.ts の hostById から） */
export function boneHost(id) { var a = String(id).split(':'), n = a[a.length - 1], c = C(a.slice(1, -1).join(':')), r = c && rig(c); return r && r.j[n] ? host(c, r, n) : null; }
var KS = ['bnB', 'bnT', 'bnO'], HS = ['bnX', 'bnY', 'bnZ'], ANG = { id: '' };
/* 角度は、直前に決めた 3 つの値を覚えておく（真横まで曲げたときに、別の組み合わせの数へ飛ばないように） */
function angles(c, r, n) { var q = boneOf(at0(c), r, n), s = c.id + '|' + n + '|' + q.map(function (v) { return v.toFixed(4); }).join(); return ANG.id === s ? ANG.a : toAngles(n, q); }
function host(c, r, n) {
  return new Proxy({}, {
    get: function (_, k) { if (k === 'id') return 'bn:' + c.id + ':' + n; var i = KS.indexOf(k), j = HS.indexOf(k); return i >= 0 ? +angles(c, r, n)[i].toFixed(1) : j >= 0 ? +(hipsOf(at0(c))[j] * 100).toFixed(1) : undefined; },
    set: function (_, k, v) { var i = KS.indexOf(k), j = HS.indexOf(k); if (i >= 0) { var a = angles(c, r, n).slice(); a[i] = +v; edit(c, r, function (w) { setBone(w, n, fromAngles(n, a)); }); var bq = boneOf(at0(c), r, n), want = fromAngles(n, a); if (Math.abs(bq[0] * want[0] + bq[1] * want[1] + bq[2] * want[2] + bq[3] * want[3]) < 0.99999) { a = toAngles(n, bq); queueMicrotask(function () { sync(c); }); } /* 範囲で止めたときは、欄の数も合わせる */ ANG = { id: c.id + '|' + n + '|' + boneOf(at0(c), r, n).map(function (w) { return w.toFixed(4); }).join(), a: a }; } if (j >= 0) edit(c, r, function (w) { var u = hipsOf(w).slice(); u[j] = +v / 100; setHips(w, u); if (!w.bp_hips) w.bp_hips = [0, 0, 0]; }); return true; },
  });
}
/* ドラッグの間も、欄の数を合わせる */
function sync(c) { var r = rig(c); document.querySelectorAll('[data-cid^="bn:' + c.id + ':"]').forEach(function (e) { var n = e.dataset.cid.split(':').pop(), k = e.dataset.k; if (!r.j[n] || !PROPS[k]) return; var v = host(c, r, n)[k]; if (e.type === 'range') { e.value = v; e.style.setProperty('--p', propPct(k, v) + '%'); } else if (e.hasAttribute('data-hot') && e.firstChild) { e.firstChild.nodeValue = propTxt(k, v); e.setAttribute('aria-valuenow', v); } }); }

/** インスペクタの「ポーズ」 */
export function poseForm(c) {
  var man = isChara(c), on = poseOn(c), r = rig(c, function () { draw(); }), base = !man ? '' : '<div class="fg"><span>もとの姿勢</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="vrP" aria-label="もとの姿勢"><option value="">自然に立つ</option><option value="t"' + (c.vrP === 't' ? ' selected' : '') + '>' + (String(((M(c.m).glb || {}).vrm || {}).v).indexOf('pm') ? 'T ポーズ' : 'モデルのまま') + '</option></select></div>';
  if (!r) return base + '<p class="mu" style="margin:0">ポーズは、モデルの読み込みが終わると付けられます。</p>';
  var n = bone(r), L = named(c, r).filter(function (b) { return r.j[b[0]] && (!isExtra(b[0]) || v3s().xb || b[0] === n); }), kf = boneKeys(c), T = groupTimes(c, POSE_ALL), s = srcTime(c, now(c)), out = base + '<div class="fg"><span>プレビュー</span><button class="b s"' + A('poseOn') + ' aria-pressed="' + on + '" style="justify-self:start">' + (on ? '編集を終了' : 'ポーズを編集') + '</button></div>' +
    '<div class="fg"><span>ボーン</span><select class="inp" data-in="poseBone" aria-label="ボーン"><option value="">選んでいません</option>' + L.map(function (b) { return '<option value="' + b[0] + '"' + (b[0] === n ? ' selected' : '') + (isExtra(b[0]) ? ' data-noi18n' : '') + '>' + h(b[1]) + '</option>'; }).join('') + '</select></div>';
  if (n) { var q = host(c, r, n), side = /^(left|right)/.test(n); out += numRow('曲げ', q, 'bnB') + numRow('ひねり', q, 'bnT') + numRow(side ? '開き' : '傾き', q, 'bnO') + (n === 'hips' ? numRow('左右', q, 'bnX') + numRow('上下', q, 'bnY') + numRow('前後', q, 'bnZ') : ''); }
  var nav = function (d, l, i, off) { return '<button class="b s icb" aria-label="' + l + '" title="' + l + '"' + A('poseKfGo', c.id + '|' + d) + (off ? ' disabled' : '') + '>' + i + '</button>'; }, has = groupAt(c, POSE_ALL), kl = '今の姿勢にキーフレームを追加／削除';
  out += '<div class="fg"><span>キーフレーム</span><span class="row" style="gap:4px">' + nav(-1, '前のキーフレーム', TRI.l, !T.some(function (t) { return t < s - 0.004; })) + '<button class="b s icb" aria-label="' + kl + '" title="' + kl + '" aria-pressed="' + has + '"' + A('poseKf', c.id) + '>' + diamond(has) + '</button>' + nav(1, '次のキーフレーム', TRI.r, !T.some(function (t) { return t > s + 0.004; })) + '</span></div>';
  if (T.length > 1) out += '<div class="fg"><span>前後の姿勢</span><label class="row" style="gap:6px"><input type="checkbox" data-in="poseGhost"' + (v3s().ghost ? ' checked' : '') + '>プレビューに表示</label></div>';
  if (man) out += '<div class="fg"><span>IK</span><label class="row" style="gap:6px"><input type="checkbox" data-in="poseIk"' + (v3s().ik !== false ? ' checked' : '') + '>手足を引っぱって動かす</label></div>';
  if (r.x && Object.keys(r.x).length) out += '<div class="fg"><span>髪・服</span><label class="row" style="gap:6px"><input type="checkbox" data-in="poseXb"' + (v3s().xb ? ' checked' : '') + '>髪や服のボーンも表示</label></div>';
  return out + '<div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end;margin-top:6px">' + (man ? ibt('左右を反転', 'poseFlip', c.id, 's') : '') + ibt('コピー', 'poseCopy', c.id, 's') + (KEEP ? ibt('貼り付け', 'posePaste', c.id, 's') : '') + (n && (c[poseKey(n)] || kf.indexOf(poseKey(n)) >= 0 || n === 'hips' && (c.bp_hips || kf.indexOf('bp_hips') >= 0)) ? ibt('このボーンを元に戻す', 'poseBack', c.id + '|' + n, 's') : '') + (hasPose(c) || kf.length ? ibt('すべて元に戻す', 'poseBack', c.id, 's') : '') + '</div>';
}
var KEEP = null;

/* ---------- 見本と、保存したポーズ ---------- */
var KEY = 'matsuko.myPoses';
function mine() { try { var L = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(L) ? L.filter(function (x) { return x && x.id && x.d && x.d.b; }) : []; } catch (e) { return []; } }
function store(L) { try { localStorage.setItem(KEY, JSON.stringify(L)); return true; } catch (e) { toast('ポーズを保存できませんでした（保存できる量を超えた可能性があります）'); return false; } }
export function poseById(id) { var a = POSES.filter(function (x) { return x.k === id; })[0]; if (a) return a.d; var m = mine().filter(function (x) { return x.id === id; })[0]; return m ? m.d : null; }
function target() { return S.sel.map(C).filter(function (c) { return isChara(c) && !locked(c); }); }
/** ポーズを、そのモデルにあるボーンに合わせる（上半身と下半身が分かれていないモデルなど） */
export function poseFor(d, has) { if (!d.b.bq_lowerBody || has('lowerBody')) return d; var q = {}; Object.keys(d.b).forEach(function (k) { if (k !== 'bp_hips') q[k.slice(3)] = d.b[k]; }); var f = fit(q, d.b.bp_hips || null, has), b = {}; Object.keys(f.q).forEach(function (n) { b['bq_' + n] = f.q[n]; }); if (f.p) b.bp_hips = f.p; return Object.assign({}, d, { b: b }); }
/** ポーズのファイル（VPD）を、保存したポーズに加える。キャラクターを選んでいれば、そのまま付ける */
export function addVpd(name, mo) {
  var a = mo.at(0), b = {}, five = function (v) { return v.map(function (x) { return +x.toFixed(5); }); }; Object.keys(a.q).forEach(function (n) { b['bq_' + n] = five(a.q[n]); }); if (a.p && a.p.some(function (x) { return Math.abs(x) > 1e-5; })) b.bp_hips = five(a.p);
  var L = mine(), d = { b: b }; L.push({ id: 'pz' + Date.now().toString(36) + L.length, name: name, d: d }); if (!store(L)) return; var t = target(); if (t.length) { mark(); t.forEach(function (c) { putOn(c, d); }); changed(); } else draw(); toast(t.length ? '「' + name + '」をポーズに追加して、選んでいるキャラクターに付けました' : '「' + name + '」をポーズに追加しました。編集ページの「3D」タブで使えます');
}
export function poseGallery() {
  var ms = P.media.filter(function (m) { return m.glb && m.glb.vrm; }); if (!ms.length) return ''; var c = S.sel.map(C).filter(isChara)[0], id = c ? c.m : ms[0].id;
  var one = function (k, n, my) { var key = 'pz:' + k + ':' + id; return '<button class="tsl" role="listitem"' + (my ? ' data-pz="' + h(k) + '" data-noi18n' : '') + ' title="' + h(n) + '" aria-label="' + h(n) + '"' + A('posePut', k) + '><span class="tsb p3" data-p3="' + h(key) + '">' + (pic3(key) ? '<img alt="" src="' + pic3(key) + '">' : '') + '</span><span class="tsn">' + h(n) + '</span></button>'; };
  return '<div class="tsh row" style="justify-content:space-between"><span>ポーズ</span>' + ibt('今のポーズを保存', 'poseSave', '', 's') + '</div><div class="tsg" role="list">' + POSES.map(function (x) { return one(x.k, x.n); }).join('') + mine().map(function (x) { return one(x.id, x.name, 1); }).join('') + '</div>';
}

/* 見本・コピーしたポーズを、今の時刻に入れる（そのモデルにない骨は除く）。
   アニメーションのあるクリップでは「もとの姿勢」は変えず、そのポーズに出てこない骨も、もとの姿勢に合わせて置く */
/* 髪・服のボーンはモデルごとに違うので、同じモデルにだけ付ける（もとの姿勢は、どのモデルにも付けられる） */
function modelKey(c) { var m = M(c.m), g = m.glb || {}; return (g.vrm && g.vrm.f || m.f || m.n) + '|' + g.tri; }
function takeOf(c) { var d = takePose(at0(c)); if (Object.keys(d.b).some(function (k) { return isExtra(k.slice(3)); })) d.mk = modelKey(c); return d; }
function putOn(c, d) {
  var r = rig(c), kf = boneKeys(c).length, mine1 = d.mk === modelKey(c), keep = at0(c); if (!mine1) { var b1 = {}; Object.keys(d.b).forEach(function (k) { if (!isExtra(k.slice(3))) b1[k] = d.b[k]; }); poseKeys(keep).forEach(function (k) { if (isExtra(k.slice(3))) b1[k] = keep[k]; }); d = Object.assign({}, d, { b: b1 }); } if (r) d = poseFor(d, function (n) { return !!r.j[n]; }); edit(c, r, function (w) { var p = w.vrP; putPose(w, d); poseKeys(w).forEach(function (k) { var n = k === 'bp_hips' ? 'hips' : k.slice(3); if (r && !r.j[n]) delete w[k]; }); if (kf) { if (p) w.vrP = p; else delete w.vrP; } });
}

/* ---------- キーフレーム ---------- */
/** まとまり（または 1 つの骨）の、キーフレームのある骨すべてが、今の時刻にキーフレームを持つか */
export function groupAt(c, p) { var n = keysAt(c, p, srcTime(c, now(c))).length; return n > 0 && n === groupKeys(c, p).length; }
/** 今の時刻のキーフレームを置く・消す。p：骨の鍵か、体の部分のまとまり */
export function poseKfTog(c, p) {
  var T = now(c), L = keysAt(c, p, srcTime(c, T)), r = rig(c); if (groupAt(c, p)) return L.forEach(function (x) { delKf(c, x[0], T); });
  var w = at0(c), b = baseOf(c, r), K = !isGroup(p) ? [p] : p === POSE_ALL ? boneKeys(c).concat(poseKeys(c)) : groupKeys(c, p); if (!K.length) K = [r && r.j.spine ? 'bq_spine' : r && r.list ? 'bq_' + r.list[0][0] : 'bq_hips'];
  K.filter(function (k, i) { return K.indexOf(k) === i; }).forEach(function (k) { setKf(c, k, T, w[k] || b(k)); delete c[k]; });
}
/** エフェクトページのキーフレーム欄に並べる行（ポーズ全体・体の部分・開いている部分の骨） */
export function boneRows(c) {
  var K = boneKeys(c); if (!K.length && !canPose(c)) return []; var g = S.kfG || {}, O = LIST(c).map(function (b) { return 'bq_' + b[0]; }), ix = function (k) { return k === 'bp_hips' ? -1 : O.indexOf(k); };
  return [POSE_ALL].concat(GROUPS.reduce(function (o, x) { var L = groupKeys(c, x[0]); return L.length ? o.concat([x[0]], g[x[0]] ? L.sort(function (a, b) { return ix(a) - ix(b); }) : []) : o; }, []));
}
function LIST(c) { var r = c && rig(c); return r ? named(c, r) : []; }
/* 骨の一覧。GLB の骨は、「モデルを編集」で付けた名前にする */
function named(c, r) { var m = M(c.m); return r.g ? listOf(r).map(function (b) { var e = boneEd(m, +b[0].slice(1)); return e.mbN ? [b[0], e.mbN, b[2]] : b; }) : listOf(r).map(function (b) { var e = isExtra(b[0]) && boneEd(m, +b[0].slice(1)); return e && e.mbN ? [b[0], e.mbN, b[2]] : b; }); }
/** 行の名前 */
export function boneRowName(p, c) { if (p === POSE_ALL) return 'ポーズ全体'; if (p === 'bp_hips') return '腰の移動'; var g = GROUPS.filter(function (x) { return x[0] === p; })[0]; if (g) return g[1]; var n = p.slice(3), b = LIST(c).filter(function (x) { return x[0] === n; })[0]; return b ? b[1] : boneLabel(n) || n; }

/* 選んだ骨の通り道と、前後のキーフレームの姿勢（骨の線だけ） */
var PTH = { k: '' };
function around(o, c, r, sp, L, b, hot) {
  PTH.on = 0;
  var ts = groupTimes(c, POSE_ALL), T = now(c), s = srcTime(c, T); if (ts.length < 2) return; var tl = function (t) { return c.start + (t - c.in); };
  if (v3s().ghost) [[ts.filter(function (t) { return t < s - 0.004; }).pop(), '#7fb2ff'], [ts.filter(function (t) { return t > s + 0.004; })[0], '#ffa36b']].forEach(function (g) { if (g[0] == null) return; var B = solve(evAt(c, tl(g[0]), r), r); L.forEach(function (n) { var q = r.j[n].par; if (q && B[q]) o.seg(sp.to(B[q].p), sp.to(B[n].p), g[1], 1.5); }); });
  if (!b) return; var a = Math.max(ts[0], c.in), z = Math.min(ts[ts.length - 1], c.out), key = JSON.stringify([c.id, structSig(M(c.m)), b, a, z, r.g ? T : 0, c.vrP, c.mos, poseKeys(c).map(function (k) { return c[k]; }), boneKeys(c).map(function (k) { return [k, c.kf[k]]; })]);
  if (PTH.k !== key) { var n = Math.min(120, ts.length * 16), P0 = []; if (z > a) for (var i = 0; i <= n; i++) P0.push(solve(evAt(c, tl(a + (z - a) * i / n), r), r)[b].p); PTH = { k: key, l: P0, d: ts.filter(function (t) { return t >= a - 1e-6 && t <= z + 1e-6; }).map(function (t) { return solve(evAt(c, tl(t), r), r)[b].p; }), T: ts.filter(function (t) { return t >= a - 1e-6 && t <= z + 1e-6; }).map(tl), b: b, id: c.id }; }
  var f = PTH.l[0]; if (!f || !PTH.l.some(function (q) { return Math.hypot(q[0] - f[0], q[1] - f[1], q[2] - f[2]) > 1e-3 * (r.H || 1); })) return;
  PTH.l.forEach(function (q, i) { if (i) o.seg(sp.to(PTH.l[i - 1]), sp.to(q), '#ffd21f', 1.25); }); PTH.on = 1; PTH.d.forEach(function (q, i) { o.dot(sp.to(q), hot === 'pd:' + i ? 5 : 3.5, hot === 'pd:' + i ? '#fff' : '#ffd21f'); });
}
/** インスペクタの「ポーズ」の欄（キャラクターと、骨のある GLB） */
var ASK = {};
export function poseSec(c, sec) {
  if (canPose(c)) return sec('pose3', 'ポーズ', null, poseForm(c), 1); var m = M(c.m); if (!m || ASK[m.id]) return '';
  var L = three(function () { draw(); }); if (L) { ASK[m.id] = 1; modelRig(L, m, function () { if (hasBones(m)) draw(); }, c, now(c)); } return '';
}

export var POSE_ACT = {
  poseOn: function () { var s = v3s(); s.pose = !s.pose; if (s.pose) { if (!S.sel.map(C).some(canPose)) toast('キャラクターのクリップを選ぶと、ボーンが表示されます'); if (s.tool !== 'move' && s.tool !== 'rot' && s.tool !== 'scale') s.tool = 'move'; } draw(); },
  poseFlip: function (v) { var c = C(v); if (!c || locked(c)) return; mark(); edit(c, rig(c), flipPose); changed(); },
  poseCopy: function (v) { var c = C(v); if (!c) return; KEEP = takeOf(c); draw(); toast('ポーズをコピーしました'); },
  posePaste: function (v) { var c = C(v); if (!c || !KEEP || locked(c)) return; mark(); putOn(c, KEEP); changed(); },
  poseBack: function (v) { var a = String(v).split('|'), c = C(a[0]); if (!c || locked(c)) return; mark(); (a[1] ? [poseKey(a[1])].concat(a[1] === 'hips' ? ['bp_hips'] : []) : poseKeys(c).concat(boneKeys(c))).forEach(function (k) { clearKf(c, k); delete c[k]; }); changed(); },
  poseKf: function (v) { var c = C(v); if (!c || locked(c)) return; mark(); poseKfTog(c, POSE_ALL); changed(); },
  poseKfGo: function (v) { var a = String(v).split('|'), c = C(a[0]), d = +a[1]; if (!c) return; var s = srcTime(c, now(c)), L = groupTimes(c, POSE_ALL).filter(function (t) { return d < 0 ? t < s - 0.004 : t > s + 0.004; }); if (L.length) { setProg(c.start + ((d < 0 ? L[L.length - 1] : L[0]) - c.in)); draw(); } },
  kfGrp: function (g) { S.kfG = S.kfG || {}; S.kfG[g] = !S.kfG[g]; draw(); },
  posePut: function (k) { var d = poseById(k), L = target(); if (!d) return; if (!L.length) return toast('キャラクターのクリップを選んでください'); mark(); L.forEach(function (c) { putOn(c, d); }); changed(); },
  poseSave: function () { var c = S.sel.map(C).filter(isChara)[0]; if (!c) return toast('キャラクターのクリップを選んでください'); nameDlg('今のポーズを保存', 'ポーズ ' + (mine().length + 1), '保存', function (n) { var L = mine(); L.push({ id: 'pz' + Date.now().toString(36), name: n, d: takeOf(c) }); if (store(L)) { draw(); toast('「' + n + '」を保存しました'); } }); },
  poseRen: function (id) { var q = mine().filter(function (x) { return x.id === id; })[0]; if (q) nameDlg('名前を変更', q.name, '変更', function (n) { var L = mine(); L.forEach(function (x) { if (x.id === id) x.name = n; }); if (store(L)) draw(); }); },
  poseDel: function (id) { var q = mine().filter(function (x) { return x.id === id; })[0]; if (q) ask('ポーズを削除', '「' + q.name + '」を削除します。使っているクリップは変わりません。', '削除', function () { store(mine().filter(function (x) { return x.id !== id; })); draw(); }); },
};
document.addEventListener('change', function (e) { var k = e.target.dataset && e.target.dataset.in; if (k === 'poseBone') { v3s().bone = e.target.value; if (e.target.value) v3s().pose = true; draw(); } else if (k === 'poseIk') { v3s().ik = e.target.checked; } else if (k === 'poseXb') { v3s().xb = e.target.checked; if (!v3s().xb && isExtra(v3s().bone || '')) v3s().bone = ''; draw(); } else if (k === 'poseGhost') { v3s().ghost = e.target.checked; redrawProg(); } });
/** プレビューの帯に出すボタン（キャラクターを選んでいるときだけ） */
export function poseBtn() { return S.sel.map(C).some(canPose) ? '<button class="b s' + (v3s().pose ? ' pri' : '') + '" aria-pressed="' + !!v3s().pose + '" title="' + h(tr('ボーンを動かして、ポーズを付ける')) + '"' + A('poseOn') + '>ポーズ</button><span class="vsep"></span>' : ''; }
