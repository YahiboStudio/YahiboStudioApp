// @ts-nocheck
/* ================================================================
   パスマスクの操作（エフェクトページのプレビューと、エフェクトコントロールの欄）
   - ペン：クリックで角の点、ドラッグで曲線の点。最初の点をクリック（または Enter・ダブルクリック）で閉じる。Backspace で 1 つ戻す、Esc でやめる。Shift で 45 度ごと
   - 点：ドラッグで移動（Shift で縦か横だけ）、Shift＋クリックで選択に追加、Alt＋クリックで角 ⇔ 滑らか、Alt＋ドラッグで手を引き出す、Delete で削除、矢印キーで 1 px ずつ（Shift で 10 px）
   - 手：ドラッグで曲がり方（反対側の手も向きを合わせる。Alt で片側だけ）
   - 線：クリックですべての点を選択、ドラッグでマスク全体を移動、ダブルクリック・Ctrl＋クリックで点を追加
   - 変形：四角のつまみで拡大・縮小（Shift で縦横比を保つ、Alt で中心から）、角の外側で回転（Shift で 15 度ごと）
   形は setPath で入れる：キーフレームがあれば、その時刻のキーフレームになる。点の数を変えるときは editAll で、すべてのキーフレームに同じ変更をする
   ================================================================ */
import { C, M, P as P0, uid } from './project';
import { S } from './state';
import { changed, mark, saveP } from './store';
import { draw } from './render';
import { toast } from './menus';
import { A, h, tc } from './util';
import { TRI } from './util';
import { ACT } from './actions';
import { HOST } from './desktop';
import { ps, seqWH } from './projectSettings';
import { fpsNum } from './exporter';
import { aiHas } from './aiParts';
import { redrawProg } from './engine';
import { addInstance, baseOf, dv, fxOrder, moveLast, paramsOf, unitOn } from './deco';
import { fxStash, fxDrop } from '../core/fxToggle';
import { fxEval } from './fxkf';
import { fromCanvas, isVideoClip, srcDims, toCanvas, TRK } from './tracking';
import { colorRow, numRow } from './pages/edit';
import { clearKf, delKf, hasKf, kfIndex, setKf, srcTime, valueAt } from '../core/keyframes';
import { clipAt, mediaAt, timeOfMedia } from '../core/speed';
import { MASK_MODES, MAX_PTS, aligned, bounds, clean, corner, ellipsePath, inside, isCorner, isPath, mapPath, nearest, padTo, ptCount, rectPath, removePts, setHandle, smooth, splitAt, thinPaths, trackPath } from '../core/maskPath';
import { tracePath } from './maskDraw';
import { fval, fxnOn } from './fxNew';
import { MOVE_PATH, paSim, pathFlat } from './fxMotion';
import { applyS } from '../core/link2';
import { canPath, isShape, presetPath, SHAPES, sv, toPath } from './shapes';
import { textSub } from './textPath';
import { matchPts } from '../core/pathOps';

/* ---------- マスクのほかに、同じ操作で編集するパス（FX3） ----------
   '@sp' 図形の自由な形、'@mp' パスに沿って移動、'@tp' パスに沿う文字。どれも開いたパスにできる。
   p：形の値の鍵、o：1 なら開いたパスの鍵（inv は、1 なら閉じたパス）、u：エフェクトの鍵 */
var FP = { '@sp': { p: 'spP', o: 'spO', n: '図形のパス' }, '@mp': { p: 'zmpP', o: 'zmpO', inv: 1, u: 'zmp', n: '移動パス' }, '@tp': { p: 'ztpP', o: 'ztpC', inv: 1, u: 'ztp', n: '文字のパス' } };
function extraKeys(c) { var L = []; if (isShape(c) && sv(c, 'spK') === 'path') L.push('@sp'); if (fxnOn(c, 'zmp')) L.push('@mp'); if (c.type === 'title' && !isShape(c) && fxnOn(c, 'ztp') && fval(c, 'ztpT') === 'pen') L.push('@tp'); return L; }
function getP(c, key) { var f = FP[key]; if (!f) { var p = paramsOf(c, key); return p && p.pmP; } return c[f.p] || (key === '@mp' ? MOVE_PATH : null); }
function putP(c, key, P) { var f = FP[key]; if (f) c[f.p] = P; else paramsOf(c, key).pmP = P; }
function openOf(c, key) { var f = FP[key]; return !!f && (f.inv ? !+c[f.o] : !!+c[f.o]); }
function setOpen(c, key, on) { var f = FP[key]; if (!f) return; if (f.inv ? !on : on) c[f.o] = 1; else delete c[f.o]; }

var COLS = ['#ffd23f', '#4fc3f7', '#ff7eb6', '#7ed957', '#ff9f43', '#b388ff', '#2fe0c4', '#ff6b6b'];
/** クリップのパスマスク（掛ける順に）：[{ key, id, n 番号, p 値 }] */
export function pmList(c) {
  if (!c || !(c.type === 'media' || c.type === 'title')) return [];
  return fxOrder(c).filter(function (k) { return baseOf(k) === 'pm' && unitOn(c, k); }).map(function (k) { return { key: k, id: k === 'pm' ? c.id : c.id + '::' + k, n: +k.split('~')[1] || 1, p: paramsOf(c, k) }; });
}
/** 編集できるパスのすべて（マスクと、図形・移動・文字のパス） */
export function pathList(c) { return pmList(c).concat(!c ? [] : extraKeys(c).map(function (k, i) { return { key: k, id: c.id + '::' + k, n: 1, p: { pmC: k === '@mp' ? '#4fc3f7' : '#ffd23f' } }; })); }
function keyOfId(id) { return String(id).split('::')[1] || 'pm'; }
function clipOfId(id) { return C(String(id).split('::')[0]); }
function kfk(key) { return FP[key] ? FP[key].p : key === 'pm' ? 'pmP' : key + '/pmP'; }
/** キーフレームの鍵が、マスクの形か */
export function isPmKey(k) { return /(^|\/)pmP$|^(spP|zmpP|ztpP)$/.test(String(k)); }
function keyOfKf(k) { var s = Object.keys(FP).filter(function (q) { return FP[q].p === k; })[0]; return s || (k.indexOf('/') > 0 ? k.split('/')[0] : 'pm'); }
function pathAt(c, key, t) { var P = getP(fxEval(c, t), key); return isPath(P) ? P : null; }
function setPath(c, key, P) { P = clean(P); var k = kfk(key); if (hasKf(c, k)) setKf(c, k, S.t.edit, P); else putP(c, key, P); }
/* 点の数が変わる変更：今の形にも、すべてのキーフレームの形にも */
function editAll(c, key, fn) {
  var p = getP(c, key), k = kfk(key); if (isPath(p)) putP(c, key, clean(fn(p)));
  if (hasKf(c, k)) c.kf[k] = c.kf[k].map(function (q) { return Object.assign({}, q, { q: clean(fn(q.q)) }); });
}
/** キーフレームを置く・消す（エフェクトコントロールの ◇・キーフレーム欄） */
export function pmKfTog(c, k) {
  var key = keyOfKf(k), p = getP(c, key); if (!isPath(p) && !hasKf(c, k)) return;
  if (kfIndex(c, k, srcTime(c, S.t.edit)) < 0) { setKf(c, k, S.t.edit, pathAt(c, key, S.t.edit) || p); return; }
  if (c.kf[k].length === 1) { putP(c, key, c.kf[k][0].q.slice()); delete c.kf[k]; if (!Object.keys(c.kf).length) delete c.kf; } else delKf(c, k, S.t.edit);
}
export function pmKfClear(c, k) { var key = keyOfKf(k), P = pathAt(c, key, S.t.edit); clearKf(c, k); if (P) putP(c, key, clean(P)); }

