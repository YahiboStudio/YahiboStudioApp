// @ts-nocheck
/* ================================================================
   シーケンスごとのロック（docs/next-features-plan.md の「共同作業」C5-3）
   - ロックしたメンバーだけが、そのシーケンスを編集できる。解除できるのは、本人と管理者
   - チームに共有したファイル・チームの保存先のファイルで働く（自分だけのファイルに写したものでは働かない）
   - 守り方：変わる前の中身を覚えておき、保存・送信の前（store.ts の saveP）に比べて、変わっていれば戻す
   - ロックは seqs の lk として、同時編集の文書とファイルに入る（サーバーへの通信は増えない）
   ================================================================ */
import { P, C } from './project';
import { S } from './state';
import { toast } from './menus';
import { teamWho } from './onedrive';
import { coTeam } from './collab';
import { clearFxCache } from './engine';
import { FAN } from './fanout';
import { drawWhenIdle } from './desktop';
import { eachSeq, putBody, seqBody, seqId, seqList, seqMeta } from '../core/seqs';

var BASE = null; /* { od, et, m: { id: { meta, text } } }：ほかのメンバーがロックしているシーケンスの中身 */
var told = 0;

/** ほかのメンバーのロック（{ pid, n }）。なければ null */
export function lockOf(id) {
  var s = P.seqs && seqList(P).filter(function (x) { return x.id === id; })[0], me = s && s.lk && coTeam() && teamWho();
  return me && s.lk.pid !== me.pid ? s.lk : null;
}
/** 自分がロックしているか */
export function lockMine(id) { var s = P.seqs && seqList(P).filter(function (x) { return x.id === id; })[0], me = s && s.lk && coTeam() && teamWho(); return !!(me && s.lk.pid === me.pid); }
/** 開いているシーケンスを、ほかのメンバーがロックしているか（editOps.ts の locked） */
export function lockHere() { return !!lockOf(seqId(P)); }
export function lockName(lk) { return (lk && lk.n) || 'ほかのメンバー'; }

/** 今の中身を「正しいもの」として覚える（ファイルを開いた・ほかの人の変更を受け取った・ロックを変えたとき） */
export function lockBase() {
  var m = {}; BASE = { od: S.od, et: S.od && S.od.eTag, m: m };
  if (P.seqs) P.seqs.forEach(function (s) { if (lockOf(s.id)) m[s.id] = { meta: seqMeta(s), text: JSON.stringify(seqBody(P, s.id)) }; });
}
/** ファイルが変わっていれば覚え直す（画面を描くたびに呼ぶ） */
export function lockSee() { if (!BASE || BASE.od !== S.od || BASE.et !== (S.od && S.od.eTag)) lockBase(); }
/** ロックされたシーケンスが変わっていれば戻す。戻したら true */
export function lockGuard() {
  lockSee();
  var bad = Object.keys(BASE.m).filter(function (id) { return JSON.stringify(seqBody(P, id)) !== BASE.m[id].text; });
  if (!bad.length) return false;
  bad.forEach(function (id) { putBody(P, BASE.m[id].meta, JSON.parse(BASE.m[id].text)); });
  S.sel = S.sel.filter(function (id) { return !!C(id); }); FAN.snap = null; clearFxCache(); drawWhenIdle();
  if (Date.now() - told > 2500) { told = Date.now(); toast(lockName(BASE.m[bad[0]].meta.lk) + 'さんがロックしているシーケンスは変更できません'); }
  return true;
}
/** 素材 ids を、ロックされたシーケンスで使っているか */
export function lockUses(ids) { return eachSeq(P).some(function (s) { return lockOf(s.id) && s.clips.some(function (c) { return ids.indexOf(c.m) >= 0; }); }); }
