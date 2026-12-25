// @ts-nocheck
/* ================================================================
   台本ページ：同じ台本を開いているほかのメンバーのカーソル。やり取りの形は Scenario Writer と同じ（core/swDoc.ts の peers・setMe）
   - 送るのは、ほかのメンバーがいて、この画面を操作しているあいだだけ（最後の操作から 3 分まで。それまでは 25 秒ごとに「いること」を知らせる）
   ================================================================ */
import { h } from './util';

var COLORS = ['#e5484d', '#3e9b4f', '#0090ff', '#f76b15', '#8e4ec6', '#12a594', '#d6409f', '#ad7f58'];
var D = null, ME = null, last = '', T = 0, act = 0, sent = 0, LAY = null, MIR = null, RAF = 0;
export function curColor(s) { var x = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return COLORS[Math.abs(x) % COLORS.length]; }
/** 使う文書と、自分（{ uid, name }）。ページを離れたら null */
export function curUse(d, me) { if (d !== D) { D = d; last = ''; } ME = me; if (D && ME) { act = act || Date.now(); send(); } curDraw(); }
function send(force) {
  if (!D || !ME) return; var a = document.activeElement, k = a && a.dataset && a.dataset.sw, cur = null;
  if (k && a.closest('#swBody')) {
    k = k.split('|'); cur = { sec: k[0], id: k[1] || null, f: k[2] };
    if (a.selectionStart != null && D.get(k[0], k[1], k[2]) === a.value) { var s = D.rel(k[0], k[1], k[2], a.selectionStart); if (s) { cur.a = s; cur.h = D.rel(k[0], k[1], k[2], a.selectionEnd); } }
  }
  var j = JSON.stringify([ME.uid, ME.name, cur]); if (j === last && !force) return; last = j; sent = Date.now(); D.setMe({ name: ME.name || '名前なし', uid: ME.uid, color: curColor(ME.uid), cur: cur });
}
function soon() { act = Date.now(); if (D && !T) T = setTimeout(function () { T = 0; send(); }, 250); }
export function curDraw() { if (!RAF) RAF = requestAnimationFrame(function () { RAF = 0; paint(); }); }

var CP = ['boxSizing', 'width', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontStyle', 'fontWeight', 'fontSize', 'lineHeight', 'fontFamily', 'letterSpacing', 'wordBreak', 'overflowWrap', 'tabSize'];
/* 欄の中の i 文字目の場所（画面の座標） */
function caret(el, i, z) {
  var cs = getComputedStyle(el), ta = el.tagName === 'TEXTAREA'; if (!MIR) { MIR = document.createElement('div'); MIR.setAttribute('aria-hidden', 'true'); MIR.setAttribute('data-noi18n', ''); MIR.style.cssText = 'position:fixed;visibility:hidden;left:-9999px;top:0;border-style:solid'; document.body.appendChild(MIR); }
  CP.forEach(function (p) { MIR.style[p] = cs[p]; }); MIR.style.whiteSpace = ta ? 'pre-wrap' : 'pre'; if (ta) MIR.style.width = el.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) + 'px';
  MIR.textContent = el.value.slice(0, i); var s = document.createElement('span'); s.textContent = el.value.slice(i) || '.'; MIR.appendChild(s);
  var r = el.getBoundingClientRect(), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
  return { x: r.left + (s.offsetLeft + parseFloat(cs.borderLeftWidth) - el.scrollLeft) * z, y: ta ? r.top + (s.offsetTop + parseFloat(cs.borderTopWidth) - el.scrollTop) * z : r.top + (r.height - lh * z) / 2, h: lh * z };
}
function paint() {
  var b = document.getElementById('swBody'), L = [], now = Date.now(); if (LAY && (!b || !D)) { LAY.remove(); LAY = null; } if (!b || !D) return;
  D.peers.forEach(function (p, id) { if (now - p.at > 600000) D.peers.delete(id); else if (p.st && p.st.cur && p.st.name && now - p.at < 200000) L.push(p.st); });
  if (!L.length) { if (LAY) { LAY.remove(); LAY = null; } return; }
  if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
  if (!LAY) { LAY = document.createElement('div'); LAY.className = 'swcl'; LAY.setAttribute('aria-hidden', 'true'); LAY.setAttribute('data-noi18n', ''); } if (LAY.parentNode !== b) b.appendChild(LAY);
  LAY.style.width = LAY.style.height = '0'; var w = b.scrollWidth, t = b.scrollHeight; LAY.style.width = w + 'px'; LAY.style.height = t + 'px';
  var o = b.getBoundingClientRect(), z = b.offsetWidth ? o.width / b.offsetWidth : 1, out = ''; /* z：画面の表示の倍率（CSS の zoom） */
  var X = function (x) { return ((x - o.left) / z - b.clientLeft + b.scrollLeft).toFixed(1); }, Y = function (y) { return (y - o.top) / z - b.clientTop + b.scrollTop; };
  L.forEach(function (st) {
    var c = st.cur, el = b.querySelector('[data-sw="' + CSS.escape([c.sec, c.id || '', c.f].join('|')) + '"]'); if (!el) return; if (!el.offsetParent) el = el.parentNode; if (!el || !el.offsetParent) return;
    var col = /^#[0-9a-f]{6}$/i.test(st.color || '') ? st.color : '#888888', r = el.getBoundingClientRect(), at = c.a && el.value != null ? D.abs(c.a) : null;
    out += '<i class="swcb" style="left:' + X(r.left - 1) + 'px;top:' + Y(r.top - 1).toFixed(1) + 'px;width:' + ((r.width + 2) / z).toFixed(1) + 'px;height:' + ((r.height + 2) / z).toFixed(1) + 'px;border-color:' + col + '"></i>';
    if (at != null) { var q = caret(el, Math.min(at, el.value.length), z); if (q.x >= r.left - 1 && q.x <= r.right + 1 && q.y >= r.top - 2 && q.y + q.h <= r.bottom + 3) out += '<i class="swcc" style="left:' + X(q.x - 1) + 'px;top:' + Y(q.y).toFixed(1) + 'px;height:' + (q.h / z).toFixed(1) + 'px;background:' + col + '"></i>'; }
    out += '<b class="swcn" style="left:' + X(r.right + 1) + 'px;top:' + Math.max(0, Y(r.top) - 17).toFixed(1) + 'px;background:' + col + '">' + h(st.name) + '</b>';
  });
  if (LAY.innerHTML !== out) LAY.innerHTML = out;
}
export function init() {
  ['selectionchange', 'focusin', 'focusout', 'input', 'pointerdown'].forEach(function (n) { document.addEventListener(n, function () { if (D) soon(); }); });
  document.addEventListener('scroll', function () { if (LAY) curDraw(); }, true); addEventListener('resize', function () { if (LAY) curDraw(); });
  setInterval(function () { if (!D) return; if (LAY) curDraw(); if (D.peers.size && !document.hidden && Date.now() - act < 180000 && Date.now() - sent > 24000) send(true); }, 5000);
}
