// @ts-nocheck
/* キーフレームの操作（イージーイーズ・時間反転・まとまりの開閉）と、タイムラインのクリップに出すキーフレームの印 */
import { S } from './state';
import { ACT } from './actions';

import { changed, mark } from './store';
import { draw } from './render';
import { toast } from './menus';
import { locked } from './editOps';
import { speedKfPrep } from './speedOps';
import { bzOf, curProp, fxClip, keysOf, kfRefs, kfShut } from './pages/fx';
import { isGroup } from '../core/boneKf';
import { kfIndex, kfList, srcTime } from '../core/keyframes';
import { easyEase, reverseKeys } from '../core/kfEdit';
import { GF_ACT, gfMode } from './graphEd';
import { GD_ACT } from './guides';

/* 選んだキーフレーム。なければ、再生ヘッドの位置の、表示中のプロパティのもの */
function refs(c) {
  var R = kfRefs(c); if (S.kfSelC === c.id && R.length) return R.map(function (r) { return [r.p, r.k.t]; });
  var p = curProp(c), s = srcTime(c, S.t.edit); if (isGroup(p)) return keysOf(c, p, s); var i = kfIndex(c, p, s); return i < 0 ? [] : [[p, kfList(c, p)[i].t]];
}
function prep(c, L) { mark(); L.map(function (x) { return x[0]; }).filter(function (p, i, a) { return a.indexOf(p) === i; }).forEach(function (p) { speedKfPrep(c, p); }); }
var K_ACT = {
  pvScale: function (v) { import('./trackpad').then(function (m) { m.scalePv(v); }); },
  ezEasy: function (side) {
    var c = fxClip(); if (!c || locked(c)) return; var L = refs(c); if (!L.length) return toast('キーフレームを選択してください');
    prep(c, L); easyEase(c.kf, L, side || 'both', bzOf); changed();
  },
  kfRev: function () { var c = fxClip(); if (!c || locked(c)) return; var L = refs(c); if (L.length < 2) return toast('キーフレームを 2 つ以上選択してください'); prep(c, L); S.kfSel = reverseKeys(c.kf, L); S.kfSelC = c.id; changed(); },
  kfOnly: function () { S.kfOnly = !S.kfOnly; S.fxvy = 0; S.fxSolo = null; draw(); },
  kfFold: function (g) { S.kfFold = S.kfFold || {}; S.kfFold[g] = !kfShut(g); draw(); },
  gfNext: function () { var m = gfMode(); GF_ACT.gfMode(m === 'v' ? 's' : m || 'v'); },
};
/** クリップの下の端に出す、キーフレームの位置の印（多いときは間引く） */
export function kfMarks(c, pps, w) {
  if (!c.kf || w < 24) return ''; var x = {}, n = 0;
  Object.keys(c.kf).forEach(function (p) { (c.kf[p] || []).forEach(function (k) { var q = Math.round((k.t - c.in) * pps); if (q >= 0 && q <= w && !x[q]) { x[q] = 1; n++; } }); });
  if (!n) return ''; var L = Object.keys(x).map(Number).sort(function (a, b) { return a - b; }), last = -9;
  return '<span class="kfmk" aria-hidden="true">' + L.filter(function (q) { if (q - last < 5) return false; last = q; return true; }).slice(0, 300).map(function (q) { return '<i style="left:' + q + 'px"></i>'; }).join('') + '</span>';
}
export function init() { Object.assign(ACT, K_ACT, GF_ACT, GD_ACT); }
