// @ts-nocheck
// 画面本体（ブラウザ版から機械的に分けたもの）。型は少しずつ付けていく（docs/tauri-plan.md の M2）
import { nestOk } from './nestUi';
import { seqOf } from '../core/nest';
import { useMotion } from './motion';
import { MD_DEF, MODELS, isModel } from '../core/model3';
import { coHeld } from './collab';
import { defFont } from './fontPrefs';
import { fontById } from './titleStyles';
import { C, M, P, T, aTracks, activeAt, cEnd, cLen, hasAudio, onTrack, progDur, uid, v1End, vTracks } from './project';
import { S } from './state';
import { tc } from './util';
import { HIST, changed, mark } from './store';
import { TST, dropEl } from './engine';
import { drawTL } from './pages/edit';
import { go } from './render';
import { toast } from './menus';
import * as K from '../core/timeline';
import { lockHere } from './seqLock';
import { release2 } from './fxMotion';
import { camDist, is3d, newCam, newNull, release3 } from '../core/scene3';
import { lightName, newLight } from '../core/light3';
import { seqWH } from './projectSettings';

/* ================================================================
   タイムラインの編集操作（docs/timeline-spec.md）
   ================================================================ */
export var EPS;
/* 編集の処理は src/core/timeline.ts（型つき・テストあり）。ここは選択・元に戻す・通知など画面の側 */
export function rm(c){var i=P.clips.indexOf(c);if(i>=0)P.clips.splice(i,1);dropEl(c.id);}
export function ctx(){return {p:P,id:uid,removed:function(c){dropEl(c.id);}};}
export function linked(c){return K.linked(P,c);}
export function locked(c){return K.locked(P,c)||coHeld(c)||lockHere();}
/* 選択：リンク先も一緒に（alone=true なら単独） */
export function selIds(id,alone){var c=C(id);if(!c)return [];return [id].concat(alone?[]:linked(c).map(function(x){return x.id;}));}
export function selClips(){return S.sel.map(C).filter(function(c){return c&&!locked(c);});}
export function primary(){var L=S.sel.map(C).filter(Boolean);var v=L.filter(function(c){return T(c.tr)&&T(c.tr).kind==='v';});return v[v.length-1]||L[L.length-1]||null;}
/* トラック tid の [a,b) にあるクリップを上書きで削る（skip のクリップは除く） */
export function carve(tid,a,b,skip){K.carve(ctx(),tid,a,b,skip);}
/** 編集のたび（store.ts の changed）：選んでいるクリップ（リンクしたものも）が同じトラックのほかのクリップと重なっていたら、重なった部分を上書きで削る */
export function settleSel(){var ids={};S.sel.forEach(function(id){var c=C(id);if(!c)return;ids[c.id]=1;if(c.link)P.clips.forEach(function(x){if(x.link===c.link)ids[x.id]=1;});});
  Object.keys(ids).forEach(function(id){var c=C(id);if(!c||c.type==='trans')return;var e=cEnd(c);
    if(P.clips.some(function(x){return x.tr===c.tr&&!ids[x.id]&&x.start<e-1e-6&&cEnd(x)>c.start+1e-6;}))carve(c.tr,c.start,e,ids);});}
export function splitClip(c,t){return K.splitClip(ctx(),c,t);}
/* 時刻 t で分割。リンクした組は、分けたあとも組のまま */
/* 分けたら、台本行との紐づけ（P.links）を後ろ半分にも付ける */
export function splitList(L,t){var made=K.splitList(ctx(),L,t);if(P.links&&P.links.length)made.forEach(function(c2){var o=L.filter(function(c){return c.tr===c2.tr&&c.m===c2.m&&Math.abs(cEnd(c)-c2.start)<1e-6;})[0];if(!o)return;
  P.links.filter(function(l){return l.clipId===o.id;}).forEach(function(l){P.links.push(Object.assign({},l,{id:uid('lk'),clipId:c2.id}));});});return made;}
export function splitAt(t,ids){var L=K.splittable(P,t,ids&&ids.length?ids.map(C).filter(Boolean):activeAt(t));
  if(!L.length)return toast('再生ヘッドの位置に、分割できるクリップがありません');mark();var made=splitList(L,t);S.sel=made.map(function(c){return c.id;});changed();toast('分割しました');}
