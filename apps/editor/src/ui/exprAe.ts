// @ts-nocheck
/* ================================================================
   式から読む、After Effects と同じ形のもの：thisComp・layer()・thisLayer・transform・effect()()・text.sourceText など。
   値の単位は AE に合わせる（位置はピクセルで左上が 0,0、拡大率は [横, 縦] の %）。どれも読むだけで、書き換えはできない。
   clip("…").x のような、このアプリの鍵でも読める（こちらは項目の欄に出ている単位のまま）
   ================================================================ */
import { Bag, Func, Host, Prop, bad, num, str, un } from '../core/expr';
import { applyS, invS } from '../core/link2';
import { is3d, isCam, isNull3 } from '../core/scene3';
import { isLight } from '../core/light3';
import { C, M, P, T, cEnd, progDur } from './project';
import { seqId, seqList } from '../core/seqs';
import { WORLD, aeMode, exprOn, find, known, nameOf, refVal } from './link';
import { simAt } from './fxMotion';
import { frameSec, seqWH } from './projectSettings';
import { srcDims } from './tracking';
import { boundsOf } from './canvasEdit';
import { baseOf, shownOrder } from './deco';
import { FXN_BY } from './fxNew';
import { kfName } from './fxkf';
import { KF_LABEL, UNIT_KEYS, UNIT_TITLE } from './pages/fx';
import { PROPS } from './pages/edit';

/** 1080p の画面での px を、いまの画面の px に直す倍率 */
export function pxK() { return seqWH()[1] / 1080; }
/** クリップの位置を持つ鍵 */
export function posKeys(c) { return isCam(c) || isLight(c) ? ['cx', 'cy', 'cz'] : isNull3(c) || is3d(c) ? ['x', 'y', 'z'] : ['x', 'y']; }
/** 項目の欄の値 → 画面のピクセル（左上が 0,0） */
export function toPx(k, v) { var z = seqWH(); return k === 'x' ? z[0] * (0.5 + v / 100) : k === 'y' ? z[1] * (0.5 + v / 100) : k === 'cx' ? z[0] / 2 + v * pxK() : k === 'cy' ? z[1] / 2 + v * pxK() : v * pxK(); }
export function fromPx(k, v) { var z = seqWH(); return k === 'x' ? (v / z[0] - 0.5) * 100 : k === 'y' ? (v / z[1] - 0.5) * 100 : k === 'cx' ? (v - z[0] / 2) / pxK() : k === 'cy' ? (v - z[1] / 2) / pxK() : v / pxK(); }
/** 幅・文字の大きさなど、px の項目か（位置は toPx で直す） */
export function isPx(k) { var p = PROPS[k.slice(k.indexOf('/') + 1)]; return !!p && p.unit === 'px' && !/^c[xyz]$/.test(k); }

/** 拡大率 100 % のときの大きさ（画面のピクセル） */
export function sizeOf(c) { var z = seqWH(); if (c.type !== 'media') return z; var d = srcDims(c) || z, s = Math.min(z[0] / d[0], z[1] / d[1]); return [d[0] * s, d[1] * s]; }
var timesOf = function (c, k) { return ((c.kf && c.kf[k]) || []).map(function (q) { return c.start + q.t - c.in; }); };
/** このアプリの鍵の項目。unit：AE の単位に直して返すか */
function prop(me, c, k, label, unit) { return new Prop(label || (WORLD[k] || kfName(k, KF_LABEL)), function (t) { var v = refVal(me, c, k, t); return unit ? unit(v) : isPx(k) ? v * pxK() : v; }, function () { return timesOf(c, k); }); }
function posProp(me, c) {
  var K = posKeys(c), kk = function () { return K.filter(function (k) { return timesOf(c, k).length; })[0] || K[0]; };
  return new Prop('位置', function (t) { return K.map(function (k) { return toPx(k, refVal(me, c, k, t)); }); }, function () { return timesOf(c, kk()); });
}
var fix = function (n, v) { return new Prop(n, function () { return v; }); };

