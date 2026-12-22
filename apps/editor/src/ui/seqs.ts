// @ts-nocheck
/* ================================================================
   シーケンス（core/seqs.ts。docs/next-features-plan.md の「共同作業」C5-2）
   - ボタン（編集・エフェクト・オーディオのページ）から、切り替え・追加・複製・名前の変更・削除
   - 切り替えるときは、再生を止め、シーケンスごとの再生位置・拡大率に戻す
   - 書き出しの途中（デスクトップ版は準備のあいだだけ）は切り替えない（開いているシーケンスを順に描いているため）
   ================================================================ */
import { P } from './project';
import { S } from './state';
import { A, h } from './util';
import { ACT } from './actions';
import { E, clampProg, clearFxCache, dropEl } from './engine';
import { stopAll } from './source';
import { FAN } from './fanout';
import { X } from './exporter';
import { ask, openCx, toast } from './menus';
import { coOld } from './collab';
import { changed, mark, saveP } from './store';
import { draw } from './render';
import { nameDlg } from './myTemplates';
import { uid } from '../core/model';
import { MAIN, addSeq, delSeq, nameSeq, newName, openSeq, seqId, seqList } from '../core/seqs';

var VIEW = {}; /* シーケンスごとの、画面の位置 */
function one(id) { return seqList(P).filter(function (s) { return s.id === id; })[0]; }
export function seqName() { var s = one(seqId(P)); return s ? s.name : ''; }
/** シーケンスを増やしているか */
export function seqMulti() { return !!(P.seqs && P.seqs.length > 1); }

function keep() { VIEW[seqId(P)] = { p: P.saveId || P.name, t: S.t.edit, pps: S.pps, tlx: S.tlx, tly: S.tly }; }
/* 中身を入れ替えたあと、画面をそのシーケンスに合わせる */
function arrive() {
  var v = VIEW[seqId(P)]; if (!v || v.p !== (P.saveId || P.name)) v = { t: 0, pps: null, tlx: 0, tly: 0 };
  Object.keys(E.els).forEach(dropEl); clearFxCache(); FAN.snap = null;
  S.sel = []; S.t.edit = v.t; S.pps = v.pps; S.tlx = v.tlx; S.tly = v.tly; clampProg();
}
function busy() { if (X && X.run && (!X.desk || X.prep)) { toast('書き出しが完了してから、シーケンスを切り替えてください'); return true; } return false; }
/** id のシーケンスを開く。開けたら true */
export function goSeq(id) {
  if (seqId(P) === id) return true;
  if (!one(id) || busy()) return false;
  stopAll(); keep(); openSeq(P, id); arrive(); saveP(); draw(); return true;
}
/** 元に戻す・同時編集で中身が変わったとき：開いているシーケンスが変わったら、画面を合わせる（中身は入れ替わったあと） */
export function seqMoved(was) { if (seqId(P) === was) return; stopAll(); arrive(); }

export function seqBtn(cls) {
  var n = seqName();
  return '<button class="b s seqb' + (cls ? ' ' + cls : '') + '" aria-haspopup="menu" aria-label="シーケンス：' + h(n) + '" title="シーケンス：' + h(n) + '"' + A('seqMenu') + '><span>' + h(n) + '</span><small>▾</small></button>';
}
function edit(f, msg) { if (busy()) return; stopAll(); keep(); mark(); f(); arrive(); changed(); toast(msg); }

function old() { if (coOld()) { toast('前のバージョンを開いているメンバーがいます。全員がページを再読み込みしてから追加してください'); return true; } return false; }

export function init() {
  Object.assign(ACT, {
    seqMenu: function () {
      var b = document.querySelector('[data-a="seqMenu"]'), r = b && b.offsetParent ? b.getBoundingClientRect() : { left: innerWidth / 2 - 100, bottom: 120 }, c = seqId(P);
      openCx(r.left, r.bottom + 2, [{ h: 'シーケンス' }].concat(seqList(P).map(function (s) { return [h(s.name), 'seqGo@' + s.id, '', s.id === c]; }), ['-', ['新しいシーケンス', 'seqAdd'], ['このシーケンスを複製', 'seqDup'], ['名前を変更…', 'seqRen'], ['このシーケンスを削除…', 'seqDel', '', '', !seqMulti()]]));
    },
    seqGo: function (id) { goSeq(id); },
    seqAdd: function () { if (old()) return; var n = newName(P); edit(function () { addSeq(P, uid('S'), n); }, '「' + n + '」を追加しました'); },
    seqDup: function () { if (old()) return; var n = seqName() + ' のコピー'; edit(function () { addSeq(P, uid('S'), n, seqId(P)); }, '「' + n + '」を追加しました'); },
    seqRen: function () { var id = seqId(P), n = seqName(); nameDlg('シーケンス名を変更', n, '変更', function (v) { if (v === n) return; mark(); nameSeq(P, id, v); changed(); toast('シーケンス名を「' + v + '」にしました'); }, 60); },
    seqDel: function () {
      if (!seqMulti()) return toast('最後のシーケンスは削除できません');
      var id = seqId(P), n = seqName();
      ask('シーケンスを削除しますか', '「' + n + '」のトラックとクリップを削除します。素材は残ります。', '削除', function () { if (one(id)) edit(function () { delSeq(P, id); }, '「' + n + '」を削除しました'); });
    }
  });
}
