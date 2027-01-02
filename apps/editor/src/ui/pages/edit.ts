// @ts-nocheck
import { corner, expand, fxNew, graphOver, headRow, trH } from '../fxTl';
import { ramBar, ramBtn } from '../ramPreview';
import { waBar } from '../workArea';
import { kfMarks } from '../kfTools';
import { guideBtn } from '../guides';
import { nestLook } from '../nestUi';
import { goalEdge, goalEdgeSync, goalFlag, goalLine, goalSec } from '../goal';
import { midBtns, midName, notesSvg } from '../midi';
import { MODELS, isModel, isPrim, mv } from '../../core/model3';
import { triText } from '../glb';
import { bar3, canvas3, monCls3 } from '../view3';
import { EX_BASES, EX_BEVELS, EX_MODES, EX_PARTS, EX_PRESETS, ev, exMat, isSolid } from '../../core/solid';
import { t as i18t } from '../i18n';
import { canSkin } from '../../core/skin3';
import { coLayer } from '../collab';
import { cmFlags, cmPanel, cmTab } from '../comments';
import { armTrack } from '../recorder';
import { addedFx, adjColorSec, tanimSec, refreshKfSplit } from './fx';
import { myGallery } from '../myTemplates';
import { isFav, isHidden } from '../fontPrefs';
import { ADD_PREFIX, getAddedFonts, hasAddedFont, isAddedFont } from '../titleStyles';
import { SYS_PREFIX, TITLE_FONTS, TITLE_PRESETS, canQueryLocalFonts, fontById, isSystemFont, presetById, presetThumb, systemFonts, systemFontsState } from '../titleStyles';
import { HOST } from '../desktop';
import { PHONE } from '../phone';
import { canvasAttrs, pqLabel } from '../projectSettings';
import { PW, pvh, pw, splitter, vsplitter } from '../panels';
import { SCALE } from '../fit';
import * as KS from '../../core/silence';
// 画面本体（ブラウザ版から機械的に分けたもの）。型は少しずつ付けていく（docs/tauri-plan.md の M2）
import { D } from '../data';
import { C, M, P, T, cEnd, cLen, fades, gainFrac, hasFx, progDur, trackTint } from '../project';
import { S } from '../state';
import { A, TRI, setShut, btn, ibt, diamond, filmStyle, fsec, h, ibtn, ic, kv, mmss, ph, playBtn, sel, tabs, tc, waveOf } from '../util';
import { mark, saveP } from '../store';
import { clipLin, xfFresh, xfMap } from '../clipEdit';
import { envDb } from '../../core/clipAudio';
import { FXN_PROPS } from '../fxNew';
import { E, TST, audible, redrawProg, redrawSoon, sync, trPairs } from '../engine';
import { TRANSITIONS, transitionById, fxColorOf } from '../transitions';
import { BLEND_MODES } from '../../core/blend';
import { transGallery } from '../transPreview';
import { binOptions, inBin } from '../bins';
import { excerpt, linksOfClip, nums, rowById, stateOf } from '../scriptLink';
import { fitZoom, primary, zoomVal, track3 } from '../editOps';
import { num } from '../exporter';
import { COLOR_PRESETS, colorOf } from '../../core/color';
import { cubeState } from '../colorGL';
import { fillAdj } from '../colorUI';
import { ANIM_DEF, TITLE_IN, TITLE_OUT } from '../titleAnim';
import { dv, hostById } from '../deco';
import { libPanel } from '../library';
import { assetBody, assetTabs, loadAp, saveAp } from '../assetPanel';
import { SHAPES, isShape, isLine, shapeGallery, threeGallery, sv } from '../shapes';
import { shapePathRows } from '../maskPen';
import { exprRows, linkBits, paRow } from '../exprEd';
import { KF_PROPS, hasKf, kfIndex, rawAt, setValue, srcTime, valueAt } from '../../core/keyframes';
import { FX_KF, kfTarget } from '../fxkf';
import { holdBones } from '../three/hold';
import { EX_NAMES, exKey, exLabel, mouthOf, vr } from '../../core/vrm3';
import { exNameOf, mixes } from '../../core/modelEdit';
import { CAM_MOVES, CHAR_KEYS, CHAR_MOVES, CHAR_ORD, camFxKeys, charMoveOf, curved, isChar3 } from '../../core/cam3';
import { pathKeys, pathOf } from '../view3';
import { poseSec } from '../poseUi';
import { motSec } from '../motion';
import { isPk } from '../../core/pose3';
import { aux3Keys, canParent, is3d, isAux, isCam, isNull3, loops, num3 } from '../../core/scene3';
import { AMB_DEF, FALLS, LIGHTS, isLight, lightKeys } from '../../core/light3';
import { R } from './media';
import { asrPanel, asrTracks } from '../asr';
import { hasSpeed, mediaAt, hasRemap, rateAt } from '../../core/speed';
import { setSpeed, speedable } from '../speedOps';
import { draw } from '../render';
import { keyOf } from '../keys';
import { multiTitles } from '../fanout';
import { tachieForm } from '../tachie';
import { seqBtn } from '../seqs';

/* ---- 編集：タイムライン ---- */
export var ROWS;
export var EYE, LOCK, CUBE;
/* トラックの 3D のボタン：すべて 3D なら押した形、一部だけなら薄い色 */
function cubeBtn(tr){var n=track3(tr),lb=n===2?'2D に戻す':'3D にする';return tbtn('tr3d',tr.id,n===2,lb,CUBE,'d3'+(n===1?' part':''));}
export function tbtn(act,id,on,label,inner,cls){return '<button class="tb2'+(cls?' '+cls:'')+'" aria-pressed="'+!!on+'" aria-label="'+id+' '+label+'" title="'+label+'"'+A(act,id)+'>'+inner+'</button>';}
export function tickStep(pps){var st=[1/30,2/30,5/30,10/30,.5,1,2,5,10,15,30,60,120,300,600];for(var i=0;i<st.length;i++)if(st[i]*pps>=96)return st[i];return 600;}
/* クリップの色（8 色）。c.clr に番号。なければ種類ごとの色 */
export var CLIP_COLORS=[['赤','#f28b82'],['オレンジ','#fbbc6a'],['黄','#f2dc6b'],['緑','#8fd694'],['水色','#8fd3ee'],['青','#8fb4f5'],['紫','#c3a6f0'],['ピンク','#f4a7cf']];
export function clipColor(c){var x=c&&c.clr!=null&&CLIP_COLORS[c.clr];return x?x[1]:null;}
export function colorChips(c){return '<div class="row" style="gap:5px;flex-wrap:nowrap;padding:4px 0">'+'<button class="b s" style="width:22px;height:22px;border-radius:0;padding:0'+(c.clr==null?';box-shadow:0 0 0 2px var(--ac)':'')+'" aria-label="元の色" title="元の色"'+A('clipClr',-1)+'>—</button>'+
  CLIP_COLORS.map(function(x,i){return '<button class="clrb" style="background:'+x[1]+(c.clr===i?';box-shadow:0 0 0 2px var(--ac)':'')+'" aria-label="'+x[0]+'" title="'+x[0]+'"'+A('clipClr',i)+'></button>';}).join('')+'</div>';}
export function clipHtml(c,r,pps){var m=c.m?M(c.m):null,on=S.sel.indexOf(c.id)>=0,tr=T(c.tr),x=c.start*pps,w=Math.max(2,cLen(c)*pps),
    st='left:'+x.toFixed(1)+'px;width:'+w.toFixed(1)+'px;top:'+r.y+'px;height:'+r.h+'px;',cls=(on?' on':'')+(tr.lock?' lkd':''),
    fx=(is3d(c)?'<span class="fxb d3b">3D</span>':'')+((c.type==='title'||r.kind==='v'&&c.type==='media'&&(hasFx(c)||m&&m.sample))?'<span class="fxb" style="width:16px;height:12px;line-height:12px">fx</span>':''),
    nm=h(isPrim(c)?(MODELS.filter(function(x){return x[0]===c.md;})[0]||[0,'3D オブジェクト'])[1]:isShape(c)?(SHAPES.filter(function(x){return x[0]===(c.spK||'rect');})[0]||[0,'図形'])[1]:c.type==='title'?(String(c.label||'').split('\n')[0]||'テキストを入力'):c.type==='adj'?c.label:c.nt?midName(c):m?m.n:'（素材なし）'),
    cc=clipColor(c),cst=cc?'background:'+cc+';border-color:'+cc+';':'',
    tip=' title="'+nm+'　'+tc(c.start)+'〜'+tc(cEnd(c))+(c.link?'（リンク）':'')+'"',tm=linkBadge(c)+(r.kind==='v'?kfMarks(c,pps,w):'')+'<span class="trim l"></span><span class="trim r"></span>';
  if(r.kind==='v'){
    if(c.type==='title')return '<div class="ci title'+(isShape(c)?' shape':'')+cls+'" data-c="'+c.id+'"'+tip+' style="'+st+cst+'line-height:'+(r.h-2)+'px">'+fx+nm+tm+'</div>';
    if(c.type==='trans'){var tdef=transitionById(c.tk);return '<div class="ci trans'+cls+'" data-c="'+c.id+'" title="'+h(tdef?tdef.name:'トランジション')+'　'+tc(c.start)+'〜'+tc(cEnd(c))+'" style="'+st+cst+'line-height:'+(r.h-2)+'px">'+h(tdef?tdef.name:'トランジション')+tm+'</div>';}
    if(c.type==='adj')return '<div class="ci adj'+cls+'" data-c="'+c.id+'"'+tip+' style="'+st+cst+'line-height:'+(r.h-2)+'px">'+nm+tm+'</div>';
    return '<div class="ci video'+cls+'" data-c="'+c.id+'"'+tip+' style="'+st+(cc?'border-color:'+cc+';':'')+'"><div class="chd"'+(cc?' style="background:'+cc+';color:#1a1a1a"':'')+'>'+fx+nm+spdTag(c)+(c.link?'<span class="lnk" aria-hidden="true">⛓</span>':'')+'</div>'+(r.h>=40?'<div class="fm" style="'+filmStyle(nestLook(m))+'"></div>':'')+tm+'</div>';}
  var k=c.nt?'midi':m&&m.k==='音声'?'bgm':m&&m.k==='テイク'?'na':'wave',fill={wave:'#cfe9ff',bgm:'#c4f5e4',na:'#e4dafc'}[k];
  return '<div class="ci '+k+' snd'+cls+'" data-c="'+c.id+'"'+tip+' style="'+st+cst+'">'+(c.nt?notesSvg(c,w,r.h):m&&m.k!=='画像'?waveOf(m,mediaAt(c,c.in),mediaAt(c,c.out),Math.max(4,Math.round(w)),fill,waveOpt(c)):'')+'<span class="cl">'+nm+spdTag(c)+(c.vol?'　'+(c.vol>0?'+':'')+(+c.vol).toFixed(1)+' dB':'')+'</span>'+gainHtml(c,w,r.h-2,pps,tr.lock)+tm+'</div>';}
/* 波形に、音の編集（音量・エンベロープ・フェード・無音化・クロスフェード・チャンネル・逆再生）を映す */
export function waveOpt(c){var L=cLen(c),x=xfMap()[c.id];return {gf:function(u){return clipLin(c,u*L);},gk:JSON.stringify([c.vol,c.fin,c.fout,c.fic,c.foc,c.env,c.sil,x,L]),ch:c.ch,rev:c.rev,mp:hasRemap(c)?function(u){var q=c.in+u*L;return rateAt(c,q)>0.05?mediaAt(c,q):null;}:null,mk:hasRemap(c)?JSON.stringify(c.kf.trm):''};}
/* エンベロープ（黄色の線）と無音化の範囲（斜線） */
function envSvg(c,w,hh,pps){var o='';
  (c.sil||[]).forEach(function(r){var a=(Math.min(r[0],r[1])-c.in)*pps,b=(Math.max(r[0],r[1])-c.in)*pps;a=Math.max(0,a);b=Math.min(w,b);if(b>a)o+='<rect class="silr" x="'+a.toFixed(1)+'" y="0" width="'+(b-a).toFixed(1)+'" height="'+hh+'"/>';});
  if(c.env&&c.env.length){var pts=[],n=Math.max(2,Math.min(400,Math.round(w/3)));for(var i=0;i<=n;i++){var px=w*i/n,db=(c.vol||0)+envDb(c.env,c.in+px/pps);pts.push(px.toFixed(1)+','+(gainFrac(db)*hh).toFixed(1));}
    o+='<polyline points="'+pts.join(' ')+'" fill="none" stroke="#ffd60a" stroke-width="1.2"/>';
    c.env.forEach(function(k){var px=(k.t-c.in)*pps;if(px>=-1&&px<=w+1)o+='<circle cx="'+px.toFixed(1)+'" cy="'+(gainFrac((c.vol||0)+k.v)*hh).toFixed(1)+'" r="2.2" fill="#ffd60a"/>';});}
  return o?'<svg class="gl" width="'+w.toFixed(1)+'" height="'+hh+'" aria-hidden="true">'+o+'</svg>':'';}
/* ゲインライン（白い線：上下にドラッグで音量）と、フェードのハンドル（上の角の四角：左右にドラッグ） */
export function gainHtml(c,w,hh,pps,lk){if(w<10||hh<12)return '';var f=fades(c),xi=f[0]*pps,xo=w-f[1]*pps,gy=Math.round(gainFrac(c.vol)*hh*10)/10,o='';
  var line=(xi>0?'0,'+hh+' ':'')+xi.toFixed(1)+','+gy+' '+xo.toFixed(1)+','+gy+(xo<w?' '+w.toFixed(1)+','+hh:'');
  if(xi>0)o+='<polygon points="0,0 '+xi.toFixed(1)+',0 '+xi.toFixed(1)+','+gy+' 0,'+hh+'"/>';
  if(xo<w)o+='<polygon points="'+xo.toFixed(1)+',0 '+w.toFixed(1)+',0 '+w.toFixed(1)+','+hh+' '+xo.toFixed(1)+','+gy+'"/>';
  var s='<svg class="gl" width="'+w.toFixed(1)+'" height="'+hh+'" aria-hidden="true"><g fill="rgba(0,0,0,.32)">'+o+'</g><polyline points="'+line+'" fill="none" stroke="#fff" stroke-width="1.2"'+(c.env&&c.env.length?' stroke-opacity=".35"':'')+'/></svg>'+envSvg(c,w,hh,pps);
  if(lk)return s;
  return s+'<span class="gln" data-gain data-cid="'+c.id+'" style="left:'+xi.toFixed(1)+'px;width:'+Math.max(4,xo-xi).toFixed(1)+'px;top:'+(gy-4)+'px"></span>'+
    '<span class="fhd" data-fade="in" data-cid="'+c.id+'" style="left:'+Math.max(0,Math.min(w-10,xi-5)).toFixed(1)+'px"></span><span class="fhd" data-fade="out" data-cid="'+c.id+'" style="left:'+Math.max(0,Math.min(w-10,xo-5)).toFixed(1)+'px"></span>';}
/* タイムラインのクリップ・トランジション・クロスフェードの HTML。
   クリップが多いと重いので、見えている範囲（前後に画面 1 つ分の余裕）のものだけを作る（選んでいるクリップは必ず作る）。
   横にスクロールして範囲を出たら、この部分だけを作り直す（tlScrolled） */
var TLV={x0:0,x1:0,skip:0};
function tlClips(pps,bw){var cl='',sx=S.tlx||0,x0=sx-bw,x1=sx+2*bw,skip=0;
  var vis=function(a,b,id){if(b*pps>=x0&&a*pps<=x1)return true;if(id&&S.sel.indexOf(id)>=0)return true;skip++;return false;};
  P.clips.forEach(function(c){if(!vis(c.start,cEnd(c),c.id))return;var r=ROWS.filter(function(x){return x.id===c.tr;})[0];if(r)cl+=clipHtml(c,r,pps);});
  /* トランジション：つなぎ目をまたぐ帯 */
  trPairs().forEach(function(q){if(!vis(q.w0,q.w0+q.d,q.b.id))return;var r=ROWS.filter(function(x){return x.id===q.tr;})[0],d=transitionById(q.k);if(!r||!d)return;var on=S.sel.indexOf(q.b.id)>=0;
    var lk=T(q.tr)&&T(q.tr).lock;
    cl+='<div class="trx'+(on?' on':'')+(lk?' lkd':'')+'" data-trx="'+q.b.id+'" style="left:'+(q.w0*pps).toFixed(1)+'px;width:'+Math.max(6,q.d*pps).toFixed(1)+'px;top:'+(r.y+1)+'px;height:'+(r.h-2)+'px" title="'+h(d.name)+'　'+q.d.toFixed(2)+' 秒">'+(lk?'':'<span class="tre l" data-tre="l"></span><span class="tre r" data-tre="r"></span>')+'</div>';});
  /* 音声のクロスフェード：つなぎ目をまたぐ X の帯 */
  var xm=xfMap();P.clips.forEach(function(c){var x=xm[c.id];if(!x||!(x.xh>0))return;if(!vis(c.start-x.xh,c.start+x.xh))return;var r=ROWS.filter(function(z){return z.id===c.tr;})[0];if(!r)return;var wx=2*x.xh*pps;
    cl+='<div class="axf" style="left:'+((c.start-x.xh)*pps).toFixed(1)+'px;width:'+wx.toFixed(1)+'px;top:'+(r.y+1)+'px;height:'+(r.h-2)+'px" title="クロスフェード　'+(2*x.xh).toFixed(2)+' 秒"><svg width="100%" height="100%" viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0L10 10M0 10L10 0" stroke="#fff" stroke-opacity=".7" stroke-width="1" vector-effect="non-scaling-stroke" fill="none"/></svg></div>';});
  TLV={x0:x0,x1:x1,skip:skip};return cl;}