/* ---------- トランスフォーム ---------- */
var TR = {
  position: posProp, xPosition: function (m, c) { var k = posKeys(c)[0]; return prop(m, c, k, '位置 X', function (v) { return toPx(k, v); }); }, yPosition: function (m, c) { var k = posKeys(c)[1]; return prop(m, c, k, '位置 Y', function (v) { return toPx(k, v); }); }, zPosition: function (m, c) { var k = posKeys(c)[2]; return k ? prop(m, c, k, '位置 Z', function (v) { return toPx(k, v); }) : fix('位置 Z', 0); },
  scale: function (m, c) { var d3 = is3d(c); return prop(m, c, 'scale', '拡大率', function (v) { return d3 ? [v, v, v] : [v, v]; }); }, rotation: function (m, c) { return prop(m, c, 'rot', '回転'); }, xRotation: function (m, c) { return prop(m, c, 'rx', '回転 X'); }, yRotation: function (m, c) { return prop(m, c, 'ry', '回転 Y'); }, opacity: function (m, c) { return prop(m, c, 'op', '不透明度'); },
  anchorPoint: function (m, c) { var z = sizeOf(c); return fix('アンカーポイント', is3d(c) ? [z[0] / 2, z[1] / 2, 0] : [z[0] / 2, z[1] / 2]); }, orientation: function () { return fix('方向', [0, 0, 0]); },
};
TR.zRotation = TR.rotationZ = TR.rotation; TR.rotationX = TR.xRotation; TR.rotationY = TR.yRotation;
/* 日本語版・英語版・内部の名前 */
var TRN = { 位置: 'position', Position: 'position', 'ADBE Position': 'position', 'X 位置': 'xPosition', 'Y 位置': 'yPosition', 'Z 位置': 'zPosition', 'X Position': 'xPosition', 'Y Position': 'yPosition', 'Z Position': 'zPosition', 'ADBE Position_0': 'xPosition', 'ADBE Position_1': 'yPosition', 'ADBE Position_2': 'zPosition', スケール: 'scale', 拡大率: 'scale', Scale: 'scale', 'ADBE Scale': 'scale', 回転: 'rotation', Rotation: 'rotation', 'ADBE Rotate Z': 'rotation', 'ADBE Rotate X': 'xRotation', 'ADBE Rotate Y': 'yRotation', 不透明度: 'opacity', Opacity: 'opacity', 'ADBE Opacity': 'opacity', アンカーポイント: 'anchorPoint', 'Anchor Point': 'anchorPoint', 'ADBE Anchor Point': 'anchorPoint' };
class Transform extends Host {
  kind = 'トランスフォーム'; constructor(me, c) { super(); this.me = me; this.c = c; }
  get(n) { return Object.hasOwn(TR, n) ? TR[n](this.me, this.c) : undefined; }
  invoke(a, x) { var n = str(a[0], x), k = Object.hasOwn(TRN, n) ? TRN[n] : n; return this.get(k) || bad('トランスフォームに「' + n + '」はありません'); }
}