/* ---------- 作る ---------- */
/** マスクを足す（パスの座標は %）。id があれば、そのマスクの形を入れ替える */
function addMask(c, P, id, open, fresh) {
  if (!fresh) mark(); var key;
  if (id) {
    key = keyOfId(id); if (!FP[key] && !paramsOf(c, key)) return; if (FP[key]) { setOpen(c, key, !!open); if (key === '@sp' && open && !(+sv(c, 'spSW') > 0)) { c.spSW = 8; c.spStroke = sv(c, 'spFill'); c.spFillOn = 0; c.spCap = 'round'; c.spJn = 'round'; } }
    /* 形にキーフレームがあれば、点の数をそろえてから、この時刻の形だけを入れ替える */
    if (hasKf(c, kfk(key))) { var n = Math.max(ptCount(P), ptCount(c.kf[kfk(key)][0].q)); editAll(c, key, function (q) { return padTo(q, n, open); }); P = padTo(P, n, open); }
    setPath(c, key, P);
  } else {
    var used = pmList(c), init = { pmS: 1, pmP: clean(P), pmM: 'add' };
    if (used.length || fxStash(c, 'pm')) key = addInstance(c, 'pm', init); else { key = 'pm'; Object.assign(c, init); delete c.pmInv; if (c.kf) ['pmP', 'pmF', 'pmFa', 'pmE', 'pmO'].forEach(function (k) { delete c.kf[k]; }); }
    paramsOf(c, key).pmC = COLS[((+key.split('~')[1] || 1) - 1) % COLS.length];
    /* 前のマスクのすぐ下に並べる（離れていると、別々に掛かって重ね方が効かないため） */
    var o = fxOrder(c).filter(function (u) { return u !== key; }), last = used.length ? o.indexOf(used[used.length - 1].key) : -1;
    if (last >= 0) { o.splice(last + 1, 0, key); c.fxOrder = o; } else moveLast(c, key);
    S.open[key === 'pm' ? 'pm' : 'fx_' + key] = 1;
  }
  S.pmA = key === 'pm' ? c.id : c.id + '::' + key; S.pmPts = []; S.pmBox = 0; S.pmAdd = 0; changed();
}
/** エフェクトの一覧・ボタンから：pen はプレビューで描き始める、rect・ellipse は真ん中に置く */
export function pmNew(c, kind) {
  if (!c || !(c.type === 'media' || c.type === 'title' && c.st !== 'credit')) return;
  if (kind === 'pen') return penStart(c, null);
  var W = 1, d = c.type === 'title' ? seqWH() : srcDims(c), r = d[0] / d[1]; void W;
  addMask(c, kind === 'rect' ? rectPath(-25, -25, 25, 25) : ellipsePath(r > 1 ? -35 / r : -35, r > 1 ? -35 : -35 * r, r > 1 ? 35 / r : 35, r > 1 ? 35 : 35 * r), null);
}
function penStart(c, id) {
  if (S.page !== 'fx') { ACT.page && ACT.page('fx'); } S.selDraw = null; S.pmDraw = { cid: c.id, id: id, key: id ? keyOfId(id) : 'pm', P: [], tool: 'pen', canOpen: !!(id && FP[keyOfId(id)]) }; S.pmPts = []; S.pmBox = 0;
  toast(S.pmDraw.canOpen ? 'クリックで角、ドラッグで曲線の点を置きます。Enter かダブルクリックで終了、最初の点をクリックすると閉じます（Esc でやめる）' : 'クリックで角、ドラッグで曲線の点を置きます。最初の点をクリックすると閉じます（Esc でやめる）'); draw();
}
/* やめる。ペンで新しい図形を描き始めたときは、仮に置いた図形も消す */
function penCancel() { var D = S.pmDraw; S.pmDraw = null; if (D && D.fresh) { P0.clips = P0.clips.filter(function (x) { return x.id !== D.cid; }); S.sel = []; return changed(); } draw(); }
function penFinish(closed) { var D = S.pmDraw, c = D && C(D.cid), open = !!(D && D.canOpen && !closed); if (D && D.fresh && (!isPath(D.P) || !open && ptCount(D.P) < 3 && D.P.every(function (v, i) { return i % 6 < 2 || !v; }))) { toast('点を ' + (open ? 2 : 3) + ' つ以上置いてください'); return penCancel(); } S.pmDraw = null; if (c && open && isPath(D.P)) { return addMask(c, D.P, D.id, true, D.fresh); } if (!c || !isPath(D.P) || ptCount(D.P) < 3 && D.P.every(function (v, i) { return i % 6 < 2 || !v; })) { if (D && D.P.length) toast('点を 3 つ以上置いてください'); draw(); return; } addMask(c, D.P, D.id, false, D.fresh); }

/* ---------- 描く（tracking.ts の drawOverlay から） ---------- */
function unitOfPx(c, t, W, H, key) {
  /* 移動パス：クリップの位置（キーフレームがあれば、いまの値）を中心にした、画面に対する % */
  if (key === '@mp') { var ps = paSim(c, t), po = applyS(ps, valueAt(c, 'x', t) * W / H, valueAt(c, 'y', t)); return { o: [W / 2 + po[0] / 100 * H, H / 2 + po[1] / 100 * H], ax: W / 100 * ps[2], ay: H / 100 * ps[2], r: ps[3] * Math.PI / 180 }; }
  var q = toCanvas(c, t, 0.5, 0.5, W, H); return { o: q, ax: Math.max(1e-6, q[2] / 100), ay: Math.max(1e-6, q[3] / 100), r: valueAt(pathFlat(c, t), 'rot', t) * Math.PI / 180 }; }
