// @ts-nocheck
/* ================================================================
   シーケンスのネスト：タイムラインに置いたシーケンスの、絵と音（core/nest.ts）。
   - 絵：外のコマを描く前に、中のシーケンスを drawFrame で透明な canvas に描き（nestPrep）、drawClip がそれを映像の絵として使う
   - 音：中のシーケンスの音声を、あらかじめ 1 本に混ぜておき、ふつうの音声の素材と同じように鳴らす
     ブラウザ版はここで混ぜる（mixWeb）。デスクトップ版は音声エンジンが混ぜて WAV にする（audio_nest）
   中のシーケンスを調べる・描くときは、withSub で P を入れ替える。await をまたいで入れ替えたままにしない
   ================================================================ */
import { M, P, T, cEnd, cLen, setP, vTracks } from './project';
import { E, NOBG, audible, drawFrame, setNoBg, trPairs, transAt } from './engine';
import { S } from './state';
import { HOST } from './desktop';
import { bufFor, bufState } from './audioBuf';
import { audioOf } from './clipEdit';
import { clipNotes, clipPcm } from './midiPlay';
import { naSync, payload } from './nativeAudio';
import { transView } from '../core/transObj';
import { clipGain } from '../core/clipAudio';
import { hasSpeed, mediaAt, hasRemap, rateAt } from '../core/speed';
import { dbGain, stripGains, stripVal } from '../core/mix';
import { denoiseOf, fxSpecs } from '../core/fx';
import { fxFactory } from '../core/fxdsp';
import { WaveformBuilder } from '../core/waveform';
import { instance, isNest, nestOrder, seqMedia, seqOf, subOf } from '../core/nest';
import { seqList } from '../core/seqs';
import { draw } from './render';
import { dnOffline } from './webDenoise';
import { heldSec, holdT, lagOn } from './srcFrames';
import { fval } from './fxNew';

var ON = [];
/** 中のシーケンス sub を P にして fn を動かす（fn は同期だけ）。輪になっているときは動かさない */
export function withSub(sub, fn) {
  var b = P; if (!sub || ON.indexOf(sub.seq) >= 0 || ON.length > 8) return undefined;
  ON.push(sub.seq); setP(sub);
  try { return fn(); } finally { setP(b); ON.pop(); }
}

