// @ts-nocheck
/* ================================================================
   タッチ操作（タブレット）
   画面の操作はほとんど pointer イベントで作ってあるので、指でもそのまま動く。ここでは、指だけで足りないものを足す
   - 長押し：右クリックメニュー
   - すばやく 2 回タップ：ダブルクリック（iPad の Safari は dblclick を送らないことがある）
   - 2 本指：プレビュー・タイムライン・エフェクトページのタイムラインの拡大・縮小（ピンチ）と移動。
     プレビューで選んでいるクリップがあるときは、2 本指で回すと回転
   - ブラウザがスクロールを始めて指の操作を取り消したとき（pointercancel）も、ドラッグを終わらせる
   ================================================================ */
import { TOUCH } from './wheel';
import { panPv, pinchTarget, pinchZoom } from './trackpad';
import { overSel, rotGesture, scaleGesture } from './canvasEdit';
import { glide3 } from './view3';
import { unlockAudio } from './engine';

var LONG_MS = 550, SLOP = 10;
var LP = null;            // 長押しを待っている指 { id, x, y, t, el }
var SWALLOW = null;       // 長押しでメニューを出した指（そのあとの動き・離した・click を無視する）{ id, until }
var TAP = null;           // 前のタップ { x, y, t }
var SYN_DBL = 0;          // 自分で dblclick を送った時刻

function fire(type, el, x, y, extra) {
  var ev = new MouseEvent(type, Object.assign({ bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: type === 'contextmenu' ? 2 : 0, buttons: 0 }, extra || {}));
  (el && el.isConnected ? el : document.elementFromPoint(x, y) || document.body).dispatchEvent(ev);
}
/* ドラッグを始めた処理に、指を離したことにして終わらせる（pointerup を送る） */
function endDrags(e) {
  try { document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, clientX: e.clientX, clientY: e.clientY, button: 0, buttons: 0 })); } catch (x) {}
}

function onDown(e) {
  if (e.pointerType !== 'touch') return;
  document.documentElement.classList.add('touch');
  /* 2 本目以降の指は、2 本指の操作（ピンチなど）にだけ使う（クリップをつかむなど、1 本目と同じ扱いにしない） */
  if (!e.isPrimary) { e.stopImmediatePropagation(); clearTimeout(LP && LP.tm); LP = null; return; }
  clearTimeout(LP && LP.tm); LP = null;
  var t = e.target;
  /* 文字の欄の中では、ふつうの長押し（文字の選択）を使う */
  if (t.closest && t.closest('input,textarea,[contenteditable]')) return;
  LP = { id: e.pointerId, x: e.clientX, y: e.clientY, el: t };
  LP.tm = setTimeout(function () {
    var p = LP; LP = null; if (!p) return;
    /* メニューを出す前に、押した所で始まったドラッグを終わらせる（動かしていないので、何も変わらない） */
    endDrags({ pointerId: p.id, pointerType: 'touch', isPrimary: true, clientX: p.x, clientY: p.y });
    SWALLOW = { id: p.id, until: 0 };
    fire('contextmenu', p.el, p.x, p.y);
    try { navigator.vibrate && navigator.vibrate(10); } catch (x) {}
  }, LONG_MS);
}
function onMove(e) {
  if (e.pointerType === 'touch' && !e.isPrimary && e.isTrusted) { e.stopImmediatePropagation(); return; }
  if (SWALLOW && e.pointerId === SWALLOW.id && e.isTrusted) { e.stopImmediatePropagation(); return; }
  if (LP && e.pointerId === LP.id && Math.hypot(e.clientX - LP.x, e.clientY - LP.y) > SLOP) { clearTimeout(LP.tm); LP = null; }
}
function onUp(e) {
  if (e.pointerType === 'touch' && !e.isPrimary && e.isTrusted) { e.stopImmediatePropagation(); return; }
  if (SWALLOW && e.pointerId === SWALLOW.id && e.isTrusted) { e.stopImmediatePropagation(); SWALLOW.until = Date.now() + 500; SWALLOW.id = null; TAP = null; return; }
  if (e.pointerType !== 'touch' || !e.isTrusted) return;
  var p = LP; clearTimeout(LP && LP.tm); LP = null;
  if (!p || p.id !== e.pointerId || TOUCH.n >= 2) { TAP = null; return; }
  /* ダブルタップ → dblclick */
  var now = Date.now();
  if (TAP && now - TAP.t < 350 && Math.hypot(e.clientX - TAP.x, e.clientY - TAP.y) < 30) {
    TAP = null; SYN_DBL = now;
    var x = e.clientX, y = e.clientY, el = e.target;
    setTimeout(function () { fire('dblclick', el, x, y, { detail: 2 }); }, 0);
    return;
  }
  TAP = { x: e.clientX, y: e.clientY, t: now };
}
function onCancel(e) {
  if (LP && e.pointerId === LP.id) { clearTimeout(LP.tm); LP = null; }
  if (SWALLOW && e.pointerId === SWALLOW.id) { SWALLOW.until = Date.now() + 500; SWALLOW.id = null; return; }
  /* ブラウザがスクロールを始めて取り消した：ドラッグ中の処理を終わらせる */
  if (e.isTrusted) endDrags(e);
}
function onClick(e) { if (SWALLOW && (SWALLOW.id != null || Date.now() < SWALLOW.until) && e.isTrusted) { e.stopImmediatePropagation(); e.preventDefault(); } }
function onDbl(e) { if (e.isTrusted && Date.now() - SYN_DBL < 600) { e.stopImmediatePropagation(); e.preventDefault(); } }
function onNativeCx(e) { if (e.isTrusted && LP) { clearTimeout(LP.tm); LP = null; } }

