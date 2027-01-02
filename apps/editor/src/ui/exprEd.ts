// @ts-nocheck
/* ================================================================
   ほかの値への連動（ピックウィップ）・式の入力・2D の親子の画面。計算は ui/link.ts。
   エフェクトページの数値の行に、うず巻きのアイコンを出す。ドラッグしてほかの値の行やクリップに重ねると連動し、押すとメニューか式の入力を開く
   ================================================================ */
import { A, h, ic, mmss } from './util';
import { ACT } from './actions';
import { S } from './state';
import { C, M, P, T, cEnd } from './project';
import { changed, mark, HIST } from './store';
import { openCx, toast } from './menus';
import { close, dlg } from './mediaLink';
import { setProg } from './engine';
import { KF_PROPS, srcTime } from '../core/keyframes';
import { compile, EXPR_NAMES } from '../core/expr';
import { loops2 } from '../core/link2';
import { is3d, isAux, isCam } from '../core/scene3';
import { posKeys, toPx } from './exprAe';
import { WORLD, calc, inPx, exprInfo, exprToKf, nameOf, rawOf, refText, setExpr } from './link';
import { bind2, canPa, hasPa, release2 } from './fxMotion';
import { FX_KF, kfName, kfTarget } from './fxkf';
import { KF_LABEL, UNIT_KEYS, kfPropsOf } from './pages/fx';
import { PROPS, propTxt } from './pages/edit';
import { baseOf, shownOrder } from './deco';
import { offKeys } from '../core/fxToggle';
import { FXN_BY, fval } from './fxNew';
import { fracOf, hitAt } from './canvasEdit';

var WHIP = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 12c0-1.6 2.6-1.6 2.6.6 0 2.8-5.6 3.2-5.6-.8 0-4.8 9-5.2 9 .8 0 6.8-12.4 7-12.4-.6C5.6 6.5 9 4 12.5 4"/></svg>';
var tailOf = function (k) { return k.slice(k.indexOf('/') + 1); };
/* 名前を付けたスライダーなどは、その名前で出す */
function keyName(c, k) {
  if (k === '@pos') return '位置'; if (k === '@text') return 'テキスト';
  if (WORLD[k]) return WORLD[k]; var p = tailOf(k), u = p.slice(0, 3), d = FXN_BY[u], i = k.indexOf('/');
  if (d && d.kind === 'ctl') { var o = i < 0 ? c : (c.fxx && c.fxx[k.slice(0, i)]) || {}; return o[u + 'N'] ? d.name + '「' + o[u + 'N'] + '」' : d.name + (i < 0 ? '' : ' ' + k.slice(0, i).split('~')[1]); }
  return isAux(c) ? FX_KF[k] || KF_LABEL[k] : KF_LABEL[k];
}
/* 出す値：位置は「x, y」、文字はそのまま */
function show(v, c) { return Array.isArray(v) ? v.map(function (q, i) { return +toPx(posKeys(c)[i], q).toFixed(1); }).join(', ') + ' px' : typeof v === 'string' ? '「' + v.split('\n').join(' ').slice(0, 24) + '」' : String(+v.toFixed(2)); }
function can(c, k) { return !!c && (!!PROPS[tailOf(k)] || k === '@pos' && !isCam(c) || k === '@text' && c.type === 'title' && c.st !== 'shape') && k !== 'spd' && k !== 'trm' && !/^b[pq]_/.test(k); }

