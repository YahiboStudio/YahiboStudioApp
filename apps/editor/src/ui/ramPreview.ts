// @ts-nocheck
/* ================================================================
   先読みプレビュー：重いエフェクトでもなめらかに見られるよう、範囲のコマを先に描いて覚え、それを再生する。
   - 範囲：イン点〜アウト点。なければ、エフェクトページでは選んでいるクリップ、ほかは全体
   - 覚えたコマには、映っているクリップの中身から作った鍵を付ける。編集すると、変わった所のコマだけが使えなくなる
   - ふつうの再生でも、覚えたコマがあればそれを使う。止まっているときは、いつもその場で描く
   ================================================================ */
import { C, M, P, T, cEnd, progDur } from './project';
import { E, contentBox, drawFrame, heads, progPlay, progStop, redrawProg, sync, topCanvas, trPairs, transAt, setRamPlay } from './engine';
import { S } from './state';
import { RamCache, hash, ramLimit } from '../core/ramCache';
import { is3d } from '../core/scene3';
import { mediaAt } from '../core/speed';
import { frameSec, ps, seqWH } from './projectSettings';
import { shown } from './bakeFrame';
import { uses3 } from './three/export3';
import { threeReady } from './three/load';
import { maskWait } from './segment';
import { insertBusy } from './fxExtra';
import { framesBusy } from './srcFrames';
import { A, ic, mmss } from './util';
import { ACT } from './actions';
import { linkedTo } from './link';
import { toast } from './menus';
import { fxClip } from './pages/fx';

var onPhone = function () { return document.documentElement.classList.contains('phone'); };
var R = new RamCache(ramLimit(navigator.deviceMemory, /Mobi|iP(ad|hone)/.test(navigator.userAgent)), function (b) { if (b && b.close) b.close(); }), JOB = null, WH = '';
export function ramBusy() { return !!JOB; }
var fps = function () { return 1 / frameSec(); };

