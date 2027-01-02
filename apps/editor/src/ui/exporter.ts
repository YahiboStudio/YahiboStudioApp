// @ts-nocheck
import { stabReq } from './stabUi';
import { fullAll, fullUsed, hasLight, videosReady } from './cloudLight';
import { jobTune } from './exportPresets';
import { encFits } from '../core/exportTune';
import { deskPrep } from './tachie';
import { recordUse } from './mediaState';
import { burnEnd, burnEnqueue, burnGo, stepText } from './burn';
import { setNoFade } from './fxExtra';
import { loadFont } from './titleStyles';
import { ps, seqWH } from './projectSettings';
import { numberIn } from '../core/silence';
import { audioBits, videoBits, workBytes } from '../core/exportInfo';
import { DVD_AUDIO, dvdBitrate } from '../core/dvd';
// 画面本体（ブラウザ版から機械的に分けたもの）。型は少しずつ付けていく（docs/tauri-plan.md の M2）
import { D } from './data';
import { P, cEnd, progDur, setP, T } from './project';
import { S } from './state';
import { hm, mb, mmss, tc } from './util';
import { HOST, forDisk, projName } from './desktop';
import { exportDlg } from './fileDialog';
import { canSave } from './storeLicense';
import { cloudBack, isLoginErr } from './onedrive';
import { E, NOPH, setNoBg, audioInit, clearTops, drawFrame, drawTitle, drawTitleClip, heads, setNoPh, sync, titleInfo } from './engine';
import { stopAll } from './source';
import { draw } from './render';
import { ask, toast } from './menus';
import { cubesReady, exportLuts } from './colorGL';
import { hasKf } from '../core/keyframes';
import { hasSpeed, speedSegments, hasRemap } from '../core/speed';
import { fxEval, fxKfKeys } from './fxkf';
import { activeOrder, decoImages, fxMoves, mediaAlpha, needsOrder } from './deco';
import { bakeMotion } from './fxMotion';
import { addNewFx, matteReq, smoothKey } from './fxExport';
import { isPk } from '../core/pose3';
import { colorOf } from '../core/color';
import { D3_KEYS, is3d } from '../core/scene3';
import { bake3, drive, uses3 } from './three/export3';
import { bakeFrames, planFrames, usesFrame, withRaw } from './bakeFrame';
import { drawClip } from './engine';
import { srcDims } from './tracking';
import { mixLufs } from './autoMix';
import { animDur, hasTitleAnim } from './titleAnim';
import { maskPreload, maskUnpin } from './segment';
import { goSeq } from './seqs';
import { nestReady, withSub } from './nest';
import { nestOrder, seqMedia, seqOf, subOf } from '../core/nest';
import { eachSeq } from '../core/seqs';
import { mediaAt } from '../core/speed';
import { M } from './project';

/* ================================================================
   書き出し（canvas と Web Audio をそのまま録画する。実時間かかる）
   ================================================================ */
export var VM;
export var AM;
export function supported(list){if(HOST)return list;if(!window.MediaRecorder||!MediaRecorder.isTypeSupported)return [];var seen={},o=[];list.forEach(function(x){try{if(!seen[x[0]]&&MediaRecorder.isTypeSupported(x[1])){seen[x[0]]=1;o.push(x);}}catch(e){}});return o;}
/** 書き出すファイル名のもと：プロジェクト名（見本は「地元商店街」、名前のないブラウザ版は「無題のプロジェクト」）＋プリセットの後ろの部分（_最終版 など） */
export function defFile(p){var base=projName()||(P.sample?'地元商店街':'無題のプロジェクト');return String(p.file||'').replace(/^地元商店街/,base)||base;}
export function presetX(i){var p=D.presets[i],fm=supported(p.audio?AM:VM);return {fileAuto:true,file:defFile(p),res:p.res,fps:p.fps,br:p.br,au:p.au,audio:!!p.audio,fmt:fm.length?fm[0][0]:'—'};}
export function xFmt(){var L=supported(S.x.audio?AM:VM);for(var i=0;i<L.length;i++)if(L[i][0]===S.x.fmt)return L[i];return L[0]||null;}
/** この PC で動かない H.265・AV1 を、選べる形式から除く（gone：そのコーデックが使えないか） */
export function dropModern(gone){VM=VM.filter(function(f){return !((f[1]==='hevc'||f[1]==='av1')&&gone(f[1]));});}
/** 選んでいる出力形式のタイル（mp4・mov・dvd など） */
export function xTile(){var f=S.x&&xFmt();return f?f[3]:'';}
/** タイルを選ぶ。映像と音声が変わるときは、合うプリセットの設定に替える */
export function pickTile(id){var au=supported(AM).some(function(f){return f[3]===id;}),f=supported(au?AM:VM).filter(function(f){return f[3]===id;})[0];if(!f)return;
  if(!!S.x.audio!==au){D.presets.some(function(p,i){if(!!p.audio===au){S.preset=i;return true;}});var o=S.x;S.x=presetX(S.preset);S.x.range=o.range;S.x.lufs=o.lufs;S.x.dmenu=o.dmenu;S.x.tune=o.tune;S.x.crTxt=o.crTxt;if(o.fileAuto===false){S.x.fileAuto=false;S.x.file=o.file;}}
  S.x.fmt=f[0];draw();}
/** 今のタイルの中で、コーデックを替える */
export function pickCodec(n){var t=xTile(),f=supported(S.x.audio?AM:VM).filter(function(f){return f[3]===t&&codecName(f[0])===n;})[0];if(f){S.x.fmt=f[0];draw();}}
/** コーデックの表示（形式の名前のかっこの中） */
export function codecName(l){var m=/（(.+)）/.exec(l);return m?m[1]:l;}
/** 今のコーデックの映像・音声のビットレート（見積もり） */
export function estBits(){var f=xFmt(),b=xBits(),c=f?f[1]:'',wh=String(S.x.res).split('×');if(!HOST)return b;var t=jobTune(),raw=c==='prores'||c==='mjpeg'||c==='pcm';
  return {v:S.x.audio?0:videoBits(c,+wh[0]||1920,+wh[1]||1080,num(S.x.fps)||30,b.v)*({proxy:.31,lt:.7,hq:1.5}[t.prores]||{high:1.4,low:.6}[t.mjpeg]||1),a:audioBits(c,t.rateHz||ps().ar||48000,b.a)*(raw&&t.mono?.5:1)*(t.bits24?1.5:1)};}