function toPx(g, x, y) { var X = x * g.ax, Y = y * g.ay, a = Math.cos(g.r), b = Math.sin(g.r); return [g.o[0] + X * a - Y * b, g.o[1] + X * b + Y * a]; }
function activeOf(c) { var L = pathList(c); return L.filter(function (q) { return q.id === S.pmA; })[0] || null; }
var HS = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
export function drawMasks(x, c, W, H, t) {
  if (S.page !== 'fx') return; var L = pathList(c), D = S.pmDraw && S.pmDraw.cid === c.id ? S.pmDraw : null; if (!L.length && !D) return;
  var g = unitOfPx(c, t, W, H, D ? D.key : 'pm'), lw = Math.max(1.5, W / 640), hs = Math.max(6, W / 130);
  x.save(); x.lineJoin = 'round';
  var line = function (P, col, al, op) { x.save(); x.translate(g.o[0], g.o[1]); x.rotate(g.r); tracePath(x, P, 0, 0, g.ax, g.ay, op); x.globalAlpha = al; x.lineWidth = lw * 2.6; x.strokeStyle = 'rgba(0,0,0,.45)'; x.stroke(); x.lineWidth = lw; x.strokeStyle = col; x.stroke(); x.restore(); };
  var box = function (p, s, on, col) { x.fillStyle = on ? col : '#fff'; x.strokeStyle = on ? '#fff' : col; x.lineWidth = lw; x.fillRect(p[0] - s / 2, p[1] - s / 2, s, s); x.strokeRect(p[0] - s / 2, p[1] - s / 2, s, s); };
  var dot = function (a, b, col) { x.strokeStyle = col; x.lineWidth = lw; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.beginPath(); x.arc(b[0], b[1], hs * 0.38, 0, 7); x.fillStyle = col; x.fill(); };
  L.forEach(function (q) {
    var P = livePath(c, q, t) || pathAt(c, q.key, t); if (!P) return; var act = q.id === S.pmA, col = dv(q.p, 'pmC') || COLS[0], lock = !!+dv(q.p, 'pmL'), op = openOf(c, q.key); g = unitOfPx(c, t, W, H, q.key); if (D && D.id === q.id) return;
    line(P, col, act || !L.some(function (z) { return z.id === S.pmA; }) ? 1 : 0.55, op); if (!act || D || lock) return;
    if (S.pmBox) { var b = bounds(P, op), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; line(rectPath(b[0], b[1], b[2], b[3]), '#fff', 0.8); HS.forEach(function (k) { box(toPx(g, cx + k[0] * (b[2] - b[0]) / 2, cy + k[1] * (b[3] - b[1]) / 2), hs, false, col); }); return; }
    var sel = S.pmPts || [];
    for (var i = 0; i < ptCount(P); i++) { var a = i * 6, pt = toPx(g, P[a], P[a + 1]), on = sel.indexOf(i) >= 0;
      if (on && sel.length <= 12) [2, 4].forEach(function (s) { if (P[a + s] || P[a + s + 1]) dot(pt, toPx(g, P[a] + P[a + s], P[a + 1] + P[a + s + 1]), col); });
      box(pt, hs, on, col); }
  });
  if (D) {
    g = unitOfPx(c, t, W, H, D.key); var P = D.P, n = ptCount(P), col = COLS[0];
    if (n) {
      x.save(); x.translate(g.o[0], g.o[1]); x.rotate(g.r); x.beginPath(); x.moveTo(P[0] * g.ax, P[1] * g.ay);
      var to = function (a, q) { x.bezierCurveTo((P[a] + P[a + 4]) * g.ax, (P[a + 1] + P[a + 5]) * g.ay, (q[0] + q[2]) * g.ax, (q[1] + q[3]) * g.ay, q[0] * g.ax, q[1] * g.ay); };
      for (var j = 1; j < n; j++) to((j - 1) * 6, P.slice(j * 6, j * 6 + 4));
      if (D.hov && !D.drag) to((n - 1) * 6, D.near ? P.slice(0, 4) : [D.hov[0], D.hov[1], 0, 0]);
      x.lineWidth = lw * 2.6; x.strokeStyle = 'rgba(0,0,0,.45)'; x.stroke(); x.lineWidth = lw; x.strokeStyle = col; x.stroke(); x.restore();
      for (j = 0; j < n; j++) { var a2 = j * 6, p2 = toPx(g, P[a2], P[a2 + 1]); if (j === n - 1) [2, 4].forEach(function (s) { if (P[a2 + s] || P[a2 + s + 1]) dot(p2, toPx(g, P[a2] + P[a2 + s], P[a2 + 1] + P[a2 + s + 1]), col); }); box(p2, j || !D.near ? hs : hs * 1.6, j === n - 1, col); }
    }
  }
  x.restore();
}