/* ---------- 鍵 ---------- */
function keyer() {
  var H = {}, pairs = trPairs(), fr = frameSec(), aud = null, nest = null, no = {};
  P.tracks.forEach(function (t, i) { no[t.id] = i + (t.hide ? 'h' : ''); });
  var of = function (c) {
    if (H[c.id] != null) return H[c.id];
    var s = JSON.stringify(c), m = c.type === 'media' && M(c.m), x = '';
    if (m) x += '|' + (m.url || '') + '|' + (m.loading ? 1 : 0);
    /* ネストしたシーケンスの中・音に反応するエフェクトは、ほかの所の編集でも絵が変わる */
    if (m && m.seq) x += nest || (nest = hash(JSON.stringify(P.seqs || [])));
    if (s.indexOf('"zauOn":1') >= 0) x += aud || (aud = hash(JSON.stringify(P.clips.filter(function (q) { var t = T(q.tr); return t && t.kind === 'a'; }))));
    /* 親・式の参照先が変わると、絵も変わる */
    if (c.pa || c.xpr) { if (/audio\(/.test(s)) x += aud || (aud = hash(JSON.stringify(P.clips.filter(function (q) { var t = T(q.tr); return t && t.kind === 'a'; })))); x += JSON.stringify(linkedTo(c)); }
    return H[c.id] = hash(s + x + no[c.tr]);
  };
  var base = hash(JSON.stringify([ps().res, fr, WH, E.noFx || '']));
  return function (f) {
    var t = (f + 0.5) * fr, to = transAt(t), k = [base];
    if (to) k.push(of(to.c));
    shown(t, pairs).forEach(function (c) { k.push(of(c)); if (is3d(c)) for (var q = c.par && C(c.par), n = 0; q && n < 32; q = q.par && C(q.par), n++) k.push(of(q)); });
    return k.join('.');
  };
}
/** 編集のあと：覚えたコマが今の内容と合うか調べ直す */
export function ramCheck() { if (R.size) { WH = size().join('x'); R.check(keyer()); } }

/* ---------- タイムラインの緑の帯 ---------- */
function bars(pps) { var fr = frameSec(); return R.spans().map(function (q) { return '<i style="left:' + (q[0] * fr * pps).toFixed(1) + 'px;width:' + Math.max(1, (q[1] - q[0]) * fr * pps).toFixed(1) + 'px"></i>'; }).join(''); }
export function ramBar(pps) { if (!JOB) ramCheck(); return '<div class="ram" data-ram>' + bars(pps) + '</div>'; }
function paint() { [].forEach.call(document.querySelectorAll('[data-ram]'), function (e) { e.innerHTML = bars(S.pps || 10); }); }

/* ---------- 大きさ：表示の細かさ（プレビューの画質で上限を決める） ---------- */
function size() {
  var wh = seqWH(), cap = { high: 1920, std: 1280, light: 640 }[ps().pq] || 1280, c = document.querySelector('canvas[data-prog]'), L = Math.max(wh[0], wh[1]), long = Math.min(cap, L);
  if (c) { var b = contentBox(c), d = window.devicePixelRatio || 1, k = c.getBoundingClientRect().width / Math.max(1, c.offsetWidth); long = Math.min(long, Math.max(480, Math.max(b[2], b[3]) * d * k)); }
  /* 枠の大きさを少し変えただけで捨てないよう、160 px ごとにそろえる */
  long = Math.min(L, Math.ceil(long / 160) * 160); var s = long / L; return [Math.max(2, Math.round(wh[0] * s)), Math.max(2, Math.round(wh[1] * s))];
}

/* ---------- 先読み ---------- */
function range() {
  var d = progDur(), a = P.pin, b = P.pout;
  if (a == null && b == null && S.page === 'fx') { var c = fxClip(); if (c) { a = c.start; b = cEnd(c); } }
  a = a == null ? 0 : a; b = Math.min(d, b == null ? d : b); var f = fps(); return [Math.max(0, Math.round(a * f)), Math.round(b * f)];
}
var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
/* このコマに使う映像が、その位置の絵になるまで待つ（最長 4 秒） */
async function settle(t, pairs, job) {
  var L = shown(t, pairs), ids = {}, t0 = performance.now(), i; L.forEach(function (c) { ids[c.id] = 1; });
  for (i = 0; i < L.length; i++) { var c = L[i], lt = mediaAt(c, c.in + (t - c.start)); if (c.sg && c.sgM) await maskWait(c.sg, lt).catch(function () {}); if (c.fc && c.fcM) await maskWait(c.fc, lt).catch(function () {}); }
  for (;;) {
    var busy = Object.keys(E.els).some(function (k) { var e = E.els[k]; return ids[k.split('~')[0]] && e._want != null && !e._audio && !e.error && (e.seeking || e.readyState < 2 || Math.abs(e.currentTime - e._want) > 0.03 && e._want < (e.duration || 1e9) - 0.05); });
    if (!busy || job.stop || performance.now() - t0 > 4000) return !busy; await wait(4);
  }
}
export async function ramStart() {
  if (JOB) return ramStop(true);
  if (E.playing) progStop(); if (!P.clips.length) return toast('タイムラインにクリップがありません');
  var r = range(); if (r[1] - r[0] < 1) return toast('先読みする範囲がありません');
  var job = JOB = { stop: false, play: true, a: r[0], b: r[1], ed: S.edN, back: S.t.edit }, fr = frameSec(), wh, cv = document.createElement('canvas'), x, full = false, n = 0, last = 0, done = r[0];
  ramCheck(); wh = size(); WH = wh.join('x'); R.check(keyer()); cv.width = wh[0]; cv.height = wh[1]; x = cv.getContext('2d'); btnSync(); setRamPlay(true);
  try {
    if (uses3()) await threeReady(); if (document.fonts && document.fonts.ready) await document.fonts.ready;
    var key = keyer(), pairs = trPairs();
    for (var f = r[0]; f < r[1]; f++) {
      if (job.stop || S.edN !== job.ed) break;
      if (!R.has(f)) {
        var t = (f + 0.5) * fr; S.t.edit = t; sync(t, false); await settle(t, pairs, job); if (job.stop || S.edN !== job.ed) break;
        var go = function () { S.t.edit = t; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; drawFrame(x, wh[0], wh[1], t, null); };
        go(); for (var k = 0, bz = function () { return insertBusy() || framesBusy(); }; bz() && k < 800 && !job.stop; k++) { await wait(5); if (!bz()) go(); }
        if (job.stop) break;
        if (!R.put(f, key(f), await createImageBitmap(cv), wh[0] * wh[1], r)) { full = true; break; }
      }
      done = f + 1;
      if (performance.now() - last > 120) { last = performance.now(); S.t.edit = f * fr; show(R.get(f)); heads(); paint(); btnSync((f + 1 - r[0]) / (r[1] - r[0])); await wait(0); }
      n++;
    }
  } catch (e) { job.play = false; toast('先読みできませんでした：' + (e && e.message || e)); }
  setRamPlay(false); JOB = null; btnSync(); paint();
  var ed = S.edN !== job.ed; if (!job.play || ed || done <= r[0]) { S.t.edit = Math.min(progDur(), job.back); heads(); sync(S.t.edit, false); redrawProg(); return; }
  if (full) toast('メモリの上限まで先読みしました（' + mmss((done - r[0]) * fr) + '）。続きを見るには、イン点を動かしてください');
  S.t.edit = r[0] * fr; E.loop = { a: r[0] * fr, b: done * fr }; progPlay();
}
/** play：そこまで先読みした分を再生する */
export function ramStop(play) { if (JOB) { JOB.stop = true; JOB.play = !!play; } }
function show(img) {
  if (!img) return false;
  [].forEach.call(document.querySelectorAll('canvas[data-prog]'), function (c) { var o = topCanvas(c, 1920), x = o.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'copy'; x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, o.width, o.height); x.globalCompositeOperation = 'source-over'; });
  return true;
}
/** 再生中の 1 コマ。覚えたコマがあれば描いて true */
export function ramFrame(t) { return R.size ? show(R.get(Math.floor(t * fps() + 1e-4))) : false; }