/* 作業に使うディスクの空き容量（調べるのは 15 秒に 1 回まで） */
var SPC={v:null,at:0};
export function spaceCheck(sec){if(!HOST)return null;
  if(Date.now()-SPC.at>15000){SPC.at=Date.now();HOST.export.space().then(function(v){var was=SPC.v;SPC.v=v;if(was==null||Math.abs(was-v)>1e8)draw();}).catch(function(){SPC.v=null;});}
  if(SPC.v==null)return null;var b=estBits(),need=isDvd()?workBytes(sec,16e6,b.a,(dvdBitrate(sec)||0)+DVD_AUDIO):workBytes(sec,b.v,b.a,0),t='約 '+gb(need);
  return need>SPC.v?['er','PC の空き容量','空き容量が足りません。書き出しに'+t+' 必要です（空き '+gb(SPC.v)+'）']:['ok','PC の空き容量','書き出しに'+t+' 使います（空き '+gb(SPC.v)+'）'];}
function gb(n){return n>=1e10?Math.round(n/1e9)+' GB':mb(n);}
/** 書き出しの形式が DVD か（デスクトップ版だけ） */
export function isDvd(){var f=xFmt();return !!f&&f[1]==='dvd';}
/** DVD の画面の比率：選んでいなければ、シーケンスに近いほう */
/** DVD の方式と画面の選択肢。16:9 は、横長の絵を縮めて入れて再生時に広げる形（アナモルフィック） */
export var DVD_STD=['NTSC（720×480・29.97 fps）','PAL（720×576・25 fps）'],DVD_ASP=['16:9（アナモルフィック）','4:3'];
export function dvdPal(){return S.x.dstd===DVD_STD[1];}
export function dvdAspect(){var w=seqWH();return S.x.asp?S.x.asp.split('（')[0]:(w[0]/w[1]<1.5?'4:3':'16:9');}
export var num=numberIn;
export function xBits(){return {v:S.x.audio?0:num(S.x.br)*1e6,a:num(S.x.au)*1e3};}
export var X; /* 実行中の書き出し */
export function xNext(){if(X&&X.run)return;var j=S.queue.filter(function(q){return q.st==='wait';})[0];if(j)xStart(j);}
export function xStart(j){
  /* キューに入れたときのシーケンスを書き出す */
  if(j.sq&&!goSeq(j.sq)){j.st='err';j.msg='シーケンスが見つかりません';draw();return;}
  if(HOST)return deskStart(j);if(!P.clips.length){j.st='err';j.msg='タイムラインが空です';draw();return;}
  /* 軽い版で編集していた動画は、元を受け取ってから書き出す */
  if(hasLight()&&!j.full){j.st='run';j.p=0;j.msg='元の動画を受け取っています…';X={j:j,run:true,prep:true};draw();
    fullUsed().then(function(){var c=X&&X.cancel;X=null;j.msg='';j.full=1;if(c){j.st='err';j.msg='中止しました';draw();xNext();return;}X={j:j,run:true,prep:true};videosReady(j.set.from||0).then(function(){var c2=X&&X.cancel;X=null;if(c2){j.st='err';j.msg='中止しました';draw();xNext();return;}xStart(j);});},function(e){X=null;j.st='err';j.msg='元の動画を受け取れませんでした：'+String(e&&e.message||e);draw();xNext();});return;}
  /* ネストしたシーケンスの音を、先に作っておく */
  if(nestOrder(P).length&&!j.nst){j.st='run';j.p=0;j.msg='シーケンスの音声を準備しています…';X={j:j,run:true,prep:true};draw();
    nestReady().then(function(){var c=X&&X.cancel;X=null;j.msg='';j.nst=1;if(c){j.st='err';j.msg='中止しました';draw();xNext();return;}xStart(j);},function(e){X=null;j.st='err';j.msg=String(e&&e.message||e);draw();xNext();});return;}
  /* 人物の切り抜き・顔を隠すのマスクを、先に読んでおく */
  var pre=maskPreload(j.set.from||0,j.set.to!=null?j.set.to:progDur());
  if(pre){j.st='run';j.p=0;X={j:j,run:true,prep:true,paused:false};draw();pre.then(function(){if(!X||X.j!==j)return;if(X.cancel){maskUnpin();X=null;j.st='err';j.msg='中止しました';draw();xNext();return;}X=null;xStartWeb(j);});return;}
  xStartWeb(j);}
function xStartWeb(j){
  audioInit();if(!E.ctx){j.st='err';j.msg='このブラウザでは音声を扱えません';draw();return;}
  if(E.ctx.state==='suspended')E.ctx.resume();stopAll();
  /* ラウドネス合わせ：先にミックスのラウドネスを測ってから書き出す（xRunWeb） */
  if(j.set.lufs!=null&&!j.lufsDone){j.st='run';j.p=0;j.msg='ラウドネスを測っています…';X={j:j,run:true,prep:true};draw();
    mixLufs().then(function(now){var c=X&&X.cancel;X=null;j.lufsDone=true;j.msg='';if(c){j.st='err';j.msg='中止しました';draw();xNext();return;}
      j.lufsGain=isFinite(now)?Math.max(-20,Math.min(20,j.set.lufs-now)):0;xStartWeb(j);},function(){X=null;j.lufsDone=true;j.lufsGain=0;j.msg='';xStartWeb(j);});return;}
  /* 書き出しの音：ラウドネス合わせの音量と、−1 dB のリミッター（目標があるときだけ） */
  var set=j.set,cv=null,cx=null,tracks=[],dest=E.ctx.createMediaStreamDestination(),tap=E.ctx.createGain(),lim=null;
  tap.gain.value=Math.pow(10,(j.lufsGain||0)/20);E.out.connect(tap);
  if(set.lufs!=null){lim=E.ctx.createDynamicsCompressor();lim.threshold.value=-1;lim.knee.value=0;lim.ratio.value=20;lim.attack.value=0.001;lim.release.value=0.08;tap.connect(lim);lim.connect(dest);}else tap.connect(dest);
  if(!set.audio){var wh=set.res.split('×');cv=document.createElement('canvas');cv.width=+wh[0];cv.height=+wh[1];cx=cv.getContext('2d');drawFrame(cx,cv.width,cv.height,set.from||0);
    tracks=tracks.concat(cv.captureStream(set.fps).getVideoTracks());}
  tracks=tracks.concat(dest.stream.getAudioTracks());
  var rec;try{rec=new MediaRecorder(new MediaStream(tracks),{mimeType:set.mime,videoBitsPerSecond:set.v||undefined,audioBitsPerSecond:set.a});}catch(e){E.out.disconnect(tap);j.st='err';j.msg='この形式では書き出せません';draw();return;}
  var chunks=[];rec.ondataavailable=function(ev){if(ev.data&&ev.data.size)chunks.push(ev.data);};
  rec.onstop=function(){maskUnpin();E.out.disconnect(tap);E.mon.gain.value=1;if(X.cancel){j.st='err';j.msg='中止しました';}else{j.blob=new Blob(chunks,{type:set.mime.split(';')[0]});j.url=URL.createObjectURL(j.blob);j.st='done';j.at=hm();j.size=j.blob.size;toast('「'+j.n+'」の書き出しが終わりました');}
    X=null;sync(S.t.edit,false);draw();xNext();};
  E.mon.gain.value=0;clearTops();j.st='run';j.p=0;X={j:j,run:true,rec:rec,cv:cv,cx:cx,t:set.from||0,from:set.from||0,dur:set.to!=null?set.to:progDur(),paused:false};S.xplay=null;
  sync(X.t,false);draw();
  setTimeout(function(){if(!X||X.j!==j)return;rec.start(1000);X.last=performance.now();X.iv=setInterval(xTick,1000/set.fps);},400);}