/* ---------- エフェクト ---------- */
var ALIAS = { zsr: ['スライダー制御', 'Slider Control'], zag: ['角度制御', 'Angle Control'], zcx: ['チェックボックス制御', 'Checkbox Control'], fxblur: ['ブラー（ガウス）', 'Gaussian Blur', 'Fast Box Blur'], glow: ['グロー', 'Glow'], stShadow: ['ドロップシャドウ', 'Drop Shadow'], sharp: ['Sharpen'], fxmosaic: ['Mosaic'], rblur: ['ブラー（放射状）', 'Radial Blur'], lblur: ['Camera Lens Blur'], color: ['Lumetri カラー', 'Lumetri Color'] };
var CTL = /^(スライダー|角度|チェックボックス|値|状態|Slider|Angle|Checkbox|ADBE (Slider|Angle|Checkbox) Control-0001)$/;
function units(c) {
  var n = {}; return (c.type === 'media' || c.type === 'title' || c.type === 'adj' ? shownOrder(c, false) : []).map(function (u) {
    var b = baseOf(u), o = u === b ? c : (c.fxx && c.fxx[u]) || {}; n[b] = (n[b] || 0) + 1; return { u: u, b: b, own: FXN_BY[b] && FXN_BY[b].kind === 'ctl' ? o[b + 'N'] : '', no: n[b], names: [UNIT_TITLE[b]].concat(ALIAS[b] || []) };
  });
}
class Effect extends Host {
  kind = 'エフェクト'; constructor(me, c, q) { super(); this.me = me; this.c = c; this.q = q; }
  key(k) { return this.q.u === this.q.b ? k : this.q.u + '/' + k; }
  get(n) { var me = this; if (n === 'name') return this.q.own || this.q.names[0] + (this.q.no > 1 ? ' ' + this.q.no : ''); if (n === 'active' || n === 'enabled') return true; if (n === 'param') return new Func(function (a, x) { return me.invoke(a, x); }, 'param'); return undefined; }
  invoke(a, x) {
    var n = un(a[0], x), me = this.me, c = this.c, q = this.q, s = this, L = (UNIT_KEYS[q.b] || []).filter(function (k) { return known(c, s.key(k)); });
    if (FXN_BY[q.b] && FXN_BY[q.b].kind === 'ctl') { if (n === 1 || CTL.test(String(n)) || n === q.b + 'V') return prop(me, c, s.key(q.b + 'V')); }
    else { var k = typeof n === 'number' ? L[n - 1] : L.filter(function (k) { var l = String(kfName(k, KF_LABEL)); return k === n || l === n || n && l.slice(-String(n).length) === n; })[0]; if (k) return prop(me, c, s.key(k)); }
    return bad('エフェクト「' + this.get('name') + '」に、項目「' + n + '」がありません' + (L.length ? '（使える項目：' + L.map(function (k) { return kfName(k, KF_LABEL); }).slice(0, 8).join('・') + '）' : ''));
  }
}
function effect(me, c, a, x) {
  var n = un(a[0], x), L = units(c), q = typeof n === 'number' ? L[n - 1] : L.filter(function (u) { return u.own === n; })[0];
  if (!q && typeof n === 'string') { var m = /^(.*?)\s+(\d+)$/.exec(n); q = L.filter(function (u) { return u.names.indexOf(n) >= 0 && u.no === 1 || m && u.names.indexOf(m[1]) >= 0 && u.no === +m[2]; })[0]; }
  return q ? new Effect(me, c, q) : bad('「' + nameOf(c).slice(0, 20) + '」に、エフェクト「' + n + '」がありません');
}

/* ---------- テキスト ---------- */
function textProp(me, c) { return c.type === 'title' && c.st !== 'shape' ? new Prop('ソーステキスト', function (t) { return String(refVal(me, c, '@text', t)); }, undefined, { style: function () { return bad('テキストのスタイルの読み取りには対応していません'); } }) : bad('テロップ以外には、text.sourceText がありません'); }
var RC = new Map();
/* 絵の映っている範囲（拡大・回転する前の、クリップの左上からのピクセル） */
function rectOf(me, c, t) {
  var z = seqWH(), s = sizeOf(c); if (c.type !== 'title') return { top: 0, left: 0, width: s[0], height: s[1] };
  var o = Object.assign({}, c, { x: 0, y: 0, rot: 0, scale: 100, op: 100, zmpOn: 0, tin: null, tout: null, label: c.st === 'shape' ? c.label : String(refVal(me, c, '@text', t)) });
  ['fsz', 'ls', 'lh', 'spW', 'spH', 'spSW', 'spR'].forEach(function (k) { if (c.kf && c.kf[k] || exprOn(c, k)) o[k] = refVal(me, c, k, t); });
  ['kf', 'xpr', 'pa', 'pam', 'fxx', 'd3', 'ex'].forEach(function (k) { delete o[k]; }); var key = JSON.stringify(o) + z, b = RC.get(key);
  if (b === undefined) { b = boundsOf(o, z[0] / z[1], 1440); if (RC.size > 200) RC.clear(); RC.set(key, b); } if (!b) return { top: z[1] / 2, left: z[0] / 2, width: 0, height: 0 };
  return { top: b[1] * z[1], left: b[0] * z[0], width: b[2] * z[0], height: b[3] * z[1] };
}