/* ---------- 数値の行（pages/edit.ts の numRow から） ---------- */
/** { whip アイコン, line 式の行, v 出す値, dis 値を変えられないか }。エフェクトページのほかでは、式があるときだけ印を出す */
export function linkBits(host, key) {
  var t = kfTarget(host, key), c = t.clip; if (!can(c, t.k) || c.type === 'trans') return null; var q = exprInfo(c, t.k, S.t.edit); if (S.page !== 'fx' && !q) return null;
  /* 位置をまとめた式が付いているとき：X・Y の行にも、結果を出す */
  if (!q && /^[xyz]$/.test(t.k)) { var pq = exprInfo(c, '@pos', S.t.edit); if (pq && pq.on && !pq.err) q = null, pq = { on: true, v: pq.v[{ x: 0, y: 1, z: 2 }[t.k]], dis: !pq.base }; else pq = null; }
  var id = c.id + '|' + t.k, nm = keyName(c, t.k);
  return { whip: '<button class="whip' + (q ? ' has' + (q.err ? ' err' : q.on ? '' : ' off') : '') + '" data-whip="' + h(id) + '"' + A('xpMenu', id) + ' aria-label="' + h(nm) + 'の連動・式" title="ドラッグしてほかの値やクリップに重ねると連動、クリックで式を入力">' + WHIP + '</button>',
    line: q ? '<button class="xpl' + (q.err ? ' err' : q.on ? '' : ' off') + '"' + A('xpEdit', id) + ' title="式を編集"><code data-noi18n>' + h(q.src.split('\n').join(' ')) + '</code><span>' + h(q.err || (q.on ? '= ' + show(q.v, c) : '無効')) + '</span></button>' : '',
    on: pq ? pq.v != null : !!q && q.on && !q.err, v: pq ? pq.v : q && q.v, dis: pq ? pq.dis : !!q && q.on && !q.err && !q.base };
}

/** 時刻を動かしたとき：式の行の値だけを書き直す（画面全体は描き直さない） */
export function liveExpr() {
  document.querySelectorAll('.xpl[data-v]').forEach(function (b) {
    var j = b.dataset.v.indexOf('|'), c = C(b.dataset.v.slice(0, j)), q = c && exprInfo(c, b.dataset.v.slice(j + 1), S.t.edit), e = b.lastElementChild; if (!q || !e) return;
    b.classList.toggle('err', !!q.err); var s = q.err || (q.on ? '= ' + show(q.v, c) : '無効'); if (e.textContent !== s) e.textContent = s;
  });
}
/** 位置をまとめた式・テキストの式の行 */
export function exprRows(c) {
  if (!c || S.sel.length > 1 && !(C(S.sel[0]) || {}).link) return ''; var on = function (k) { return !!(c.xpr && c.xpr[k]); };
  return ['@pos', '@text'].filter(function (k) { return can(c, k) && (S.page === 'fx' || on(k)); }).map(function (k) {
    var q = exprInfo(c, k, S.t.edit), id = c.id + '|' + k, n = keyName(c, k) + 'の式';
    return '<div class="fg"><span>' + n + '</span><button class="b s xpbt' + (q ? ' has' : '') + '" data-whip="' + id + '"' + A('xpMenu', id) + ' aria-label="' + n + '">' + WHIP + '<span>' + (q ? 'メニュー' : k === '@pos' ? 'X・Y をまとめて入力…' : 'ソーステキストを入力…') + '</span></button></div>' +
      (q ? '<button class="xpl' + (q.err ? ' err' : q.on ? '' : ' off') + '"' + A('xpEdit', id) + ' title="式を編集"><code data-noi18n>' + h(q.src.split('\n').join(' ')) + '</code><span>' + h(q.err || (q.on ? '= ' + show(q.v, c) : '無効')) + '</span></button>' : '');
  }).join('');
}

/* ---------- 親（2D） ---------- */
function paList(c) { return P.clips.filter(function (x) { return x.id !== c.id && canPa(x) && !is3d(x) && T(x.tr) && T(x.tr).kind === 'v' && !loops2(x.id, c.id, C); }).sort(function (a, b) { return !!b.nul - !!a.nul || a.start - b.start; }); }
var opts = function (L, v) { return L.map(function (x) { return '<option value="' + x.id + '"' + (x.id === v ? ' selected' : '') + '>' + h(nameOf(x).slice(0, 24) + '（' + x.tr + '・' + mmss(x.start) + '）') + '</option>'; }).join(''); };
export function paRow(c) {
  if (!c || is3d(c) && !c.pa || S.page !== 'fx' && !c.pa || c.st === 'credit' || S.sel.length > 1 && !(C(S.sel[0]) || {}).link) return '';
  return '<div class="fg"><span>親</span><span class="row" style="gap:6px;min-width:0"><button class="whip' + (c.pa ? ' has' : '') + '" data-whip="' + c.id + '|@pa" aria-label="ドラッグして親を選ぶ" title="ドラッグして、親にするクリップ（プレビュー・タイムライン）に重ねる">' + WHIP + '</button><select class="inp" data-in="pa2" data-cid="' + c.id + '" aria-label="親" style="flex:1;min-width:0"><option value="">なし</option>' + opts(paList(c), c.pa) + '</select></span></div>';
}

