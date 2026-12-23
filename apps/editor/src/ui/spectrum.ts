// @ts-nocheck
/* ================================================================
   選ぶ欄（Adobe Spectrum の Picker 風）：画面のすべての <select> を、独自のボタンと一覧に置き換えて見せる。
   中身の <select> は残して隠し、選んだら値を入れて change を送る（これまでの処理はそのまま動く）。
   画面を描き直すたびに新しい <select> を見つけて置き換える
   ================================================================ */
var OPEN = null;
var CHEV = '<svg class="spkc" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var CHECK = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.5 4.8 9 10 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function labelOf(sel) { var o = sel.options[sel.selectedIndex]; return o ? o.text : ''; }
export function sync(sel) {
  var b = sel._spk; if (!b) return;
  /* 変わったときだけ書く（書くと MutationObserver が動くため） */
  var l = b.querySelector('.spkl'), t = labelOf(sel); if (l.textContent !== t) l.textContent = t;
  if (b.disabled !== sel.disabled) b.disabled = sel.disabled;
}
function enhance(sel) {
  if (sel._spk || sel.multiple || sel.size > 1) return;
  var b = document.createElement('button');
  b.type = 'button'; b.className = 'spk' + (sel.className ? ' ' + sel.className.replace(/\binp\b/, '').trim() : '');
  b.setAttribute('aria-haspopup', 'listbox'); b.setAttribute('aria-expanded', 'false');
  if (sel.getAttribute('aria-label')) b.setAttribute('aria-label', sel.getAttribute('aria-label'));
  if (sel.id) { b.id = sel.id + '-spk'; }
  b.style.cssText = sel.style.cssText;
  b.innerHTML = '<span class="spkl"></span>' + CHEV;
  sel._spk = b; b._sel = sel; sel.setAttribute('data-spk', ''); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
  sel.parentNode.insertBefore(b, sel.nextSibling);
  sync(sel);
  b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (OPEN && OPEN.sel === sel) close(); else open(sel); });
  b.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(sel); } });
  /* 値が中から変わったとき（描き直し・プログラム）にも表示を合わせる */
  sel.addEventListener('change', function () { sync(sel); });
}

function close(focusBtn) {
  if (!OPEN) return; var o = OPEN; OPEN = null;
  o.pop.remove(); o.sel._spk && o.sel._spk.setAttribute('aria-expanded', 'false');
  removeEventListener('pointerdown', o.out, true); removeEventListener('keydown', o.key, true); removeEventListener('resize', o.rs); removeEventListener('scroll', o.rs, true);
  if (focusBtn && o.sel._spk && o.sel._spk.isConnected) o.sel._spk.focus();
}
function choose(sel, i) {
  if (sel.selectedIndex !== i) {
    sel.selectedIndex = i;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  sync(sel); close(true);
}
function open(sel) {
  close();
  var b = sel._spk; if (!b || b.disabled) return;
  var pop = document.createElement('div'); pop.className = 'spkpop'; pop.setAttribute('role', 'listbox');
  if (sel.getAttribute('aria-label')) pop.setAttribute('aria-label', sel.getAttribute('aria-label'));
  var html = '';
  [].forEach.call(sel.children, function (n) {
    var add = function (o) { var i = [].indexOf.call(sel.options, o), on = i === sel.selectedIndex; html += '<div class="spki' + (on ? ' on' : '') + (o.disabled ? ' dis' : '') + '" role="option" aria-selected="' + on + '" data-i="' + i + '"><span>' + o.text.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span>' + (on ? CHECK : '') + '</div>'; };
    if (n.tagName === 'OPTGROUP') { html += '<div class="spkg">' + n.label + '</div>'; [].forEach.call(n.children, add); } else add(n);
  });
  /* 一覧の文字の大きさと行の高さを、選ぶ欄に合わせる（小さい欄から大きい一覧が出ないように） */
  var bl = b.querySelector('.spkl') || b, bh = b.offsetHeight;
  pop.style.fontSize = getComputedStyle(bl).fontSize; pop.style.setProperty('--spkh', Math.max(22, Math.min(30, Math.round(bh * 0.8))) + 'px');
  pop.innerHTML = html; document.body.appendChild(pop);
  var place = function () {
    var r = b.getBoundingClientRect(), w = Math.max(r.width, pop.scrollWidth > 0 ? Math.min(360, pop.scrollWidth + 2) : r.width), h = Math.min(pop.scrollHeight, 320);
    pop.style.minWidth = r.width + 'px'; pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
    var below = innerHeight - r.bottom - 8, top = below >= h || below >= r.top ? r.bottom + 4 : Math.max(8, r.top - h - 4);
    pop.classList.toggle('up', top < r.top); /* 上に開くときは、動きも上向き */
    pop.style.top = top + 'px'; pop.style.maxHeight = Math.max(120, top > r.top ? below - 4 : r.top - 12) + 'px';
  };
  place();
  var items = [].slice.call(pop.querySelectorAll('.spki:not(.dis)')), cur = pop.querySelector('.spki.on') || items[0];
  var hl = function (el) { items.forEach(function (x) { x.classList.toggle('hl', x === el); }); cur = el; if (el) el.scrollIntoView({ block: 'nearest' }); };
  hl(cur);
  pop.addEventListener('pointermove', function (e) { var it = e.target.closest('.spki:not(.dis)'); if (it && it !== cur) hl(it); });
  pop.addEventListener('click', function (e) { var it = e.target.closest('.spki:not(.dis)'); if (it) choose(sel, +it.dataset.i); });
  var o = OPEN = { sel: sel, pop: pop };
  o.out = function (e) { if (!pop.contains(e.target) && e.target !== b && !b.contains(e.target)) close(); };
  o.key = function (e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); var i = items.indexOf(cur) + (e.key === 'ArrowDown' ? 1 : -1); hl(items[Math.max(0, Math.min(items.length - 1, i))]); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (cur) choose(sel, +cur.dataset.i); }
    else if (e.key === 'Tab') close();
    else if (e.key.length === 1) { var k = e.key.toLowerCase(), f = items.filter(function (x) { return x.textContent.toLowerCase().indexOf(k) === 0; })[0]; if (f) hl(f); }
  };
  o.rs = function (e) { if (e && e.target && pop.contains(e.target)) return; close(); };
  addEventListener('pointerdown', o.out, true); addEventListener('keydown', o.key, true); addEventListener('resize', o.rs); addEventListener('scroll', o.rs, true);
  b.setAttribute('aria-expanded', 'true');
}

function scan(root) {
  [].forEach.call((root || document).querySelectorAll('select:not([data-spk])'), enhance);
  /* 置き換えた欄の表示を、中の値に合わせる（描き直しで selected が変わったときなど） */
  [].forEach.call(document.querySelectorAll('select[data-spk]'), sync);
}

export function init() {
  var pending = false;
  /* 選ぶ欄の一覧（.spkpop）や、置き換えたボタンの中の変化では動かない */
  var mo = new MutationObserver(function (list) {
    if (pending) return;
    var need = list.some(function (m) { var t = m.target; return !(t.closest && t.closest('.spk,.spkpop')); });
    if (!need) return;
    pending = true; requestAnimationFrame(function () { pending = false; scan(); });
  });
  mo.observe(document.body, { childList: true, subtree: true });
  scan();
}
