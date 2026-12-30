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
import { coAdmin, coOld, coPut, coTeam } from './collab';
import { lockBase, lockHere, lockMine, lockName, lockOf, lockSee } from './seqLock';
import { teamWho } from './onedrive';
import { changed, mark, saveP } from './store';
import { draw } from './render';
import { nameDlg } from './myTemplates';
import { uid } from '../core/model';
import { usedIn } from '../core/nest';
import { MAIN, addSeq, delSeq, nameSeq, newName, openSeq, seqId, seqList, setLock } from '../core/seqs';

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
export function seqBusy() { return busy(); }
function busy() { if (X && X.run && (!X.desk || X.prep)) { toast('書き出しが完了してから、シーケンスを切り替えてください'); return true; } return false; }
/** id のシーケンスを開く。開けたら true */
export function goSeq(id) {
  if (seqId(P) === id) return true;
  if (!one(id) || busy()) return false;
  stopAll(); keep(); openSeq(P, id); arrive(); saveP(); draw(); return true;
}
/** 元に戻す・同時編集で中身が変わったとき：開いているシーケンスが変わったら、画面を合わせる（中身は入れ替わったあと） */
export function seqMoved(was) { if (seqId(P) === was) return; stopAll(); arrive(); }

var LK = '<svg class="seqlk" width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="3" y="7" width="10" height="7" rx="1" fill="currentColor"/></svg>';
/* ロックの説明。ロックしていなければ '' */
function lkText(id) { var lk = lockOf(id); return lk ? lockName(lk) + 'さんがロック中' : lockMine(id) ? '自分がロック中' : ''; }
export function seqBtn(cls) {
  lockSee();
  var n = seqName(), t = lkText(seqId(P)), nm = n + (t ? '（' + t + '）' : '');
  return '<button class="b s seqb' + (cls ? ' ' + cls : '') + '" aria-haspopup="menu" aria-label="シーケンス：' + h(nm) + '" title="シーケンス：' + h(nm) + '"' + A('seqMenu') + '>' + (t ? LK : '') + '<span>' + h(n) + '</span><small>▾</small></button>';
}
export function seqEdit(f, msg) { return edit(f, msg); }
/** 前のバージョンを開いているメンバーがいて、シーケンスを追加できないとき true */
export function seqOld() { return old(); }
function edit(f, msg) { if (busy()) return; stopAll(); keep(); mark(); f(); arrive(); changed(); toast(msg); }

function no() { toast(lockName(lockOf(seqId(P))) + 'さんがロックしているシーケンスは変更できません'); }
function old() { if (coOld()) { toast('前のバージョンを開いているメンバーがいます。全員がページを再読み込みしてから追加してください'); return true; } return false; }

export function init() {
  Object.assign(ACT, {
    seqMenu: function () {
      var b = document.querySelector('[data-a="seqMenu"]'), r = b && b.offsetParent ? b.getBoundingClientRect() : { left: innerWidth / 2 - 100, bottom: 120 }, c = seqId(P), lk = lockOf(c), team = coTeam() && !(S.od && S.od.ro && S.od.ro.viewer);
      openCx(r.left, r.bottom + 2, [{ h: 'シーケンス' }].concat(seqList(P).map(function (s) { var t = lkText(s.id); return [h(s.name) + (t ? '<span class="mu">　' + h(t) + '</span>' : ''), 'seqGo@' + s.id, '', s.id === c]; }), ['-', ['新しいシーケンス', 'seqAdd'], ['このシーケンスを複製', 'seqDup'], ['名前を変更…', 'seqRen', '', '', !!lk], ['このシーケンスを削除…', 'seqDel', '', '', !!lk || !seqMulti()]], team ? ['-', lk || lockMine(c) ? ['ロックを解除', 'seqUnlock', '', '', !!lk && !coAdmin()] : ['自分だけが編集できるようにロック', 'seqLock']] : []));
    },
    seqGo: function (id) { goSeq(id); },
    seqAdd: function () { if (old()) return; var n = newName(P); edit(function () { addSeq(P, uid('S'), n); }, '「' + n + '」を追加しました'); },
    seqDup: function () { if (old()) return; var n = seqName() + ' のコピー'; edit(function () { addSeq(P, uid('S'), n, seqId(P)); }, '「' + n + '」を追加しました'); },
    seqLock: function () {
      var id = seqId(P), me = teamWho(), n = seqName(); if (!me || !coTeam() || lockOf(id)) return;
      if (coOld(3)) { toast('前のバージョンを開いているメンバーがいます。全員がページを再読み込みしてからロックしてください'); return; }
      coPut(function () { setLock(P, id, { pid: me.pid, n: String(me.name || '').slice(0, 40) }); }); lockBase(); S.dirty = true; S.edN = (S.edN || 0) + 1; S.edAt = Date.now(); saveP(); draw(); toast('「' + n + '」をロックしました。ほかのメンバーは編集できません');
    },
    seqUnlock: function () {
      var id = seqId(P), lk = lockOf(id), n = seqName(), go = function () { coPut(function () { setLock(P, id, null); }); lockBase(); S.dirty = true; S.edN = (S.edN || 0) + 1; S.edAt = Date.now(); saveP(); draw(); toast('「' + n + '」のロックを解除しました'); };
      if (!lk) return lockMine(id) ? go() : null;
      if (!coAdmin()) return toast('ロックを解除できるのは、' + lockName(lk) + 'さんと管理者です');
      ask('ロックを解除しますか', lockName(lk) + 'さんが「' + n + '」をロックしています。解除すると、ほかのメンバーも編集できるようになります。', 'ロックを解除', function () { if (seqId(P) === id && lockOf(id)) go(); });
    },
    seqRen: function () { if (lockHere()) return no(); var id = seqId(P), n = seqName(); nameDlg('シーケンス名を変更', n, '変更', function (v) { if (v === n) return; mark(); nameSeq(P, id, v); changed(); toast('シーケンス名を「' + v + '」にしました'); }, 60); },
    seqDel: function () {
      if (lockHere()) return no();
      if (!seqMulti()) return toast('最後のシーケンスは削除できません');
      var id = seqId(P), n = seqName(), us = usedIn(P, id);
      ask('シーケンスを削除しますか', '「' + n + '」のトラックとクリップを削除します。素材は残ります。' + (us.length ? 'このシーケンスは、' + us.map(function (x) { return '「' + x + '」'; }).join('') + 'に配置されています。削除すると、その部分には何も表示されません。' : ''), '削除', function () { if (one(id)) edit(function () { delSeq(P, id); }, '「' + n + '」を削除しました'); });
    }
  });
}
