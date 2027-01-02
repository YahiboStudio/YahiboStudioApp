// @ts-nocheck
/* ================================================================
   式（エクスプレッション）と、ほかの値への連動の計算。式の読み取りは core/expr.ts、画面は ui/exprEd.ts。
   持ち方：c.xpr = { 項目の鍵: 式 }（重ねたエフェクトは 'stShadow~2/shX' の形）、c.xpo = { 鍵: 1 } は無効にしているもの、c.xsd は乱数の種。
   core/keyframes.ts の valueAt・core/scene3.ts の num3 から呼ばれるので、プレビュー・選択の枠・3D・書き出しのどれも同じ値になる
   ================================================================ */
import { KF_DEF, rawAt, setExprHook } from '../core/keyframes';
import { ExprError, compile } from '../core/expr';
import { is3d } from '../core/scene3';
import { aeGlobal, fromPx, isPx, posKeys, pxK, sizeOf, toPx } from './exprAe';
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
export function known(c, k) { var p = tail(k), i = k.indexOf('/'); if (i > 0 && !(c.fxx && c.fxx[k.slice(0, i)])) return false; return Object.hasOwn(PROPS, p) || Object.hasOwn(KF_DEF, p) || Object.hasOwn(FXN_DEF, p) && !isNaN(+FXN_DEF[p]) || !!(c.kf && Object.hasOwn(c.kf, k) && c.kf[k][0] && typeof c.kf[k][0].v === 'number'); }
/** 有効な式が付いているか */
export function exprOn(c, k) { return !!(c.xpr && c.xpr[k]) && !(c.xpo && c.xpo[k]); }

