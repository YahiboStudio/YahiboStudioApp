// @ts-nocheck
/* MIDI キーボードで弾く・録る（デスクトップ版。docs/plugin-plan.md の M4）。音は Rust（midi.rs）が音声エンジンへ直接渡し、画面には知らせだけが届く */
import { C, P, T, cEnd, uid } from './project';
import { S } from './state';
import { E, progPlay, progStop } from './engine';
import { changed, mark } from './store';
import { HOST } from './desktop';
import { toast } from './menus';
import { draw } from './render';
import { RC, armTrack, recLevel, recStop } from './recorder';
import { PREF } from './prefs';
import { naSync } from './nativeAudio';
import { nextStart } from './pointer';
import { carve } from '../core/timeline';
import { cleanNote } from '../core/midi';

/** devs：見つかった機器、on：つないでいる機器、err：つなげなかった理由 */
export var MI = { devs: null, on: [], err: '', key: '' };
function can() { return !!(HOST && HOST.midi); }
/** 弾いた音を鳴らすトラック：録音するトラック（R）が MIDI ならそこ、なければ選んでいる MIDI トラック */
function target() {
  var a = T(RC.tr || armTrack()); if (a && a.inst) return a.id;
  var s = T(S.mxSel); return s && s.inst ? s.id : null;
}
/** 機器と鳴らすトラックを Rust に伝える（変わったときだけ） */
export function miSync() {
  if (!can()) return;
  var d = PREF.midiIn === 'off' ? null : PREF.midiIn || '', t = target(), k = JSON.stringify([d, t]);
  if (k === MI.key || !t && !MI.key) return;
  MI.key = k; if (t) naSync();
  HOST.midi.listen(d, t).then(function (L) { set(L || [], ''); }, function (e) { set([], String(e && e.message || e)); });
}
function set(L, err) { var ch = L.join() !== MI.on.join() || err !== MI.err; MI.on = L; MI.err = err; if (ch && S.page === 'audio' && !E.playing) draw(); }
/** 機器を探し直す */
export function miScan(done) { if (!can()) return; HOST.midi.inputs().then(function (L) { MI.devs = L || []; if (MI.key) { MI.key = ''; miSync(); } if (done) done(); }, function () { MI.devs = []; if (done) done(); }); }
export function miName() { return MI.err ? '接続できません：' + MI.err : MI.on.length ? MI.on.join('、') : PREF.midiIn === 'off' ? '使わない' : '接続されていません'; }

/* ---- 録音 ---- */
/** 録り始める（recorder.ts の recStart から。カウントインのあと） */
export function miRecStart(tr) {
  RC.midi = { tr: tr, nt: [], open: {} }; RC.on = true; RC.t = 0; RC.wave = []; RC.name = { name: 'MIDI' }; RC.at = S.t.edit;
  /* 最後のクリップを過ぎても、止めるまで再生を続ける */
  E.over = true; if (!E.playing) progPlay(); draw();
  RC.midi.iv = setInterval(function () { if (!E.playing) return recStop(); RC.t = Math.max(0, S.t.edit - RC.at); recLevel({ l: 0, r: 0, t: RC.t }); }, 60);
}
function onNote(e) {
  var m = RC.midi; if (!m || !RC.on || !e || e.tr !== m.tr) return;
  var t = e.pos != null ? e.pos : S.t.edit, o = m.open[e.p];
  if (o) { o.d = Math.max(0.02, t - o.t); delete m.open[e.p]; }
  if (e.v > 0 && t > RC.at - 0.12) { o = { p: e.p, t: Math.max(RC.at, t), d: 0, v: e.v }; m.nt.push(o); m.open[e.p] = o; }
}
/** 録り終える：音符を MIDI クリップにする */
export function miRecStop() {
  var m = RC.midi, at = RC.at, pu = RC.punch, end = S.t.edit; RC.midi = null; clearInterval(m.iv); E.over = false; RC.on = false; RC.punch = null; RC.tr = null;
  Object.keys(m.open).forEach(function (k) { var o = m.open[k]; o.d = Math.max(0.05, end - o.t); });
  if (E.playing) progStop();
  if (pu) end = Math.min(end, pu.b);
  putMidi(m.tr, at, end, m.nt); draw();
}
/** at〜end 秒に弾いた音符（t はタイムラインの秒）を置く。at に MIDI クリップがあれば、そのクリップに足す */
export function putMidi(tid, at, end, nt) {
  var tr = T(tid), L = nt.filter(function (n) { return n.t < end - 1e-6; });
  if (!L.length) { toast('音符が入力されなかったため、クリップは作りませんでした'); return null; }
  if (!tr || tr.lock) { toast('ロックされたトラックは編集できません'); return null; }
  end = L.reduce(function (a, n) { return Math.max(a, n.t + n.d); }, end);
  mark(); var ctx = { p: P, id: uid }, c = P.clips.filter(function (x) { return x.tr === tid && x.nt && x.start <= at + 1e-6 && cEnd(x) > at + 1e-6; })[0];
  if (c) {
    if (end > cEnd(c)) { if (nextStart(c) < end) { var sk = {}; sk[c.id] = 1; carve(ctx, tid, cEnd(c), end, sk); } c.out = Math.round((c.in + end - c.start) * 1e5) / 1e5; }
  } else {
    carve(ctx, tid, at, end);
    c = { id: uid('c'), tr: tid, type: 'media', start: Math.round(at * 1e5) / 1e5, in: 0, out: Math.round((end - at) * 1e5) / 1e5, nt: [], label: 'MIDI' }; P.clips.push(c);
  }
  c.nt = c.nt.concat(L.map(function (n) { return cleanNote({ p: n.p, t: n.t - c.start + c.in, d: n.d, v: n.v }); })).sort(function (a, b) { return a.t - b.t || a.p - b.p; });
  S.sel = [c.id]; changed(); toast(tid + ' に録音しました（' + L.length + ' 音）'); return c;
}
export function initMidiIn() {
  if (!can()) return;
  HOST.midi.onNote(onNote);
  /* 機器をつないでから戻ってきたとき */
  window.addEventListener('focus', function () { if (S.page === 'audio' && MI.key && !RC.on) miScan(); });
}
