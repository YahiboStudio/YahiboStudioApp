// @ts-nocheck
/* ================================================================
   選択範囲の追跡（段階 4）
   - 選択範囲の「前方へ追う」「後方へ追う」：その時刻の範囲（回転していれば、それを囲む四角）を最初の四角にして追う（tracking.ts と同じ HOST.track）
   - 追った結果は、選択範囲ごとに slTk に持つ：{ pts: [[時刻, 位置 X, 位置 Y, 幅, 高さ, 回転], …]（値は選択範囲と同じ単位）, d: 細かさ }
     時刻はキーフレームと同じ（クリップの素材の秒）
   - キーフレームは、追ったフレームすべてではなく、動きが変わるところだけに置く（直線で表せる点を省く）。
     細かさ（少なめ・標準・細かく）を変えると、もう一度追わなくても置き直す
   ================================================================ */
import { C, M } from './project';
import { S } from './state';
import { changed, mark } from './store';
import { HOST } from './desktop';
import { toast, ask } from './menus';
import { draw } from './render';
import { tc } from './util';
import { ps } from './projectSettings';
import { fpsNum } from './exporter';
import { srcTime } from '../core/keyframes';
import { clipAt, mediaAt, timeOfMedia } from '../core/speed';
import { aiHas } from './aiParts';
import { dv, paramsOf } from './deco';
import { fxEval } from './fxkf';
import { TRK, srcDims, isVideoClip } from './tracking';
import { uid } from './project';
import { thinTrack } from '../core/selThin';

/** 細かさ：[値, 名前, 位置・大きさの許容のずれ（%）, 回転の許容のずれ（度）] */
export var SEL_DETAIL = [['low', '少なめ', 1, 1], ['mid', '標準', 0.5, 0.5], ['high', '細かく', 0.2, 0.2]];
var KEYS = ['slX', 'slY', 'slW', 'slH', 'slR'];

/** キーフレームの名前（主の選択範囲は slX、2 つ目からは 'sel~2/slX'） */
function kfName(key, k) { return key === 'sel' ? k : key + '/' + k; }
/** その時刻の選択範囲の値 */
function evalSel(c, key, t) { var e = fxEval(c, t); return key === 'sel' ? e : (e.fxx && e.fxx[key]) || {}; }
/** 追えるか（デスクトップ版の映像のクリップで、自動選択でない） */
export function selTrackable(c, p) { return !!(HOST && HOST.track && isVideoClip(c) && dv(p, 'slS') !== 'auto'); }
/** 追っているのが、この選択範囲か */
export function selTracking(c, key) { var j = TRK.job; return !!(j && j.cid === c.id && j.sel && j.sel.key === key); }

/** 追い始める（back：再生ヘッドからクリップの頭へ） */
export function selTrackStart(c, key, back) {
  if (!HOST || !HOST.track || !c) return;
  if (TRK.job) return toast('追跡中です');
  var p = paramsOf(c, key); if (!p || !isVideoClip(c)) return;
  var m = M(c.m), s = srcTime(c, S.t.edit), v = evalSel(c, key, S.t.edit), d = srcDims(c), ar = d[0] / d[1];
  var x = dv(v, 'slX'), y = dv(v, 'slY'), w = Math.max(0.5, dv(v, 'slW')), hh = Math.max(0.5, dv(v, 'slH')), r = dv(v, 'slR');
  /* 回っていれば、それを囲む四角（画面の px で回してから、絵に対する割合に戻す） */
  var a = r * Math.PI / 180, wp = w / 100 * ar, hp = hh / 100;
  var bw = (Math.abs(wp * Math.cos(a)) + Math.abs(hp * Math.sin(a))) / ar, bh = Math.abs(wp * Math.sin(a)) + Math.abs(hp * Math.cos(a));
  var u = 0.5 + x / 100, vv = 0.5 + y / 100;
  var l = Math.max(0, u - bw / 2), t0 = Math.max(0, vv - bh / 2), rr = Math.min(1, u + bw / 2), b = Math.min(1, vv + bh / 2);
  if (rr - l < 0.005 || b - t0 < 0.005) return toast('選択範囲が画面の外にあります');
  var vit = S.trMethod === 'vit' && aiHas('vit'), id = uid('trk'), pose = S.trPose !== false;
  TRK.job = { id: id, cid: c.id, p: 0, back: !!back, s0: 1, a0: 0, sel: { key: key, x: x, y: y, w: w, h: hh, r: r, u: u, v: vv, pose: pose } };
  HOST.track.start({ id: id, path: m.path, at: mediaAt(c, s), box: [l, t0, rr - l, b - t0], until: mediaAt(c, back ? c.in : c.out), back: !!back, fps: fpsNum(ps().fps), ar: ar, pose: pose, method: vit ? 'vit' : undefined })
    .then(function () { draw(); }).catch(function (e) { TRK.job = null; toast(String(e)); draw(); });
}

