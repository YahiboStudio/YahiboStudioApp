// @ts-nocheck
/* ================================================================
   素材のプレビュー再生（メディアページ）：スペースキー、または右クリックの「再生」で、
   画面の上に別のウィンドウ（ドラッグで動かせ、右下で大きさを変えられる）を開いて再生する。
   開いている間のスペースキーは再生／一時停止、Esc で閉じる
   ================================================================ */
import { M } from './project';
import { S } from './state';
import { h } from './util';
import { stopAll } from './source';
import { toast } from './menus';
import { PC_IC, playerCtlHtml, bindPlayerCtl } from './playerCtl';
import { threeReady } from './three/load';
import { turn3 } from './three/pics';
import { wheelPx } from './wheel';
import { touchUi } from './phone';

/* デスクトップ版も、ブラウザ版と同じく画面の中のウィンドウで再生する（以前の別ウィンドウ（player.rs）は使わない） */

var W = null;
/* 3D モデルは、回して見られる */
function is3(m) { return !!m && !!m.glb; }
export function canPreview(m) { return !!m && !!m.url && !m.loading && (is3(m) || m.k === '映像' || m.k === '音声' || m.k === 'テイク'); }
export function playerOpen() { return !!W; }
export function closePlayer() { if (!W) return; var el = W.querySelector('video,audio'); if (el) { el.pause(); el.removeAttribute('src'); el.load(); } if (W._end) W._end(); W.remove(); W = null; }
/** 開いているウィンドウの再生／一時停止 */
export function togglePlayer() { var el = W && W.querySelector('video,audio'); if (W && W._tog) return W._tog(); if (!el) return; if (el.paused) el.play().catch(function () {}); else el.pause(); }