export function xTick(){var x=X;if(!x)return;var now=performance.now();if(x.paused){x.last=now;return;}x.t+=(now-x.last)/1000;x.last=now;
  if(x.t>=x.dur){clearInterval(x.iv);x.t=x.dur;sync(x.dur,false);if(x.cx)drawFrame(x.cx,x.cv.width,x.cv.height,x.dur-0.001);x.run=false;setTimeout(function(){x.rec.stop();},150);return;}
  sync(x.t,true);if(x.cx)drawFrame(x.cx,x.cv.width,x.cv.height,x.t);x.j.p=(x.t-x.from)/Math.max(0.01,x.dur-x.from)*100;
  S.t.edit=x.t;[].forEach.call(document.querySelectorAll('canvas[data-prog]'),function(c){if(x.cv)c.getContext('2d').drawImage(x.cv,0,0,c.width,c.height);else drawFrame(c.getContext('2d'),c.width,c.height,x.t);});heads();
  var f=document.querySelector('[data-q="'+x.j.id+'"]'),tx=document.querySelector('[data-qt="'+x.j.id+'"]');if(f)f.style.width=x.j.p+'%';if(tx)tx.textContent=Math.round(x.j.p)+'%　残り約'+mmss(x.dur-x.t);}
export function xPause(){if(!X||X.prep)return;X.paused=!X.paused;if(X.paused){X.rec.pause();sync(X.t,false);X.j.st='pause';}else{X.rec.resume();X.j.st='run';}draw();}
export function xCancel(){if(!X)return;if(X.bake){X.cancel=true;return;}if(X.desk){if(X.prep)X.cancel=true;var cj=X.j,stopIt=function(){HOST.export.cancel(cj.id);};if(!cj.step)return stopIt();
  ask('書き込みを中止しますか','途中で中止すると、このディスクは使えなくなることがあります。','中止する',stopIt);return;}X.cancel=true;if(X.prep)return;clearInterval(X.iv);X.run=false;sync(X.t,false);try{X.rec.stop();}catch(e){}}
/* ---------- デスクトップ版：FFmpeg で書き出す（Rust の matsuko-core が組み立てる） ----------
   保存先は、キューに入れるときに選ぶ。一時停止はできない（中止して、やり直す） */
export function deskEnqueue(j,run){if(j.burn)return burnEnqueue(j,run);if(!canSave())return;var ext=j.n.match(/\.([a-z0-9]+)$/i)[1];
  exportDlg({title:'書き出す',name:stemOf(j.n),formats:[{id:ext,label:ext.toUpperCase(),ext:ext}],fmt:ext,onPick:function(d){
  (d.k==='cl'?HOST.export.cloudPath(d.name).then(function(p){j.cloud={pv:d.pv,name:d.name,force:d.force,where:d.where};return HOST.export.allow(p);})
    :(d.mk?HOST.sys.fsMkdir(d.dir):Promise.resolve()).then(function(){return HOST.export.allow(d.path);}))
  .then(function(path){j.out=path;j.n=d.name;S.queue.push(j);draw();
    if(!run)return toast('キューに追加しました');if(X&&X.run)toast('現在の書き出しが完了したら開始します');else xStart(j);}).catch(function(e){toast(String(e));});}});}