/** 追い終わった（tracking.ts の onJob から）。pts：[時刻（クリップの素材の秒）, u, v, 倍率, 回転] */
export function selTrackDone(j, e) {
  var c = C(j.cid), q = j.sel; if (!c) { draw(); return; }
  var p = paramsOf(c, q.key); if (!p) { draw(); return; }
  var pts = (e.data.pts || []).map(function (a) {
    var t = +clipAt(c, a[0]).toFixed(4), u = a[1], v = a[2], k = q.pose && a.length > 3 ? a[3] : 1, rot = q.pose && a.length > 4 ? a[4] : 0;
    /* 追い始めの中心からのずれを、選択範囲の位置に足す（範囲の中心と、追う四角の中心は同じ） */
    return [t, +(q.x + (u - q.u) * 100).toFixed(3), +(q.y + (v - q.v) * 100).toFixed(3), +(q.w * k).toFixed(3), +(q.h * k).toFixed(3), +(q.r + rot).toFixed(2)];
  }).sort(function (a, b) { return a[0] - b[0]; });
  if (!pts.length) { toast('追跡できませんでした'); draw(); return; }
  mark();
  /* 前の結果のうち、今回追った範囲は置き換える */
  var lo = pts[0][0], hi = pts[pts.length - 1][0], old = p.slTk && p.slTk.pts || [];
  p.slTk = { pts: old.filter(function (a) { return a[0] < lo - 1e-4 || a[0] > hi + 1e-4; }).concat(pts).sort(function (a, b) { return a[0] - b[0]; }), d: p.slTk && p.slTk.d || 'mid' };
  thin(c, q.key, lo, hi);
  changed();
  if (e.data.lost != null) toast('対象を見失いました（' + tc(timeOfMedia(c, e.data.lost)) + '）。範囲を合わせ直すと、続きから追跡できます');
  else toast('追跡しました（' + pts.length + ' フレーム・キーフレーム ' + kfCount(c, q.key) + ' 個）');
}

function detail(p) { var d = p && p.slTk && p.slTk.d; return SEL_DETAIL.filter(function (x) { return x[0] === d; })[0] || SEL_DETAIL[1]; }
/** 追った結果から、キーフレームを置く（lo〜hi の範囲。省くと追った範囲すべて）。範囲の中の前のキーフレームは置き換える */
function thin(c, key, lo, hi) {
  var p = paramsOf(c, key), L = p && p.slTk && p.slTk.pts || []; if (L.length < 2) return;
  if (lo == null) { lo = L[0][0]; hi = L[L.length - 1][0]; }
  var R = L.filter(function (a) { return a[0] >= lo - 1e-4 && a[0] <= hi + 1e-4; }), dt = detail(p);
  c.kf = c.kf || {};
  var r = thinTrack(R, dt[2], dt[3]);
  KEYS.forEach(function (k) {
    var name = kfName(key, k), keep = (c.kf[name] || []).filter(function (f) { return f.t < lo - 1e-4 || f.t > hi + 1e-4; });
    /* 動かない値（大きさ・回転を追わなかったとき）は、キーフレームを置かない */
    if (!r.kf[k]) { if (!keep.length) { delete c.kf[name]; if (r.still[k] != null) p[k] = r.still[k]; return; } r.kf[k] = [{ t: lo, v: r.still[k] }, { t: hi, v: r.still[k] }]; }
    c.kf[name] = keep.concat(r.kf[k]).sort(function (a, b) { return a.t - b.t; });
  });
  p.slTk.sig = sig(c, key);
}
/** キーフレームの写し（置いたあとに手で直したかを見る） */
function sig(c, key) { return KEYS.map(function (k) { return JSON.stringify((c.kf && c.kf[kfName(key, k)]) || []); }).join('|'); }
/** 追った範囲のキーフレームの数（時刻が同じものは 1 つ） */
export function kfCount(c, key) {
  var p = paramsOf(c, key), L = p && p.slTk && p.slTk.pts || []; if (!L.length) return 0;
  var lo = L[0][0], hi = L[L.length - 1][0], set = {};
  KEYS.forEach(function (k) { ((c.kf && c.kf[kfName(key, k)]) || []).forEach(function (f) { if (f.t >= lo - 1e-4 && f.t <= hi + 1e-4) set[f.t.toFixed(3)] = 1; }); });
  return Object.keys(set).length;
}
/** 追跡の状態：{ n: 追ったフレームの数, k: キーフレームの数, a・b: 範囲（タイムラインの秒） } か null */
export function selTrackInfo(c, key) {
  var p = paramsOf(c, key), L = p && p.slTk && p.slTk.pts || []; if (L.length < 2) return null;
  return { n: L.length, k: kfCount(c, key), a: c.start + (L[0][0] - c.in), b: c.start + (L[L.length - 1][0] - c.in), d: detail(p)[0] };
}
/** 細かさを変えて、キーフレームを置き直す。手で直したキーフレームがあれば、先に確かめる */
export function selDetail(c, key, d) {
  var p = paramsOf(c, key); if (!p) return;
  var go = function () { mark(); p.slTk = p.slTk || { pts: [] }; p.slTk.d = d; thin(c, key); changed(); draw(); };
  if (!p.slTk || !p.slTk.pts || p.slTk.pts.length < 2) { mark(); p.slTk = { pts: [], d: d }; changed(); draw(); return; }
  if (p.slTk.sig && p.slTk.sig !== sig(c, key)) return ask('キーフレームを置き直しますか？', '追跡した範囲のキーフレームを手で変更しています。置き直すと、その変更は失われます。', '置き直す', go);
  go();
}
/** 追跡の結果を消す（キーフレームはそのまま残す） */
export function selTrackClear(c, key) { var p = paramsOf(c, key); if (!p || !p.slTk) return; mark(); delete p.slTk; changed(); draw(); }