/** タイムラインの列に出す、親の選択 */
export function paPick(c) {
  if (isAux(c) && !c.nul || is3d(c) && !c.pa || c.type === 'adj' && !c.nul || c.st === 'credit') return '';
  return '<button class="whip' + (c.pa ? ' has' : '') + '" data-whip="' + c.id + '|@pa" aria-label="ドラッグして親を選ぶ" title="ドラッグして、親にするクリップに重ねる">' + WHIP + '</button><select class="inp" data-in="pa2" data-cid="' + c.id + '" aria-label="親"><option value="">なし</option>' + opts(paList(c), c.pa) + '</select>';
}

/* ---------- ドラッグで連動 ---------- */
function target(x, y, me) {
  var e = document.elementFromPoint(x, y); if (!e) return null; var pa = me.k === '@pa', r = !pa && e.closest('.pr');
  if (r) { var v = r.querySelector('[data-hot]'), w = r.querySelector('[data-whip]'); if (!v || !w || w.hasAttribute('data-me')) return null; var t = w.dataset.whip, j = t.indexOf('|'); return { el: r, id: t.slice(0, j), k: t.slice(j + 1) }; }
  var ci = e.closest('.ci[data-c]'), c = ci && C(ci.dataset.c), cv = e.closest('canvas[data-prog],canvas[data-progtop]');
  if (cv) { cv = document.querySelector('canvas[data-prog]'); var f = fracOf(cv, { clientX: x, clientY: y }); c = hitAt(f.fx, f.fy, cv.width / cv.height, f.bw, f.bh); ci = null; }
  if (!c || c.id === me.id) return null; if (pa ? !canPa(c) : T(c.tr).kind !== 'v') return null; return { el: ci, id: c.id, c: c };
}
function onDown(e) {
  var b = e.target.closest && e.target.closest('[data-whip]'); if (!b || e.button !== 0) return;
  var s = b.dataset.whip, j = s.indexOf('|'), me = { id: s.slice(0, j), k: s.slice(j + 1) }, x0 = e.clientX, y0 = e.clientY, r = b.getBoundingClientRect(), ax = r.left + r.width / 2, ay = r.top + r.height / 2, sv = null, tg = null, lit = null, tip = null;
  e.stopPropagation(); e.preventDefault();
  var mv = function (ev) {
    if (!sv) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; b.setAttribute('data-me', ''); sv = document.createElement('div'); sv.className = 'whipov'; sv.innerHTML = '<svg width="100%" height="100%"><line stroke="var(--ac)" stroke-width="2"/><circle r="4" fill="var(--ac)"/></svg><span></span>'; document.body.appendChild(sv); tip = sv.lastChild; }
    var l = sv.querySelector('line'), c = sv.querySelector('circle'), X = ev.clientX, Y = ev.clientY; [['x1', ax], ['y1', ay], ['x2', X], ['y2', Y]].forEach(function (q) { l.setAttribute(q[0], q[1]); }); c.setAttribute('cx', X); c.setAttribute('cy', Y);
    tg = target(X, Y, me); if (lit && lit !== (tg && tg.el)) lit.classList.remove('whipon'); lit = tg && tg.el; if (lit) lit.classList.add('whipon');
    tip.textContent = tg ? nameOf(C(tg.id)).slice(0, 24) + (tg.k ? '　' + keyName(C(tg.id), tg.k) : '') : me.k === '@pa' ? '親にするクリップに重ねてください' : 'ほかの値の行かクリップに重ねてください'; tip.style.left = Math.min(innerWidth - 220, X + 14) + 'px'; tip.style.top = Math.min(innerHeight - 30, Y + 14) + 'px';
  };
  var end = function (ev) {
    removeEventListener('pointermove', mv, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true); removeEventListener('keydown', esc, true); if (lit) lit.classList.remove('whipon'); b.removeAttribute('data-me'); if (!sv) return; sv.remove();
    /* ドラッグのあとの click で、メニューを開かない */
    var no = function (q) { q.stopPropagation(); q.preventDefault(); }; addEventListener('click', no, { capture: true, once: true }); setTimeout(function () { removeEventListener('click', no, true); }, 50);
    if (ev && ev.type === 'pointerup' && tg) drop(me, tg);
  }, esc = function (ev) { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); tg = null; end(null); } };
  addEventListener('pointermove', mv, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true); addEventListener('keydown', esc, true);
}
function drop(me, tg) {
  var c = C(me.id), q = C(tg.id); if (!c || !q) return;
  if (me.k === '@pa') { mark(); if (!bind2(c, q.id, S.t.edit)) { HIST.pop(); return toast('このクリップは親にできません'); } changed(); return toast('「' + nameOf(q).slice(0, 20) + '」を親にしました'); }
  /* 位置・テキストどうしは、まとめて連動する */
  if (me.k === '@pos' || me.k === '@text') { if (me.k === '@text' && !can(q, '@text')) return openExpr(me.id, me.k, q.id); var s2 = 'clip("' + q.id + '")' + (me.k === '@pos' ? '.transform.position' : '.text.sourceText'); try { calc(c, me.k, S.t.edit, s2); } catch (e) { return toast(e.message); } mark(); setExpr(c, me.k, s2); changed(); return toast('「' + nameOf(q).slice(0, 20) + '」の' + keyName(q, me.k) + 'に連動しました'); }
  var k = tg.k || (props(q).some(function (x) { return x[0] === me.k; }) ? me.k : ''); if (!k) return openExpr(me.id, me.k, q.id);
  var src = q.id === c.id ? (/^[A-Za-z]\w*$/.test(k) ? 'thisLayer.' + k : 'thisLayer["' + k + '"]') : refText(q.id, k);
  try { calc(c, me.k, S.t.edit, src); } catch (e) { return toast(e.message); }
  mark(); setExpr(c, me.k, src); var er = exprInfo(c, me.k, S.t.edit).err; if (er) { HIST.pop(); setExpr(c, me.k, ''); return toast(er); }
  changed(); toast('「' + (q === c ? '' : nameOf(q).slice(0, 20) + '」の「') + keyName(q, k) + '」に連動しました');
}
/** 連動できる項目：[鍵, 名前] */
function props(c) {
  var L = isAux(c) ? kfPropsOf(c).slice() : KF_PROPS.slice(); if (c.type === 'title') L.push('fsz');
  (isAux(c) || c.type === 'media' || c.type === 'title' ? shownOrder(c, false) : []).forEach(function (u) {
    if (offKeys(c).indexOf(u) >= 0) return; (UNIT_KEYS[baseOf(u)] || []).forEach(function (k) { if (PROPS[k] && FX_KF[k] || k === 'zcxV') L.push(u.indexOf('~') < 0 ? k : u + '/' + k); });
  });
  Object.keys(c.kf || {}).concat(Object.keys(c.xpr || {})).forEach(function (k) { if (PROPS[tailOf(k)]) L.push(k); });
  L = L.filter(function (k, i) { return L.indexOf(k) === i && k !== 'spd'; }).map(function (k) { return [k, keyName(c, k)]; });
  return (can(c, '@pos') ? [['@pos', '位置（X・Y）']] : []).concat(can(c, '@text') ? [['@text', 'テキスト']] : [], L, c.type === 'media' || c.type === 'title' ? Object.keys(WORLD).map(function (k) { return [k, WORLD[k]]; }) : []);
}

