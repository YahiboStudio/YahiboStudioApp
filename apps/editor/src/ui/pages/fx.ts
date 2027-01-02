// @ts-nocheck
/* ================================================================
   エフェクトページ（M6）：選んだクリップのエフェクトとキーフレーム。
   - 左：エフェクトの一覧（色補正のプリセット・ぼかし・モザイク・周辺を暗く・動きのプリセット）。押すと、選んでいるクリップに付ける
   - 中：プレビュー（番組そのもの。「適用前」はそのクリップの色補正・エフェクトを外して見せる）、キーフレームの操作、
         クリップの長さのタイムライン（プロパティごとのキーフレーム。◇はドラッグで動かせる。選んだプロパティは値の線も出す）
   - 右：エフェクトコントロール（モーション・色補正・ぼかし／モザイク・周辺を暗く・開始トランジション）
   キーフレームの計算は core/keyframes.ts、プレビューの色補正・エフェクトは colorGL.ts、書き出しは matsuko-core の export.rs
   ================================================================ */
import { tallBtn, fxNew, fxScrolled, layout, relane, rowH } from '../fxTl';
import { ramBtn } from '../ramPreview';
import { gfMode, graphHtml } from '../graphEd';
import { guideBtn } from '../guides';
import { canMy, myPresetRows } from '../fxPresets';
import { autoSel3, bar3, canvas3, monCls3 } from '../view3';
import { speedKfPrep } from '../speedOps';
import { fitBz } from '../easePop';
import { aiHas, aiRecord } from '../aiParts';
import { drawTL, tlFoot, tlInner, tlPanel, tlTools } from './edit';
import { IC_MODES } from '../fxExtra';
import { pvh, pw, splitter, vsplitter } from '../panels';
import { C, M, P, T, cEnd, cLen, vTracks } from '../project';
import { S } from '../state';
import { A, TRI, btn, ibt, diamond, fsec, h, ibtn, ic, ph, playBtn, tc } from '../util';
import { E, redrawProg, setProg, trPairs } from '../engine';
import { frameSec } from '../projectSettings';
import { HIST, changed, mark } from '../store';
import { toast } from '../menus';
import { draw } from '../render';
import { canvasAttrs } from '../projectSettings';
import { COLOR_PRESETS, hasColor } from '../../core/color';
import { fxIcon } from '../fxIcons';
import { threeIcon, threeItems } from '../shapes';
import { exprOn } from '../link';
import { FX_KF, fxKfKeys, kfName, xprKeys } from '../fxkf';
import { camFxKeys } from '../../core/cam3';
import { aux3Keys, isAux } from '../../core/scene3';
import { isLight, lightKeys } from '../../core/light3';
import { boneRowName, boneRows, canPose, groupAt } from '../poseUi';
import { POSE_ALL, graphOf, groupTimes, isGroup, keysAt } from '../../core/boneKf';
import { isPk } from '../../core/pose3';
import { KF_EPS, kfVal, setBase, KF_PROPS, MOTION_PRESETS, bzEase, easeNumName, parseBz, kfIndex, kfList, kfTimes, rawAt, srcTime, valueAt } from '../../core/keyframes';
import { TRANSITIONS } from '../transitions';
import { locked, primary } from '../editOps';
import { fxDisable, fxEnable, fxShown, fxStash } from '../../core/fxToggle';
import { pickBtn, blendRow, colorRow, trColorRow, insClosed, insWidth, offBtn, styleForms, PROPS, colorForm, maskForm, numRow, titleAnimForm, titleBgForm, inspectorSecs, motionForm, titleMotion, maskRows } from './edit';
import { R } from './media';
import { fxApplySel } from '../colorUI';
import { multiTitles } from '../fanout';
import { isShape } from '../shapes';
import { baseOf, moveBefore, shownOrder, styleOn, unitOn, dv } from '../deco';
import { FXN, FXN_BY, fxnKeys, fval } from '../fxNew';
import { ZTA_PRE } from '../textAnimDraw';
import { TITLE_IN, TITLE_OUT } from '../titleAnim';
import { HOST } from '../desktop';
import { TRK, TR_FX, detModel, detModels, STAMP_PARTS, isVideoClip, trShape } from '../tracking';
import { selList } from '../selEdit';
import { freeForm, pathList, pmForm, pmList, pmTitle } from '../maskPen';
import { canStab, stabForm, stabShown } from '../stabUi';
import { SEL_DETAIL, selTrackInfo, selTrackable, selTracking } from '../selTrack';
import { wheelPx, wheelZoom } from '../wheel';
import { FACE, FACE_MODES, SEG, SEG_MODES, aiSrcOk, faceReady, segReady } from '../segment';
import { seqBtn } from '../seqs';

var KF_BASE = Object.assign({ x: '位置 X', y: '位置 Y', scale: '拡大率', rot: '回転', op: '不透明度' }, FX_KF);
/* 行の名前：重ねたエフェクトの値（「重ねた鍵/値の鍵」）にも名前を付ける */
export var KF_LABEL = new Proxy(KF_BASE, { get: function (o, p) { return typeof p === 'string' ? (isPk(p) || isGroup(p) ? boneRowName(p, fxClip()) : kfName(p, o)) : o[p]; } });

