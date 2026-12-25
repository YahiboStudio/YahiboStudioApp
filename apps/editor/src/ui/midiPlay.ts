// @ts-nocheck
/* MIDI クリップを内蔵音源（core/synth.ts）で鳴らす（ブラウザ版）。デスクトップ版は音声エンジン（Rust の synth.rs）が鳴らす。
   再生中は、少し先までの音を 0.25 秒ずつ作り、Web Audio の時計に合わせて並べる。以降の道（エフェクト・フェーダー・バス）は音声と同じ */
import { E, audible } from './engine';
import { P, T, cLen } from './project';
import { naOn, naSync } from './nativeAudio';
import { HOST } from './desktop';
import { insFx } from './mixer';
import { trackIn } from './webMix';
import { audioOf, clipLin } from './clipEdit';
import { playNotes } from '../core/midi';
import { addNote, noteTail } from '../core/synth';

var V = {}, AN = null, STEP = 0.25, NC = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

/** 鳴らすノートと、終わり（クリップの頭からの秒。余韻を含む）。ノート・範囲が同じなら使い回す */
export function clipNotes(c) {
  var i = (T(c.tr) || {}).inst || null, k = c.in + '|' + c.out + '|' + JSON.stringify(i), q = NC && c.nt && NC.get(c.nt);
  if (q && q.k === k) return q;
  var L = playNotes(c), end = L.reduce(function (a, n) { return Math.max(a, n.t + noteTail(i, n.p, n.d)); }, 0);
  q = { k: k, L: L, end: end, inst: i }; if (NC) NC.set(c.nt, q); return q;
}
/** クリップの頭から s 秒のところから n サンプル（音量・フェードを含む） */
export function clipPcm(c, s, n, sr, noGain) {
  var L = new Float32Array(n), R = new Float32Array(n), q = clipNotes(c), e = s + n / sr, len = cLen(c);
  for (var i = 0; i < q.L.length; i++) { var x = q.L[i]; if (x.t >= e) break; if (x.t + noteTail(q.inst, x.p, x.d) > s) addNote(q.inst, x.p, x.v, x.d, x.t, s, L, R, n, sr); }
  if (!noGain) {
    var at = function (j) { return clipLin(c, Math.min(Math.max(0, s + j / sr), len - 1e-6)); }, ga = at(0);
    for (var j = 0; j < n; j += 64) { var m = Math.min(64, n - j), gb = at(j + m); for (var y = 0; y < m; y++) { var g = ga + (gb - ga) * y / m; L[j + y] *= g; R[j + y] *= g; } ga = gb; }
  }
  return [L, R];
}
function stop(id) {
  var v = V[id]; if (!v) return; delete V[id];
  var t = E.ctx.currentTime; try { v.g.gain.setTargetAtTime(0, t, 0.004); } catch (e) {}
  v.n.forEach(function (x) { try { x.stop(t + 0.03); } catch (e) {} });
  setTimeout(function () { try { v.g.disconnect(); } catch (e) {} }, 80);
}
export function midiStop() { if (E.ctx) Object.keys(V).forEach(stop); }

