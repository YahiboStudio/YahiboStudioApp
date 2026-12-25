// @ts-nocheck
/* 「付ける場所」：親のキャラクターの手などに、物を付ける */
import { C } from './project';
import { S } from './state';
import { HIST, changed, mark } from './store';
import { toast } from './menus';
import { seqWH } from './projectSettings';
import { bind3, snap3 } from '../core/scene3';

function asp() { var a = seqWH(); return a[0] / a[1]; }
/* 手に持たせるときは、物の上を親指の側に向ける（棒や剣を握る向き） */
function snap(c) { return snap3(c, S.t.edit, asp(), C, /Hand$/.test(c.parb || '') ? -90 : 0); }
/** ボーン n に付ける。手のときは、手の中に移す。ほかは、見た目を変えずに付ける */
export function hold3(c, n) {
  if (!c || !c.par) return; mark(); var ok = bind3(c, c.par, S.t.edit, asp(), C, n); if (ok && /Hand$/.test(n)) ok = snap(c);
  if (!ok) { HIST.pop(); toast('この場所には付けられません'); } changed();
}
export var HOLD_ACT = { hold3: function (id) { var c = C(id); if (!c || !c.parb) return; mark(); if (!snap(c)) { HIST.pop(); toast('この場所には付けられません'); } changed(); } };