/* 特別な鍵：'@pos' は位置をまとめた式（[x, y]、3D は [x, y, z]。単位はいつも AE と同じピクセル）、'@text' はテロップの文字（ソーステキスト） */
export var POS = '@pos', TEXT = '@text', AXIS = { x: 0, y: 1, z: 2 };
var STACK = [], MEMO = new Map();
/** クリップの id か名前から */
export function find(id) { return C(id) || P.clips.filter(function (c) { return nameOf(c) === id; })[0] || null; }
/** me の式から読む、クリップ c の項目 k の、時刻 t の値（項目の欄の単位） */
export function refVal(me, c, k, t) {
  /* 式を付けた項目を、その式の中から読んだときは、式を掛ける前の値（AE と同じ） */
  var top = STACK[STACK.length - 1] || '', own = top.slice(top.lastIndexOf('|') + 1); if (c.id === me.id && (own === k || own === POS && Object.hasOwn(AXIS, k))) return k === TEXT ? c.label : rawOf(c, k, t);
  var mk = c.id + '|' + k + '|' + t; if (MEMO.has(mk)) return MEMO.get(mk); var v;
  if (Object.hasOwn(WORLD, k)) {
    if (STACK.indexOf(c.id + '|' + k) >= 0) throw new ExprError('式の参照が一周しています'); STACK.push(c.id + '|' + k);
    try { var s = simAt(c, t), z = seqWH(); v = k === 'worldX' ? s[0] * z[1] / z[0] : k === 'worldY' ? s[1] : k === 'worldScale' ? s[2] * 100 : s[3]; } finally { STACK.pop(); }
  } else if (k === TEXT) v = exprOn(c, k) ? calc(c, k, t) : c.label || '';
  else if (!known(c, k)) throw new ExprError('「' + nameOf(c) + '」に、項目「' + k + '」がありません');
  else v = exprOn(c, k) ? calc(c, k, t) : Object.hasOwn(AXIS, k) && exprOn(c, POS) ? calc(c, POS, t)[AXIS[k]] : rawOf(c, k, t);
  if (STACK.length) { if (MEMO.size > 4000) MEMO.clear(); MEMO.set(mk, v); } return v;
}
/** 式を After Effects の単位で書いた項目か（位置はピクセル、拡大率は [横, 縦]）。印のない式は、項目の欄の単位のまま計算する */
var AEM = false; export function aeMode() { return AEM; }
export function inPx(c, k) { return k === POS || !!(c.xpu && c.xpu[k]); }
/* 式に渡す値（AE の単位） */
function aeRaw(c, k, t, px, def) {
  if (k === TEXT) return c.label || ''; if (k === POS) return posKeys(c).map(function (q) { return toPx(q, rawOf(c, q, t)); });
  var v = rawOf(c, k, t, def); return !px ? v : k === 'scale' ? is3d(c) ? [v, v, v] : [v, v] : k === 'x' || k === 'y' ? toPx(k, v) : isPx(k) ? v * pxK() : v;
}
/* 式の結果 → 項目の欄の単位 */
var finite = function (v) { var n = typeof v === 'boolean' ? +v : typeof v === 'string' && v.trim() !== '' ? Number(v) : v; if (typeof n !== 'number' || !isFinite(n)) throw new ExprError(v && typeof v === 'object' ? '最後に、値になる式が必要です（計算の途中で終わっています）' : '計算の結果が数値になりません（0 での割り算など）'); return n; };
function back(c, k, v, px, T) {
  if (k === TEXT) { if (v && typeof v === 'object' && !Array.isArray(v)) throw new ExprError('結果が文字になりません'); return String(v).replace(/\r\n?|\u0003/g, '\n').slice(0, 2000); }
  if (k === POS) { if (!Array.isArray(v)) throw new ExprError('位置の式の結果は、[x, y] の形にします'); return posKeys(c).map(function (q, i) { return v[i] == null ? rawOf(c, q, T) : fromPx(q, finite(v[i])); }); }
  var n = finite(Array.isArray(v) ? v[k === 'y' && v.length > 1 ? 1 : k === 'z' && v.length > 2 ? 2 : 0] : v); return !px ? n : k === 'x' || k === 'y' ? fromPx(k, n) : isPx(k) ? n / pxK() : n;
}
/* 式を動かして、そのままの結果を返す */
function play(c, k, T, src, def, px) {
  var me = c.id + '|' + k; if (STACK.indexOf(me) >= 0) throw new ExprError('式の参照が一周しています'); if (STACK.length > 32) throw new ExprError('式の参照が深すぎます');
  if (!STACK.length) MEMO.clear(); STACK.push(me); var was = AEM; AEM = !!px;
  try {
    var X = compile(src == null ? c.xpr[k] : src), z = sizeOf(c), kk = k === POS ? posKeys(c).filter(function (q) { return c.kf && c.kf[q] && c.kf[q].length; })[0] : k, L = (c.kf && c.kf[kk]) || [];
    return X.val({ T: T, raw: function (t) { return aeRaw(c, k, t, px, def); }, keys: function () { return L.map(function (q) { return c.start + q.t - c.in; }); }, in: c.start, out: cEnd(c), fps: 1 / frameSec(), width: z[0], height: z[1],
      seed: (c.xsd != null ? c.xsd : seedOf(String(c.id))) + seedOf(k) / 7, ref: function () { throw new ExprError('クリップが見つかりません'); }, global: function (n, x) { return aeGlobal(c, n, x); }, audio: function (t, s) { return Math.min(1, audioLevel(t, 0, s)); }, all: k === 'scale' });
  } finally { STACK.pop(); AEM = was; }
}
/** 式を計算する（誤りは ExprError）。src を渡すと、保存していない式を試せる。返すのは項目の欄の単位の値（'@pos' は配列、'@text' は文字） */
export function calc(c, k, T, src, def, px) { if (px == null) px = inPx(c, k); return back(c, k, play(c, k, T, src, def, px), px, T); }
/* 計算できない式は、掛ける前の値のまま（再生・書き出しは止めない）。誤りの内容は、項目の欄に出す */
setExprHook(function (c, k, T, def) { try { return k.slice(0, 4) === POS ? calc(c, POS, T)[AXIS[k.slice(5)]] : calc(c, k, T, null, def); } catch (e) { return rawOf(c, k.slice(0, 4) === POS ? k.slice(5) : k, T, def); } });
/** 拡大率の式の結果が [横, 縦] で違うときの、縦 ÷ 横（同じなら 1） */
export function aspAt(c, T) { if (!exprOn(c, 'scale') || !inPx(c, 'scale')) return 1; try { var v = play(c, 'scale', T, null, null, true); return Array.isArray(v) && v.length > 1 && +v[0] && isFinite(v[1] / v[0]) ? Math.abs(v[1] / v[0]) : 1; } catch (e) { return 1; } }
/** 横と縦で違う拡大率を、リサイズの値に入れたクリップの写し（1 回だけ） */
export function withAsp(c, T) { if (!c.xpr || c.xas || !(c.type === 'media' || c.type === 'title')) return c; var a = aspAt(c, T); if (Math.abs(a - 1) < 1e-6) return c; var r = +c.rsOn, n = function (k) { return r ? rawOf(c, k, T, 100) : 100; }; return Object.assign({}, c, { xas: 1, rsOn: 1, rsW: n('rsW'), rsH: n('rsH') * a }); }
/** 項目の欄に出すもの：{ src, on, v 今の値, err, base 元の値も使う式か } */
export function exprInfo(c, k, T) { var s = c && c.xpr && c.xpr[k]; if (!s) return null; var o = { src: s, on: exprOn(c, k), v: 0, err: '', base: false }; try { o.base = compile(s).value; o.v = calc(c, k, T); } catch (e) { o.err = e.message; } return o; }

