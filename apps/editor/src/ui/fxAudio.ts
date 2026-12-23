// @ts-nocheck
/* 音に反応：タイムラインの時刻 T の音の大きさ（0〜1）。音声トラックのクリップの波形から求める（消音のトラックは除く） */
import { mediaAt } from '../core/speed';
import { M, P, cEnd } from './project';
import { waveCols } from './util';

var MEMO = {}, N = 0, STEP = 0.02;
function peakAt(m, i) {
  var k = m.id + '|' + (m.wf ? m.wf.d.length : m.peaks ? m.peaks.length : 0) + '|' + i; if (MEMO[k] != null) return MEMO[k];
  var v = 0; try { var a = i * STEP, q = a >= 0 ? waveCols(m, a, a + STEP * 2, 2, 1) : null; if (q) for (var j = 0; j < q.max.length; j++) v = Math.max(v, Math.abs(q.max[j]), Math.abs(q.min[j])); } catch (e) {}
  if (N++ > 40000) { MEMO = {}; N = 0; }
  return (MEMO[k] = Math.min(1, v));
}
function levelAt(T) {
  var v = 0, any = P.tracks.some(function (t) { return t.kind === 'a' && t.solo; });
  P.clips.forEach(function (c) {
    if (c.type !== 'media' || T < c.start || T >= cEnd(c)) return;
    var tr = P.tracks.filter(function (t) { return t.id === c.tr; })[0]; if (!tr || tr.kind !== 'a' || tr.mute || (any && !tr.solo)) return;
    var m = M(c.m); if (!m) return; v = Math.max(v, peakAt(m, Math.round(mediaAt(c, c.in + T - c.start) / STEP)) * Math.pow(10, (+c.vol || 0) / 20));
  });
  return Math.min(1, v);
}
/** thr：これより小さい音には反応しない（0〜1）、rel：大きい音のあと、元に戻るまでの秒 */
export function audioLevel(T, thr, rel) {
  var v = 0, n = Math.max(1, Math.round(rel / STEP));
  for (var i = 0; i <= n; i++) v = Math.max(v, levelAt(T - i * STEP) * (1 - i / (n + 1)));
  return Math.max(0, (v - thr) / Math.max(0.01, 1 - thr));
}
