// @ts-nocheck
/* 表情の見本と、保存した表情（3D のタブ）。計算は core/exprs.ts。保存先はこのブラウザ・PC */
import { S } from './state';
import { C, M, P, cEnd } from './project';
import { changed, mark } from './store';
import { draw } from './render';
import { ask, toast } from './menus';
import { A, btn, ibt, h } from './util';
import { locked } from './editOps';
import { nameDlg } from './myTemplates';
import { isChara } from './poseUi';
import { pic3 } from './three/pics';
import { mixes } from '../core/modelEdit';
import { exReg } from './pages/edit';
import { EXPRS, exprFor, fitExpr, putExpr, takeExpr } from '../core/exprs';

var KEY = 'matsuko.myExprs';
function mine() { try { var L = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(L) ? L.filter(function (x) { return x && x.id && x.e; }) : []; } catch (e) { return []; } }
function store(L) { try { localStorage.setItem(KEY, JSON.stringify(L)); return true; } catch (e) { toast('表情を保存できませんでした（保存できる量を超えた可能性があります）'); return false; } }
function exOf(m) { return (m && m.glb && m.glb.vrm || {}).ex || []; }
/** 見本・保存した表情 k を、素材 m の表情の値にする。使えないときは null */
export function exprById(k, m) { var q = mine().filter(function (x) { return x.id === k; })[0]; if (!q) return exprFor(k, exOf(m)); var e = fitExpr(q.e, exOf(m)); return Object.keys(e).length || !Object.keys(q.e).length ? e : null; }
function at(c) { return Math.max(c.start, Math.min(cEnd(c) - 1e-3, S.t.edit)); }
export function exprGallery() {
  var ms = P.media.filter(function (m) { return exOf(m).length; }); if (!ms.length) return ''; var c = S.sel.map(C).filter(isChara)[0], m = c ? M(c.m) : ms[0]; if (!exOf(m).length) return '';
  var one = function (k, n, my) { if (!exprById(k, m)) return ''; var key = 'ez:' + k + ':' + m.id; return '<button class="tsl" role="listitem"' + (my ? ' data-ez="' + h(k) + '" data-noi18n' : '') + ' title="' + h(n) + '" aria-label="' + h(n) + '"' + A('exprPut', k) + '><span class="tsb p3" data-p3="' + h(key) + '">' + (pic3(key) ? '<img alt="" src="' + pic3(key) + '">' : '') + '</span><span class="tsn">' + h(n) + '</span></button>'; };
  return '<div class="tsh row" style="justify-content:space-between"><span>表情</span>' + ibt('今の表情を保存', 'exprSave', '', 's') + '</div><div class="tsg" role="list">' + EXPRS.map(function (x) { return one(x.k, x.n); }).join('') + mine().map(function (x) { return one(x.id, x.name, 1); }).join('') + '</div>';
}
export var EXPR_ACT = {
  exprPut: function (k) {
    var L = S.sel.map(C).filter(function (c) { return isChara(c) && !locked(c); }); if (!L.length) return toast('キャラクターのクリップを選んでください'); var ok = L.map(function (c) { return exprById(k, M(c.m)); }); if (!ok.some(Boolean)) return toast('このモデルには、合う表情がありません');
    mark(); L.forEach(function (c, i) { var m = M(c.m); if (!ok[i]) return; exReg(m.glb.vrm, m); putExpr(c, exOf(m).concat(mixes(m)), ok[i], at(c)); }); changed();
  },
  exprSave: function () {
    var c = S.sel.map(C).filter(isChara)[0]; if (!c) return toast('キャラクターのクリップを選んでください'); var m = M(c.m), e = takeExpr(c, m, exOf(m), mixes(m), at(c)); if (!Object.keys(e).length) return toast('表情が付いていません。インスペクタの「表情」で調整してから保存してください');
    nameDlg('今の表情を保存', '表情 ' + (mine().length + 1), '保存', function (n) { var L = mine(); L.push({ id: 'ez' + Date.now().toString(36), name: n, e: e }); if (store(L)) { draw(); toast('「' + n + '」を保存しました'); } });
  },
  exprRen: function (id) { var q = mine().filter(function (x) { return x.id === id; })[0]; if (q) nameDlg('名前を変更', q.name, '変更', function (n) { var L = mine(); L.forEach(function (x) { if (x.id === id) x.name = n; }); if (store(L)) draw(); }); },
  exprDel: function (id) { var q = mine().filter(function (x) { return x.id === id; })[0]; if (q) ask('表情を削除', '「' + q.name + '」を削除します。使っているクリップは変わりません。', '削除', function () { store(mine().filter(function (x) { return x.id !== id; })); draw(); }); },
};