/* テロップを、プレビューと同じ描き方で PNG にする。クレジット（流れる文字）は文字の部分だけ */
/* フレームレートの数（29.97 は 30000/1001。書き出しの Fps と同じ） */
export function fpsNum(v){var f=parseFloat(v)||30;return Math.abs(f-29.97)<0.01?30000/1001:Math.abs(f-59.94)<0.01?60000/1001:Math.abs(f-23.976)<0.01?24000/1001:f;}
export function titleImages(from,to,W,H,fps,clips){var out=[];setNoPh(true);setNoFade(true);try{(clips||bakeMotion(P.clips.filter(function(c){return c.type==='title';}),fpsNum(fps),W/H)).forEach(function(c){if(c.type!=='title'||is3d(c)||/~r\d+$/.test(c.id)||(c.st!=='shape'&&!String(c.label||'').trim())||cEnd(c)<=from||c.start>=to)return;
    var ti=titleInfo(c),cv=document.createElement('canvas'),scroll=c.st==='credit';cv.width=W;
    if(scroll){var sz={'小':.042,'中':.055,'大':.075}[c.sz||'中']||.055,lh=(c.fsz?Math.max(4,Math.round(H*c.fsz/1080)):Math.round(H*sz))*((c.lh||135)/100),bh=lh*String(c.label||'').split('\n').length;
      cv.height=Math.max(2,Math.ceil(bh));drawTitle(cv.getContext('2d'),W,H,ti,ti.t+ti.d*H/(H+bh));}
    /* 位置・拡大率・回転・不透明度も画像に入れる。キーフレームで動くテロップは動きなしで描き、FFmpeg がフレームごとに動かす */
    else{cv.height=H;
      /* エフェクト・文字サイズのキーフレーム（fxkf.ts）は残し、動きのキーフレームだけ外す（動きは FFmpeg が付ける） */
      var xk=fxKfKeys(c),kf2=null;if(xk.length){kf2={};xk.forEach(function(k){kf2[k]=c.kf[k];});}
      var cc=hasKf(c)?Object.assign({},c,{x:0,y:0,scale:100,rot:0,op:100,kf:kf2}):c,an=hasTitleAnim(c),d=an?animDur(c):[0,0,0];
      /* エフェクト・文字サイズが時間で変わるテロップは、クリップの全部のフレームを画像にする */
      if(xk.length||c.xpr&&c.xpr['@text']||fxMoves(c,activeOrder(c,false))){var fA=fpsNum(fps),a0=Math.round(c.start*fA),a1=Math.round(cEnd(c)*fA),all=[];
        for(var q=a0;q<a1;q++){var vq=document.createElement('canvas');vq.width=W;vq.height=H;drawTitleClip(vq.getContext('2d'),W,H,cc,q/fA);all.push(vq.toDataURL('image/png'));}
        drawTitleClip(cv.getContext('2d'),W,H,cc,c.start);
        out.push({clip:c.id,png:cv.toDataURL('image/png'),scroll:false,animIn:all,animOut:[]});return;}
      drawTitleClip(cv.getContext('2d'),W,H,cc,c.start+d[0]);
      /* 登場・退場のアニメーション：動いている間のフレームを 1 枚ずつ画像にする（フレームの位置は書き出しと同じく、クリップの頭・終わりのフレームから数える） */
      if(an){var f=fpsNum(fps),fs0=Math.round(c.start*f),fe=Math.round(cEnd(c)*f),ni=Math.round(d[0]*f),no=Math.round(d[1]*f),frame=function(tt){var v=document.createElement('canvas');v.width=W;v.height=H;drawTitleClip(v.getContext('2d'),W,H,cc,tt);return v.toDataURL('image/png');};
        var ai=[],ao=[];for(var i=0;i<ni;i++)ai.push(frame((fs0+i)/f));for(var j=0;j<no;j++)ao.push(frame((fe-no+j)/f));
        out.push({clip:c.id,png:cv.toDataURL('image/png'),scroll:false,animIn:ai,animOut:ao});return;}}
    out.push({clip:c.id,png:cv.toDataURL('image/png'),scroll:scroll});});}finally{setNoPh(false);setNoFade(false);}return out;}
/* ---------- 映像・画像のエフェクトのキーフレームを書き出しに入れる ----------
   エフェクトの値が変わるクリップを、値が同じあいだごとの短いクリップに分け、それぞれにその時刻の値を入れる。
   分けたクリップは同じ素材の続きなので、つなぐと元と同じ映像になる（動きのキーフレームは素材の秒なので、そのまま使える）。
   分ける数は最大 150（それより細かく変わるときは、何フレームかごとに値を変える） */
export function splitFxClips(clips,fps){var f=fpsNum(fps),out=[];
  /* 追跡のキーフレーム（trX など）は絵を変えないので、区切らない */
  clips.forEach(function(c){var keys=c.type==='media'?fxKfKeys(c).filter(function(k){return !/^tr[XYSR]$/.test(k)&&k!=='spd'&&k!=='trm'&&!isPk(k)&&!smoothKey(k)&&!(c.d3&&D3_KEYS.indexOf(k)>=0);}):[];if(!keys.length){out.push(c);return;}
    var a0=Math.round(c.start*f),a1=Math.max(a0+1,Math.round(cEnd(c)*f)),n=a1-a0,step=Math.max(1,Math.ceil(n/150)),segs=[];
    for(var q=a0;q<a1;q+=step){var T=(q+step/2)/f,e=fxEval(c,Math.min(T,cEnd(c)-1e-6)),v=keys.map(function(k){var i=k.indexOf('/'),x=i<0?e[k]:(e.fxx&&e.fxx[k.slice(0,i)]||{})[k.slice(i+1)];return +(+x).toFixed(2);}),sig=v.join(',');
      var last=segs[segs.length-1];if(last&&last.sig===sig)last.b=Math.min(a1,q+step);else segs.push({a:q,b:Math.min(a1,q+step),sig:sig,v:v});}
    var motion={};if(c.kf)Object.keys(c.kf).forEach(function(k){if(keys.indexOf(k)<0)motion[k]=c.kf[k];});
    segs.forEach(function(g,i){var t0=i?g.a/f:c.start,t1=i===segs.length-1?cEnd(c):g.b/f,o=JSON.parse(JSON.stringify(c));
      keys.forEach(function(k,j){var i=k.indexOf('/');if(i<0)o[k]=g.v[j];else if(o.fxx&&o.fxx[k.slice(0,i)])o.fxx[k.slice(0,i)][k.slice(i+1)]=g.v[j];});o.kf=Object.keys(motion).length?JSON.parse(JSON.stringify(motion)):undefined;if(!o.kf)delete o.kf;
      o.id=c.id+'~s'+i;o.start=t0;o.in=c.in+(t0-c.start);o.out=c.in+(t1-c.start);if(c.rate)o.ms=+((c.ms!=null?c.ms:c.in)+(o.in-c.in)*c.rate).toFixed(6);
      if(i)delete o.fin,delete o.xin;if(i<segs.length-1)delete o.fout;out.push(o);});});
  return out;}
/* ---------- 再生速度（core/speed.ts）を書き出しに入れる ----------
   速さの変わるクリップを、速さが一定の短いクリップに分け、それぞれに in のときの素材の秒（ms）と速さ（rate）を入れる */
export function splitSpeedClips(clips,fps){var out=[];
  clips.forEach(function(c){var lag=+c.lag||0;if(c.type!=='media'||!hasSpeed(c)&&!lag){out.push(c);return;}
    /* lag：残像。映す絵だけを、その秒数だけ前のものにする */
    var g=speedSegments(lag?Object.assign({},c,{in:c.in-lag,out:c.out-lag}):c,fpsNum(fps));if(lag)g=g.map(function(q){return [q[0]+lag,q[1]+lag,q[2],q[3]];});
    if(hasRemap(c)){var rt=T(c.tr),rm=M(c.m);
      /* 静止・逆再生の間は、音を出さない。映像は、素材の終わりを越えないようにする */
      if(rt&&rt.kind==='a')g=g.filter(function(q){return q[3]>0.05;});else if(rm&&rm.d)g.forEach(function(q){q[2]=Math.max(0,Math.min(rm.d-0.03,q[2]));});}
    g.forEach(function(q,i){var o=JSON.parse(JSON.stringify(c));if(g.length>1)o.id=c.id+'~v'+i;o.start=c.start+(q[0]-c.in);o.in=q[0];o.out=q[1];o.ms=+q[2].toFixed(6);o.rate=+q[3].toFixed(6);
      delete o.spd;delete o.sa;delete o.lag;if(o.kf){delete o.kf.spd;delete o.kf.trm;if(!Object.keys(o.kf).length)delete o.kf;}
      if(i)delete o.fin,delete o.xin,delete o.xa;if(i<g.length-1)delete o.fout;out.push(o);});});
  return out;}