export function openPlayer(id, key) {
  /* { id, n, k, url }：プロジェクトに読み込んでいない素材（チームの素材） */
  var ext = typeof id === 'object' ? id : null, m = ext || M(id);
  if (!m) return;
  if (ext) id = ext.id;
  if (!canPreview(m)) return toast(m.url || m.loading ? 'この素材は再生できません' : 'ファイルを読み込んでいない素材は再生できません');
  stopAll();
  var pos = W ? { l: W.style.left, t: W.style.top, w: W.style.width, h: W.style.height } : null;
  closePlayer();
  var md = is3(m), vid = md || m.k === '映像';
  W = document.createElement('div'); W.className = 'mpw'; W.dataset.mid = id; W.setAttribute('role', 'dialog'); W.setAttribute('aria-label', md ? m.n : m.n + 'の再生');
  W.innerHTML = '<div class="mpwh"><span class="mpwt" title="' + h(m.n) + '">' + h(m.n) + '</span><button class="ib mpwx" aria-label="閉じる" title="閉じる（Esc）">' +
    '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" fill="none"/></svg></button></div>' +
    '<div class="mpwb' + (vid ? '' : ' aud') + '">' + (md ? '<canvas class="mp3" tabindex="0" aria-label="3D モデル"></canvas>' : vid ? '<video autoplay playsinline></video>' : '<div class="mpwn">♪ ' + h(m.n) + '</div><audio autoplay></audio>') + '</div>' + (md ? ctl3(m) : playerCtlHtml());
  document.body.appendChild(W);
  if (md) view3(W, m); else { var el = W.querySelector('video,audio'); el.src = m.url; bindPlayerCtl(W, el); el.play().catch(function () {}); }
  if (pos && pos.l) { W.style.left = pos.l; W.style.top = pos.t; if (vid && pos.w) { W.style.width = pos.w; W.style.height = pos.h; } }
  else { var w = vid ? Math.min(720, innerWidth * 0.6) : 420; W.style.width = w + 'px'; if (vid) W.style.height = (w * 9 / 16 + 34 + 36) + 'px'; W.style.left = (innerWidth - w) / 2 + 'px'; W.style.top = Math.max(40, innerHeight * 0.18) + 'px'; }
  if (!vid) W.style.height = '';
  W.querySelector('.mpwx').addEventListener('click', closePlayer);
  /* 見出しをドラッグして動かす */
  W.querySelector('.mpwh').addEventListener('pointerdown', function (e) {
    if (e.target.closest('button')) return; e.preventDefault();
    var r = W.getBoundingClientRect(), x0 = e.clientX - r.left, y0 = e.clientY - r.top;
    var mv = function (ev) { W.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - x0)) + 'px'; W.style.top = Math.max(0, Math.min(innerHeight - 34, ev.clientY - y0)) + 'px'; };
    var up = function () { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
}

/* ---------- 3D モデル：ドラッグで回し、ホイール・ピンチで大きさを変える ---------- */
var VIEW0 = { ry: 30, rx: -10, z: 1 };
function ctl3(m) {
  var an = m.glb.an || []; return '<div class="mpc mpc3">' + (an.length ? '<button class="ib mpcp" aria-label="再生" title="再生（Space）">' + PC_IC.play + '</button><select class="inp mp3a" aria-label="モデルのモーション"><option value="-1">モーションなし</option>' + an.map(function (a, i) { return '<option value="' + i + '"' + (i ? '' : ' selected') + ' data-noi18n>' + h(a.n) + '</option>'; }).join('') + '</select>' : '') +
    '<span class="mp3h">' + (touchUi() ? 'ドラッグで回転、2 本指で拡大・縮小' : 'ドラッグで回転、ホイールで拡大・縮小') + '</span><button class="btn s mp3r">元の向きに戻す</button></div>';
}
function view3(w, m) {
  var cv = w.querySelector('.mp3'), an = m.glb.an || [], v = Object.assign({ an: an.length ? 0 : -1, t: 0 }, VIEW0), run = false, last = 0, ask = 0, L3 = null, P = new Map(), gone = false;
  var paint = function (now) {
    ask = 0; if (gone || !L3) return; if (run) { v.t += Math.min(0.1, (now - (last || now)) / 1000); last = now; var d = an[v.an] && an[v.an].d; if (d) v.t %= d; }
    var b = cv.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2), W0 = Math.max(2, Math.round(b.width * k)), H0 = Math.max(2, Math.round(b.height * k)); v.w = W0; v.h = H0; var o; try { o = turn3(L3, m, v, soon); } catch (e) { return; }
    if (cv.width !== W0 || cv.height !== H0) { cv.width = W0; cv.height = H0; } var x = cv.getContext('2d'); x.clearRect(0, 0, W0, H0); if (o) x.drawImage(o, 0, 0, W0, H0); if (run) soon();
  };
  function soon() { if (!ask && !gone) ask = requestAnimationFrame(paint); }
  var pb = w.querySelector('.mpcp'), sel = w.querySelector('.mp3a'), tog = function (on) { if (v.an < 0) on = false; run = on; last = 0; if (pb) { pb.innerHTML = run ? PC_IC.pause : PC_IC.play; pb.setAttribute('aria-label', run ? '一時停止' : '再生'); pb.title = (run ? '一時停止' : '再生') + '（Space）'; pb.disabled = v.an < 0; } soon(); };
  var gap = function () { var q = Array.from(P.values()); return q.length > 1 ? Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) : 0; }, zoom = function (z) { v.z = Math.max(0.3, Math.min(6, z)); soon(); };
  cv.addEventListener('pointerdown', function (e) { e.preventDefault(); cv.focus({ preventScroll: true }); cv.setPointerCapture(e.pointerId); P.set(e.pointerId, [e.clientX, e.clientY]); });
  cv.addEventListener('pointermove', function (e) { var q = P.get(e.pointerId); if (!q) return; var g = gap(), dx = e.clientX - q[0], dy = e.clientY - q[1]; P.set(e.pointerId, [e.clientX, e.clientY]); if (P.size > 1) { if (g) zoom(v.z * gap() / g); return; } v.ry += dx * 0.5; v.rx = Math.max(-90, Math.min(90, v.rx - dy * 0.5)); soon(); });
  ['pointerup', 'pointercancel'].forEach(function (n) { cv.addEventListener(n, function (e) { P.delete(e.pointerId); }); });
  cv.addEventListener('wheel', function (e) { e.preventDefault(); zoom(v.z * Math.exp(-wheelPx(e, e.deltaY) * (e.ctrlKey ? 0.01 : 0.0015))); }, { passive: false });
  cv.addEventListener('keydown', function (e) { var s = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key]; if (!s) return; e.preventDefault(); e.stopPropagation(); v.ry += s[0]; v.rx = Math.max(-90, Math.min(90, v.rx + s[1])); soon(); });
  w.querySelector('.mp3r').addEventListener('click', function () { Object.assign(v, VIEW0); soon(); });
  if (pb) pb.addEventListener('click', function () { tog(!run); }); if (sel) sel.addEventListener('change', function () { v.an = +sel.value; v.t = 0; tog(v.an >= 0); });
  var ro = window.ResizeObserver ? new ResizeObserver(soon) : null; if (ro) ro.observe(cv);
  w._tog = function () { tog(!run); }; w._end = function () { gone = true; if (ask) cancelAnimationFrame(ask); if (ro) ro.disconnect(); };
  threeReady().then(function (L) { L3 = L; if (!gone) tog(an.length > 0); }, function () { if (!gone) toast('この環境では 3D を表示できません（WebGL が使えません）'); });
}

export function init() {
  /* 開いている間のキー：スペースで再生／一時停止、Esc で閉じる（文字の入力中は除く） */
  addEventListener('keydown', function (e) {
    if (!W) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePlayer(); }
    else if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      /* メディアページで別の素材を選んでいれば、その素材に切り替える */
      e.preventDefault(); e.stopPropagation();
      if (S.page === 'media' && S.asrc !== 'lib' && S.media && W.dataset.mid !== S.media && canPreview(M(S.media))) openPlayer(S.media);
      else togglePlayer();
    }
  }, true);
}