/** タイムラインを横にスクロールしたとき：見えている範囲が作った範囲を出たら、クリップの部分だけを作り直す */
export function tlScrolled(b){if(!TLV.skip)return;var sl=b.scrollLeft,bw=b.clientWidth;if(sl>=TLV.x0&&sl+bw<=TLV.x1)return;
  var tlc=b.querySelector('.tlc');if(!tlc)return;var ph=tlc.querySelector(':scope>.phl');
  [].slice.call(tlc.querySelectorAll(':scope>.ci,:scope>.trx,:scope>.axf')).forEach(function(e){e.remove();});
  S.tlx=sl;var html=tlClips(S.pps||10,bw);if(ph)ph.insertAdjacentHTML('beforebegin',html);else tlc.insertAdjacentHTML('beforeend',html);}
export function tlInner(){var pps=S.pps||10,dur=progDur(),b=document.querySelector('[data-body]'),bw=b?b.clientWidth:900,gl=(goalSec()||0)*pps,W=Math.ceil(Math.max(dur*pps+400,bw+200,gl<40000?gl+200:0)),y=0,hd='',ln='',cl='';ROWS=[];
  var GH=22,gs=P.tgroups||[],gOf=function(id){return gs.filter(function(g){return g.id===id;})[0];},prevG=null;
  var NW=fxNew(),GP=NW?1:4;
  P.tracks.forEach(function(tr){var g=tr.grp&&gOf(tr.grp);
    if(g&&prevG!==g.id){var mem=P.tracks.filter(function(x){return x.grp===g.id;}),ids=mem.map(function(x){return x.id;}),allH=mem.every(function(x){return x.kind!=='v'||x.hide;});
      hd+='<div class="hrow tgh'+(g.fold?' fold':'')+'" data-tgh="'+g.id+'" style="top:'+y+'px;height:'+GH+'px"><button class="tgt" data-a="tgFold" data-v="'+g.id+'" aria-label="'+(g.fold?'グループを開く':'グループを畳む')+'" title="'+(g.fold?'グループを開く':'グループを畳む')+'">'+(g.fold?'▸':'▾')+'</button><span class="nm">'+h(g.name)+'</span><span class="mu tgn">'+mem.length+'</span>'+tbtn('tgHide',g.id,allH,allH?'表示する':'隠す',EYE,'eye')+'</div>';
      var sum='';if(g.fold)P.clips.forEach(function(c){if(ids.indexOf(c.tr)<0)return;sum+='<span style="left:'+(c.start*pps).toFixed(1)+'px;width:'+Math.max(2,(cEnd(c)-c.start)*pps).toFixed(1)+'px"></span>';});
      ln+='<div class="lane tgl'+(g.fold?' fold':'')+'" style="top:'+y+'px;height:'+GH+'px;width:'+W+'px">'+sum+'</div>';y+=GH+4;}
    prevG=g?g.id:null;if(g&&g.fold)return;
    var th=NW?trH():tr.h;ROWS.push({id:tr.id,kind:tr.kind,y:y,h:th});var off=tr.kind==='v'?tr.hide:!audible(tr);
    hd+=(NW?'':'<div class="trsz" data-trsz="'+tr.id+'" style="top:'+(y+tr.h-3)+'px" title="ドラッグで高さを変える"></div>')+'<div class="hrow'+(NW?' fxhr':'')+(tr.lock?' lk':'')+(off?' off':'')+(S.tgtTrack===tr.id?' tgt':'')+'" data-tk="'+trackTint(tr)+'" data-trh="'+tr.id+'" style="top:'+y+'px;height:'+th+'px">'+(NW?headRow(tr,cubeBtn(tr)):'<b>'+tr.id+'</b><span class="mu nm">'+h(tr.name||'')+'</span>'+
      (tr.kind==='a'&&S.page==='audio'&&(!tr.inst||HOST)?tbtn('tarm',tr.id,armTrack()===tr.id,'録音するトラック','R','r'):'')+(tr.kind==='v'?cubeBtn(tr)+tbtn('thide',tr.id,tr.hide,tr.hide?'表示する':'隠す',EYE,'eye'):tbtn('tmute',tr.id,tr.mute,'ミュート','M','m')+tbtn('tsolo',tr.id,tr.solo,'ソロ','S','s'))+tbtn('tlock',tr.id,tr.lock,tr.lock?'ロックを解除':'ロック',LOCK,'l'))+'</div>';
    ln+='<div class="lane'+(tr.lock?' lk':'')+(off?' off':'')+'" data-lane="'+tr.id+'" style="top:'+y+'px;height:'+th+'px;width:'+W+'px"></div>';y+=th+GP;
    var xp=NW&&expand(tr,y,pps,W);if(xp){hd+=xp.hd;ln+=xp.ln;y+=xp.h;ROWS[ROWS.length-1].sp=xp.h;}});
  var H=y;cl=tlClips(pps,bw);
  var step=tickStep(pps),lab='';for(var t=0;t*pps<W;t+=step)lab+='<div class="rl" style="left:'+(t*pps).toFixed(1)+'px">'+tc(t)+'</div>';
  var rng=waBar(pps,dur),ph0=S.t.edit*pps;
  return (NW?corner():'<div class="corner" data-time="edit">'+tc(S.t.edit)+'</div>')+
    '<div class="rul" data-rul><div class="rin" style="width:'+W+'px;background-image:repeating-linear-gradient(90deg,var(--bd2) 0 1px,transparent 1px '+(step*pps/5).toFixed(2)+'px)">'+lab+''+ramBar(pps)+rng+goalFlag(pps)+(S.page==='edit'?cmFlags(pps):'')+'<div class="phk" data-head="edit" style="left:'+ph0+'px;top:16px"></div></div>'+goalEdge()+'</div>'+
    '<div class="heads" data-heads><div class="hin" style="height:'+H+'px">'+hd+'</div></div>'+
    '<div class="body" data-body><div class="tlc" style="width:'+W+'px;height:'+Math.max(H,10)+'px">'+ln+cl+
      goalLine(pps)+'<div class="phl" data-head="edit" style="left:'+ph0+'px"></div>'+coLayer()+'<div class="snapl" data-snapl hidden></div><div class="marq" data-marq hidden></div><div class="ghost" data-ghost hidden></div></div></div>'+(NW?graphOver()+splitter('fxH','l'):'');}
export function syncTLScroll(){var b=document.querySelector('[data-body]');if(!b)return;refreshKfSplit();var r=document.querySelector('[data-rul] .rin'),hd=document.querySelector('[data-heads] .hin');if(r)r.style.transform='translateX('+(-b.scrollLeft)+'px)';if(hd)hd.style.transform='translateY('+(-b.scrollTop)+'px)';goalEdgeSync((b.scrollLeft+b.clientWidth)/(S.pps||10));}
export function tlAfter(){var b=document.querySelector('[data-body]');if(!b)return;if(S.pps==null){fitZoom();drawTL();return;}b.scrollLeft=S.tlx||0;b.scrollTop=S.tly||0;syncTLScroll();}
/* 音量・フェードのスライダーを動かしている間は、タイムラインの描き直しを 1 コマに 1 回にまとめる */
var TLR=0,TLC={};
function tlFlush(){TLR=0;var ids=Object.keys(TLC);TLC={};if(ids.indexOf('*')>=0)return drawTL();
  var xm=xfMap(),all=false;ids.forEach(function(id){var c=C(id),r=c&&ROWS.filter(function(z){return z.id===c.tr;})[0],el=c&&document.querySelector('[data-body] .tlc>.ci[data-c="'+id+'"]');
    if(!c||!r||!el||xm[id]){all=true;return;}el.outerHTML=clipHtml(c,r,S.pps||10);});
  if(all)drawTL();}
export function drawTLSoon(){TLC['*']=1;if(!TLR)TLR=requestAnimationFrame(tlFlush);}
/* 1 つのクリップだけ（音量・フェードで波形が変わる）を描き直す。クロスフェードがあるクリップは全体を描き直す */
export function drawClipSoon(cid){TLC[cid]=1;if(!TLR)TLR=requestAnimationFrame(tlFlush);}
export function drawTL(){var w=document.querySelector('[data-tlwrap]');if(!w)return;xfFresh();w.innerHTML=tlInner();tlAfter();var z=document.querySelector('[data-in="zoom"]');if(z)z.value=zoomVal();}
/* インスペクタ */
/* インスペクタの数値の行（エフェクト欄と同じ形）：◇ キーフレーム／スライダー／◀▶／数値（左右ドラッグで増減、クリックで入力） */
export var PROPS;
/* テロップの文字サイズ（1080p の画面での px）。まだ決めていなければ、前の「小・中・大」から */
export var TITLE_PX={'小':45,'中':59,'大':81};
/* テロップのスタイルのふち（look.strokes：[色, 太さ（文字の大きさに対する割合）]）。ふちは外側ほど太く重ねて描くので、
   見える太さは、内側のふちは太さの半分、外側のふちは内側との差の半分。インスペクタでは見える太さ（1080p の px）で変える */
function rings(c){var L=(c.look&&c.look.strokes||[]).map(function(s,i){return {s:s,i:i};});L.sort(function(a,b){return a.s[1]-b.s[1];});return L;}
function titlePx(c){return c.fsz||TITLE_PX[c.sz||'中']||59;}
function ringVal(c,n){var L=rings(c),r=L[n];if(!r)return 0;var prev=n>0?L[n-1].s[1]:0;return +((r.s[1]-prev)/2*titlePx(c)).toFixed(1);}
function setRing(c,n,v){var L=rings(c);if(!L[n])return;var vis=L.map(function(r,i){return (r.s[1]-(i>0?L[i-1].s[1]:0))/2;});vis[n]=Math.max(0,v)/titlePx(c);var acc=0;L.forEach(function(r,i){acc+=vis[i]*2;c.look.strokes[r.i]=[r.s[0],+acc.toFixed(4)];});}
export function ringRows(c){var L=rings(c);if(!L.length)return '';if(L.length===1)return numRow('ふちの太さ',c,'bw1');return numRow('内側のふちの太さ',c,'bw1')+numRow('外側のふちの太さ',c,'bw2');}
export function propVal(c,key){if(key==='bw1'||key==='bw2')return ringVal(c,key==='bw1'?0:1);if(String(c.id).indexOf('::')>0){var tq=kfTarget(c,key);if(tq.clip&&tq.clip.kf&&tq.clip.kf[tq.k])return +rawAt(tq.clip,tq.k,S.t.edit).toFixed(3);}if(c.kf&&(KF_PROPS.indexOf(key)>=0||c.kf[key]))return +rawAt(c,key,S.t.edit).toFixed(3);if(key.slice(0,2)==='cc'&&key!=='ccLutAmt'&&c.type==='adj'){var cp=colorOf(c);return cp&&cp[key]!=null?cp[key]:0;}if(key==='xd')return c.xin&&c.xin.d||1;if(key==='fsz'&&c.fsz==null)return TITLE_PX[c.sz||'中']||59;if(key==='spSz')return Math.max(sv(c,'spW'),sv(c,'spH'));return c[key]==null?PROPS[key].def:c[key];}
export function propPct(key,v){var p=PROPS[key];return Math.max(0,Math.min(100,(v-p.min)/(p.max-p.min)*100));}
export function propTxt(key,v){var d=PROPS[key].dec;return fineOf(key)<PROPS[key].step?String(+(+v).toFixed(2)).replace(/^(-?\d+)(?:\.(\d+))?$/,function(m,a,b){b=b||'';while(b.length<d)b+='0';return b?a+'.'+b:a;}):(+v).toFixed(d);}
/* 細かく決められる数値：矢印・スライダーは step ずつ、直接の入力・プレビューでのドラッグ・Alt を押しながらの操作は、この細かさまで */
var FINE={x:.01,y:.01,scale:.01,rot:.01,op:.1,z:.1,rx:.01,ry:.01,sxp:.01,syp:.01,apx:.1,apy:.1,apz:.1,spW:.1,spH:.1,spR:.1,spSW:.1,rsW:.01,rsH:.01,cpL:.01,cpR:.01,cpT:.01,cpB:.01,dcA:.01,dcP:.1,mkX:.01,mkY:.01,mkW:.01,mkH:.01,slX:.01,slY:.01,slW:.01,slH:.01,slR:.01,maskW:.01,maskH:.01,bdW:.1,shX:.1,shY:.1,ls:.1,cx:.1,cy:.1,cz:.1,tx:.1,ty:.1,tz:.1,ca:.01,cb:.01,cr:.01};
export function fineOf(key,op){if(key==='trm')return .001;var p=PROPS[key],f=FINE[key]||(/^zcp\d[xy]$|^z3d[XYZ]$/.test(key)?.01:p.step);return op?Math.max(f,p.step/10):Math.min(f,p.step);}
export function kfDia(at,any){return at||!any?diamond(at):'<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><polygon points="6,1 11,6 6,11 1,6" fill="none" stroke="var(--ac)" stroke-width="1.6"/></svg>';}
export function numRow(label,c,key){var p=PROPS[key],v=propVal(c,key),id=c.id;
  /* ◇：モーション（位置・拡大率・回転・不透明度）は、再生ヘッドの位置にキーフレームを置く・消す。キーフレームがあれば色を付ける */
  /* ◇：動きのほか、エフェクトや文字サイズの値にも付けられる（fxkf.ts。重ねた 2 つ目からのエフェクトの値は除く） */
  /* 重ねた 2 つ目からのエフェクトは、クリップに「重ねた鍵/値の鍵」で持つ（kfTarget） */
  var tg=kfTarget(c,key),tc0=tg.clip,kp=!!tc0&&(isPk(tg.k)||(isAux(tc0)?(isLight(tc0)?lightKeys(tc0):aux3Keys(tc0).concat(camFxKeys(tc0))).indexOf(key)>=0||key==='zsrV'||key==='zagV':(KF_PROPS.indexOf(key)>=0&&(c.type==='media'||c.type==='title'&&c.st!=='credit'||c.type==='adj'&&(key==='x'||key==='y')))||(!!FX_KF[key]&&(tc0.type==='media'||tc0.type==='title'&&tc0.st!=='credit')))),at=kp&&kfIndex(tc0,tg.k,srcTime(tc0,S.t.edit))>=0,any=kp&&hasKf(tc0,tg.k);
  var lk=linkBits(c,key);if(lk&&lk.on)v=+(+lk.v).toFixed(3);
  return '<div class="pr'+(lk?' prx':'')+(lk&&lk.on?' xon':'')+'">'+(kp?'<button class="kf'+(any?' has':'')+'" aria-label="'+label+'のキーフレームを追加／削除" title="キーフレームを追加／削除" aria-pressed="'+at+'"'+A('kfTog',(tc0?tc0.id:id)+'|'+tg.k)+'>'+kfDia(at,any)+'</button>':'<span class="kf" aria-hidden="true"></span>')+(lk?lk.whip:'')+'<span class="t2">'+label+'</span>'+
    '<input type="range"'+(lk&&lk.dis?' disabled':'')+' class="rg" min="'+p.min+'" max="'+p.max+'" step="'+p.step+'" value="'+v+'" style="--p:'+propPct(key,v)+'%" data-in="cp" data-k="'+key+'" data-cid="'+id+'" aria-label="'+label+'">'+
    '<span class="stp"><button aria-label="'+label+'を減らす"'+A('cstep',id+'|'+key+'|-1')+'>'+TRI.l+'</button><button aria-label="'+label+'を増やす"'+A('cstep',id+'|'+key+'|1')+'>'+TRI.r+'</button></span>'+
    '<span class="v hot" tabindex="0" role="spinbutton" aria-label="'+label+'" aria-valuenow="'+v+'" aria-valuemin="'+p.min+'" aria-valuemax="'+p.max+'" data-hot data-k="'+key+'" data-cid="'+id+'" title="左右にドラッグで増減（Shift で大きく、Alt で細かく）、クリックで入力">'+propTxt(key,v)+'<small>'+p.unit+'</small></span></div>'+(lk?lk.line:'');}