/* 追加したエフェクト（fxNew.ts）の設定の欄 */
function newBody(c, id) {
  var get = function (k) { return fval(c, k); };
  var HD = FXN_BY[id].heads || {}; return FXN_BY[id].rows.map(function (r) {
    if (HD[r[1]]) return '<div class="fxhd">' + HD[r[1]] + '</div>' + row(r); return row(r); }).join('') + tail();
  function row(r) {
    if (r[0] !== 'k' && r[4] && !r[4](get)) return '';
    if (r[0] === 'n') return numRow(r[2], c, r[1]);
    if (r[0] === 't') return '<div class="fg"><span>' + r[2] + '</span><input class="inp" type="text" maxlength="40" data-in="fxSel" data-cid="' + c.id + '" data-k="' + r[1] + '" value="' + h(get(r[1])) + '" placeholder="なし" aria-label="' + r[2] + '"></div>';
    if (r[0] === 'c') return colorRow(r[2], c, r[1]);
    if (r[0] === 'k') return r[5] && !r[5](get) ? '' : '<div class="fg"><span>' + r[2] + '</span><label class="row" style="gap:6px;cursor:pointer"><input type="checkbox" data-in="fxChk" data-cid="' + c.id + '" data-k="' + r[1] + '"' + (+get(r[1]) ? ' checked' : '') + ' aria-label="' + r[4] + '">' + r[4] + '</label></div>';
    return '<div class="fg"><span>' + r[2] + '</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="' + r[1] + '" aria-label="' + r[2] + '">' + r[3].map(function (o) { return '<option value="' + o[0] + '"' + (get(r[1]) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>';
  }
  function tail() { return (id === 'zmp' ? freeForm(c, '@mp') : id === 'ztp' && get('ztpT') === 'pen' ? freeForm(c, '@tp') : '') + (FXN_BY[id].note ? '<div class="mu" style="padding:2px 0 6px">' + FXN_BY[id].note + '</div>' : ''); }
}
/* 一覧の分類ごとに足す */
function withNew(L) {
  var L2 = L.map(function (g) { return [g[0], g[1].concat(FXN.filter(function (d) { return d.cat === g[0]; }).map(function (d) { return [d.id, d.name, '#567']; }))]; });
  L2.splice(L2.map(function (g) { return g[0]; }).indexOf('変形'), 0, ['動き・複製', FXN.filter(function (d) { return d.cat === '動き・複製'; }).map(function (d) { return [d.id, d.name, '#567']; })]);
  return L2;
}
/* エフェクトの一覧：[分類, [[id, 名前, 見本の色]...]] */
export function fxLib() {
  var by = {}; withNew(fxLib0()).forEach(function (g) { by[g[0]] = g[1]; });
  /* 並びの順（よく使うもの・似たものどうしをまとめる）。クリッピング・マスクは、見える範囲を決めるものとして「合成」に入れる */
  var cut = ['st:crop', 'dclip', 'st:mask', 'pm:pen', 'pm:rect', 'pm:ellipse'], st = by['スタイル'], isCut = function (e) { return cut.indexOf(e[0]) >= 0; }, no = function (f) { return function (e) { return !f(e); }; }, vig = function (e) { return e[0] === 'vig'; };
  return [
    ['ぼかし・モザイク', by['ぼかし・モザイク'].concat(by['ブラー'])],
    ['スタイル', st.filter(no(isCut)).filter(no(vig)).concat(st.filter(vig), by['光'])],
    ['合成', by['合成'].concat(st.filter(isCut))],
    ['トラッカー', by['トラッキング']],
    ['色・質感', by['色補正'].concat(by['色・質感'])],
    ['3D', threeItems()],
    ['変形・動き・複製', by['変形'].concat(by['動き・複製'], by['動き（キーフレーム）'])],
    ['図形・文字のパス', [['pen:shape', 'ペンで図形を描く', '#567']].concat(FXN.filter(function (d) { return d.cat === 'パス'; }).map(function (d) { return [d.id, d.name, '#567']; }))],
    ['制御（連動・式）', FXN.filter(function (d) { return d.kind === 'ctl'; }).map(function (d) { return [d.id, d.name, '#567']; })],
    ['テキストアニメーター', ZTA_PRE.map(function (q) { return ['zta:' + q[0], q[1], '#567']; })],
    ['テロップの登場', by['テロップの登場']], ['テロップの退場', by['テロップの退場']],
  ];
}
function fxLib0() {
  return [
    ['色補正', COLOR_PRESETS.map(function (p) { return ['cc:' + p.id, p.name, { warm: 'linear-gradient(135deg,#f6c27a,#e07b39)', cool: 'linear-gradient(135deg,#9fd3f5,#3b7bd1)', vivid: 'linear-gradient(135deg,#ff5f6d,#ffc371)', soft: 'linear-gradient(135deg,#c9bfb2,#8e8a84)', bright: 'linear-gradient(135deg,#fff3c4,#f5c542)', night: 'linear-gradient(135deg,#3a4a7a,#141a33)', mono: 'linear-gradient(135deg,#eee,#333)' }[p.id]]; })],
    ['ブラー', [['rblur', '放射ブラー', 'repeating-conic-gradient(#9ab 0 6deg,#cde 6deg 12deg)'], ['lblur', 'レンズブラー', 'radial-gradient(circle at 30% 40%,#fff8 0 12%,transparent 13%),radial-gradient(circle at 65% 60%,#fff6 0 16%,transparent 17%),#7a8a9a'], ['mb', 'モーションブラー', 'linear-gradient(90deg,transparent,var(--ac) 45%,var(--ac) 55%,transparent),var(--bg4)']]],
    ['変形', [['stab', '手ぶれ補正', 'linear-gradient(135deg,#8ab,#345)'], ['rsz', 'リサイズ', 'linear-gradient(#8ab,#8ab) center/80% 45% no-repeat,#2a3a4a'], ['flip', '左右反転', 'linear-gradient(90deg,#8ab 0 50%,#456 50%)'], ['ripple', '波紋', 'repeating-radial-gradient(circle,#8ab 0 3px,#345 3px 7px)'], ['loop', '画像ループ', 'repeating-linear-gradient(90deg,#8ab 0 30%,#456 30% 50%) 0 0/50% 50%']]],
    ['光', [['glow', '発光', 'radial-gradient(circle,#fff 0,#9cf 30%,#234 70%)'], ['flash', '閃光', 'radial-gradient(circle,#fff 0 40%,#ddd 70%,#888)']]],
    ['色・質感', [['mono', '単色化', 'linear-gradient(90deg,#3a2a1a,#d8b48a)'], ['rgbs', '色ずれ', 'linear-gradient(90deg,#f44 0 30%,#ddd 30% 70%,#48f 70%)'], ['sharp', 'シャープ', 'repeating-linear-gradient(90deg,#222 0 3px,#ddd 3px 6px)']]],
    ['合成', [['chroma', 'クロマキー', 'linear-gradient(90deg,#3c4 0 50%,#456 50%)'], ['icomp', '画像・動画合成', 'linear-gradient(135deg,#f6c27a 0 50%,#3b7bd1 50%)'], ['seg', '人物の切り抜き', 'radial-gradient(ellipse 22% 38% at 50% 62%,#f0d9c4 0 96%,transparent 100%),radial-gradient(circle at 50% 26%,#f0d9c4 0 13%,transparent 14%),linear-gradient(135deg,#6b8aa8,#2a3a4a)'], ['fade', 'フェード', 'linear-gradient(90deg,#000,#8ab 50%,#000)']]],
    /* トラッキング（デスクトップ版）：追い方ごとに付ける */
  ].concat([['トラッキング', [['tr:std', '標準トラッカー', 'radial-gradient(circle,transparent 0 30%,var(--ac) 31% 36%,transparent 37%),linear-gradient(90deg,transparent 49%,var(--ac) 49% 51%,transparent 51%),#2a3a4a'], ['tr:vit', 'AI トラッカー（ViT）', 'linear-gradient(#0000,#0000) padding-box,radial-gradient(circle,#9cf 0 18%,transparent 20%),repeating-linear-gradient(90deg,#3a4a6a 0 4px,#2a3a5a 4px 8px)'], ['tr:det', 'AI トラッカー（物体検出）', 'linear-gradient(var(--ac),var(--ac)) 30% 30%/40% 2px no-repeat,linear-gradient(var(--ac),var(--ac)) 30% 70%/40% 2px no-repeat,linear-gradient(var(--ac),var(--ac)) 30% 30%/2px 40% no-repeat,linear-gradient(var(--ac),var(--ac)) 70% 30%/2px 40% no-repeat,#3a4a3a'], ['sel', '選択範囲', 'linear-gradient(#0000,#0000) padding-box,#2a3a4a']]]]).concat([
    ['ぼかし・モザイク', [['blur', 'ぼかし', 'radial-gradient(circle,#9ab 0,#cde 70%)'], ['mosaic', 'モザイク', 'repeating-conic-gradient(#889 0 25%,#bbc 0 50%) 0 0/8px 8px'], ['face', '顔を隠す', 'radial-gradient(ellipse 26% 34% at 50% 48%,transparent 96%,#bbb 100%),repeating-conic-gradient(#c9a58a 0 25%,#e6c8ad 0 50%) 50% 50%/6px 6px']]],
    ['スタイル', [['vig', '周辺を暗く', 'radial-gradient(circle,#ddd 30%,#222 100%)'], ['st:border', '縁取り', 'linear-gradient(#888,#888) padding-box,#fff'], ['st:borderSq', '角縁取り', '#fff'], ['st:shadow', 'シャドー', 'linear-gradient(#aaa,#aaa) 0 0/70% 70% no-repeat,#333'],
      ['st:crop', 'クリッピング', 'linear-gradient(90deg,transparent 0 20%,#8ab 20% 80%,transparent 80%)'], ['dclip', '斜めクリッピング', 'linear-gradient(135deg,#8ab 0 55%,transparent 55%)'], ['st:mask', 'マスク', 'linear-gradient(#8ab,#8ab) center/60% 60% no-repeat,#222'],
      ['pm:pen', 'パスマスク（ペン）', '#222'], ['pm:rect', 'パスマスク（四角形）', '#222'], ['pm:ellipse', 'パスマスク（楕円）', '#222'],
      ['st:grad', 'グラデーション', 'linear-gradient(90deg,#ffffff,#000000)'], ['st:bevel', '凸エッジ', 'linear-gradient(135deg,#eee 0 20%,#999 20% 80%,#444 80%)']]],
    ['テロップの登場', TITLE_IN.slice(1).map(function (x) { return ['ti:' + x[0], x[1], 'linear-gradient(90deg,transparent 0 20%,var(--ac) 20% 80%,transparent 80%),var(--bg4)']; })],
    ['テロップの退場', TITLE_OUT.slice(1).map(function (x) { return ['to:' + x[0], x[1], 'linear-gradient(90deg,var(--ac) 0 60%,transparent 60%),var(--bg4)']; })],
    ['動き（キーフレーム）', MOTION_PRESETS.map(function (p) { return ['mo:' + p.id, p.name, 'linear-gradient(90deg,var(--bg4) 0 38%,var(--ac) 38% 62%,var(--bg4) 62%)']; })],
  ]);
}

/** エフェクトを付けるクリップ：選んでいる映像トラックのクリップ。なければ、再生ヘッドの位置でいちばん上に見えているもの */
export function fxClip() {
  var c = primary(), t = c && T(c.tr);
  if (c && t && t.kind === 'v') return c;
  var L = vTracks();
  for (var i = 0; i < L.length; i++) {
    if (L[i].hide) continue;
    var hit = P.clips.filter(function (x) { return x.tr === L[i].id && S.t.edit >= x.start - 1e-6 && S.t.edit < cEnd(x); })[0];
    if (hit) return hit;
  }
  return null;
}
function clipName(c) { if (!c) return ''; var mt = multiTitles(); if (mt && mt.indexOf(c) >= 0) return 'テロップ（' + mt.length + ' 個）'; if (c.type === 'title') return c.label ? String(c.label).split('\n')[0] : 'テロップ'; if (c.type === 'adj') return isAux(c) ? c.label || (c.cam ? 'カメラ' : 'ヌル') : '調整レイヤー'; if (c.type === 'trans') return 'トランジション'; var m = M(c.m); return m ? m.n : ''; }
/** 付けられるエフェクトか：色補正・ぼかしなどは映像・画像と調整レイヤー、動きは映像・画像・テロップ（クレジット以外） */
export function canFx(c, id) {
  if (id.indexOf('d3:') === 0) return true; /* カメラ・ヌル・ライト：クリップに付けるのではなく、タイムラインに足す */
  if (id.indexOf('my:') === 0) return canMy(c, id.slice(3));
  if (id === 'stab') return canStab(c);
  if (c && c.type !== 'trans' && FXN_BY[id] && FXN_BY[id].kind === 'ctl') return true;
  if (!c || c.type === 'trans' || isAux(c)) return false;
  if (id.indexOf('zta:') === 0) id = 'zta';
  /* 3D の物：動きと、フェードだけ（絵に掛けるエフェクトは効かない） */
  if (c.md) return id.indexOf('mo:') === 0 || id === 'mb' || id === 'fade' || ['zrp', 'zec', 'zwg', 'zau', 'zhd'].indexOf(id) >= 0;
  var m = c.m && M(c.m), pic = c.type === 'media' && m && (m.k === '映像' || m.k === '画像');
  if (id.indexOf('mo:') === 0 || id === 'mb') return pic || c.type === 'title' && c.st !== 'credit';
  var tit = c.type === 'title' && c.st !== 'credit';
  /* テロップには、凸エッジ以外のスタイルと、色補正・ぼかし・周辺を暗くを付けられる（縁取りは文字のふち、グラデーションは文字の色） */
  if (id.indexOf('st:') === 0) return pic || tit;
  if (id.indexOf('ti:') === 0 || id.indexOf('to:') === 0) return tit;
  if (FXN_BY[id]) return FXN_BY[id].for === 'pic' ? pic : FXN_BY[id].for === 'tit' ? tit : FXN_BY[id].for === 'shp' ? tit && isShape(c) : FXN_BY[id].for === 'txt' ? tit && !isShape(c) : pic || tit;
  if (id === 'chroma' || id === 'icomp') return pic;
  if (id === 'seg') { var sm = c.type === 'media' && M(c.m); return segReady() && !!sm && (sm.k === '映像' || sm.k === '画像') && aiSrcOk(sm); }
  if (id === 'face') { var fm = c.type === 'media' && M(c.m); return faceReady() && !!fm && (fm.k === '映像' || fm.k === '画像') && aiSrcOk(fm); }
  if (id.indexOf('tr:') === 0) return !!(HOST && HOST.track) && isVideoClip(c);
  if (id === 'glow' || id === 'flash' || id === 'dclip' || id === 'sharp' || id === 'ripple' || id === 'rgbs' || id === 'mono' || id === 'fade') return pic || tit;
  if (id === 'rblur' || id === 'lblur' || id === 'rsz' || id === 'flip' || id === 'loop') return pic || tit;
  return pic || c.type === 'adj' || tit;
}
export function canKf(c) { return kfPropsOf(c).length > 0; }
/** 選んでいるプロパティ（そのクリップで選べないものなら最初のもの） */
export function curProp(c) { var L = kfPropsOf(c); return L.indexOf(S.kfProp) >= 0 ? S.kfProp : L[0] || 'scale'; }
/** キーフレームを付けられるプロパティ（調整レイヤーは、範囲があるときの位置だけ） */
export function kfPropsOf(c) { if (!c) return []; if (isAux(c)) return isLight(c) ? lightKeys(c) : aux3Keys(c).concat(camFxKeys(c), fxKfKeys(c).filter(function (k) { return /(^|\/)z(sr|ag)V$/.test(k); })); if (c.type === 'media' || c.type === 'title' && c.st !== 'credit') return (c.type === 'media' ? boneRows(c) : []).concat(KF_PROPS, fxKfKeys(c).concat(xprKeys(c).filter(function (k) { return KF_PROPS.indexOf(k) < 0 && k[0] !== '@' && !(c.kf && c.kf[k]); })).filter(function (k) { return !isPk(k); })); /* ポーズの行は、いちばん上 */ if (c.type === 'adj' && ((c.maskW != null && c.maskW < 100) || (c.maskH != null && c.maskH < 100))) return ['x', 'y', 'rot', 'maskW', 'maskH']; return []; }

var MY_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
/* 左：エフェクトの一覧 */
function libPanel(c) {
  var q = (S.fxq || '').trim();
  var my = myPresetRows();
  return (my.length ? [['マイプリセット', my]] : []).concat(fxLib()).map(function (g) {
    var items = g[1].filter(function (e) { return !q || e[1].indexOf(q) >= 0; });
    if (!items.length) return '';
    var closed = !!S.fxClosed[g[0]] && !q;
    return '<button' + A('fxg', g[0]) + ' aria-expanded="' + !closed + '" style="width:100%;height:30px;display:flex;align-items:center;gap:10px;padding:0 16px;border:0;border-top:1px solid var(--dv);border-bottom:1px solid var(--dv);background:var(--bg2);color:var(--tx2)">' + (closed ? TRI.rr : TRI.d) + '<span>' + h(g[0]) + '</span></button>' +
      (closed ? '' : items.map(function (e) {
        var ok = canFx(c, e[0]), add3 = e[0].indexOf('d3:') === 0, ico = add3 ? threeIcon(e[0]) : e[0].indexOf('my:') === 0 ? MY_ICON : fxIcon(e[0]);
        return '<div class="li' + (S.fx === e[0] ? ' selr' : '') + '" role="button" tabindex="0"' + A('fxApply', e[0]) + ' title="' + h(add3 ? e[1] + 'を追加' : ok ? e[1] + ' を適用' : 'このクリップには適用できません') + '" style="display:flex;align-items:center;gap:10px;height:34px;padding:0 16px' + (ok ? '' : ';opacity:.45') + '">' + (ico ? '<span style="width:24px;height:24px;flex:none;display:grid;place-items:center">' + ico + '</span>' : '<span style="width:24px;height:24px;border-radius:3px;background:' + e[2] + ';border:1px solid var(--bd2);flex:none"></span>') + '<span>' + h(e[1]) + '</span></div>';
      }).join(''));
  }).join('');
}

/* 拡大・スクロール */
export function fxView() { var v = S.fxv || (S.fxv = { z: 1, o: 0 }); v.z = Math.max(1, Math.min(200, v.z || 1)); v.o = Math.max(0, Math.min(1 - 1 / v.z, v.o || 0)); return v; }
/** 拡大率を変える。at（0〜1、見えている範囲の中の位置）を動かさない */
export function fxZoom(f, at) { if (at == null) { var tl = document.querySelector('[data-fxtl]'); if (tl) { var q = (S.t.edit - +tl.dataset.s) / Math.max(0.01, +tl.dataset.e - +tl.dataset.s); if (q >= 0 && q <= 1) at = q; } } var v = fxView(), w0 = 1 / v.z, p = v.o + w0 * (at == null ? 0.5 : at); v.z = Math.max(1, Math.min(200, v.z * f)); v.o = p - (1 / v.z) * (at == null ? 0.5 : at); fxView(); draw(); }
export function fxScroll(d) { var v = fxView(); v.o += d / v.z; fxView(); draw(); }
/* 中：クリップの長さのタイムライン。行はプロパティごと、◇はキーフレーム */
/* ---------- 行のまとまり（モーション・エフェクトごと）と、絞り込み ----------
   S.kfFold：閉じているまとまり、S.kfOnly：キーフレームのある項目だけを出す */
function kfUnit(p) {
  if (KF_PROPS.indexOf(p) >= 0 || p === 'trm' || p === 'spd') return '#motion'; if (isPk(p) || isGroup(p)) return '#pose';
  var i = p.indexOf('/'); if (i > 0) return '#' + p.slice(0, i);
  var u = Object.keys(UNIT_KEYS).filter(function (x) { return UNIT_KEYS[x].indexOf(p) >= 0; })[0]; return u ? '#' + u : '#etc';
}
function kfUnitName(g, c) {
  var k = g.slice(1), n = k.split('~')[1]; if (k === 'motion') return 'モーション'; if (k === 'pose') return 'ポーズ'; if (k === 'etc') return c.type === 'title' ? 'テロップ・3D' : 'そのほか';
  return (UNIT_TITLE[k.split('~')[0]] || k) + (n ? ' ' + n : '');
}
function kfHas(c, p) { return isGroup(p) ? groupTimes(c, p).length > 0 : (kfList(c, p) || []).length > 0; }
/** まとまりを閉じているか。新しい配置では、モーションのほかは初めは閉じておく */
export function kfShut(g) { var v = (S.kfFold || {})[g]; return v == null ? fxNew() && g !== '#motion' && !S.kfOnly : !!v; }
/** 出す行：{ p } プロパティ、{ head, g, name, props } まとまりの見出し */
export function kfRows(c) {
  var L = kfPropsOf(c), gs = [], by = {}, out = []; if (S.kfOnly) L = L.filter(function (p) { return kfHas(c, p); });
  if (isAux(c)) return L.map(function (p) { return { p: p }; });
  L.forEach(function (p) { var g = kfUnit(p); if (!by[g]) { by[g] = []; gs.push(g); } by[g].push(p); });
  gs.forEach(function (g) { if (gs.length > 1) out.push({ head: 1, g: g, name: kfUnitName(g, c), props: by[g], h: 24, shut: kfShut(g) }); if (gs.length < 2 || !kfShut(g)) by[g].forEach(function (p) { out.push({ p: p }); }); });
  return out;
}
/** まとまり g の、素材の秒 t にあるキーフレーム（ボーンのまとまりは boneKf.ts、モーション・エフェクトのまとまりは上の行） */
export function keysOf(c, g, t) {
  if (g[0] !== '#') return keysAt(c, g, t);
  return Object.keys(c.kf || {}).filter(function (p) { return kfUnit(p) === g; }).reduce(function (o, p) { (c.kf[p] || []).forEach(function (k) { if (Math.abs(k.t - t) < 2e-3) o.push([p, k.t]); }); return o; }, []);
}
export function unitTimes(c, r) { var o = []; r.props.forEach(function (p) { if (isGroup(p)) return; (kfList(c, p) || []).forEach(function (k) { if (!o.some(function (t) { return Math.abs(t - k.t) < 2e-3; })) o.push(k.t); }); }); return o; }
function headCell(r, y) { var open = !(S.kfFold || {})[r.g]; return '<div class="hd kfgh" style="top:' + y + 'px;height:' + r.h + 'px;box-sizing:border-box" role="button" tabindex="0" aria-expanded="' + open + '" title="' + h(r.name) + 'を' + (open ? '閉じる' : '開く') + '"' + A('kfFold', r.g) + '>' + (open ? TRI.d : TRI.rr) + '<span>' + h(r.name) + '</span></div>'; }
/* グラフの高さ：キーフレーム欄の見えている高さ（描いたあとで違っていたら描き直す） */
var GFH = 160, GFQ = 0;
function graphH() {
  if (!GFQ) GFQ = requestAnimationFrame(function () { GFQ = 0; var el = document.querySelector('[data-fxtl]'); if (!el || !el.querySelector('[data-gf]')) return; var v = el.clientHeight - (el.closest('.kfnoru') ? 0 : 36) - (el.querySelector('[data-fxsb]') ? 10 : 0); if (v > 40 && Math.abs(v - GFH) > 1) { GFH = v; var c = fxClip(); if (c) el.outerHTML = kfTimeline(c); } });
  return GFH;
}
/* ◇の形：左右の半分で、前後の変わり方を表す（◇ リニア、砂時計 イージング、□ 停止） */
function keyIcon(a, b, at) {
  var f = function (e, l) { var x = function (v) { return l ? v : 12 - v; }, k = !e || e === 'linear' ? [[6, 1], [1, 6], [6, 11]] : e === 'hold' ? [[6, 1.5], [1.5, 1.5], [1.5, 10.5], [6, 10.5]] : [[6, 1], [1.5, 1], [4.2, 6], [1.5, 11], [6, 11]]; return 'M' + k.map(function (q) { return x(q[0]) + ' ' + q[1]; }).join('L') + 'Z'; };
  return '<svg class="ki' + (at ? ' at' : '') + '" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="' + f(a, 1) + f(b, 0) + '"/></svg>';
}
/** 項目の行（見出しとキーフレーム）。G0：{ a 左端の秒, len 秒の幅, y 始まり, hOf 行の高さ, sa・sb 線を描く範囲, sm 新しい配置の◇ } */
export function laneRows(c, rows, G0) {
  var a = G0.a, len = G0.len, b = a + len, y = G0.y, hd = '', ar = '', ca = c.start, cb = cEnd(c), cur = curProp(c), sa = G0.sa == null ? a : G0.sa, sb = G0.sb == null ? b : G0.sb, pct = function (t) { return (t - a) / len * 100; };
  var s0 = pct(sa), s1 = pct(sb) - s0, SX = 'left:' + s0 + '%;width:' + s1 + '%;', sx = function (v) { return (v - s0) / s1 * 100; };
  rows.forEach(function (r) {
    if (r.head) {
      if (G0.hOf) r.h = G0.hOf(r);
      hd += headCell(r, y); ar += '<div class="lane kfgl" data-kfarea="" style="top:' + y + 'px;height:' + r.h + 'px"></div>';
      unitTimes(c, r).forEach(function (t) { var T0 = ca + (t - c.in), K = keysOf(c, r.g, t); ar += '<div class="kd kdsum' + (K.length && K.every(function (x) { return kfIsSel(c, x[0], x[1]); }) ? ' sel' : '') + '" data-kfg="' + r.g + '|' + t + '" title="' + h(r.name) + '　' + tc(T0) + '（' + K.length + ' 個）" style="left:' + pct(T0) + '%;top:' + (y + r.h / 2 - 6) + 'px;cursor:ew-resize">' + diamond(Math.abs(T0 - S.t.edit) < 0.02) + '</div>'; });
      y += r.h; return;
    }
    var p = r.p, big;
    var on = p === cur, grp = isGroup(p), hgt = (S.kfH && S.kfH[p] && !G0.hOf) ? S.kfH[p] : (G0.hOf ? G0.hOf(r) : grp ? 28 : 44), L = grp ? [] : kfList(c, p) || [], G = L.length && L[0].q ? graphOf(L) : null, vy = function (k) { return G ? G(k.q) : k.v; }, sub = isPk(p);
    hd += '<div class="hd" style="top:' + y + 'px;height:' + hgt + 'px;box-sizing:border-box' + (on ? ';background:color-mix(in srgb,var(--ac) 38%,transparent)' : '') + '" role="button" tabindex="0"' + A('kfProp', p) + '>' + (grp && p !== POSE_ALL ? '<span class="kfgt" role="button" tabindex="0" aria-expanded="' + !!(S.kfG || {})[p] + '" aria-label="' + h(KF_LABEL[p]) + 'のボーンを表示"' + A('kfGrp', p) + '>' + ((S.kfG || {})[p] ? TRI.d : TRI.rr) + '</span>' : '') + '<span' + (grp ? ' style="font-weight:600"' : sub ? ' style="padding-left:16px"' : '') + '>' + h(KF_LABEL[p]) + '</span></div><div class="kfrs" data-kfrs="' + p + '" style="top:' + (y + hgt - 3) + 'px" title="ドラッグで高さを変える"></div>';
    ar += '<div class="lane" data-kfarea="' + p + '" style="top:' + y + 'px;height:' + hgt + 'px;box-shadow:inset 0 -1px 0 var(--ln)"></div>';
    big = hgt >= 36; if (!big && exprOn(c, p)) ar += '<span class="kfxt" style="top:' + y + 'px;line-height:' + hgt + 'px;left:calc(' + Math.max(0, pct(sa)) + '% + 6px)" data-noi18n>' + h(c.xpr[p].split('\n').join(' ').slice(0, 120)) + '</span>';
    /* 値の線（クリップの長さを 80 に分けて計算）。選んでいないプロパティも、細い行に薄い色で描く */
    if (L.length && sb > sa) {
      var lo = Infinity, hi = -Infinity, pts = [];
      for (var k = 0; k <= 1200; k++) { var t = Math.max(ca, Math.min(cb, sa + (sb - sa) * k / 1200)), v = G ? G(rawAt(c, p, t)) : rawAt(c, p, t); pts.push([k / 1200 * 100, v]); lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
      if (big) ar += '<svg style="position:absolute;' + SX + 'top:' + (y + 6) + 'px;height:' + (hgt - 12) + 'px;pointer-events:none" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke-linejoin="round" stroke-linecap="round" shape-rendering="geometricPrecision" stroke="' + (on ? 'var(--ac)' : 'var(--tx2)') + '" stroke-opacity="' + (on ? 1 : 0.7) + '" stroke-width="' + (on ? 1.5 : 1.2) + '" vector-effect="non-scaling-stroke" points="' + pts.map(function (q) { return q[0].toFixed(3) + ',' + (100 - (q[1] - lo) / (hi - lo) * 100).toFixed(3); }).join(' ') + '"/></svg>';
    }
    /* 式の結果の線（元の値の線とは色を変え、行の高さいっぱいに合わせる） */
    if (big && sb > sa && (exprOn(c, p) || /^[xyz]$/.test(p) && exprOn(c, '@pos'))) {
      var xv = [], xl = L.length ? lo : Infinity, xh = L.length ? hi : -Infinity; for (var xi = 0; xi <= 300; xi++) { var xt = Math.max(ca, Math.min(cb, sa + (sb - sa) * xi / 300)), xq = valueAt(c, p, xt); xv.push([xi / 3, xq]); if (!L.length) { xl = Math.min(xl, xq); xh = Math.max(xh, xq); } }
      if (xh - xl < 1e-6) { xh += 1; xl -= 1; }
      ar += '<svg style="position:absolute;' + SX + 'top:' + (y + 6) + 'px;height:' + (hgt - 12) + 'px;pointer-events:none;overflow:hidden" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="var(--xp)" stroke-width="1.4" vector-effect="non-scaling-stroke" points="' + xv.map(function (q) { return q[0].toFixed(2) + ',' + (100 - (q[1] - xl) / (xh - xl) * 100).toFixed(2); }).join(' ') + '"/></svg>';
    }
    /* 選んだキーフレーム（なければ再生ヘッドの位置のキーフレーム）から次までの区間に、ベジェのつまみを出す */
    if (on && big && sb > sa && L.length > 1) L.forEach(function (k, j) {
      var nx = L[j + 1]; if (!nx) return;
      var Ta = ca + (k.t - c.in), Tb = ca + (nx.t - c.in), va = vy(k), vb = vy(nx), dv = vb - va, q = bzOf(k.e);
      if (!q || Math.abs(dv) < 1e-9 || !(kfIsSel(c, p, k.t) || !(S.kfSelC === c.id && (S.kfSel || []).length) && Math.abs(Ta - S.t.edit) < 0.02)) return;
      var gy = function (v) { return 6 + (1 - (v - lo) / (hi - lo)) * (hgt - 12); }, span = Tb - Ta;
      var P1 = [pct(Ta + q[0] * span), gy(va + q[1] * dv)], P2 = [pct(Ta + q[2] * span), gy(va + q[3] * dv)], A0 = [pct(Ta), gy(va)], B0 = [pct(Tb), gy(vb)];
      ar += '<svg style="position:absolute;' + SX + 'top:' + y + 'px;height:' + hgt + 'px;pointer-events:none;overflow:visible;z-index:5" viewBox="0 0 100 ' + hgt + '" preserveAspectRatio="none" aria-hidden="true"><g stroke="var(--kfh)" stroke-width="1.5" vector-effect="non-scaling-stroke"><line vector-effect="non-scaling-stroke" x1="' + sx(A0[0]) + '" y1="' + A0[1] + '" x2="' + sx(P1[0]) + '" y2="' + P1[1] + '"/><line vector-effect="non-scaling-stroke" x1="' + sx(B0[0]) + '" y1="' + B0[1] + '" x2="' + sx(P2[0]) + '" y2="' + P2[1] + '"/></g></svg>';
      var dat = ' data-va="' + va + '" data-vb="' + vb + '" data-lo="' + lo + '" data-hi="' + hi + '" data-y0="' + (y + 6) + '" data-hh="' + (hgt - 12) + '"';
      ar += '<div class="kfh" data-kfh="' + p + '|' + j + '|1"' + dat + ' title="つまみ 1（ドラッグでイージングを変える）" style="left:' + P1[0] + '%;top:' + (y + P1[1]) + 'px"></div>';
      ar += '<div class="kfh" data-kfh="' + p + '|' + j + '|2"' + dat + ' title="つまみ 2（ドラッグでイージングを変える）" style="left:' + P2[0] + '%;top:' + (y + P2[1]) + 'px"></div>';
    });
    /* 番号・ベジェのイージングの区間に、名前を出す（選んでいるプロパティだけ。区間が狭いときは出さない） */
    if (on && big) L.forEach(function (k, j) {
      var nx = L[j + 1], nm = k.e && /^n\d+$/.test(k.e) ? k.e.slice(1) + ' ' + easeNumName(+k.e.slice(1)) : k.e && k.e.indexOf('bz:') === 0 ? 'ベジェ' : '';
      if (!nm || !nx) return;
      var p0 = pct(ca + (k.t - c.in)), p1 = pct(ca + (nx.t - c.in));
      if (p1 - p0 < 9 || p1 < 0 || p0 > 100) return;
      ar += '<div class="kfez" style="left:' + ((Math.max(0, p0) + Math.min(100, p1)) / 2) + '%;top:' + (y + 3) + 'px">' + h(nm) + '</div>';
    });
    L.forEach(function (k, j) {
      var T0 = ca + (k.t - c.in), at = Math.abs(T0 - S.t.edit) < 0.02;
      ar += '<div class="kd' + (kfIsSel(c, p, k.t) ? ' sel' : '') + '" data-kfd="' + p + '|' + j + '" title="' + h(KF_LABEL[p]) + '　' + tc(T0) + (G ? '' : '　' + (+k.v.toFixed(2))) + '" style="left:' + pct(T0) + '%;top:' + (y + (on && big && L.length > 1 && hi > lo ? 6 + (1 - (vy(k) - lo) / (hi - lo)) * (hgt - 12) : hgt / 2) - 6) + 'px;cursor:ew-resize">' + (G0.sm ? keyIcon(j > 0 ? L[j - 1].e : null, k.e, at) : diamond(at)) + '</div>';
    });
    /* まとまりの行：中の骨のどれかにキーフレームがある時刻に◇を出す */
    if (grp) groupTimes(c, p).forEach(function (t) {
      var T0 = ca + (t - c.in), K = keysAt(c, p, t);
      ar += '<div class="kd' + (K.every(function (x) { return kfIsSel(c, x[0], x[1]); }) ? ' sel' : '') + '" data-kfg="' + p + '|' + t + '" title="' + h(KF_LABEL[p]) + '　' + tc(T0) + '" style="left:' + pct(T0) + '%;top:' + (y + hgt / 2 - 6) + 'px;cursor:ew-resize">' + diamond(Math.abs(T0 - S.t.edit) < 0.02) + '</div>';
    });
    y += hgt;
  });
  return { hd: hd, ar: ar, y: y };
}
export function graphRows(c) { return kfPropsOf(c).map(function (p) { return { p: p }; }); }
/** キーフレームの欄だけを描き直す */
export function paintKf(c) { document.querySelectorAll('[data-fxtl]').forEach(function (el) { if (el.dataset.kfc == null) el.outerHTML = kfTimeline(c); else if (c && el.dataset.kfc === c.id) relane(el, c); }); }
export function kfTimeline(c) {
  if (!c) return '<div class="tl" style="display:flex;align-items:center;justify-content:center"><span class="mu">クリップがありません</span></div>';
  /* 見えている範囲（拡大・スクロール）：S.fxv = { z 拡大率（1 でクリップ全体）, o 左端（クリップの長さに対する割合） } */
  if (S.fxvC !== c.id) { S.fxv = { z: 1, o: 0 }; S.fxvC = c.id; S.fxvy = 0; }
  var ca = c.start, cb = cEnd(c), clen = Math.max(0.01, cb - ca), vw = fxView(), a = ca + vw.o * clen, len = clen / vw.z, b = a + len;
  /* 両方を表示：上のタイムラインと同じ範囲・同じ目盛り（見えている横幅と、左のスクロール位置から） */
  var SW = 0;
  if (tlMode() === 'split') { var bd = document.querySelector('[data-tlwrap] [data-body]'), pps = S.pps || 10; SW = bd ? bd.clientWidth : 700; a = (bd ? bd.scrollLeft : S.tlx || 0) / pps; len = Math.max(0.01, SW / pps); b = a + len; }
  var pct = function (t) { return (t - a) / len * 100; };
  var oy = S.fxvy || 0, y = 36 - oy, hd = '<div class="hd tch" data-time="fx">' + tc(S.t.edit) + '</div>', ar = '', ru = '<div class="ru"></div>', props = kfPropsOf(c), rows = kfRows(c), cur = curProp(c);
  for (var i = 0; i <= 4; i++) ru += '<div class="rl" style="left:' + (i * 25) + '%">' + tc(a + len * i / 4) + '</div>';
  /* グラフ（値・速度）：graphEd.ts */
  if (gfMode() && props.length) {
    rows.forEach(function (r) { if (r.head) r.html = function (yy) { return headCell(r, yy); }; });
    var gr = graphHtml(c, rows, { a: a, len: len, oy: oy, h: graphH() }); hd += gr.hd; ar += gr.ar; y = 36 - oy + gr.tot;
  }
  /* 行の高さ：最初はトラックと同じ 44px。見出しの下の境目をドラッグして、プロパティごとに変えられる（S.kfH）。行の間はあけない */
  else { var lr = laneRows(c, rows, { a: a, len: len, y: y }); hd += lr.hd; ar += lr.ar; y = lr.y; }
  var tot = y + oy - 36;
  if (!props.length || !rows.length) ar += '<div class="mu" style="position:absolute;left:16px;top:48px">' + (props.length ? 'キーフレームのある項目がありません' : 'このクリップにはキーフレームを付けられません') + '</div>';
  var ph0 = pct(S.t.edit);
  var phs = 'left:' + ph0 + '%' + (ph0 < -0.01 || ph0 > 100.01 ? ';display:none' : '');
  ar += '<div class="phl" data-fxhead data-a="' + a + '" data-b="' + b + '" style="' + phs + '"></div><div class="phk" data-fxhead data-a="' + a + '" data-b="' + b + '" style="' + phs + '"></div>';
  /* 下のスクロールバー（つまみの幅が見えている割合） */
  var sb = vw.z > 1.0001 ? '<div class="fxsb" data-fxsb><i style="left:' + (vw.o * 100) + '%;width:' + (100 / vw.z) + '%"></i></div>' : '';
  return '<div class="tl" data-fxtl data-h="' + tot + '" data-s="' + a + '" data-e="' + b + '">' + hd + '<div class="ar" data-fxar style="overflow:hidden' + (SW ? ';right:auto;width:' + SW + 'px' : '') + '">' + ru + ar + '</div>' + sb + '</div>';
}

/* イージングのボタンのアイコン：値と時間の軸、S 字の曲線、両端の点 */
var EE_ICON = '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="currentColor"><path d="M4 3h12l-4.6 6v2L16 17H4l4.6-6V9z"/></svg>';
var GV_ICON = '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"><path d="M2.5 2v15.5H18" stroke-width="1.3"/><path d="M4 14.5C8 14.5 8 4.5 17 4.5" stroke-width="1.7"/></svg>';
var GS_ICON = '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"><path d="M2.5 2v15.5H18" stroke-width="1.3"/><path d="M4 15.5C8 15.5 8.5 4 10.5 4S13 15.5 17 15.5" stroke-width="1.7"/></svg>';
var FL_ICON = '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 7h8M10 13h8"/><path d="M4.8 4.2 7.6 7 4.8 9.8 2 7zM4.8 10.2 7.6 13l-2.8 2.8L2 13z" fill="currentColor" stroke="none"/></svg>';
var EZ_ICON = '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"><path d="M3 2v15h15" stroke-width="1.3"/><path d="M3 17C9 17 9 5 16 5" stroke-width="1.6"/><circle cx="3.6" cy="16.4" r="1.8" fill="var(--bg1)" stroke-width="1.3"/><circle cx="16" cy="5" r="1.8" fill="var(--bg1)" stroke-width="1.3"/></svg>';
/* キーフレーム欄でグラフを直接変える：区間のベジェの 2 つのつまみ（今の変わり方から始める。停止は変えられない） */
export function bzOf(e) {
  if (!e || e === 'linear') return [1 / 3, 1 / 3, 2 / 3, 2 / 3];
  if (e === 'hold') return null;
  if (e === 'ease') return [0.42, 0, 0.58, 1];
  if (e.indexOf('bz:') === 0) return parseBz(e);
  var n = e === 'in' ? 2 : e === 'out' ? 3 : /^n\d+$/.test(e) ? +e.slice(1) : 0;
  return n ? fitBz(n) : null;
}
/* キーフレームの操作の列 */
/* 両方を表示のとき：キーフレームの操作は、キーフレーム欄の左の縦の帯（アイコン）と、見出しの右に置く */
function kfRail(c) {
  var ok = canKf(c), p = curProp(c), gl = ok && isGroup(p) && groupAt(c, p) ? keysAt(c, p, srcTime(c, S.t.edit)) : [], q0 = gl[0] ? gl[0][0] : p, i = ok && (gl[0] || !isGroup(p)) ? kfIndex(c, q0, srcTime(c, S.t.edit)) : -1, k = i >= 0 ? kfList(c, q0)[i] : null, e = k ? k.e || 'linear' : null;
  var b = function (act, v, icon, label, on, dis) { return '<button class="kfr' + (on ? ' on' : '') + '" aria-label="' + label + '" title="' + label + '"' + (on != null ? ' aria-pressed="' + !!on + '"' : '') + A(act, v) + (dis ? ' disabled' : '') + '>' + icon + '</button>'; };
  /* 変わり方（リニア・停止・番号・ベジェ）は、イージングのウィンドウにまとめる。アイコンは今の変わり方の形 */
  var eic = EZ_ICON;
  return '<div class="kfrail">' + b('kfPrev', '', TRI.l, '前のキーフレーム', null, !ok) + b('kfToggle', '', diamond(!!k), 'キーフレームを追加／削除', null, !ok).replace('class="kfr"', 'class="kfr' + (k ? ' key' : '') + '"') + b('kfNext', '', TRI.r, '次のキーフレーム', null, !ok) +
    '<span class="hs"></span>' + b('ezOpen', '', eic, 'イージング：リニア・停止・番号（1〜41）・ベジェから選ぶ', !!e && e !== 'linear', !ok) + b('ezEasy', 'both', EE_ICON, 'イージーイーズ：選んだキーフレームの前後をゆっくりにする（F9）', null, !ok) + '</div>';
}
export var KF_ICONS = { gv: GV_ICON, ez: EZ_ICON, ee: EE_ICON };
export function kfTitleTools(c, nosel) {
  var ok = canKf(c), p = curProp(c), dis = ok ? '' : ' disabled';
  var b = function (act, v, icon, label, on) { return '<button class="ib kfvw' + (on ? ' on' : '') + '" aria-label="' + label + '" title="' + label + '"' + (on != null ? ' aria-pressed="' + !!on + '"' : '') + A(act, v) + dis + '>' + icon + '</button>'; };
  return '<span class="row" style="gap:0">' + (gfMode() ? b('gfFit', '', ic('fit', 16), 'グラフ全体を表示（縦の拡大は Alt＋ホイール）', null) : '') + b('kfOnly', '', FL_ICON, 'キーフレームのある項目だけを表示（U キー）', !!S.kfOnly) + b('gfMode', 'v', GV_ICON, '値のグラフ', gfMode() === 'v') + b('gfMode', 's', GS_ICON, '速度のグラフ', gfMode() === 's') + '</span>' + (nosel ? '' : '<select class="inp" data-in="kfProp" aria-label="対象プロパティ"' + dis + '>' + kfPropsOf(c).map(function (q) { return '<option value="' + q + '"' + (q === p ? ' selected' : '') + '>' + KF_LABEL[q] + '</option>'; }).join('') + '</select>') +
    '<label class="row" style="gap:4px"><span>繰り返し</span><input class="inp" type="number" min="0" step="0.1" data-in="kfRep" value="' + (c && +c.kfRep > 0 ? +c.kfRep : '') + '" placeholder="なし" aria-label="繰り返しの周期（秒）" style="width:52px"' + dis + '><span class="mu">秒</span></label>' +
    '<button class="b s" aria-label="このプロパティのキーフレームをすべて削除" title="このプロパティのキーフレームをすべて削除"' + A('kfClear') + dis + '>すべて削除</button>';
}

/* 人物の切り抜き（映像・画像のクリップ）：マスクを作り、掛け方を選ぶ */
function segRow(c) {
  var run = SEG.job && SEG.job.cid === c.id, has = !!(c.sg && c.sg.f), ok = aiHas('hseg');
  return '<div class="fg"><span>マスク</span><span class="row" style="gap:8px;min-width:0">' +
      (run ? '<span class="prog" style="flex:1"><i data-segbar style="width:' + Math.round(SEG.job.p * 100) + '%"></i></span>' + btn('中止', 'segStop', '', 's') :
       !ok ? '<span class="mu">未インストール</span>' + btn('環境設定', 'segPrefs', '', 's') :
       (has ? '<span class="t-ok">作成済み</span>' : '<span class="mu">なし</span>') + btn(has ? '再作成' : '人物を探す', 'segGo', '', 's')) + '</span></div>' +
    (has && !run ? aiRecord(c.sg.ai) : '');
}
function segForm(c) {
  var mode = dv(c, 'sgM') || 'blur';
  return segRow(c) +
    '<div class="fg"><span>適用方法</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="sgM" aria-label="人物の切り抜きの適用方法">' + SEG_MODES.map(function (x) { return '<option value="' + x[0] + '"' + (mode === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>' +
    (mode === 'blur' || mode === 'dark' ? numRow('強さ', c, 'sgA') : '') +
    '<div class="fg"><span>反転</span><label class="row" style="gap:6px;cursor:pointer"><input type="checkbox" data-in="fxChk" data-cid="' + c.id + '" data-k="sgI"' + (+c.sgI ? ' checked' : '') + ' aria-label="人物側に適用">人物側に適用</label></div>';
}

/* 顔を隠す：顔を探し、全員か選んだ顔に掛ける。顔の番号はプレビューの枠と同じ */
function faceRows(c) {
  var run = FACE.job && FACE.job.cid === c.id, has = !!(c.fc && c.fc.j), ok = aiHas('yunet'), L = has ? c.fc.faces || [] : [], sel = c.fcSel || [], ft = c.fcT === 'sel' ? 'sel' : 'all';
  return '<div class="fg"><span>顔</span><span class="row" style="gap:8px;min-width:0">' +
      (run ? '<span class="prog" style="flex:1"><i data-facebar style="width:' + Math.round(FACE.job.p * 100) + '%"></i></span>' + btn('中止', 'faceStop', '', 's') :
       !ok ? '<span class="mu">未インストール</span>' + btn('環境設定', 'segPrefs', '', 's') :
       (has ? '<span class="t-ok">' + L.length + ' 人</span>' : '<span class="mu">なし</span>') + btn(has ? '探し直す' : '顔を探す', 'faceGo', '', 's')) + '</span></div>' +
    (has && !run ? aiRecord(c.fc.ai) : '') +
    (has && L.length ? '<div class="fg"><span>対象</span><span class="seg">' + [['all', '全員'], ['sel', '選んだ顔']].map(function (x) { return btn(x[1], 'faceT', x[0], 's' + (ft === x[0] ? ' on' : '')); }).join('') + '</span></div>' +
      (ft === 'sel' ? '<div class="fg"><span>選んだ顔</span><span class="row" style="gap:4px;flex-wrap:wrap">' + L.map(function (q) { return btn(String(q.id), 'facePick', String(q.id), 's' + (sel.indexOf(q.id) >= 0 ? ' on' : ''), '顔 ' + q.id); }).join('') + '</span></div>' : '') : '');
}
function faceForm(c) {
  var has = !!(c.fc && c.fc.j), mode = dv(c, 'fcM') || 'mosaic', L = has ? c.fc.faces || [] : [];
  return faceRows(c) +
    '<div class="fg"><span>隠し方</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="fcM" aria-label="顔の隠し方">' + FACE_MODES.map(function (x) { return '<option value="' + x[0] + '"' + (mode === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>' +
    (mode === 'fill' ? colorRow('色', c, 'fcC') : numRow('強さ', c, 'fcA')) +
    (has && L.length ? stampRows() : '');
}
/* スタンプ：画像を選び、目・口・鼻・顔に置く */
function stampRows() {
  var imgs = P.media.filter(function (m) { return m.k === '画像' && !m.glb && !m.mot; }), cur = imgs.some(function (m) { return m.id === S.stampM; }) ? S.stampM : imgs.length ? imgs[0].id : '', part = S.stampP || 'eyes';
  return '<div class="fg"><span>スタンプ</span>' + (imgs.length ? '<select class="inp" data-in="stampM" aria-label="スタンプの画像">' + imgs.map(function (m) { return '<option value="' + h(m.id) + '"' + (m.id === cur ? ' selected' : '') + '>' + h(m.n) + '</option>'; }).join('') + '</select>' : '<span class="mu">画像がありません</span>') + '</div>' +
    '<div class="fg"><span></span>' + btn('画像ファイルを読み込み', 'fxPick', 'stamp', 's') + '</div>' +
    '<div class="fg"><span>位置</span><span class="seg">' + STAMP_PARTS.map(function (x) { return btn(x[1], 'stampP', x[0], 's' + (part === x[0] ? ' on' : '')); }).join('') + '</span></div>' +
    (imgs.length ? '<div class="row" style="gap:6px">' + btn('スタンプを置く', 'stampGo', cur, 's') + '</div>' : '');
}

/* トラッキング（デスクトップ版・映像のクリップ）：囲む → 追う → 追従させる・隠す */
function trackForm(c) {
  if (c.trM && S.trMethod !== c.trM && !(TRK.job && TRK.job.cid === c.id)) S.trMethod = c.trM;
  var run = TRK.job && TRK.job.cid === c.id, L = c.track && c.track.pts || [], has = L.length > 1, box = S.trBox && S.trBox.cid === c.id;
  var range = has ? tc(c.start + (L[0][0] - c.in)) + '〜' + tc(c.start + (L[L.length - 1][0] - c.in)) : '';
  var others = P.clips.filter(function (x) { var t = T(x.tr); return x !== c && t && t.kind === 'v' && x.type !== 'adj' && x.start < cEnd(c) && cEnd(x) > c.start; });
  var name = function (x) { return x.type === 'title' ? 'テロップ：' + String(x.label || '').split('\n')[0] : (M(x.m) || {}).n || x.id; };
  return '<div style="display:flex;flex-direction:column;gap:8px;padding:4px 0">' +
    '<div class="row" style="gap:6px;flex-wrap:wrap">' + btn('範囲を囲む', 'trSel', '', 's' + (S.trSel ? ' on' : ''), 'プレビューで追跡する対象を囲む') + (box ? '<span class="t-ok">囲みました</span>' : '') + '</div>' +
    /* 追い方：標準（追加の部品なし）か、AI（ViT。環境設定でインストール） */
    '<div class="fg"><span>方式</span><select class="inp" data-in="trMethod" aria-label="追い方"><option value="std"' + (S.trMethod !== 'vit' ? ' selected' : '') + '>標準</option><option value="vit"' + (S.trMethod === 'vit' ? ' selected' : '') + (aiHas('vit') ? '' : ' disabled') + '>AI（ViT）' + (aiHas('vit') ? '' : '：環境設定でインストール') + '</option>' +
      '<option value="det"' + (S.trMethod === 'det' ? ' selected' : '') + (detModels().length ? '' : ' disabled') + '>AI（物を見つけて追う）' + (detModels().length ? '' : '：環境設定でインストール') + '</option></select></div>' +
    /* 物を見つけて追う：モデルを選び、「対象を探す」で見つけたものを、プレビューで押して選ぶ */
    (S.trMethod === 'det' && detModels().length ? '<div class="fg"><span>モデル</span><select class="inp" data-in="trDetModel" aria-label="物を見つけるモデル">' + detModels().map(function (x) { return '<option value="' + x[0] + '"' + (detModel() === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap">' + btn('対象を探す', 'trFind', '', 's' + (S.trFinding ? ' on' : '')) + (S.trDets && S.trDets.cid === c.id ? '<span class="t-ac">' + S.trDets.list.length + ' 個。追跡する対象をクリックしてください</span>' : S.trBox && S.trBox.cid === c.id && S.trCls != null ? '<span class="t-ok">選びました：' + h(S.trClsName || '') + '</span>' : '') + '</div>' : '') +
    /* 追う形と、大きさ・向きも追うか */
    '<div class="fg"><span>形</span><span class="seg">' + [['rect', '四角'], ['ellipse', '楕円'], ['path', 'パス']].map(function (x) { return btn(x[1], 'trShape', x[0], 's' + (trShape(c) === x[0] ? ' on' : '')); }).join('') + '</span></div>' +
    '<div class="fg"><span>大きさ・回転</span><label class="row" style="gap:6px;cursor:pointer"><input type="checkbox" data-in="trPose"' + (S.trPose !== false ? ' checked' : '') + ' aria-label="大きさ・回転も追う">追う</label></div>' +
    '<div class="row" style="gap:6px">' + btn(TRI.l + '後方へ', 'trGo', 'back', 's', '後方へ追跡') + btn('止める', 'trStop', '', 's') + btn('前方へ' + TRI.r, 'trGo', 'fwd', 's', '前方へ追跡') + '</div>' +
    (run ? '<div class="row" style="gap:8px"><span class="prog" style="flex:1"><i data-trbar style="width:' + Math.round(TRK.job.p * 100) + '%"></i></span><span class="t-ac">追跡中</span></div>' :
      '<div class="fg"><span>状態</span><span>' + (has ? '<span class="t-ok">追跡済み</span>　' + range : '<span class="mu">なし</span>') + '</span></div>') +
    (has ? '<div class="fg"><span>追従先</span><select class="inp" data-in="trTarget" aria-label="追従させるクリップ"><option value="">選ぶ…</option>' + others.map(function (x) { return '<option value="' + x.id + '"' + (S.trTarget === x.id ? ' selected' : '') + '>' + h(name(x)) + '</option>'; }).join('') + '</select></div>' +
      /* 範囲にエフェクト：エフェクトと、内側・外側を選んで掛ける */
      '<div class="fg"><span>範囲内に適用</span><span class="row" style="gap:6px;min-width:0"><select class="inp" data-in="trFx" aria-label="範囲に適用するエフェクト" style="flex:1;min-width:0">' + TR_FX.map(function (x) { return '<option value="' + x[0] + '"' + ((S.trFx || 'mosaic') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>' +
        '<label class="row" style="gap:4px;cursor:pointer;white-space:nowrap"><input type="checkbox" data-in="trOut"' + (S.trOut ? ' checked' : '') + ' aria-label="範囲外に適用">外側</label>' + btn('掛ける', 'trHide', '', 's') + '</span></div>' +
      '<div class="fg"><span>追従</span><label class="row" style="gap:6px;cursor:pointer"><input type="checkbox" data-in="trFollowPose"' + (S.trFollowPose !== false ? ' checked' : '') + ' aria-label="大きさ・回転も追従させる">大きさ・回転も</label></div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">' + btn('追従させる', 'trFollow', '', 's') + ibt('追跡を消す', 'trClear', '', 's') + '</div>' : '') + '</div>';
}

/* 下の段：キーフレームのタイムライン（kf）・通常のタイムライン（tl）・両方を上下に（split）。「キーフレーム編集」の見出しで開閉する */
/** 上のタイムラインを動かしたとき（スクロール・拡大）：下のキーフレームを同じ範囲で描き直す */
var KFR = 0;
export function refreshKfSplit() {
  if (fxNew()) return fxScrolled(); if (S.page !== 'fx' || tlMode() !== 'split' || KFR) return;
  KFR = requestAnimationFrame(function () { KFR = 0; var el = document.querySelector('.kfnoru [data-fxtl]'); if (el) el.outerHTML = kfTimeline(fxClip()); });
}
export function fxTlMode() { return tlMode(); }
/** キーフレームの側を操作しているか（両方を表示のときは、最後に押した側。タイムラインの側なら、削除・コピーなどはクリップに効く） */
export function kfFocus() { var m = tlMode(); return S.page === 'fx' && m !== 'tl' && (m === 'kf' || S.fxFoc === 'kf'); }
function onFocusDown(e) {
  if (S.page !== 'fx' || !e.target.closest) return;
  if (e.target.closest('[data-kfc],.fxbar')) S.fxFoc = 'kf'; else if (e.target.closest('[data-tlwrap],.tlbar,.tlfoot')) S.fxFoc = 'tl';
  else if (e.target.closest('.kfwrap,.kfrail,[data-fxtl]')) S.fxFoc = 'kf';
  else { var fu = e.target.closest('[data-fxu]'), fo = fu && fu.querySelector('.fxon'); if (fo) { S.fxFoc = 'fx'; S.fxU = fo.dataset.cid.split('::')[0] + '|' + fu.dataset.fxu; } }
}
/* パソコン・タブレットでは、タイムラインはいつも出し、キーフレーム編集だけを開閉する（前に「キーフレームだけ」を選んでいた人は、開いた形になる）。スマホは画面が狭いので、タイムラインとキーフレーム編集を入れ替えて出す */
function tlMode() { if (fxNew()) return 'ae'; var v = S.fxTl; return v === 'tl' ? v : onPhone() ? 'kf' : 'split'; }
function onPhone() { return document.documentElement.classList.contains('phone'); }
/** キーフレーム編集の見出し：▼▶ で開閉する（インスペクタの見出しと同じ印） */
function kfHead(c, open) {
  return '<div class="kfttl' + (open ? '' : ' shut') + '"><button class="kffold" aria-expanded="' + open + '" title="キーフレーム編集を' + (open ? '閉じる' : '開く') + '"' + A('fxTl', open ? 'tl' : 'split') + '>' + (open ? TRI.d : TRI.rr) + '<span>キーフレーム編集</span></button><span class="x">' + (c ? h(clipName(c)) : '') + '</span>' + (open && c ? kfTitleTools(c) : '') + '</div>';
}
function lowerArea(c) {
  var m = tlMode();
  if (m === 'tl') return '<div style="flex:1;min-height:0;display:flex;flex-direction:column">' + tlPanel(true) + '</div>' + kfHead(c, false) + tlFoot();
  var kf = '<div style="flex:1;min-height:0;display:flex">' + kfRail(c) + '<div class="kfwrap' + (m === 'split' ? ' kfnoru' : '') + '" style="flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden">' + kfHead(c, true) + kfTimeline(c) + '</div></div>';
  if (m === 'kf') return kf;
  /* 上に通常のタイムライン、下にキーフレーム。時刻と目盛りは上のタイムラインのものだけにする */
  /* 上下の境目をドラッグして、タイムラインとキーフレームの高さの割合を変えられる（panels.ts の fxS） */
  return '<div ' + pvh('fxS', 260, true) + ';flex:none;position:relative;display:flex;flex-direction:column;border-bottom:1px solid var(--ln)">' + tlPanel(true) + vsplitter('fxS') + '</div>' + kf + tlFoot();
}

/* エフェクトの欄（見出しに ×。drag なら見出しをドラッグして順を変えられる） */
export var UNIT_TITLE = { sel: '選択範囲', glow: '発光', flash: '閃光', dclip: '斜めクリッピング', sharp: 'シャープ', ripple: '波紋', rgbs: '色ずれ', mono: '単色化', icomp: '画像・動画合成', seg: '人物の切り抜き', face: '顔を隠す', fade: 'フェード', chroma: 'クロマキー', rsz: 'リサイズ', flip: '左右反転', loop: '画像ループ', color: '色補正', fxblur: 'ぼかし', fxmosaic: 'モザイク', rblur: '放射ブラー', lblur: 'レンズブラー', mblur: 'モーションブラー', vig: '周辺を暗く', stBorder: '縁取り', stGrad: 'グラデーション', stBevel: '凸エッジ', stCrop: 'クリッピング', pm: 'パスマスク', stMask: 'マスク', stShadow: 'シャドー' };
export var UNIT_KEYS = { sel: ['slS', 'slX', 'slY', 'slW', 'slH', 'slR', 'slF', 'slE', 'slInv', 'slP', 'slA', 'slC', 'slT'], glow: ['glS', 'glR'], ripple: ['rpA', 'rpL', 'rpS', 'rpX', 'rpY'], rgbs: ['caA', 'caD'], flash: ['flA', 'flC'], dclip: ['dcOn', 'dcA', 'dcP', 'dcF'], sharp: ['srA'], mono: ['moS', 'moC', 'moF'], icomp: ['icM', 'icO', 'icB'], seg: ['sg', 'sgM', 'sgA', 'sgI'], face: ['fc', 'fcM', 'fcA', 'fcC', 'fcT', 'fcSel'], fade: ['fdI', 'fdO'], chroma: ['ckOn', 'ckC', 'ckT', 'ckB', 'ckSp'], rsz: ['rsOn', 'rsW', 'rsH'], flip: ['flOn', 'flH', 'flV'], loop: ['lpOn', 'lpX', 'lpY', 'lpN'], color: ['ccExp', 'ccCon', 'ccSat', 'ccTemp', 'ccTint', 'ccGam', 'ccLut', 'ccLutAmt'], fxblur: ['fxBlur', 'fxBlurAsp'], fxmosaic: ['fxMosaic', 'fxMosAsp', 'fxMosT', 'fxMosG', 'fxMosGo'], rblur: ['rbA', 'rbX', 'rbY'], lblur: ['lbR'], mblur: ['mb'], vig: ['fxVig'], stBorder: ['bdW', 'bdC', 'bdT', 'bdC2', 'bdAng', 'bdImg', 'bdJ'], stGrad: ['grOp', 'grAng', 'grA', 'grB', 'grT', 'grX', 'grY', 'grS', 'grAo', 'grBo'], stBevel: ['bvW', 'bvL'],
  pm: ['pmS', 'pmP', 'pmM', 'pmInv', 'pmF', 'pmFa', 'pmE', 'pmO', 'pmC', 'pmN', 'pmL'], stCrop: ['cpL', 'cpR', 'cpT', 'cpB'], stMask: ['mkS', 'mkX', 'mkY', 'mkW', 'mkH', 'mkF', 'mkInv', 'mkR', 'mkN', 'mkIn'], stShadow: ['shOp', 'shX', 'shY', 'shB', 'shC'] };
FXN.forEach(function (d) { UNIT_TITLE[d.id] = d.name; UNIT_KEYS[d.id] = fxnKeys(d.id); });
/* 無効にするときにしまう値。人物の切り抜き・顔を隠すは、調べた結果（sg・fc）を選択範囲と共用しているので、種類だけをしまう */
export var OFF_KEYS = { seg: ['sgM'], face: ['fcM'], tanim: ['tin', 'tout', 'ch3'] };
function animOn(c) { return !!(c.tin && c.tin.k || c.tout && c.tout.k || c.ch3 && c.d3); }
export function keyOn(c, key) { return key === 'tanim' ? animOn(c) : unitOn(c, key, hasColor(c)); }
/** 無効にしているか（しまったあとに同じものを付け直していれば、有効として扱う） */
function isOff(c, key) { return !!fxStash(c, key) && !keyOn(c, key); }
/** 有効・無効を切り替える（テロップを複数選んでいるときは、同じエフェクトを持つものをまとめて） */
export function fxToggle(id, key) {
  var c = C(id); if (!c) return;
  var on = isOff(c, key), mt = multiTitles(), L = mt && mt.indexOf(c) >= 0 ? mt : [c]; mark();
  L.forEach(function (x) { if (on) { if (isOff(x, key)) fxEnable(x, key); } else if (keyOn(x, key)) fxDisable(x, key, OFF_KEYS[key] || UNIT_KEYS[baseOf(key)] || [], KF_PROPS); });
  changed();
}
/** 付けているエフェクト（無効にしているものも。制御は除く） */
export function fxUnits(c) { if (isAux(c) || c.type !== 'media' && c.type !== 'title') return []; return shownOrder(c, hasColor(c)).filter(function (u) { var d = FXN_BY[baseOf(u)]; return (!d || d.kind !== 'ctl') && (keyOn(c, u) || isOff(c, u)); }); }
/** クリップのエフェクトをまとめて無効・有効にする */
export function fxAll(id) {
  var c = C(id), U = c ? fxUnits(c) : []; if (!U.length) return; if (locked(c)) return toast('トラックがロックされています'); var on = U.some(function (u) { return keyOn(c, u); }); mark();
  U.forEach(function (u) { if (on) { if (keyOn(c, u)) fxDisable(c, u, OFF_KEYS[u] || UNIT_KEYS[baseOf(u)] || [], KF_PROPS); } else if (isOff(c, u)) fxEnable(c, u); }); changed();
}
/** 見出しに、名前の横の有効・無効のチェックボックスを付ける。無効なら、中身は薄くして触れないようにする */
function withToggle(html, c, key, title) {
  var off = isOff(c, key), sec = (/data-v="([^"]*)"/.exec(html) || [])[1];
  html = html.replace('</button>', '</button><input type="checkbox" class="fxon" data-in="fxOnOff" data-cid="' + c.id + '" data-k="' + key + '"' + (off ? '' : ' checked') + ' aria-label="' + h(title) + 'を有効にする" title="' + (off ? '有効にする' : '無効にする') + '"><button class="tgx" tabindex="-1" aria-hidden="true"' + A('sec', sec) + '></button>');
  html = html.replace('<div class="fs">', '<div class="fs fst' + (off ? ' fxoff' : '') + '">');
  return off ? html.replace('<div class="bd">', '<div class="bd" inert>') : html;
}
/** アニメーションの欄（登場・退場のどちらかがあるときだけ、チェックボックスを出す） */
export function tanimSec(c) {
  if (c.md) return ''; /* 3D の形には効かない */
  var off = isOff(c, 'tanim'), html = fsec('tanim', 'アニメーション', null, titleAnimForm(off ? fxShown(c, 'tanim') : c), 2);
  return off || animOn(c) ? withToggle(html, c, 'tanim', 'アニメーション') : html;
}
function unitBody(c, u) {
  if (FXN_BY[u]) return newBody(c, u);
  switch (u) {
    case 'color': return colorForm(c);
    case 'sel': return selForm(c);
    case 'fxblur': return numRow('強さ', c, 'fxBlur') + numRow('縦横比', c, 'fxBlurAsp');
    case 'fxmosaic': var tile = dv(c, 'fxMosT') === 'tile';
      return numRow('大きさ', c, 'fxMosaic') + numRow('縦横比', c, 'fxMosAsp') +
        '<div class="fg"><span>形</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="fxMosT" aria-label="モザイクの形">' + [['sq', '四角'], ['tile', 'タイル']].map(function (x) { return '<option value="' + x[0] + '"' + (dv(c, 'fxMosT') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>' +
        (tile ? numRow('溝の太さ', c, 'fxMosG') + numRow('溝の濃さ', c, 'fxMosGo') : '');
    case 'vig': return numRow('強さ', c, 'fxVig');
    case 'rblur': return numRow('量', c, 'rbA') + numRow('中心 X', c, 'rbX') + numRow('中心 Y', c, 'rbY');
    case 'lblur': return numRow('半径', c, 'lbR');
    case 'rsz': return numRow('X', c, 'rsW') + numRow('Y', c, 'rsH');
    /* 左右・上下のチェックは 1 行に横に並べる */
    case 'flip': var fc = function (k, label, aria) { return '<label class="row" style="gap:6px;cursor:pointer"><input type="checkbox" data-in="fxChk" data-cid="' + c.id + '" data-k="' + k + '"' + (+dv(c, k) ? ' checked' : '') + ' aria-label="' + aria + '">' + label + '</label>'; };
      return '<div class="fg"><span>反転</span><div class="row" style="gap:84px">' + fc('flH', '左右', '左右に反転') + fc('flV', '上下', '上下に反転') + '</div></div>';
    case 'glow': return numRow('強さ', c, 'glS') + numRow('半径', c, 'glR');
    case 'flash': return numRow('量', c, 'flA') + colorRow('色', c, 'flC');
    case 'dclip': return numRow('角度', c, 'dcA') + numRow('位置', c, 'dcP') + numRow('境界のぼかし', c, 'dcF');
    case 'sharp': return numRow('量', c, 'srA');
    case 'ripple': return numRow('振幅', c, 'rpA') + numRow('波長', c, 'rpL') + numRow('速さ', c, 'rpS') + numRow('中心 X', c, 'rpX') + numRow('中心 Y', c, 'rpY');
    case 'rgbs': return numRow('量', c, 'caA') + numRow('角度', c, 'caD');
    case 'mono': return numRow('強さ', c, 'moS') + colorRow('色', c, 'moC') + '<div class="fg"><span>濃淡</span><label class="row" style="gap:6px;cursor:pointer"><input type="checkbox" data-in="fxChk" data-cid="' + c.id + '" data-k="moF"' + (+dv(c, 'moF') ? ' checked' : '') + ' aria-label="濃淡を無視して 1 色にする">濃淡を無視して 1 色にする</label></div>';
    case 'fade': return numRow('イン', c, 'fdI') + numRow('アウト', c, 'fdO');
    case 'icomp': var ms = P.media.filter(function (m) { return (m.k === '画像' || m.k === '映像') && !m.glb && !m.mot && (m.url || m.file); });
      return '<div class="fg"><span>素材</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="icM" aria-label="重ねる素材"><option value="">（選ぶ）</option>' + ms.map(function (m) { return '<option value="' + m.id + '"' + (dv(c, 'icM') === m.id ? ' selected' : '') + '>' + h(m.n) + '</option>'; }).join('') + '</select></div>' +
        '<div class="fg"><span></span>' + btn('画像・動画ファイルを読み込み', 'fxPick', 'icM|' + c.id, 's') + '</div>' +
        numRow('不透明度', c, 'icO') + '<div class="fg"><span>合成</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="icB" aria-label="合成モード">' + IC_MODES.map(function (q) { return '<option value="' + q[0] + '"' + (dv(c, 'icB') === q[0] ? ' selected' : '') + '>' + q[1] + '</option>'; }).join('') + '</select></div>';
    case 'seg': return segForm(c);
    case 'face': return faceForm(c);
    case 'chroma': return colorRow('キーの色', c, 'ckC') + numRow('許容量', c, 'ckT') + numRow('境界のぼかし', c, 'ckB') + numRow('色かぶり除去', c, 'ckSp');
    case 'loop': return numRow('枚数', c, 'lpN') + numRow('ずらし X', c, 'lpX') + numRow('ずらし Y', c, 'lpY');
    case 'mblur': return numRow('シャッター角', c, 'mb');
    case 'stBorder': var bt = dv(c, 'bdT'), imgs = P.media.filter(function (m) { return m.k === '画像' && m.url && !m.glb && !m.mot; });
      return numRow('太さ', c, 'bdW') +
        '<div class="fg"><span>角の形</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="bdJ" aria-label="縁取りの角の形">' + [['', '丸'], ['sq', '角']].map(function (x) { return '<option value="' + x[0] + '"' + (dv(c, 'bdJ') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="fg"><span>塗り</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="bdT" aria-label="縁取りの塗り">' + [['color', '単色'], ['grad', 'グラデーション'], ['image', '画像']].map(function (x) { return '<option value="' + x[0] + '"' + (bt === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>' +
        (bt === 'image' ? '<div class="fg"><span>画像</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="bdImg" aria-label="縁取りの画像"><option value="">（選ぶ）</option>' + imgs.map(function (m) { return '<option value="' + m.id + '"' + (dv(c, 'bdImg') === m.id ? ' selected' : '') + '>' + h(m.n) + '</option>'; }).join('') + '</select></div>' + pickBtn(c, 'bdImg') :
         bt === 'grad' ? colorRow('始まりの色', c, 'bdC') + colorRow('終わりの色', c, 'bdC2') + numRow('角度', c, 'bdAng') : colorRow('色', c, 'bdC'));
    case 'stShadow': return numRow('不透明度', c, 'shOp') + numRow('ずれ X', c, 'shX') + numRow('ずれ Y', c, 'shY') + numRow('ぼかし', c, 'shB') + colorRow('色', c, 'shC');
    case 'stCrop': return numRow('左', c, 'cpL') + numRow('右', c, 'cpR') + numRow('上', c, 'cpT') + numRow('下', c, 'cpB');
    case 'stMask': return maskRows(c, false);
    case 'pm': return pmForm(c);
    case 'stGrad': var gt = dv(c, 'grT');
      return '<div class="fg"><span>種類</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="grT" aria-label="グラデーションの種類">' + [['linear', 'リニア'], ['radial', '円形']].map(function (x) { return '<option value="' + x[0] + '"' + (gt === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>' +
        numRow('不透明度', c, 'grOp') + (gt === 'radial' ? '' : numRow('角度', c, 'grAng')) + numRow('中心 X', c, 'grX') + numRow('中心 Y', c, 'grY') + numRow('広がり', c, 'grS') +
        colorRow('始まりの色', c, 'grA') + numRow('始まりの不透明度', c, 'grAo') + colorRow('終わりの色', c, 'grB') + numRow('終わりの不透明度', c, 'grBo');
    case 'stBevel': return numRow('幅', c, 'bvW') + numRow('光の強さ', c, 'bvL');
  }
  return '';
}
/* 選択範囲の欄：形（アイコンのボタン）・位置・大きさ・回転・境界のぼかし・広げる／狭める・反転 */
var SEL_SHAPES = [['rect', '四角形', '<rect x="3" y="3" width="14" height="10" fill="none" stroke="currentColor" stroke-width="1.6"/>'], ['ellipse', '楕円', '<ellipse cx="10" cy="8" rx="7.5" ry="5" fill="none" stroke="currentColor" stroke-width="1.6"/>'],
  ['path', 'パス', '<path d="M3 13 6 3 15 5 17 13z" fill="none" stroke="currentColor" stroke-width="1.4"/><g fill="currentColor"><rect x="1.6" y="11.6" width="2.8" height="2.8"/><rect x="4.6" y="1.6" width="2.8" height="2.8"/><rect x="13.6" y="3.6" width="2.8" height="2.8"/><rect x="15.6" y="11.6" width="2.8" height="2.8"/></g>']];
SEL_SHAPES.push(['auto', '自動選択', '<path d="M3 15 12 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 1.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7zM6 2l.5 1.2 1.2.5-1.2.5L6 5.4l-.5-1.2-1.2-.5 1.2-.5zM17.5 8l.4 1 1 .4-1 .4-.4 1-.4-1-1-.4 1-.4z" fill="currentColor"/>']);
var SEL_AUTO = [['color', '色の範囲'], ['person', '人物'], ['face', '顔']];
/* 自動選択の欄：選ぶもの（色の範囲・人物・顔）と、それぞれの設定。人物・顔のマスクはクリップに 1 つで、エフェクトと共用 */
/** 選択範囲の追跡（段階 4）：前方・後方へ追う、キーフレームの細かさ、状態 */
function selTrackRows(c) {
  var id = String(c.id), clip = C(id.split('::')[0]), key = id.split('::')[1] || 'sel'; if (!clip) return '';
  if (!selTrackable(clip, c)) return '<div class="fg"><span>追跡</span><span class="mu">デスクトップ版の映像のクリップで使用できます</span></div>';
  var run = selTracking(clip, key), info = selTrackInfo(clip, key), d = info ? info.d : (c.slTk && c.slTk.d) || 'mid';
  return '<div class="fg"><span>追跡</span><span class="row" style="gap:6px">' + btn(TRI.l + '後方へ追う', 'selGo', id + '|back', 's', '後方へ追跡') + btn('止める', 'trStop', '', 's') + btn('前方へ追う' + TRI.r, 'selGo', id + '|fwd', 's', '前方へ追跡') + '</span></div>' +
    '<div class="fg"><span>キーフレーム</span><span class="seg">' + SEL_DETAIL.map(function (q) { return btn(q[1], 'selDet', id + '|' + q[0], 's' + (d === q[0] ? ' on' : '')); }).join('') + '</span></div>' +
    (run ? '<div class="fg"><span></span><span class="row" style="gap:8px;flex:1"><span class="prog" style="flex:1"><i data-trbar style="width:' + Math.round(TRK.job.p * 100) + '%"></i></span><span class="t-ac">追跡中</span></span></div>'
      : info ? '<div class="fg"><span>状態</span><span><span class="t-ok">追跡済み</span>　' + tc(info.a) + '〜' + tc(info.b) + '</span></div><div class="seldrop" style="padding-left:12px">動きが変わるところだけに ' + info.k + ' 個（全 ' + info.n + ' フレーム）</div>' +
        '<div class="row" style="justify-content:flex-end">' + ibt('追跡の結果を消す', 'selTkClear', id, 's') + '</div>' : '');
}
function selAutoRows(c) {
  var a = dv(c, 'slA') || 'color', clip = C(String(c.id).split('::')[0]) || c, pick = S.selPick === c.id, col = dv(c, 'slC');
  return '<div class="fg"><span>選ぶもの</span><span class="seg">' + SEL_AUTO.map(function (q) { return '<button class="b s' + (a === q[0] ? ' on' : '') + '" aria-pressed="' + (a === q[0]) + '"' + A('fxSet', c.id + '|slA|' + q[0]) + '>' + q[1] + '</button>'; }).join('') + '</span></div>' +
    (a === 'color' ? '<div class="fg"><span>色</span><span class="row" style="gap:6px"><button class="cpk" data-cpk data-cid="' + c.id + '" data-k="slC" data-v="' + h(col) + '" aria-label="色" title="色" style="background:' + h(col) + '"></button>' +
        '<button class="b s' + (pick ? ' on' : '') + '" aria-pressed="' + pick + '"' + A('selPick', c.id) + '>' + ic('pipette', 12) + ' スポイト</button></span></div>' +
        (pick ? '<div class="seldrop" style="padding-left:12px">プレビューをクリックして色を選びます（Esc でやめる）</div>' : '') + numRow('許容量', c, 'slT')
     : a === 'person' ? segRow(clip) : faceRows(clip));
}
function selForm(c) {
  var sh = dv(c, 'slS') || 'rect';
  return '<div class="fg"><span>形</span><div class="sgx">' + SEL_SHAPES.map(function (q) {
    var drawing = q[0] === 'path' && S.selDraw && S.selDraw.id === c.id;
    return '<button class="' + ((sh === q[0] && !(S.selDraw && S.selDraw.id === c.id)) || drawing ? 'on' : '') + '" aria-pressed="' + (sh === q[0]) + '"' + (q[0] === 'path' ? A('selPath', c.id) : A('fxSet', c.id + '|slS|' + q[0])) + '><svg viewBox="0 0 20 16" aria-hidden="true">' + q[2] + '</svg>' + q[1] + '</button>';
  }).join('') + '</div></div>' +
    (S.selDraw && S.selDraw.id === c.id ? '<div class="seldrop" style="padding-left:12px">プレビュー上で頂点を配置し、最初の点をクリックすると閉じます（Esc でやめる）</div>' :
     sh === 'path' ? '<div class="fg"><span></span><button class="b s"' + A('selRedraw', c.id) + '>パスを描き直す</button></div><div class="seldrop" style="padding-left:12px">点をドラッグで移動・辺をダブルクリックで点を追加・Alt＋クリックで点を削除</div>' : '') +
    (sh === 'auto' ? selAutoRows(c) : numRow('位置 X', c, 'slX') + numRow('位置 Y', c, 'slY') + numRow('幅', c, 'slW') + numRow('高さ', c, 'slH') + numRow('回転', c, 'slR') + selTrackRows(c)) +
    numRow('境界のぼかし', c, 'slF') + numRow('広げる・狭める', c, 'slE') +
    '<div class="fg"><span>反転</span><label class="row" style="gap:6px;cursor:pointer"><input type="checkbox" data-in="fxChk" data-cid="' + c.id + '" data-k="slInv"' + (+dv(c, 'slInv') ? ' checked' : '') + ' aria-label="範囲の外にかける">範囲の外にかける</label></div>';
}
/** エフェクトの欄を並べる。選択範囲の下（次の選択範囲の前まで）は、字下げした枠に入れる（その範囲にかかる） */
function unitList(c, keys, drag) {
  var out = '', open = false;
  keys.forEach(function (u) {
    if (baseOf(u) === 'sel' && !isOff(c, u)) { if (open) out += selEnd(); out += unitSec(c, u, drag) + '<div class="selin" data-selin="' + u + '">'; open = true; return; }
    out += unitSec(c, u, drag);
  });
  if (open) out += selEnd();
  return out;
}
function selEnd() { return '<div class="seldrop">この枠の中のエフェクトが、選択範囲にかかります（見出しをドラッグして出し入れ）</div></div>'; }
function unitSec(c, key, drag) {
  /* 2 つ目からは、値を c.fxx に持つ（欄の id は 'クリップ::鍵'）。見出しは「シャドー 2」など */
  var off = isOff(c, key), c0 = c; if (off) c = fxShown(c, key);
  var u = baseOf(key), n = key.split('~')[1], host = n ? Object.assign({ id: c.id + '::' + key, type: c.type }, c.fxx[key]) : c, title = u === 'pm' ? pmTitle(host, n) : (u === 'stBorder' && dv(host, 'bdJ') === 'sq' ? '角縁取り' : UNIT_TITLE[u]) + (FXN_BY[u] && FXN_BY[u].kind === 'ctl' && host[u + 'N'] ? '：' + h(host[u + 'N']) : n ? ' ' + n : u === 'sel' ? ' 1' : '');
  var html = fsec(n ? 'fx_' + key : u === 'vig' ? 'fxvig' : u, title, null, unitBody(host, u), 2);
  html = html.replace('</button>', '</button><button class="ib fxx" aria-label="' + title + 'を削除" title="削除"' + A('fxOff', off ? c.id + '|!' + key : n ? host.id + '|' : c.id + '|' + UNIT_KEYS[u].join(',')) + '>' + ic('close', 12) + '</button>');
  return withToggle(html, c0, key, title).replace('<div class="fs fst', '<div data-fxu="' + key + '"' + (drag ? ' data-fxdrag' : '') + ' class="fs fst');
}

/** 編集のページのインスペクタに出す、足したエフェクトの項目（エフェクトのページと同じ欄。並べ替えはここではしない） */
export function addedFx(c) {
  if (!c || c.type === 'adj' || c.type === 'trans') return '';
  var m = c.m && M(c.m), pic = c.type === 'media' && m && (m.k === '映像' || m.k === '画像');
  if (!pic && !(c.type === 'title' && c.st !== 'credit')) return '';
  return unitList(c, shownOrder(c, hasColor(c)), false);
}

/** 調整レイヤーの色補正の欄 */
export function adjColorSec(c) { return withToggle(fsec('color', '色補正', null, colorForm(isOff(c, 'color') ? fxShown(c, 'color') : c), 1), c, 'color', '色補正'); }
/* 右：エフェクトコントロール */
function controls(c) {
  if (!c) return '<div class="mu" style="padding:16px">再生ヘッドの位置にクリップがありません</div>';
  var m = c.m && M(c.m), pic = c.type === 'media' && m && (m.k === '映像' || m.k === '画像'), out = '';
  /* インスペクタの項目（クリップ・テロップの文字・図形・音量・台本行・クリップの色など）。ここで別に出すもの（モーション・アニメーション・背景・範囲・色補正・開始トランジション）は除く */
  var skip = { motion: 1, tanim: 1, tbg: 1, mask: 1, color: 1 }, ins = inspectorSecs(c), insTop = '', insEnd = '';
  if (c.type !== 'trans') skip.trans = 1;
  var insClr = '';
  ins.forEach(function (q) { if (skip[q.key]) return; if (q.key === 'clip' || q.key === 'shape' || q.key === 'trans') insTop += q.html; else if (q.key === 'clipclr') insClr += q.html; else insEnd += q.html; });
  /* 複数を選んでいるとき（テロップ以外）は、インスペクタと同じまとめだけ */
  if (S.sel.length > 1 && !multiTitles() && !(S.sel.length === 2 && C(S.sel[0]) && C(S.sel[0]).link && C(S.sel[0]).link === (C(S.sel[1]) || {}).link)) return insTop + insEnd + insClr;
  out += insTop;
  if (stabShown(c)) out += fsec('stab', '手ぶれ補正', null, stabForm(c, numRow), 1).replace('</button>', '</button><button class="ib fxx" aria-label="手ぶれ補正を削除" title="削除"' + A('stabOff', c.id) + '>' + ic('close', 12) + '</button>');
  /* トラッキング：左の一覧から付けたもの（trM）か、追跡の結果があるときだけ。× で外す（結果も消す） */
  if (HOST && HOST.track && isVideoClip(c) && (c.trM || c.track)) out += fsec('track', 'トラッキング', null, trackForm(c), 1).replace('</button>', '</button><button class="ib fxx" aria-label="トラッキングを削除" title="削除"' + A('trOff', c.id) + '>' + ic('close', 12) + '</button>');
  if (c.type === 'adj' && !isAux(c)) out += fsec('mask', '範囲', null, maskForm(c), 1);
  /* テロップ・図形の位置などは、インスペクタと同じく「テロップ」「図形」の項目（insTop）に入っている */
  if (c.type !== 'adj' && canKf(c) && c.type !== 'title') out += fsec('fxmotion', 'モーション', null, motionForm(c), 1);
  var tit = c.type === 'title' && c.st !== 'credit', fxs = '';
  if (pic || tit || c.type === 'adj' && !isAux(c)) {
    /* 付けているエフェクトだけ、掛ける順に出す（見出しをドラッグして順を変える。× で外す） */
    if (c.type === 'adj') out += adjColorSec(c);
    else fxs = unitList(c, shownOrder(c, hasColor(c)), true);
  }
  if (c.type === 'adj') fxs += unitList(c, shownOrder(c, false).filter(function (u) { var d = FXN_BY[baseOf(u)]; return d && d.kind === 'ctl'; }), false);
  var tq = c.type === 'media' && trPairs().filter(function (q) { return q.b === c; })[0];
  if (tq) out += fsec('tin', '開始トランジション', null, tq ? '<div class="fg"><span>種類</span><select class="inp" data-in="trk" aria-label="トランジションの種類">' + TRANSITIONS.map(function (x) { return '<option value="' + x.id + '"' + (x.id === tq.k ? ' selected' : '') + '>' + h(x.name) + '</option>'; }).join('') + '</select></div>' + trColorRow(c, tq.k) + numRow('長さ', c, 'xd') + '<div class="row" style="justify-content:flex-end;padding-top:8px">' + ibt('削除', 'trDel', c.id, 's') + '</div>' : '<div class="mu" style="padding:6px 0">なし</div>', 1);
  /* 色補正を付けていない映像・画像も、インスペクタと同じく色補正を変えられるように */
  /* 足したエフェクトは、音量・台本行の下（クリップの色の上）に出す */
  /* アニメーションは、3D・立体化のすぐ下に出す（インスペクタと同じ） */
  out += insEnd + (tit ? tanimSec(c) : '') + fxs + insClr;
  return out;
}

/* 拡大・スクロール：Ctrl（Mac は ⌘）＋ホイールで拡大・縮小（ポインターの位置を中心に）。Shift＋ホイール・横のスクロールで左右に動かす */
var WQ = 0;
function onWheel(e) {
  if (S.page !== 'fx') return;
  var tl = e.target.closest && e.target.closest('[data-fxtl]'); if (!tl || tl.dataset.kfc != null) return;
  var ar = tl.querySelector('[data-fxar]'); if (!ar) return;
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); var r = ar.getBoundingClientRect(); fxZoom(wheelZoom(e), Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); return; }
  var dx = wheelPx(e, e.deltaX), dy = wheelPx(e, e.deltaY);
  if (e.shiftKey && !dx) { dx = dy; dy = 0; }
  e.preventDefault();
  /* 縦：プロパティの行を上下に（はみ出しているときだけ）。横：拡大しているときに左右に */
  if (dy && Math.abs(dy) >= Math.abs(dx)) {
    var tot = +tl.dataset.h || 0, vis = tl.clientHeight - 36 - (tl.querySelector('[data-fxsb]') ? 10 : 0), mx = Math.max(0, tot - vis), o = Math.max(0, Math.min(mx, (S.fxvy || 0) + dy / (tl.getBoundingClientRect().height / Math.max(1, tl.offsetHeight))));
    if (o !== (S.fxvy || 0)) { S.fxvy = o; if (!WQ) WQ = requestAnimationFrame(function () { WQ = 0; draw(); }); }
    return;
  }
  if (!dx || fxView().z <= 1.0001) return;
  var w = ar.getBoundingClientRect().width || 1; fxScroll(dx / w);
}
/* スクロールバー：つまみを左右にドラッグ。バーの空いた所を押すと、そこへ動く */
function onBarDown(e) {
  var sb = e.target.closest && e.target.closest('[data-fxsb]'); if (!sb || e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  var r = sb.getBoundingClientRect(), v = fxView(), th = e.target.tagName === 'I';
  if (!th) { v.o = (e.clientX - r.left) / r.width - 0.5 / v.z; fxView(); draw(); }
  var x0 = e.clientX, o0 = fxView().o;
  var mv = function (ev) { v.o = o0 + (ev.clientX - x0) / r.width; fxView(); draw(); };
  var up = function () { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
/* クリップの長さのタイムライン：押した位置へ再生ヘッドを動かす（そのまま左右に動かせる）。◇は左右にドラッグでキーフレームの時刻を変える */
function onDown(e) {
  if (S.page !== 'fx' || e.button !== 0) return;
  var ar = e.target.closest && e.target.closest('[data-fxar]'); if (!ar) return;
  var tl = ar.closest('[data-fxtl]'), a = +tl.dataset.s, b = +tl.dataset.e, r = ar.getBoundingClientRect(), c = fxClip(); if (!c) return;
  var fr = frameSec() || 1 / 30, tAt = function (x) { return a + (b - a) * Math.max(0, Math.min(1, (x - r.left) / r.width)); };
  e.preventDefault();
  /* 再生ヘッド（線・つまみ）をつかんだら、そのまま左右に動かす */
  if (e.target.closest('[data-fxhead]')) {
    var mvh = function (ev) { setProg(tAt(ev.clientX)); };
    var uph = function () { removeEventListener('pointermove', mvh); removeEventListener('pointerup', uph); noSel(false); draw(); };
    noSel(true); addEventListener('pointermove', mvh); addEventListener('pointerup', uph);
    return;
  }
  /* ベジェのつまみ：ドラッグで、その区間の変わり方をベジェにする（離したときに 1 回の操作として残す） */
  var hk = e.target.closest('[data-kfh]');
  if (hk) {
    var hq = hk.dataset.kfh.split('|'), hp = hq[0], hj = +hq[1], hw = +hq[2], HL = c.kf && c.kf[hp], ka = HL && HL[hj], kb = HL && HL[hj + 1]; if (!ka || !kb) return;
    var lo0 = +hk.dataset.lo, hi0 = +hk.dataset.hi, y0 = +hk.dataset.y0, hh = +hk.dataset.hh, q0 = bzOf(ka.e) || [1 / 3, 1 / 3, 2 / 3, 2 / 3];
    var Ta0 = c.start + (ka.t - c.in), Tb0 = c.start + (kb.t - c.in), va0 = +hk.dataset.va, dv0 = +hk.dataset.vb - va0;
    mark(); speedKfPrep(c, hp); noSel(true);
    var hmv = function (ev) {
      var xr = Math.max(0, Math.min(1, (tAt(ev.clientX) - Ta0) / (Tb0 - Ta0))), v = lo0 + (1 - (ev.clientY - r.top - y0) / hh) * (hi0 - lo0), yr = Math.max(-2, Math.min(3, (v - va0) / dv0));
      if (hw === 1) { q0[0] = xr; q0[1] = yr; } else { q0[2] = xr; q0[3] = yr; }
      ka.e = bzEase(q0[0], q0[1], q0[2], q0[3]);
      paintKf(c); redrawProg();
    };
    var hup = function () { removeEventListener('pointermove', hmv); removeEventListener('pointerup', hup); noSel(false); changed(); };
    addEventListener('pointermove', hmv); addEventListener('pointerup', hup);
    return;
  }
  /* ボーンのまとまりの◇：同じ時刻のキーフレームをまとめて選び、まとめて動かす */
  var gd = e.target.closest('[data-kfg]');
  if (gd) {
    var gq = gd.dataset.kfg.split('|'), gt = +gq[1], gL = keysOf(c, gq[0], gt), ga = e.shiftKey || e.ctrlKey || e.metaKey, inS = gL.every(function (x) { return kfIsSel(c, x[0], x[1]); }); if (!gL.length) return;
    if (!inS) { if (ga) gL = gL.filter(function (x) { return !kfIsSel(c, x[0], x[1]); }); kfSelect(c, gL, ga); }
    if (gq[0][0] !== '#') S.kfProp = gq[0]; return kfGroupDrag(c, e, tAt, fr, function () { setProg(c.start + (gt - c.in)); draw(); });
  }
  var d = e.target.closest('[data-kfd]'), moved = false, x0 = e.clientX;
  if (d) {
    var q = d.dataset.kfd.split('|'), p = q[0], j = +q[1], L = c.kf && c.kf[p], k = L && L[j]; if (!k) return;
    /* 選んでいるキーフレームが 2 つ以上あり、その 1 つをつかんだら、選んでいるものをまとめて動かす */
    if (kfIsSel(c, p, k.t) && S.kfSel.length > 1) return kfGroupDrag(c, e, tAt, fr);
    var lo = j > 0 ? L[j - 1].t + fr : -1e9, hi = j < L.length - 1 ? L[j + 1].t - fr : 1e9;
    var mv = function (ev) {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) { mark(); moved = true; }
      var T0 = Math.round(tAt(ev.clientX) / fr) * fr, s0 = Math.max(lo, Math.min(hi, c.in + (T0 - c.start)));
      k.t = +s0.toFixed(4); d.style.left = Math.max(0, Math.min(100, (c.start + (k.t - c.in) - a) / Math.max(0.01, b - a) * 100)) + '%';
      setProg(c.start + (k.t - c.in));
    };
    var up = function () { removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      if (moved) changed(); else { S.kfProp = p; kfSelect(c, [[p, k.t]], e.shiftKey || e.ctrlKey || e.metaKey); setProg(c.start + (k.t - c.in)); draw(); } };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
    return;
  }
  /* 行（キーフレームの並ぶ所）でドラッグすると、範囲で選ぶ。動かさずに離したら、その位置へ再生ヘッドを動かす */
  var lane = e.target.closest('[data-kfarea]');
  if (lane) {
    var add = e.shiftKey || e.ctrlKey || e.metaKey, y0 = e.clientY, box = null;
    var mvm = function (ev) {
      if (!box) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 4) return; box = document.createElement('div'); box.className = 'kfmq'; ar.appendChild(box); noSel(true); }
      var x1 = Math.min(x0, ev.clientX), x2 = Math.max(x0, ev.clientX), y1 = Math.min(y0, ev.clientY), y2 = Math.max(y0, ev.clientY);
      /* 画面の拡大・縮小（表示サイズ）の分を戻して、枠の中の座標にする */
      var zk = r.width / Math.max(1, ar.offsetWidth) || 1;
      box.style.cssText = 'left:' + (x1 - r.left) / zk + 'px;top:' + (y1 - r.top) / zk + 'px;width:' + (x2 - x1) / zk + 'px;height:' + (y2 - y1) / zk + 'px';
      box._r = [x1, y1, x2, y2];
    };
    var upm = function () {
      removeEventListener('pointermove', mvm); removeEventListener('pointerup', upm); noSel(false);
      if (!box) { if (!add) S.kfSel = []; setProg(tAt(x0)); draw(); return; }
      var R0 = box._r || [0, 0, 0, 0], hits = []; box.remove();
      [].forEach.call(ar.querySelectorAll('[data-kfd],[data-kfg]'), function (el) {
        var rb = el.getBoundingClientRect(), cx0 = rb.left + rb.width / 2, cy0 = rb.top + rb.height / 2;
        if (cx0 >= R0[0] && cx0 <= R0[2] && cy0 >= R0[1] && cy0 <= R0[3]) { if (el.dataset.kfg) { var g2 = el.dataset.kfg.split('|'); keysOf(c, g2[0], +g2[1]).forEach(function (x) { if (!hits.some(function (y) { return y[0] === x[0] && y[1] === x[1]; })) hits.push(x); }); return; } var q2 = el.dataset.kfd.split('|'), L2 = c.kf && c.kf[q2[0]], k2 = L2 && L2[+q2[1]]; if (k2 && !hits.some(function (y) { return y[0] === q2[0] && y[1] === k2.t; })) hits.push([q2[0], k2.t]); }
      });
      kfSelect(c, hits, add); draw();
    };
    addEventListener('pointermove', mvm); addEventListener('pointerup', upm);
    return;
  }
  setProg(tAt(e.clientX));
  var mv2 = function (ev) { setProg(tAt(ev.clientX)); };
  var up2 = function () { removeEventListener('pointermove', mv2); removeEventListener('pointerup', up2); draw(); };
  addEventListener('pointermove', mv2); addEventListener('pointerup', up2);
}

/* ---------- 選んだキーフレームをまとめて動かす（同じ時間だけ。フレームの区切りにそろえる） ---------- */
export function kfRefs(c) {
  return (S.kfSel || []).map(function (x) { var L = c.kf && c.kf[x[0]], k = L && L.filter(function (y) { return Math.abs(y.t - x[1]) < 1e-4; })[0]; return k ? { p: x[0], L: L, k: k, t0: k.t } : null; }).filter(Boolean);
}
function kfGroupDrag(c, e, tAt, fr, click) {
  var refs = kfRefs(c), x0 = e.clientX, moved = false, raf = 0;
  /* 動かせる範囲：いちばん早いものが素材の頭（0 秒）より前に出ない */
  var minT = Math.min.apply(null, refs.map(function (r) { return r.t0; }));
  var maxT = Math.max.apply(null, refs.map(function (r) { return r.t0; })), g0 = c.in + (tAt(x0) - c.start), org = g0 > (minT + maxT) / 2 ? minT : maxT;
  var mv = function (ev) {
    if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    if (!moved) { mark(); moved = true; }
    /* Alt：反対の端を動かさずに、間隔を伸び縮みさせる（After Effects と同じ） */
    if (ev.altKey && maxT - minT > 1e-3 && Math.abs(g0 - org) > 1e-3) { var sf = Math.max(0.02, (c.in + (tAt(ev.clientX) - c.start) - org) / (g0 - org)); refs.forEach(function (r) { r.k.t = +Math.max(0, org + Math.round((r.t0 - org) * sf / fr) * fr).toFixed(4); }); }
    else { var dt = Math.round((tAt(ev.clientX) - tAt(x0)) / fr) * fr; dt = Math.max(-minT, dt); refs.forEach(function (r) { r.k.t = +(r.t0 + dt).toFixed(4); }); }
    S.kfSel = refs.map(function (r) { return [r.p, r.k.t]; });
    if (!raf) raf = requestAnimationFrame(function () { raf = 0; refs.forEach(function (r) { r.L.sort(function (a, b) { return a.t - b.t; }); }); draw(); });
  };
  var up = function () {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
    if (!moved) { if (click) click(); return; }
    /* 動かした先に、選んでいない同じ時刻のキーフレームがあれば、動かしたほうを残す */
    var props = {}; refs.forEach(function (r) { (props[r.p] = props[r.p] || { L: r.L, moved: [] }).moved.push(r.k); });
    Object.keys(props).forEach(function (p) {
      var L = props[p].L, mv2 = props[p].moved;
      c.kf[p] = L.filter(function (k) { return mv2.indexOf(k) >= 0 || !mv2.some(function (m) { return Math.abs(m.t - k.t) < KF_EPS; }); }).sort(function (a, b) { return a.t - b.t; });
    });
    changed();
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}

/* ---------- キーフレームのコピー・貼り付け ----------
   S.kfClip：{ items: [{ p プロパティ, dt いちばん早いものからの秒, v 値, e 変わり方 }] }。
   貼り付けは、エフェクトページで選んでいるクリップ（別のクリップ・テロップでもよい）の、再生ヘッドの位置から */
export function kfCopySel(cut) {
  var c = C(S.kfSelC); if (S.page !== 'fx' || !c || !(S.kfSel || []).length) return false;
  var refs = kfRefs(c); if (!refs.length) return false;
  var t0 = Math.min.apply(null, refs.map(function (r) { return r.k.t; }));
  S.kfClip = { items: refs.map(function (r) { return { p: r.p, dt: +(r.k.t - t0).toFixed(4), v: r.k.v, q: r.k.q, e: r.k.e }; }) };
  if (cut) kfDeleteSel(); else toast(refs.length + ' 個のキーフレームをコピーしました');
  return true;
}
export function kfPaste() {
  if (S.page !== 'fx' || !S.kfClip) return false;
  var c = fxClip(); if (!c) { toast('貼り付けるクリップを選んでください'); return true; }
  if (!canKf(c)) { toast('このクリップにはキーフレームを付けられません'); return true; }
  var s0 = c.in + (S.t.edit - c.start), skip = 0, put = [];
  mark();
  if (S.kfClip.items.some(function (it) { return it.p === 'spd'; })) speedKfPrep(c, 'spd');
  S.kfClip.items.forEach(function (it) {
    var p = it.p, inst = p.indexOf('/') > 0 ? p.slice(0, p.indexOf('/')) : null;
    /* 重ねたエフェクトの値は、貼り付け先に同じエフェクトがあるときだけ。それ以外は、モーション・エフェクト・テロップの値 */
    var ok = isPk(p) ? canPose(c) : inst ? !!(c.fxx && c.fxx[inst]) : KF_PROPS.indexOf(p) >= 0 || !!PROPS[p];
    if (!ok) { skip++; return; }
    var t = +(s0 + it.dt).toFixed(4), L = ((c.kf = c.kf || {})[p] || []).filter(function (k) { return Math.abs(k.t - t) >= KF_EPS; });
    var k = { t: t, v: it.v }; if (it.q) k.q = it.q.slice(); if (it.e && it.e !== 'linear') k.e = it.e;
    L.push(k); L.sort(function (a, b) { return a.t - b.t; }); c.kf[p] = L; put.push([p, t]);
  });
  if (!put.length) { HIST.pop(); toast('このクリップに貼り付けられるキーフレームがありません'); return true; }
  S.kfSel = put; S.kfSelC = c.id; S.kfProp = put[0][0];
  changed(); toast(put.length + ' 個のキーフレームを貼り付けました' + (skip ? '（' + skip + ' 個はこのクリップにないエフェクトのため除きました）' : ''));
  return true;
}

/* ---------- キーフレームの選択（S.kfSel：[プロパティ, 素材の秒] の並び。S.kfSelC はそのクリップ） ---------- */
export function kfIsSel(c, p, t) { return S.kfSelC === c.id && (S.kfSel || []).some(function (x) { return x[0] === p && Math.abs(x[1] - t) < 1e-4; }); }
export function kfSelect(c, list, add) {
  if (S.kfSelC !== c.id || !add) { S.kfSel = []; S.kfSelC = c.id; }
  list.forEach(function (x) { var i = S.kfSel.findIndex(function (y) { return y[0] === x[0] && Math.abs(y[1] - x[1]) < 1e-4; }); if (i >= 0) { if (add && list.length === 1) S.kfSel.splice(i, 1); } else S.kfSel.push(x); });
}
/** 選んだキーフレームを消す（1 つも残らなくなったプロパティは、その時点の値で止める） */
function kfDeleteSel() {
  var c = C(S.kfSelC); if (!c || !c.kf || !(S.kfSel || []).length) return false;
  mark();
  S.kfSel.forEach(function (x) {
    var L = c.kf[x[0]]; if (!L) return;
    var i = L.findIndex(function (k) { return Math.abs(k.t - x[1]) < 1e-4; }); if (i < 0) return;
    if (L.length === 1) { setBase(c, x[0], kfVal(L[0])); delete c.kf[x[0]]; } else L.splice(i, 1);
  });
  if (!Object.keys(c.kf).length) delete c.kf;
  S.kfSel = []; changed(); return true;
}
/* ドラッグ中は文字を選べないようにする（選んで青くなるのを防ぐ） */
export function noSel(on) { document.body.classList.toggle('nosel', on); if (on) try { getSelection().removeAllRanges(); } catch (e) {} }
/* 一覧のエフェクトを、エフェクトコントロール（右のパネル）かプレビューへドラッグして付ける */
function onLibDown(e) {
  if (S.page !== 'fx' || e.button !== 0) return;
  var it = e.target.closest && e.target.closest('[data-a="fxApply"]'); if (!it) return;
  var id = it.dataset.v, x0 = e.clientX, y0 = e.clientY, gh = null, over = null;
  var target = function (ev) { var el = document.elementFromPoint(ev.clientX, ev.clientY); return el && el.closest('.pc .mon, .pn.r:not(.insc), .pn.r.insc'); };
  var mv = function (ev) {
    if (!gh) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return; noSel(true); gh = document.createElement('div'); gh.className = 'fxgh'; gh.textContent = it.innerText; document.body.appendChild(gh); }
    gh.style.left = ev.clientX + 12 + 'px'; gh.style.top = ev.clientY + 8 + 'px';
    var t = target(ev); if (t !== over) { if (over) over.classList.remove('fxdrop'); over = t; if (over) over.classList.add('fxdrop'); }
  };
  var up = function (ev) {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
    noSel(false); if (!gh) return; gh.remove(); if (over) over.classList.remove('fxdrop');
    if (target(ev)) { S.fx = id; fxApplySel(fxClip(), id); }
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}

/* エフェクトの欄の見出しをドラッグして、掛ける順を変える */
function onSecDown(e) {
  if (S.page !== 'fx' || e.button !== 0) return;
  var hd = e.target.closest && e.target.closest('[data-fxdrag]>.h'); if (!hd || e.target.closest('.fxx,.fxon')) return;
  var sec = hd.parentElement, u = sec.dataset.fxu, y0 = e.clientY, gh = null, line = null, before = undefined;
  var mv = function (ev) {
    if (!gh) { if (Math.abs(ev.clientY - y0) < 6) return; noSel(true); gh = document.createElement('div'); gh.className = 'fxgh'; gh.textContent = hd.innerText.trim(); document.body.appendChild(gh); line = document.createElement('div'); line.className = 'fxline'; document.body.appendChild(line); sec.classList.add('fxmoving'); }
    gh.style.left = ev.clientX + 12 + 'px'; gh.style.top = ev.clientY + 8 + 'px';
    var L = [].slice.call(document.querySelectorAll('[data-fxdrag]')), at = null;
    for (var i = 0; i < L.length; i++) { var r = L[i].getBoundingClientRect(); if (ev.clientY < r.top + r.height / 2) { at = L[i]; break; } }
    before = at ? at.dataset.fxu : null;
    var ref = at || L[L.length - 1], rr = ref.getBoundingClientRect();
    line.style.left = rr.left + 'px'; line.style.width = rr.width + 'px'; line.style.top = (at ? rr.top : rr.bottom) - 1 + 'px';
  };
  var up = function () {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
    noSel(false); if (!gh) return; gh.remove(); line.remove(); sec.classList.remove('fxmoving');
    var c = fxClip(); if (!c || before === u) return;
    mark(); moveBefore(c, u, before); changed();
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}

/* キーフレームの行の高さを変える（見出しの下の境目をドラッグ） */
function onKfResize(e) {
  var g = e.target.closest && e.target.closest('[data-kfrs]'); if (!g) return;
  e.preventDefault(); e.stopPropagation();
  var p = g.dataset.kfrs, y0 = e.clientY, H = S.kfH || (S.kfH = {}), h0 = H[p] || (fxNew() ? rowH() : 44), z = g.getBoundingClientRect().height / 6 || 1;
  var mv = function (ev) { H[p] = Math.max(fxNew() ? 24 : 28, Math.min(240, Math.round(h0 + (ev.clientY - y0) / z))); if (fxNew()) return drawTL(); paintKf(fxClip()); };
  var up = function () { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); noSel(false); };
  noSel(true); addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
export function init() {
  document.addEventListener('pointerdown', onKfResize, true);
  document.addEventListener('pointerdown', onFocusDown, true);
  document.addEventListener('pointerdown', onBarDown, true);
  document.addEventListener('pointerdown', onDown);
  /* エフェクトページ：Delete・Backspace で、選んだキーフレームを消す（文字の欄に入力中は除く） */
  addEventListener('keydown', function (e) {
    if (S.page !== 'fx' || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
    var t = e.target, tag = t && t.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    if (!(S.kfSel || []).length || !kfFocus()) return;
    e.preventDefault(); e.stopPropagation(); kfDeleteSel();
  }, true);
  document.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('pointerdown', onSecDown);
  document.addEventListener('pointerdown', onLibDown);
  R.fx = function () {
    var c = fxClip(), after = S.ba !== 'before';
    E.noFx = after || !c ? null : c.id;
    if (c && S.sel.indexOf(c.id) < 0) autoSel3(S.sel = [c.id]);
    var q = { bar: bar3(), lib: ph('エフェクト') +
      '<div style="padding:10px 12px"><input class="inp" type="search" placeholder="エフェクトを検索" aria-label="エフェクトを検索" data-in="fxq" value="' + h(S.fxq || '') + '" style="width:100%"></div><div class="scroll">' + libPanel(c) + '</div>',
      head: ph('プレビュー', '<span class="x">' + h(clipName(c)) + '</span><span class="seg">' + btn('適用前', 'ba', 'before', 's' + (after ? '' : ' on')) + btn('適用後', 'ba', 'after', 's' + (after ? ' on' : '')) + '</span>' + guideBtn()),
      mon: '<div class="mon' + monCls3() + '" ' + pvh('fxP', 290) + '"><canvas data-prog ' + canvasAttrs() + ' ' + pvh('fxP', 270) + ';width:auto;aspect-ratio:var(--ar,16/9);max-width:100%;object-fit:contain;display:block"></canvas>' +
      (c && ((isVideoClip(c) || c.fc) && HOST || selList(c).length || pathList(c).length || S.pmDraw && S.pmDraw.cid === c.id || c.type === 'adj' && (c.maskS === 'path' || S.pDraw && S.pDraw.cid === c.id)) ? '<canvas data-trov="' + c.id + '" style="position:absolute;' + (S.trSel || S.pDraw && S.pDraw.cid === c.id ? 'cursor:crosshair' : S.trDets && S.trDets.cid === c.id || c.fc && c.fcT === 'sel' ? 'cursor:pointer' : 'pointer-events:none') + '"></canvas>' : '') + canvas3() + vsplitter('fxP') + '</div>',
      mid: '<span class="mid">' + ibtn('inPt', 'イン点を設定（I キー）', 'pin') + ibtn('outPt', 'アウト点を設定（O キー）', 'pout') + '<span class="vsep"></span>' + ibtn('toStart', '前のカットへ', 'fxPrevCut') + ibtn('back', '1フレーム戻る（←）', 'fb') + playBtn(E.playing) + ibtn('fwd', '1フレーム進む（→）', 'ff') + ibtn('nextCut', '次のカットへ', 'fxNextCut')+ramBtn() + '<span class="vsep"></span>' + ibtn('split', '再生ヘッドで分割' + (fxNew() ? '（Ctrl＋K）' : '（S キー）'), 'split') + '</span>',
      ins: (insClosed() ? '<div class="pn r insc"><button class="ib" aria-label="エフェクトコントロールを開く" title="エフェクトコントロールを開く"' + A('insToggle') + '>' + ic('chevL', 16) + '</button><span class="vt">エフェクトコントロール</span></div>' :
      '<div class="pn r" style="width:' + insWidth() + 'px">' + ph('エフェクトコントロール', '<span class="x">' + h(clipName(c)) + '</span>' + (fxNew() ? tallBtn() : '<button class="ib" aria-label="エフェクトコントロールを閉じる" title="エフェクトコントロールを閉じる"' + A('insToggle') + '>' + ic('chevR', 16) + '</button>')) + '<div class="scroll">' + controls(c) + '</div></div>') };
    if (fxNew()) return layout(c, q);
    return '<div class="pn l" style="width:' + pw('fxL') + 'px">' + splitter('fxL', 'l') + q.lib + '</div><div class="pc">' + q.head + q.bar + q.mon +
      '<div class="tp"><span class="row tpl"><span class="tc" data-time="edit">' + tc(S.t.edit) + '</span>' + (onPhone() ? '' : '<select class="inp" data-in="fxWs" aria-label="ワークスペース" title="ワークスペース"><option value="new">標準</option><option value="old" selected>以前の配置</option></select>') + (onPhone() && tlMode() === 'kf' ? '' : tlTools()) + seqBtn() + '</span>' + q.mid + '<span class="end"></span></div>' +
      lowerArea(c) + '</div>' +
      q.ins;
  };
}
