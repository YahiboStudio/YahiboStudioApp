// @ts-nocheck
/* ================================================================
   手ぶれ補正（計算は core/stab.ts）：ブラウザ版・デスクトップ版で共通
   - 解析：画面の外の <video> を 1 フレームずつ送り、幅 320 の絵にして動きを出す。素材も結果も外へは送らない
   - 結果は c.stab、強さは c.sbK、拡大の上限は c.sbZ、固定カメラは c.sbF。再生速度やモーションには関係しない（素材の秒で持つ）
   - プレビューは stabSrc で、エフェクトの前に絵を動かす。書き出しは stabReq でフレームごとの値を渡す
   ================================================================ */
import { C, M } from './project';
import { S } from './state';
import { A, btn } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { changed, mark } from './store';
import { HOST } from './desktop';
import { draw } from './render';
import { clipAt, mediaAt } from '../core/speed';
import { STAB_MAX, STAB_W, fixes, grayOf, motion, packMoves, stabAt, stabOn, stabSpan, stabTrack } from '../core/stab';

var J = null; /* 動いている解析 { cid, p, stop } */
function view(c) { var s = c.stab; return { v: 1, a: s.a, fps: s.fps, q: s.q, ar: s.ar, d: s.d, k: c.sbK != null ? +c.sbK : 50, z: c.sbZ != null ? +c.sbZ : 15, fix: +c.sbF ? 1 : 0 }; }
export function canStab(c) { var m = c && c.type === 'media' && M(c.m); return !!(m && m.k === '映像' && !m.seq && !m.glb && !m.mot); }

/* ---------- 表示 ---------- */
var CV = {};
/** 補正した絵（src と同じ縦横比）。補正しないときは src をそのまま返す */
export function stabSrc(c, src, w, h0, max) {
  if (!stabOn(c)) return src;
  var at = src.currentTime != null ? src.currentTime : src._t; if (at == null) return src;
  var f = stabAt(view(c), at), k = Math.min(1, Math.max(1280, max) / w), cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h0 * k)), cv = CV[c.id];
  if (!cv) { var ks = Object.keys(CV); if (ks.length > 7) delete CV[ks[0]]; cv = CV[c.id] = document.createElement('canvas'); }
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  var x = cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, ch); x.imageSmoothingQuality = 'high';
  x.translate(cw / 2 + f[0] * cw, ch / 2 + f[1] * cw); x.rotate(f[2]); x.scale(f[3], f[3]); x.drawImage(src, -cw / 2, -ch / 2, cw, ch);
  cv._t = at + '|' + f.join(','); return cv;
}
/** 元の絵の位置（割合 u, v）→ 補正後の位置。back なら逆 */
export function stabPt(c, m, u, v, ar, back) {
  if (!stabOn(c)) return [u, v];
  var f = stabAt(view(c), m), co = Math.cos(f[2]), si = Math.sin(f[2]), x = u - 0.5, y = (v - 0.5) / ar, p, q;
  if (back) { x = (x - f[0]) / f[3]; y = (y - f[1]) / f[3]; p = co * x + si * y; q = -si * x + co * y; } else { p = (co * x - si * y) * f[3] + f[0]; q = (si * x + co * y) * f[3] + f[1]; }
  return [p + 0.5, q * ar + 0.5];
}
/** 書き出しに渡す値：クリップの id → フレームごとの動かし方 */
export function stabReq(clips) {
  var o = {}; clips.forEach(function (c) { if (c.type === 'media' && canStab(c) && stabOn(c)) { var t = stabTrack(view(c), mediaAt(c, c.in - 3), mediaAt(c, c.out + 3), function (m) { return clipAt(c, m); }); if (t.v.length > 1 && t.dt > 0) o[c.id] = t; } }); return o;
}