/** デスクトップ版の書き出しに渡す内容（クリップ・テロップの画像・エフェクトのフィルターなど）を作る */
/* run：P を使う処理を包む（ネストしたシーケンスを書き出すときは、その中身を P にして動かす。nest.ts の withSub） */
export function deskReq(j,run){run=run||now0;return run(function(){return deskReq0(j,run);});}
function now0(f){return f();}
/* Rust に渡す設定（画面だけで使う「描画方法」は抜く） */
function rsTune(t){if(!t)return null;var o=Object.assign({},t);delete o.exact;return o;}
function deskReq0(j,run){var set=j.set,wh=set.res.split('×'),W=+wh[0]||1920,H=+wh[1]||1080,to=set.to!=null?set.to:progDur();
  var proj=forDisk();delete proj.seqs;delete proj.seq;var BK=set.audio?P.clips:bakeMotion(P.clips,fpsNum(set.fps),W/H),SP=splitSpeedClips(BK,set.fps),CL=set.audio?SP:splitFxClips(SP,set.fps);proj.clips=JSON.parse(JSON.stringify(CL,function(k,v){return k==='stab'?undefined:v;}));
  var req={id:j.id,out:j.out,project:proj,titles:[],width:W,height:H,fps:String(set.fps),from:set.from||0,to:to,audioOnly:!!set.audio,videoBitrate:Math.round(set.v||8e6),audioBitrate:Math.round(set.a||192e3),audioRate:set.tune&&set.tune.rateHz||ps().ar,tune:rsTune(set.tune),lufs:set.lufs!=null?set.lufs:null,dvd:set.dvd||null,codec:set.dvd||set.audio?null:set.mime};
  /* テロップのフォントを読み込んでから画像にする（読み込む前だと、ほかのフォントで描かれてしまう） */
  /* 色補正の LUT（プレビューと同じもの。読み込んだ LUT は読み終えてから） */
  var inRange=CL.filter(function(c){return cEnd(c)>(set.from||0)&&c.start<to;});
  return Promise.all(P.clips.filter(function(c){return c.type==='title';}).map(function(c){return loadFont(c.font,c.weight);}).concat([set.audio?null:cubesReady(inRange)])).then(function(){return run(function(){req.titles=set.audio?[]:titleImages(set.from||0,to,W,H,set.fps,BK);req.mattes=set.audio?{}:matteReq();req.stabs=set.audio?{}:stabReq(inRange);req.luts=set.audio?[]:exportLuts(inRange);
    /* スタイルの重ねる絵・見える範囲（書き出しの画面に合わせた 100% の大きさ。プレビューと同じ描き方） */
    var SQ=[];req.decos=set.audio?[]:inRange.filter(function(c){return c.type==='media'&&(needsOrder(c)||mediaAlpha(c)&&activeOrder(c,!!colorOf(c)).length>0);}).map(function(c){var d=srcDims(c),s0=Math.min(W/d[0],H/d[1]),o=decoImages(c,d[0]*s0,d[1]*s0,H/1080,!!colorOf(c));addNewFx(o,c,d[0]*s0,d[1]*s0,H/1080,fpsNum(set.fps),SQ);o.clip=c.id;return o;});req.seqs=SQ.map(function(q){return q.frames;});return req;});});}
export function deskStart(j){j.st='run';j.p=0;j.t0=Date.now();X={j:j,run:true,desk:true,prep:true};draw();var nst=nestOrder(P).length>0,p0=P,ex=X;
  /* ネストしたシーケンス：音を 1 本に、映像を透明つきの動画にしてから、ふつうの素材として渡す。
     素材・クリップの内容は、始めたときのもの（p0）を使う */
  var keepP=function(f){return P===p0?f():null;};
  (nst?nestReady().then(function(){return j.set.audio?{}:nestFiles(j,ex);}):Promise.resolve({})).then(function(files){if(ex.cancel)throw new Error('中止しました');if(keepP(function(){return 1;})==null)throw new Error('プロジェクトが切り替わりました');
  return deskReq(j).then(function(req){if(nst)nestMedia(req.project,files);return deskPrep(req.project,fpsNum(j.set.fps)).then(function(){return desk3(j,req);}).then(function(){if(X&&X.j===j)X.prep=false;return HOST.export.start(req);});});}).catch(function(e){if(nst)HOST.export.nestEnd(j.id).catch(function(){});j.st='err';j.msg=String(e);X=null;draw();xNext();});}
/* 使っているシーケンスを、深いものから 1 回ずつ、透明つきの動画にする。{シーケンスの id: 場所} を返す */
function nestFiles(j,ex){var ids=nestOrder(P),p0=P,out={},wh=j.set.res.split('×'),n=0;ex.nest=ids.length;
  return ids.reduce(function(pr,id){return pr.then(function(){if(ex.cancel)throw new Error('中止しました');var sub=subOf(p0,id);if(!sub)return;
    /* 使う所の終わりまで作る（シーケンスより長く使う所は透明）。トランジションの分は 3 秒まで余分に */
    var d=seqMedia(p0,id).d,end=eachSeq(p0).reduce(function(a,s){return s.clips.reduce(function(b,c){return seqOf(c.m)===id?Math.max(b,mediaAt(c,c.in),mediaAt(c,c.out)):b;},a);},0),k=n++;if(!(end>0))return;
    var run=function(f){return withSub(sub,f);},jj={id:j.id+'-n'+k,n:'nest',out:'',set:Object.assign({},j.set,{exact:!!(j.set.tune&&j.set.tune.exact),from:0,to:end<d?Math.min(d,end+3):end,tune:null,lufs:null,dvd:null,res:wh[0]+'×'+wh[1]})};ex.nk=k;j.step='nest';
    return deskReq(jj,run).then(function(req){req.project.clips=req.project.clips.filter(function(c){var t=(req.project.tracks||[]).filter(function(x){return x.id===c.tr;})[0];return !t||t.kind==='v';});nestMedia(req.project,out);
      return deskPrep(req.project,fpsNum(j.set.fps)).then(function(){return desk3(j,req,run,ex);}).then(function(){if(ex.cancel)throw new Error('中止しました');return HOST.export.nest(req,j.id,k);});}).then(function(path){out[id]=path;});});},Promise.resolve()).then(function(){j.step='';j.p=0;return out;});}