/* ---------- 2 本指 ---------- */
var PZ = null;
function two(e) { var a = e.touches[0], b = e.touches[1]; return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), a: Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) * 180 / Math.PI }; }
function onTStart(e) {
  TOUCH.n = e.touches.length;
  if (e.touches.length !== 2) { if (e.touches.length > 2 && PZ) endPinch(); return; }
  if (LP) { clearTimeout(LP.tm); LP = null; } TAP = null;
  var g = pinchTarget(e.target); if (!g) return;
  /* 1 本目の指で始まったドラッグ（クリップの移動など）は終わらせる */
  var a = e.touches[0]; endDrags({ pointerId: -1, pointerType: 'touch', isPrimary: true, clientX: a.clientX, clientY: a.clientY });
  var q = two(e); PZ = { g: g, q: q, a0: q.a, mode: null, s: 1 };
  /* 選んでいるクリップの枠の上で始めたピンチは、クリップの大きさを変える */
  if (g.k === 'mon' && overSel(g.el, q.x, q.y)) PZ.obj = true;
}
function onTMove(e) {
  if (!PZ || e.touches.length !== 2) return;
  e.preventDefault();
  var q = two(e), f = q.d / PZ.q.d, da = ((q.a - PZ.a0 + 540) % 360) - 180;
  PZ.s *= f;
  /* 回す動きが先に大きくなったら回転（プレビューで選んでいるクリップ）、そうでなければ拡大・縮小と移動 */
  if (!PZ.mode) { if (PZ.g.k === 'mon' && Math.abs(da) > 10 && rotGesture('start')) PZ.mode = 'rot'; else if (PZ.obj && Math.abs(Math.log(PZ.s)) > 0.05 && scaleGesture('start')) PZ.mode = 'scale'; else if (!PZ.obj && (Math.abs(Math.log(PZ.s)) > 0.05 || Math.hypot(q.x - PZ.q.x, q.y - PZ.q.y) > 8)) PZ.mode = 'zoom'; }
  if (PZ.mode === 'rot') rotGesture('move', da);
  else if (PZ.mode === 'scale') scaleGesture('move', PZ.s);
  else if (PZ.mode === 'zoom') {
    if (Math.abs(f - 1) > 1e-4) pinchZoom(PZ.g, f, q.x, q.y);
    var dx = q.x - PZ.q.x, dy = q.y - PZ.q.y;
    if (PZ.g.k === 'v3') glide3(PZ.g, 1, dx, dy);
    else if (PZ.g.k === 'mon') panPv(PZ.g.el, -dx, -dy);
    else if (PZ.g.k === 'tl') { var bd = document.querySelector('[data-body]'); if (bd) { var k = bd.getBoundingClientRect().width / Math.max(1, bd.offsetWidth); bd.scrollLeft -= dx / k; bd.scrollTop -= dy / k; } }
  }
  PZ.q = q;
}
function endPinch() { if (PZ && PZ.mode === 'rot') rotGesture('end'); if (PZ && PZ.mode === 'scale') scaleGesture('end'); PZ = null; }
function onTEnd(e) { TOUCH.n = e.touches.length; if (PZ && e.touches.length < 2) endPinch(); }

export function init() {
  addEventListener('pointerdown', onDown, true);
  addEventListener('pointermove', onMove, true);
  addEventListener('pointerup', onUp, true);
  addEventListener('pointercancel', onCancel, true);
  addEventListener('click', onClick, true);
  addEventListener('dblclick', onDbl, true);
  addEventListener('contextmenu', onNativeCx, true);
  /* iPad・iPhone：触ったときに、音を出せる audio 要素を用意する（engine.ts） */
  ['touchend', 'click', 'keydown'].forEach(function (t) { addEventListener(t, unlockAudio, true); });
  addEventListener('touchstart', onTStart, { capture: true, passive: true });
  addEventListener('touchmove', onTMove, { capture: true, passive: false });
  addEventListener('touchend', onTEnd, { capture: true, passive: true });
  addEventListener('touchcancel', onTEnd, { capture: true, passive: true });
}