/* ---------- 絵 ---------- */
var CV = {}, TICK = 0;
/* c の中のシーケンスの、外の時刻 t にあたる時刻 */
function innerT(c, t) {
  var m = M(c.m), v = mediaAt(c, heldSec(c, c.in + (t - c.start) - (+c._lag || 0))); if (hasRemap(c)) v = Math.max(0, Math.min((m.d || 0) - 0.001, v));
  /* トランジションの間など、クリップの外の時刻では、端の絵で止めておく */
  return t < c.start - 1e-9 || t >= cEnd(c) ? Math.max(0, Math.min((m.d || 0) - 0.001, v)) : v;
}
function paint(c, t, W, H) {
  var id = c.id + (c._lag ? '~L' + c._lag : ''), o = CV[id] || (CV[id] = document.createElement('canvas')), lt = innerT(c, t);
  if (o.width !== W || o.height !== H) { o.width = W; o.height = H; }
  var x = o.getContext('2d'), bg = NOBG, at = S.t.edit; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H);
  withSub(instance(P, c), function () { S.t.edit = lt; setNoBg(true); try { drawFrame(x, W, H, lt); } finally { setNoBg(bg); S.t.edit = at; } });
  o._t = ++TICK; o.at = lt; o.used = performance.now(); return o;
}
/** drawFrame の初めに呼ぶ：時刻 t に映るネストしたシーケンスを、先に描いておく */
export function nestPrep(t, W, H) {
  var L = P.clips.filter(isNest); if (!L.length) return;
  var vis = {}, want = {}; vTracks().forEach(function (x) { if (!x.hide) vis[x.id] = 1; });
  L.forEach(function (c) { if (vis[c.tr] && t >= c.start - 1e-9 && t < cEnd(c)) want[c.id] = c; });
  trPairs().forEach(function (q) { if (t < q.w0 - 1e-9 || t >= q.w1 || !vis[q.tr]) return; [q.a, q.b].forEach(function (c) { if (isNest(c)) want[c.id] = c; }); });
  var to = transAt(t);
  if (to) L.forEach(function (c) { if (!vis[c.tr]) return; ['a', 'b'].forEach(function (k) { var v = transView(c, to.c.start, cEnd(to.c), k); if (v && t >= v.start - 1e-9 && t < cEnd(v)) want[c.id] = c; }); });
  Object.keys(want).forEach(function (id) {
    var c = want[id]; paint(c, holdT(c, t), W, H);
    /* 残像の分（中身も遅らせるとき） */
    if (lagOn(c)) for (var n = Math.round(+fval(c, 'zecN')), d = +fval(c, 'zecD'), j = 1; j <= n; j++) if (t - j * d >= c.start - 1e-6) paint(Object.assign({}, c, { _lag: j * d }), holdT(c, t), W, H);
  });
  if (!ON.length && TICK % 200 === 0) { var now = performance.now(); Object.keys(CV).forEach(function (k) { if (now - CV[k].used > 20000) delete CV[k]; }); }
}
/** drawClip が使う絵（先に描いたもの。なければ、その場で描く） */
export function nestSrc(c, t, W, H) {
  var o = CV[c.id + (c._lag ? '~L' + c._lag : '')]; if (o && Math.abs(o.at - innerT(c, t)) < 1e-6 && o.width >= Math.min(W, 16)) { o.used = performance.now(); return o; }
  return paint(c, t, W, H);
}
/** 再生の用意：want の中のネストした映像を、中のクリップに置き換える（音は 1 本に混ぜたものを鳴らすので、映像だけ） */
export function nestWant(want, play, gather) {
  Object.keys(want).forEach(function (id) {
    var w = want[id]; if (!seqOf(w.c.m) || w.a) return; delete want[id];
    withSub(instance(P, w.c), function () {
      var g = {}; gather(w.lt, play, g, true);
      Object.keys(g).forEach(function (k) { var x = g[k]; if (x.a) return; x.r = (x.r || 1) * (w.r || 1); if (w.pre) x.pre = 1; want[k] = x; });
    });
  });
}

