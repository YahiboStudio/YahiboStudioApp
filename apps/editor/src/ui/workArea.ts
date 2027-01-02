// @ts-nocheck
/* ================================================================
   ワークエリア（イン点〜アウト点）を、タイムラインの目盛りの帯で直接動かす。
   左右の端：イン点・アウト点、上の帯：長さを変えずに移動、ダブルクリック：解除。先読みプレビューと書き出しの範囲に使う
   ================================================================ */
import { P, C, cEnd, progDur } from './project';
import { S } from './state';
import { E, progStop } from './engine';
import { frameSec } from './projectSettings';
import { ACT } from './actions';
import { mark, saveP } from './store';
import { draw } from './render';
import { toast } from './menus';
import { tc } from './util';

function timelineSnaps() { var o = [0, S.t.edit]; (P.clips || []).forEach(function (c) { o.push(c.start, cEnd(c)); }); return o; }
export function waBar(pps, dur) {
  if (P.pin == null && P.pout == null) return '';
  var a = P.pin || 0, b = P.pout != null ? P.pout : dur;
  return '<div class="rng" style="left:' + a * pps + 'px;width:' + Math.max(0, b - a) * pps + 'px"><div class="wam" data-wa="m" title="ワークエリア（ドラッグで移動、ダブルクリックで解除）　' + tc(a) + '〜' + tc(b) + '"></div><div class="wae l" data-wa="l" title="イン点（ドラッグで移動）"></div><div class="wae r" data-wa="r" title="アウト点（ドラッグで移動）"></div></div>';
}
var LAST = 0;
function onDown(e) {
  var g = e.button === 0 && e.target.closest && e.target.closest('[data-wa]'); if (!g) return;
  e.preventDefault(); e.stopImmediatePropagation(); if (E.playing) progStop();
  var now = Date.now(); if (now - LAST < 400) { LAST = 0; ACT.pclear(); return; } LAST = now;
  var w = g.dataset.wa, fr = frameSec(), z = g.getBoundingClientRect(), box = g.closest('.rng'), a0 = P.pin || 0, b0 = P.pout != null ? P.pout : progDur(), sc = box.getBoundingClientRect().width / Math.max(1e-6, b0 - a0) || S.pps, moved = false, raf = 0, sn = timelineSnaps();
  var fit = function (t, off) { var best = null, d = 7 / sc; if (!off) sn.forEach(function (s) { if (Math.abs(s - t) < d) { d = Math.abs(s - t); best = s; } }); return best != null ? best : Math.round(t / fr) * fr; };
  var mv = function (ev) {
    var dt = (ev.clientX - e.clientX) / sc; if (!moved) { if (Math.abs(ev.clientX - e.clientX) < 2) return; moved = true; mark(); }
    var off = ev.ctrlKey || ev.metaKey || S.snap === false;
    if (w === 'l') P.pin = Math.max(0, Math.min(b0 - fr, fit(a0 + dt, off))); else if (w === 'r') P.pout = Math.max(a0 + fr, fit(b0 + dt, off));
    else { var n = Math.max(0, fit(a0 + dt, off)); P.pin = n; P.pout = n + (b0 - a0); }
    if (!raf) raf = requestAnimationFrame(function () { raf = 0; if (box.isConnected) { var a = P.pin || 0, b = P.pout != null ? P.pout : b0; box.style.left = a * sc / k + 'px'; box.style.width = (b - a) * sc / k + 'px'; } });
  }, k = z.width / Math.max(1, g.offsetWidth) || 1, up = function () { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (moved) { LAST = 0; saveP(); draw(); } };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
export function init() {
  Object.assign(ACT, { waClip: function () { var L = S.sel.map(C).filter(Boolean); if (!L.length) return toast('クリップを選択してください'); mark(); P.pin = Math.min.apply(null, L.map(function (c) { return c.start; })); P.pout = Math.max.apply(null, L.map(cEnd)); saveP(); draw(); toast('ワークエリアを ' + tc(P.pin) + '〜' + tc(P.pout) + ' にしました'); } });
  document.addEventListener('pointerdown', onDown, true);
}