/* 書き出しに渡すプロジェクトの素材に、ネストしたシーケンスの映像と音を足す（保存するプロジェクトには入れない） */
export function nestMedia(proj,files){var vid={},V={},A={};(proj.tracks||[]).forEach(function(t){if(t.kind==='v')vid[t.id]=1;});
  proj.clips=proj.clips.filter(function(c){var id=c.type==='media'&&seqOf(c.m);if(!id)return true;var m=M(c.m);if(vid[c.tr]){if(!files[id])return false;V[id]=m;return true;}if(!m.path)return false;A[id]=m;c.m=m.id+'#a';return true;});
  var wh=seqWH();Object.keys(V).forEach(function(id){proj.media.push({id:V[id].id,n:V[id].n,k:'映像',d:V[id].d,file:1,noAudio:1,path:files[id],w:wh[0],h:wh[1],col:[]});});
  Object.keys(A).forEach(function(id){proj.media.push({id:A[id].id+'#a',n:A[id].n,k:'音声',d:A[id].d,file:1,path:A[id].path,col:[]});});}
/* 画面で描くものがあれば、先にコマを作る：プレビューと同じ描き方の区間（bakeFrame.ts）、そのあと残りの 3D（three/export3.ts）。
   描いている間に編集しても混ざらないよう、始めたときのクリップの写しを使う */
export function desk3(j,req,run,ex,io){run=run||now0;io=io||HOST.three;var x=ex||X||{},all=!!(j.set.exact||j.set.tune&&j.set.tune.exact);if(j.set.audio||!(all||run(function(){return uses3()||usesFrame();})))return req;x.bake=true;
  var snap=run(function(){return Object.assign({},P,{clips:JSON.parse(JSON.stringify(P.clips)),tracks:JSON.parse(JSON.stringify(P.tracks))});}),go=function(f){return run(function(){var b=P;setP(snap);try{return f();}finally{setP(b);}});};
  var fps=fpsNum(j.set.fps),nest=!!ex,SG=go(function(){return planFrames(req.from,req.to,fps,all);});
  /* ネストしたシーケンスは背景が透明なので、上に重ねるだけでは下が透ける。描くところがあれば、全部を描く */
  if(nest&&SG.length&&!all){all=true;SG=go(function(){return planFrames(req.from,req.to,fps,true);});}
  var three=!all&&go(uses3),half=SG.length&&three,bar=function(name,a,w){return function(p){j.p=(a+p*w)*50;var f=document.querySelector('[data-q="'+j.id+'"]'),tx=document.querySelector('[data-qt="'+j.id+'"]');if(f)f.style.width=j.p+'%';if(tx)tx.textContent=name+'を描いています '+Math.round(p*100)+'%';return !x.cancel;};};
  var fl=function(cx,W,H,c,t){(c.type==='title'?drawTitleClip:drawClip)(cx,W,H,c,t);};
  return io.begin(go(function(){return withRaw(req,j.set.fps,SG);})).then(function(){setNoPh(true);return SG.length?drive(function(){return bakeFrames(req,fps,io,SG,{alpha:nest,all:all},bar('映像',0,half?0.5:1));},go):req;})
    .then(function(){return three?bake3(req,fps,io,fl,bar('3D ',half?0.5:0,half?0.5:1),go,SG):req;})
    .then(function(r){setNoPh(false);x.bake=false;return io.end(false).then(function(){return r;});},function(e){setNoPh(false);x.bake=false;return io.end(true).then(function(){throw e;});});}
/* できた ISO をディスクに書く（burn.ts から） */
export function deskBurn(j,drive,erase){j.st='run';j.p=0;j.step=erase?'erase':'write';j.t0=Date.now();X={j:j,run:true,desk:true};draw();
  HOST.burn.start(j.id,j.out,drive,erase).catch(function(e){deskEvent({id:j.id,state:'error',p:0,data:{message:String(e),step:'burned'}});});}
/* 進み具合・結果（"export-job"） */
function set0(j){return j.set||{};}
export function deskEvent(e){var j=S.queue.filter(function(q){return q.id===e.id;})[0];if(!j)return;var d=e.data||{};
  if(d.step==='burned'){j.step='';burnEnd();
    if(e.state==='done'){j.st='done';j.p=100;j.at=hm();j.burned=true;toast('ディスクへの書き込みが終わりました');}
    else{j.st='err';j.msg=d.canceled?'書き込みを中止しました':d.message||'失敗しました';}
    if(X&&X.j===j)X=null;draw();xNext();return;}
  if(e.state==='progress'){if(d.step==='nest'){var nx=X&&X.j===j&&X.nest?X:{nest:1,nk:0};j.p=((nx.nk||0)+e.p)/nx.nest*100;var nf=document.querySelector('[data-q="'+j.id+'"]'),nt=document.querySelector('[data-qt="'+j.id+'"]');if(nf)nf.style.width=j.p+'%';if(nt)nt.textContent=stepText(j);return;}
    if(d.step&&d.step!==j.step){j.step=d.step;j.p=e.p*100;if(d.step==='write')j.t0=Date.now();draw();}j.p=e.p*100;var f=document.querySelector('[data-q="'+j.id+'"]'),tx=document.querySelector('[data-qt="'+j.id+'"]'),el=(Date.now()-j.t0)/1000;
    if(f)f.style.width=j.p+'%';if(tx&&j.step&&j.step!=='write')tx.textContent=stepText(j);else if(tx)tx.textContent=(j.step?stepText(j):Math.round(j.p)+'%')+(e.p>0.03?'　残り約'+mmss(el*(1-e.p)/e.p):'');return;}
  if(e.state==='done'){j.st='done';j.p=100;j.at=hm();j.size=d.size;j.out=d.out;j.url=HOST.media.url(d.out);j.secs=d.elapsed;j.iso=!!set0(j).dvd;
    if(j.burn){recordUse();if(X&&X.j===j)X=null;burnGo(j);return;}
    toast('「'+j.n+'」の書き出しが終わりました（'+mmss(d.elapsed)+'）');recordUse();
    if(j.crTxt&&!j.cloud){var tp=String(d.out).replace(/\.[^.\\/]+$/,'')+'_クレジット.txt';HOST.export.write(tp,new Blob([j.crTxt],{type:'text/plain'})).catch(function(er){toast('クレジットのテキストを保存できませんでした：'+er);});}
    if(j.cloud){var c=j.cloud;toast('「'+c.where+'」に送っています…');cloudBack(c.pv).deskUpload(c.name,d.out,null,c.force).then(function(){toast('「'+c.where+'」に「'+c.name+'」を保存しました');}).catch(cloudErr);}}
  else{j.st='err';j.msg=d.message||'失敗しました';}
  if(X&&X.j===j)X=null;draw();xNext();}