/* ---------- ポインター ---------- */
function ovOf() { return document.querySelector('canvas[data-trov]'); }
function ctx(e) {
  var ov = ovOf(); if (S.page !== 'fx' || !ov || S.trSel || S.pDraw || S.selDraw || S.selPick) return null; var c = C(ov.dataset.trov); if (!c) return null;
  var r = ov.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { if (!S.pmDraw) return null; var mon = ov.parentElement.getBoundingClientRect(); if (e.clientX < mon.left || e.clientX > mon.right || e.clientY < mon.top || e.clientY > mon.bottom) return null; }
  /* ダブルクリックは、1 回目で画面を描き直すと相手が画面全体になるので、その位置にあるものを見る */
  var el = e.type === 'dblclick' ? document.elementFromPoint(e.clientX, e.clientY) : e.target; if (!el || !el.closest || !el.closest('.mon') || el.closest('button,[data-vsplit]')) return null;
  var W = ov.width, H = ov.height, k = W / Math.max(1, r.width), t = S.t.edit, ak = S.pmDraw ? S.pmDraw.key : (activeOf(c) || { key: 'pm' }).key;
  var G = function (key) { return unitOfPx(c, t, W, H, key); }, uv = function (ev, key) { var X = (ev.clientX - r.left) * k, Y = (ev.clientY - r.top) * k; if (key === '@mp') { var g = G(key); return [(X - g.o[0]) / g.ax, (Y - g.o[1]) / g.ay]; } var q = fromCanvas(c, t, X, Y, W, H); return [(q[0] - 0.5) * 100, (q[1] - 0.5) * 100]; };
  return { c: c, W: W, H: H, t: t, g: G(ak), G: G, uvk: uv, px: function (ev) { return [(ev.clientX - r.left) * k, (ev.clientY - r.top) * k]; }, uv: function (ev) { return uv(ev, ak); }, near: (e.pointerType === 'touch' ? 20 : 9) * k };
}
function stop(e) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
/* 45 度ごとに向きをそろえる（見た目の角度で） */
function snap45(dx, dy, g) { var X = dx * g.ax, Y = dy * g.ay, l = Math.hypot(X, Y), a = Math.round(Math.atan2(Y, X) / (Math.PI / 4)) * Math.PI / 4; return [Math.cos(a) * l / g.ax, Math.sin(a) * l / g.ay]; }
function dragOn(mv, done) {
  var up = function (e) { removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true); done && done(e); };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
}
function penDown(e, q) {
  var D = S.pmDraw, n = ptCount(D.P), u = q.uv(e), g = q.g; stop(e);
  var f = n && toPx(g, D.P[0], D.P[1]), p = q.px(e), close = n >= 2 && Math.hypot(p[0] - f[0], p[1] - f[1]) < q.near * 1.3;
  if (!close && n >= MAX_PTS) return toast('点は ' + MAX_PTS + ' 個までです');
  if (e.shiftKey && n && !close) { var s = snap45(u[0] - D.P[n * 6 - 6], u[1] - D.P[n * 6 - 5], g); u = [D.P[n * 6 - 6] + s[0], D.P[n * 6 - 5] + s[1]]; }
  var i = close ? 0 : n; if (!close) D.P = D.P.concat([u[0], u[1], 0, 0, 0, 0]); D.drag = 1; D.hov = u; redrawProg();
  dragOn(function (ev) {
    var v = q.uv(ev), p1 = q.px(ev); if (Math.hypot(p1[0] - p[0], p1[1] - p[1]) < 4) return; var hx = v[0] - D.P[i * 6], hy = v[1] - D.P[i * 6 + 1]; if (ev.shiftKey) { var z = snap45(hx, hy, g); hx = z[0]; hy = z[1]; }
    var P = D.P.slice(), a = i * 6; if (!(close && ev.altKey)) { P[a + 4] = hx; P[a + 5] = hy; } if (!ev.altKey || close) { P[a + 2] = -hx; P[a + 3] = -hy; } D.P = P; redrawProg();
  }, function () { D.drag = 0; if (S.pmDraw !== D) return; if (close) penFinish(true); else redrawProg(); });
}
/* 押した位置で当たるもの：手 → 点 → 線 の順。選んでいるマスクを先に見る */
function hit(q, e) {
  var L = pathList(q.c).filter(function (z) { return !+dv(z.p, 'pmL'); }), act = activeOf(q.c), p = q.px(e), u = q.uv(e), g = q.g, i, d = function (x, y) { var z = toPx(g, x, y); return Math.hypot(z[0] - p[0], z[1] - p[1]); };
  if (act && !L.some(function (z) { return z.id === act.id; })) act = null;
  if (act) {
    var P = pathAt(q.c, act.key, q.t); if (!P) return null;
    if (S.pmBox) {
      var b = bounds(P, openOf(q.c, act.key)), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, w = (b[2] - b[0]) / 2, hh = (b[3] - b[1]) / 2;
      for (i = 0; i < 8; i++) if (d(cx + HS[i][0] * w, cy + HS[i][1] * hh) < q.near) return { q: act, P: P, what: 'scale', hd: HS[i], b: b };
      if (u[0] >= b[0] && u[0] <= b[2] && u[1] >= b[1] && u[1] <= b[3]) return { q: act, P: P, what: 'move' };
      for (i = 0; i < 8; i += 2) if (d(cx + HS[i][0] * w, cy + HS[i][1] * hh) < q.near * 3.5) return { q: act, P: P, what: 'rot', b: b };
    } else {
      var sel = S.pmPts || [], best = null, bd = q.near;
      if (sel.length <= 12) sel.forEach(function (n) { [2, 4].forEach(function (s) { var a = n * 6; if (P[a + s] == null || !P[a + s] && !P[a + s + 1]) return; var dd = d(P[a] + P[a + s], P[a + 1] + P[a + s + 1]); if (dd < bd) { bd = dd; best = { q: act, P: P, what: 'hand', i: n, side: s }; } }); });
      if (best) return best;
      for (i = 0; i < ptCount(P); i++) { var d1 = d(P[i * 6], P[i * 6 + 1]); if (d1 < bd) { bd = d1; best = { q: act, P: P, what: 'pt', i: i }; } } if (best) return best;
    }
  }
  var E = (act ? [act] : []).concat(L.slice().reverse().filter(function (z) { return !act || z.id !== act.id; }));
  for (i = 0; i < E.length; i++) { var P2 = pathAt(q.c, E[i].key, q.t); if (!P2) continue; var g2 = q.G(E[i].key), u2 = q.uvk(e, E[i].key), n2 = nearest(P2, u2[0], u2[1], g2.ax, g2.ay, openOf(q.c, E[i].key)); if (n2.d < q.near * 0.8) return { q: E[i], P: P2, what: 'edge', i: n2.i, t: n2.t }; }
  return null;
}
function addPt(c, key, i, t) { var P = pathAt(c, key, S.t.edit); if (!P || ptCount(P) >= MAX_PTS) return toast('点は ' + MAX_PTS + ' 個までです'); mark(); editAll(c, key, function (q) { return splitAt(q, i, t); }); S.pmPts = [i + 1]; changed(); }
/* 続けて 2 回押したか。1 回目で画面を描き直すので、ブラウザの dblclick は届かないことがある */
var LASTP = { t: 0, x: 0, y: 0 };
function onDown(e) {
  if (e.button !== 0) return; var q = ctx(e); if (!q) return; if (S.pmDraw) { if (S.pmDraw.cid === q.c.id) penDown(e, q); return; } if (!pathList(q.c).length) return;
  var now = Date.now(), dbl = now - LASTP.t < 400 && Math.hypot(e.clientX - LASTP.x, e.clientY - LASTP.y) < 6; LASTP = { t: dbl ? 0 : now, x: e.clientX, y: e.clientY };
  var z = hit(q, e), c = q.c, g = q.g;
  /* 選んでいるマスクの中を続けて 2 回：変形のつまみ */
  if (dbl && !z && !S.pmBox) { var a0 = activeOf(c), Pa = a0 && !+dv(a0.p, 'pmL') && pathAt(c, a0.key, q.t), ui = q.uv(e); if (Pa && !openOf(c, a0.key) && inside(Pa, ui[0], ui[1])) { stop(e); S.pmBox = 1; S.pmPts = []; return draw(); } }
  if (!z) { if (S.pmA && activeOf(c) && ((S.pmPts || []).length || S.pmBox)) { S.pmPts = []; if (S.pmBox) { S.pmBox = 0; draw(); } redrawProg(); stop(e); } return; }
  stop(e); var key = z.q.key, sel = S.pmPts || [], op = openOf(c, key); g = q.G(key); q.uv = function (ev) { return q.uvk(ev, key); }; var u0 = q.uv(e), p0 = q.px(e), P0 = z.P, moved = false, was = S.pmA; S.pmA = z.q.id;
  if (was !== S.pmA) { S.pmBox = 0; var sc = document.querySelector('[data-fxu="' + key + '"]'); if (sc) sc.scrollIntoView({ block: 'nearest' }); }
  if (z.what === 'edge') { if (e.ctrlKey || e.metaKey || S.pmAdd) { redrawProg(); return addPt(c, key, z.i, z.t); } S.pmPts = sel = P0.filter(function (_, i) { return i % 6 === 0; }).map(function (_, i) { return i; }); redrawProg(); }
  var late = false;
  if (z.what === 'pt') {
    if (e.shiftKey) { S.pmPts = sel.indexOf(z.i) >= 0 ? sel.filter(function (i) { return i !== z.i; }) : sel.concat(z.i); } else if (sel.indexOf(z.i) < 0) S.pmPts = [z.i]; else late = true;
    sel = S.pmPts; redrawProg();
  }
  var pair = z.what === 'hand' && aligned(P0, z.i, g.ax, g.ay), alt0 = e.altKey;
  dragOn(function (ev) {
    var p = q.px(ev); if (!moved) { if (Math.hypot(p[0] - p0[0], p[1] - p0[1]) < 3) return; moved = true; mark(); }
    var u = q.uv(ev), dx = u[0] - u0[0], dy = u[1] - u0[1], P = P0;
    if (z.what === 'hand') { var hx = u[0] - P0[z.i * 6], hy = u[1] - P0[z.i * 6 + 1]; if (ev.shiftKey) { var s = snap45(hx, hy, g); hx = s[0]; hy = s[1]; } P = setHandle(P0, z.i, z.side, hx, hy, pair && !ev.altKey, g.ax, g.ay); }
    else if (z.what === 'pt' && alt0) { P = setHandle(P0, z.i, 4, u[0] - P0[z.i * 6], u[1] - P0[z.i * 6 + 1], false); P = setHandle(P, z.i, 2, -(u[0] - P0[z.i * 6]), -(u[1] - P0[z.i * 6 + 1]), false); }
    else if (z.what === 'scale') {
      var b = z.b, H = z.hd, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, ox = ev.altKey ? cx : H[0] > 0 ? b[0] : H[0] < 0 ? b[2] : cx, oy = ev.altKey ? cy : H[1] > 0 ? b[1] : H[1] < 0 ? b[3] : cy, ex = H[0] > 0 ? b[2] : b[0], ey = H[1] > 0 ? b[3] : b[1];
      var kx = H[0] ? (ex + dx - ox) / (ex - ox || 1e-6) : 1, ky = H[1] ? (ey + dy - oy) / (ey - oy || 1e-6) : 1; if (ev.shiftKey) { if (!H[0]) kx = ky; else if (!H[1]) ky = kx; else kx = ky = Math.abs(kx - 1) > Math.abs(ky - 1) ? kx : ky; }
      P = mapPath(P0, function (x, y) { return [ox + (x - ox) * kx, oy + (y - oy) * ky]; });
    } else if (z.what === 'rot') {
      var mx = (z.b[0] + z.b[2]) / 2, my = (z.b[1] + z.b[3]) / 2, an = function (v) { return Math.atan2((v[1] - my) * g.ay, (v[0] - mx) * g.ax); }, a = an(u) - an(u0); if (ev.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; var ca = Math.cos(a), sa = Math.sin(a);
      P = mapPath(P0, function (x, y) { var X = (x - mx) * g.ax, Y = (y - my) * g.ay; return [mx + (X * ca - Y * sa) / g.ax, my + (X * sa + Y * ca) / g.ay]; });
    } else { if (ev.shiftKey) { if (Math.abs(dx * g.ax) > Math.abs(dy * g.ay)) dy = 0; else dx = 0; } P = mapPath(P0, function (x, y) { return [x + dx, y + dy]; }, z.what === 'move' ? undefined : sel); }
    setPath(c, key, P); redrawProg();
  }, function () {
    if (moved) return changed(); if (dbl && z.what === 'edge') return addPt(c, key, z.i, z.t);
    if (z.what === 'pt' && alt0 && !e.shiftKey) { mark(); var P = isCorner(P0, z.i) ? smooth(P0, z.i, g.ax, g.ay, op) : corner(P0, z.i); setPath(c, key, P); S.pmPts = [z.i]; return changed(); }
    if (z.what === 'pt' && late && sel.length > 1) S.pmPts = [z.i];
    draw();
  });
}
function onDbl(e) {
  var q = ctx(e); if (!q) return; if (S.pmDraw) { stop(e); if (ptCount(S.pmDraw.P) >= (S.pmDraw.canOpen ? 2 : 3)) { /* 2 回目のクリックで置いた点は捨てる */ S.pmDraw.P = S.pmDraw.P.slice(0, -6); penFinish(); } return; }
  if (pathList(q.c).length && hit(q, e)) stop(e);
}
var CUR = null;
function onHover(e) {
  if (e.buttons || S.page !== 'fx') return; var q = ctx(e), cu = '';
  if (q && S.pmDraw && S.pmDraw.cid === q.c.id) { var D = S.pmDraw; D.hov = q.uv(e); if (e.shiftKey && D.P.length) { var n = D.P.length, s = snap45(D.hov[0] - D.P[n - 6], D.hov[1] - D.P[n - 5], q.g); D.hov = [D.P[n - 6] + s[0], D.P[n - 5] + s[1]]; } var f = D.P.length >= 12 && toPx(q.g, D.P[0], D.P[1]), p = q.px(e); D.near = f && Math.hypot(p[0] - f[0], p[1] - f[1]) < q.near * 1.3; cu = 'crosshair'; redrawProg(); }
  else if (q && pathList(q.c).length) { var z = hit(q, e); if (z) cu = { hand: 'pointer', pt: 'pointer', edge: S.pmAdd || e.ctrlKey ? 'copy' : 'move', move: 'move', rot: 'grab' }[z.what] || (z.hd[0] * z.hd[1] > 0 ? 'nwse-resize' : z.hd[0] * z.hd[1] < 0 ? 'nesw-resize' : z.hd[0] ? 'ew-resize' : 'ns-resize'); }
  if (cu || CUR) { var mon = (ovOf() || {}).parentElement; if (mon) mon.querySelectorAll('canvas').forEach(function (v) { v.style.cursor = cu; }); if (cu) e.stopImmediatePropagation(); } CUR = cu;
}
function delPts(c, a) {
  var sel = S.pmPts || [], P = pathAt(c, a.key, S.t.edit); if (!P || !sel.length) return toast('先に点を選択してください'); if (ptCount(P) - sel.length < 2) return toast('点は 2 つ以上必要です' + (FP[a.key] ? '' : '。マスクを削除するときは、エフェクトコントロールの × を使用してください'));
  mark(); editAll(c, a.key, function (q) { return removePts(q, sel); }); S.pmPts = []; changed();
}
function onKey(e) {
  if (S.page !== 'fx' || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName) && e.target.type !== 'range' || e.target && e.target.isContentEditable) return;
  var D = S.pmDraw; if (D) { if (e.key === 'Escape') { stop(e); penCancel(); } else if (e.key === 'Enter') { stop(e); penFinish(); } else if (e.key === 'Backspace' || e.key === 'Delete' || (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { stop(e); D.P = D.P.slice(0, -6); redrawProg(); } return; }
  var ov = ovOf(), c = ov && C(ov.dataset.trov), a = c && activeOf(c); if (!a) return; var sel = S.pmPts || [];
  if (e.key === 'Escape' && (S.pmBox || S.pmAdd || sel.length)) { stop(e); S.pmBox = S.pmAdd = 0; S.pmPts = []; draw(); return; }
  if (!sel.length || e.ctrlKey || e.metaKey || e.altKey || +dv(a.p, 'pmL')) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { stop(e); delPts(c, a); return; }
  var v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!v) return; stop(e);
  var W = seqWH(), g = unitOfPx(c, S.t.edit, W[0], W[1], a.key), s = e.shiftKey ? 10 : 1, P = pathAt(c, a.key, S.t.edit); if (!P) return; if (!e.repeat) mark();
  setPath(c, a.key, mapPath(P, function (x, y) { return [x + v[0] * s / g.ax, y + v[1] * s / g.ay]; }, sel)); changed();
}

/* ---------- エフェクトコントロールの欄 ---------- */
var SV = function (b) { return '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' + b + '</svg>'; }, SQ = function (x, y) { return '<rect x="' + (x - 1.5) + '" y="' + (y - 1.5) + '" width="3" height="3" fill="currentColor" stroke="none"/>'; };
var IC = { pen: SV('<path d="M3 13 5 7l5-4 3 3-4 5zM3 13l4-4"/>'), rect: SV('<path d="M2.5 4h11v8h-11z"/>'), ellipse: SV('<ellipse cx="8" cy="8" rx="5.5" ry="4.5"/>'), box: SV('<path d="M3 3h10v10H3z"/>' + SQ(3, 3) + SQ(13, 3) + SQ(3, 13) + SQ(13, 13)), smooth: SV('<path d="M2 12c2-8 10-8 12 0"/>' + SQ(8, 6)), corner: SV('<path d="M2 12 8 4l6 8"/>' + SQ(8, 4)), add: SV('<path d="M2 12h12M8 3v6M5 6h6"/>'), del: SV('<path d="M2 12h12M5 6h6"/>'), all: SV('<path d="M3 4h10v8H3z"/>' + SQ(3, 4) + SQ(13, 4) + SQ(13, 12) + SQ(3, 12)) };
function ib(k, label, act, v, on) { return '<button class="ib' + (on ? ' on' : '') + '"' + (on != null ? ' aria-pressed="' + !!on + '"' : '') + ' aria-label="' + label + '" title="' + label + '"' + A(act, v) + '>' + IC[k] + '</button>'; }
function chk(c, k, label, aria) { return '<label class="row" style="gap:6px;cursor:pointer"><input type="checkbox" data-in="fxChk" data-cid="' + c.id + '" data-k="' + k + '"' + (+dv(c, k) ? ' checked' : '') + ' aria-label="' + aria + '">' + label + '</label>'; }
/* パスの行：キーフレームと、点の編集のボタン */
function pathRow(c, key, id, label, lock) {
  var k = kfk(key), any = hasKf(c, k), at = any && kfIndex(c, k, srcTime(c, S.t.edit)) >= 0, act = S.pmA === id, dr = S.pmDraw && S.pmDraw.id === id;
  return '<div class="pr"><button class="kf' + (any ? ' has' : '') + '" aria-label="' + label + 'のキーフレームを追加／削除" title="キーフレームを追加／削除" aria-pressed="' + at + '"' + A('kfTog', c.id + '|' + k) + '><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,1 11,6 6,11 1,6" fill="' + (at ? 'var(--ac)' : 'none') + '" stroke="' + (any ? 'var(--ac)' : 'currentColor') + '" stroke-width="1.4"/></svg></button><span class="t2">' + label + '</span>' +
    (lock ? '<span class="mu" style="grid-column:3/-1">ロック中</span>' : '<span class="row" style="grid-column:3/-1;gap:2px">' + ib('pen', 'ペンで描き直す', 'pmRedraw', id, !!dr) + ib('box', '変形（拡大・縮小・回転）', 'pmBox', id, act && !!S.pmBox) + ib('all', 'すべての点を選択', 'pmAll', id) + ib('smooth', '選択した点を滑らかにする', 'pmPtOp', id + '|smooth') + ib('corner', '選択した点を角にする', 'pmPtOp', id + '|corner') + ib('add', '点を追加（線をクリック）', 'pmAddM', id, act && !!S.pmAdd) + ib('del', '選択した点を削除', 'pmPtOp', id + '|del') + '</span>') + '</div>';
}
/** 図形（'@sp'）・移動（'@mp'）・文字（'@tp'）のパスの欄 */
export function freeForm(c, key) {
  var id = c.id + '::' + key, f = FP[key], op = openOf(c, key), dr = S.pmDraw && S.pmDraw.id === id; if (S.page !== 'fx') return '<div class="fg"><span>パス</span><span class="mu">エフェクトページのプレビューで編集できます</span></div>';
  return pathRow(c, key, id, f.n, false) + '<div class="fg"><span></span><label class="row" style="gap:6px;cursor:pointer"><input type="checkbox"' + (op ? '' : ' checked') + ' data-pmcl="' + id + '" aria-label="パスを閉じる">パスを閉じる</label></div>' +
    (key === '@sp' ? '<div class="fg"><span>形を変更</span><select class="inp" data-pmph="' + id + '" aria-label="この時刻の形を変更"><option value="">（選択）</option>' + SHAPES.filter(function (x) { return ['rect', 'rrect', 'circle', 'tri', 'diamond', 'pent', 'hex', 'oct', 'star', 'arR', 'arLR', 'arU', 'arChev', 'arPent'].indexOf(x[0]) >= 0; }).map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join('') + '</select></div>' + (hasKf(c, 'spP') ? '' : '<div class="mu" style="padding:2px 0 6px">◇ でキーフレームを付けてから別の時刻で形を変更すると、形が滑らかに変わります</div>') : '') +
    (dr ? '<div class="seldrop" style="padding-left:12px">プレビューに新しい形を描きます（Esc でやめる）</div>' : '');
}
/** 図形の欄：パスの編集・変換 */
export function shapePathRows(c) { return sv(c, 'spK') === 'path' ? freeForm(c, '@sp') : canPath(c) ? '<div class="fg"><span></span><button class="b s"' + A('spConv', c.id) + '>編集できるパスに変換</button></div>' : ''; }
/** 欄の見出し */
export function pmTitle(p, n) { return dv(p, 'pmN') ? h(dv(p, 'pmN')) : 'パスマスク ' + (n || 1); }
export function pmForm(p) {
  var id = String(p.id), c = clipOfId(id), key = keyOfId(id), k = kfk(key); if (!c) return ''; var md = dv(p, 'pmM'), lock = !!+dv(p, 'pmL'), dr = S.pmDraw && S.pmDraw.id === id;
  return '<div class="fg"><span>重ね方</span><select class="inp" data-in="fxSel" data-cid="' + id + '" data-k="pmM" aria-label="マスクの重ね方">' + MASK_MODES.map(function (q) { return '<option value="' + q[0] + '"' + (md === q[0] ? ' selected' : '') + '>' + q[1] + '</option>'; }).join('') + '</select></div>' +
    '<div class="fg"><span></span><span class="row" style="gap:16px">' + chk(p, 'pmInv', '反転', 'マスクを反転') + chk(p, 'pmL', 'ロック', 'マスクをロック') + '</span></div>' +
    pathRow(c, key, id, 'マスクパス', lock) +
    numRow('境界のぼかし', p, 'pmF') + numRow('ぼかしの縦横比', p, 'pmFa') + numRow('拡張', p, 'pmE') + numRow('不透明度', p, 'pmO') +
    '<div class="fg"><span>名称</span><input class="inp" data-pmn="' + id + '" value="' + h(dv(p, 'pmN')) + '" maxlength="40" placeholder="パスマスク" aria-label="マスクの名称"></div>' + colorRow('線の色', p, 'pmC') + (lock ? '' : trackRows(c, key, id)) +
    (dr ? '<div class="seldrop" style="padding-left:12px">プレビューに新しい形を描きます（Esc でやめる）</div>' : '');
}
function opOn(v, f) { var a = String(v).split('|'), c = clipOfId(a[0]); if (!c) return; var same = S.pmA === a[0]; S.pmA = a[0]; S.pmDraw = null; if (!same) { S.pmPts = []; S.pmBox = S.pmAdd = 0; } f(c, keyOfId(a[0]), a[1]); }
ready();
function ready() { setTimeout(function () { Object.assign(ACT, {
  pmRedraw: function (v) { if (S.pmDraw) return penCancel(); opOn(v, function (c) { penStart(c, v); }); },
  pmBox: function (v) { opOn(v, function () { S.pmBox = S.pmBox ? 0 : 1; S.pmPts = []; S.pmAdd = 0; draw(); }); },
  pmAddM: function (v) { opOn(v, function () { S.pmAdd = S.pmAdd ? 0 : 1; S.pmBox = 0; draw(); }); },
  pmAll: function (v) { opOn(v, function (c, key) { var P = pathAt(c, key, S.t.edit); S.pmBox = 0; S.pmPts = P ? Array.from({ length: ptCount(P) }, function (_, i) { return i; }) : []; draw(); }); },
  pmPtOp: function (v) { opOn(v, function (c, key, op) {
    var P = pathAt(c, key, S.t.edit), W = seqWH(), g = unitOfPx(c, S.t.edit, W[0], W[1], key), opn = openOf(c, key); if (!P) return; if (op === 'del') return delPts(c, { key: key });
    /* 点を選んでいなければ、全部の点に */
    var sel = (S.pmPts || []).length ? S.pmPts : Array.from({ length: ptCount(P) }, function (_, i) { return i; }), Q = P; mark(); sel.forEach(function (i) { if (op === 'corner') Q = corner(Q, i); else { var s = smooth(P, i, g.ax, g.ay, opn); Q = Q.slice(); for (var k = 2; k < 6; k++) Q[i * 6 + k] = s[i * 6 + k]; } }); setPath(c, key, Q); changed(); }); },
  pmTrk: function (v) { opOn(v, function (c, key, d) { trackStart(c, key, d === 'back'); }); },
  /* ペンで新しい図形を描く：図形のクリップを置いて、すぐに描き始める */
  spPen: function () { ACT.shapeAdd('rect'); var c = C(S.sel[0]); if (!isShape(c)) return; c.spK = 'path'; c.spP = null; penStart(c, c.id + '::@sp'); S.pmDraw.fresh = 1; draw(); },
  spConv: function (v) { var c = C(v); if (!c || !isShape(c)) return; mark(); toPath(c); S.pmA = c.id + '::@sp'; S.pmPts = []; changed(); },
  pmPose: function () { S.pmPose = S.pmPose === false; draw(); },
}); }, 0); }

/* ---------- 追跡（デスクトップ版。形ごと動かして、マスクパスのキーフレームにする） ---------- */
function trackRows(c, key, id) {
  if (c.type !== 'media' || !isVideoClip(c) && HOST) return ''; if (!HOST || !HOST.track) return '<div class="fg"><span>追跡</span><span class="mu">デスクトップ版の映像のクリップで使用できます</span></div>';
  var j = TRK.job, run = j && j.cid === c.id && j.pm && j.pm.key === key, b = function (t, a, v, l) { return '<button class="b s" aria-label="' + l + '"' + A(a, v) + '>' + t + '</button>'; };
  return '<div class="fg"><span>追跡</span><span class="row" style="gap:6px">' + b(TRI.l + '後方へ追う', 'pmTrk', id + '|back', '後方へ追跡') + b('止める', 'trStop', '', '追跡を止める') + b('前方へ追う' + TRI.r, 'pmTrk', id + '|fwd', '前方へ追跡') + '</span></div>' +
    '<div class="fg"><span></span><label class="row" style="gap:6px;cursor:pointer"><input type="checkbox"' + (S.pmPose !== false ? ' checked' : '') + A('pmPose') + '>大きさ・回転も追う</label></div>' + (run ? '<div class="fg"><span></span><span class="row" style="gap:8px;flex:1"><span class="prog" style="flex:1"><i data-trbar style="width:' + Math.round(j.p * 100) + '%"></i></span><span class="t-ac">追跡中</span></span></div>' : '');
}
function trackStart(c, key, back) {
  if (!HOST || !HOST.track) return; if (TRK.job) return toast('追跡中です'); var P = pathAt(c, key, S.t.edit); if (!P || !isVideoClip(c)) return;
  var b = bounds(P).map(function (v) { return Math.max(0, Math.min(1, 0.5 + v / 100)); }), d = srcDims(c), s = srcTime(c, S.t.edit); if (b[2] - b[0] < 0.005 || b[3] - b[1] < 0.005) return toast('マスクが画面の外にあります');
  var id = uid('trk'), pose = S.pmPose !== false, vit = S.trMethod === 'vit' && aiHas('vit');
  TRK.job = { id: id, cid: c.id, p: 0, back: !!back, s0: 1, a0: 0, pm: { key: key, P: P, c: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], ar: d[0] / d[1], pose: pose }, sl: [] };
  HOST.track.start({ id: id, path: M(c.m).path, at: mediaAt(c, s), box: [b[0], b[1], b[2] - b[0], b[3] - b[1]], until: mediaAt(c, back ? c.in : c.out), back: !!back, fps: fpsNum(ps().fps), ar: d[0] / d[1], pose: pose, method: vit ? 'vit' : undefined }).then(function () { draw(); }).catch(function (e) { TRK.job = null; toast(String(e)); draw(); });
}
function livePath(c, q, t) {
  var j = TRK.job; if (!j || j.cid !== c.id || !j.pm || j.pm.key !== q.key || !j.sl.length) return null; var s = srcTime(c, t), b = null, bd = 0.2; j.sl.forEach(function (a) { var d = Math.abs(a[0] - s); if (d < bd) { bd = d; b = a; } }); return b && trackPath(j.pm.P, j.pm.c, j.pm.ar, b, j.pm.pose);
}
/** 追い終わった（tracking.ts の onJob から） */
export function pmTrackDone(j, e) {
  var c = C(j.cid), m = j.pm, p = c && paramsOf(c, m.key); if (!p) return draw();
  var L = (e.data && e.data.pts || []).map(function (a) { var t = +clipAt(c, a[0]).toFixed(4); return { t: t, v: 0, q: clean(trackPath(m.P, m.c, m.ar, a, m.pose)) }; }).sort(function (a, b) { return a.t - b.t; }); if (!L.length) { toast('追跡できませんでした'); return draw(); }
  mark(); var k = kfk(m.key), lo = L[0].t, hi = L[L.length - 1].t, n = ptCount(m.P), old = (c.kf && c.kf[k] || []).filter(function (f) { return (f.t < lo - 1e-3 || f.t > hi + 1e-3) && ptCount(f.q) === n; }), N = thinPaths(L, 0.15); c.kf = c.kf || {}; c.kf[k] = old.concat(N).sort(function (a, b) { return a.t - b.t; }); changed();
  toast(e.data.lost != null ? '対象を見失いました（' + tc(timeOfMedia(c, e.data.lost)) + '）。形を合わせ直すと、続きから追跡できます' : '追跡しました（' + L.length + ' フレーム・キーフレーム ' + N.length + ' 個）');
}