/* ---------- クリップ（レイヤー） ---------- */
/** 上から順のクリップ（AE のレイヤー番号と同じ向き） */
function layers() { var at = {}; P.tracks.forEach(function (t, i) { at[t.id] = i; }); return P.clips.filter(function (c) { var t = T(c.tr); return t && t.kind === 'v' && c.type !== 'trans'; }).sort(function (a, b) { return at[a.tr] - at[b.tr] || a.start - b.start; }); }
var NOAE = ['sampleImage', 'audioLevels', 'timeRemap', 'mask', 'content', 'material', 'geometryOption', 'layerStyle', 'motionTracker', 'cameraOption', 'lightOption', 'pointOfInterest', 'zoom', 'footage'];
var SPACE = { toComp: [1, 0], toWorld: [1, 0], fromComp: [0, 0], fromWorld: [0, 0], toCompVec: [1, 1], toWorldVec: [1, 1], fromCompVec: [0, 1], fromWorldVec: [0, 1] };
var NAMES = ['active', 'enabled', 'index', 'name', 'inPoint', 'outPoint', 'startTime', 'width', 'height', 'hasVideo', 'hasAudio', 'audioActive', 'hasParent', 'parent', 'transform', 'effect', 'text', 'source', 'sourceText', 'sourceTime', 'sourceRectAtTime', 'marker'];
export class Layer extends Host {
  constructor(me, c) { super(); this.me = me; this.c = c; this.kind = 'クリップ「' + nameOf(c).slice(0, 20) + '」'; }
  get(n, x) {
    var c = this.c, me = this.me, m = c.m && M(c.m);
    if (Object.hasOwn(TR, n)) return TR[n](me, c);
    if (Object.hasOwn(SPACE, n)) return new Func(function (a, x) {
      if (is3d(c)) bad('3D のクリップでは、' + n + ' を使用できません'); var q = SPACE[n], p = un(a[0], x), t = a[1] == null ? x.T : num(a[1], x), s = simAt(c, t), z = seqWH(), w = sizeOf(c); if (!Array.isArray(p)) bad(n + ' には [x, y] を渡します'); var X = num(p[0], x), Y = num(p[1], x), k = 100 / z[1], r;
      var go = function (S, X, Y) { return q[0] ? (r = applyS(S, (X - w[0] / 2) * k, (Y - w[1] / 2) * k), [z[0] / 2 + r[0] / k, z[1] / 2 + r[1] / k]) : (r = applyS(S, (X - z[0] / 2) * k, (Y - z[1] / 2) * k), [w[0] / 2 + r[0] / k, w[1] / 2 + r[1] / k]); };
      var S = q[0] ? s : invS(s); if (!S) bad('大きさが 0 のため、' + n + ' を計算できません'); var o = go(S, X, Y); if (q[1]) { var b = go(S, 0, 0); o = [o[0] - b[0], o[1] - b[1]]; } return p.length > 2 ? o.concat(0) : o;
    }, n);
    switch (n) {
      case 'transform': return new Transform(me, c); case 'effect': return new Func(function (a, x) { return effect(me, c, a, x); }, n);
      case 'name': return nameOf(c); case 'index': return layers().findIndex(function (q) { return q.id === c.id; }) + 1; case 'inPoint': return c.start; case 'outPoint': return cEnd(c); case 'startTime': return c.start - c.in; case 'width': return sizeOf(c)[0]; case 'height': return sizeOf(c)[1];
      case 'active': return x.T >= c.start && x.T < cEnd(c) && !(T(c.tr) || {}).hide; case 'enabled': return !(T(c.tr) || {}).hide; case 'hasVideo': return true; case 'hasAudio': case 'audioActive': return !!(m && m.k === '映像');
      case 'hasParent': return !!(c.pa || c.par) && !!C(c.pa || c.par); case 'parent': var p = C(c.pa || c.par); return p ? new Layer(me, p) : bad('「' + nameOf(c).slice(0, 20) + '」に親がありません');
      case 'text': return new Bag('テキスト', { sourceText: function () { return textProp(me, c); } }); case 'sourceText': return textProp(me, c);
      case 'sourceRectAtTime': return new Func(function (a, x) { var r = rectOf(me, c, a[0] == null ? x.T : num(a[0], x)), o = {}; Object.keys(r).forEach(function (k) { o[k] = function () { return r[k]; }; }); return new Bag('範囲', o); }, n);
      case 'sourceTime': return new Func(function (a, x) { return c.in + ((a[0] == null ? x.T : num(a[0], x)) - c.start) * (+c.spd || 100) / 100; }, n);
      case 'source': return new Bag('素材', { name: function () { return m ? m.n : nameOf(c); }, width: function () { return (srcDims(c) || seqWH())[0]; }, height: function () { return (srcDims(c) || seqWH())[1]; }, duration: function () { return m && m.d || c.out - c.in; }, frameDuration: frameSec });
      case 'marker': return new Prop('マーカー', function () { return 0; });
    }
    if (NOAE.indexOf(n) >= 0) return bad('「' + n + '」には対応していません' + (n === 'audioLevels' ? '。音の大きさは audio( ) で読めます' : ''));
    /* このアプリの鍵（x・fsz・"zsr~2/zsrV" など）。位置は、項目の欄の単位（%）のまま */
    if (Object.hasOwn(WORLD, n) || known(c, n)) { var K = aeMode(); return new Prop(WORLD[n] || kfName(n, KF_LABEL), function (t) { var v = refVal(me, c, n, t); return K && isPx(n) ? v * pxK() : v; }, function () { return timesOf(c, n); }); }
    return undefined;
  }
  invoke(a, x) { var n = str(a[0], x); if (/^(Transform|トランスフォーム|ADBE Transform Group)$/.test(n)) return new Transform(this.me, this.c); var me = this.me, c = this.c; if (/^(Effects|エフェクト|ADBE Effect Parade)$/.test(n)) return new Func(function (a, x) { return effect(me, c, a, x); }, 'effect'); if (/^(Text|テキスト|ADBE Text Properties)$/.test(n)) return new Func(function () { return textProp(me, c); }); return bad('クリップに「' + n + '」はありません'); }
}

