// @ts-nocheck
/* ================================================================
   グラフ（エフェクトページのキーフレーム欄）：値のグラフと速度のグラフ。
   - 左の一覧でプロパティを選ぶ。丸い印で、ほかのプロパティも同じ画面に重ねる
   - 点：左右で時刻、上下で値（Shift で片方の向きだけ）。点の間の曲線は、選んだ点のハンドルで変える
   - ハンドルは、前後の傾きがそろっていればいっしょに動く（Alt を押すと片方だけ）
   - 何もない所のドラッグで範囲選択、ダブルクリックでキーフレームを追加。Alt＋ホイールで縦の拡大
   計算は core/kfEdit.ts・core/keyframes.ts。書き出しは、キーフレームの値をそのまま使うので変わらない
   ================================================================ */
import { S } from './state';
import { cEnd } from './project';
import { A, h, tc } from './util';
import { setProg, redrawProg } from './engine';
import { frameSec } from './projectSettings';
import { changed, mark } from './store';
import { draw } from './render';
import { speedKfPrep } from './speedOps';
import { PROPS } from './pages/edit';
import { locked } from './editOps';
import { bzOf, curProp, fxClip, KF_LABEL, kfIsSel, kfRefs, kfSelect, kfTimeline, noSel } from './pages/fx';
import { endSpeeds, isSmooth, mergeMoved, niceStep, setSpeed } from '../core/kfEdit';
import { bzEase, ease, kfList, setKf, valueAt } from '../core/keyframes';
import { graphOf, isGroup } from '../core/boneKf';

var COL = ['#e5484d', '#2f9e5b', '#3b82d6', '#d08a00', '#9157c9', '#0e9aa7', '#d6409f', '#7a6a53'];
/** 表示する形：'' 行、'v' 値のグラフ、's' 速度のグラフ */
export function gfMode() { return S.gf === 'v' || S.gf === 's' ? S.gf : ''; }
export function gfSet(m) { S.gf = m; S.gfR = null; try { localStorage.setItem('matsuko.graph', m || ''); } catch (e) {} draw(); }
function shownProps(c, props) { var cur = curProp(c), on = S.gfOn || {}; return props.filter(function (p) { return !isGroup(p) && (p === cur || on[p]) && (kfList(c, p) || []).length; }); }
function dec(p) { var q = PROPS[String(p).split('/').pop()]; return q || { min: -Infinity, max: Infinity, dec: 2, unit: '' }; }

/* プロパティの値の関数（ボーンの回転は、動きの大きさにする） */
function valFn(c, p) { var L = kfList(c, p) || [], G = L.length && L[0].q ? graphOf(L) : null; return { G: G, at: function (t) { var v = valueAt(c, p, t); return G ? G(v) : v; }, key: function (k) { return G ? G(k.q) : k.v; } }; }
/** キーフレームの点とハンドルの位置（秒と値）。点の左右のどちらの区間のものかを side で表す（1：出る側、2：入る側） */
function handles(c, p, L, F, j, m) {
  var out = [], Tk = function (k) { return c.start + (k.t - c.in); }, one = function (a, b, side) {
    var q = bzOf(a.e); if (!q) return; var span = b.t - a.t, va = F.key(a), dv = F.key(b) - va, s = endSpeeds(q, span, dv);
    if (side === 1) out.push({ side: 1, j: L.indexOf(a), t: Tk(a) + q[0] * span, v: m === 's' ? s[0] : va + q[1] * dv, kt: Tk(a), kv: m === 's' ? s[0] : va });
    else out.push({ side: 2, j: L.indexOf(a), t: Tk(a) + q[2] * span, v: m === 's' ? s[1] : va + q[3] * dv, kt: Tk(b), kv: m === 's' ? s[1] : va + dv });
  };
  if (L[j + 1]) one(L[j], L[j + 1], 1); if (j > 0) one(L[j - 1], L[j], 2);
  return out;
}
/* 区間の両端の速度。ベジェにできない変わり方（番号のイージングの一部）は、端のごく近くの差から */
function segSp(a, b, F) { var q = bzOf(a.e), sp = b.t - a.t, dv = F.key(b) - F.key(a); if (q) return endSpeeds(q, sp, dv); if (a.e === 'hold') return [0, 0]; var d = 1e-3; return [ease(a.e, d) / d * dv / sp, (1 - ease(a.e, 1 - d)) / d * dv / sp]; }
/* 速度：点の左と右で値が違う（折れ目） */
function speeds(c, L, F, j) { var r = [j > 0 ? segSp(L[j - 1], L[j], F)[1] : null, L[j + 1] ? segSp(L[j], L[j + 1], F)[0] : null]; if (r[0] == null) r[0] = r[1] == null ? 0 : r[1]; if (r[1] == null) r[1] = r[0]; return r; }