/* ---------- 解析 ---------- */
function open(m) {
  return new Promise(function (ok, no) {
    var v = document.createElement('video'), to = setTimeout(function () { no(new Error('素材を読み込めませんでした')); }, 15000); if (HOST) v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.onloadeddata = function () { clearTimeout(to); v.onloadeddata = null; ok(v); }; v.onerror = function () { clearTimeout(to); no(new Error('素材を読み込めませんでした')); }; v.src = m.url;
  });
}
/* その時刻のフレームを出す。フレームの始まりの秒（わかるときだけ）を返す */
function seek(v, t) {
  return new Promise(function (ok) {
    var mt = null, sk = false, done = false, fin = function () { if (done) return; done = true; clearTimeout(to); v.removeEventListener('seeked', on); ok(mt); }, rv = !!v.requestVideoFrameCallback;
    var on = function () { sk = true; if (!rv || mt !== null) fin(); else { clearTimeout(to); to = setTimeout(fin, 60); } }, to = setTimeout(fin, 4000);
    if (rv) v.requestVideoFrameCallback(function (n, i) { mt = i.mediaTime; if (sk) fin(); });
    v.addEventListener('seeked', on); v.currentTime = t;
  });
}
/* 素材のフレームレート：細かく送って、フレームの始まりの時刻の間隔から出す */
async function rate(v, a, b) {
  if (!v.requestVideoFrameCallback) return null;
  var T = [], s = Math.min(a + 0.2, Math.max(a, b - 0.3)); for (var i = 0; i < 40; i++) { var t = await seek(v, s + i / 130 + 0.0005); if (t !== null && (!T.length || t > T[T.length - 1] + 1e-4)) T.push(t); if (T.length >= 8) break; }
  if (T.length < 3) return null; var n = T.length - 1, d = T.slice(1).map(function (x, i) { return x - T[i]; }).sort(function (x, y) { return x - y; }), md = d[n >> 1]; if (d[n - 1] > md * 1.6) return null;
  var f = n / (T[n] - T[0]), std = [23.976, 24, 25, 29.97, 30, 47.952, 48, 50, 59.94, 60, 119.88, 120].filter(function (x) { return Math.abs(x - f) / x < 0.0006; })[0] || [24, 25, 29.97, 50, 59.94, 120].filter(function (x) { return Math.abs(x - f) / x < 0.02; })[0];
  return f > 8 && f < 250 ? { f: std || f, t: T[0] } : null;
}
export async function analyse(c) {
  var m = M(c.m); if (J) return toast('ほかのクリップを解析しています'); if (!canStab(c)) return toast('映像のクリップを選択してください'); if (!m.url || m.loading) return toast('読み込みが完了するまでお待ちください');
  var j = J = { cid: c.id, p: 0, stop: false }, v = null; S.open.stab = 1; draw();
  try {
    v = await open(m); var d = v.duration || m.d || 0, a = Math.max(0, mediaAt(c, c.in) - 1), b = Math.min(d, mediaAt(c, c.out) + 1), cut = false;
    if (b - a > STAB_MAX) { b = a + STAB_MAX; cut = true; }
    var r = await rate(v, a, b), q = r ? r.f : 30, st = Math.max(1, Math.round(q / 30)), fps = q / st;
    if (r) { var k0 = Math.ceil((a - r.t) * q - 1e-3); a = r.t + k0 / q; if (a < 0) a += Math.ceil(-a * q - 1e-6) / q; }
    var n = Math.floor((b - a) * fps), w = STAB_W, hh = Math.max(32, Math.round(w * v.videoHeight / v.videoWidth / 4) * 4), cv = document.createElement('canvas'); cv.width = w; cv.height = hh; if (n < 3) throw new Error('クリップが短いため、解析できません');
    var x = cv.getContext('2d', { willReadFrequently: true }), prev = null, L = [], miss = 0, last = performance.now(); x.imageSmoothingQuality = 'high';
    for (var i = 0; i < n; i++) {
      await seek(v, a + i / fps + 0.5 / q); if (j.stop) return;
      x.drawImage(v, 0, 0, w, hh); var g = grayOf(x.getImageData(0, 0, w, hh).data, w, hh);
      if (prev) { var mv = motion(prev, g); if (!mv) miss++; L.push(mv); } prev = g;
      if (performance.now() - last > 200) { last = performance.now(); j.p = i / n; var bar = document.querySelector('[data-stbar]'); if (bar) bar.style.width = Math.round(j.p * 100) + '%'; await new Promise(function (ok) { setTimeout(ok, 0); }); }
    }
    var cc = C(c.id); if (!cc || cc.m !== m.id) return;
    if (miss > L.length * 0.6) throw new Error('動きを検出できませんでした。暗い映像や、模様の少ない映像では補正できません');
    mark(); cc.stab = { v: 1, a: +a.toFixed(5), fps: +fps.toFixed(5), ar: v.videoWidth / v.videoHeight, d: packMoves(L) }; if (r) cc.stab.q = +q.toFixed(5);
    J = null; changed(); toast(cut ? '手ぶれを補正しました（解析できるのは 3 分までです）' : '手ぶれを補正しました');
  } catch (e) { toast(String(e && e.message || e)); } finally { if (J === j) { J = null; draw(); } if (v) { v.removeAttribute('src'); try { v.load(); } catch (e) { /* 閉じるだけ */ } } }
}