export var DL;
function stemOf(n){return String(n).replace(/\.[a-z0-9]+$/i,'');}
function cloudErr(e){var m=e&&e.message||String(e);toast(isLoginErr(e)?'ログインの有効期限が切れました。もう一度ログインしてから保存してください':m==='EXISTS'?'同じ名前のファイルがあります':'クラウドに保存できませんでした：'+m);}
/* ブラウザのダウンロードに保存する */
function dlSave(n,blob){
  if(DL){DL.save({filename:n,data:blob}).then(function(r){if(r&&r.status==='saved')toast('保存しました');}).catch(function(e){var c=e&&e.code;if(c==='declined')return;toast(c==='rejected_extension'?'この形式は保存できません':c==='rate_limited'?'しばらく待ってから再度実行してください':'このページでは保存できませんでした');});return;}
  var u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=n;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u);},60000);toast('ダウンロードに保存しました');}
/* 書き出す画面で選んだ先に、できたもの（画像・ブラウザ版の動画）を置く */
function putBlob(d,blob){
  if(d.k==='dl')return dlSave(d.name,blob);
  if(d.k==='fs'){(d.mk?HOST.sys.fsMkdir(d.dir):Promise.resolve()).then(function(){return HOST.export.write(d.path,blob);}).then(function(){toast('「'+d.name+'」を保存しました');}).catch(function(e){toast('保存できませんでした：'+(e&&e.message||e));});return;}
  var b=cloudBack(d.pv);toast('「'+d.where+'」に送っています…');
  (HOST?HOST.export.cloudPath(d.name).then(function(p){return HOST.export.write(p,blob).then(function(){return b.deskUpload(d.name,p,null,d.force);});}):b.upload(d.name,blob,null,d.force))
    .then(function(){toast('「'+d.where+'」に「'+d.name+'」を保存しました');}).catch(cloudErr);}
/* ブラウザ版：書き出し終わった動画を、保存先を選んで保存する */
export function saveJobTo(j){if(!j||!j.blob)return;var ext=(j.n.match(/\.([a-z0-9]+)$/i)||[0,'mp4'])[1];
  exportDlg({title:'保存',name:stemOf(j.n),formats:[{id:ext,label:ext.toUpperCase(),ext:ext}],fmt:ext,onPick:function(d){putBlob(d,j.blob);if(j.crTxt)saveText(stemOf(d.name||j.n)+'_クレジット.txt',j.crTxt);}});}
/* クレジットの文を、ファイルとしてダウンロードする（ブラウザ版。MB9-5） */
function saveText(name,txt){var b=new Blob([txt],{type:'text/plain'});
  if(DL){DL.save({filename:name,data:b}).catch(function(){});return;}
  var u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u);},1000);}
export function saveJob(j){if(!j||!j.blob)return;
  if(HOST){var ext=(j.n.match(/\.([a-z0-9]+)$/i)||[0,'mp4'])[1];HOST.saveFile(j.n,ext,j.blob).then(function(ok){if(ok)toast('保存しました');}).catch(function(e){toast('保存できませんでした：'+e);});return;}
  if(DL){DL.save({filename:j.n,data:j.blob}).then(function(r){if(r&&r.status==='saved')toast('保存しました');}).catch(function(e){var c=e&&e.code;if(c==='declined')return;toast(c==='rejected_extension'?'この形式は保存できません':c==='rate_limited'?'しばらく待ってから再度実行してください':'このページでは保存できませんでした');});return;}
  var a=document.createElement('a');a.href=j.url;a.download=j.n;document.body.appendChild(a);a.click();a.remove();}

/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
export function init(){
VM=[['MP4（H.264）','video/mp4;codecs=avc1.640028,mp4a.40.2','mp4'],['MP4（H.264）','video/mp4;codecs=avc1.42E01E,mp4a.40.2','mp4'],['MP4（H.264）','video/mp4;codecs=avc1,mp4a.40.2','mp4'],['MP4','video/mp4','mp4'],['WebM（VP9）','video/webm;codecs=vp9,opus','webm'],['WebM（VP8）','video/webm;codecs=vp8,opus','webm'],['WebM','video/webm','webm']];
AM=[['MP4（AAC 音声）','audio/mp4','mp4'],['WebM（Opus 音声）','audio/webm;codecs=opus','webm'],['WebM（音声）','audio/webm','webm']];
if(!HOST)VM.push(['MP4（H.265）','video/mp4;codecs=hvc1.1.6.L153.B0,mp4a.40.2','mp4'],['MP4（AV1）','video/mp4;codecs=av01.0.09M.08,mp4a.40.2','mp4'],['WebM（AV1）','video/webm;codecs=av01.0.09M.08,opus','webm']);
X=null;
DL=null;
if(HOST){
  VM=[['MP4（H.264・AAC）','h264','mp4','mp4'],['MOV（ProRes 422・PCM）','prores','mov','mov'],['MOV（H.264・AAC）','h264','mov','mov'],['MP4（H.265・AAC）','hevc','mp4','mp4'],['MP4（AV1・AAC）','av1','mp4','mp4'],['MOV（H.265・AAC）','hevc','mov','mov'],['AVI（Motion JPEG・PCM）','mjpeg','avi','avi'],['WebM（VP9・Opus）','vp9','webm','webm'],['WebM（AV1・Opus）','av1','webm','webm'],
    ['DVD（DVD-Video）','dvd','iso','dvd'],['ISO ファイル（DVD-Video）','dvd','iso','iso']];
  AM=[['M4A（AAC）','aac','m4a','m4a'],['WAV（PCM）','pcm','wav','wav'],['MP3','mp3','mp3','mp3']];
  HOST.export.onJob(deskEvent);
  /* 同梱の FFmpeg にない形式は出さない（Mac 版の VP9・MP3） */
  HOST.export.codecs().then(function(c){if(!c)return;var no=function(e){return c.indexOf(e)<0;};
    VM=VM.filter(function(f){return !(f[1]==='vp9'&&(no('libvpx-vp9')||no('libopus')))&&!(f[1]==='av1'&&f[2]==='webm'&&no('libopus'))&&!((f[1]==='hevc'||f[1]==='av1')&&!c.some(function(e){return encFits(f[1],e);}))&&!(f[1]==='prores'&&no('prores_ks'))&&!(f[1]==='mjpeg'&&no('mjpeg'));});
    AM=AM.filter(function(f){return !(f[1]==='mp3'&&no('libmp3lame'));});if(S.page==='export')draw();}).catch(function(){});}
else{VM.forEach(function(f){f[3]=f[2];});AM.forEach(function(f){f[3]=f[2]==='mp4'?'m4a':'weba';});}
try{if(window.claude&&typeof window.claude.use==='function')window.claude.use('downloads').then(function(d){DL=d;}).catch(function(){});}catch(e){}
}