/** グラフの HTML。G：{ a 左端の秒, len 見えている秒, oy 一覧の縦のずれ, sw 右の幅（px。0 なら % いっぱい）, h 高さ } */
export function graphHtml(c, rows, g) {
  var m = gfMode(), a = g.a, len = g.len, b = a + len, pct = function (t) { return (t - a) / len * 100; }, hd = '', ar = '', cur = curProp(c), y = 36 - g.oy, props = rows.filter(function (r) { return !r.head; }).map(function (r) { return r.p; }), show = shownProps(c, props), H = Math.max(70, g.h);
  rows.forEach(function (r) {
    if (r.head) { hd += r.html(y); y += r.h; return; }
    var p = r.p, on = p === cur, has = (kfList(c, p) || []).length, vis = show.indexOf(p) >= 0, col = COL[props.indexOf(p) % COL.length];
    hd += '<div class="hd" style="top:' + y + 'px;height:26px;box-sizing:border-box' + (on ? ';background:color-mix(in srgb,var(--ac) 38%,transparent)' : '') + '" role="button" tabindex="0"' + A('kfProp', p) + '>' + (has ? '<button class="gfdot" aria-pressed="' + vis + '" style="--c:' + col + '" aria-label="' + h(KF_LABEL[p]) + 'のグラフを重ねる" title="グラフを重ねて表示"' + A('gfShow', p) + '></button>' : '<span class="gfdot no"></span>') + '<span' + (has ? '' : ' style="opacity:.6"') + '>' + h(KF_LABEL[p]) + '</span></div>'; y += 26;
  });
  var tot = y + g.oy - 36, ca = c.start, cb = cEnd(c), lo = Infinity, hi = -Infinity, N = 600, fr = frameSec(), lines = [];
  show.forEach(function (p) {
    var F = valFn(c, p), L = kfList(c, p), pts = [], i, t, v, T;
    if (m === 'v') for (i = 0; i <= N; i++) { t = Math.max(ca, Math.min(cb, a + len * i / N)); v = F.at(t); pts.push([t, v]); }
    else {
      var d = Math.min(fr / 4, len / N / 2), cuts = L.map(function (k) { return c.start + (k.t - c.in); });
      for (i = 0; i <= N; i++) { t = a + len * i / N; if (t < ca || t > cb) continue; if (cuts.some(function (q) { return Math.abs(q - t) < d * 2; })) continue; v = (F.at(t + d) - F.at(t - d)) / (2 * d); pts.push([t, v]); }
      if (!(+c.kfRep > 0)) L.forEach(function (k, j) { T = cuts[j]; var s = speeds(c, L, F, j); pts.push([T - 1e-5, j ? s[0] : 0], [T + 1e-5, L[j + 1] ? s[1] : 0]); });
      pts.sort(function (x, y) { return x[0] - y[0]; });
    }
    pts.forEach(function (q) { if (q[0] >= a && q[0] <= b) { lo = Math.min(lo, q[1]); hi = Math.max(hi, q[1]); } });
    lines.push({ p: p, F: F, L: L, pts: pts, col: COL[props.indexOf(p) % COL.length] });
  });
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  if (hi - lo < 1e-6) { var md = Math.max(1, Math.abs(hi) * 0.1); lo -= md; hi += md; }
  var R = S.gfR; if (R && R.c === c.id && R.m === m) { lo = R.lo; hi = R.hi; } else { var pd = (hi - lo) * 0.14; lo -= pd; hi += pd; }
  var Y = function (v) { return 36 + (1 - (v - lo) / (hi - lo)) * H; }, st = niceStep(hi - lo, H / 34), unit = dec(cur).unit + (m === 's' ? '／秒' : '');
  for (var gv = Math.ceil(lo / st) * st, n = 0; gv <= hi && n < 60; gv += st, n++) { var gy = Y(gv); ar += '<div class="gfln' + (Math.abs(gv) < st / 1e3 ? ' z' : '') + '" style="top:' + gy.toFixed(1) + 'px"><span>' + (+gv.toFixed(6)) + (n ? '' : ' ' + unit) + '</span></div>'; }
  /* クリップの外は薄い色 */
  if (ca > a) ar += '<div class="gfout" style="left:0;width:' + Math.min(100, pct(ca)) + '%"></div>'; if (cb < b) ar += '<div class="gfout" style="left:' + Math.max(0, pct(cb)) + '%;right:0"></div>';
  lines.forEach(function (q) {
    var on = q.p === cur;
    ar += '<svg class="gfsvg" style="top:36px;height:' + H + 'px" viewBox="0 0 100 ' + H + '" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="' + q.col + '" stroke-width="' + (on ? 2 : 1.3) + '" stroke-opacity="' + (on ? 1 : 0.75) + '" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="' + q.pts.map(function (w) { return pct(w[0]).toFixed(3) + ',' + (Y(w[1]) - 36).toFixed(2); }).join(' ') + '"/></svg>';
  });
  lines.forEach(function (q) {
    var p = q.p, L = q.L, sel = (S.kfSel || []).length && S.kfSelC === c.id;
    L.forEach(function (k, j) {
      var T = c.start + (k.t - c.in), is = kfIsSel(c, p, k.t), nowK = !sel && p === cur && Math.abs(T - S.t.edit) < 0.02, sp = m === 's' ? speeds(c, L, q.F, j) : null, kv = m === 's' ? (sp[0] + sp[1]) / 2 : q.F.key(k);
      if (is || nowK) handles(c, p, L, q.F, j, m).forEach(function (w) {
        ar += '<svg class="gfsvg" style="top:36px;height:' + H + 'px;z-index:5" viewBox="0 0 100 ' + H + '" preserveAspectRatio="none" aria-hidden="true"><line stroke="var(--kfh)" stroke-width="1.5" vector-effect="non-scaling-stroke" x1="' + pct(w.kt) + '" y1="' + (Y(w.kv) - 36) + '" x2="' + pct(w.t) + '" y2="' + (Y(w.v) - 36) + '"/></svg>' +
          '<div class="kfh" data-gfh="' + h(p) + '|' + w.j + '|' + w.side + '" title="ハンドル（ドラッグで曲線を変える、Alt で片方だけ）" style="left:' + pct(w.t) + '%;top:' + Y(w.v).toFixed(1) + 'px"></div>';
      });
      if (m === 's' && Math.abs(sp[0] - sp[1]) > (hi - lo) * 0.01) ar += [sp[0], sp[1]].map(function (v) { return '<div class="gfk half" style="--c:' + q.col + ';left:' + pct(T) + '%;top:' + Y(v).toFixed(1) + 'px"></div>'; }).join('');
      ar += '<div class="gfk' + (is ? ' sel' : '') + (k.e === 'hold' ? ' hold' : '') + '" data-gfk="' + h(p) + '|' + j + '" data-kfd="' + h(p) + '|' + j + '" title="' + h(KF_LABEL[p]) + '　' + tc(T) + '　' + (q.F.G ? '' : +k.v.toFixed(2) + dec(p).unit) + '" style="--c:' + q.col + ';left:' + pct(T) + '%;top:' + Y(kv).toFixed(1) + 'px"></div>';
    });
  });
  if (!lines.length) ar += '<div class="mu" style="position:absolute;left:56px;top:' + (36 + H / 2 - 8) + 'px">' + h(KF_LABEL[cur]) + 'にキーフレームがありません（ダブルクリックで追加）</div>';
  return { hd: hd, ar: '<div class="gfarea" data-gf data-kfarea="' + h(cur) + '" data-lo="' + lo + '" data-hi="' + hi + '" data-gh="' + H + '" style="top:36px;height:' + H + 'px"></div>' + ar, tot: tot };
}

