// @ts-nocheck
/* ================================================================
   再生速度（映像・音声のクリップ）の操作。計算は core/speed.ts
   リンクしている映像と音声は、一緒に変える
   ================================================================ */
import { P, M, cEnd } from './project';
import { S } from './state';
import { locked, primary } from './editOps';
import { addRemap, dropRemap, freezeRemap, hasRemap, reverseRemap, anchorHead, clipAt, mediaAt, rateAt, setConstSpeed } from '../core/speed';
import { setValue } from '../core/keyframes';
import { ACT } from './actions';
import { changed, mark } from './store';
import { toast } from './menus';
import { fxClip } from './pages/fx';

/** 再生速度を変えられるクリップ（映像・音声・テイク） */
export function speedable(c) { var m = c && c.type === 'media' && M(c.m); return !!(m && (m.k === '映像' || m.k === '音声' || m.k === 'テイク')); }
function group(c) { return c.link ? P.clips.filter(function (x) { return x.link === c.link && speedable(x); }) : [c]; }

/** 速さを v（%）にする。キーフレームがあれば再生ヘッドの位置のキーフレームの値、なければクリップ全体の速さ（長さも変わる） */
export function setSpeed(c, v) {
  if (hasRemap(c)) return;
  var x = c, L = group(c), ids = {};
  L.forEach(function (y) { ids[y.id] = 1; });
  if (x.kf && x.kf.spd && x.kf.spd.length) { anchorHead(x); setValue(x, 'spd', S.t.edit, v); clampEnd(x); mirrorSpeed(x); return; }
  var r1 = rateAt(x, x.in), r2 = Math.max(0.1, Math.min(10, v / 100)), a = x.in;
  /* 長さの上限：同じトラックの次のクリップまで（リンクしたクリップのトラックも）、素材の終わりまで */
  var lim = Infinity;
  L.forEach(function (y) {
    var nx = P.clips.filter(function (z) { return z.tr === y.tr && !ids[z.id] && z.start >= cEnd(y) - 1e-6; }).reduce(function (s0, z) { return Math.min(s0, z.start); }, Infinity);
    lim = Math.min(lim, nx - y.start);
  });
  var m = M(x.m);
  if (m && m.d) lim = Math.min(lim, Math.max(0.05, (m.d - mediaAt(x, a)) / r2));
  setConstSpeed(x, v, lim);
  /* 追跡の点（クリップの秒）も、同じ絵に付いたままにする */
  var k = r1 / r2;
  if (x.track && x.track.pts) x.track.pts = x.track.pts.map(function (q) { var r = q.slice(); r[0] = +(a + (q[0] - a) * k).toFixed(4); return r; });
  mirrorSpeed(x, k);
}
function sig(c) { return JSON.stringify([c.spd, c.sa, c.kf && c.kf.spd, c.kf && c.kf.trm]); }
/**
 * リンクしている映像と音声の速さをそろえる（c の速さを、ほかのクリップに写す）。
 * k：一定の速さを変えたときの長さの倍率（ほかのクリップのキーフレームの時刻も同じ倍率にする）
 */
export function mirrorSpeed(c, k) {
  if (!c || !c.link || !speedable(c)) return;
  var s0 = sig(c);
  group(c).forEach(function (x) {
    if (x === c || sig(x) === s0) return;
    if (k && x.kf) Object.keys(x.kf).forEach(function (p) { if (p !== 'spd' && p !== 'trm' && x.kf[p]) x.kf[p] = x.kf[p].map(function (q) { return Object.assign({}, q, { t: +(x.in + (q.t - x.in) * k).toFixed(4) }); }); });
    if (c.spd != null) x.spd = c.spd; else delete x.spd;
    if (c.sa) x.sa = [c.sa[0] + (x.in - c.in), c.sa[1] + (x.in - c.in)]; else delete x.sa;
    if (c.kf && c.kf.spd) { x.kf = x.kf || {}; x.kf.spd = c.kf.spd.map(function (q) { return Object.assign({}, q, { t: q.t + (x.in - c.in) }); }); }
    else if (x.kf) { delete x.kf.spd; if (!Object.keys(x.kf).length) delete x.kf; }
    if (c.kf && c.kf.trm) { x.kf = x.kf || {}; x.kf.trm = c.kf.trm.map(function (q) { return Object.assign({}, q, { t: q.t + (x.in - c.in) }); }); }
    else if (x.kf) { delete x.kf.trm; if (!Object.keys(x.kf).length) delete x.kf; }
    x.out = x.in + (c.out - c.in);
  });
}
/** 編集のたび（store.ts の changed）：選んでいるクリップの速さを、リンクしたクリップに写す */
export function mirrorSel() { var c = primary(); if (c && speedable(c)) { clampEnd(c); mirrorSpeed(c); } }
/** 速くして素材の終わりを越えたら、クリップの終わりを素材の終わりにする */
export function clampEnd(c) {
  var m = M(c.m); if (!m || !m.d || hasRemap(c) || !(c.kf && c.kf.spd || c.spd)) return;
  if (mediaAt(c, c.out) > m.d + 0.01) c.out = +Math.max(c.in + 0.05, clipAt(c, m.d)).toFixed(6);
}
/** 速さのキーフレームを変える前に呼ぶ（頭の絵を動かさない） */
export function speedKfPrep(c, p) { if (p === 'spd' && c) group(c).forEach(anchorHead); }