export function init() {
  document.addEventListener('pointerdown', function (e) {
    var fu = e.target.closest && e.target.closest('[data-fxu="zmp"],[data-fxu="ztp"]'), fc = fu && ovOf() && C(ovOf().dataset.trov); if (fc) { var fi = fc.id + '::' + (fu.dataset.fxu === 'zmp' ? '@mp' : '@tp'); if (S.pmA !== fi) { S.pmA = fi; S.pmPts = []; S.pmBox = S.pmAdd = 0; redrawProg(); } }
    /* 欄に触れたら、そのマスクを選ぶ */
    var s = e.target.closest && e.target.closest('[data-fxu^="pm"]'), c = s && ovOf() && C(ovOf().dataset.trov); if (s && c && /^pm(~|$)/.test(s.dataset.fxu)) { var id = s.dataset.fxu === 'pm' ? c.id : c.id + '::' + s.dataset.fxu; if (S.pmA !== id) { S.pmA = id; S.pmPts = []; S.pmBox = S.pmAdd = 0; redrawProg(); } }
  }, true);
  document.addEventListener('pointerdown', onDown, true); document.addEventListener('dblclick', onDbl, true); document.addEventListener('keydown', onKey, true); document.addEventListener('pointermove', onHover, true);
  document.addEventListener('change', function (e) {
    var d = e.target.dataset || {}, v = d.pmcl || d.pmph; if (!v) return; var c = clipOfId(v), key = keyOfId(v); if (!c) return;
    if (d.pmcl) { mark(); setOpen(c, key, !e.target.checked); return changed(); }
    var P = pathAt(c, key, S.t.edit), z = seqWH(), Q = P && e.target.value && presetPath(e.target.value, bounds(P, openOf(c, key)), z[0], z[1]); if (!Q) return; mark();
    /* 点の数・始まりの位置・向きを今の形に合わせると、変わる途中でねじれない。数が増えたら、ほかのキーフレームにも同じ数だけ足す */
    var M2 = matchPts(P, Q), n = ptCount(M2[1]); setOpen(c, key, false); editAll(c, key, function (q) { return padTo(q, n); }); setPath(c, key, M2[1]); S.pmPts = []; changed();
  });
  document.addEventListener('change', function (e) { var id = e.target.dataset && e.target.dataset.pmn; if (!id) return; var c = clipOfId(id), p = c && paramsOf(c, keyOfId(id)); if (!p) return; mark(); var v = e.target.value.trim(); if (v) p.pmN = v; else delete p.pmN; changed(); });
}
