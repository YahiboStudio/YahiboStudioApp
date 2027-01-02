// @ts-nocheck
/* ================================================================
   式（エクスプレッション）と、ほかの値への連動の計算。式の読み取りは core/expr.ts、画面は ui/exprEd.ts。
   持ち方：c.xpr = { 項目の鍵: 式 }（重ねたエフェクトは 'stShadow~2/shX' の形）、c.xpo = { 鍵: 1 } は無効にしているもの、c.xsd は乱数の種。
   core/keyframes.ts の valueAt・core/scene3.ts の num3 から呼ばれるので、プレビュー・選択の枠・3D・書き出しのどれも同じ値になる
   ================================================================ */
import { KF_DEF, rawAt, setExprHook } from '../core/keyframes';
import { ExprError, compile } from '../core/expr';
import { seedOf } from '../core/link2';
import { simplify } from '../core/pix';
import { C, M, P, cEnd } from './project';
import { xprKeys } from './fxkf';
import { simAt } from './fxMotion';
import { audioLevel } from './fxAudio';
import { FXN_DEF } from './fxNew';
import { PROPS, propVal } from './pages/edit';
import { frameSec, seqWH } from './projectSettings';

/** 画面での位置・大きさ・回転（親・揺れなどを含む）。式から読むだけ */
export var WORLD = { worldX: '画面上の位置 X', worldY: '画面上の位置 Y', worldScale: '画面上の拡大率', worldRot: '画面上の回転' };
var ALIAS = { rotation: 'rot', opacity: 'op' };
var tail = function (k) { return k.slice(k.indexOf('/') + 1); };
/** クリップの名前 */
export function nameOf(c) { var m = c && c.m && M(c.m); return (c.type === 'title' ? String(c.label || 'テロップ').split('\n')[0] : c.label || (m ? m.n : '')) || 'クリップ'; }

/** 式を掛ける前の値（キーフレームの動きを含む） */
export function rawOf(c, k, T, def) {
  if (c.kf && c.kf[k] && c.kf[k].length) return rawAt(c, k, T);
  var i = k.indexOf('/'), v;
  if (i > 0) { var o = c.fxx && c.fxx[k.slice(0, i)]; v = o && o[tail(k)]; } else v = c[k];
  if (v != null && v !== '' && !isNaN(+v)) return +v;
  if (def != null) return def; if (KF_DEF[k] != null) return KF_DEF[k];
  var p = tail(k); if (PROPS[p]) return i > 0 ? +PROPS[p].def : +propVal(c, k); return +FXN_DEF[p] || 0;
}
/* 読める項目か */
function known(c, k) { var p = tail(k), i = k.indexOf('/'); if (i > 0 && !(c.fxx && c.fxx[k.slice(0, i)])) return false; return !!PROPS[p] || KF_DEF[p] != null || FXN_DEF[p] != null && !isNaN(+FXN_DEF[p]) || !!(c.kf && c.kf[k] && typeof c.kf[k][0].v === 'number'); }

var STACK = [], MEMO = new Map();
function find(id) { return C(id) || P.clips.filter(function (c) { return nameOf(c) === id; })[0] || null; }
function refVal(me, id, k, t) {
  var c = id == null ? C(me.id) || me : id === me.id ? me : find(id); if (!c) throw new ExprError('参照しているクリップ「' + id + '」が見つかりません');
  k = Object.hasOwn(ALIAS, k) ? ALIAS[k] : k;
  var mk = c.id + '|' + k + '|' + t; if (MEMO.has(mk)) return MEMO.get(mk); var v;
  if (Object.hasOwn(WORLD, k)) {
    if (STACK.indexOf(c.id + '|' + k) >= 0) throw new ExprError('式の参照が一周しています'); STACK.push(c.id + '|' + k);
    try { var s = simAt(c, t), z = seqWH(); v = k === 'worldX' ? s[0] * z[1] / z[0] : k === 'worldY' ? s[1] : k === 'worldScale' ? s[2] * 100 : s[3]; } finally { STACK.pop(); }
  } else if (!known(c, k)) throw new ExprError('「' + nameOf(c) + '」に、項目「' + k + '」がありません');
  else v = c.xpr && c.xpr[k] && !(c.xpo && c.xpo[k]) ? calc(c, k, t) : rawOf(c, k, t);
  if (STACK.length) { if (MEMO.size > 4000) MEMO.clear(); MEMO.set(mk, v); } return v;
}
/** 式を計算する（誤りは ExprError）。src を渡すと、保存していない式を試せる */
export function calc(c, k, T, src, def) {
  var me = c.id + '|' + k; if (STACK.indexOf(me) >= 0) throw new ExprError('式の参照が一周しています'); if (STACK.length > 32) throw new ExprError('式の参照が深すぎます');
  if (!STACK.length) MEMO.clear(); STACK.push(me);
  try {
    var X = compile(src == null ? c.xpr[k] : src), z = seqWH(), L = (c.kf && c.kf[k]) || [];
    return X.run({ T: T, raw: function (t) { return rawOf(c, k, t, def); }, keys: function () { return L.map(function (q) { return c.start + q.t - c.in; }); }, in: c.start, out: cEnd(c), fps: 1 / frameSec(), width: z[0], height: z[1],
      seed: (c.xsd != null ? c.xsd : seedOf(String(c.id))) + seedOf(k) / 7, ref: function (id, q, t) { return refVal(c, id, q, t); }, audio: function (t, s) { return Math.min(1, audioLevel(t, 0, s)); } });
  } finally { STACK.pop(); }
}
/* 計算できない式は、掛ける前の値のまま（再生・書き出しは止めない）。誤りの内容は、項目の欄に出す */
setExprHook(function (c, k, T, def) { try { return calc(c, k, T, null, def); } catch (e) { return rawOf(c, k, T, def); } });
/** 項目の欄に出すもの：{ src, on, v 今の値, err, base 元の値も使う式か } */
export function exprInfo(c, k, T) { var s = c && c.xpr && c.xpr[k]; if (!s) return null; var o = { src: s, on: !(c.xpo && c.xpo[k]), v: 0, err: '', base: false }; try { o.base = compile(s).value; o.v = calc(c, k, T); } catch (e) { o.err = e.message; } return o; }

