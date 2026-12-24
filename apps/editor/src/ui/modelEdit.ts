// @ts-nocheck
/* ================================================================
   モデルを編集：材質ごとに、表示・色・画像・輪郭線などを変える画面（段階 E1）。
   - 変更は素材に差分で持つ（core/modelEdit.ts）。元のファイルは変わらず、同じ素材を使うクリップ全部に効く
   - 数値・色・選ぶ欄は、インスペクタと同じ部品を使う（クリップの代わりに matHost を渡す）
   - 中央の絵は、変わったときだけ描く。クリックで選ぶのと、選んだ所の青い線は、材質の番号を描いた絵から作る
   ================================================================ */
import { M, P } from './project';
import { S } from './state';
import { AFTER } from './engine';
import { A, btn, fsec, h, kv } from './util';
import { MATHOST } from './deco';
import { colorRow, licRows, numRow, pickBtn } from './pages/edit';
import { ask, infoDlg, toast } from './menus';
import { changed, mark } from './store';
import { draw } from './render';
import { triText } from './glb';
import { three, threeReady } from './three/load';
import { modelItems, modelParts } from './three/model';
import { render3 } from './three/render';
import { BASE_H, camDist, layerMat, mul } from '../core/scene3';
import { MT_KEYS, TOONS, drawOrder, editOf, editedKeys, matHost } from '../core/modelEdit';
import { exKey, exLabel } from '../core/vrm3';

var VIEWS = [['front', '正面', 0, 0], ['quarter', '斜め前', -28, -8], ['side', '横', -90, 0], ['back', '後ろ', 180, 0], ['top', '上', 0, -60]], RY0 = 0;
var EYE = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M1.5 10C3.6 6.4 6.6 4.6 10 4.6s6.4 1.8 8.5 5.4c-2.1 3.6-5.1 5.4-8.5 5.4S3.6 13.6 1.5 10z" fill="currentColor"/><circle cx="10" cy="10" r="3.2" fill="var(--bg1)"/><circle cx="10" cy="10" r="1.5" fill="currentColor"/></svg>';
var U = null; /* { ids, w, h } 選ぶための絵 */

var med = function () { return S.mde && M(S.mde.m); };
var parts = function (m) { var L = three(); return L ? modelParts(L, m) : null; };
/* ---------- 値の読み書き（インスペクタの部品が、クリップの代わりに使う） ---------- */
MATHOST.get = function (id) { var a = String(id).split(':'), i = +a[a.length - 1], m = M(a.slice(1, -1).join(':')), ps = m && parts(m); return ps && ps.list[i] ? matHost(m, i, ps.list[i].base) : null; };

/* ---------- 開く・閉じる ---------- */
export function openModelEdit(id) {
  var m = M(id); if (!m || !m.glb) return;
  S.mde = { m: id, sel: 0, q: '', ry: VIEWS[1][2], rx: VIEWS[1][3], v: 'quarter', z: 1, px: 0, py: 0, solo: false, ex: '' }; TH.key = ''; U = null; draw();
  threeReady().then(function () { if (S.mde) full(); }, function () { toast('この環境では 3D を表示できません（WebGL が使えません）'); });
}
export function closeModelEdit() { if (!S.mde) return; S.mde = null; U = null; draw(); }