/* ---------- 操作 ---------- */
function tip(x, y, s) { var e = document.getElementById('gftip'); if (s == null) { if (e) e.remove(); return; } if (!e) { e = document.createElement('div'); e.id = 'gftip'; e.className = 'gftip'; document.body.appendChild(e); } e.textContent = s; e.style.left = x + 14 + 'px'; e.style.top = y - 26 + 'px'; }
var RQ = 0;
function repaint(c) { if (RQ) return; RQ = requestAnimationFrame(function () { RQ = 0; var el = document.querySelector('[data-fxtl]'); if (el) el.outerHTML = kfTimeline(c); redrawProg(); }); }
function ctx(ar) {
  var tl = ar.closest('[data-fxtl]'), g = ar.querySelector('[data-gf]'), r = ar.getBoundingClientRect(), gr = g.getBoundingClientRect(), a = +tl.dataset.s, b = +tl.dataset.e, lo = +g.dataset.lo, hi = +g.dataset.hi;
  return { a: a, b: b, lo: lo, hi: hi, r: r, gr: gr, t: function (x) { return a + (b - a) * (x - r.left) / r.width; }, v: function (y) { return hi - (hi - lo) * (y - gr.top) / gr.height; } };
}
function follow(mv, up) { var u = function (e) { removeEventListener('pointermove', mv); removeEventListener('pointerup', u); removeEventListener('pointercancel', u); noSel(false); tip(); up(e); }; noSel(true); addEventListener('pointermove', mv); addEventListener('pointerup', u); addEventListener('pointercancel', u); }
function freeze(c, X) { var was = S.gfR; S.gfR = { c: c.id, m: gfMode(), lo: X.lo, hi: X.hi }; return function () { S.gfR = was; }; }