/** 式を入れる（空なら削除） */
export function setExpr(c, k, src) {
  src = String(src || '').trim(); var x = Object.assign({}, c.xpr), o = Object.assign({}, c.xpo); delete o[k];
  if (src) { x[k] = src; if (c.xsd == null) c.xsd = seedOf(String(c.id)); } else delete x[k];
  if (Object.keys(x).length) c.xpr = x; else { delete c.xpr; delete c.xsd; } if (Object.keys(o).length) c.xpo = o; else delete c.xpo;
}
/** 参照を書く形 */
export function refText(id, k) { return 'clip("' + id + '")' + (/^[A-Za-z]\w*$/.test(k) ? '.' + k : '["' + k + '"]'); }
/** 親・式でつながっているクリップの内容（先読みのコマが古くなったかを調べる鍵） */
export function linkedTo(c) {
  var seen = {}, out = [], go = function (id) { if (seen[id]) return; seen[id] = 1; var q = find(id); if (!q) return; if (q !== c) out.push(q); if (q.pa) go(q.pa); Object.keys(q.xpr || {}).forEach(function (k) { try { compile(q.xpr[k]).refs.forEach(go); } catch (e) { /* 誤りのある式 */ } }); };
  go(c.id); return out;
}

/* ---------- 書き出し・「キーフレームに変換」 ---------- */
function bakeKey(c, src, k, fps) {
  var n = Math.max(1, Math.ceil((c.out - c.in) * fps)), v = [], i; for (i = 0; i <= n; i++) v.push(src(i / fps)); /* 端数のあるクリップでも等間隔に調べ、最後の点だけ終わりの時刻に置き直す */
  var mx = v.reduce(function (a, b) { return Math.max(a, Math.abs(b)); }, 0), tol = Math.min(0.01, Math.max(1e-6, mx * 2e-4)), at = simplify(v, tol), kf = Object.assign({}, c.kf); delete kf[k];
  if (at.length === 2 && Math.abs(v[at[0]] - v[at[1]]) <= tol) {
    var j = k.indexOf('/'), q = +v[0].toFixed(4); if (j < 0) c[k] = q; else if (c.fxx && c.fxx[k.slice(0, j)]) { c.fxx = Object.assign({}, c.fxx); c.fxx[k.slice(0, j)] = Object.assign({}, c.fxx[k.slice(0, j)]); c.fxx[k.slice(0, j)][tail(k)] = q; }
  } else kf[k] = at.map(function (q) { return { t: +(c.in + Math.min(q / fps, c.out - c.in)).toFixed(5), v: +(q === n ? src(c.out - c.in) : v[q]).toFixed(4) }; });
  if (Object.keys(kf).length) c.kf = kf; else delete c.kf;
}
/** 式を、1 フレームごとの値のキーフレームに直したクリップ（もとのクリップは変えない） */
export function bakeExprs(clips, fps) {
  return clips.map(function (c) {
    var K = xprKeys(c); if (!K.length) return c; var o = Object.assign({}, c);
    /* 「繰り返し」は書き出す前に、ほかのキーフレームも含めて実際の動きに直す（式の結果まで繰り返さないように） */
    if (+c.kfRep > 0 && c.kf) { Object.keys(c.kf).forEach(function (k) { if (K.indexOf(k) < 0 && c.kf[k] && c.kf[k].length && typeof c.kf[k][0].v === 'number') bakeKey(o, function (t) { return rawAt(c, k, c.start + t); }, k, fps); }); delete o.kfRep; }
    K.forEach(function (k) { bakeKey(o, function (t) { try { return calc(c, k, c.start + t); } catch (e) { return rawOf(c, k, c.start + t); } }, k, fps); });
    delete o.xpr; delete o.xpo; delete o.xsd; return o;
  });
}
/** 1 つの項目の式を、キーフレームに変換する */
export function exprToKf(c, k) { bakeKey(c, function (s) { return calc(c, k, c.start + s); }, k, 1 / frameSec()); setExpr(c, k, ''); }