/* ---------- 画面 ---------- */
function swOf(p, e) { if (e && e.mtI === '-') return e.mtC || p.base.mtC; if (!e || !e.mtC) return p.sw; var c = function (x) { return [1, 3, 5].map(function (i) { return parseInt(x.slice(i, i + 2), 16); }); }, s = c(p.sw), a = c(p.base.mtC), b = c(e.mtC); return p.pic ? '#' + s.map(function (x, i) { return ('0' + Math.min(255, Math.round(x * b[i] / Math.max(1, a[i]))).toString(16)).slice(-2); }).join('') : e.mtC; }
/* 名前のない材質は「材質 3」と表示するので、訳せるようにする */
function noT(p, e) { return p.auto && !(e && e.mtN) ? '' : ' data-noi18n'; }
function rowsHtml(m, ps) {
  var q = S.mde.q.trim().toLowerCase(), L = ps.list.filter(function (p) { var e = editOf(m, p.i); return !q || (String(e && e.mtN || '') + '\n' + p.n).toLowerCase().indexOf(q) >= 0; });
  return L.map(function (p) { var e = editOf(m, p.i), n = e && e.mtN || p.n, off = e && e.mtH;
    return '<div class="mdr li' + (p.i === S.mde.sel ? ' selr' : '') + (off ? ' off' : '') + '" role="button" tabindex="0" aria-pressed="' + (p.i === S.mde.sel) + '"' + A('mdeSel', p.i) + '><button class="mdeye" aria-label="' + (off ? '表示する' : '非表示にする') + '" title="' + (off ? '表示する' : '非表示にする') + '"' + A('mdeEye', p.i) + '>' + EYE + '</button><i class="mdsw" style="background:' + swOf(p, e) + '"></i><span class="x"' + noT(p, e) + '>' + h(n) + '</span><span class="mdst">' + (off ? '非表示' : e ? '変更あり' : '') + '</span></div>'; }).join('') || '<div class="mu" style="padding:16px">該当する材質はありません</div>';
}
function chkRow(c, label, key, inv) { return '<label class="mdck"><input type="checkbox" data-in="mdeChk" data-cid="' + c.id + '" data-k="' + key + '"' + (inv ? ' data-inv' : '') + ((inv ? !+c[key] : +c[key]) ? ' checked' : '') + '><span>' + label + '</span></label>'; }
function selRow(c, label, key, list, cur) { return '<div class="fg"><span>' + label + '</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="' + key + '" aria-label="' + label + '">' + list.map(function (x) { return '<option value="' + h(x[0]) + '"' + (String(x[0]) === String(cur) ? ' selected' : '') + '>' + h(x[1]) + '</option>'; }).join('') + '</select></div>'; }
function valTxt(k, v, c) {
  if (k === 'mtH') return +v ? '非表示' : '表示'; if (k === 'mtD' || k === 'mtL') return +v ? 'オン' : 'オフ'; if (k === 'mtP') return v + ' 番目'; if (k === 'mtO' || k === 'mtG' || k === 'mtLW') return v + '%';
  if (k === 'mtT') return (TOONS.find(function (x) { return x[0] === v; }) || TOONS[0])[1]; if (k === 'mtI') return v === '-' ? 'なし' : v ? (M(v) || { n: '見つかりません' }).n : 'もとのまま'; return String(v);
}
function formHtml(m, ps) {
  var p = ps.list[S.mde.sel]; if (!p) return ''; var c = matHost(m, p.i, p.base), e = editOf(m, p.i) || {}, n = ps.list.length, ord = drawOrder(m, n), at = ord ? ord.indexOf(p.i) : p.i, nos = [], pics = P.media.filter(function (x) { return x.k === '画像' && x.url && !x.glb && !x.psd; });
  for (var i = 1; i <= n; i++) nos.push([i, i + ' 番目']);
  var r = fsec('mdeA', '基本', null, '<div class="fg"><span>名前</span><input class="inp" data-in="mdeName" data-cid="' + c.id + '" value="' + h(c.mtN) + '" aria-label="名前" maxlength="60" data-noi18n></div>' + chkRow(c, '表示する', 'mtH', 1) + chkRow(c, '裏側も表示する', 'mtD') + numRow('不透明度', c, 'mtO') + (n > 1 ? selRow(c, '重ねる順番', 'mtP', nos, at + 1) : ''));
  if (p.k !== 'other') r += fsec('mdeB', '色と画像', null, colorRow('色', c, 'mtC') + (p.k === 'mt' ? colorRow('影の色', c, 'mtS') : '') +
    selRow(c, '画像', 'mtI', [['', 'もとのまま'], ['-', 'なし']].concat(pics.map(function (x) { return [x.id, x.n]; })), c.mtI) + pickBtn(c, 'mtI') +
    (p.k === 'mt' || p.k === 'mmd' ? selRow(c, 'トゥーン', 'mtT', TOONS, c.mtT) : '') + (p.k === 'mt' ? '' : numRow('つや', c, 'mtG')));
  if (p.line) r += fsec('mdeC', '輪郭線', null, chkRow(c, '輪郭線を表示する', 'mtL') + (+c.mtL ? colorRow('色', c, 'mtLC') + numRow('太さ', c, 'mtLW') : ''));
  var ks = MT_KEYS.filter(function (x) { return e[x[0]] != null; });
  return r + fsec('mdeD', '変更の記録', null, ks.length ? ks.map(function (x) { var k = x[0], nt = k === 'mtN' || k === 'mtI' && e[k] !== '-', t = function (v) { return '<span' + (nt && v ? ' data-noi18n' : '') + '>' + h(valTxt(k, v, c)) + '</span>'; }; return kv(x[1], t(p.base[k]) + ' → ' + t(e[k])); }).join('') + '<div class="row" style="justify-content:flex-end;padding:8px 12px">' + btn('この材質を元に戻す', 'mdeReset', p.i, 's') + '</div>' : '<p class="mu" style="margin:0 12px">変更はありません</p>');
}
function noMod(m) { var x = m.glb.vrm, L = x && x.lic || []; return L.some(function (q) { return (q[0] === '改変' || q[0] === '改造') && /禁止/.test(q[1]) || q[0] === 'ライセンス' && /ND/.test(q[1]); }); }
function exs(m) { var x = m.glb.vrm; if (!x || !x.ex) return []; var hit = ['happy', '笑い', 'にこり', 'blink', 'まばたき', 'angry', '怒り', 'sad', '困る', 'surprised', 'びっくり', 'relaxed', 'ウィンク', 'blinkLeft', 'あ', 'aa'].filter(function (n) { return x.ex.indexOf(n) >= 0; }); return hit.concat(x.ex.filter(function (n) { return hit.indexOf(n) < 0; })).slice(0, 7); }
function html(m, ps) {
  var g = m.glb, x = g.vrm, p = ps && ps.list[S.mde.sel], e = p && editOf(m, p.i), v = S.mde, ex = exs(m);
  return '<div class="mdbar"><b>モデルを編集</b><span class="x" data-noi18n>' + h(m.n) + '</span><span class="mu">もとのファイルは変更されません</span>' + (noMod(m) ? '<span class="t-wn">改変が禁止されているモデルです。利用条件を確認してください</span>' : '') + '<span class="grow"></span>' + (x ? btn('利用条件', 'mdeLic', '', 's') : '') + btn('すべて元に戻す', 'mdeAll', '', 's' + (editedKeys(m).length ? '' : ' dis')) + btn('完了', 'mdeDone', '', 's pri') + '</div>' +
    '<div class="mdbody"><div class="pn l mdl"><div class="ph">材質</div><div style="padding:8px"><input class="inp" type="search" placeholder="材質を検索" aria-label="材質を検索" data-in="mdeQ" value="' + h(v.q) + '" style="width:100%"></div><div class="scroll" data-mdrows>' + (ps ? rowsHtml(m, ps) : '') + '</div><div class="mdft mu">' + (ps ? '材質 ' + ps.list.length : '') + (x && x.ex && x.ex.length ? '　表情 ' + x.ex.length : '') + '　三角形 ' + triText(g.tri) + '</div></div>' +
    '<div class="pc mdc"><div class="mdtb"><select class="inp" data-in="mdeView" aria-label="向き">' + (v.v ? '' : '<option value="" selected>自由な向き</option>') + VIEWS.map(function (q) { return '<option value="' + q[0] + '"' + (q[0] === v.v ? ' selected' : '') + '>' + q[1] + '</option>'; }).join('') + '</select>' + btn('全体を表示', 'mdeFit', '', 's') + '<button class="b s' + (v.solo ? ' on' : '') + '" aria-pressed="' + v.solo + '"' + A('mdeSolo') + '>選んだ材質だけ表示</button><span class="grow"></span><span class="mu mdhint">モデルをクリックして選択／ドラッグで回転／ホイールで拡大</span></div>' +
    '<div class="mdv" data-mdv><canvas data-mdcv tabindex="0" aria-label="モデル"></canvas>' + (ps ? p ? '<span class="mdbg">選択中：<span' + noT(p, e) + '>' + h(e && e.mtN || p.n) + '</span></span>' : '' : '<span class="mdbg">' + (m.missing ? 'ファイルが見つかりません' : '読み込み中…') + '</span>') + '</div>' +
    (ex.length ? '<div class="mdex"><span class="mu">表情の確認</span>' + [''].concat(ex).map(function (n) { return '<button class="mdth' + (v.ex === n ? ' on' : '') + '" aria-pressed="' + (v.ex === n) + '"' + A('mdeEx', n) + '><canvas width="240" height="150" data-mdth="' + h(n) + '"></canvas><span' + (n && exLabel(n) === n ? ' data-noi18n' : '') + '>' + (n ? h(exLabel(n)) : 'ふつう') + '</span></button>'; }).join('') + '</div>' : '') + '</div>' +
    '<div class="pn r mdr2"><div class="ph">材質' + (p ? '：<span class="x"' + noT(p, e) + '>' + h(e && e.mtN || p.n) + '</span>' : '') + '</div><div class="scroll">' + (ps ? formHtml(m, ps) : '') + '</div></div></div>';
}