/* ---------- 音 ---------- */
var SND = {}, CHAIN = Promise.resolve(), SPD = new Map();
/* id のシーケンスの音に関わる中身 */
function parts(id) { return withSub(subOf(P, id), function () { return [id].concat(nestOrder(P)); }) || []; }
function sigOf(id) {
  var by = {}; seqList(P).forEach(function (s) { by[s.id] = s; });
  return JSON.stringify(parts(id).map(function (k) {
    var s = by[k] || {}, a = {}; (s.tracks || []).forEach(function (t) { if (t.kind === 'a') a[t.id] = 1; });
    return [k, (s.tracks || []).filter(function (t) { return t.kind === 'a'; }).map(function (t) { return [t.id, t.mute, t.solo, t.vol, t.pan, t.out, t.sends, t.au, t.fx, t.inst]; }), s.buses, s.master,
      (s.clips || []).filter(function (c) { return a[c.tr]; }).map(function (c) { var m = seqOf(c.m) ? null : c.m && M(c.m); return [c.id, c.tr, c.start, c.in, c.out, c.m, c.vol, c.fin, c.fout, c.fic, c.foc, c.env, c.sil, c.xa, c.rev, c.ch, c.nt, c.spd, c.sa, c.kf && c.kf.spd, c.kf && c.kf.trm, m && (HOST ? m.path : m.url), m && m.noAudio]; })];
  }));
}
/* 中身が変わったか（シーケンスの入れ物が同じなら、文字列を作り直さない） */
function fresh(id, o) {
  var now = performance.now(), L = P.seqs, same = o.L === L;
  if (o.sig != null && same && now - o.chk < 1500) return true;
  o.L = L; o.chk = now; var s = sigOf(id); if (s === o.sig) return true;
  o.sig = s; return false;
}
function want(id) {
  var o = SND[id] || (SND[id] = { st: '', ab: null, sig: null, run: null });
  if (!fresh(id, o)) make(id, o);
  return o;
}
function make(id, o) {
  var sig = o.sig, p0 = P; o.st = 'wait'; o.err = '';
  var ok = function () { return o.sig === sig && SND[id] === o; };
  o.run = CHAIN = CHAIN.catch(function () {}).then(async function () {
    if (!ok()) return;
    /* さらに中のシーケンスの音を、深いものから先に作る */
    var ids = withSub(subOf(p0, id), function () { return nestOrder(P); }) || [];
    for (var i = 0; i < ids.length; i++) {
      var q = SND[ids[i]] || (SND[ids[i]] = { st: '', ab: null, sig: null, run: null }), same = fresh(ids[i], q);
      if (same && q.st === 'ok') continue;
      q.run = o.run; await one(p0, ids[i], q, ok); if (!ok()) return;
    }
    await one(p0, id, o, ok);
    if (!ok()) return; if (HOST) naSync(); if (!E.playing) draw();
  }).catch(function (e) { if (ok()) { o.st = 'fail'; o.err = String(e && e.message || e); console.warn('nest', e); } });
}
async function one(p0, id, o, ok) {
  var sub = subOf(p0, id), m = seqMedia(p0, id), r = !sub || m.noAudio ? null : await (HOST ? mixHost(p0, id, sub) : mixWeb(sub, ok));
  if (!ok()) return; o.st = 'ok'; o.ab = r && r.ab || null; if (r && r.wf) m.wf = r.wf; else delete m.wf; if (r && r.path) m.path = r.path; else delete m.path; m.sv = (m.sv || 0) + 1;
}
/** ネストした素材の音（ブラウザ版の AudioBuffer。まだなら作り始めて null） */
export function nestBuf(m) { if (m.gone || m.noAudio) return null; return want(m.seq).ab; }
/** 波形・音声の用意（タイムラインを描くとき・エンジンに渡すとき） */
export function nestTouch(m) { if (m && m.seq && !m.gone && !m.noAudio) return want(m.seq).st; return 'ok'; }
/** 再生するクリップの音：{ab, lt}。速さが変わるもの・逆再生は、クリップの長さに合わせて作り直したもの */
export function nestSound(c, m, t) {
  var ab = nestBuf(m); if (!ab) return null;
  if (!hasSpeed(c) && !c.rev) return { ab: ab, lt: mediaAt(c, c.in + (t - c.start)) };
  var k = JSON.stringify([c.in, c.out, c.spd, c.sa, c.kf && c.kf.spd, c.rev]), q = SPD.get(c.id);
  if (!q || q.k !== k || q.ab !== ab) { q = { k: k, ab: ab, out: stretch(ab, c) }; SPD.set(c.id, q); if (SPD.size > 12) SPD.delete(SPD.keys().next().value); }
  return { ab: q.out, lt: t - c.start };
}
/** 開いているシーケンスで使っている音が、すべてできるまで待つ（書き出しの前） */
export function nestReady() {
  var ids = nestOrder(P).filter(function (id) { var m = seqMedia(P, id); return !m.noAudio; });
  if (!ids.length) return Promise.resolve();
  ids.forEach(function (id) { var o = SND[id]; if (o) o.chk = -1e9; want(id); });
  return Promise.all(ids.map(function wait(id) { var o = want(id); return Promise.resolve(o.run).then(function () { if (o.st === 'wait') return wait(id); if (o.st === 'fail') throw new Error('「' + seqMedia(P, id).n + '」の音声を作成できませんでした（' + o.err + '）'); }); }));
}
/** プロジェクトを切り替えたとき */
export function nestReset() { SND = {}; CV = {}; SPD.clear(); }

