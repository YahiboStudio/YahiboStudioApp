// @ts-nocheck
/* ================================================================
   動きのファイル（core/motion.ts）の読み込みと、キャラクターの姿勢への合成。
   重ねる順番：もとの姿勢 → 動きのファイル → 手で付けたポーズ・キーフレーム → 視線・表情・揺れ
   ================================================================ */
import { M } from '../project';
import { srcTime } from '../../core/keyframes';
import { faceFor, motPose, motsOf, parseMotion, rawPose, rolesByName } from '../../core/motion';
import { between, legsFree, parentIn, qi, qm, rot, sub } from '../../core/pose3';

import { fbxMotion } from './fbx';
import { threeReady } from './load';

var F = {}, I = [0, 0, 0, 1];
export function keepMot(id, mo) { F[id] = { st: 'ok', mo: mo, cb: [], wait: Promise.resolve(mo) }; }
function load(m) {
  var q = F[m.id]; if (q && (q.st !== 'err' || q.url === m.url)) return q; q = F[m.id] = { st: 'load', url: m.url, cb: [], mo: null };
  q.wait = (m.url ? fetch(m.url).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); }) : Promise.reject(new Error('ファイルがありません'))).then(function (b) { return m.mot.k === 'fbx' ? threeReady().then(function (L) { return fbxMotion(L, b); }) : parseMotion(b, 'a.' + m.mot.k); }).then(function (mo) { q.mo = mo; q.st = 'ok'; return mo; }, function (e) { q.st = 'err'; throw e; });
  q.wait.then(function () { q.cb.splice(0).forEach(function (f) { f(); }); }, function () {}); return q;
}
/** 素材の動き（読み終えていなければ null。読み終えたら redraw） */
export function motOf(id, redraw) { var m = M(id); if (!m || !m.mot) return null; var q = load(m); if (q.st === 'load' && redraw && q.cb.length < 6) q.cb.push(redraw); return q.mo; }
/** 書き出しの前に、クリップの動きを読み終えるのを待つ */
export function motsReady(c) { return Promise.all(motsOf(c).map(function (e) { var m = M(e.m); return m && m.mot ? load(m).wait.catch(function (x) { throw new Error('モーション「' + m.n + '」を読み込めませんでした：' + (x && x.message || x)); }) : null; })); }
/** 揺れの控えに使う、読み終えた動きの印 */
export function motSig(c) { return motsOf(c).map(function (e) { return e.m + (F[e.m] && F[e.m].mo ? '+' : ''); }).join(); }
function get(redraw) { return function (id) { return motOf(id, redraw); }; }
/** 時刻 T の値を入れたクリップ c に、動きの姿勢を足す（手で付けた値があるボーンは、そちらを使う）。r：骨組み。mmd：もとの値のまま使えるとき _raw に入れる */
export function withMot(c, T, r, redraw, mmd) {
  if (!c || !r || !motsOf(c).length) return c; var s = srcTime(c, T);
  if (r.hu) return onGlb(c, s, r, redraw); if (r.g) return c;
  if (mmd && !legsFree(c)) { var w = rawPose(c, s, get(redraw)); if (w) { var f = motPose(Object.assign({}, c), s, get(), function () { return true; }, function () { return I; }); return Object.assign({}, c, { _raw: w, _mw: f ? f.w : {} }); } }
  var st = c.vrP === 't' ? r.raw : r.std, p = motPose(c, s, get(redraw), function (n) { return !!r.j[n]; }, function (n) { return st[n] || I; }); if (!p) return c;
  var o = Object.assign({}, c, { _mw: p.w }); Object.keys(p.q).forEach(function (n) { if (r.j[n] && !c['bq_' + n]) o['bq_' + n] = p.q[n]; }); if (!c.bp_hips && p.p) o.bp_hips = p.p; return o;
}
/** 表情の強さ：クリップの値と、動きの値の大きいほう。list：モデルにある表情 */
export function faceOf(c, list) { var w = c._mw; if (!w) return {}; return faceFor(w, function (n) { return list.indexOf(n) >= 0; }); }
var BL = /^(まばたき|笑い|ウィンク|なごみ|blink)/;
export function blinks(c) { return !!(c._mw && Object.keys(c._mw).some(function (n) { return BL.test(n); })); }

/* ---------- 人の形の GLB（骨の名前から部位を当てる） ---------- */
/** B：骨の一覧（ui/three/bones.ts の prepBones）。人の形でなければ null */
export function humanOf(B) {
  var o = rolesByName(B.map(function (b) { return b.l; })); if (['hips', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg'].some(function (n) { return o[n] == null; })) return null;
  var at = {}, z = {}; Object.keys(o).forEach(function (n) { at[n] = B[o[n]].at; });
  if (at.leftUpperLeg[0] <= at.rightUpperLeg[0]) return null; /* 前を向いていない骨組みには使わない */
  [['left', 1], ['right', -1]].forEach(function (s) {
    var X = [s[1], 0, 0], d = function (a, b, to, or) { return at[s[0] + a] && at[s[0] + b] ? between(sub(at[s[0] + b], at[s[0] + a]), to) : or; };
    z[s[0] + 'UpperArm'] = d('UpperArm', 'LowerArm', X, I); var f = d('LowerArm', 'Hand', X, z[s[0] + 'UpperArm']); Object.keys(o).forEach(function (n) { if (n.indexOf(s[0]) === 0 && /LowerArm|Hand|Thumb|Index|Middle|Ring|Little/.test(n)) z[n] = f; });
    z[s[0] + 'UpperLeg'] = d('UpperLeg', 'LowerLeg', [0, -1, 0], I); z[s[0] + 'LowerLeg'] = d('LowerLeg', 'Foot', [0, -1, 0], z[s[0] + 'UpperLeg']);
  });
  var low = Math.min.apply(null, B.map(function (b) { return b.at[1]; })); return { o: o, z: z, H: Math.max(1e-6, at.hips[1] - low), has: function (n) { return o[n] != null; } };
}
function onGlb(c, s, r, redraw) {
  var u = r.hu, z = function (n) { return u.z[n] || I; }, p = motPose(c, s, get(redraw), u.has, function (n) { return qm(z(parentIn(u.has, n)), qi(z(n))); }); if (!p) return c;
  var o = Object.assign({}, c, { _mw: p.w }); Object.keys(p.q).forEach(function (n) { var k = 'bq_g' + u.o[n]; if (u.has(n) && !c[k]) o[k] = qm(qm(qi(z(parentIn(u.has, n))), p.q[n]), z(n)); }); if (p.p) o._hp = { n: 'g' + u.o.hips, v: p.p.map(function (x) { return x * u.H; }) }; return o;
}
