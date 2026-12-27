// @ts-nocheck
// 絵コンテを続けて再生する画面（ビデオコンテ）。カードの画像を、秒数とカメラワークのとおりに表示する
import { camAt, clock, secOf, spot, sum } from './flow';

const I = { play: '<path d="M7 4.500v15l12-7.500z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>', back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>' };
const sv = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`, btn = (a, k, t) => `<button type="button" class="ydi" data-yv="${a}" title="${t}" aria-label="${t}">${sv(k)}</button>`;
/** h は draw.ts の open() と同じもの。id のコマから始める */
export function play(h, id = null, done = () => {}) {
  const ids = h.ids(); if (!ids.length || document.getElementById('ydv')) return;
  const C = ids.map((i) => h.get(i)).filter(Boolean), S = C.map((c) => secOf(c.sec)), all = sum(S), im = new Map(), sc = new Map((h.scenes?.() || [])), back = document.activeElement;
  let t = sum(S.slice(0, Math.max(0, ids.indexOf(id)))), on = true, last = 0, raf = 0, cur = -1;
  const el = document.createElement('div'); el.id = 'ydv'; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', '絵コンテを続けて再生');
  const tb = document.querySelector('#mtb,.mtb,.mtb-bar'); if (tb) { const r = tb.getBoundingClientRect(); if (r.top <= 0 && r.height && r.height < 60) el.style.top = r.bottom + 'px'; }
  el.innerHTML = `<div class="yvs"><canvas></canvas></div><div class="yvc" aria-live="off"></div><div class="yvb">${btn('prev', 'back', '前のコマ（←）')}${btn('play', 'pause', '一時停止（スペース）')}${btn('next', 'next', '次のコマ（→）')}<input type="range" min="0" max="${all}" step="0.05" aria-label="再生位置"><output></output>${btn('close', 'x', '再生を閉じる（Esc）')}</div>`;
  document.body.appendChild(el); const cv = el.querySelector('canvas'), g = cv.getContext('2d'), R = el.querySelector('input'), O = el.querySelector('output'), cap = el.querySelector('.yvc');
  // 前後のコマだけを読み込んでおく（枚数が多くても重くならないように）
  const need = (i) => { for (const j of [i, i + 1, i + 2]) if (C[j]?.img && !im.has(j)) { const m = new Image(); im.set(j, m); m.onload = () => paint(); m.src = C[j].img; } for (const j of im.keys()) if (j < i - 2 || j > i + 3) im.delete(j); };
  const paint = () => {
    const r = cv.parentNode.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1), W = Math.round(r.width * k), H = Math.round(r.height * k); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const [i, u] = spot(S, t), c = C[i], m = im.get(i); g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    if (m && m.complete && m.naturalWidth) { const a = m.naturalWidth, b = m.naturalHeight, s = Math.min(W / a, H / b), w = a * s, h2 = b * s, f = camAt(c.cam, u / S[i]); g.imageSmoothingQuality = 'high'; g.drawImage(m, f[0] / 1000 * a, f[1] / 1000 * b, f[2] / 1000 * a, f[2] / 1000 * b, (W - w) / 2, (H - h2) / 2, w, h2); }
    else if (!c.img) { g.fillStyle = '#9a9a9a'; g.font = `${15 * k}px sans-serif`; g.textAlign = 'center'; g.fillText('画像がありません', W / 2, H / 2); }
    if (cur !== i) { cur = i; need(i); cap.textContent = [`${i + 1} / ${C.length}`, sc.get(c.sceneId), c.cap].filter(Boolean).join('　'); }
    R.value = t; R.style.setProperty('--rg', all ? t / all : 0); O.textContent = `${clock(Math.floor(t))} / ${clock(all)}`;
  };
  const tick = (now) => { raf = 0; if (!on) return; const m = im.get(cur); if (last && !(m && !m.complete)) t = Math.min(all, t + Math.min(0.25, (now - last) / 1000)); last = now; if (t >= all) { set(false); paint(); return; } paint(); raf = requestAnimationFrame(tick); };
  const set = (v) => { on = v; last = 0; if (v && t >= all) t = 0; const b = el.querySelector('[data-yv=play]'), n = v ? '一時停止（スペース）' : '再生（スペース）'; b.innerHTML = sv(v ? 'pause' : 'play'); b.title = n; b.setAttribute('aria-label', n); if (v && !raf) raf = requestAnimationFrame(tick); };
  const seek = (v) => { t = Math.min(all, Math.max(0, v)); paint(); }, jump = (d) => { const [i, u] = spot(S, t); seek(sum(S.slice(0, Math.min(C.length - 1, Math.max(0, d < 0 && u > 0.7 ? i : i + d))))); };
  const shut = () => { cancelAnimationFrame(raf); on = false; ro.disconnect(); window.removeEventListener('keydown', key, true); el.remove(); back?.isConnected && back.focus?.({ preventScroll: true }); done(C[spot(S, Math.min(t, all - 0.01))[0]].id); };
  const act = { play: () => set(!on), prev: () => jump(-1), next: () => jump(1), close: shut };
  const key = (e) => { if (e.isComposing) return; e.stopImmediatePropagation(); if (e.key === 'Tab') { const L = [...el.querySelectorAll('button,input')], i = L.indexOf(document.activeElement); e.preventDefault(); L[(i + (e.shiftKey ? L.length - 1 : 1)) % L.length]?.focus(); return; } const f = { ' ': act.play, ArrowLeft: act.prev, ArrowRight: act.next, Escape: shut, Home: () => seek(0), End: () => seek(all) }[e.key]; if (e.key === 'Enter') return; if (f) { e.preventDefault(); f(); } };
  window.addEventListener('keydown', key, true); el.addEventListener('click', (e) => { const b = e.target.closest('[data-yv]'); if (b) act[b.dataset.yv](); else if (e.target === cv) act.play(); }); R.addEventListener('input', () => { last = 0; seek(+R.value); });
  const ro = new ResizeObserver(paint); ro.observe(cv.parentNode); need(spot(S, t)[0]); paint(); set(true); el.focus({ preventScroll: true });
}
