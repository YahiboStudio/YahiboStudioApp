// @ts-nocheck
/* ================================================================
   エフェクトのコピー・貼り付けと、マイプリセット（エフェクトの組み合わせとキーフレームを、名前を付けて保存する）。
   中身の形は core/fxPack.ts。マイプリセットはこの端末（localStorage）に保存し、プロジェクトをまたいで使える。
   素材そのものに結び付いた結果（人物の切り抜き・顔・トラッキング）は入れない
   ================================================================ */
import { C, M, T } from './project';
import { S } from './state';
import { A, btn, h } from './util';
import { ACT } from './actions';
import { ask, toast } from './menus';
import { changed, mark } from './store';
import { draw } from './render';
import { locked } from './editOps';
import { dlg } from './mediaLink';
import { nameDlg } from './myTemplates';
import { MULTI, baseOf, moveLast, shownOrder, unitOn } from './deco';
import { hasColor } from '../core/color';
import { fxStash } from '../core/fxToggle';
import { FXN_BY } from './fxNew';
import { OFF_KEYS, UNIT_KEYS, UNIT_TITLE } from './pages/fx';
import { KF_PROPS } from '../core/keyframes';
import { cleanItems, putFx, takeFx, takeVals } from '../core/fxPack';
import { isAux } from '../core/scene3';

var KEY = 'matsuko.fxPresets', NO = { seg: 1, face: 1 }, CLIP = null, ANIM = ['tin', 'tout', 'ch3'];
function list() { try { var L = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(L) ? L.filter(function (x) { return x && x.id && x.name && Array.isArray(x.items); }) : []; } catch (e) { return []; } }
function store(L) { try { localStorage.setItem(KEY, JSON.stringify(L)); return true; } catch (e) { toast('プリセットを保存できませんでした（保存できる量を超えた可能性があります）'); return false; } }
function byId(id) { return list().filter(function (x) { return x.id === id; })[0]; }
function isPic(c) { var m = c.type === 'media' && M(c.m); return !!m && (m.k === '映像' || m.k === '画像') && !c.md; }
function isTit(c) { return c.type === 'title' && c.st !== 'credit'; }
function nameOf(u) { return u === 'motion' ? 'モーション' : u === 'tanim' ? 'アニメーション' : UNIT_TITLE[u] || u; }
function fits(c, u) {
  if (!c || isAux(c) || c.type === 'trans') return false; if (u === 'motion') return c.type === 'media' || isTit(c); if (u === 'tanim') return isTit(c);
  if (c.type === 'adj') return u === 'color'; if (!UNIT_KEYS[u] || NO[u]) return false; var d = FXN_BY[u]; if (d) return d.for === 'pic' ? isPic(c) : d.for === 'tit' ? isTit(c) : d.for === 'shp' ? isTit(c) && c.st === 'shape' : d.for === 'txt' ? isTit(c) && c.st !== 'shape' : isPic(c) || isTit(c);
  if (u === 'chroma' || u === 'icomp') return isPic(c); return isPic(c) || isTit(c);
}
/** クリップに付いているもの：[鍵, 名前, 中身] */
function parts(c) {
  var o = [], m = takeVals(c, 'motion', KF_PROPS); if (m) o.push(['motion', 'モーション（位置・拡大率・回転・不透明度）', m]);
  if (isTit(c)) { var a = takeVals(c, 'tanim', ANIM); if (a && (c.tin && c.tin.k || c.tout && c.tout.k || c.ch3)) o.push(['tanim', 'アニメーション（登場・退場）', a]); }
  shownOrder(c, hasColor(c)).forEach(function (k) { var u = baseOf(k); if (NO[u]) return; var it = takeFx(c, k, OFF_KEYS[k] || UNIT_KEYS[u] || [], KF_PROPS); if (it) o.push([k, nameOf(u) + (k.indexOf('~') > 0 ? ' ' + k.split('~')[1] : ''), it]); });
  return o;
}
/** まとめて入れる。add：同じエフェクトがあれば重ねる（重ねられないものは置き換える） */
function put(c, items, k) {
  var n = 0;
  items.forEach(function (it) {
    if (!fits(c, it.u) || it.v.icM && !M(it.v.icM) || it.off) return; var key = it.u;
    if (MULTI[it.u] && (unitOn(c, it.u, false) || fxStash(c, it.u))) { var i = 2; while (c.fxx && c.fxx[it.u + '~' + i] || c.fxOff && c.fxOff[it.u + '~' + i]) i++; key = it.u + '~' + i; }
    else if (fxStash(c, it.u)) { var f = Object.assign({}, c.fxOff); delete f[it.u]; if (Object.keys(f).length) c.fxOff = f; else delete c.fxOff; }
    putFx(c, it, key, k || 1); if (UNIT_KEYS[it.u] && c.type !== 'adj') { moveLast(c, key); S.open[key === it.u ? (it.u === 'vig' ? 'fxvig' : it.u) : 'fx_' + key] = 1; } n++;
  });
  return n;
}
function targets() { return S.sel.map(C).filter(function (c) { return c && T(c.tr) && T(c.tr).kind === 'v' && !locked(c); }); }
function putAll(items, len, name) {
  var L = targets(), n = 0; if (!L.length) return toast('映像トラックのクリップを選択してください');
  var ok = L.filter(function (c) { return items.some(function (it) { return !it.off && fits(c, it.u) && !(it.v.icM && !M(it.v.icM)); }); }); if (!ok.length) return toast('このクリップには適用できません');
  mark(); ok.forEach(function (c) { n += put(c, items, len ? (c.out - c.in) / len : 1); }); changed(); toast(name ? '「' + name + '」を適用しました' : n + ' 個の項目を貼り付けました');
}