/* ---------- コンポジション（シーケンス） ---------- */
class Comp extends Host {
  constructor(me) { super(); this.me = me; this.kind = 'コンポジション'; }
  get(n, x) {
    var me = this.me, z = seqWH();
    switch (n) {
      case 'width': return z[0]; case 'height': return z[1]; case 'duration': return progDur(); case 'frameDuration': return frameSec(); case 'numLayers': return layers().length; case 'displayStartTime': return 0; case 'pixelAspect': return 1; case 'bgColor': return [0, 0, 0, 1]; case 'shutterAngle': return 180; case 'shutterPhase': return -90; case 'ntscDropFrame': return false;
      case 'name': return (seqList(P).filter(function (q) { return q.id === seqId(P); })[0] || {}).name || '';
      case 'activeCamera': var k = layers().filter(function (c) { return isCam(c) && x.T >= c.start && x.T < cEnd(c); })[0]; return k ? new Layer(me, k) : bad('この時刻には、カメラがありません');
      case 'marker': var K = (P.marks || []).slice().sort(function (a, b) { return a.t - b.t; }); return new Prop('マーカー', function () { return 0; }, function () { return K.map(function (q) { return q.t; }); }, {}, function (i) { return { comment: K[i].n || K[i].name || '', duration: 0 }; });
      case 'layer': return new Func(function (a, x) {
        var q = un(a[0], x), L = layers(), c;
        if (q instanceof Layer) { var i = L.findIndex(function (y) { return y.id === q.c.id; }); c = L[i + (a[1] == null ? 0 : Math.round(num(a[1], x)))]; if (!c) bad('となりのクリップがありません'); }
        else if (typeof q === 'number') { c = L[Math.round(q) - 1]; if (!c) bad(Math.round(q) + ' 番目のクリップがありません（' + L.length + ' 個）'); } else c = find(str(q, x)) || bad('クリップ「' + str(q, x) + '」が見つかりません');
        return new Layer(me, c.id === me.id ? me : c);
      }, n);
    }
    return undefined;
  }
}
/** 式の中の名前 → 中身。me は式を付けたクリップ */
export function aeGlobal(me, n, x) {
  if (n.slice(0, 5) === 'clip:') { var c = find(n.slice(5)); return c ? new Layer(me, c.id === me.id ? me : c) : bad('参照しているクリップ「' + n.slice(5) + '」が見つかりません'); }
  switch (n) {
    case 'thisLayer': return new Layer(me, me); case 'thisComp': return new Comp(me);
    case 'thisProject': return new Bag('プロジェクト', { name: function () { return P.name || ''; }, bitsPerChannel: function () { return 8; } });
    case 'comp': return new Func(function (a, x) { var q = new Comp(me), s = str(a[0], x); return s === q.get('name', x) ? q : bad('シーケンス「' + s + '」は開いていません。読めるのは、いま開いているシーケンスだけです'); }, n);
    case 'footage': return bad('footage( ) には対応していません');
  }
  /* AE では、自分のクリップの項目を thisLayer. なしで書ける */
  return Object.hasOwn(TR, n) || Object.hasOwn(SPACE, n) || NAMES.indexOf(n) >= 0 || NOAE.indexOf(n) >= 0 ? new Layer(me, me).get(n, x) : undefined;
}
