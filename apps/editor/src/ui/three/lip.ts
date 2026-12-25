// @ts-nocheck
/* 声に合わせた口の動き。立ち絵の口パク（ui/tachie.ts）と同じく、タイムラインの音声の波形から声の大きさを求める。
   時刻だけで決まるので、どの順に再生しても、書き出しても同じ動きになる */
import { levelAt } from '../tachie';
import { mouthOf, mouthOpen, vr, vrNum } from '../../core/vrm3';

/** 表情の値 get に、口の動きを重ねる。ex：モデルの表情 */
export function withLip(c, T, ex, get) {
  if (vr(c, 'vrM') !== 'on') return get; var n = mouthOf(ex); if (!n) return get;
  /* 前後を少し混ぜて、口がばたつかないようにする */
  var tr = vr(c, 'vrT'), lv = (levelAt(tr, T - 0.045, 1) + 2 * levelAt(tr, T, 1) + levelAt(tr, T + 0.045, 1)) / 4, v = mouthOpen(lv) * Math.max(0, Math.min(100, vrNum(c, 'vrO', T)));
  return function (x) { return x === n ? Math.max(get(x), v) : get(x); };
}
