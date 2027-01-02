// @ts-nocheck
/* ================================================================
   トラックパッドの操作
   - ピンチ（Chrome・Edge・Firefox・Windows の WebView では Ctrl＋ホイールとして届く。Mac の Safari・デスクトップ版では gesture イベント）：
     タイムライン・エフェクトページのタイムライン・プレビューの拡大・縮小。画面全体の拡大は止める
   - 2 本指スクロール：プレビューを拡大しているときは上下左右に動かす
   - 2 本指で回す（Mac のデスクトップ版）：プレビューで選んでいるクリップを回転
   - 選んでいるクリップの枠の上でのスクロール・ピンチ：そのクリップの拡大率（テロップは文字サイズ）を変える
   プレビューの拡大は見るためだけ（書き出しには関係しない）。ダブルクリック・右下の倍率の表示を押すと全体表示に戻る
   ================================================================ */
import { S } from './state';
import { zoomTo } from './editOps';
import { fxZoom } from './pages/fx';
import { AFTER, redrawProg } from './engine';
import { rotGesture, overSel, scaleGesture, wheelScale } from './canvasEdit';
import { rollPinch } from './pianoRoll';
import { mdePinch } from './modelEdit';
import { atl, tAt } from './audioTl';
import { zoomAtl } from './audioTlInput';
import { glide3, pinch3, wheel3 } from './view3';
import { TOUCH, wheelPx, wheelZoom } from './wheel';
import { seqWH } from './projectSettings';
import { toast } from './menus';

/* ---------- プレビューの拡大 ----------
   PV.z 倍率（1〜8）、PV.x・PV.y 真ん中からのずれ（画面の中の px）。プレビューの絵・上に重ねる絵（テロップ・枠）・トラッキングの絵に同じ変形をかける */
var PV = { z: 1, x: 0, y: 0 };
var MAXZ = 8;
function mons() { return [].slice.call(document.querySelectorAll('.mon')).filter(function (m) { return m.querySelector('canvas[data-prog]'); }); }
function clampPv(mon) {
  if (PV.z <= 1.0001) { PV.z = 1; PV.x = 0; PV.y = 0; return; }
  var cv = mon && mon.querySelector('canvas[data-prog]'); if (!cv) return;
  var hw = cv.offsetWidth / 2, hh = cv.offsetHeight / 2;
  PV.x = Math.max(-hw * (PV.z - 1), Math.min(hw * (PV.z - 1), PV.x));
  PV.y = Math.max(-hh * (PV.z - 1), Math.min(hh * (PV.z - 1), PV.y));
}
export function applyPv() {
  var tf = PV.z > 1.0001 ? 'translate(' + PV.x.toFixed(2) + 'px,' + PV.y.toFixed(2) + 'px) scale(' + PV.z.toFixed(4) + ')' : '';
  var fresh = false;
  mons().forEach(function (m) {
    [].forEach.call(m.querySelectorAll('canvas[data-prog],canvas[data-progtop],canvas[data-trov]'), function (c) {
      if (c.style.transform !== tf) { c.style.transformOrigin = '50% 50%'; c.style.transform = tf; fresh = true; }
    });
    var chip = m.querySelector('.pvz');
    if (PV.z > 1.0001) {
      if (!chip) { chip = document.createElement('button'); chip.className = 'pvz'; chip.type = 'button'; chip.setAttribute('aria-label', '全体表示に戻す'); chip.addEventListener('click', function (e) { e.stopPropagation(); resetPv(); }); m.appendChild(chip); }
      var t = Math.round(PV.z * 100) + '%'; if (chip.textContent !== t) chip.textContent = t;
    } else if (chip) chip.remove();
  });
  /* 描き直した画面に変形をかけ直したときは、上に重ねる絵をその細かさで描き直す */
  if (fresh && PV.z > 1.0001) redraw();
}
/** 表示の倍率：'fit' は全体、数は実寸に対する %（100 で、映像の 1 px が画面の 1 px） */
export function scalePv(v) {
  var m = [].filter.call(document.querySelectorAll('.mon'), function (x) { return x.querySelector('canvas[data-prog]') && x.offsetWidth; })[0]; if (!m) return; if (v === 'fit') return resetPv();
  var cv = m.querySelector('canvas[data-prog]'), r = cv.getBoundingClientRect(), now = r.width * (window.devicePixelRatio || 1) / seqWH()[0], mr = m.getBoundingClientRect(), f = +v / 100 / now;
  if (PV.z * f < 1) { resetPv(); return toast('この画面では、全体表示のほうが大きく表示されます'); } if (PV.z * f > 8) toast('拡大できる上限まで表示しました');
  zoomPv(m, f, mr.left + mr.width / 2, mr.top + mr.height / 2);
}
export function resetPv() { PV.z = 1; PV.x = 0; PV.y = 0; applyPv(); redraw(); }
/* 拡大すると上に重ねる絵の細かさが変わるので、描き直す */
var RQ = 0;
function redraw() { if (RQ) return; RQ = requestAnimationFrame(function () { RQ = 0; redrawProg(); }); }
/** 画面の位置（clientX・Y）を中心に、f 倍する */
export function zoomPv(mon, f, cx, cy) {
  var cv = mon.querySelector('canvas[data-prog]'); if (!cv) return;
  var z0 = PV.z, z1 = Math.max(1, Math.min(MAXZ, z0 * f)); if (Math.abs(z1 - z0) < 1e-6) return;
  /* 画面の座標 → 画面の中の px（#app の縮小を戻す）。canvas の真ん中を基準にする */
  var r = mon.getBoundingClientRect(), k = r.width / Math.max(1, mon.offsetWidth);
  var ox = cv.offsetLeft + cv.offsetWidth / 2, oy = cv.offsetTop + cv.offsetHeight / 2;
  var ux = (cx - r.left) / k - ox, uy = (cy - r.top) / k - oy;
  PV.x = ux - (ux - PV.x) * z1 / z0; PV.y = uy - (uy - PV.y) * z1 / z0; PV.z = z1;
  clampPv(mon); applyPv(); redraw();
}
export function panPv(mon, dx, dy) {
  var r = mon.getBoundingClientRect(), k = r.width / Math.max(1, mon.offsetWidth);
  PV.x -= dx / k; PV.y -= dy / k; clampPv(mon); applyPv();
}