/** 合成モード（core/blend.ts） */
export function blendRow(c){return '<div class="fg"><span>合成モード</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="bm" aria-label="合成モード">'+BLEND_MODES.map(function(x){return '<option value="'+x[0]+'"'+((c.bm||'normal')===x[0]?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>';}
export function motionForm(c){return motionRows(c)+
  '<div class="row" style="justify-content:flex-end;padding-top:8px">'+ibt('元に戻す','mreset',c.id,'s')+'</div>';}
/* 3D のときは、位置に奥行きを、回転に X・Y を並べる */
function z3(c){return is3d(c)?numRow('位置 Z',c,'z'):'';}
function rot3(c){return is3d(c)?numRow('回転 X',c,'rx')+numRow('回転 Y',c,'ry')+numRow('回転 Z',c,'rot'):numRow('回転',c,'rot');}
/* 時間：再生速度かタイムリマップと、フレーム補間（speedOps.ts・core/speed.ts） */
function timeRows(c){var on=hasRemap(c),b=function(ic0,t,a){return '<button class="ib" aria-label="'+t+'" title="'+t+'"'+A(a,c.id)+'>'+ic0+'</button>';},vb=function(d){return '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8">'+d+'</svg>';};
  return (on?numRow('時間',c,'trm').replace(/<input type="range"[^>]*>/,'<span style="flex:1"></span>'):numRow('再生速度',c,'spd'))+
  '<div class="fg"><span>タイムリマップ</span><div class="row" style="gap:2px"><label class="row" style="gap:6px;cursor:pointer;margin-right:auto"><input type="checkbox" data-in="trm" data-cid="'+c.id+'"'+(on?' checked':'')+' aria-label="タイムリマップ">オン</label>'+
    b(vb('<path d="M20 6v12l-8-6zM11 6v12l-8-6z"/>'),'逆再生','trmRev')+b(vb('<path d="M9 5v14M15 5v14"/><path d="M3 12h3M18 12h3"/>'),'再生ヘッドの位置に静止を追加（1 秒）','trmHold')+b(vb('<rect x="4" y="5" width="16" height="14"/><path d="M10 9v6M14 9v6"/>'),'クリップ全体を再生ヘッドの位置で静止','trmFrz')+'</div></div>'+
  '<div class="fg"><span>フレーム補間</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="itp" aria-label="フレーム補間" title="スローにしたときの、フレームの補い方">'+[['','なし'],['mix','フレームを合成'],['flow','動きから生成（書き出し時）']].map(function(x){return '<option value="'+x[0]+'"'+((c.itp||'')===x[0]?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>';}
/* 位置・拡大率・回転・不透明度など（図形は、図形の項目の上にこれだけを入れる） */
export function motionRows(c){var vm=c.type==='media'&&M(c.m);return numRow('位置 X',c,'x')+numRow('位置 Y',c,'y')+z3(c)+numRow('拡大率',c,'scale')+rot3(c)+numRow('不透明度',c,'op')+(vm&&vm.k==='映像'?timeRows(c):'')+blendRow(c)+paRow(c)+exprRows(c);}
/* 値を変えて、同じ値を表示している部品（スライダー・数値）をそろえる */
export function setProp(cid,key,v){var c=hostById(cid),p=PROPS[key];if(!c||!p||isNaN(v))return;if(key==='fin'||key==='fout')v=Math.min(v,Math.max(0,cLen(c)-(key==='fin'?fades(c)[1]:fades(c)[0])));var st0=fineOf(key);v=Math.round(Math.max(p.min,Math.min(p.max,v))/st0)*st0;v=+v.toFixed(3);if(key.slice(0,2)==='cc')fillAdj(c);if(key==='xd'){if(c.xin)c.xin.d=v;drawTL();redrawProg();saveP();return;}
  if(key==='bw1'||key==='bw2'){if(!c.look)return;setRing(c,key==='bw1'?0:1,v);
    [].forEach.call(document.querySelectorAll('[data-k="'+key+'"][data-cid="'+cid+'"]'),function(x){if(x.tagName==='INPUT'&&x.type==='range'){x.value=v;x.style.setProperty('--p',propPct(key,v)+'%');}else if(x.hasAttribute('data-hot')){x.firstChild.nodeValue=propTxt(key,v);x.setAttribute('aria-valuenow',v);}});
    redrawProg();saveP();return;}
  /* サイズ：幅と高さを、縦横の比を保ったまま一緒に変える（長いほうの辺の長さ） */
  if(key==='spSz'){var w0=sv(c,'spW'),h0=sv(c,'spH'),r=v/Math.max(w0,h0);c.spW=Math.max(4,Math.round(w0*r));c.spH=Math.max(4,Math.round(h0*r));
    ['spSz','spW','spH'].forEach(function(k2){var v2=propVal(c,k2);[].forEach.call(document.querySelectorAll('[data-k="'+k2+'"][data-cid="'+cid+'"]'),function(x){if(x.tagName==='INPUT'&&x.type==='range'){x.value=v2;x.style.setProperty('--p',propPct(k2,v2)+'%');}else if(x.hasAttribute('data-hot')){x.firstChild.nodeValue=propTxt(k2,v2);x.setAttribute('aria-valuenow',v2);}});});
    redrawSoon();saveP();return;}
  if(key==='trm'){var tm=M(c.m);if(tm&&tm.d)v=Math.min(v,tm.d);}
  /* 再生速度：長さも変わるので、タイムラインも描き直す */
  if(key==='spd'){setSpeed(c,v);[].forEach.call(document.querySelectorAll('[data-k="spd"][data-cid="'+cid+'"]'),function(x){if(x.tagName==='INPUT'&&x.type==='range'){x.value=v;x.style.setProperty('--p',propPct(key,v)+'%');}else if(x.hasAttribute('data-hot')){x.firstChild.nodeValue=propTxt(key,v);x.setAttribute('aria-valuenow',v);}});clipInfo(c);drawTL();sync(S.t.edit,E.playing);redrawProg();saveP();return;}
  /* モーションにキーフレームがあれば、再生ヘッドの位置のキーフレームの値にする */
  var tgs=String(cid).indexOf('::')>0?kfTarget({id:cid},key):null;
  if(tgs&&tgs.clip&&tgs.clip.kf&&tgs.clip.kf[tgs.k])setValue(tgs.clip,tgs.k,S.t.edit,v);else if(KF_PROPS.indexOf(key)>=0||(c.kf&&c.kf[key]))setValue(c,key,S.t.edit,v);else c[key]=v;
  [].forEach.call(document.querySelectorAll('[data-k="'+key+'"][data-cid="'+cid+'"]'),function(x){if(x.tagName==='INPUT'&&x.type==='range'){x.value=v;x.style.setProperty('--p',propPct(key,v)+'%');}else if(x.hasAttribute('data-hot')){x.firstChild.nodeValue=propTxt(key,v);x.setAttribute('aria-valuenow',v);}});
  redrawSoon();saveP();if(key==='vol'||key==='fin'||key==='fout'){sync(S.t.edit,E.playing);drawClipSoon(c.id);}}
/* インスペクタのクリップの欄（イン・アウト・長さ）を、描き直さずに今の値にする */
function clipInfo(c){var set=function(k,v){[].forEach.call(document.querySelectorAll('.cinf-'+k),function(e){e.textContent=v;});};set('in',tc(mediaAt(c,c.in)));set('out',tc(mediaAt(c,c.out)));set('len',mmss(cLen(c)));}
/* 数値をクリックしたときの入力欄 */
export function hotEdit(el){var cid=el.dataset.cid,key=el.dataset.k,c=hostById(cid);if(!c)return;var inp=document.createElement('input');inp.className='inp hotin';inp.type='number';inp.step=fineOf(key)<PROPS[key].step?'any':PROPS[key].step;inp.value=propVal(c,key);inp.setAttribute('aria-label',el.getAttribute('aria-label'));
  el.replaceWith(inp);inp.focus();inp.select();var done=false;
  function fin(ok){if(done)return;done=true;if(ok&&inp.value!==''&&+inp.value!==propVal(c,key)){mark();setProp(cid,key,parseFloat(inp.value));}draw();}
  inp.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();fin(true);}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();fin(false);}});
  inp.addEventListener('blur',function(){fin(true);});}
export function titleForm(c,multi,motion){return '<div style="display:flex;flex-direction:column;gap:6px;padding:4px 0">'+
  /* 位置・文字サイズ・拡大率など（モーション）も同じ項目の上に入れる */
  (motion||'')+
  (multi?'':'<label for="ttext" class="t2">文字</label><textarea class="inp" id="ttext" data-in="ttext" rows="3" placeholder="テキストを入力" style="width:100%;height:78px;padding:6px 8px;resize:none;overflow-y:auto">'+h(c.label)+'</textarea>')+
  fontRow(c)+
  /* 文字の色：スタイルの塗りが 1 色のとき（テキスト＋など）。押すと色選び（colorPicker.ts）が開く */
  (c.look&&typeof c.look.fill==='string'?'<div class="fg"><span>文字の色</span><button class="cpk" data-cpk data-cid="'+c.id+'" data-k="look.fill" data-v="'+h(c.look.fill)+'" aria-label="文字の色" title="文字の色" style="background:'+h(c.look.fill)+'"></button></div>':'')+
  (fontById(c.font).weight?'':'<div class="fg"><span>太さ</span><span class="seg">'+[[400,'細め'],[700,'標準'],[900,'極太']].map(function(x){return btn(x[1],'tSet','weight|'+x[0],'s'+((c.weight||700)===x[0]?' on':''));}).join('')+'</span></div>')+
  (c.st==='credit'||c.st==='shape'?'':'<div class="fg"><span>文字の方向</span><span class="seg">'+[[0,'横書き'],[1,'縦書き']].map(function(x){return btn(x[1],'tSet','vert|'+x[0],'s'+((+c.vert?1:0)===x[0]?' on':''));}).join('')+'</span></div>')+
  '<div class="fg"><span>揃え</span><span class="seg">'+(+c.vert?[['left','上'],['center','中央'],['right','下']]:[['left','左'],['center','中央'],['right','右']]).map(function(x){var cur=c.align||(c.st==='credit'||c.st==='sub'||c.st==='center'?'center':'left');return btn(x[1],'tSet','align|'+x[0],'s'+(cur===x[0]?' on':''));}).join('')+'</span></div>'+
  '<div class="fg"><span>書体</span><span class="seg">'+btn('<b>B</b>','tSet','bold|1','s'+(+c.bold?' on':''),'太字')+btn('<i style="font-family:serif">I</i>','tSet','italic|1','s'+(+c.italic?' on':''),'斜体')+'</span></div>'+
  numRow('行間',c,'lh')+numRow('文字の間隔',c,'ls')+
  /* スタイル：プレビューで文字の一部を選んでいれば、その部分だけに付ける（canvasEdit.ts） */
  '<div class="fg"><span>スタイル</span><select class="inp" data-in="tlook" aria-label="スタイル" style="height:28px;min-width:0;width:100%"><option value="">なし</option>'+(c.look&&!presetById(c.lookId)?'<option value="custom" selected>カスタム</option>':'')+TITLE_PRESETS.map(function(p){return '<option value="'+p.id+'"'+(c.look&&c.lookId===p.id?' selected':'')+'>'+h(p.name)+'</option>';}).join('')+'</select></div>'+
  ringRows(c)+
  /* 背景（文字の後ろの四角）も、スタイルの下に入れる */
  newsForm(c)+(c.st!=='credit'&&c.st!=='shape'?titleBgForm(c):'')+
  (multi?'':'<div class="fg"><span>開始（秒）</span><input class="inp" type="number" step="0.1" min="0" data-in="tstart" value="'+c.start.toFixed(1)+'" aria-label="開始（秒）"></div>')+
  '<div class="fg"><span>長さ（秒）</span><input class="inp" type="number" step="0.1" min="0.5" data-in="tdur" value="'+cLen(c).toFixed(1)+'" aria-label="長さ（秒）"></div>'+
  '<div class="row" style="gap:8px;flex-wrap:wrap">'+(multi?'':ibt('再生ヘッドへ移動','tToHead','','s'))+ibt('削除','delSel','','s')+'</div></div>';}
/* テロップの背景：文字の後ろに四角を敷く（色・不透明度・余白・角の丸み） */
/* ニュース風の帯：帯の色・アクセントの色・札の文字（クリップの nwC・nwC2・nwL。なければスタイルの値） */
export function newsForm(c){var n=c.look&&c.look.news;if(!n)return '';var o={id:c.id,nwC:c.nwC||n.c,nwC2:c.nwC2||n.c2||'#ffffff'};
  return colorRow('帯の色',o,'nwC')+(n.c2?colorRow('アクセントの色',o,'nwC2'):'')+(n.label!=null?'<div class="fg"><span>札の文字</span><input class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="nwL" aria-label="札の文字" value="'+h(c.nwL!=null?c.nwL:n.label)+'"></div>':'');}
export function titleBgForm(c){var on=!!+c.bgOn,col=c.bgC||'#000000';
  return '<div class="fg"><span>背景</span><input type="checkbox" data-in="fxChk" data-cid="'+c.id+'" data-k="bgOn"'+(on?' checked':'')+' aria-label="背景" style="justify-self:start"></div>'+
    (on?'<div class="fg"><span>色</span><button class="cpk" data-cpk data-cid="'+c.id+'" data-k="bgC" data-v="'+h(col)+'" aria-label="背景の色" title="背景の色" style="background:'+h(col)+'"></button></div>'+numRow('不透明度',c,'bgO')+numRow('余白',c,'bgP')+numRow('角の丸み',c,'bgR'):'');}
/* フォントの選択。アプリのフォント（同梱）と PC のフォント（titleStyles.ts の systemFonts）を分けて出す */
function fontRow(c){var cur=c.font||'gothic',sys=systemFonts(),st=systemFontsState(),desk=!!HOST;
  var opt=function(id,name){return '<option value="'+h(id)+'"'+(cur===id?' selected':'')+'>'+h(name)+'</option>';};
  var vis=function(id){return id===cur||!isHidden(id);};
  var add=getAddedFonts().map(function(f){return [ADD_PREFIX+f.id,f.name];});
  var fav=TITLE_FONTS.map(function(f){return [f.id,f.name];}).concat(add,sys.map(function(f){return [SYS_PREFIX+f.family,f.name];})).filter(function(x){return isFav(x[0]);});
  var o=(fav.length?'<optgroup label="お気に入り">'+fav.map(function(x){return opt(x[0],x[1]);}).join('')+'</optgroup>':'')+
    ['ゴシック','明朝','丸ゴシック','デザイン','手書き風'].map(function(g){var M=TITLE_FONTS.filter(function(f){return (f.cat||'ゴシック')===g&&vis(f.id)&&!isFav(f.id);});return M.length?'<optgroup label="'+g+'">'+M.map(function(f){return opt(f.id,f.name);}).join('')+'</optgroup>':'';}).join('');
  var addV=add.filter(function(x){return vis(x[0])&&!isFav(x[0]);}),addMiss=isAddedFont(cur)&&!hasAddedFont(cur);
  if(addV.length||addMiss)o+='<optgroup label="追加したフォント">'+(addMiss?opt(cur,fontById(cur).name+'（この PC にありません）'):'')+addV.map(function(x){return opt(x[0],x[1]);}).join('')+'</optgroup>';
  sys=sys.filter(function(f){var id=SYS_PREFIX+f.family;return vis(id)&&!isFav(id);});
  var missing=isSystemFont(cur)&&!sys.some(function(f){return SYS_PREFIX+f.family===cur;});
  if(sys.length||missing)o+='<optgroup label="PC のフォント'+(sys.length?'（'+sys.length+'）':'')+'">'+(missing?opt(cur,fontById(cur).name+(st==='ok'?'（この PC にありません）':'')):'')+sys.map(function(f){return opt(SYS_PREFIX+f.family,f.name);}).join('')+'</optgroup>';
  var r='<div class="fg"><span>フォント</span><select class="inp" data-in="tfont" aria-label="フォント">'+o+'</select></div>';
  if(!desk&&(st==='error'||!canQueryLocalFonts()))r+='<div class="fg"><span>名前で指定</span><input class="inp" data-in="tfontname" aria-label="PC のフォント名" value="'+(isSystemFont(cur)?h(cur.slice(SYS_PREFIX.length)):'')+'"></div>';
  return r;}
/* テロップのスタイルの一覧（titleStyles.ts）。テロップを選んでいればそのスタイルを変え、選んでいなければ新しく追加する */
export function styleGallery(cat){var t=selTitle(),cur=t&&t.lookId;
  return '<div class="tsg" role="list">'+TITLE_PRESETS.filter(function(p){return (p.cat||'')===(cat||'');}).map(function(p){return '<button class="tsl'+(cur===p.id?' on':'')+'" role="listitem" title="'+h(p.name)+'" aria-label="'+h(p.name)+'"'+(cur===p.id?' aria-pressed="true"':'')+A('tLook',p.id)+'><span class="tsb"><img src="'+presetThumb(p,t&&t.font,t&&t.weight)+'" alt=""></span><span class="tsn">'+h(p.name)+'</span></button>';}).join('')+'</div>';}
/* テロップの位置・文字サイズ・拡大率など（動画のクリップと同じ形） */
export function titleMotion(c){return numRow('位置 X',c,'x')+numRow('位置 Y',c,'y')+z3(c)+numRow('文字サイズ',c,'fsz')+numRow('拡大率',c,'scale')+rot3(c)+numRow('不透明度',c,'op')+blendRow(c)+paRow(c)+exprRows(c);}
/* 色補正（M6）：プリセット・明るさなど・LUT。映像・画像のクリップと調整レイヤー */
export function colorForm(c){var ls=cubeState(c),L=c.ccLut;
  return '<div class="fg"><span>プリセット</span><select class="inp" data-in="ccPreset" data-cid="'+c.id+'" aria-label="色補正のプリセット"><option value="">選ぶ…</option>'+COLOR_PRESETS.map(function(p){return '<option value="'+p.id+'">'+h(p.name)+'</option>';}).join('')+'</select></div>'+
    numRow('明るさ',c,'ccExp')+numRow('コントラスト',c,'ccCon')+numRow('彩度',c,'ccSat')+numRow('色温度',c,'ccTemp')+numRow('色かぶり',c,'ccTint')+numRow('ガンマ',c,'ccGam')+
    '<div class="fg"><span>LUT</span><span class="row" style="gap:6px;min-width:0">'+(L?'<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+h(L.path||L.name)+'">'+h(L.name)+'</span>'+(ls==='missing'?'<span class="t-wn" style="white-space:nowrap">再読み込みしてください</span>':ls==='error'?'<span class="t-wn" style="white-space:nowrap">読めません</span>':'')+btn('解除','ccLutOff',c.id,'s'):'<span class="mu">なし</span>')+btn(L?'変更…':'読み込む…','ccLut',c.id,'s')+'</span></div>'+
    (L?numRow('適用量',c,'ccLutAmt'):'')+
    '<div class="row" style="justify-content:flex-end;padding-top:8px">'+ibt('元に戻す','ccReset',c.id,'s')+'</div>';}
/* 図形の欄：形・幅・高さ・角丸・線の太さ・塗り・線の色（星は先の数と内側の大きさも） */
export function shapeForm(c){var k=sv(c,'spK'),chk='<input type="checkbox" data-in="fxChk" data-cid="'+c.id+'" data-k="spFillOn"'+(+sv(c,'spFillOn')?' checked':'')+' aria-label="塗りつぶす" style="justify-self:start">';
  return '<div class="fg"><span>形</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="spK" aria-label="図形の形">'+SHAPES.map(function(x){return '<option value="'+x[0]+'"'+(k===x[0]?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>'+
    (k==='path'?shapePathRows(c)+numRow('角丸',c,'spR'):numRow('サイズ',c,'spSz')+(isLine(k)?numRow('線の長さ',c,'spW')+numRow('線の太さ',c,'spH'):numRow('幅',c,'spW')+numRow('高さ',c,'spH')+(k!=='circle'?numRow('角丸',c,'spR'):''))+(k==='star'?numRow('先の数',c,'spN')+numRow('内側の大きさ',c,'spIn'):k==='poly'?numRow('頂点の数',c,'spN'):'')+shapePathRows(c))+
    '<div class="fg"><span>塗りつぶし</span>'+chk+'</div>'+colorRow('塗りの色',c,'spFill')+numRow('ストローク',c,'spSW')+(+sv(c,'spSW')>0||hasKf(c,'spSW')?strokeRows(c)+lineRows(c):strokeRows(c));}
/* 線の細かい設定：位置・端・角・破線・先細り */
function lineRows(c){var sel=function(k,l,L){return '<div class="fg"><span>'+l+'</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="'+k+'" aria-label="'+l+'">'+L.map(function(x){return '<option value="'+x[0]+'"'+(sv(c,k)===x[0]?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>';};
  return sel('spPos','線の位置',[['out','外側'],['center','中央'],['in','内側']])+sel('spCap','線の端',[['butt','平ら'],['round','丸'],['square','四角']])+sel('spJn','線の角',[['auto','自動'],['miter','角'],['round','丸'],['bevel','面取り']])+
    numRow('破線の長さ',c,'spDsh')+(+sv(c,'spDsh')>0||hasKf(c,'spDsh')?numRow('破線の間隔',c,'spGap')+numRow('破線のずれ',c,'spDO'):'')+numRow('始点の先細り',c,'spTS')+numRow('終点の先細り',c,'spTE');}
/* 図形のストロークの塗り：単色・グラデーション・画像（素材の画像） */
/* 画像を選ぶ欄の下：ファイルから新しく読み込んで、そのまま選ぶ */
export function pickBtn(c,key){return '<div class="fg"><span></span>'+btn('画像ファイルを読み込み','fxPick',key+'|'+c.id,'s')+'</div>';}
function strokeRows(c){var t=sv(c,'spStT'),imgs=P.media.filter(function(m){return m.k==='画像'&&m.url&&!m.glb&&!m.mot;}),opt=function(v,l,cur){return '<option value="'+v+'"'+(cur===v?' selected':'')+'>'+h(l)+'</option>';};
  return '<div class="fg"><span>ストロークの塗り</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="spStT" aria-label="ストロークの塗り">'+opt('color','単色',t)+opt('grad','グラデーション',t)+opt('image','画像',t)+'</select></div>'+
    (t==='grad'?colorRow('始まりの色',c,'spStroke')+colorRow('終わりの色',c,'spStroke2')+numRow('角度',c,'spStAng'):
     t==='image'?'<div class="fg"><span>画像</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="spStImg" aria-label="ストロークの画像">'+opt('','（選ぶ）',sv(c,'spStImg'))+imgs.map(function(m){return opt(m.id,m.n,sv(c,'spStImg'));}).join('')+'</select></div>'+pickBtn(c,'spStImg'):
     colorRow('ストロークの色',c,'spStroke'));}
/* 調整レイヤーの範囲：幅・高さ（画面に対する %）と中心の位置（キーフレームで動かせる） */
export function maskForm(c){return '<div class="fg"><span>形</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="maskS" aria-label="範囲の形">'+[['rect','四角'],['ellipse','楕円'],['path','パス']].map(function(x){return '<option value="'+x[0]+'"'+((c.maskS||'rect')===x[0]?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>'+
  /* パス：プレビューに点を置いて形を描く（エフェクトページのプレビューで） */
  (c.maskS==='path'?'<div class="fg"><span>パス</span><span class="row" style="gap:6px">'+'<button class="b s'+(S.pDraw&&S.pDraw.cid===c.id?' on':'')+'" data-a="pathDraw" data-v="'+c.id+'">'+(c.maskP&&c.maskP.length>=3?'描き直す':'パスを描く')+'</button>'+(c.maskP&&c.maskP.length>=3?'<span class="mu">点 '+c.maskP.length+' 個</span>':'')+'</span></div>':'')+
  numRow('幅',c,'maskW')+numRow('高さ',c,'maskH')+numRow('位置 X',c,'x')+numRow('位置 Y',c,'y')+numRow('回転',c,'rot')+numRow('境界のぼかし',c,'maskF')+'<div class="fg"><span>外側に掛ける</span><input type="checkbox" data-in="fxChk" data-cid="'+c.id+'" data-k="maskI"'+(+c.maskI?' checked':'')+' aria-label="範囲外に適用" style="justify-self:start"></div>';}
/* スタイル（deco.ts）の欄：色・選択・チェックの行 */
/* 演出のトランジションの色（色を変えられる種類だけ） */
export function trColorRow(c,k){var d=fxColorOf(k);if(!d)return '';var o={id:c.id,xc:c.xc||d};return colorRow('色',o,'xc');}
export function colorRow(label,c,key){var cv=c[key]!=null?c[key]:dv(c,key)!=null?dv(c,key):sv(c,key);
  /* 押すと独自の色選びメニュー（colorPicker.ts）が開く */
  return '<div class="fg"><span>'+label+'</span><button class="cpk" data-cpk data-cid="'+c.id+'" data-k="'+key+'" data-v="'+h(cv)+'" aria-label="'+label+'" title="'+label+'" style="background:'+h(cv)+'"></button></div>';}
/* 付けているスタイルだけ出す。それぞれに「外す」 */
export function offBtn(c,keys){return '<div class="row" style="justify-content:flex-end;padding-top:8px">'+ibt('削除','fxOff',c.id+'|'+keys.join(','),'s')+'</div>';}
var ST_KEYS={stBorder:['bdW','bdC'],stShadow:['shOp','shX','shY','shB','shC'],stCrop:['cpL','cpR','cpT','cpB'],stMask:['mkS','mkX','mkY','mkW','mkH','mkF','mkInv','mkR','mkN','mkIn'],stGrad:['grOp','grAng','grA','grB'],stBevel:['bvW','bvL']};
/** マスクの設定：形（図形タブのすべての形）・位置・大きさ・角丸・頂点の数・ぼかし・反転。none で「なし」も選べる */
export function maskRows(c,none){
  var k=dv(c,'mkS'),opts=(none?[['','なし']]:[]).concat(SHAPES.map(function(x){return [x[0]==='circle'?'ellipse':x[0],x[1]];}));
  var sel='<div class="fg"><span>形</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="mkS" aria-label="マスクの形">'+opts.map(function(x){return '<option value="'+x[0]+'"'+(k===x[0]?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>';
  if(!k)return sel;
  return sel+numRow('中心 X',c,'mkX')+numRow('中心 Y',c,'mkY')+numRow('幅',c,'mkW')+numRow('高さ',c,'mkH')+
    (k!=='ellipse'?numRow('角丸',c,'mkR'):'')+(k==='poly'||k==='star'?numRow(k==='star'?'先の数':'頂点の数',c,'mkN'):'')+(k==='star'?numRow('内側の大きさ',c,'mkIn'):'')+
    numRow('境界のぼかし',c,'mkF')+'<div class="fg"><span>反転</span><input type="checkbox" data-in="fxChk" data-cid="'+c.id+'" data-k="mkInv"'+(+dv(c,'mkInv')?' checked':'')+' aria-label="マスクを反転" style="justify-self:start"></div>';
}
export function styleOn(c,key){return key==='stBorder'?dv(c,'bdW')>0:key==='stShadow'?dv(c,'shOp')>0:key==='stCrop'?(dv(c,'cpL')>0||dv(c,'cpR')>0||dv(c,'cpT')>0||dv(c,'cpB')>0):key==='stMask'?!!dv(c,'mkS'):key==='stGrad'?dv(c,'grOp')>0:dv(c,'bvW')>0;}
export function styleForms(c){var sec=function(key,title,body){return styleOn(c,key)?fsec(key,title,null,body+offBtn(c,ST_KEYS[key]),2):'';};
  return sec('stBorder','縁取り',numRow('太さ',c,'bdW')+colorRow('色',c,'bdC'))+
    sec('stShadow','シャドー',numRow('不透明度',c,'shOp')+numRow('ずれ X',c,'shX')+numRow('ずれ Y',c,'shY')+numRow('ぼかし',c,'shB')+colorRow('色',c,'shC'))+
    sec('stCrop','クリッピング',numRow('左',c,'cpL')+numRow('右',c,'cpR')+numRow('上',c,'cpT')+numRow('下',c,'cpB'))+
    sec('stMask','マスク',maskRows(c,true))+
    sec('stGrad','グラデーション',numRow('不透明度',c,'grOp')+numRow('角度',c,'grAng')+colorRow('始まりの色',c,'grA')+colorRow('終わりの色',c,'grB'))+
    sec('stBevel','凸エッジ',numRow('幅',c,'bvW')+numRow('光の強さ',c,'bvL'));}
/* テロップの登場・退場のアニメーション（titleAnim.ts） */
export function titleAnimForm(c){var row=function(lb,key,list){var a=c[key]||{},k=a.k||'';
    return '<div class="fg"><span>'+lb+'</span><span class="row" style="gap:6px;min-width:0"><select class="inp grow" data-in="tanimK" data-key="'+key+'" aria-label="'+lb+'の動き">'+list.map(function(x){return '<option value="'+x[0]+'"'+(x[0]===k?' selected':'')+'>'+h(x[1])+'</option>';}).join('')+'</select>'+
      '<input class="inp" type="number" min="0.1" max="5" step="0.1" data-in="tanimD" data-key="'+key+'" value="'+(a.d||ANIM_DEF)+'" aria-label="'+lb+'の長さ（秒）" style="width:64px"'+(k?'':' disabled')+'><span class="mu">秒</span></span></div>';};
  return '<div style="display:flex;flex-direction:column;gap:6px;padding:4px 0">'+row('登場','tin',TITLE_IN)+row('退場','tout',TITLE_OUT)+'</div>'+charForm(c);}
/* 立体化（core/solid.ts）：厚さ・角の形・面ごとの質感・3D の回転 */
function exSel(c,label,key,list){var v=ev(c,key);return '<div class="fg"><span>'+label+'</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="'+key+'" aria-label="'+label+'">'+list.map(function(x){return '<option value="'+x[0]+'"'+(x[0]===v?' selected':'')+'>'+h(x[1])+'</option>';}).join('')+'</select></div>';}
/* 面に貼るクリップ（core/skin3.ts）：いっしょに映る時間があるものを先に出す */
function skinRows(c,v,key,col){var L=P.clips.filter(function(x){return x!==c&&canSkin(x,M);}),on=function(x){return x.start<cEnd(c)&&cEnd(x)>c.start;},q=v&&C(v),nm=function(x){var m=x.m&&M(x.m);return (x.type==='title'?String(x.label||i18t('テロップ')).split('\n')[0]:x.label||(m?m.n:''))||i18t('クリップ');},opt=function(x){return '<option value="'+x.id+'"'+(x.id===v?' selected':'')+'>'+h(x.tr+'　'+nm(x)+'　'+tc(x.start))+'</option>';};
  L.sort(function(a,b){return (on(b)?1:0)-(on(a)?1:0)||a.start-b.start;});
  return '<div class="fg"><span>貼るクリップ</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="'+key+'" aria-label="貼るクリップ" data-noi18n><option value="">'+h(i18t('（選ぶ）'))+'</option>'+L.map(opt).join('')+'</select></div>'+
    colorRow('下地の色',c,col)+'<div class="fg"><span>画面にも表示</span><input type="checkbox" data-in="fxChk" data-cid="'+c.id+'" data-k="skV"'+(+c.skV?' checked':'')+' aria-label="画面にも表示" style="justify-self:start"></div>'+
    (!L.length?'<p class="note">映像・画像・テロップのクリップをタイムラインに置くと、ここで選べます。</p>':q&&!on(q)?'<p class="note">このクリップと同じ時間に映るように、貼るクリップを並べてください。</p>':'');}
function exChk(c,label,key){return '<div class="fg"><span>'+label+'</span><input type="checkbox" data-in="fxChk" data-cid="'+c.id+'" data-k="'+key+'"'+(+ev(c,key)?' checked':'')+' aria-label="'+label+'" style="justify-self:start"></div>';}
export function solidForm(c){var on=isSolid(c),r='<div class="fg"><span>立体にする</span><input type="checkbox" data-in="exOn" data-cid="'+c.id+'"'+(on?' checked':'')+' aria-label="立体にする" style="justify-self:start"></div>';if(!on)return r;
  var p=EX_PARTS.some(function(x){return x[0]===S.exPart;})?S.exPart:'F',k='ex'+p,m=ev(c,k+'m'),bv=ev(c,'exK'),imgs=P.media.filter(function(x){return x.k==='画像'&&x.url&&!x.glb&&!x.mot;}),sub=function(t){return '<div class="fsub">'+t+'</div>';};
  r+='<div class="fg"><span>質感の見本</span><select class="inp" data-in="exPre" data-cid="'+c.id+'" aria-label="質感の見本"><option value="">選ぶ…</option>'+EX_PRESETS.map(function(x){return '<option value="'+x.id+'">'+h(x.name)+'</option>';}).join('')+'</select></div>'+
    sub('厚み')+numRow('厚さ',c,'exD')+exSel(c,'厚みの基準','exB',EX_BASES)+numRow('縦横の拡大',c,'exS')+
    sub('角')+exSel(c,'角の形','exK',EX_BEVELS)+(bv!=='none'?numRow('角の幅',c,'exW')+numRow('角の深さ',c,'exH')+(bv!=='cham'?numRow('なめらかさ',c,'exN'):'')+exChk(c,'背面も削る','exBk'):'')+
    sub('質感')+'<div class="fg"><span>面</span><select class="inp" data-in="exPart" aria-label="質感を変える面">'+EX_PARTS.map(function(x){return '<option value="'+x[0]+'"'+(x[0]===p?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>'+exSel(c,'種類',k+'m',EX_MODES[p]);
  if(m==='col')r+=colorRow('色',c,k+'c');
  if(m==='gr')r+=colorRow(p==='S'?'手前の色':'上の色',c,k+'c')+colorRow(p==='S'?'奥の色':'下の色',c,k+'d');
  if(m==='img')r+=exSel(c,'画像',k+'i',[['','（選ぶ）']].concat(imgs.map(function(x){return [x.id,x.n];})))+pickBtn(c,k+'i');
  if(m==='clip')r+=skinRows(c,exMat(c,p).q,k+'q',k+'c');
  if(m!=='same')r+=(m!=='tex'?numRow('粗さ',c,k+'r')+numRow('金属感',c,k+'t')+numRow('発光',c,k+'e'):'')+numRow('不透明度',c,k+'o');
  return r+sub('輪郭')+exChk(c,'縁取りを含む','exOl')+numRow('しきい値',c,'exT')+exChk(c,'影と光を残す','exG');}
/* 3D の物（core/model3.ts）：大きさ・質感・モデルの動き */
export function modelForm(c){var p=isPrim(c),m=p?null:M(c.m),g=m&&m.glb,md=mv(c,'mdM'),an=g&&g.an||[],imgs=P.media.filter(function(x){return x.k==='画像'&&x.url&&!x.glb&&!x.mot;}),r='',sel=function(label,key,list){var v=String(mv(c,key));return '<div class="fg"><span>'+label+'</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="'+key+'" aria-label="'+label+'">'+list.map(function(x){return '<option value="'+x[0]+'"'+(String(x[0])===v?' selected':'')+'>'+h(x[1])+'</option>';}).join('')+'</select></div>';};
  if(p)r+=sel('形','md',MODELS)+numRow('幅',c,'mdW')+numRow('高さ',c,'mdH')+(c.md==='tor'?numRow('太さ',c,'mdK'):c.md==='pln'?'':numRow('奥行き',c,'mdD'));
  else r+=numRow('大きさ',c,'mdS')+(g?kv('ポリゴン',triText(g.tri))+'<div class="fg"><span>材質</span>'+btn('モデルを編集','mdeOpen',m.id,'s')+'</div>':'');
  r+=sub3('質感')+sel('種類','mdM',(p?[]:[['own','もとのまま']]).concat([['col','単色'],['img','画像'],['clip','クリップ']]));
  if(md==='img')r+=sel('画像','mdI',[['','（選ぶ）']].concat(imgs.map(function(x){return [x.id,x.n];})))+pickBtn(c,'mdI');
  if(md==='clip')r+=skinRows(c,mv(c,'mdQ'),'mdQ','mdC');
  if(md==='col')r+=colorRow('色',c,'mdC');
  if(md!=='own')r+=numRow('粗さ',c,'mdR')+numRow('金属感',c,'mdT')+numRow('発光',c,'mdE');
  r+=numRow('不透明度',c,'mdO');
  if(an.length)r+=sub3('モデルのモーション')+sel('モーション','mdA',[[-1,'なし']].concat(an.map(function(a,i){return [i,a.n+'（'+a.d.toFixed(1)+' 秒）'];})))+(+mv(c,'mdA')>=0?sel('終わったあと','mdL',[['loop','繰り返す'],['once','最後の姿勢で止める']])+numRow('速さ',c,'mdV')+numRow('始まり',c,'mdF'):'');
  return r;}
/* 3D の配置（core/scene3.ts）：3D にする・奥行きと向き・回転の中心・親子付け */
/* 表情の名前はファイルごとに違うので、見つけたときに足す */
export function exReg(x,m){x.ex.concat(m?mixes(m):[]).forEach(function(n){var k=exKey(n);if(!PROPS[k])PROPS[k]={min:0,max:100,step:1,unit:'%',def:0,dec:0};if(m||!FX_KF[k])FX_KF[k]='表情：'+(exNameOf(m,n)||exLabel(n));});}
/* VRM のキャラクター（core/vrm3.ts）：姿勢・表情・視線・揺れ */
export function vrmForm(c,x){var md=M(c.m),mx=mixes(md);exReg(x,md);var sel=function(label,key,list){var v=String(vr(c,key));return '<div class="fg"><span>'+label+'</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="'+key+'" aria-label="'+label+'">'+list.map(function(q){return '<option value="'+q[0]+'"'+(q[0]===v?' selected':'')+'>'+q[1]+'</option>';}).join('')+'</select></div>';},lk=vr(c,'vrL');
  var r=sub3('表情').replace('class="','class="first ')+(x.bl||x.ex.indexOf('blink')>=0?sel('まばたき','vrB',[['','自動'],['off','しない']]):'')+mx.map(function(n){return numRow(h(exNameOf(md,n)),c,exKey(n));}).join('')+(x.eg?(x.ex.length?'<p class="mu" style="margin:0">下の「表情」の欄で調整できます。</p>':noEx):x.ex.length?x.ex.map(function(n){return numRow(h(exNameOf(md,n)||(n==='blink'?'目を閉じる':exLabel(n))),c,exKey(n));}).join(''):noEx);
  if(mouthOf(x.ex)){var mo=vr(c,'vrM')==='on';r+=sub3('口の動き')+'<div class="fg"><span>声に合わせる</span><input type="checkbox" data-in="chk3" data-cid="'+c.id+'" data-k="vrM" data-on="on"'+(mo?' checked':'')+' aria-label="声に合わせて口を動かす"></div>'+(mo?sel('音声','vrT',[['','同じ時間の音声すべて']].concat(P.tracks.filter(function(t){return t.kind==='a';}).map(function(t){return [t.id,h(t.id+(t.name?' '+t.name:''))];})))+numRow('口の大きさ',c,'vrO'):'');}
  if(x.look)r+=sub3('視線')+sel('見る所','vrL',[['','正面'],['cam','カメラ'],['man','向きを決める']])+(lk==='man'?numRow('左右',c,'vrX')+numRow('上下',c,'vrY'):'');
  if(x.sp)r+=sub3('髪と服の揺れ')+sel('揺れ','vrS',[['','あり'],['off','なし']])+(vr(c,'vrS')==='off'?'':numRow('硬さ',c,'vrK')+numRow('風の強さ',c,'vrW')+(hasKf(c,'vrW')||+vr(c,'vrW')>0?numRow('風の向き',c,'vrD'):''));
  return r;}
var noEx='<p class="mu" style="margin:0">このモデルには、表情が入っていません。</p>';
/** MMD のモデルの表情（数が多いので、目・口・眉などに分け、最初は「目」だけ開く） */
function exSecs(c,x){if(!x.eg)return '';var i=0;return x.eg.map(function(g,n){var k='vrE'+n,L=x.ex.slice(i,i+=g[1]);if(S.open[k]===undefined&&n)S.open[k]=0;
  return fsec(k,'表情（'+g[0]+'）',null,L.map(function(q){return numRow(h(exNameOf(M(c.m),q)||q),c,exKey(q));}).join(''),1);}).join('');}
/** 利用条件（注意するものに色を付ける）。Readme などの本文は、そのまま見せる */
export function licRows(x){return licList(x)+(x.tx?x.tx.map(function(q){return '<div style="margin:8px 12px 0"><b'+(q.n==='モデルの説明'?'':' data-noi18n')+'>'+h(q.n)+'</b><pre data-noi18n style="margin:4px 0 0;max-height:220px;overflow:auto;white-space:pre-wrap;word-break:break-word;font:inherit;user-select:text;padding:8px;border:1px solid var(--dv)">'+h(q.t)+'</pre></div>';}).join('')+(x.tx.some(function(q){return q.n!=='モデルの説明';})?'':'<p class="mu" style="margin:8px 12px 0">Readme が見つかりません。配布元で利用条件を確認してください。</p>'):'');}
function licList(x){return x.lic&&x.lic.length?x.lic.map(function(q){return kv(q[0],'<span'+(/^(だれでも|作者だけ|許可|禁止|個人の|法人も可|不要$|必要$|再配布禁止|そのほか（下)/.test(q[1])?'':' data-noi18n')+' style="word-break:break-word"'+(q[2]?' class="t-wn"':'')+'>'+(/^https?:\/\//.test(q[1])?'<a href="'+h(q[1])+'" target="_blank" rel="noopener">'+h(q[1])+'</a>':h(q[1]))+'</span>');}).join(''):'<p class="mu" style="margin:0 12px">ファイルに利用条件が書かれていません。配布元で確認してください。</p>';}
function sub3(t){return '<div class="fsub">'+t+'</div>';}
function parRow(c){var L=P.clips.filter(function(x){return x.id!==c.id&&canParent(x)&&T(x.tr)&&T(x.tr).kind==='v'&&!loops(x,c.id,C);});
  var nm=function(x){var m=x.m&&M(x.m);return (x.type==='title'?String(x.label||'テロップ').split('\n')[0]:x.label||(m?m.n:''))||'クリップ';};
  L.sort(function(a,b){return !!b.nul-!!a.nul||a.start-b.start;});
  return '<div class="fg"><span>親</span><select class="inp" data-in="par3" data-cid="'+c.id+'" aria-label="親"><option value="">なし</option>'+L.map(function(x){return '<option value="'+x.id+'"'+(x.id===c.par?' selected':'')+'>'+h(nm(x).slice(0,24)+'（'+x.tr+'・'+mmss(x.start)+'）')+'</option>';}).join('')+'</select></div>'+holdRow(c);}
/* キャラクターの手などに付ける */
function holdRow(c){var p=c.par&&C(c.par),L=p?holdBones(p,S.t.edit):[];if(!L.length&&!c.parb)return '';
  return '<div class="fg"><span>付ける場所</span><select class="inp" data-in="hold3" data-cid="'+c.id+'" aria-label="付ける場所"><option value="">全体</option>'+L.map(function(x){return '<option value="'+h(x[0])+'"'+(x[0]===c.parb?' selected':'')+(p.md&&/^g\d/.test(x[0])?' data-noi18n':'')+'>'+h({leftHand:'左手',rightHand:'右手'}[x[0]]||x[1])+'</option>';}).join('')+'</select></div>'+(c.parb?'<div class="row" style="justify-content:flex-end;margin:0 0 4px">'+btn('この場所に合わせる','hold3',c.id,'s')+'</div>':'');}
export function place3Form(c){var r=c.md?'':'<div class="fg"><span>3D にする</span><input type="checkbox" data-in="d3On" data-cid="'+c.id+'"'+(c.d3?' checked':'')+' aria-label="3D にする"></div>';if(!c.d3&&!c.md)return r;
  return r+parRow(c)+pathRow(c)+chk3(c,'カメラを向く','bbd',1)+(isSolid(c)||c.md?'':chk3(c,'裏側を隠す','d3s','f'))+numRow('横の拡大',c,'sxp')+numRow('縦の拡大',c,'syp')+
    sub3('回転の中心')+numRow('中心 X',c,'apx')+numRow('中心 Y',c,'apy')+numRow('中心 Z',c,'apz')+litRows(c);}
function chk3(c,label,key,val){return '<div class="fg"><span>'+label+'</span><input type="checkbox" data-in="chk3" data-cid="'+c.id+'" data-k="'+key+'" data-on="'+val+'"'+(c[key]?' checked':'')+' aria-label="'+label+'"></div>';}
/* 動きの通り道（位置のキーフレームが 2 つ以上あるとき） */
function pathRow(c){if(pathOf(c).length<2)return '';var v=curved(c,pathKeys(c));return '<div class="fg"><span>通り道</span><select class="inp" data-in="path3" data-cid="'+c.id+'" aria-label="通り道"><option value="">直線</option><option value="1"'+(v?' selected':'')+'>曲線</option></select></div>';}
function pickRow(c,label,key,list){return '<div class="fg"><span>'+label+'</span><select class="inp" data-in="'+key+'" data-cid="'+c.id+'" aria-label="'+label+'"><option value="">選ぶ…</option>'+list.map(function(x){return '<option value="'+x[0]+'">'+x[1]+'</option>';}).join('')+'</select></div>';}
/* 被写界深度・手ぶれ・文字ごとの 3D（core/cam3.ts） */
function dofForm(c){var r=chk3(c,'ピントをぼかす','df',1);if(!c.df)return r;if(c.co)return r+'<p class="mu" style="margin:8px 0 0">平行投影のときは、ぼけません。</p>';
  var L=P.clips.filter(function(x){return (is3d(x)||isNull3(x))&&x.start<cEnd(c)&&cEnd(x)>c.start;}).sort(function(a,b){return a.start-b.start;}),nm=function(x){var m=x.m&&M(x.m);return (x.type==='title'?String(x.label||'テロップ').split('\n')[0]:x.label||(m?m.n:''))||'クリップ';};
  return r+sel4(c,'合わせる所','dfT',[['','距離で決める'],['at','目標点']].concat(L.map(function(x){return [x.id,h(nm(x).slice(0,24)+'（'+x.tr+'・'+mmss(x.start)+'）')];})))+(c.dfT?'':numRow('ピントの距離',c,'dfD'))+numRow('絞り',c,'dfA')+numRow('ぼけの量',c,'dfB');}
function shakeForm(c){return chk3(c,'揺らす','sk',1)+(c.sk?numRow('位置の揺れ',c,'skP')+numRow('向きの揺れ',c,'skR')+numRow('速さ',c,'skF'):'');}
/* アニメーションの欄の「3D の動き」：1 文字ずつの 3D。選ぶと、クリップの 3D もオンになる */
function charForm(c){if(c.st==='shape')return '';var k=charMoveOf(c),r='<div class="fg"><span>3D の動き</span><select class="inp" data-in="charMv" data-cid="'+c.id+'" aria-label="3D の動き（1 文字ずつ）" title="1 文字ずつ、3D で動かします">'+[['','なし']].concat(CHAR_MOVES,[['x','カスタム']]).map(function(x){return '<option value="'+x[0]+'"'+(x[0]===k?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>';if(!k)return r;
  return r+numRow('位置 X',c,'chX')+numRow('位置 Y',c,'chY')+numRow('位置 Z',c,'chZ')+numRow('回転 X',c,'chA')+numRow('回転 Y',c,'chB')+numRow('回転 Z',c,'chC')+numRow('不透明度',c,'chO')+sub3('時間差')+numRow('1 文字の遅れ',c,'chD')+sel4(c,'順番','chN',CHAR_ORD);}
var LENS=[15,20,24,35,50,85,135,200];
function camForm(c){var f=num3(c,'fl',S.t.edit),fw=Math.round(2*Math.atan(18/f)*1800/Math.PI)/10;
  return '<div class="fg"><span>種類</span><select class="inp" data-in="cam1" data-cid="'+c.id+'" aria-label="カメラの種類"><option value="">目標点を見る</option><option value="1"'+(c.c1?' selected':'')+'>向きを直接決める</option></select></div>'+
    sub3('カメラの位置')+numRow('位置 X',c,'cx')+numRow('位置 Y',c,'cy')+numRow('位置 Z',c,'cz')+
    (c.c1?sub3('向き')+numRow('上下の向き',c,'ca')+numRow('左右の向き',c,'cb'):sub3('目標点')+numRow('目標点 X',c,'tx')+numRow('目標点 Y',c,'ty')+numRow('目標点 Z',c,'tz'))+numRow('傾き',c,'cr')+
    sub3('レンズ')+'<div class="fg"><span>レンズの見本</span><select class="inp" data-in="lens3" data-cid="'+c.id+'" aria-label="レンズの見本"><option value="">選ぶ…</option>'+LENS.map(function(x){return '<option value="'+x+'"'+(x===f?' selected':'')+'>'+x+' mm</option>';}).join('')+'</select></div>'+numRow('焦点距離',c,'fl')+kv('画角（横）',fw+'°')+chk3(c,'平行投影','co',1)+
    numRow('シャッター角',c,'mb')+sub3('モーション')+pickRow(c,'プリセット','camMv',CAM_MOVES)+pathRow(c)+sub3('親子付け')+parRow(c);}
/* ライト（core/light3.ts） */
function sel4(c,label,key,list){return '<div class="fg"><span>'+label+'</span><select class="inp" data-in="fxSel" data-cid="'+c.id+'" data-k="'+key+'" aria-label="'+label+'">'+list.map(function(x){return '<option value="'+x[0]+'"'+((c[key]||'')===x[0]?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>';}
function chk4(c,label,key){return '<div class="fg"><span>'+label+'</span><input type="checkbox" data-in="fxChk" data-cid="'+c.id+'" data-k="'+key+'"'+(c[key]!==0&&(c[key]||/^lg(On|Cs|Rs)$/.test(key))?' checked':'')+' aria-label="'+label+'" style="justify-self:start"></div>';}
function lightForm(c){var k=c.lgt,amb=k==='amb',far=k==='spot'||k==='point';
  return sel4(c,'種類','lgt',LIGHTS)+colorRow('色',c,'lgC')+numRow('明るさ',c,'lgI')+
    (amb?'':sub3('ライトの位置')+numRow('位置 X',c,'cx')+numRow('位置 Y',c,'cy')+numRow('位置 Z',c,'cz'))+
    (k==='dir'||k==='spot'?sub3('目標点')+numRow('目標点 X',c,'tx')+numRow('目標点 Y',c,'ty')+numRow('目標点 Z',c,'tz'):'')+
    (k==='spot'?sub3('円すい')+numRow('角度',c,'lgA')+numRow('ふちのぼかし',c,'lgF'):'')+
    (far?sub3('距離による減り方')+sel4(c,'減り方','lgK',FALLS)+(c.lgK?numRow('距離',c,'lgR'):''):'')+
    (amb?'':sub3('影')+chk4(c,'影を落とす','lgS')+(c.lgS?numRow('濃さ',c,'lgD')+numRow('ぼかし',c,'lgB'):'')+sub3('親子付け')+parRow(c))+
    (!amb&&!P.clips.some(function(x){return x.lgt==='amb';})?'<p class="mu" style="margin:8px 0 0">環境光を置いていないときは、明るさ '+AMB_DEF+'% の環境光が入ります。</p>':'');}
/** 3D のクリップの、光と影の受け方。ライトを置いたプロジェクトでだけ出す */
function litRows(c){if(!P.clips.some(isLight))return '';var on=c.lgOn!==0;
  return sub3('ライト')+chk4(c,'光を受ける','lgOn')+(on?chk4(c,'影を受ける','lgRs'):'')+chk4(c,'影を落とす','lgCs')+(on&&!isSolid(c)&&!c.md?numRow('つや',c,'lgSp'):'');}
function nullForm(c){return numRow('位置 X',c,'x')+numRow('位置 Y',c,'y')+numRow('位置 Z',c,'z')+numRow('拡大率',c,'scale')+numRow('回転 X',c,'rx')+numRow('回転 Y',c,'ry')+numRow('回転 Z',c,'rot')+pathRow(c)+parRow(c)+exprRows(c);}
export function selTitle(){var c=primary();return c&&c.type==='title'?c:null;}
/** 開始・長さを数で決めるもの（テロップ・トランジションのオブジェクト） */
export function selTimed(){var c=primary();return c&&(c.type==='title'||c.type==='trans')?c:null;}
/* インスペクタ：いちばん下に「クリップの色」 */
/** インスペクタの欄を、鍵ごとに分けて返す（エフェクトコントロールでも同じ項目を編集できるように）。c が選んでいるものでなければ、c を選んだときの欄 */
/** タイムラインの部分（左のツール・スナップ・トラックの追加・書き出し範囲・タイムライン・拡大率）。編集ページとエフェクトページで使う */
/** 再生ボタンの帯の、スナップとトラックを追加（編集・エフェクトのページで同じもの） */
export function tlTools(){return '<button class="ib tlib'+(S.snap?' on':'')+'" aria-pressed="'+S.snap+'"'+A('snapT')+' title="スナップ（N キー）" aria-label="スナップ">'+ic('magnet',16)+'</button><button class="ib tlib" aria-label="トラックを追加" title="トラックを追加"'+A('addTrk')+'>'+ic('addTrk',16)+'</button>';}
export function tlPanel(compact){var tools=[['select','選択',keyOf('tSel')],['split','分割',keyOf('tSplit')],['trash','削除',''],['hand','ハンド',keyOf('tHand')],['text','文字','']],rngOn=P.pin!=null||P.pout!=null;
  return '<div style="flex:1;min-height:0;display:flex">'+(fxNew()?'':'<div class="tlside" style="width:'+(compact?'36px':'44px')+';flex:none;display:flex;flex-direction:column;align-items:center;gap:2px;padding-top:'+(compact?'4px':'6px')+';background:var(--bg1);border-right:1px solid var(--ln)">'+
      tools.map(function(t){var on=S.tool===t[0];return '<button aria-label="'+t[1]+'" title="'+t[1]+(t[2]?'（'+t[2]+' キー）':'')+'" aria-pressed="'+on+'"'+A('tool',t[0])+' style="width:'+(compact?'30px;height:28px;':'38px;height:44px;')+'padding:0;border:0;border-radius:4px;background:'+(on?'var(--bg4)':'transparent')+';color:'+(on?'var(--ac)':'var(--tx2)')+';display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px">'+ic(t[0],16)+(compact?'':'<span style="font-size:10px;color:var(--tx2)">'+t[1]+'</span>')+'</button>';}).join('')+'</div>')+
      '<div style="flex:1;min-width:0;display:flex;flex-direction:column">'+
        (rngOn?'<div class="row tlbar"><span class="t-ac" style="margin-left:6px">書き出し範囲 '+tc(P.pin||0)+' – '+tc(P.pout!=null?P.pout:progDur())+'</span>'+btn('範囲を消去','pclear','','s')+'</div>':'')+
        '<div class="tl tl2" data-tlwrap>'+tlInner()+'</div>'+
      (compact?'':tlFoot())+'</div></div>';}
/* タイムラインの拡大率の段（エフェクトページの両方の表示では、いちばん下に置く） */
export function tlFoot(){return '<div class="tlfoot"><button aria-label="縮小" title="縮小（'+keyOf('zout')+'）"'+A('zout')+'>−</button><input type="range" min="0" max="100" value="'+zoomVal()+'" data-in="zoom" aria-label="タイムラインの拡大率"><button aria-label="拡大" title="拡大（'+keyOf('zin')+'）"'+A('zin')+'>＋</button></div>';}
var NOFX=0;
export function inspectorSecs(c){var keep=S.sel;if(c&&primary()!==c)S.sel=[c.id];var r;NOFX=1;try{r=inspector();}finally{S.sel=keep;NOFX=0;}
  return r.html.split(/(?=<div class="fs[" ])/).filter(function(x){return x.indexOf('<div class="fs')===0;}).map(function(x){var m=/data-a="sec" data-v="([^"]*)"/.exec(x);return {key:m?m[1]:'',html:x};});}
/* 高度な欄は、使っていない間は閉じておく（細かい調整はエフェクトページで行う） */
function shutSecs(c){return S.page!=='edit'||!c?null:{place3:!c.d3&&!c.md,solid:!isSolid(c),camdf:1,camsk:1};}
/* 映像トラックのクリップを 1 つ選んでいるとき：エフェクトページで開くボタン */
function toFxBtn(){var L=S.sel.map(C).filter(function(x){return x&&T(x.tr)&&T(x.tr).kind==='v';});return L.length===1?'<button class="ib" style="flex:none;width:24px;height:24px" aria-label="エフェクトページで開く" title="エフェクトページで開く（キーフレーム・エフェクトの細かい調整）"'+A('toFx',L[0].id)+'>'+ic('toFx',16)+'</button>':'';}
export function inspector(){var c=primary();setShut(shutSecs(c));var r=inspector0();
  /* アニメーションは、3D・立体化のすぐ下（足したエフェクトの上）に出す（エフェクトのページは自分で出す） */
  if(c&&!NOFX&&c.type==='title'&&c.st!=='credit'&&(S.sel.length===1||multiTitles()))r.html+=tanimSec(c);
  /* エフェクトのページで足したエフェクトも、ここで変えられるように（エフェクトのページは自分で出すので除く） */
  if(c&&!NOFX){var vc=S.sel.map(C).filter(function(x){return x&&T(x.tr).kind==='v';});if(vc.length===1||multiTitles())r.html+=addedFx(vc[0]||c);}
  if(c)r.html+=fsec('clipclr','クリップの色',null,colorChips(c),1);return r;}
function inspector0(){var L=S.sel.map(C).filter(Boolean),c=primary();
  if(!c)return {name:'',html:fsec('clip','クリップ',null,'')};
  var mt=multiTitles();
  if(mt&&mt.indexOf(c)>=0)return {name:'テロップ（'+mt.length+' 個）',html:fsec('clip','テロップ（'+mt.length+' 個）',null,titleForm(c,1,titleMotion(c)),1)};
  var pair=L.length===2&&L[0].link&&L[0].link===L[1].link;
  if(L.length>1&&!pair){var tot=L.reduce(function(a,x){return a+cLen(x);},0);
    return {name:L.length+' 個を選択',html:fsec('clip','選んだクリップ',null,kv('数',L.length+' 個')+kv('合計の長さ',mmss(tot))+'<div class="row" style="gap:6px;flex-wrap:wrap;padding:8px 12px 2px">'+ibt('削除','delSel','','s')+ibt('リップル削除','rdel','','s')+ibt(L.some(function(x){return x.link;})?'リンク解除':'リンク','lnk','','s')+ibt('コピー','copy','','s')+'</div>')};}
  if(isModel(c)&&c.type==='title')return {name:(MODELS.filter(function(x){return x[0]===c.md;})[0]||[0,'3D オブジェクト'])[1],html:fsec('clip','クリップ',null,'<div class="fg"><span>開始（秒）</span><input class="inp" type="number" step="0.1" min="0" data-in="tstart" value="'+c.start.toFixed(1)+'" aria-label="開始（秒）"></div><div class="fg"><span>長さ（秒）</span><input class="inp" type="number" step="0.1" min="0.5" data-in="tdur" value="'+cLen(c).toFixed(1)+'" aria-label="長さ（秒）"></div><div class="row" style="gap:8px">'+ibt('再生ヘッドへ移動','tToHead','','s')+ibt('削除','delSel','','s')+'</div>')+fsec('motion','モーション・不透明度',null,motionForm(c),1)+fsec('md3','形と質感',null,modelForm(c),1)+fsec('place3','3D',null,place3Form(c),1)};
  if(isShape(c))return {name:'図形',html:fsec('clip','クリップ',null,'<div class="fg"><span>開始（秒）</span><input class="inp" type="number" step="0.1" min="0" data-in="tstart" value="'+c.start.toFixed(1)+'" aria-label="開始（秒）"></div><div class="fg"><span>長さ（秒）</span><input class="inp" type="number" step="0.1" min="0.5" data-in="tdur" value="'+cLen(c).toFixed(1)+'" aria-label="長さ（秒）"></div><div class="row" style="gap:8px">'+ibt('再生ヘッドへ移動','tToHead','','s')+ibt('削除','delSel','','s')+'</div>')+fsec('shape','図形',null,motionRows(c)+shapeForm(c),1)+fsec('place3','3D',null,place3Form(c),1)+fsec('solid','立体化',null,solidForm(c),1)};
  if(c.type==='trans')return {name:'トランジション',html:fsec('trans','トランジション',null,'<div class="fg"><span>種類</span><select class="inp" data-in="trk" aria-label="トランジションの種類">'+TRANSITIONS.map(function(x){return '<option value="'+x.id+'"'+(x.id===c.tk?' selected':'')+'>'+h(x.name)+'</option>';}).join('')+'</select></div>'+trColorRow(c,c.tk)+
    '<div class="fg"><span>開始（秒）</span><input class="inp" type="number" step="0.1" min="0" data-in="tstart" value="'+c.start.toFixed(2)+'" aria-label="開始（秒）"></div><div class="fg"><span>長さ（秒）</span><input class="inp" type="number" step="0.1" min="0.1" data-in="tdur" value="'+cLen(c).toFixed(2)+'" aria-label="長さ（秒）"></div>'+
    '<div class="row" style="gap:8px;padding-top:8px">'+ibt('再生ヘッドへ移動','tToHead','','s')+ibt('削除','delSel','','s')+'</div>')};
  if(c.type==='title')return {name:'テロップ',html:fsec('clip','テロップ',null,titleForm(c,0,titleMotion(c)),1)+(c.st!=='credit'?fsec('place3','3D',null,place3Form(c),1)+fsec('solid','立体化',null,solidForm(c),1):'')};
  var m=c.m?M(c.m):null,a=pair?L.filter(function(x){return T(x.tr).kind==='a';})[0]:T(c.tr).kind==='a'?c:null,v=T(c.tr).kind==='v'?c:null;
  var info=kv('素材',h(m?m.n:c.label||'—'))+kv('トラック',c.tr+(a&&v?' / '+a.tr:''))+kv('開始',tc(c.start))+(c.type==='media'&&!c.nt?kv('イン',tc(mediaAt(c,c.in)),'cinf-in')+kv('アウト',tc(mediaAt(c,c.out)),'cinf-out'):'')+kv('長さ',mmss(cLen(c)),'cinf-len')+
    '<div class="row" style="gap:6px;flex-wrap:wrap;padding:8px 12px 2px">'+ibt('再生ヘッドで分割','split','','s')+ibt('削除','delSel','','s')+ibt('リップル削除','rdel','','s')+(c.link||pair?ibt('リンク解除','lnk','','s'):'')+'</div>';
  var h2=fsec('clip','クリップ',null,info);
  if(speedable(c)&&!(v&&v.type==='media'&&m&&m.k==='映像'))h2+=fsec('speed','再生速度',null,numRow('再生速度',c,'spd')+'<div class="row" style="justify-content:flex-end;padding-top:8px">'+ibt('元に戻す','spdReset',c.id,'s')+'</div>',1);
  if(v&&v.type==='media')h2+=fsec('motion','モーション・不透明度',null,motionForm(v),1);
  if(v&&v.type==='media'&&m&&m.psd)h2+=fsec('tachie','立ち絵',null,tachieForm(v),1);
  if(v&&isModel(v))h2+=fsec('md3','3D モデル',null,modelForm(v),1)+(m&&m.glb&&m.glb.vrm?poseSec(v,fsec)+motSec(v,fsec)+fsec('vrm3','キャラクター',null,vrmForm(v,m.glb.vrm),1)+exSecs(v,m.glb.vrm)+fsec('vrml','利用条件',null,licRows(m.glb.vrm)):m&&m.glb?poseSec(v,fsec)+motSec(v,fsec):'');
  if(v&&v.type==='media'&&m&&(m.k==='映像'||m.k==='画像'))h2+=fsec('place3','3D',null,place3Form(v),1);
  if(v&&isCam(v))h2+=fsec('cam3','カメラ',null,camForm(v),1)+fsec('camdf','被写界深度',null,dofForm(v),1)+fsec('camsk','手ぶれ',null,shakeForm(v),1);
  if(v&&isNull3(v))h2+=fsec('null3','ヌル',null,nullForm(v),1);
  if(v&&isLight(v))h2+=fsec('lgt3','ライト',null,lightForm(v),1);
  if(v&&v.type==='adj'&&!isAux(v))h2+=fsec('mask','範囲',null,maskForm(v),1);
  if(v&&v.type==='adj'&&!isAux(v))h2+=adjColorSec(v);
  var tq=v&&trPairs().filter(function(q){return q.b===v;})[0];
  if(tq)h2+=fsec('trans','トランジション',null,'<div class="fg"><span>種類</span><select class="inp" data-in="trk" aria-label="トランジションの種類">'+TRANSITIONS.map(function(x){return '<option value="'+x.id+'"'+(x.id===tq.k?' selected':'')+'>'+h(x.name)+'</option>';}).join('')+'</select></div>'+trColorRow(v,tq.k)+numRow('長さ',v,'xd')+'<div class="row" style="justify-content:flex-end;padding-top:8px">'+ibt('削除','trDel',v.id,'s')+'</div>');
  if(a)h2+=fsec('audio','音量',null,numRow('音量',a,'vol')+numRow('フェードイン',a,'fin')+numRow('フェードアウト',a,'fout'));
  if(a&&a.nt)h2+=fsec('midi','MIDI',null,midBtns(a));
  h2+=scriptBox(c);
  return {name:m?m.n:c.label||'',html:h2};}
export function ms1(s){var m=Math.floor(s/60),x=s-m*60;return m+':'+(x<10?'0':'')+x.toFixed(1);}
/* 無音の検出：音量のピークがしきい値より小さい部分が、最短の長さ以上続いたところ */
export function detectSilence(m){if(!m.peaks||!m.d)return null;return KS.detectSilence(m.peaks,m.d,{thresholdDb:num(S.sil.thr),minLength:num(S.sil.min)});}
/* イン〜アウトから、削除にした無音を除いた部分 */
export function keepSegs(m,a,b){return KS.keepSegments(m.marks,a,b);}
export function silPanel(m){if(m.k==='画像')return '';var L=m.marks||[];
  return '<div class="blk"><div class="cap">不要部分（無音）</div><div class="row" style="gap:6px;margin-bottom:8px"><span class="mu">音量</span>'+sel('無音とみなす音量',['-45 dB','-40 dB','-35 dB','-30 dB','-25 dB'],S.sil.thr,'height:26px;width:84px','silthr')+'<span class="mu">長さ</span>'+sel('最短の長さ',['0.3 秒','0.5 秒','1 秒','2 秒'],S.sil.min,'height:26px;width:76px','silmin')+btn('検出','detect','','s')+'</div>'+
    (L.length?'<div style="max-height:220px;overflow:auto">'+L.map(function(k,i){return '<div style="display:grid;grid-template-columns:1fr 44px 56px;gap:8px;align-items:center;height:36px;border-bottom:1px solid var(--dv)"><span>'+ms1(k.a)+'–'+ms1(k.b)+'</span>'+(k.done?'<span class="t-ok">削除</span>':'<span class="t-wn">残す</span>')+btn(k.done?'戻す':'削除','smk',i,'s')+'</div>';}).join('')+'</div>'+
      '<div class="mu" style="margin-top:8px;line-height:1.6">削除 '+L.filter(function(k){return k.done;}).length+'件（'+ms1(L.filter(function(k){return k.done;}).reduce(function(s,k){return s+k.b-k.a;},0))+'）</div>'
     :'<div class="mu" style="line-height:1.6">'+(m.peaks?'':m.sample?'サンプル素材では検出できません。':'この素材は音声の波形がないため検出できません。')+'</div>')+'</div>';}
export function xRange(){var d=progDur();if(S.x&&S.x.range==='イン点〜アウト点'&&(P.pin!=null||P.pout!=null)){var a=P.pin||0,b=P.pout!=null?P.pout:d;return [Math.min(a,d),Math.min(b,d)];}return [0,d];}

/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
export function init(){
loadAview();
/* ウインドウの大きさが変わったら、インスペクタの幅を合わせる */
var rsz=0;addEventListener('resize',function(){clearTimeout(rsz);rsz=setTimeout(function(){var pn=document.querySelector('.pn.r:not(.insc)');if(['edit','fx','cut','audio','media'].indexOf(S.page)>=0&&pn&&Math.abs(pn.getBoundingClientRect().width/SCALE-insWidth())>1)draw();},150);});
ROWS=[];
EYE='<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 5C6 5 2 12 2 12s4 7 10 7 10-7 10-7-4-7-10-7zm0 11a4 4 0 110-8 4 4 0 010 8z"/></svg>';
CUBE='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>';
LOCK='<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 10V7a5 5 0 0110 0v3h1v11H6V10zm2 0h6V7a3 3 0 00-6 0z"/></svg>';
PROPS={sbK:{min:1,max:100,step:1,unit:'',def:50,dec:0},sbZ:{min:0,max:50,step:1,unit:'%',def:15,dec:0},bgO:{min:0,max:100,step:1,unit:'%',def:60,dec:0},bgP:{min:0,max:200,step:1,unit:'px',def:24,dec:0},bgR:{min:0,max:200,step:1,unit:'px',def:8,dec:0},fsz:{min:1,max:300,step:1,unit:'px',def:59,dec:0},lh:{min:80,max:300,step:5,unit:'%',def:135,dec:0},ls:{min:-20,max:100,step:1,unit:'px',def:0,dec:0},x:{min:-100,max:100,step:1,unit:'%',def:0,dec:1},y:{min:-100,max:100,step:1,unit:'%',def:0,dec:1},scale:{min:0,max:400,step:1,unit:'%',def:100,dec:1},
  rot:{min:-180,max:180,step:1,unit:'°',def:0,dec:1},op:{min:0,max:100,step:1,unit:'%',def:100,dec:1},vol:{min:-60,max:15,step:0.1,unit:'dB',def:0,dec:1},spd:{min:10,max:1000,step:1,unit:'%',def:100,dec:0},trm:{min:0,max:36000,step:0.1,unit:'秒',def:0,dec:2},
  fin:{min:0,max:600,step:0.05,unit:'s',def:0,dec:2},xd:{min:0.1,max:10,step:0.05,unit:'s',def:1,dec:2},fout:{min:0,max:600,step:0.05,unit:'s',def:0,dec:2},
  ccExp:{min:-100,max:100,step:1,unit:'',def:0,dec:0},ccCon:{min:-100,max:100,step:1,unit:'',def:0,dec:0},ccSat:{min:-100,max:100,step:1,unit:'',def:0,dec:0},
  ccTemp:{min:-100,max:100,step:1,unit:'',def:0,dec:0},ccTint:{min:-100,max:100,step:1,unit:'',def:0,dec:0},ccGam:{min:-100,max:100,step:1,unit:'',def:0,dec:0},ccLutAmt:{min:0,max:100,step:1,unit:'%',def:100,dec:0},
  fxBlur:{min:0,max:40,step:0.5,unit:'px',def:0,dec:1},slT:{min:0,max:100,step:1,unit:'%',def:15,dec:0},slX:{min:-50,max:50,step:0.5,unit:'%',def:0,dec:1},slY:{min:-50,max:50,step:0.5,unit:'%',def:0,dec:1},slW:{min:1,max:200,step:0.5,unit:'%',def:30,dec:1},slH:{min:1,max:200,step:0.5,unit:'%',def:30,dec:1},slR:{min:-180,max:180,step:1,unit:'°',def:0,dec:0},slF:{min:0,max:200,step:1,unit:'px',def:8,dec:0},slE:{min:-200,max:200,step:1,unit:'px',def:0,dec:0},fxBlurAsp:{min:25,max:400,step:1,unit:'%',def:100,dec:0},fxMosAsp:{min:25,max:400,step:1,unit:'%',def:100,dec:0},fxMosG:{min:1,max:20,step:1,unit:'px',def:2,dec:0},fxMosGo:{min:0,max:100,step:1,unit:'%',def:50,dec:0},fxMosaic:{min:0,max:120,step:1,unit:'px',def:0,dec:0},fxVig:{min:0,max:100,step:1,unit:'',def:0,dec:0},
  z:{min:-5000,max:5000,step:1,unit:'px',def:0,dec:0},sxp:{min:0,max:400,step:1,unit:'%',def:100,dec:0},syp:{min:0,max:400,step:1,unit:'%',def:100,dec:0},apx:{min:-2000,max:2000,step:1,unit:'px',def:0,dec:0},apy:{min:-2000,max:2000,step:1,unit:'px',def:0,dec:0},apz:{min:-2000,max:2000,step:1,unit:'px',def:0,dec:0},
  cx:{min:-10000,max:10000,step:1,unit:'px',def:0,dec:0},cy:{min:-10000,max:10000,step:1,unit:'px',def:0,dec:0},cz:{min:-10000,max:10000,step:1,unit:'px',def:0,dec:0},tx:{min:-10000,max:10000,step:1,unit:'px',def:0,dec:0},ty:{min:-10000,max:10000,step:1,unit:'px',def:0,dec:0},tz:{min:-10000,max:10000,step:1,unit:'px',def:0,dec:0},ca:{min:-90,max:90,step:0.1,unit:'°',def:0,dec:1},cb:{min:-360,max:360,step:0.1,unit:'°',def:0,dec:1},cr:{min:-360,max:360,step:1,unit:'°',def:0,dec:0},fl:{min:8,max:300,step:1,unit:'mm',def:50,dec:0},rx:{min:-360,max:360,step:1,unit:'°',def:0,dec:0},ry:{min:-360,max:360,step:1,unit:'°',def:0,dec:0},
  exFr:{min:0,max:100,step:1,unit:'%',def:55,dec:0},exFt:{min:0,max:100,step:1,unit:'%',def:0,dec:0},exFe:{min:0,max:300,step:1,unit:'%',def:0,dec:0},exFo:{min:0,max:100,step:1,unit:'%',def:100,dec:0},exSr:{min:0,max:100,step:1,unit:'%',def:55,dec:0},exSt:{min:0,max:100,step:1,unit:'%',def:0,dec:0},exSe:{min:0,max:300,step:1,unit:'%',def:0,dec:0},exSo:{min:0,max:100,step:1,unit:'%',def:100,dec:0},exBr:{min:0,max:100,step:1,unit:'%',def:55,dec:0},exBt:{min:0,max:100,step:1,unit:'%',def:0,dec:0},exBe:{min:0,max:300,step:1,unit:'%',def:0,dec:0},exBo:{min:0,max:100,step:1,unit:'%',def:100,dec:0},exKr:{min:0,max:100,step:1,unit:'%',def:55,dec:0},exKt:{min:0,max:100,step:1,unit:'%',def:0,dec:0},exKe:{min:0,max:300,step:1,unit:'%',def:0,dec:0},exKo:{min:0,max:100,step:1,unit:'%',def:100,dec:0},
  dfD:{min:10,max:20000,step:1,unit:'px',def:2667,dec:0},dfA:{min:0,max:300,step:1,unit:'px',def:40,dec:0},dfB:{min:0,max:500,step:1,unit:'%',def:100,dec:0},skP:{min:0,max:300,step:1,unit:'px',def:12,dec:0},skR:{min:0,max:20,step:0.1,unit:'°',def:0.6,dec:1},skF:{min:0.1,max:10,step:0.1,unit:'回/秒',def:0.8,dec:1},
  chX:{min:-5000,max:5000,step:1,unit:'px',def:0,dec:0},chY:{min:-5000,max:5000,step:1,unit:'px',def:0,dec:0},chZ:{min:-5000,max:5000,step:1,unit:'px',def:0,dec:0},chA:{min:-1080,max:1080,step:1,unit:'°',def:0,dec:0},chB:{min:-1080,max:1080,step:1,unit:'°',def:0,dec:0},chC:{min:-1080,max:1080,step:1,unit:'°',def:0,dec:0},chO:{min:0,max:100,step:1,unit:'%',def:100,dec:0},chD:{min:0,max:2,step:0.01,unit:'s',def:0.06,dec:2},
  lgI:{min:0,max:500,step:1,unit:'%',def:100,dec:0},lgA:{min:1,max:160,step:1,unit:'°',def:60,dec:0},lgF:{min:0,max:100,step:1,unit:'%',def:50,dec:0},lgR:{min:1,max:10000,step:1,unit:'px',def:2000,dec:0},lgD:{min:0,max:100,step:1,unit:'%',def:60,dec:0},lgB:{min:0,max:300,step:1,unit:'px',def:20,dec:0},lgSp:{min:0,max:100,step:1,unit:'%',def:0,dec:0},
  mdW:{min:1,max:5000,step:1,unit:'px',def:400,dec:0},mdH:{min:1,max:5000,step:1,unit:'px',def:400,dec:0},mdD:{min:1,max:5000,step:1,unit:'px',def:400,dec:0},mdK:{min:1,max:5000,step:1,unit:'px',def:110,dec:0},mdS:{min:1,max:5000,step:1,unit:'px',def:600,dec:0},mdR:{min:0,max:100,step:1,unit:'%',def:45,dec:0},mdT:{min:0,max:100,step:1,unit:'%',def:0,dec:0},mdE:{min:0,max:300,step:1,unit:'%',def:0,dec:0},mdO:{min:0,max:100,step:1,unit:'%',def:100,dec:0},mdV:{min:-400,max:400,step:1,unit:'%',def:100,dec:0},mdF:{min:0,max:600,step:0.05,unit:'s',def:0,dec:2},
  exD:{min:0,max:600,step:1,unit:'px',def:80,dec:0},exS:{min:10,max:300,step:1,unit:'%',def:100,dec:0},exT:{min:2,max:98,step:1,unit:'%',def:50,dec:0},exW:{min:0,max:60,step:0.5,unit:'px',def:8,dec:1},exH:{min:0,max:200,step:0.5,unit:'px',def:8,dec:1},exN:{min:1,max:16,step:1,unit:'',def:6,dec:0},
  maskW:{min:2,max:100,step:1,unit:'%',def:100,dec:0},trX:{min:-50,max:150,step:0.1,unit:'%',def:50,dec:1},trY:{min:-50,max:150,step:0.1,unit:'%',def:50,dec:1},trS:{min:5,max:500,step:1,unit:'%',def:100,dec:0},trR:{min:-720,max:720,step:0.1,unit:'°',def:0,dec:1},maskF:{min:0,max:200,step:1,unit:'px',def:0,dec:0},
  bdW:{min:0,max:60,step:0.5,unit:'px',def:0,dec:1},shOp:{min:0,max:100,step:1,unit:'%',def:0,dec:0},shX:{min:-100,max:100,step:1,unit:'px',def:12,dec:0},shY:{min:-100,max:100,step:1,unit:'px',def:12,dec:0},shB:{min:0,max:100,step:1,unit:'px',def:16,dec:0},
  cpL:{min:0,max:100,step:0.5,unit:'%',def:0,dec:1},cpR:{min:0,max:100,step:0.5,unit:'%',def:0,dec:1},cpT:{min:0,max:100,step:0.5,unit:'%',def:0,dec:1},cpB:{min:0,max:100,step:0.5,unit:'%',def:0,dec:1},
  pmF:{min:0,max:500,step:1,unit:'px',def:0,dec:0},pmFa:{min:0,max:400,step:1,unit:'%',def:100,dec:0},pmE:{min:-500,max:500,step:1,unit:'px',def:0,dec:0},pmO:{min:0,max:100,step:1,unit:'%',def:100,dec:0},
  mkX:{min:-50,max:50,step:0.5,unit:'%',def:0,dec:1},mkY:{min:-50,max:50,step:0.5,unit:'%',def:0,dec:1},mkW:{min:1,max:200,step:1,unit:'%',def:60,dec:0},mkH:{min:1,max:200,step:1,unit:'%',def:60,dec:0},mkF:{min:0,max:200,step:1,unit:'px',def:20,dec:0},
  grOp:{min:0,max:100,step:1,unit:'%',def:0,dec:0},grAng:{min:0,max:360,step:1,unit:'°',def:90,dec:0},bvW:{min:0,max:60,step:0.5,unit:'px',def:0,dec:1},bvL:{min:0,max:100,step:1,unit:'%',def:60,dec:0},maskH:{min:2,max:100,step:1,unit:'%',def:100,dec:0},
  spDsh:{min:0,max:500,step:1,unit:'px',def:0,dec:0},spGap:{min:0,max:500,step:1,unit:'px',def:0,dec:0},spDO:{min:-5000,max:5000,step:1,unit:'px',def:0,dec:0},spTS:{min:0,max:100,step:1,unit:'%',def:0,dec:0},spTE:{min:0,max:100,step:1,unit:'%',def:0,dec:0},
  spW:{min:1,max:3840,step:2,unit:'px',def:420,dec:0},spH:{min:1,max:2160,step:2,unit:'px',def:420,dec:0},spR:{min:0,max:500,step:1,unit:'px',def:0,dec:0},mkR:{min:0,max:100,step:1,unit:'%',def:0,dec:0},mkN:{min:3,max:64,step:1,unit:'',def:5,dec:0},mkIn:{min:5,max:95,step:1,unit:'%',def:45,dec:0},spSW:{min:0,max:540,step:0.5,unit:'px',def:0,dec:1},spSz:{min:1,max:3840,step:2,unit:'px',def:420,dec:0},mb:{min:0,max:360,step:1,unit:'°',def:180,dec:0},bdAng:{min:0,max:360,step:1,unit:'°',def:90,dec:0},spStAng:{min:0,max:360,step:1,unit:'°',def:90,dec:0},bw1:{min:0,max:40,step:0.5,unit:'px',def:0,dec:1},bw2:{min:0,max:40,step:0.5,unit:'px',def:0,dec:1},rbA:{min:0,max:100,step:1,unit:'%',def:0,dec:0},rbX:{min:-50,max:50,step:0.5,unit:'%',def:0,dec:1},rbY:{min:-50,max:50,step:0.5,unit:'%',def:0,dec:1},lbR:{min:0,max:100,step:0.5,unit:'px',def:0,dec:1},rsW:{min:0,max:400,step:1,unit:'%',def:100,dec:0},rsH:{min:0,max:400,step:1,unit:'%',def:100,dec:0},lpX:{min:-200,max:200,step:0.5,unit:'%',def:0,dec:1},lpY:{min:-200,max:200,step:0.5,unit:'%',def:0,dec:1},lpN:{min:1,max:5,step:1,unit:'',def:2,dec:0},ckT:{min:0,max:100,step:1,unit:'%',def:30,dec:0},ckB:{min:0,max:100,step:1,unit:'%',def:10,dec:0},ckSp:{min:0,max:100,step:1,unit:'%',def:50,dec:0},glS:{min:0,max:300,step:1,unit:'%',def:60,dec:0},rpA:{min:0,max:100,step:0.5,unit:'px',def:12,dec:1},rpL:{min:10,max:400,step:1,unit:'px',def:80,dec:0},rpS:{min:-5,max:5,step:0.1,unit:'',def:1,dec:1},rpX:{min:-50,max:50,step:0.5,unit:'%',def:0,dec:1},rpY:{min:-50,max:50,step:0.5,unit:'%',def:0,dec:1},caA:{min:0,max:100,step:0.5,unit:'px',def:8,dec:1},caD:{min:-180,max:180,step:1,unit:'°',def:0,dec:0},glR:{min:1,max:200,step:1,unit:'px',def:20,dec:0},flA:{min:0,max:100,step:1,unit:'%',def:60,dec:0},dcA:{min:-180,max:180,step:1,unit:'°',def:30,dec:0},dcP:{min:-1500,max:1500,step:1,unit:'px',def:0,dec:0},dcF:{min:0,max:500,step:1,unit:'px',def:0,dec:0},srA:{min:0,max:300,step:1,unit:'%',def:80,dec:0},sgA:{min:0,max:100,step:1,unit:'',def:20,dec:0},fcA:{min:2,max:100,step:1,unit:'px',def:24,dec:0},moS:{min:0,max:100,step:1,unit:'%',def:100,dec:0},icO:{min:0,max:100,step:1,unit:'%',def:100,dec:0},fdI:{min:0,max:30,step:0.1,unit:'s',def:1,dec:1},fdO:{min:0,max:30,step:0.1,unit:'s',def:1,dec:1},grX:{min:-100,max:100,step:0.5,unit:'%',def:0,dec:1},grY:{min:-100,max:100,step:0.5,unit:'%',def:0,dec:1},grS:{min:5,max:400,step:1,unit:'%',def:100,dec:0},grAo:{min:0,max:100,step:1,unit:'%',def:100,dec:0},grBo:{min:0,max:100,step:1,unit:'%',def:100,dec:0},spN:{min:3,max:64,step:1,unit:'',def:5,dec:0},spIn:{min:5,max:95,step:1,unit:'%',def:45,dec:0}};
Object.assign(PROPS,FXN_PROPS);
['bnB','bnT','bnO'].forEach(function(k){PROPS[k]={min:-180,max:180,step:1,unit:'°',def:0,dec:0};});['bnX','bnY','bnZ'].forEach(function(k){PROPS[k]={min:-100,max:100,step:1,unit:'%',def:0,dec:0};});
Object.assign(PROPS, { mtO: { min: 0, max: 100, step: 1, unit: '%', def: 100, dec: 0 }, mtG: { min: 0, max: 100, step: 1, unit: '%', def: 0, dec: 0 }, mtLW: { min: 0, max: 400, step: 5, unit: '%', def: 100, dec: 0 },
  mxS: { min: 0, max: 200, step: 1, unit: '%', def: 100, dec: 0 }, mnV: { min: 0, max: 100, step: 1, unit: '%', def: 0, dec: 0 }, msK: { min: 0, max: 400, step: 5, unit: '%', def: 100, dec: 0 }, msG: { min: -100, max: 200, step: 5, unit: '%', def: 0, dec: 0 }, msD: { min: 0, max: 200, step: 5, unit: '%', def: 100, dec: 0 }, msR: { min: 0, max: 300, step: 5, unit: '%', def: 100, dec: 0 } });
Object.assign(PROPS, { mcR: { min: 0, max: 300, step: 5, unit: '%', def: 100, dec: 0 }, mcH: { min: 0, max: 300, step: 5, unit: '%', def: 100, dec: 0 }, mcV: { min: 0.5, max: 20, step: 0.1, unit: '%', def: 4, dec: 1 }, mcL: { min: 0, max: 50, step: 0.5, unit: '%', def: 0, dec: 1 } });
['mbX', 'mbY', 'mbZ', 'mcX', 'mcY', 'mcZ'].forEach(function (k) { PROPS[k] = { min: -20, max: 20, step: 0.1, unit: '%', def: 0, dec: 1 }; }); ['mbA', 'mbB', 'mbC'].forEach(function (k) { [0, 1].forEach(function (i) { PROPS[k + i] = { min: -180, max: 180, step: 1, unit: '°', def: i ? 180 : -180, dec: 0 }; }); });
Object.assign(PROPS,{vrO:{min:0,max:100,step:5,unit:'%',def:80,dec:0},vrX:{min:-45,max:45,step:1,unit:'°',def:0,dec:0},vrY:{min:-45,max:45,step:1,unit:'°',def:0,dec:0},vrK:{min:0,max:400,step:5,unit:'%',def:100,dec:0},vrW:{min:0,max:100,step:1,unit:'%',def:0,dec:0},vrD:{min:-180,max:180,step:5,unit:'°',def:0,dec:0}});
exReg({ex:Object.keys(EX_NAMES)});
R.edit=function(){
  var left;
  if(S.etab!=='text'&&S.etab!=='trans'&&S.etab!=='shape'&&S.etab!=='three')left=assetBody();
  else if(false){var L=P.media.filter(function(m){return (m.k==='映像'||m.k==='音声'||m.k==='画像'||m.k==='テイク')&&inBin(m,S.ebin||'all')&&(!S.eq||m.n.indexOf(S.eq)>=0);}),av=S.aview||'grid';
    left=asw+'<div class="row" style="padding:12px 16px 8px;gap:6px"><input class="inp grow" type="search" placeholder="素材を検索" aria-label="素材を検索" data-in="eq" value="'+h(S.eq||'')+'" style="height:28px">'+btn('＋ 読み込み','imp')+'</div>'+

      '<div class="scroll"><div class="'+(av==='list'?'asl':av==='large'?'asg lg':'asg')+'">'+L.map(function(m){return assetItem(m,av);}).join('')+'</div></div>'+
      /* ビンと表示の切り替え（パネルの下） */
      '<div class="row" style="flex:none;padding:8px 16px;gap:6px;border-top:1px solid var(--dv)"><select class="inp grow" data-in="ebin" aria-label="ビン" style="height:28px;min-width:0">'+binOptions(S.ebin||'all',['映像','音声','テイク','画像'])+'</select>'+
      '<span class="seg">'+[['list','リスト','list'],['grid','グリッド','grid'],['large','大きいグリッド','gridL']].map(function(x){return '<button class="b s ico'+(av===x[0]?' on':'')+'" aria-label="'+x[1]+'" title="'+x[1]+'" aria-pressed="'+(av===x[0])+'"'+A('aview',x[0])+'>'+ic(x[2],14)+'</button>';}).join('')+'</span></div>';}
  else if(S.etab==='trans')left='<div class="scroll" style="padding:14px">'+transGallery()+'</div>';
  else if(S.etab==='shape')left='<div class="scroll" style="padding:14px">'+shapeGallery()+'</div>';
  else if(S.etab==='three')left='<div class="scroll" style="padding:14px">'+threeGallery()+'</div>';
  else{var cat=function(id,name,body){var closed=!!(S.tcatClosed||{})[id];return '<button'+A('tcat',id)+' aria-expanded="'+!closed+'" style="width:100%;height:30px;flex:none;display:flex;align-items:center;gap:10px;padding:0 16px;border:0;border-top:1px solid var(--dv);border-bottom:1px solid var(--dv);background:var(--bg2);color:var(--tx2)">'+(closed?TRI.rr:TRI.d)+'<span>'+h(name)+'</span></button>'+(closed?'':'<div style="padding:14px">'+body+'</div>');};
    /* テロップのテンプレート：分類ごとに開閉できる。マイテンプレートは右クリックの「テンプレートを作成」で増える（myTemplates.ts） */
    left='<div class="scroll">'+cat('std','標準テキストスタイル',styleGallery())+cat('news','ニュース風',styleGallery('ニュース風'))+cat('mine','マイテンプレート',myGallery())+'</div>';}
  var ins=inspector();
  return '<div class="pn l" style="width:'+leftWidth()+'px">'+splitter('editL','l')+''+assetTabs(S.etab==='text'||S.etab==='trans'||S.etab==='shape'||S.etab==='three'?S.etab:'assets')+left+'</div>'+
  '<div class="pc" style="background:var(--bg0)">'+
    '<div '+(S.pvMax?'class="pvmax" ':'')+pvh('editP',280)+';flex:none;display:flex;flex-direction:column;background:var(--bg1)">'+ph('プレビュー','<span class="x">全長 '+mmss(progDur())+'</span>'+guideBtn())+bar3()+'<div class="mon'+monCls3()+'" style="flex:1;min-height:0"><canvas data-prog '+canvasAttrs()+' '+pvh('editP',203)+';width:auto;aspect-ratio:var(--ar,16/9);max-width:100%;object-fit:contain;display:block"></canvas>'+canvas3()+vsplitter('editP')+'</div>'+
      '<div class="tp" style="height:34px;border-bottom:0;padding:0 12px"><span class="row tpl"><span class="tc" data-time="edit">'+tc(S.t.edit)+'</span>'+tlTools()+''+seqBtn()+'</span><span class="mid">'+ibtn('inPt','イン点を設定（I キー）','pin')+ibtn('outPt','アウト点を設定（O キー）','pout')+'<span class="vsep"></span>'+ibtn('prevCut','前の編集点へ（↑）','prev')+ibtn('back','1フレーム戻る（←）','fb')+playBtn(E.playing)+ibtn('fwd','1フレーム進む（→）','ff')+ibtn('nextCut','次の編集点へ（↓）','next')+ramBtn()+'<span class="vsep"></span>'+ibtn('split','再生ヘッドで分割（S キー）','split')+'</span><span class="end row" style="justify-content:flex-end;gap:6px"><button class="b s" style="height:24px;padding:0 8px;border:0;background:none;color:var(--mu)" title="プレビューの画質"'+A('psOpen')+'>'+pqLabel()+'</button>'+ibtn(S.pvMax?'shrink':'full',S.pvMax?'プレビューを元に戻す（'+(keyOf('pvMax')||'Esc')+' キー）':'プレビューを最大化（'+keyOf('pvMax')+' キー）','pvMax',S.pvMax?'on':'')+'</span></div></div>'+
    tlPanel()+'</div>'+
  /* インスペクタ：幅は固定（前にドラッグで広げられた最大の幅の 85%）。見出しの右のボタンで閉じて、細い帯にできる */
  (insClosed()?'<div class="pn r insc"><button class="ib" aria-label="インスペクタを開く" title="インスペクタを開く"'+A('insToggle')+'>'+ic('chevL',16)+'</button><span class="vt">インスペクタ</span></div>':
  (asrTab()?'<div class="pn r" style="width:'+insWidth()+'px">'+insHead('')+asrPanel()+'</div>':
  cmOn()?'<div class="pn r" style="width:'+insWidth()+'px">'+insHead('')+cmPanel()+'</div>':
  '<div class="pn r" style="width:'+insWidth()+'px">'+insHead(h(ins.name))+'<div class="scroll">'+ins.html+
    (P.sample?'<div style="padding:10px 16px 12px"><div style="font-weight:500;margin-bottom:6px">コメント</div><div class="box"><span class="t-lb">山本（講師）</span><br>質問テロップを入れて意図を伝えましょう。</div></div>':'')+'</div></div>'));
};
}

/* クリップの名前の後ろに出す再生速度（キーフレームで変わるときは「可変」） */
function spdTag(c){if(c.type!=='media'||!hasSpeed(c))return '';return '<span class="spdt">'+(hasRemap(c)?'リマップ':c.kf&&c.kf.spd&&c.kf.spd.length?'速度 可変':(+c.spd).toFixed(0)+'%')+'</span>';}
/* アセットタブの素材：リスト（1 行ずつ）・グリッド・大きいグリッド。ドラッグでタイムラインへ、＋で追加 */
function assetItem(m,av){var r=D.rights[m.r]||['—',''],can=(m.url&&!m.loading)||(m.sample&&m.k!=='音声'&&m.k!=='テイク');
  var bg=m.thumb?'#000 url('+m.thumb+') center / cover':m.k==='音声'?'#2f6b45':m.k==='テイク'?'#5a4a8a':(m.col||['#555'])[0];
  var add=can?'<button class="b s" aria-label="「'+h(m.n)+'」をタイムラインに追加" title="タイムラインに追加"'+A('addtl',m.id)+' style="'+(av==='list'?'':'position:absolute;right:4px;top:4px;')+'width:24px;height:24px;padding:0;border-radius:50%;flex:none">'+ic('plus',14)+'</button>':'';
  /* 記号は、メディアページで設定したもの（見本の素材の記号を含む）だけ名前の前に出す。読み込んだときに自動で付けた記号は出さない */
  var nm=(m.c&&(!m.file||m.cSet)?h(m.c)+' ':'')+h(m.n);
  /* 音声・テイクは、見本の絵の代わりに音声波形を出す（背景の色に合わせた薄い色：音声は緑、テイクは紫） */
  var wv=!m.thumb&&(m.k==='音声'||m.k==='テイク')&&m.d?'<span class="tbw">'+waveOf(m,0,m.d,av==='list'?64:120,m.k==='テイク'?'#c9b8f2':'#9fe0b4')+'</span>':'';
  if(av==='list')return '<div class="ali"'+(can?' data-am="'+m.id+'" style="cursor:grab"':'')+'><div class="tb" style="background:'+bg+'">'+wv+'</div><div class="grow" style="min-width:0"><div class="nm">'+nm+'</div><div class="mu">'+h(m.k)+(m.k==='画像'?'':'　'+mmss(m.d))+'　<span class="'+(m.r==='wn'?'t-wn':'t-ok')+'">'+r[0]+'</span></div></div>'+add+'</div>';
  return '<div style="position:relative"'+(can?' data-am="'+m.id+'"':'')+'><div class="tb" style="cursor:'+(can?'grab':'default')+';background:'+bg+'">'+wv+'<span>'+m.k+'</span><span>'+(m.k==='画像'?'':mmss(m.d))+'</span></div>'+add+
    '<div style="margin-top:4px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+nm+'</div><div class="'+(m.r==='wn'?'t-wn':'t-ok')+'">'+r[0]+'</div></div>';}
/* アセットタブの表示とビンを覚えておく（この PC の、このブラウザだけ） */
export function saveAview(){saveAp();}
export function loadAview(){loadAp();}

/* 右パネルの見出し：文字起こしのテロップがあれば「インスペクタ／文字起こし」を切り替えられる */
function asrTab(){return S.insTab==='asr';}
function cmOn(){return S.insTab==='cm';}
function insHead(x){
  return '<div style="display:flex;align-items:stretch;border-bottom:1px solid var(--dv);background:var(--bg1);flex:none">'+tabs([['ins','インスペクタ'],['asr','文字起こし'],['cm',cmTab()]],asrTab()?'asr':cmOn()?'cm':'ins','insTab','インスペクタの表示').replace('class="tabs"','class="tabs" style="flex:1;border-bottom:0"')+
    '<button class="ib" style="align-self:center;margin-right:6px" aria-label="インスペクタを閉じる" title="インスペクタを閉じる"'+A('insToggle')+'>'+ic('chevR',16)+'</button></div>'+
    (x?'<div class="mu" style="flex:none;display:flex;align-items:center;min-height:30px;padding:0 6px 0 16px;border-bottom:1px solid var(--dv);font-size:12px"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+x+'</span>'+toFxBtn()+'</div>':'');}
/* インスペクタを閉じているか（このブラウザに覚える） */
/* 右のパネル（編集ページのインスペクタ・エフェクトページのエフェクトコントロール）を閉じているか。ページごとに覚える */
function insKey(){return S.page==='fx'?'matsuko.fxcontrols':'matsuko.inspector';}
export function insClosed(){if(PHONE)return false;try{return localStorage.getItem(insKey())==='closed';}catch(e){return !!(S.insClosedP||{})[S.page];}}
export function toggleInspector(){var c=!insClosed();S.insClosedP=S.insClosedP||{};S.insClosedP[S.page]=c;try{localStorage.setItem(insKey(),c?'closed':'open');}catch(e){}draw();}
/* インスペクタの幅：前に端をドラッグして広げられた最大の幅（画面の幅の 36%、280〜560px）の 85% */
/** 左のパネルの幅（編集・カット・オーディオで共通。端をドラッグすると、どのページでも同じ幅になる） */
export function leftWidth(){return PW.editL||insWidth();}
export function insWidth(){var app=document.getElementById('app'),aw=app?app.clientWidth:1180;return Math.round(Math.max(280,Math.min(560,aw*0.36))*0.85);}

/* インスペクタ：このクリップに紐づいた台本行（台本連携）。行を選んで紐づける・台本ページで見る・解除する */
function scriptBox(c){if(!P.script)return '';var ls=linksOfClip(c.id),nn=nums(),rows=P.script.rows.filter(function(r){return !r.deleted;}).slice().sort(function(a,b){return a.order-b.order;});
  var it=ls.map(function(l){var r=rowById(l.rowId),st=stateOf(l);return '<div class="row" style="gap:6px;align-items:flex-start;margin-top:6px"><span class="chip '+(st==='ok'?'c-ok':st==='stale'?'c-wn':'c-er')+'" style="flex:none">'+(st==='ok'?h(nn[l.rowId]||''):st==='stale'?'更新':'孤立')+'</span><span class="grow" style="min-width:0">'+h(excerpt(r&&(r.body||r.video),60)||'（台本で削除された行）')+'</span>'+
    btn('台本','scrRow',l.rowId,'s')+'<button class="ib" aria-label="紐づけを解除" title="紐づけを解除"'+A('scrUnlink',l.id)+'>×</button></div>';}).join('');
  return fsec('script','台本行',null,'<div style="padding:4px 0 6px">'+(it||'<div class="mu">なし</div>')+
    '<select class="inp" data-in="clipLink" data-cid="'+c.id+'" aria-label="台本行に紐づける" style="width:100%;margin-top:8px"><option value="">台本行に紐づける…</option>'+rows.map(function(r){return '<option value="'+r.id+'">'+h(nn[r.id]+'　'+excerpt(r.body||r.video,28))+'</option>';}).join('')+'</select></div>');}
/* タイムラインのクリップの印：台本が更新された（更新）・台本で削除された（孤立） */
function linkBadge(c){if(!P.script||!P.links||!P.links.length)return '';var ls=linksOfClip(c.id);if(!ls.length)return '';var o=ls.some(function(l){return stateOf(l)==='orphan';}),st=!o&&ls.some(function(l){return stateOf(l)==='stale';});
  return o?'<span class="lkb er" title="台本で削除された行に紐づいています">孤立</span>':st?'<span class="lkb wn" title="台本が更新されました">更新</span>':'';}