/* ---------- 式の入力 ---------- */
/* 例：[名前, 式, 説明]。項目の種類で変わる */
var EX = [
  ['揺らす', 'wiggle(2, 10)', '1 秒に 2 回、前後 10 の幅で揺れます'], ['繰り返す', 'loopOut("cycle")', '最後のキーフレームのあと、動きを繰り返します'], ['往復', 'loopOut("pingpong")', '最後のキーフレームのあと、動きを往復します'],
  ['動き続ける', 'loopOut("continue")', '最後の速さのまま動き続けます'], ['一定の速さ', 'value + (time - inPoint) * 90', '1 秒に 90 ずつ増えます（回転など）'], ['行ったり来たり', 'value + Math.sin(time * 2 * Math.PI) * 10', '1 秒で 1 往復、前後 10 の幅で動きます'],
  ['弾む', 'n = 0;\nif (numKeys > 0) {\n  n = nearestKey(time).index;\n  if (key(n).time > time) n--;\n}\nif (n == 0) value;\nelse {\n  t = time - key(n).time;\n  v = velocityAtTime(key(n).time - thisComp.frameDuration / 10);\n  value + v * 0.05 * Math.sin(3 * t * 2 * Math.PI) / Math.exp(5 * t);\n}', 'キーフレームで止まったあと、勢いが残って弾みます'],
  ['音に合わせる', 'value + audio() * 50', '音の大きさに合わせて、最大 50 増えます'], ['範囲に収める', 'clamp(value, 0, 100)', '0〜100 の外に出ないようにします'], ['コマ落とし', 'posterizeTime(8);\nvalue', '1 秒 8 コマの動きにします'], ['点滅', 'time % 1 < 0.5 ? value : 0', '0.5 秒ごとに、元の値と 0 を切り替えます'],
], EXP = [
  ['揺らす', 'wiggle(2, 30)', '1 秒に 2 回、前後 30 ピクセルの幅で揺れます'], ['繰り返す', 'loopOut("cycle")', '最後のキーフレームのあと、動きを繰り返します'], ['往復', 'loopOut("pingpong")', '最後のキーフレームのあと、動きを往復します'], ['弾む', EX[6][1], EX[6][2]],
  ['円を描く', 'let r = 200, a = time * 2 * Math.PI / 4;\nvalue + [Math.cos(a) * r, Math.sin(a) * r]', '半径 200 ピクセルの円を、4 秒で 1 周します'], ['横に流す', 'value + [(time - inPoint) * 200, 0]', '1 秒に 200 ピクセルずつ右へ動きます'], ['画面の中央', '[thisComp.width / 2, thisComp.height / 2]', '画面の中央に置きます'],
  ['下のクリップを追う', 'thisComp.layer(thisLayer, 1).transform.position.valueAtTime(time - 0.2)', '1 つ下のクリップを、0.2 秒遅れて追いかけます'], ['なめらかにする', 'smooth(0.5, 9)', '動きの急な変化を、0.5 秒の幅でならします'],
], EXT = [
  ['1 文字ずつ出す', 'text.sourceText.value.substr(0, Math.floor((time - inPoint) * 10))', '1 秒に 10 文字ずつ出します'], ['数を増やす', 'Math.round(linear(time, inPoint, inPoint + 2, 0, 1000)).toLocaleString("ja-JP")', '2 秒で 0 から 1,000 まで増えます（3 桁ごとの区切り付き）'],
  ['時刻を出す', 'timeToCurrentFormat()', 'タイムラインの時刻を出します'], ['残り秒数', 'Math.ceil(outPoint - time)', 'クリップが終わるまでの秒数を出します'], ['0 で埋める', 'String(Math.floor(time)).padStart(3, "0")', '003 のように、桁をそろえます'],
];
var ED = null, CLIPX = '', CLIPU = false;
export function openExpr(id, k, refId) {
  var c = C(id); if (!c || !can(c, k)) return; if (T(c.tr).lock) return toast('トラックがロックされています');
  var q = exprInfo(c, k, S.t.edit), L = P.clips.filter(function (x) { return T(x.tr) && T(x.tr).kind === 'v' && x.type !== 'trans'; }).sort(function (a, b) { return (b === c) - (a === c) || !!b.nul - !!a.nul || a.start - b.start; }), r0 = refId || c.id;
  ED = { c: c, k: k }; var XS = k === '@pos' ? EXP : k === '@text' ? EXT : k === 'scale' && (!q || inPx(c, k)) ? EX.map(function (x, i) { return i ? x : [x[0], 'w = wiggle(2, 10);\n[w[0], w[0]]', '1 秒に 2 回、前後 10 の幅で大きさが揺れます']; }) : EX, xy = k === 'x' || k === 'y', px = q ? inPx(c, k) : true;
  dlg('「' + keyName(c, k) + '」の式', '<div class="xped"><div class="mu" style="margin-bottom:6px">' + h(nameOf(c).slice(0, 40)) + '</div><textarea class="inp" data-xpt spellcheck="false" autocapitalize="off" autocomplete="off" rows="6" aria-label="式" placeholder="' + h('例：' + XS[0][1].split('\n')[0]) + '">' + h(q ? q.src : '') + '</textarea>' +
    (xy ? '<label class="xppx"><input type="checkbox" data-xppx' + (px ? ' checked' : '') + '> ピクセル単位（After Effects と同じ。オフは画面に対する %）</label>' : '') +
    '<div class="xpst" data-xps aria-live="polite"></div><svg data-xpg viewBox="0 0 400 64" preserveAspectRatio="none" aria-hidden="true"></svg>' +
    '<div class="fsub">ほかの値を入れる</div><div class="xprf"><select class="inp" data-xpc aria-label="クリップ">' + L.map(function (x) { return '<option value="' + x.id + '"' + (x.id === r0 ? ' selected' : '') + '>' + h(x === c ? 'このクリップ' : nameOf(x).slice(0, 22) + '（' + x.tr + '・' + mmss(x.start) + '）') + '</option>'; }).join('') + '</select><select class="inp" data-xpk aria-label="項目"></select><button class="b s" data-xpi>挿入</button></div>' +
    '<div class="fsub">例</div><div class="xpex">' + XS.map(function (x, i) { return '<button class="b s" data-xpx="' + i + '" title="' + h(x[2]) + '">' + h(x[0]) + '</button>'; }).join('') + '</div>' +
    '<details class="xphp"><summary>使える命令（After Effects の式を貼り付けられます）</summary><div>' + HELP.map(function (x) { return '<p><code data-noi18n>' + h(x[0]) + '</code><span>' + h(x[1]) + '</span></p>'; }).join('') + '</div></details></div>',
    (q ? '<button class="b" data-xpd style="margin-right:auto">式を削除</button>' : '') + '<button class="b" data-xpn>キャンセル</button><button class="b pri" data-xpo>適用</button>', 560);
  var d = document.getElementById('dlg'), t = d.querySelector('[data-xpt]'), g = function (s) { return d.querySelector(s); }, sc = g('[data-xpc]'), sk = g('[data-xpk]');
  var fill = function () { var x = C(sc.value); if (!x) return; sk.innerHTML = props(x).filter(function (p) { return x !== c || p[0] !== k; }).map(function (p) { return '<option value="' + h(p[0]) + '"' + (p[0] === k ? ' selected' : '') + '>' + h(p[1]) + '</option>'; }).join(''); sk.dispatchEvent(new Event('mk:sync')); };
  var put = function (s, all) { if (all) { t.value = s; } else { var a = t.selectionStart, b = t.selectionEnd; t.value = t.value.slice(0, a) + s + t.value.slice(b); t.selectionStart = t.selectionEnd = a + s.length; } t.focus(); check(); };
  var check = function () {
    var s = t.value.trim(), st = g('[data-xps]'), sv = g('[data-xpg]'), no = false; st.className = 'xpst';
    if (!s) { st.textContent = '式を入力してください'; sv.innerHTML = ''; }
    else try { var v = calc(c, k, S.t.edit, s, null, px), at = k[0] === '@'; st.textContent = at ? '結果：' + show(v, c) : '今の値：' + (+v.toFixed(3)) + '（元の値：' + (+rawOf(c, k, S.t.edit).toFixed(3)) + '）'; sv.style.display = at ? 'none' : ''; sv.innerHTML = at ? '' : plot(s); } catch (e) { no = true; st.textContent = e.message; st.className = 'xpst err'; sv.innerHTML = ''; }
    g('[data-xpo]').disabled = no || !s && !q;
  };
  /* クリップの長さ全体の値の線（うすい線は元の値） */
  var plot = function (s) {
    var f = function (fn) { var o = []; for (var i = 0; i <= 200; i++) { var v = fn(c.start + (cEnd(c) - c.start) * i / 200); o.push(v); } return o; }, A0 = f(function (x) { return rawOf(c, k, x); }), B = f(function (x) { return calc(c, k, x, s, null, px); }), al = A0.concat(B), lo = Math.min.apply(null, al), hi = Math.max.apply(null, al); if (hi - lo < 1e-6) { hi++; lo--; }
    var ln = function (v, col, w) { return '<polyline fill="none" stroke="' + col + '" stroke-width="' + w + '" vector-effect="non-scaling-stroke" points="' + v.map(function (y, i) { return i * 2 + ',' + (60 - (y - lo) / (hi - lo) * 56).toFixed(1); }).join(' ') + '"/>'; };
    var hx = (S.t.edit - c.start) / (cEnd(c) - c.start) * 400; return ln(A0, 'var(--mu)', 1) + ln(B, 'var(--ac)', 1.6) + (hx >= 0 && hx <= 400 ? '<line x1="' + hx + '" x2="' + hx + '" y1="0" y2="64" stroke="var(--tx2)" stroke-width="1" vector-effect="non-scaling-stroke"/>' : '');
  };
  t.addEventListener('input', check); sc.addEventListener('change', fill); g('[data-xpi]').onclick = function () { var x = C(sc.value); if (!x || !sk.value) return; put((x === c ? 'thisLayer' : 'clip("' + x.id + '")') + refTail(sk.value, px || k === '@pos')); };
  if (xy) g('[data-xppx]').onchange = function (e) { px = e.target.checked; check(); };
  [].forEach.call(d.querySelectorAll('[data-xpx]'), function (b) { b.onclick = function () { put(XS[+b.dataset.xpx][1], true); }; });
  g('[data-xpn]').onclick = close; if (q) g('[data-xpd]').onclick = function () { close(); ACT.xpDel(id + '|' + k); };
  var ok = function () { if (g('[data-xpo]').disabled) return; var s = t.value.trim(); close(); mark(); setExpr(c, k, s, px); changed(); }; g('[data-xpo]').onclick = ok;
  t.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ok(); } else if (e.key === 'Escape') { e.preventDefault(); close(); } });
  fill(); check(); t.focus(); t.selectionStart = t.selectionEnd = t.value.length;
}
/* 挿入する形。ピクセル単位のときは、AE と同じ transform から読む */
function refTail(k, px) {
  if (k === '@pos') return '.transform.position'; if (k === '@text') return '.text.sourceText'; var i = { x: 0, y: 1 }[k]; if (px && i != null) return '.transform.position[' + i + ']';
  return /^[A-Za-z]\w*$/.test(k) ? '.' + k : '["' + k + '"]';
}
var HELP = [
  ['value ・ time ・ inPoint ・ outPoint', '式を掛ける前の値、時刻（秒）、クリップの開始・終了'], ['thisComp.width ・ .height ・ .duration ・ .frameDuration', '画面の大きさ、全体の長さ、1 フレームの秒数'], ['thisComp.layer("名前") ・ layer(1)', 'ほかのクリップ。名前か、上からの番号で指定'], ['thisComp.layer(thisLayer, 1)', '1 つ下のクリップ（-1 で 1 つ上）'],
  ['.transform.position ・ .scale ・ .rotation ・ .opacity', 'クリップの位置（ピクセル、左上が 0,0）・拡大率・回転・不透明度'], ['.effect("スライダー制御")("スライダー")', 'エフェクトの値。付けた名前や番号でも指定できる'], ['.text.sourceText', 'テロップの文字'], ['.sourceRectAtTime(time).width', '文字などが映っている範囲（top・left・width・height）'], ['.toComp([x, y]) ・ .fromComp([x, y])', 'クリップの中の位置と、画面の位置の変換'], ['.parent ・ .index ・ .name', '親・番号・名前'],
  ['wiggle(回数, 幅)', '1 秒あたりの回数と幅で揺らす'], ['loopOut("cycle") ・ loopIn( )', '動きの繰り返し。"pingpong" 往復、"offset" 積み重ね、"continue" 延長'], ['valueAtTime(秒) ・ velocityAtTime(秒)', '指定した時刻の値・速さ'], ['key(1).time ・ nearestKey(time).index ・ numKeys', 'キーフレームの時刻・番号・数'], ['smooth(幅, 数)', '急な変化をならす'],
  ['linear(t, 0, 1, 10, 50)', 't が 0〜1 の間に、10 から 50 へ変える（ease・easeIn・easeOut も同じ）'], ['clamp(値, 最小, 最大)', '範囲に収める'], ['random( ) ・ gaussRandom( ) ・ noise( ) ・ seedRandom(番号, true)', '乱数。true を付けると、時間で変わらない'], ['posterizeTime(8)', '1 秒 8 コマの動きにする'], ['length(a, b) ・ normalize(v) ・ lookAt(a, b)', '距離・向き'], ['degreesToRadians( ) ・ radiansToDegrees( )', '角度の変換'],
  ['let ・ function ・ if ・ for ・ Math ・ 配列 ・ 文字列', 'JavaScript と同じ書き方'], ['audio( )', 'その時刻の音の大きさ（0〜1）。このアプリだけの命令'], ['thisComp.marker.key(1).time', 'マーカーの時刻'],
  ['対応していないもの', 'sampleImage、マスクやシェイプのパス、テキストのスタイル、別のコンポジション、外部ファイルの読み込み'],
];