/* ---------- ホイール（Ctrl＋ホイール＝ピンチ） ---------- */
function onWheel(e) {
  var mon = e.target.closest && e.target.closest('.mon');
  if (mon && mon.querySelector('canvas[data-prog]')) {
    if (wheel3(e)) { e.preventDefault(); return; }
    /* 選んでいるクリップの枠の上：スクロール・ピンチで、クリップの大きさを変える */
    if (!e.shiftKey && overSel(mon, e.clientX, e.clientY)) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) wheelScale(wheelZoom(e));
      else { var dy0 = wheelPx(e, e.deltaY); if (dy0) wheelScale(Math.exp(-dy0 / 600)); }
      return;
    }
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomPv(mon, wheelZoom(e), e.clientX, e.clientY); return; }
    if (PV.z > 1.0001) { e.preventDefault(); var dx = wheelPx(e, e.deltaX), dy = wheelPx(e, e.deltaY); if (e.shiftKey && !dx) { dx = dy; dy = 0; } panPv(mon, dx, dy); }
    return;
  }
  /* ほかの所でのピンチ：画面全体を拡大しない（タイムラインはそれぞれの処理で拡大する） */
  if (e.ctrlKey && !(e.target.closest && e.target.closest('[data-body],[data-rul],[data-fxar],[data-fxsb],[data-fxtl]'))) e.preventDefault();
}