/** draw() の最後に呼ぶ：開いていれば描き直し、閉じていれば片付ける */
export function modelEditDraw() {
  var el = document.getElementById('mded'), m = med(); if (S.mde && !m) S.mde = null; document.body.classList.toggle('mdeon', !!S.mde);
  if (!S.mde) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('main'); el.id = 'mded'; document.getElementById('page').after(el); wire(el); }
  full();
}
function full() {
  var el = document.getElementById('mded'), m = med(); if (!el || !m) return; var L = three(), ps = parts(m);
  if (ps && !ps.list[S.mde.sel]) S.mde.sel = 0; if (ps) ps.list.forEach(function (p) { p.auto = p.n === '材質 ' + (p.i + 1); });
  var f = document.activeElement, d = el.contains(f) && f.dataset, key = d && ('[data-in="' + (d.in || '') + '"][data-k="' + (d.k || '') + '"]'), qk = d && d.in === 'mdeQ', cv = el.querySelector('[data-mdcv]'), fc = f === cv, sc = [].map.call(el.querySelectorAll('.scroll'), function (x) { return x.scrollTop; }), pos = qk && f.selectionStart, ac = d && d.a && [d.a, d.v];
  var th = {}; el.querySelectorAll('[data-mdth]').forEach(function (x) { th[x.dataset.mdth] = x; });
  el.innerHTML = html(m, ps);
  /* 絵は作り直さず、前のものを使う（ちらつかない・ドラッグが途切れない） */
  if (cv) el.querySelector('[data-mdcv]').replaceWith(cv); el.querySelectorAll('[data-mdth]').forEach(function (x) { if (th[x.dataset.mdth]) x.replaceWith(th[x.dataset.mdth]); });
  el.querySelectorAll('.scroll').forEach(function (x, i) { x.scrollTop = sc[i] || 0; });
  var n = fc ? cv : qk ? el.querySelector('[data-in="mdeQ"]') : d && d.in && d.k ? el.querySelector(key) : ac ? [].find.call(el.querySelectorAll('[data-a="' + ac[0] + '"]'), function (x) { return x.dataset.v === ac[1]; }) : null; if (n) { S.rgMark = Date.now(); /* 描き直しただけなので、元に戻すの記録を増やさない */ n.focus({ preventScroll: true }); if (qk) n.setSelectionRange(pos, pos); }
  paint(); thumbs();
}
/* 数値や色を動かしている間は、絵だけを描く。止まったら、一覧と記録も新しくする */
var SOFT = 0, DOWN = false;
function soft() { clearTimeout(SOFT); SOFT = setTimeout(function () { if (!S.mde) return; if (DOWN || document.querySelector('.cpkpop,.spkpop,#mded .hotin')) return soft(); var f = document.activeElement; if (f && f.dataset && f.dataset.in === 'mdeName') return; full(); }, 220); }
AFTER.push(function () { if (S.mde && document.getElementById('mded')) { paint(); soft(); } });

