// @ts-nocheck
import { editsOf, setEdits } from '../core/modelEdit';
import { swUndo } from './swInfo';
import { PHONE } from './phone';
import { mirrorSel } from './speedOps';
import { settleSel, settle3 } from './editOps';
import { historyTick } from './history';
// 画面本体（ブラウザ版から機械的に分けたもの）。型は少しずつ付けていく（docs/tauri-plan.md の M2）
import { C, M, P } from './project';
import { S } from './state';
import { hm } from './util';
import { HOST, saveNow } from './desktop';
import { clampProg } from './engine';
import { draw } from './render';
import { toast } from './menus';
import { FAN, fanApply } from './fanout';
import { webTouch } from './webProjects';
import { coMark, coTouch, coUndo } from './collab';
import { LEGACY_DB } from '../core/webLib';
import { keepLocks, seqId } from '../core/seqs';
import { lockGuard } from './seqLock';
import { coApplying } from './collab';
import { seqMoved } from './seqs';

/* ================================================================
   ブラウザ内保存（IndexedDB）：素材ファイルとプロジェクト
   ================================================================ */
export var IDB;
export var saveTimer;
/* 保存の状態（プロジェクト名の前の「（未保存）」「（保存済み）」。前の「● 自動保存済み」の表示もここにまとめた）
   デスクトップ版：プロジェクトファイル（.matsuko）に保存していない変更がある。ブラウザ版：自動保存がまだ終わっていない（または失敗した） */
export function unsaved(){return HOST?!!(S.dirty&&HOST.project.current):!!S.webPend;}
export function unsavedMark(){if(HOST&&!HOST.project.current)return '';return PHONE?(unsaved()?'未保存':'保存済み'):unsaved()?'（未保存）':'（保存済み）';}
export function syncUnsaved(){var t=unsavedMark();document.querySelectorAll('[data-unsaved]').forEach(function(e){e.textContent=t;});}
export function saveP(){fanApply();if(!coApplying())lockGuard();coTouch();historyTick();clearTimeout(saveTimer);if(HOST){if(HOST.project.current)saveTimer=setTimeout(saveNow,300);return;}S.webPend=true;syncUnsaved();saveTimer=setTimeout(putWeb,400);}
/* ブラウザ版：開いているプロジェクトを、そのデータベースに入れる。一覧（webProjects.ts）の名前・日時も新しくする */
function putWeb(){saveTimer=null;var o=JSON.parse(JSON.stringify(P,function(k,v){return k==='url'||k==='loading'?undefined:v;}));
  return IDB.put('kv','project',o).then(function(ok){if(ok){S.webPend=false;syncUnsaved();webTouch();S.savedAt=hm();}});}
/* 待っている保存を、すぐに行う（ほかのプロジェクトに切り替える前） */
export function flushWeb(){if(!saveTimer)return Promise.resolve();clearTimeout(saveTimer);return putWeb();}

/* 元に戻す／やり直し（タイムラインと素材の評価・権利） */
export var HIST, REDO;
/* ほかのシーケンスの中身は、変わっていなければ同じ文字列を使い回す（記録ごとに写しを作らない） */
var SQT=new WeakMap();
function seqText(){if(!P.seqs)return '';return ',"seq":'+JSON.stringify(P.seq)+',"seqs":['+P.seqs.map(function(s){var t=SQT.get(s);if(!t){t=JSON.stringify(s);SQT.set(s,t);}return t;}).join(',')+']}';}
export function snap(){var q=seqText(),t=snapTop();return q?t.slice(0,-1)+q:t;}
function snapTop(){return JSON.stringify({tracks:P.tracks,clips:P.clips,pin:P.pin,pout:P.pout,bins:P.bins||[],tgroups:P.tgroups||null,buses:P.buses||null,master:P.master||null,lufs:P.lufs==null?null:P.lufs,marks:P.marks||null,mt:P.mt||null,media:P.media.map(function(m){return [m.id,m.inP,m.outP,m.rate,m.r,m.marks,m.bin,m.glb?editsOf(m):null];})});}
export function mark(){if(FAN.noMark)return;coMark();HIST.push(snap());if(HIST.length>100)HIST.shift();REDO=[];}
export function restore(s){var o=JSON.parse(s),was=seqId(P),sq0=P.seqs;['seqs','seq'].forEach(function(k){if(o[k]===undefined)delete P[k];else P[k]=o[k];});keepLocks(P,{seqs:sq0});P.tracks=o.tracks;P.clips=o.clips;P.pin=o.pin;P.pout=o.pout;P.bins=o.bins||[];['tgroups','buses','master','lufs','marks','mt'].forEach(function(k){if(o[k]==null)delete P[k];else P[k]=o[k];});o.media.forEach(function(a){var m=M(a[0]);if(m){/* 記録のときになかった値は null になっているので、消す（null のまま保存すると、デスクトップ版の書き出しが読めない） */['inP','outP','rate','r','marks'].forEach(function(k,i){var v=a[i+1];if(v==null)delete m[k];else m[k]=v;});if(a[6])m.bin=a[6];else delete m.bin;if(m.glb)setEdits(m,a[7]);}});S.sel=S.sel.filter(function(id){return !!C(id);});seqMoved(was);onRestore.forEach(function(f){f();});}
/** 元に戻す・やり直しのあとに呼ぶ処理 */
export var onRestore=[];
export function undo(){if(swUndo(false)||coUndo(false))return;if(!HIST.length)return toast('元に戻せる操作はありません');REDO.push(snap());restore(HIST.pop());changed();toast('元に戻しました');}
export function redo(){if(swUndo(true)||coUndo(true))return;if(!REDO.length)return toast('やり直せる操作はありません');HIST.push(snap());restore(REDO.pop());changed();toast('やり直しました');}
/* 編集のたびに、再生速度をリンクしたクリップにそろえる（speedOps.ts） */
export function changed(){settle3();mirrorSel();settleSel();S.dirty=true;S.edN=(S.edN||0)+1;S.edAt=Date.now();clampProg();saveP();draw();syncUnsaved();}
/* ほかのモジュールから置き換えるための関数 */
export function setHIST(v){HIST=v;}
export function setREDO(v){REDO=v;}

/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
export function init(){
IDB={db:null,
  open:function(name){return new Promise(function(res){try{var r=indexedDB.open(name||LEGACY_DB,3);r.onupgradeneeded=function(){var db=r.result,has=function(n){return db.objectStoreNames.contains(n);};if(!has('files'))db.createObjectStore('files');if(!has('kv'))db.createObjectStore('kv');if(!has('ai'))db.createObjectStore('ai');if(!has('history'))db.createObjectStore('history',{keyPath:'id',autoIncrement:true});};r.onsuccess=function(){IDB.db=r.result;res(true);};r.onerror=function(){res(false);};}catch(e){res(false);}});},
  op:function(store,mode,fn){return new Promise(function(res){if(!IDB.db)return res(null);try{var tx=IDB.db.transaction(store,mode),st=tx.objectStore(store),rq=fn(st);tx.oncomplete=function(){res(rq&&rq.result!==undefined?rq.result:true);};tx.onerror=tx.onabort=function(){res(null);};}catch(e){res(null);}});},
  get:function(s,k){return IDB.op(s,'readonly',function(st){return st.get(k);});},
  put:function(s,k,v){return IDB.op(s,'readwrite',function(st){return st.put(v,k);});},
  del:function(s,k){return IDB.op(s,'readwrite',function(st){return st.delete(k);});},
  clear:function(s){return IDB.op(s,'readwrite',function(st){return st.clear();});}};
saveTimer=null;
HIST=[];
REDO=[];
}
