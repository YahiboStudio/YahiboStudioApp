// @ts-nocheck
/* ================================================================
   エフェクト・テロップの値のキーフレーム（位置・拡大率・回転・不透明度のほかに）
   キーフレームの持ち方は動きと同じ（c.kf[鍵] = [{ t 素材の秒, v 値, e 変わり方 }]）。
   描くときは、その時刻の値を入れたクリップの写し（fxEval）で描く。
   重ねた 2 つ目からのエフェクト（c.fxx['stShadow~2'] など）の値は、クリップの c.kf['stShadow~2/shX'] のように「重ねた鍵/値の鍵」で持つ
   ================================================================ */
import { calc, withAsp } from './link';
import { KF_PROPS, valueAt } from '../core/keyframes';
import { C } from './project';
import { FXN_KF } from './fxNew';
import { VR_KF } from '../core/vrm3';

/** キーフレームを付けられる値と、その名前 */
export var FX_KF = {
  spd: '再生速度', trm: '時間',
  fsz: '文字サイズ', lh: '行間', ls: '文字の間隔',
  slT: '選択範囲の許容量', slX: '選択範囲の位置 X', slY: '選択範囲の位置 Y', slW: '選択範囲の幅', slH: '選択範囲の高さ', slR: '選択範囲の回転', slF: '選択範囲の境界のぼかし', slE: '選択範囲の広げる・狭める',
  fxBlur: 'ぼかし', fxBlurAsp: 'ぼかし（縦横比）', fxMosaic: 'モザイク', fxMosAsp: 'モザイク（縦横比）', fxMosG: 'タイルの溝の太さ', fxMosGo: 'タイルの溝の濃さ', fxVig: '周辺を暗く',
  rbA: '放射ブラーの量', rbX: '放射ブラーの中心 X', rbY: '放射ブラーの中心 Y', lbR: 'レンズブラーの半径', rsW: 'リサイズ X', rsH: 'リサイズ Y', lpX: '画像ループのずらし X', lpY: '画像ループのずらし Y', mb: 'シャッター角',
  bdW: '縁取りの太さ', bdAng: '縁取りの角度',
  shOp: 'シャドーの不透明度', shX: 'シャドーのずれ X', shY: 'シャドーのずれ Y', shB: 'シャドーのぼかし',
  cpL: 'クリッピング 左', cpR: 'クリッピング 右', cpT: 'クリッピング 上', cpB: 'クリッピング 下',
  pmP: 'マスクパス', pmF: 'マスクの境界のぼかし', pmFa: 'マスクのぼかし（縦横比）', pmE: 'マスクの拡張', pmO: 'マスクの不透明度',
  mkX: 'マスクの中心 X', mkY: 'マスクの中心 Y', mkW: 'マスクの幅', mkH: 'マスクの高さ', mkF: 'マスクの境界のぼかし', mkR: 'マスクの角丸', mkIn: 'マスクの星の内側',
  grOp: 'グラデーションの不透明度', grAng: 'グラデーションの角度', grX: 'グラデーションの中心 X', grY: 'グラデーションの中心 Y', grS: 'グラデーションの広がり', grAo: 'グラデーションの始まりの不透明度', grBo: 'グラデーションの終わりの不透明度',
  trX: '追跡 X', trY: '追跡 Y', trS: '追跡の大きさ', trR: '追跡の回転', maskW: '範囲の幅', maskH: '範囲の高さ', glS: '発光の強さ', glR: '発光の半径', flA: '閃光の量', dcA: '斜めクリッピングの角度', dcP: '斜めクリッピングの位置', dcF: '斜めクリッピングのぼかし', srA: 'シャープの量', rpA: '波紋の振幅', rpL: '波紋の波長', rpS: '波紋の速さ', rpX: '波紋の中心 X', rpY: '波紋の中心 Y', caA: '色ずれの量', caD: '色ずれの角度', moS: '単色化の強さ', icO: '合成の不透明度',
  bvW: '凸エッジの幅', bvL: '凸エッジの光の強さ',
  spP: '図形のパス', zmpP: '移動パス', ztpP: '文字のパス', spDsh: '破線の長さ', spGap: '破線の間隔', spDO: '破線のずれ', spTS: '始点の先細り', spTE: '終点の先細り',
  spW: '図形の幅', spH: '図形の高さ', spR: '図形の角丸', spSW: '図形のストローク', spIn: '星の内側の大きさ', spStAng: 'ストロークの角度',
};
Object.assign(FX_KF, FXN_KF, VR_KF);
/* 3D の位置・回転と、立体化（core/solid.ts） */
Object.assign(FX_KF, { z: '位置 Z', rx: '回転 X', ry: '回転 Y', sxp: '横の拡大', syp: '縦の拡大', apx: '回転の中心 X', apy: '回転の中心 Y', apz: '回転の中心 Z',
  cx: '位置 X', cy: '位置 Y', cz: '位置 Z', tx: '目標点 X', ty: '目標点 Y', tz: '目標点 Z', ca: '上下の向き', cb: '左右の向き', cr: 'カメラの傾き', fl: '焦点距離', exD: '立体化の厚さ', exS: '立体化の縦横の拡大', exW: '立体化の角の幅', exH: '立体化の角の深さ',
  lgI: '明るさ', lgA: '円すいの角度', lgF: 'ふちのぼかし', lgR: '減り方の距離', lgD: '影の濃さ', lgB: '影のぼかし', lgSp: 'つや',
  dfD: 'ピントの距離', dfA: '絞り', dfB: 'ぼけの量', skP: '手ぶれ（位置）', skR: '手ぶれ（向き）',
  mdW: '形の幅', mdH: '形の高さ', mdD: '形の奥行き', mdK: '形の太さ', mdS: 'モデルの大きさ', mdR: '質感の粗さ', mdT: '質感の金属感', mdE: '質感の発光', mdO: '質感の不透明度',
  chX: '文字の位置 X', chY: '文字の位置 Y', chZ: '文字の位置 Z', chA: '文字の回転 X', chB: '文字の回転 Y', chC: '文字の回転 Z', chO: '文字の不透明度' });