/* ---------- 今のフレームを画像（PNG）で書き出す ----------
   再生ヘッドの位置の 1 フレームを、シーケンスの大きさ（プロジェクト設定の解像度）で描いて保存する。
   空のテロップの「テキストを入力」は出さない */
var IMG_FMT=[{id:'pngA',label:'PNG（背景を透過）',ext:'png',mime:'image/png'},{id:'png',label:'PNG',ext:'png',mime:'image/png'},{id:'jpg',label:'JPEG',ext:'jpg',mime:'image/jpeg'},{id:'webp',label:'WebP',ext:'webp',mime:'image/webp'},{id:'psd',label:'PSD（トラックごとのレイヤー）',ext:'psd',mime:'image/vnd.adobe.photoshop'}],FKEY='matsuko.frameFmt';
export function exportFrame(){
  if(!canSave())return;
  if(hasLight()){var p0=P,t0=S.t.edit,at0={};P.clips.forEach(function(c){if(c.m&&(seqOf(c.m)||c.start<=t0&&t0<=c.start+(c.out-c.in)))at0[c.m]=1;});var nst=P.clips.some(function(c){return c.m&&seqOf(c.m);});
    if(nst||P.media.some(function(m){return m.clt&&at0[m.id];}))return (nst?fullUsed():fullAll(at0)).then(function(){if(P===p0)return videosReady(t0).then(frameDlg);},function(e){toast('元の動画を受け取れませんでした：'+(e&&e.message||e));});}
  frameDlg();}
function frameDlg(){
  var t=S.t.edit,name=(projName()||(P.sample?D.title:'')||'フレーム').replace(/[\\/:*?"<>|]/g,'_')+'_'+tc(t).replace(/:/g,'-'),last='png';
  try{last=localStorage.getItem(FKEY)||'png';}catch(e){}
  exportDlg({title:'フレームを画像で書き出す',name:name,formats:IMG_FMT,fmt:last,onPick:function(d,f){
    try{localStorage.setItem(FKEY,f.id);}catch(e){}
    try{
      if(f.id==='psd'){framePsd(t).then(function(b){putBlob(d,b);},function(e){toast('PSD にできませんでした：'+(e&&e.message||e));});return;}
      var wh=seqWH(),W=wh[0],H=wh[1],cv=document.createElement('canvas');cv.width=W;cv.height=H;
      var was=NOPH;setNoPh(true);setNoBg(f.id==='pngA');try{still(cv.getContext('2d'),W,H,t);}finally{setNoPh(was);setNoBg(false);}
      cv.toBlob(function(b){if(!b)return toast('画像にできませんでした');if(f.id==='webp'&&b.type!=='image/webp')return toast('このブラウザは WebP で保存できません');putBlob(d,b);},f.mime,f.mime==='image/png'?undefined:0.92);
    }catch(e){toast('画像にできませんでした：'+(e&&e.message||e));}}});}

/* ---------- フレームを PSD で書き出す ----------
   いちばん下に「背景」（プロジェクトの背景の色）、その上に映像トラックごと（下から順）に、そのトラックだけを描いた透明な絵、
   いちばん上に合成済みの画像（非表示）を入れる。テロップは文字ではなく画像のレイヤーになる */
/* 1 枚だけ描くとき：被写界深度を、動画の書き出しと同じ細かさにする */
function still(x,W,H,t){E.hq=true;try{drawFrame(x,W,H,t,null);}finally{E.hq=false;}}
function framePsd(t){
  var wh=seqWH(),W=wh[0],H=wh[1],vt=P.tracks.filter(function(x){return x.kind==='v'&&!x.hide;}),keep=P.tracks.map(function(x){return x.hide;});
  var cnv=function(){var c=document.createElement('canvas');c.width=W;c.height=H;return c;};
  var only=function(id,bg){P.tracks.forEach(function(x){x.hide=x.kind==='v'?x.id!==id:x.hide;});var c=cnv();setNoBg(!bg);try{still(c.getContext('2d'),W,H,t);}finally{setNoBg(false);}return c;};
  var was=NOPH,layers=[],full;setNoPh(true);
  try{
    layers.push({name:'背景',canvas:only('\u0000',true)});
    vt.slice().reverse().forEach(function(tr){var names=P.clips.filter(function(c){return c.tr===tr.id&&t>=c.start-1e-9&&t<cEnd(c);}).map(function(c){return c.label||c.name||(c.type==='media'&&(P.media.find(function(m){return m.id===c.m;})||{}).n)||'';}).filter(Boolean);
      layers.push({name:tr.id+(names.length?' '+names.join('・'):''),canvas:only(tr.id,false)});});
  }finally{P.tracks.forEach(function(x,i){x.hide=keep[i];});setNoPh(was);}
  full=cnv();setNoPh(true);try{still(full.getContext('2d'),W,H,t);}finally{setNoPh(was);}
  layers.push({name:'合成済み',canvas:full,hidden:true});
  return import('ag-psd').then(function(A){var buf=A.writePsdUint8Array({width:W,height:H,canvas:full,children:layers},{generateThumbnail:true,compress:true});return new Blob([buf],{type:'image/vnd.adobe.photoshop'});});
}