/* [a,b) を詰める。自分のトラックは必ず、ほかのトラックはその範囲が空いていれば詰める */
export function closeRange(tid,a,b){K.closeRange(P,tid,a,b);}
/* 時刻 t に長さ len の場所を空ける（ロックしていない全トラック。t をまたぐクリップは分割する） */
export function openRange(t,len,skip){K.openRange(ctx(),t,len,skip);}
export function delClips(ids,ripple){var L=ids.map(C).filter(function(c){return c&&!locked(c);});if(!L.length)return toast('削除するクリップを選んでください');mark();
  /* 親を消すときは、子の見た目が変わらないように、先に親子付けを解除する */
  var gone={},wa=seqWH();L.forEach(function(c){gone[c.id]=1;});P.clips.forEach(function(c){if(c.par&&gone[c.par]&&!gone[c.id])release3(c,S.t.edit,wa[0]/wa[1],C);if(c.pa&&gone[c.pa]&&!gone[c.id])release2(c,S.t.edit);});
  K.deleteClips(ctx(),L,ripple);
  S.sel=[];changed();toast(ripple?'削除して、後ろを詰めました':'削除しました（空白は Shift+Delete で詰められます）');}
/* トラック tid の時刻 t にあるすき間 [a,b) */
export function gapAt(tid,t){return K.gapAt(P,tid,t);}
/* 素材をトラックに置く（ins=true なら挿入、false なら上書き）。映像の素材は音声もリンクして置く */
export function freeAudio(a,b){return K.freeAudio(P,a,b);}
export function placeMedia(m,tid,start,a,b,ins){if(!nestOk(m))return [];var r=K.placeMedia(ctx(),m,tid,start,a,b,ins);if(r.error){toast(r.error);return r.made;}if(r.made.length||!(b-a<0.05))S.sel=r.made.map(function(c){return c.id;});return r.made;}
/* V1 に挿入：選んだ V1 のクリップの後ろ、なければ V1 の最後 */
export function insPoint(){var p=primary();return p&&p.tr==='V1'?cEnd(p):v1End();}
export function insertSegs(m,segs,t0){var all=[],t=t0;segs.forEach(function(g){all=all.concat(placeMedia(m,'V1',t,g[0],g[1],true));t+=g[1]-g[0];});S.sel=all.map(function(c){return c.id;});return all;}
export function addToTimeline(m){if(!nestOk(m))return;if(!m.url&&!m.sample)return;if(m.mot)return useMotion(m);if(m.loading)return toast('読み込みが完了するまでお待ちください');
  if(m.k==='音声'||m.k==='テイク'){var t=S.t.edit,len=m.d||5;if(!m.url)return toast('サンプル音声は配置できません');mark();var at=freeAudio(t,t+len);if(!at)return toast('音声トラックがありません');placeMedia(m,at,t,0,len,false);changed();toast('「'+m.n+'」を '+at+' の再生ヘッドの位置に置きました');return;}
  if(m.k!=='映像'&&m.k!=='画像')return toast('この種類の素材はタイムラインに置けません');
  if(T('V1')&&T('V1').lock)return toast('V1 がロックされています');
  var a=m.k==='画像'?0:(m.inP!=null?m.inP:0),b=m.k==='画像'?5:(m.outP!=null?m.outP:m.d),t0=insPoint();mark();insertSegs(m,[[a,b]],t0);changed();toast('「'+m.n+'」を V1 の '+tc(t0)+' に挿入しました');}
/* V1 の並べ替え（カットページの仮編集）：id のクリップを、to の前（after なら後ろ）へ移す */
export function reorderV1(id,toId,after){var c=C(id),tg=C(toId);if(!c||!tg||c===tg)return;var grp=[c].concat(linked(c)),len=cLen(c),a=c.start;mark();
  K.reorderV1(ctx(),c,tg,after);changed();}
/* テロップ：再生ヘッドの位置の、空いている映像トラック（V1 より上）に置く。なければトラックを足す */
export function addTitle(st,t,tid){mark();var c=K.addTitle(ctx(),st,t,tid),tr=T(c.tr),df=defFont();if(df&&st!=='shape'){c.font=df;if(fontById(df).weight)delete c.weight;}
  S.sel=[c.id];S.open.clip=1;if(S.page!=='edit'&&S.page!=='fx')go('edit');changed();toast(st==='shape'?'図形を '+tr.id+' に追加しました':TST[st]+'を '+tr.id+' に追加しました。右側のインスペクタでテキストを入力してください');
  var ta=document.getElementById('ttext');if(ta){ta.focus();ta.select();}}