/** 動き以外でキーフレームが付いている値 */
export function fxKfKeys(c) { if (!c || !c.kf) return []; return Object.keys(c.kf).filter(function (k) { return KF_PROPS.indexOf(k) < 0 && c.kf[k] && c.kf[k].length; }); }
/** 式が付いている（有効な）値 */
export function xprKeys(c) { return c && c.xpr ? Object.keys(c.xpr).filter(function (k) { return c.xpr[k] && !(c.xpo && c.xpo[k]); }) : []; }
/** 時刻 T の値を入れたクリップの写し（エフェクト・文字サイズなど）。キーフレームがなければそのまま */
export function fxEval(c, T) {
  var keys = fxKfKeys(c), xk = xprKeys(c).filter(function (k) { return KF_PROPS.indexOf(k) < 0 && k !== '@pos'; }); if (c && c.xpr && c.xpr.scale) c = withAsp(c, T); if (!keys.length && !xk.length) return c;
  var o = Object.assign({}, c), fx = null;
  /* 式の値は、ここで求めた値に置き換える（写しをもう一度読んでも、二重に掛からないように） */
  if (xk.length) { o.xpr = Object.assign({}, c.xpr); if (c.kf) o.kf = Object.assign({}, c.kf); xk.forEach(function (k) { delete o.xpr[k]; if (o.kf) delete o.kf[k]; if (keys.indexOf(k) < 0) keys.push(k); }); }
  keys.forEach(function (k) {
    /* 文字の式。文字ごとの飾り（runs）は、長さが同じときだけ残す */
    if (k === '@text') { try { var s = calc(c, k, T); if (s !== c.label) { o.label = s.trim() ? s : '\u200b'; /* 空のときに、入力前の見本の文字を出さない */ if (c.runs && s.length !== String(c.label || '').length) delete o.runs; } } catch (e) { /* 誤りのある式：もとの文字のまま */ } return; }
    var v = valueAt(c, k, T), i = k.indexOf('/');
    if (i < 0) { o[k] = v; return; }
    var inst = k.slice(0, i), pk = k.slice(i + 1); if (!c.fxx || !c.fxx[inst]) return;
    if (!fx) { fx = Object.assign({}, c.fxx); o.fxx = fx; }
    fx[inst] = Object.assign({}, fx[inst]); fx[inst][pk] = v;
  });
  return o;
}
/** 数値の行の持ち主（クリップ、または重ねたエフェクトの写し 'クリップ::重ねた鍵'）と値の鍵から、キーフレームを持つクリップと鍵 */
export function kfTarget(host, key) {
  var id = String(host && host.id || ''), i = id.indexOf('::');
  /* ボーンの欄（poseUi.ts の boneHost）：'bn:クリップ:骨'。曲げ・ひねり・開きは 1 つの回転、左右・上下・前後は腰の移動 */
  if (id.slice(0, 3) === 'bn:') { var j = id.lastIndexOf(':'); return { clip: C(id.slice(3, j)), k: /^bn[XYZ]$/.test(key) ? 'bp_hips' : 'bq_' + id.slice(j + 1) }; }
  if (i < 0) return { clip: host, k: key };
  return { clip: C(id.slice(0, i)), k: id.slice(i + 2) + '/' + key };
}
/** キーフレームの行の名前（重ねたエフェクトは「シャドーのずれ X 2」のように番号を付ける） */
export function kfName(p, base) {
  var i = String(p).indexOf('/'); if (i < 0) return (base && base[p]) || FX_KF[p] || p;
  var n = p.slice(0, i).split('~')[1], pk = p.slice(i + 1); return (FX_KF[pk] || pk) + ' ' + (n || '');
}
/** 時刻を選ばずに、重ねたエフェクトの今の値（キーフレームを付けるときの初めの値） */
export function instValue(c, k) { var i = k.indexOf('/'); var o = c.fxx && c.fxx[k.slice(0, i)]; return o ? o[k.slice(i + 1)] : null; }