/* ---------- エフェクトコントロール ---------- */
export function stabShown(c) { return canStab(c) && (!!c.stab || !!J && J.cid === c.id || !!+c.sbOn); }
export function stabForm(c, num) {
  if (J && J.cid === c.id) return '<div class="row" style="gap:8px;padding:8px 0"><span class="prog" style="flex:1"><i data-stbar style="width:' + Math.round(J.p * 100) + '%"></i></span><span class="mu">解析しています</span>' + btn('中止', 'stabStop', '', 's') + '</div>';
  if (!c.stab) return '<div class="row" style="gap:8px;padding:8px 0">' + btn('解析する', 'stabGo', c.id, 's') + '</div>';
  var sp = stabSpan(c.stab), m0 = mediaAt(c, c.in), m1 = mediaAt(c, c.out), out = m0 < sp[0] - 0.1 || m1 > sp[1] + 0.1, zz = Math.round((fixes(view(c)).z - 1) * 1000) / 10, ck = function (k, l) { return '<label class="row" style="gap:6px;cursor:pointer"><input type="checkbox" data-in="fxChk" data-cid="' + c.id + '" data-k="' + k + '"' + (+c[k] ? ' checked' : '') + ' aria-label="' + l + '">' + l + '</label>'; };
  return '<div class="fg"><span>補正</span><label class="row" style="gap:6px;cursor:pointer"><input type="checkbox"' + A('stabMute', c.id) + (c.stab.off ? '' : ' checked') + ' aria-label="手ぶれ補正を有効にする">有効</label></div>' + (+c.sbF ? '' : num('強さ', c, 'sbK')) + num('拡大の上限', c, 'sbZ') + '<div class="fg"><span>固定カメラ</span>' + ck('sbF', '動きをすべて止める') + '</div><div class="fg"><span>拡大</span><span>' + zz + '%<span class="mu">　端が映らないように拡大します</span></span></div>' +
    (c.sg || c.fc ? '<p class="t-wn" style="margin:6px 0">「人物の切り抜き」「顔を隠す」と同時には使用できません</p>' : '') + (out ? '<p class="t-wn" style="margin:6px 0">解析していない部分があります</p>' : '') +
    '<div class="row" style="justify-content:flex-end;padding-top:6px">' + btn('解析し直す', 'stabGo', c.id, 's') + '</div>';
}
export function init() {
  Object.assign(ACT, {
    stabGo: function (v) { var c = C(v); if (c) analyse(c); },
    stabStop: function () { if (J) { J.stop = true; toast('解析を中止しました'); } },
    stabOff: function (v) { var c = C(v); if (!c) return; if (J && J.cid === c.id) J.stop = true; mark(); ['stab', 'sbK', 'sbZ', 'sbF', 'sbOn'].forEach(function (k) { delete c[k]; }); changed(); },
    stabMute: function (v) { var c = C(v); if (!c || !c.stab) return; mark(); c.stab = Object.assign({}, c.stab); if (c.stab.off) delete c.stab.off; else c.stab.off = 1; changed(); },
  });
}