export function init() {
  addEventListener('pointerdown', onDown, true);
  var at = function (v) { var j = v.indexOf('|'); return { c: C(v.slice(0, j)), id: v.slice(0, j), k: v.slice(j + 1) }; }, edit = function (v, fn) { var a = at(v); if (!a.c) return; if (T(a.c.tr).lock) return toast('トラックがロックされています'); mark(); fn(a.c, a.k); changed(); };
  Object.assign(ACT, {
    xpMenu: function (v) {
      var a = at(v), q = a.c && exprInfo(a.c, a.k, S.t.edit), b = document.querySelector('[data-whip="' + CSS.escape(v) + '"]'), r = b && b.getBoundingClientRect(); if (!a.c) return;
      if (!q && !CLIPX) return openExpr(a.id, a.k);
      openCx(r ? r.left : 200, r ? r.bottom + 2 : 200, [['式を編集…', 'xpEdit@' + v]].concat(q ? [[q.on ? '式を無効にする' : '式を有効にする', 'xpOnOff@' + v]].concat(a.k === '@text' ? [] : [['キーフレームに変換', 'xpBake@' + v, '', '', !!q.err]], ['-', ['式をコピー', 'xpCopy@' + v]]) : [], CLIPX ? [['式を貼り付け', 'xpPaste@' + v]] : [], q ? ['-', ['式を削除', 'xpDel@' + v]] : []));
    },
    xpEdit: function (v) { var a = at(v); openExpr(a.id, a.k); },
    xpOnOff: function (v) { edit(v, function (c, k) { var o = Object.assign({}, c.xpo); if (o[k]) delete o[k]; else o[k] = 1; if (Object.keys(o).length) c.xpo = o; else delete c.xpo; }); },
    xpBake: function (v) { edit(v, function (c, k) { exprToKf(c, k); }); toast('キーフレームに変換しました'); },
    xpCopy: function (v) { var a = at(v); CLIPX = a.c.xpr[a.k]; CLIPU = inPx(a.c, a.k); toast('式をコピーしました'); },
    xpPaste: function (v) { edit(v, function (c, k) { setExpr(c, k, CLIPX, CLIPU); }); },
    xpDel: function (v) { edit(v, function (c, k) { setExpr(c, k, ''); }); },
  });
}