/** 3D にできるクリップか */
export function can3(c){if(!c||c.md)return false;if(c.type==='title')return c.st!=='credit';var m=c.type==='media'&&M(c.m);return !!m&&(m.k==='映像'||m.k==='画像');}
function models3(tr){return P.clips.some(function(c){return c.tr===tr.id&&isModel(c);});}
/** トラックの 3D の状態：0 なし・1 一部・2 すべて。3D モデルはいつも 3D として数える（クリップのないトラックは、入れたものを 3D にするかどうか） */
export function track3(tr){var L=P.clips.filter(function(c){return c.tr===tr.id&&can3(c);}),n=L.filter(is3d).length,md=models3(tr);return !L.length?(tr.d3||md?2:0):n===L.length?2:n||md?1:0;}
/** トラックのクリップをまとめて 3D にする・戻す。3D のトラックには、あとから置いたクリップも 3D で入る（settle3） */
export function toggleTrack3(id){var tr=T(id);if(!tr)return;if(tr.lock||lockHere())return toast('ロックされたトラックです');if(models3(tr)&&!P.clips.some(function(c){return c.tr===id&&can3(c);}))return toast('3D モデルのトラックは、いつも 3D です');var on=track3(tr)!==2,n=0;mark();
  if(on)tr.d3=1;else delete tr.d3;
  P.clips.forEach(function(c){if(c.tr!==id||!can3(c)||coHeld(c)||!!is3d(c)===on)return;n++;if(on){release2(c,S.t.edit);c.d3=1;}else delete c.d3;});
  changed();toast(tr.id+(on?' を 3D にしました':' を 2D に戻しました')+(n?'（クリップ '+n+' 個）':''));}
/**
 * 3D のトラックに新しく入ったクリップを 3D にする（クリップごとに切ったものは d3 が 0 なので、そのまま）。
 * 3D モデルだけのトラックも、はじめから 3D にする（自動で付けた印は d3:2。モデルがなくなって空になったら消す）。
 * トラックの設定は、見えているアイコンに合わせる：すべてのクリップが 3D ならオン、1 つもなければオフ
 */
export function settle3(){P.clips.forEach(function(c){if(c.type!=='media')return;var m=M(c.m);if(!m)return;if(m.glb){if(c.md!=='glb')c.md='glb';}else if(c.md)delete c.md;});P.tracks.forEach(function(tr){if(tr.kind!=='v')return;var L=P.clips.filter(function(c){return c.tr===tr.id&&can3(c);}),n,md=models3(tr);
  if(!L.length&&md&&!tr.d3)tr.d3=2;else if(tr.d3===2&&!md){if(L.length)tr.d3=1;else delete tr.d3;}
  if(tr.d3)L.forEach(function(c){if(c.d3==null)c.d3=1;});
  if(!L.length)return;n=L.filter(is3d).length;
  if(n===L.length)tr.d3=tr.d3||1;else if(!n&&tr.d3){delete tr.d3;L.forEach(function(c){delete c.d3;});}});}
/** カメラ・ヌル・ライト（k は 'lgt:種類'）を足す（tid のトラックが空いていなければ、上の空いているトラックへ） */
export function addAux3(k,t,tid){mark();t=Math.max(0,t||0);var d=5,wh=seqWH(),L=P.tracks.filter(function(x){return x.kind==='v';}),pr=primary(),base=pr&&T(pr.tr).kind==='v'?pr.tr:L[L.length-1]&&L[L.length-1].id;
  var tr=tid&&T(tid)&&!T(tid).lock&&!P.clips.some(function(c){return c.tr===tid&&c.start<t+d&&cEnd(c)>t;})?T(tid):freeTrack(k==='cam3'?null:base,[[t,t+d]],k==='cam3'?L.slice(1).map(function(x){return x.id;}):[]);
  var o={id:uid('c'),tr:tr.id,start:t,out:d},c=k==='cam3'?Object.assign(newCam(o),{label:'カメラ',cz:-Math.round(camDist(wh[0]/wh[1]))}):k.slice(0,4)==='lgt:'?newLight(k.slice(4),o):newNull(o),nm=k==='cam3'?'カメラ':c.lgt?lightName(c):'ヌル';if(c.lgt)c.label=nm;
  P.clips.push(c);S.sel=[c.id];S.open.clip=1;S.open[c.lgt?'lgt3':k]=1;if(S.page!=='edit'&&S.page!=='fx')go('edit');changed();
  toast(nm+'を '+tr.id+' に追加しました。「3D にする」にチェックを入れたクリップに効きます');}