/* ---------- 中央の絵 ---------- */
var RAF = 0;
function paint() { if (RAF) return; RAF = requestAnimationFrame(function () { RAF = 0; render(); }); }
var fov0 = 2 * Math.atan(BASE_H / 2 / camDist(16 / 9)) * 180 / Math.PI;
/* モデルを、いまの向き・拡大で描く。o：{ ids 番号の絵にするときの選んだ材質, solo, ex 表情, ry, rx, z, px, py } */
function shot(L, m, W, H, o) {
  var c = { id: 'mde', type: 'media', md: 'glb', m: m.id, mdS: 900, mdA: -1, vrB: 'off', vrW: 0, start: 0, in: 0, out: 9e5 }; if (o.ex) c[exKey(o.ex)] = 100;
  var cam = { pos: [0, 0, -camDist(16 / 9)], at: [0, 0, 0], roll: 0, fov: 2 * Math.atan(Math.tan(fov0 / 2 * Math.PI / 180) / o.z) * 180 / Math.PI };
  var its = modelItems(L, c, 0, W, H, { c: c, t: 0, cam: cam, lit: null, key: 'mde', exact: 1, ids: o.ids, solo: o.solo, redraw: function () { if (S.mde) full(); }, fail: function (x, e) { toast(String(e && e.message || e)); } }); if (!its.length) return null;
  var R = mul(layerMat({ x: 0, y: 0, scale: 100, rot: 0, rx: o.rx, ry: 0 }, 0, W / H), layerMat({ x: 0, y: 0, scale: 100, rot: 0, rx: 0, ry: o.ry }, 0, W / H)); R = R.slice(); R[3] += o.px; R[7] += o.py;
  its.forEach(function (it) { it.mat = mul(R, it.mat); }); return render3(L, its, cam, W, H, null);
}
function render() {
  var m = med(), L = three(), v = S.mde, cv = document.querySelector('#mded [data-mdcv]'); if (!m || !L || !cv) return; var b = cv.parentElement.getBoundingClientRect(), k = Math.min(window.devicePixelRatio || 1, 2, 1600 / Math.max(b.width, b.height, 1)), W = Math.max(2, Math.round(b.width * k)), H = Math.max(2, Math.round(b.height * k));
  var o = { rx: v.rx, ry: v.ry, z: v.z, px: v.px, py: v.py, ex: v.ex, solo: v.solo ? v.sel : null }, ready = !!parts(m), im = shot(L, m, W, H, o); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  var x = cv.getContext('2d'); x.clearRect(0, 0, W, H); if (!im) return; x.drawImage(im, 0, 0); if (!ready) { setTimeout(full, 0); return; }
  /* 番号の絵：選ぶため・選んだ所の縁取り */
  var im2 = shot(L, m, W, H, Object.assign({ ids: v.sel }, o)); if (!im2) return; var t = document.createElement('canvas'); t.width = W; t.height = H; var y = t.getContext('2d', { willReadFrequently: true }); y.drawImage(im2, 0, 0); var D = y.getImageData(0, 0, W, H); U = { d: D.data, w: W, h: H };
  if (v.solo) return; var w = Math.max(1, Math.round(k * 1.6)), E = edge(D.data, W, H, w), q = new ImageData(E, W, H); y.putImageData(q, 0, 0); x.drawImage(t, 0, 0);
}
/* 選んだ材質（B が濃い所）の内側の縁を、青で描く */
function edge(d, W, H, w) {
  var n = W * H, a = new Uint8Array(n), r = new Uint8ClampedArray(n * 4), i, x, y; for (i = 0; i < n; i++) a[i] = d[i * 4 + 2] > 127 ? 1 : 0;
  for (y = 0; y < H; y++) for (x = 0; x < W; x++) { i = y * W + x; if (!a[i]) continue; var out = 0; for (var j = 1; j <= w && !out; j++) out = x < j || x >= W - j || y < j || y >= H - j || !a[i - j] || !a[i + j] || !a[i - j * W] || !a[i + j * W]; if (out) { i *= 4; r[i] = 30; r[i + 1] = 110; r[i + 2] = 255; r[i + 3] = 255; } }
  return r;
}
function hit(e, cv) {
  if (!U) return -1; var b = cv.getBoundingClientRect(), x = Math.round((e.clientX - b.left) / b.width * U.w), y = Math.round((e.clientY - b.top) / b.height * U.h), n = {}, best = -1;
  for (var j = -2; j <= 2; j++) for (var i = -2; i <= 2; i++) { var u = x + i, w = y + j; if (u < 0 || w < 0 || u >= U.w || w >= U.h) continue; var p = (w * U.w + u) * 4; if (U.d[p + 3] < 255) continue; var id = U.d[p] + (U.d[p + 1] << 8) - 1; n[id] = (n[id] || 0) + (i || j ? 1 : 3); if (best < 0 || n[id] > n[best]) best = id; }
  return best;
}
/* ---------- 表情の確認 ---------- */
var TH = { key: '', t: 0 };
function thumbs() {
  var m = med(), L = three(), el = document.getElementById('mded'); if (!m || !L || !el || !parts(m)) return; var key = m.id + JSON.stringify(editedKeys(m).map(function (k) { return [k, m[k]]; })) + P.media.length; if (TH.key === key) return; TH.key = key; clearTimeout(TH.t);
  var L0 = [].slice.call(el.querySelectorAll('[data-mdth]')), g = m.glb, s = 900 / Math.max(g.x, g.y, g.z), hh = g.y * s, z = BASE_H / (hh * 0.24), py = hh / 2 - hh * 0.105;
  (function step() { var c = L0.shift(); if (!c || !S.mde || !med() || TH.key !== key) return; var im = shot(L, med(), 240, 150, { rx: 0, ry: RY0 - 12, z: z, px: 0, py: py, ex: c.dataset.mdth, solo: null }); if (im) { var x = c.getContext('2d'); x.clearRect(0, 0, 240, 150); x.drawImage(im, 0, 0); } TH.t = setTimeout(step, 0); })();
}