/** engine.ts の sync から：t 秒を再生中なら、少し先まで音を並べる */
export function midiSync(t, play) {
  var ctx = E.ctx, list = P.clips.filter(function (c) { return c.nt; });
  if (!ctx || !play || naOn() || ctx.state !== 'running' || !list.length) { if (ctx) midiStop(); AN = null; return; }
  var now = ctx.currentTime, sr = ctx.sampleRate;
  if (!AN || Math.abs(AN.t + now - AN.c - t) > 0.12) { midiStop(); AN = { t: t, c: now }; }
  var ahead = document.hidden ? 1.6 : 0.6, keep = {}, busy = performance.now();
  list.forEach(function (c) {
    var tr = T(c.tr); if (!tr || tr.kind !== 'a' || !audible(tr)) return;
    var q = clipNotes(c), end = c.start + Math.max(cLen(c), q.end);
    if (end <= t || c.start > t + ahead) return;
    var sig = JSON.stringify([c.start, c.tr, q.k, audioOf(c)]), v = V[c.id];
    if (v && (v.nt !== c.nt || v.sig !== sig)) { stop(c.id); v = null; }
    if (!v) { v = V[c.id] = { nt: c.nt, sig: sig, g: ctx.createGain(), n: [], f: null }; v.g.connect(trackIn(c.tr) || E.master); }
    keep[c.id] = 1;
    /* 並べる位置は、音の時計のサンプルの番号で持つ（つなぎ目がずれないように） */
    var cOf = function (x) { return x - AN.t + AN.c; }, f0 = Math.ceil(cOf(c.start) * sr);
    if (v.f == null || v.f < now * sr) v.f = Math.max(f0, Math.ceil((now + 0.02) * sr));
    while (v.f < cOf(Math.min(t + ahead, end)) * sr) {
      var n = Math.round(STEP * sr), s = v.f / sr - AN.c + AN.t - c.start, b = clipPcm(c, s, n, sr), ab = ctx.createBuffer(2, n, sr), src = ctx.createBufferSource();
      ab.copyToChannel(b[0], 0); ab.copyToChannel(b[1], 1); src.buffer = ab; src.connect(v.g); src.start(v.f / sr); v.n.push(src);
      src.onended = (function (vv, sc) { return function () { try { sc.disconnect(); } catch (e) {} var i = vv.n.indexOf(sc); if (i >= 0) vv.n.splice(i, 1); }; })(v, src);
      v.f += n;
      /* 1 回に作りすぎて画面を止めない（残りは次のコマで） */
      if (performance.now() - busy > 12 && v.f / sr - now > 0.2) break;
    }
  });
  Object.keys(V).forEach(function (id) { if (!keep[id]) stop(id); });
}
/** 1 つの音を試しに鳴らす（ピアノロール・鍵盤。トラックのエフェクト・フェーダーを通る） */
export function midiTap(tid, p, v, d) {
  /* 楽器のプラグインは、音声エンジンで鳴らす */
  if (plugged(T(tid)) && naOn()) { naSync(); HOST.audio.note(tid, p, v).catch(function () {}); setTimeout(function () { HOST.audio.note(tid, p, 0).catch(function () {}); }, d * 1000); return; }
  var ctx = E.ctx; if (!ctx) return; if (ctx.state === 'suspended') ctx.resume();
  var i = (T(tid) || {}).inst || null, sr = ctx.sampleRate, n = Math.ceil(Math.min(4, noteTail(i, p, d)) * sr) + 64, ab = ctx.createBuffer(2, n, sr), s = ctx.createBufferSource();
  addNote(i, p, v, d, 0, 0, ab.getChannelData(0), ab.getChannelData(1), n, sr);
  s.buffer = ab; s.connect(naOn() ? ctx.destination : trackIn(tid) || E.master); s.start(); return s;
}
/** 音源にしている楽器のプラグイン（デスクトップ版で、バイパスしていないとき） */
export function plugged(t) { var f = HOST && HOST.audio && insFx(t); return f && !f.off ? f : null; }
/** クリップ全体の音を、楽器のプラグインで作る（48 kHz） */
function renderPlug(c, f) {
  var t = T(c.tr), g = Object.assign({}, f), len = cLen(c);
  if (g.pa) { g.pa = {}; Object.keys(f.pa).forEach(function (k) { g.pa[k] = f.pa[k].map(function (x) { return Object.assign({}, x, { t: x.t - c.start }); }); }); }
  var p = { v: 2, media: [], tracks: [{ id: t.id, kind: 'a', h: 40, inst: t.inst, fx: [g] }], clips: [{ id: c.id, tr: t.id, type: 'media', start: 0, in: c.in, out: c.out, nt: c.nt }], buses: [], master: null };
  return HOST.audio.bounce(p, len).then(function (b) {
    var x = new Float32Array(b instanceof ArrayBuffer ? b : new Uint8Array(b).buffer), n = x.length >> 1, L = new Float32Array(n), R = new Float32Array(n);
    for (var i = 0; i < n; i++) { L[i] = x[i * 2]; R[i] = x[i * 2 + 1]; }
    return [L, R];
  });
}
/** クリップ全体の音を作る（音声に変換・ラウドネスを測るとき）。少しずつ作り、画面を止めない */
export function renderClip(c, sr, noGain, step) {
  var f = noGain && sr === 48000 && plugged(T(c.tr)); if (f) return renderPlug(c, f);
  return renderBuiltin(c, sr, noGain, step);
}
export function renderBuiltin(c, sr, noGain, step) {
  var len = Math.max(cLen(c), clipNotes(c).end), n = Math.ceil(len * sr), L = new Float32Array(n), R = new Float32Array(n), i = 0;
  return new Promise(function (res) {
    (function go() {
      var t0 = performance.now();
      while (i < n) { var m = Math.min(sr >> 2, n - i), b = clipPcm(c, i / sr, m, sr, noGain); L.set(b[0], i); R.set(b[1], i); i += m; if (performance.now() - t0 > 30) { if (step) step(i / n); setTimeout(go, 0); return; } }
      res([L, R]);
    })();
  });
}