function dragHandle(c, el, e, X) {
  var q = el.dataset.gfh.split('|'), side = +q.pop(), j = +q.pop(), p = q.join('|'), L = kfList(c, p), ka = L[j], kb = L[j + 1]; if (!ka || !kb) return;
  var F = valFn(c, p), m = gfMode(), span = kb.t - ka.t, va = F.key(ka), dv = F.key(kb) - va, T0 = c.start + (ka.t - c.in), bz = bzOf(ka.e), thaw = freeze(c, X);
  /* 点の反対側の区間：傾きがそろっていれば、いっしょに動かす */
  var nb = side === 1 ? [L[j - 1], ka] : [kb, L[j + 2]], nq = nb[0] && nb[1] ? bzOf(nb[0].e) : null, nspan = nq ? nb[1].t - nb[0].t : 0, ndv = nq ? F.key(nb[1]) - F.key(nb[0]) : 0;
  var s0 = endSpeeds(bz, span, dv), ns = nq ? endSpeeds(nq, nspan, ndv) : null, link = ns && Math.abs(ndv) > 1e-9 && Math.abs(dv) > 1e-9 && isSmooth(s0[side - 1], ns[side === 1 ? 1 : 0]), ne0 = nb[0] && nb[0].e, moved = false;
  follow(function (ev) {
    if (!moved) { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 2) return; moved = true; mark(); speedKfPrep(c, p); }
    var u = Math.max(0, Math.min(1, (X.t(ev.clientX) - T0) / span)), v = X.v(ev.clientY), inf = side === 1 ? u : 1 - u, n;
    if (ev.shiftKey) v = m === 's' ? 0 : side === 1 ? va : va + dv; /* Shift：水平（ゆっくり） */
    if (m === 's') n = setSpeed(bz, side, inf, v, span, dv);
    else { var w = Math.abs(dv) < 1e-9 ? (side === 1 ? 0 : 1) : Math.max(-2, Math.min(3, (v - va) / dv)); n = side === 1 ? [u, w, bz[2], bz[3]] : [bz[0], bz[1], u, w]; }
    bz = n; ka.e = bzEase(n[0], n[1], n[2], n[3]);
    var s = endSpeeds(n, span, dv)[side - 1];
    if (link && !ev.altKey) { var o = side === 1 ? 2 : 1, z = setSpeed(nq, o, o === 1 ? nq[0] : 1 - nq[2], s, nspan, ndv); nb[0].e = bzEase(z[0], z[1], z[2], z[3]); } else if (nb[0]) { if (ne0 == null) delete nb[0].e; else nb[0].e = ne0; }
    tip(ev.clientX, ev.clientY, '影響 ' + Math.round(inf * 100) + '%　速度 ' + (+s.toFixed(1)) + dec(p).unit + '／秒'); repaint(c);
  }, function () { thaw(); if (moved) changed(); });
}
function dragKey(c, el, e, X) {
  var q = el.dataset.gfk.split('|'), j = +q.pop(), p = q.join('|'), L = kfList(c, p), k = L && L[j]; if (!k) return;
  var add = e.shiftKey || e.ctrlKey || e.metaKey, was = kfIsSel(c, p, k.t), fr = frameSec(), T0 = c.start + (k.t - c.in), moved = false, thaw = null, m = gfMode(), refs = null, minT = 0, off = 0;
  S.kfProp = p; if (!was) kfSelect(c, [[p, k.t]], add);
  follow(function (ev) {
    var dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
    if (!moved) {
      if (Math.hypot(dx, dy) < 3) return; moved = true; mark(); thaw = freeze(c, X); refs = kfRefs(c); refs.forEach(function (r) { speedKfPrep(c, r.p); r.v0 = r.k.v; }); minT = Math.min.apply(null, refs.map(function (r) { return r.t0; }));
    }
    if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    /* 時刻はフレームにそろえ、再生ヘッドの近くでは再生ヘッドに合わせる */
    var T = X.t(e.clientX + dx) - X.t(e.clientX) + T0, nearP = Math.abs(T - S.t.edit) / (X.b - X.a) * X.r.width < 6; T = nearP && dx ? S.t.edit : Math.round(T / fr) * fr; var dt = dx ? Math.max(-minT, T - T0) : 0, dv = m === 's' ? 0 : X.v(e.clientY + dy) - X.v(e.clientY);
    refs.forEach(function (r) {
      r.k.t = +(r.t0 + dt).toFixed(4); if (r.k.q || m === 's') return; var d = dec(r.p), v = Math.max(d.min, Math.min(d.max, r.v0 + (dy ? dv : 0))); r.k.v = +v.toFixed(Math.max(1, d.dec));
    });
    S.kfSel = refs.map(function (r) { return [r.p, r.k.t]; }); refs.forEach(function (r) { r.L.sort(function (a, b) { return a.t - b.t; }); });
    tip(ev.clientX, ev.clientY, tc(c.start + (k.t - c.in)) + (k.q ? '' : '　' + k.v + dec(p).unit)); repaint(c);
  }, function () {
    if (!moved) { if (was && add) kfSelect(c, [[p, k.t]], true); else if (was && !add) kfSelect(c, [[p, k.t]], false); setProg(T0); draw(); return; }
    thaw(); var by = {}; refs.forEach(function (r) { (by[r.p] = by[r.p] || []).push(r.k); }); Object.keys(by).forEach(function (x) { c.kf[x] = mergeMoved(c.kf[x], by[x]); }); changed();
  });
}
var LAST = 0;
function onDown(e) {
  if (S.page !== 'fx' || !gfMode() || e.button !== 0 || !e.target.closest) return;
  var ar = e.target.closest('[data-fxar]'), c = ar && ar.querySelector('[data-gf]') && fxClip(); if (!c) return;
  var hk = e.target.closest('[data-gfh]'), kk = e.target.closest('[data-gfk]'), bg = e.target.closest('[data-gf]'), X = ctx(ar);
  if (!hk && !kk && !bg) return; /* 再生ヘッドなどは今までどおり */
  if ((hk || kk) && locked(c)) return;
  if (hk) { e.preventDefault(); e.stopImmediatePropagation(); S.fxFoc = 'kf'; return dragHandle(c, hk, e, X); }
  if (kk) { e.preventDefault(); e.stopImmediatePropagation(); S.fxFoc = 'kf'; return dragKey(c, kk, e, X); }
  /* 続けて 2 回：キーフレームを足す（値は、今の曲線の上の値） */
  var now = Date.now(); if (now - LAST < 400) { LAST = 0; var p = curProp(c); if (isGroup(p) || locked(c)) return; e.preventDefault(); e.stopImmediatePropagation(); var fr = frameSec(), T = Math.round(X.t(e.clientX) / fr) * fr; if (T < c.start - 1e-6 || T > cEnd(c)) return; mark(); speedKfPrep(c, p); setKf(c, p, T, valueAt(c, p, T)); S.kfSel = [[p, +(c.in + (T - c.start)).toFixed(4)]]; S.kfSelC = c.id; setProg(T); changed(); return; }
  LAST = now;
}
function onWheel(e) {
  if (S.page !== 'fx' || !gfMode() || !e.altKey || !e.target.closest) return; var ar = e.target.closest('[data-fxar]'), c = ar && ar.querySelector('[data-gf]') && fxClip(); if (!c) return;
  e.preventDefault(); e.stopImmediatePropagation(); var X = ctx(ar), v = X.v(e.clientY), f = Math.exp(Math.max(-60, Math.min(60, e.deltaY || e.deltaX)) / 200);
  S.gfR = { c: c.id, m: gfMode(), lo: v - (v - X.lo) * f, hi: v + (X.hi - v) * f }; repaint(c);
}
export var GF_ACT = {
  gfMode: function (v) { gfSet(gfMode() === v ? '' : v); },
  gfFit: function () { S.gfR = null; draw(); },
  gfShow: function (p) { var c = fxClip(); S.gfOn = S.gfOn || {}; if (c && p === curProp(c)) { S.gfOn[p] = 1; } else S.gfOn[p] = S.gfOn[p] ? 0 : 1; S.gfR = null; draw(); },
};
export function init() {
  try { S.gf = localStorage.getItem('matsuko.graph') || ''; } catch (e) {}
  document.addEventListener('pointerdown', onDown, true); document.addEventListener('wheel', onWheel, { passive: false, capture: true });
}