/* ---------- ボタン ---------- */
var TIP = '先読みプレビュー：イン点〜アウト点（なければ選んだクリップか全体）を先に描いて、なめらかに繰り返し再生（Shift+スペース）';
export function ramBtn() { return onPhone() ? '' : '<button class="ib ram-b' + (JOB ? ' on' : '') + '" data-rambtn aria-label="先読みプレビュー" title="' + TIP + '"' + A('ramPv') + '>' + ic('ram') + '</button>'; }
function btnSync(p) { [].forEach.call(document.querySelectorAll('[data-rambtn]'), function (b) { b.classList.toggle('on', !!JOB); b.style.setProperty('--p', (p || 0) * 100 + '%'); b.title = JOB ? '先読み中 ' + Math.round((p || 0) * 100) + '%（クリックで、ここまでを再生）' : TIP; }); }
export function init() {
  E.ram = ramFrame;
  ACT.ramPv = function () { ramStart(); }; ACT.ramClear = function () { ramStop(false); R.clear(); paint(); toast('先読みしたコマを消去しました'); };
  /* 先読み中：Esc で中止、スペースでそこまでを再生。ほかの所を触ったら中止する */
  addEventListener('keydown', function (e) { if (!JOB) return; if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); ramStop(e.key === ' '); } else if (!/^(Shift|Control|Alt|Meta)$/.test(e.key)) ramStop(false); }, true);
  addEventListener('pointerdown', function (e) { if (JOB && !(e.target.closest && e.target.closest('[data-rambtn]'))) ramStop(!!(e.target.closest && e.target.closest('.ib.play'))); }, true);
}
