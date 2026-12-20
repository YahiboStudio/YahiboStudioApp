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
import { HOST } from './desktop';
import { playerCtlHtml, bindPlayerCtl } from './playerCtl';

/* デスクトップ版：別の OS のウィンドウ（Rust の player.rs）で開く。最後に開いた素材を覚えておき、同じ素材ならスペースで再生／一時停止 */
var LAST = null;

var W = null;
export function canPreview(m) { return !!m && !!m.url && !m.loading && (m.k === '映像' || m.k === '音声' || m.k === 'テイク'); }
export function playerOpen() { return !!W; }
export function closePlayer() { if (!W) return; var el = W.querySelector('video,audio'); if (el) { el.pause(); el.removeAttribute('src'); el.load(); } W.remove(); W = null; }
/** 開いているウィンドウの再生／一時停止 */
export function togglePlayer() { var el = W && W.querySelector('video,audio'); if (!el) return; if (el.paused) el.play().catch(function () {}); else el.pause(); }

export function openPlayer(id, key) {
  var m = M(id);
  if (!m) return;
  if (!canPreview(m)) return toast(m.url || m.loading ? 'この素材は再生できません' : 'ファイルを読み込んでいない素材は再生できません');
  stopAll();
  if (HOST && HOST.player) {
    if (key && LAST === id) { HOST.player.toggle().then(function (ok) { if (!ok) { LAST = null; openPlayer(id); } }); return; }
    LAST = id;
    HOST.player.open(m.url, m.n, m.k !== '映像').catch(function (e) { LAST = null; toast(String(e)); });
    return;
  }
  var pos = W ? { l: W.style.left, t: W.style.top, w: W.style.width, h: W.style.height } : null;
  closePlayer();
  var vid = m.k === '映像';
  W = document.createElement('div'); W.className = 'mpw'; W.dataset.mid = id; W.setAttribute('role', 'dialog'); W.setAttribute('aria-label', m.n + 'の再生');
  W.innerHTML = '<div class="mpwh"><span class="mpwt" title="' + h(m.n) + '">' + h(m.n) + '</span><button class="ib mpwx" aria-label="閉じる" title="閉じる（Esc）">' +
    '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" fill="none"/></svg></button></div>' +
    '<div class="mpwb' + (vid ? '' : ' aud') + '">' + (vid ? '<video autoplay playsinline></video>' : '<div class="mpwn">♪ ' + h(m.n) + '</div><audio autoplay></audio>') + '</div>' + playerCtlHtml();
  document.body.appendChild(W);
  var el = W.querySelector('video,audio'); el.src = m.url; bindPlayerCtl(W, el); el.play().catch(function () {});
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
      if (S.page === 'media' && S.media && W.dataset.mid !== S.media && canPreview(M(S.media))) openPlayer(S.media);
      else togglePlayer();
    }
  }, true);
}