function build(L, R, sr) { var b = new WaveformBuilder(L.length / sr, sr, 2); b.push([L, R]); return b.finish(); }

/* ---- デスクトップ版：音声エンジンで混ぜて、WAV にする ---- */
function mixHost(p0, id, sub) {
  var len = seqMedia(p0, id).d, req = withSub(sub, payload); if (!req || !(len > 0)) return Promise.resolve(null);
  return HOST.audio.nest(req, len, id).then(function (r) {
    /* 返事：頭 4 バイトが場所の長さ、場所（UTF-8）、残りが 48kHz・ステレオの f32 */
    var b = r instanceof ArrayBuffer ? r : new Uint8Array(r).buffer, n = new DataView(b).getUint32(0, true), path = new TextDecoder().decode(new Uint8Array(b, 4, n)), f = new Float32Array(b.slice(4 + n)), k = f.length >> 1, L = new Float32Array(k), R = new Float32Array(k);
    for (var i = 0; i < k; i++) { L[i] = f[i * 2]; R[i] = f[i * 2 + 1]; }
    return { path: path, wf: build(L, R, 48000) };
  });
}

/* ---- ブラウザ版：つなぎ方は webMix.ts と同じ。AudioWorklet を使わずに計算する ---- */
function sources(L) {
  var out = {};
  return L.reduce(function (pr, c) {
    return pr.then(function () {
      if (c.nt || out[c.m] !== undefined) return;
      return new Promise(function (res) {
        var n = 0; (function look() {
          var m = M(c.m); if (!m || !m.url || m.noAudio && !m.seq) { out[c.m] = null; return res(); }
          var ab = bufFor(m); if (ab) { out[c.m] = ab; return res(); }
          var st = m.seq ? nestTouch(m) : bufState(m); if (st === 'fail' || st === 'ok' || n++ > 6000) { out[c.m] = null; return res(); }
          setTimeout(look, 40);
        })();
      });
    });
  }, Promise.resolve()).then(function () { return out; });
}
async function mixWeb(sub, ok) {
  var len = 0, L = withSub(sub, function () { len = P.clips.reduce(function (a, c) { return Math.max(a, cEnd(c)); }, 0); return P.clips.filter(function (c) { var t = T(c.tr); return c.type === 'media' && t && t.kind === 'a' && audible(t); }); }) || [];
  if (!L.length || !(len > 0)) return null; if (len > 3600) throw new Error('60 分を超えるシーケンスは、音声を作成できません');
  var SRC = await sources(L); if (!ok()) return null;
  var DN = sub.tracks.some(function (t) { return t.kind === 'a' && denoiseOf(t.fx); }) ? await dnOffline().catch(function (e) { console.warn('dn', e); return null; }) : null; if (!ok()) return null;
  var sr = E.ctx ? E.ctx.sampleRate : 48000, N = Math.ceil(len * sr), OL = new Float32Array(N), OR = new Float32Array(N), B = 1024, F = fxFactory(sr);
  var g = withSub(sub, function () {
    var tr = P.tracks.filter(function (t) { return t.kind === 'a'; }), I = tr.map(function (t) { return t.id; }), one = function (x, self) { var sp = fxSpecs(x.fx, I, self), c = null; if (sp.length) { c = new F.Chain(); c.update(sp); } return { x: x, c: c, L: new Float32Array(B), R: new Float32Array(B), g: null }; };
    var o = { tr: tr.map(function (t) { return one(t, t.id); }), bus: (P.buses || []).map(function (b) { return one(b); }), ms: one(P.master || {}) };
    /* ダッキングのきっかけのトラックを、先に計算する */
    var key = function (t) { var f = (t.x.fx || []).filter(function (f) { return f.k === 'duck' && !f.off && f.key; })[0]; return f && f.key; }, done = [], todo = o.tr.slice();
    while (todo.length) { var n = todo.findIndex(function (t) { var k = key(t); return !k || !todo.some(function (y) { return y !== t && y.x.id === k; }); }); done.push(todo.splice(n < 0 ? 0 : n, 1)[0]); }
    o.tr = done; o.tr.forEach(function (t) { t.key = key(t); t.nr = (denoiseOf(t.x.fx) || 0) / 100; if (DN && t.nr && L.some(function (c) { return c.tr === t.x.id; })) t.dn = DN(); });
    o.cl = L.map(function (c) {
      var q = { c: c, tr: c.tr, a: c.start, b: cEnd(c), ao: audioOf(c) };
      if (c.nt) { q.b = c.start + Math.max(cLen(c), clipNotes(c).end); return q; }
      var ab = SRC[c.m]; if (!ab) return null; q.a -= q.ao.xh || 0; q.b += q.ao.xt || 0;
      if (hasSpeed(c)) { ab = stretch(ab, c); q.m0 = 0; q.k = 1; }
      else if (c.rev) { q.m0 = mediaAt(c, c.out); q.k = -1; } else { q.m0 = mediaAt(c, c.in); q.k = 1; }
      q.L = ab.getChannelData(0); q.R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : q.L; q.sr = ab.sampleRate; q.ch = ab.numberOfChannels > 1 ? c.ch || '' : ''; return q;
    }).filter(Boolean);
    return o;
  });
  if (!g) return null;
  var strip = function (s, l, t0, t1) { var a = s.g || l(t0), b = l(t1); s.g = b; for (var i = 0; i < B; i++) { var u = i / B; s.L[i] *= a[0] + (b[0] - a[0]) * u; s.R[i] *= a[1] + (b[1] - a[1]) * u; } };
  var add = function (d, s, k) { for (var i = 0; i < B; i++) { d.L[i] += s.L[i] * k; d.R[i] += s.R[i] * k; } }, byT = {}, byB = {}; g.tr.forEach(function (t) { byT[t.x.id] = t; }); g.bus.forEach(function (b) { byB[b.x.id] = b; });
  var block = function (f) {
    var t0 = f / sr, t1 = (f + B) / sr; g.tr.concat(g.bus, g.ms).forEach(function (s) { s.L.fill(0); s.R.fill(0); });
    g.cl.forEach(function (q) { if (q.b > t0 && q.a < t1) clipAdd(q, byT[q.tr], f, B, sr); });
    g.tr.forEach(function (s) {
      var k = s.key && byT[s.key]; if (s.dn) s.dn.run(s.L, s.R, B, s.nr); if (s.c) s.c.run(s.L, s.R, B, k ? k.L : null, k ? k.R : null);
      strip(s, function (t) { return stripGains(s.x, t); }, t0, t1);
      add(s.x.out && byB[s.x.out] || g.ms, s, 1); (s.x.sends || []).forEach(function (x) { if (byB[x.b]) add(byB[x.b], s, dbGain(x.v)); });
    });
    g.bus.forEach(function (s) { if (s.c) s.c.run(s.L, s.R, B, null, null); strip(s, function (t) { return s.x.mute ? [0, 0] : stripGains(s.x, t); }, t0, t1); add(g.ms, s, 1); });
    strip(g.ms, function (t) { var v = dbGain(stripVal(g.ms.x, 'vol', t)); return [v, v]; }, t0, t1); if (g.ms.c) g.ms.c.run(g.ms.L, g.ms.R, B, null, null);
    var n = Math.min(B, N - f); OL.set(g.ms.L.subarray(0, n), f); OR.set(g.ms.R.subarray(0, n), f);
  };
  var quit = function () { g.tr.forEach(function (t) { if (t.dn) t.dn.kill(); }); };
  /* 画面を止めないように、少しずつ計算する（再生中は、さらに短く） */
  for (var f = 0; f < N;) {
    var w0 = performance.now(), lim = E.playing ? 5 : 14;
    withSub(sub, function () { while (f < N && performance.now() - w0 < lim) { block(f); f += B; } });
    await new Promise(function (r) { setTimeout(r, 0); }); if (!ok()) { quit(); return null; }
  }
  quit();
  var ab = new AudioBuffer({ length: N, numberOfChannels: 2, sampleRate: sr }); ab.copyToChannel(OL, 0); ab.copyToChannel(OR, 1);
  return { ab: ab, wf: build(OL, OR, sr) };
}
function clipAdd(q, s, f, B, sr) {
  if (!s) return;
  if (q.c.nt) { var p = clipPcm(q.c, f / sr - q.c.start, B, sr); for (var j = 0; j < B; j++) { s.L[j] += p[0][j]; s.R[j] += p[1][j]; } return; }
  var n = q.L.length, ga = clipGain(q.ao, f / sr - q.c.start);
  for (var i = 0; i < B; i += 64) {
    var gb = clipGain(q.ao, (f + i + 64) / sr - q.c.start);
    for (var y = 0; y < 64; y++) {
      var t = (f + i + y) / sr; if (t < q.a || t >= q.b) continue;
      var x = (q.m0 + (t - q.c.start) * q.k) * q.sr, x0 = Math.floor(x + 1e-6), u = Math.max(0, x - x0); if (x0 < 0 || x0 >= n) continue;
      var x1 = Math.min(n - 1, x0 + 1), l = q.L[x0] + (q.L[x1] - q.L[x0]) * u, r = q.R[x0] + (q.R[x1] - q.R[x0]) * u, g = ga + (gb - ga) * y / 64, h = l;
      if (q.ch === 'mono') l = r = (l + r) / 2; else if (q.ch === 'swap') { l = r; r = h; } else if (q.ch === 'l') r = l; else if (q.ch === 'r') l = r;
      s.L[i + y] += l * g; s.R[i + y] += r * g;
    }
    ga = gb;
  }
}
/** 速さの変わるクリップ・逆再生：クリップの長さの音にする（高さは変えない。短い切れ端を、なめらかにつながる位置で重ねる） */
export function stretch(ab, c) {
  var sr = ab.sampleRate, len = cLen(c), N = Math.max(1, Math.ceil(len * sr)), o = new AudioBuffer({ length: N, numberOfChannels: 2, sampleRate: sr }), A = ab.getChannelData(0), Z = ab.numberOfChannels > 1 ? ab.getChannelData(1) : A;
  var L = new Float32Array(N), R = new Float32Array(N), G = Math.round(sr * 0.05) & ~1, H = G / 2, d = c.rev ? -1 : 1, sum = c.rev ? mediaAt(c, c.in) + mediaAt(c, c.out) : 0, at = function (s) { var m = mediaAt(c, c.in + s); return Math.round((c.rev ? sum - m : m) * sr); }, get = function (X, i) { return i >= 0 && i < X.length ? X[i] : 0; }, prev = null, span = Math.round(sr * 0.01);
  for (var p = -H; p < N; p += H) {
    var x = at(Math.max(0, Math.min(len, p / sr))) + (p < 0 ? p * d : 0);
    if (prev != null) { var want = prev + H * d, best = -1e9, bx = x; for (var k = -span; k <= span; k += 8) { var a = 0, e = 1e-6; for (var i = 0; i < H; i += 12) { var v = get(A, x + k + i * d), w = get(A, want + i * d); a += v * w; e += v * v; } a /= Math.sqrt(e); if (a > best) { best = a; bx = x + k; } } x = bx; }
    for (var j = 0; j < G; j++) { var q = p + j; if (q < 0 || q >= N) continue; var h = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / G); L[q] += get(A, x + j * d) * h; R[q] += get(Z, x + j * d) * h; }
    prev = x;
  }
  o.copyToChannel(L, 0); o.copyToChannel(R, 1); return o;
}