/* ---------- Mac の Safari・デスクトップ版のピンチと回転（gesture イベント） ---------- */
var G = null;
/** ピンチの対象（押した所）：プレビュー・編集ページのタイムライン・エフェクトページのタイムライン。どれでもなければ null */
export function pinchTarget(t) {
  var v3 = pinch3(t); if (v3) return v3;
  var mon = t.closest && t.closest('.mon');
  if (mon && mon.querySelector('canvas[data-prog]')) return { k: 'mon', el: mon };
  if (t.closest && t.closest('[data-mdcv]')) return { k: 'mde' };
  if (t.closest && t.closest('[data-prv]')) return { k: 'roll' };
  if (t.closest && t.closest('[data-atlv]')) return { k: 'atl' };
  if (t.closest && t.closest('[data-body],[data-rul]')) return { k: 'tl' };
  if (t.closest && t.closest('[data-fxar],[data-fxtl]')) return { k: 'fx' };
  return null;
}
/** ピンチで f 倍（x・y は指・ポインターの位置） */
export function pinchZoom(g, f, x, y) {
  if (!g) return;
  if (g.k === 'v3') glide3(g, f, 0, 0);
  else if (g.k === 'mde') mdePinch(f, x, y, 0, 0);
  else if (g.k === 'roll') rollPinch(f, 1, x, y, 0, 0);
  else if (g.k === 'atl') zoomAtl(atl().pps * f, tAt({ clientX: x }));
  else if (g.k === 'mon') zoomPv(g.el, f, x, y);
  else if (g.k === 'tl') { var bd = document.querySelector('[data-body]'); if (!bd) return; var r = bd.getBoundingClientRect(), k = r.width / Math.max(1, bd.offsetWidth), at = ((x - r.left) / k + bd.scrollLeft) / (S.pps || 10); zoomTo((S.pps || 10) * f, at); }
  else if (g.k === 'fx') { var ar = document.querySelector('[data-fxar]'); if (!ar) return; var r2 = ar.getBoundingClientRect(); fxZoom(f, Math.max(0, Math.min(1, (x - r2.left) / r2.width))); }
}
function onGStart(e) {
  e.preventDefault();
  /* タッチ画面の 2 本指は touch.ts で扱う（Safari は gesture イベントも送ってくるので、ここでは何もしない） */
  if (TOUCH.n >= 2) { G = null; return; }
  G = { s: 1, mode: null, t: pinchTarget(e.target), x: e.clientX, y: e.clientY };
  /* 選んでいるクリップの枠の上で始めたピンチは、クリップの大きさを変える */
  if (G.t && G.t.k === 'mon' && overSel(G.t.el, e.clientX, e.clientY)) G.obj = true;
}
function onGChange(e) {
  e.preventDefault(); if (!G || TOUCH.n >= 2) return;
  var f = e.scale / G.s; G.s = e.scale;
  /* 回す動きが先に大きくなったら回転、そうでなければ拡大・縮小（両方が同時に動かないようにする） */
  if (!G.mode) { if (G.t && G.t.k === 'mon' && Math.abs(e.rotation) > 8 && rotGesture('start')) G.mode = 'rot'; else if (Math.abs(Math.log(e.scale)) > 0.04) G.mode = G.obj && scaleGesture('start') ? 'scale' : 'zoom'; else return; }
  if (G.mode === 'rot') { rotGesture('move', e.rotation); return; }
  if (G.mode === 'scale') { scaleGesture('move', e.scale); return; }
  pinchZoom(G.t, f, G.x, G.y);
}
function onGEnd(e) { e.preventDefault(); if (G && G.mode === 'rot') rotGesture('end'); if (G && G.mode === 'scale') scaleGesture('end'); G = null; }

export function init() {
  /* Windows のデスクトップ版：トラックパッドのピンチを受け取るため WebView の拡大を有効にしている（tauri.windows.conf.json）。
     Ctrl＋＋／−／0 で画面全体が拡大・縮小されないようにする（表示の大きさは環境設定の「表示サイズ」で変える） */
  addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && !e.altKey && /^(\+|=|-|_|0|;)$/.test(e.key) && window.MatsukoHost && window.MatsukoHost.desktop) e.preventDefault(); }, true);
  addEventListener('wheel', onWheel, { passive: false });
  addEventListener('gesturestart', onGStart, { passive: false });
  addEventListener('gesturechange', onGChange, { passive: false });
  addEventListener('gestureend', onGEnd, { passive: false });
  /* 拡大中にダブルクリック：全体表示に戻す（テロップの文字を直し始めたときは除く） */
  addEventListener('dblclick', function (e) { if (PV.z > 1.0001 && e.target.closest && e.target.closest('.mon') && !document.querySelector('.cvted')) resetPv(); });
  /* 画面を描き直したら（新しい canvas になる）、同じ変形をかける */
  AFTER.push(applyPv);
}