/* ---------- コピー・貼り付け ---------- */
export function hasFxClip() { return !!CLIP; }
function copyItems(L) { if (!L.length) return toast('コピーできるエフェクトがありません'); CLIP = JSON.parse(JSON.stringify(L.map(function (x) { var i = Object.assign({}, x[2]); delete i.off; return i; }))); toast(L.length === 1 ? '「' + L[0][1] + '」をコピーしました' : L.length + ' 個のエフェクトをコピーしました'); }

/* ---------- 選ぶ画面（属性の貼り付け・プリセットの保存） ---------- */
var D = null;
function pickList(L) { return '<div class="fxpk">' + L.map(function (x, i) { return '<label class="ck"><input type="checkbox" data-fxpk="' + i + '"' + (x[2].off ? '' : ' checked') + '> ' + h(x[1]) + (x[2].kf ? '<span class="mu">　キーフレームあり</span>' : '') + '</label>'; }).join('') + '</div>'; }
function picked() { return [].filter.call(document.querySelectorAll('[data-fxpk]'), function (e) { return e.checked; }).map(function (e) { var it = Object.assign({}, D.L[+e.dataset.fxpk][2]); delete it.off; return it; }); }
function fitBox(on) { return '<label class="ck" style="margin:10px 0 16px"><input type="checkbox" id="fxpkFit"' + (on ? ' checked' : '') + '> キーフレームの間隔を、クリップの長さに合わせて伸縮する</label>'; }

export function myPresetRows() { return list().map(function (x) { return ['my:' + x.id, x.name, '#567']; }); }
export function canMy(c, id) { var x = byId(id); return !!x && !!c && cleanItems(x.items).some(function (it) { return fits(c, it.u); }); }
export function applyMy(id) { var x = byId(id); if (x) putAll(cleanItems(x.items), x.fit ? x.len : 0, x.name); }

export var FP_ACT = {
  fxCopy: function (v) { var i = v.indexOf('|'), c = C(v.slice(0, i)), k = v.slice(i + 1); if (c) copyItems(parts(c).filter(function (x) { return x[0] === k; })); },
  fxCopyAll: function (v) { var c = C(v || S.sel[0]); if (c) copyItems(parts(c).filter(function (x) { return x[0] !== 'motion'; })); },
  fxPaste: function () { if (!CLIP) return toast('コピーしたエフェクトがありません'); putAll(CLIP, 0); },
  /* クリップをコピーしてから：その属性を選んで貼り付ける */
  attrPaste: function () {
    var b = S.clipboard, q = b && (b.clips || b), c0 = q && q.map(function (x) { return x.c || x; }).filter(function (x) { return x.type !== 'adj' && (isTit(x) || isPic(x)); })[0];
    if (!c0) return CLIP ? FP_ACT.fxPaste() : toast('先に、元のクリップをコピーしてください'); if (!targets().length) return toast('貼り付け先のクリップを選択してください');
    var L = parts(c0); if (!L.length) return toast('コピーしたクリップに、貼り付けられる属性がありません'); D = { L: L, len: c0.out - c0.in };
    dlg('属性を貼り付け', '<p class="mu" style="margin:0 0 8px">選択したクリップに貼り付ける項目を選びます。</p>' + pickList(L) + fitBox(false), btn('キャンセル', 'dlgNo', '', 'sec') + btn('貼り付け', 'attrGo', '', 'pri'), 420);
  },
  attrGo: function () { var L = picked(), f = document.getElementById('fxpkFit').checked; document.getElementById('dlg').hidden = true; if (L.length) putAll(L, f ? D.len : 0); },
  /* プリセットを保存 */
  fpNew: function (v) {
    var c = C(v || S.sel[0]), L = c ? parts(c) : []; if (!L.length) return toast('このクリップには、保存できるエフェクトがありません'); D = { L: L, len: c.out - c.in };
    dlg('プリセットを保存', '<input class="inp" id="fxpkName" aria-label="名称" placeholder="名称" maxlength="40" style="width:100%;height:32px;margin:0 0 12px">' + pickList(L) + fitBox(true), btn('キャンセル', 'dlgNo', '', 'sec') + btn('保存', 'fpGo', '', 'pri'), 420);
    var n = document.getElementById('fxpkName'); n.focus(); n.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); FP_ACT.fpGo(); } });
  },
  fpGo: function () {
    var n = document.getElementById('fxpkName'), name = n.value.trim(), L = picked(), fit = document.getElementById('fxpkFit').checked; if (!name) { n.focus(); return toast('名称を入力してください'); } if (!L.length) return toast('保存する項目を選んでください');
    var A0 = list(); A0.push({ id: 'fp' + Date.now().toString(36), name: name, items: L, len: D.len, fit: fit ? 1 : 0 }); if (!store(A0)) return; document.getElementById('dlg').hidden = true; S.fxClosed['マイプリセット'] = false; draw(); toast('「' + name + '」を保存しました');
  },
  fpRen: function (id) { var x = byId(id); if (x) nameDlg('名前を変更', x.name, '変更', function (n) { var L = list(); L.forEach(function (q) { if (q.id === id) q.name = n; }); if (store(L)) draw(); }); },
  fpDel: function (id) { var x = byId(id); if (x) ask('プリセットを削除', '「' + x.name + '」を削除します。適用済みのクリップは変わりません。', '削除', function () { store(list().filter(function (q) { return q.id !== id; })); draw(); }); },
};
export function init() { Object.assign(ACT, FP_ACT); }