/* ---------- タイムリマップ ---------- */
/** タイムリマップを付けられるか（映像のクリップ。ネストしたシーケンスも） */
export function remappable(c) { var m = c && c.type === 'media' && M(c.m); return !!(m && m.k === '映像' && !c.nt); }
function target(v) { var c = v ? P.clips.filter(function (x) { return x.id === v; })[0] : S.page === 'fx' ? fxClip() : primary(); if (c && !remappable(c) && c.link) c = P.clips.filter(function (x) { return x.link === c.link && remappable(x); })[0]; return c; }
/* リンクした音声へ写せるのは、両方が同じ範囲を映しているときだけなので、付ける前にそろっているかは mirrorSpeed が in の差で直す */
function remap(v, fn, msg) {
  var c = target(v); if (!remappable(c)) return toast('映像のクリップを選択してください'); if (locked(c)) return toast('ロックされたトラックのクリップです');
  mark(); fn(c, (M(c.m) || {}).d || Infinity); mirrorSpeed(c); S.kfProp = hasRemap(c) ? 'trm' : 'x'; changed(); if (msg) toast(typeof msg === 'function' ? msg(c) : msg);
}
export function init() {
  ACT.trmTog = function (v) { remap(v, function (c, d) { if (hasRemap(c)) dropRemap(c); else addRemap(c, d); }, function (c) { return hasRemap(c) ? 'タイムリマップを追加しました。「時間」のキーフレームで、表示する位置を調整できます' : 'タイムリマップを解除しました'; }); };
  ACT.trmRev = function (v) { remap(v, function (c, d) { reverseRemap(c, d); }, function (c) { return '再生する向きを逆にしました' + (c.link ? '。逆再生の間、音声は出力されません' : ''); }); };
  ACT.trmFrz = function (v) { remap(v, function (c) { var s = Math.max(c.in, Math.min(c.out - 1e-3, c.in + (S.t.edit - c.start))); freezeRemap(c, s); }, 'クリップ全体を、再生ヘッドの位置のフレームで静止しました'); };
  /* 再生ヘッドの位置で、しばらく止める：同じ値のキーフレームを 2 つ置き、後ろを 1 秒ずらす（クリップも 1 秒伸ばす） */
  ACT.trmHold = function (v) {
    var W = 1, c0 = target(v); if (!remappable(c0)) return toast('映像のクリップを選択してください'); var s = c0.in + (S.t.edit - c0.start); if (s <= c0.in + 0.02 || s >= c0.out - 0.02) return toast('静止する位置に、再生ヘッドを移動してください');
    remap(c0.id, function (c, d) {
      addRemap(c, d); var x = +mediaAt(c, s).toFixed(4), L = c.kf.trm, a = L.filter(function (q) { return q.t < s - 0.004; }), b = L.filter(function (q) { return q.t > s + 0.004; }), at = a[a.length - 1];
      /* 曲線の途中で切るときは、形が変わらないように、直線に近い短い区間に直す */
      if (at && b.length && at.e && at.e !== 'linear') { var add = function (p, q) { var o = []; for (var t = p + 1 / 15; t < q - 0.02; t += 1 / 15) o.push({ t: +t.toFixed(5), v: +mediaAt(c, t).toFixed(4), e: 'linear' }); return o; }, l2 = add(at.t, s), r2 = add(s, b[0].t); at.e = 'linear'; a = a.concat(l2); b = r2.concat(b); }
      c.kf.trm = a.concat([{ t: +s.toFixed(5), v: x, e: 'linear' }, { t: +(s + W).toFixed(5), v: x, e: 'linear' }], b.map(function (q) { return Object.assign({}, q, { t: +(q.t + W).toFixed(5) }); }));
      var nx = P.clips.filter(function (z) { return z !== c && z.start >= cEnd(c) - 1e-6 && (z.tr === c.tr || c.link && P.clips.some(function (y) { return y.link === c.link && y.tr === z.tr; })); }).reduce(function (q, z) { return Math.min(q, z.start); }, Infinity);
      c.out = +(c.in + Math.min(c.out - c.in + W, nx - c.start)).toFixed(6);
    }, '再生ヘッドの位置に、1 秒の静止を追加しました');
  };
}
/** 右クリックのメニュー */
export function timeCx(c) {
  if (!remappable(c)) return []; var at = S.t.edit > c.start + 0.02 && S.t.edit < cEnd(c) - 0.02;
  return [[hasRemap(c) ? 'タイムリマップを解除' : 'タイムリマップを追加', 'trmTog@' + c.id], ['逆再生', 'trmRev@' + c.id], ['再生ヘッドの位置に静止を追加（1 秒）', 'trmHold@' + c.id, '', '', !at], ['クリップ全体を再生ヘッドの位置で静止', 'trmFrz@' + c.id, '', '', !at], '-'];
}