/* ---------- 操作 ---------- */
function setSel(i) { if (S.mde.sel === i) return; S.mde.sel = i; full(); var r = document.querySelector('#mded .mdr.selr'); if (r) r.scrollIntoView({ block: 'nearest' }); }
function wire(el) {
  addEventListener('pointerup', function () { DOWN = false; }, true); el.addEventListener('pointerdown', function (e) {
    DOWN = true; var cv = e.target.closest('[data-mdcv]'); if (!cv || e.button > 2) return; e.preventDefault(); cv.focus(); var x0 = e.clientX, y0 = e.clientY, v = S.mde, a = [v.ry, v.rx, v.px, v.py], mv = false, pan = e.button > 0 || e.shiftKey, id = e.pointerId; try { cv.setPointerCapture(id); } catch (x) {}
    var go = function (ev) { if (ev.pointerId !== id || !S.mde) return; var dx = ev.clientX - x0, dy = ev.clientY - y0; if (!mv && Math.hypot(dx, dy) < 4) return; mv = true;
      if (pan) { var k = BASE_H / v.z / cv.clientHeight; v.px = a[2] + dx * k; v.py = a[3] + dy * k; } else { v.ry = a[0] - dx * 0.5; v.rx = Math.max(-89, Math.min(89, a[1] - dy * 0.4)); if (v.v) { v.v = ''; } } paint(); };
    var up = function (ev) { if (ev.pointerId !== id) return; DOWN = false; cv.removeEventListener('pointermove', go); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); if (!S.mde) return; if (!mv && ev.type === 'pointerup' && !pan) { var i = hit(ev, cv); if (i >= 0) setSel(i); } else full(); };
    cv.addEventListener('pointermove', go); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  });
  el.addEventListener('contextmenu', function (e) { if (e.target.closest('[data-mdcv]')) e.preventDefault(); });
  el.addEventListener('wheel', function (e) { var cv = e.target.closest('[data-mdcv]'); if (!cv) return; e.preventDefault(); var v = S.mde, z = Math.max(0.4, Math.min(20, v.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))), b = cv.getBoundingClientRect(), u = (e.clientX - b.left - b.width / 2) * BASE_H / b.height, w = (e.clientY - b.top - b.height / 2) * BASE_H / b.height; v.px += u / z - u / v.z; v.py += w / z - w / v.z; v.z = z; paint(); }, { passive: false });
  el.addEventListener('input', function (e) { if (e.target.dataset.in !== 'mdeQ') return; S.mde.q = e.target.value; var m = med(), ps = parts(m); if (ps) el.querySelector('[data-mdrows]').innerHTML = rowsHtml(m, ps); });
  el.addEventListener('change', function (e) {
    var d = e.target.dataset, c = d.cid && MATHOST.get(d.cid);
    if (d.in === 'mdeView') { var q = VIEWS.find(function (x) { return x[0] === e.target.value; }); if (q) { S.mde.v = q[0]; S.mde.ry = q[2]; S.mde.rx = q[3]; full(); } }
    else if (d.in === 'mdeName' && c) { if (e.target.value.trim() !== c.mtN) { mark(); c.mtN = e.target.value.trim(); changed(); } }
    else if (d.in === 'mdeChk' && c) { mark(); c[d.k] = (d.inv != null ? !e.target.checked : e.target.checked) ? 1 : 0; changed(); }
  });
  if (window.ResizeObserver) new ResizeObserver(function () { if (S.mde) paint(); }).observe(el);
}
export var MDE_ACT = {
  mdeOpen: openModelEdit, mdeDone: closeModelEdit, mdeSel: function (v) { setSel(+v); },
  mdeEye: function (v) { var c = MATHOST.get('mt:' + S.mde.m + ':' + v); if (!c) return; mark(); c.mtH = +c.mtH ? 0 : 1; changed(); },
  mdeFit: function () { S.mde.z = 1; S.mde.px = S.mde.py = 0; paint(); }, mdeSolo: function () { S.mde.solo = !S.mde.solo; full(); }, mdeEx: function (v) { S.mde.ex = v; full(); },
  mdeLic: function () { infoDlg('利用条件', licRows(med().glb.vrm)); },
  mdeReset: function (v) { var m = med(); if (!editOf(m, +v)) return; mark(); delete m['mt' + v]; changed(); },
  mdeAll: function () { var m = med(), n = editedKeys(m).length; if (!n) return; ask('すべて元に戻す', '『' + m.n + '』の材質の変更 ' + n + ' 件を元に戻します。', '元に戻す', function () { mark(); editedKeys(m).forEach(function (k) { delete m[k]; }); changed(); }); },
};