/** 式を入れる（空なら削除）。px：AE と同じ単位で書く */
export function setExpr(c, k, src, px) {
  src = String(src || '').trim(); var x = Object.assign({}, c.xpr), o = Object.assign({}, c.xpo), u = Object.assign({}, c.xpu); delete o[k]; delete u[k];
  if (src) { x[k] = src; if (px) u[k] = 1; if (c.xsd == null) c.xsd = seedOf(String(c.id)); } else delete x[k];
  if (Object.keys(x).length) c.xpr = x; else { delete c.xpr; delete c.xsd; } if (Object.keys(o).length) c.xpo = o; else delete c.xpo; if (Object.keys(u).length) c.xpu = u; else delete c.xpu;
}
/** 参照を書く形 */
export function refText(id, k) { return 'clip("' + id + '")' + (/^[A-Za-z]\w*$/.test(k) ? '.' + k : '["' + k + '"]'); }
/** 親・式でつながっているクリップの内容（先読みのコマが古くなったかを調べる鍵） */
export function linkedTo(c) {
  var seen = {}, out = [], dyn = false, go = function (id) { if (seen[id]) return; seen[id] = 1; var q = find(id); if (!q) return; if (q !== c) out.push(q); if (q.pa) go(q.pa); Object.keys(q.xpr || {}).forEach(function (k) { try { var X = compile(q.xpr[k]); X.refs.forEach(go); if (X.dyn) dyn = true; } catch (e) { /* 誤りのある式 */ } }); };
  /* 番号や親で読む式は、どのクリップにつながるか決まらないので、すべてを入れる */
  go(c.id); return dyn ? P.clips : out;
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
    var K = xprKeys(c); if (!K.length) return c; var o = Object.assign({}, c), n = Math.ceil((c.out - c.in) * fps), end = c.out - c.in, f = function (t) { return c.start + Math.min(t, end); };
    /* 「繰り返し」は書き出す前に、ほかのキーフレームも含めて実際の動きに直す（式の結果まで繰り返さないように） */
    if (+c.kfRep > 0 && c.kf) { Object.keys(c.kf).forEach(function (k) { if (K.indexOf(k) < 0 && c.kf[k] && c.kf[k].length && typeof c.kf[k][0].v === 'number') bakeKey(o, function (t) { return rawAt(c, k, c.start + t); }, k, fps); }); delete o.kfRep; }
    /* 横と縦で違う拡大率は、リサイズの高さにする */
    if (K.indexOf('scale') >= 0 && !(c.d3 || c.type === 'adj')) { var as = false; for (var q = 0; q <= n && !as; q++) as = Math.abs(aspAt(c, f(q / fps)) - 1) > 1e-4; if (as) { var on = +c.rsOn; o.rsOn = 1; if (!on) o.rsW = 100; bakeKey(o, function (t) { return (on ? rawOf(c, 'rsH', f(t), 100) : 100) * aspAt(c, f(t)); }, 'rsH', fps); } }
    if (K.indexOf(POS) >= 0) posKeys(c).forEach(function (k, i) { if (K.indexOf(k) < 0) bakeKey(o, function (t) { try { return calc(c, POS, c.start + t)[i]; } catch (e) { return rawOf(c, k, c.start + t); } }, k, fps); });
    K.forEach(function (k) { if (k[0] !== '@') bakeKey(o, function (t) { try { return calc(c, k, c.start + t); } catch (e) { return rawOf(c, k, c.start + t); } }, k, fps); });
    delete o.xpr; delete o.xpo; delete o.xpu;
    /* 文字の式は、テロップの絵を 1 フレームずつ作るときに計算する（exporter.ts） */
    if (K.indexOf(TEXT) >= 0) o.xpr = { '@text': c.xpr[TEXT] }; else delete o.xsd; return o;
  });
}
/** 1 つの項目の式を、キーフレームに変換する */
export function exprToKf(c, k) {
  if (k === POS) { var c0 = Object.assign({}, c, { kf: Object.assign({}, c.kf) }); posKeys(c).forEach(function (q, i) { bakeKey(c, function (s) { return calc(c0, POS, c0.start + s)[i]; }, q, 1 / frameSec()); }); return setExpr(c, k, ''); }
  bakeKey(c, function (s) { return calc(c, k, c.start + s); }, k, 1 / frameSec()); setExpr(c, k, ''); }