/** 基本の形（core/model3.ts の MODELS）を足す。図形のクリップに形の種類を付けたもの。はじめは、立体に見えるように少し傾ける */
export function addPrim(k,t,tid){var x=MODELS.filter(function(q){return q[0]===k;})[0];if(!x)return;addTitle('shape',t,tid);var c=C(S.sel[0]);if(!c||c.st!=='shape')return;
  c.md=k;c.label=x[1];c.spW=c.spH=400;c.spFill=MD_DEF.mdC;if(k==='tor')c.rx=-50;else if(k!=='pln'&&k!=='sph'){c.rx=-20;c.ry=30;}S.open.md3=1;changed();toast(x[1]+'を '+c.tr+' に追加しました');}
/* トラックの追加・削除 */
export function addTrack(kind){return K.addTrack(P,kind);}
/** base のトラックより上で、ranges が空いている映像トラック（なければ足す） */
export function freeTrack(base,ranges,skip){return K.freeTrackAbove(P,base,ranges,skip);}
export function delTrack(id){var t=T(id);if(!t)return;var why=K.cannotDeleteTrack(P,t);if(why)return toast(why);mark();P.clips.forEach(function(c){var p=c.pa&&C(c.pa);if(p&&p.tr===id)release2(c,S.t.edit);});P.tracks.splice(P.tracks.indexOf(t),1);changed();}
/* コピー・貼り付け・複製 */
export function copySel(){var L=selClips();if(!L.length)return toast('コピーするクリップを選んでください');S.clipboard=K.copyClips(L);return L;}
export function pasteAt(t,src,dest){src=src||S.clipboard;if(!src)return toast('貼り付けるものがありません');if((src.clips||src).some(function(c){var x=c.c||c;return seqOf(x.m)&&!nestOk(M(x.m));}))return;mark();var made=K.pasteClips(ctx(),t,src,dest||null);
  if(!made.length){HIST.pop();return toast('貼り付けられるトラックがありません');}S.sel=made.map(function(c){return c.id;});changed();}
/* リンク：選んだクリップをまとめる／ほどく */
export function toggleLink(){var L=selClips();if(!L.length)return toast('クリップを選択してください');mark();
  if(L.some(function(c){return c.link;})){L.forEach(function(c){c.link=null;});changed();return toast('リンクを解除しました');}
  if(L.length<2){HIST.pop();return toast('リンクするクリップを2つ以上選んでください');}var k=uid('L');L.forEach(function(c){c.link=k;});changed();toast('リンクしました');}
/* 選んだクリップを dt 秒動かす（上書き） */
export function nudge(dt){var L=selClips();if(!L.length)return;if(L.some(function(c){return c.start+dt<-K.EPS;}))return;mark();K.nudge(ctx(),L,dt);changed();}
/* 拡大率（1秒あたりの画素数） */
export function zoomVal(){return Math.round(Math.log((S.pps||10)/2)/Math.log(200)*100);}
export function fitZoom(){var b=document.querySelector('[data-body]'),w=b?b.clientWidth:700;S.pps=Math.max(2,Math.min(400,(w-24)/Math.max(10,progDur())));S.tlx=0;}
/* 続けて拡大・縮小するとき（スライダー・ピンチ）は、タイムラインの描き直しを 1 コマに 1 回にまとめる。
   描き直す前の位置は、スクロールの位置ではなく S.tlx（次に描く位置）で計算する */
var ZR=0;
export function zoomTo(p,at){var b=document.querySelector('[data-body]'),old=S.pps||10;p=Math.max(2,Math.min(400,p));if(at==null)at=S.t.edit;var px=b?at*old-(ZR?S.tlx:b.scrollLeft):0;S.pps=p;S.tlx=Math.max(0,at*p-px);
  if(!ZR)ZR=requestAnimationFrame(function(){ZR=0;drawTL();});}

/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
export function init(){
EPS=1e-6;
}
