// @ts-nocheck
import { nestOrder } from '../../core/nest';
import { eachSeq } from '../../core/seqs';
import { SYS_PREFIX, fontById, hasAddedFont, isAddedFont, isSystemFont, systemFonts, systemFontsState } from '../titleStyles';
import { canvasAttrs, ps, seqWH } from '../projectSettings';
// 画面本体（ブラウザ版から機械的に分けたもの）。型は少しずつ付けていく（docs/tauri-plan.md の M2）
import { D } from '../data';
import { M, P, progDur, uid } from '../project';
import { S } from '../state';
import { A, btn, ibt, h, ibtn, mb, mmss, ph, playBtn, sel, tc } from '../util';
import { E, audible } from '../engine';
import { insWidth } from './edit';
import { codecName, estBits, spaceCheck, xTile, AM, VM, X, defFile, num, presetX, supported, xBits, xFmt, isDvd, dvdAspect, dvdPal, DVD_ASP, DVD_STD } from '../exporter';
import { R } from './media';
import { TERMS, ALLOW, allowCheck, creditCount, termsCheck, creditTextNow } from '../mediaLink';
import { reviewList } from '../mediaState';
import { xRange } from './edit';
import { toast } from '../menus';
import { HOST } from '../desktop';
import { counts } from '../scriptLink';
import { LUFS_TARGETS } from '../../core/mix';
import { DVD_AUDIO, dvdBitrate } from '../../core/dvd';
import { CHAPS, chapters } from '../../core/exportInfo';
import { burnBtn, burnCheck, burnDrive, burnLoad, burnTarget, burnTargets, stepText } from '../burn';
import { seqBtn, seqMulti, seqName } from '../seqs';
import { seqId } from '../../core/seqs';
import { goalSec } from '../goal';
import { lenClock } from '../../core/goal';
import { contestRow, workChecks, workLen } from '../works';
import { jobTune, noEst, presetFile, presetName, presetPanel, tuneBtn } from '../exportPresets';
import { manyBtns, trialText } from '../exportMany';
import { revBtn } from '../review';
import { dvdMenuReq, dvdMenuRow, dvdMenuSource } from '../dvdMenu';
/* 書き出しのラウドネス（デスクトップ版）：そのまま・目標の LUFS */
function lufsOf(label){var t=LUFS_TARGETS.filter(function(x){return x[1]===label;})[0];return t?t[0]:null;}

/* ---- 出力 ---- */
export function checks(){var o=[],d=progDur(),used={};P.clips.forEach(function(c){if(c.m)used[c.m]=1;});
  if(!P.clips.length)o.push(['er','タイムライン','クリップがありません。編集ページかカットページで追加してください']);
  else{var g=goalSec(),wl=workLen(),df=g?Math.round(wl)-g:0;o.push(!g?['ok','尺',mmss(d)+'（目標なし）','目標を設定','goalSet']:[Math.abs(df)<=15?'ok':'wn','尺',mmss(wl)+'（目標 '+lenClock(g)+'）'+(Math.abs(df)<=15?'':'　目標より '+lenClock(Math.abs(df))+(df<0?' 短い':' 長い')),'変更','goalSet']);}
  if(S.x&&S.x.range==='イン点〜アウト点'){var rr=xRange();o.push(P.pin!=null||P.pout!=null?['ok','範囲',tc(rr[0])+' 〜 '+tc(rr[1])+'（'+mmss(rr[1]-rr[0])+'）']:['wn','範囲','イン点・アウト点が設定されていません。編集ページで I・O キーを押して設定してください']);}
  var wn=Object.keys(used).map(M).filter(function(m){return m&&m.r==='wn';});
  o.push(wn.length?['wn','権利情報','要確認の素材 '+wn.length+'件（'+wn.map(function(m){return m.n;}).join('、')+'）','確認する','chk']:['ok','権利情報','要確認の素材はありません']);
  var rv=reviewList();o.push(rv.length?['wn','素材の確認','確認が必要な素材 '+rv.length+'件（'+rv.map(function(m){return m.n;}).join('、')+'）','一覧を見る','mrvDlg']:['ok','素材の確認','確認が必要な素材はありません']);
  var fm={};P.clips.forEach(function(c){var f=c.type==='title'&&c.font;if(!f)return;var miss=isAddedFont(f)?!hasAddedFont(f):isSystemFont(f)&&systemFontsState()==='ok'&&!systemFonts().some(function(x){return SYS_PREFIX+x.family===f;});if(miss)fm[fontById(f).name]=1;});
  var fmL=Object.keys(fm);if(fmL.length)o.push(['wn','フォント','この PC にないフォント '+fmL.length+'件（'+fmL.join('、')+'）。そのテロップはゴシックで書き出されます']);
  var cn=creditCount();if(cn)o.push(['ok','クレジット','素材サイト '+cn+'件','クレジット一覧','credits']);
  allowCheck(false);if(ALLOW.list.length)o.push(ALLOW.miss.length?['wn','チームの素材','チームで許可されていない素材 '+ALLOW.miss.length+'件（'+ALLOW.miss.map(function(m){return m.n;}).join('、')+'）']:['ok','チームの素材','すべてチームで許可された素材です']);
  termsCheck(false);if(TERMS.list.length)o.push(['wn','利用規約','規約が変わった素材サイト '+TERMS.list.length+'件（'+TERMS.list.map(function(x){return x.name;}).join('、')+'）','確かめる','termsDlg']);
  o=o.concat(workChecks());
  var smp=P.clips.filter(function(c){var m=c.m&&M(c.m);return m&&!m.url;}).length;
  o.push(smp?['wn','サンプル素材','サンプルクリップ '+smp+'件は、映像は色の画面、音声は無音で書き出されます']:['ok','素材ファイル','すべて読み込んだファイルを使います']);
  var nm=nestMiss();if(nm.gone)o.push(['wn','シーケンス','削除したシーケンスを配置したクリップ '+nm.gone+'件は書き出されません']);if(nm.miss.length)o.push(['er','シーケンスの素材','配置したシーケンスの中に、見つからない素材があります（'+nm.miss.join('、')+'）。メディアページで「再リンク」をクリックしてください']);
  var hid=P.tracks.filter(function(t){return t.kind==='v'?t.hide&&P.clips.some(function(c){return c.tr===t.id;}):!audible(t)&&P.clips.some(function(c){return c.tr===t.id;});});
  if(hid.length)o.push(['wn','トラック',hid.map(function(t){return t.id;}).join('・')+' は非表示・ミュートのため書き出されません']);
  var miss=Object.keys(used).map(M).filter(function(m){return m&&m.missing;});if(miss.length)o.push(['er','素材ファイル','見つからない素材 '+miss.length+'件（'+miss.map(function(m){return m.n;}).join('、')+'）。メディアページで「再リンク」をクリックしてください']);
  if(S.x&&isDvd()){var dr=xRange(),ds=dr[1]-dr[0],qw=seqWH(),da=dvdAspect()==='4:3'?4/3:16/9;
    o.push(dvdBitrate(ds)?['ok','DVD の容量',mmss(ds)+'（片面 1 層 4.7 GB に収まります）']:['er','DVD の容量',mmss(ds)+' は、片面 1 層（4.7 GB）に収まりません。範囲を短くしてください']);
    var bk=burnCheck();if(bk)o.push(bk);
    if(Math.abs(qw[0]/qw[1]-da)>0.01)o.push(['wn','画面の比率','シーケンスは '+qw[0]+'×'+qw[1]+'、DVD は '+dvdAspect()+' です。縦横の比率が違うので、黒い帯が付きます']);
    if(dvdPal())o.push(['wn','方式','PAL は、日本の DVD プレーヤーやテレビでは再生できないことがあります']);}
  else if(S.x&&!S.x.audio){var sw=seqWH(),xw=String(S.x.res).split('×').map(Number),sf=parseFloat(ps().fps),xf=parseFloat(S.x.fps);
    if(xw[0]&&Math.abs(xw[0]/xw[1]-sw[0]/sw[1])>0.01)o.push(['wn','解像度','シーケンスは '+sw[0]+'×'+sw[1]+'、書き出しは '+S.x.res+' です。縦横の比率が違うので、黒い帯が付きます']);
    if(xf&&sf&&Math.abs(xf-sf)>0.01)o.push(['wn','フレームレート','シーケンスは '+ps().fps+' fps、書き出しは '+S.x.fps+' です']);}
  if(S.x){var sr=xRange(),sc=spaceCheck(sr[1]-sr[0]);if(sc)o.push(sc);}
  /* 台本連携：台本で削除された行に紐づいたクリップ（孤立） */
  var cn=counts();if(P.script)o.push(cn.orphan?['wn','台本','台本で削除された行に紐づいたクリップ '+cn.orphan+'件','台本を見る','scrOrphan']:['ok','台本','孤立したクリップはありません']);
  var f=xFmt();o.push(f?['ok','書き出し形式',f[0]+(HOST?'　FFmpeg で書き出します':'　このブラウザで書き出せます')]:['er','書き出し形式','このブラウザは書き出しに対応していません（Chrome・Edge・Safari の新しいバージョンで開いてください）']);
  return o;}
/* 配置したシーケンスの中：見つからない素材と、削除したシーケンス */
function nestMiss(){var by={},g=0,x={};if(!P.seqs)return {gone:0,miss:[]};eachSeq(P).forEach(function(s){by[s.id]=s;});P.clips.concat.apply([],nestOrder(P).map(function(id){return by[id]?by[id].clips:[];})).forEach(function(c){var m=c.m&&M(c.m);if(m&&m.missing)x[m.n]=1;if(m&&m.gone)g++;});
  P.clips.forEach(function(c){var m=c.m&&M(c.m);if(m&&m.gone)g++;});return {gone:g,miss:Object.keys(x)};}
/* 出力形式のタイル：[タイル, 名前, 説明, アイコン] */
var TILES=[['動画ファイル',[
  ['mp4','MP4','YouTube・SNS','<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.2v5.6l4.8-2.8z" fill="currentColor"/>'],
  ['mov','MOV','ほかのソフトで編集','<path d="M3.5 10h17v9.5h-17z"/><path d="M3.5 10 3 6.6l16.4-2.9.6 3.3L3.5 10M7.6 5.8l2.2 3M12.2 5l2.2 3M16.8 4.2l2 2.9"/>'],
  ['avi','AVI','古い機器・ソフト','<rect x="3" y="4.5" width="18" height="15" rx="1"/><path d="M7 4.5v15M17 4.5v15M3 8.3h4M3 12h4M3 15.7h4M17 8.3h4M17 12h4M17 15.7h4M7 12h10"/>'],
  ['webm','WebM','Web サイト','<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17"/>']]],
 ['音声ファイル',[
  ['m4a','M4A','AAC 音声','<path d="M9 17.5V5.5l10-2v12"/><circle cx="6.7" cy="17.5" r="2.3"/><circle cx="16.7" cy="15.5" r="2.3"/>'],
  ['wav','WAV','無圧縮','<path d="M3 10.5v3M6 7.5v9M9 4.5v15M12 8.5v7M15 5.5v13M18 9v6M21 10.8v2.4"/>'],
  ['mp3','MP3','配布・試聴','<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.3"/><rect x="17" y="14" width="4" height="6" rx="1.3"/>'],
  ['weba','WebM','Opus 音声','<path d="M3 10.5v3M6 7.5v9M9 4.5v15M12 8.5v7M15 5.5v13M18 9v6M21 10.8v2.4"/>']]],
 ['ディスク',[
  ['dvd','DVD に書き込み','DVD-Video','<circle cx="11" cy="12" r="8"/><circle cx="11" cy="12" r="2.2"/><path d="M11 6.7a5.3 5.3 0 0 0-5.3 5.3"/><path d="M19.5 13.5v7M16.8 17.9l2.7 2.7 2.7-2.7"/>'],
  ['iso','ISO ファイル','DVD-Video','<path d="M5 3.5h9l5 5v12H5z"/><path d="M14 3.5v5h5"/><circle cx="12" cy="14" r="3.7"/><circle cx="12" cy="14" r=".8"/>']]]];
function tiles(){var have={},on=xTile();supported(VM).concat(supported(AM)).forEach(function(f){have[f[3]]=1;});
  var o=TILES.map(function(g){var L=g[1].filter(function(t){return have[t[0]];});return L.length?'<h4>'+g[0]+'</h4><div class="xt" role="group" aria-label="'+g[0]+'">'+L.map(function(t){
    return '<button'+A('xtile',t[0])+' title="'+t[1]+'　'+t[2]+'" aria-pressed="'+(t[0]===on)+'"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+t[3]+'</svg><b>'+t[1]+'</b><small>'+t[2]+'</small></button>';}).join('')+'</div>':'';}).join('');
  return o||'<div class="t-er" style="padding:14px 16px">対応形式なし</div>';}
/* DVD のチャプター（左のパネル） */
function chapList(){var rg=xRange();return chapters(S.x.chap||CHAPS[0],P.marks||[],rg[0],rg[1]);}
function chapPanel(){var L=chapList(),mk=(S.x.chap||CHAPS[0])===CHAPS[0],t0=xRange()[0];
  return '<div class="pn l" style="width:280px">'+ph('チャプター','<span class="x">'+L.length+'</span>')+'<div class="scroll">'+L.map(function(c,i){
    return '<div class="xch"><button'+A('xseek',(t0+c.t).toFixed(3))+'><span class="t2">'+(i+1)+'</span><span class="n">'+h(c.name)+'</span><span class="t2">'+mmss(c.t)+'</span></button>'+(c.i>=0?ibtn('pen','名前を変更','atlMkRen').replace('data-a="atlMkRen"','data-a="atlMkRen" data-v="'+c.i+'"')+ibtn('trash','マーカーを削除','atlMkDel').replace('data-a="atlMkDel"','data-a="atlMkDel" data-v="'+c.i+'"'):'')+'</div>';}).join('')+
    (mk?'<div style="padding:14px">'+btn('＋ 再生位置に追加','atlMkAdd','','','','width:100%')+'</div>':'')+'</div></div>';}
/** 今の設定から、キューに入れるものを作る。rg：範囲を決めて作るとき（試し書き出し） */
export function newJob(rg0){var f=xFmt(),rg=rg0||xRange();if(!rg0&&S.x.range==='イン点〜アウト点'&&P.pin==null&&P.pout==null){toast('編集ページで I・O キーを押して範囲を決めてください');return null;}if(rg[1]-rg[0]<0.5&&P.clips.length){toast('書き出す範囲が短すぎます');return null;}if(!f){toast('このブラウザでは書き出せません');return null;}if(isDvd()&&!dvdBitrate(rg[1]-rg[0])){toast('DVD（片面 1 層）に収まらない長さです');return null;}if(!P.clips.length){toast('タイムラインにクリップがありません');return null;}
  var x=S.x,b=xBits(),j={id:uid('j'),n:(x.file||'書き出し').replace(/[\\/:*?"<>|]/g,'_')+'.'+f[2],st:'wait',p:0,set:{from:rg[0],to:rg[1],audio:x.audio,res:x.res,fps:num(x.fps)||30,v:b.v,a:b.a,mime:f[1],lufs:lufsOf(x.lufs),tune:HOST&&!isDvd()?jobTune():null},crTxt:x.crTxt?creditTextNow():''};
  if(xTile()==='dvd'&&!burnDrive()){toast('DVD に書き込めるドライブが見つかりません');return null;}
  /* DVD：途中の映像は DVD と同じフレームレートの、高いビットレートで作り、そのあと DVD の形にする */
  if(isDvd()){var w=dvdAspect()==='16:9';j.set.res=w?'1280×720':'960×720';j.set.fps=dvdPal()?25:29.97;j.set.v=16e6;j.set.dvd={label:(x.disc||x.file||'DVD').trim(),wide:w,pal:dvdPal(),chapters:chapList().slice(1).map(function(c){return c.t;}),menu:dvdMenuReq(chapList(),rg[1]-rg[0],w,dvdPal())};
    var bd=burnDrive();if(bd){j.burn=bd.id;j.n=j.set.dvd.label;j.crTxt='';}}
  j.sq=seqId(P);if(seqMulti())j.n=j.burn?j.n:j.n.replace(/(\.[^.]+)$/,'_'+seqName().replace(/[\\/:*?"<>|]/g,'_')+'$1');
  if(!HOST)S.queue.push(j);return j;}

function bb(q){var b=burnBtn(q);return b?btn(b[0],b[1],q.id,'s'):'';}

/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
export function init(){
dvdMenuSource(function(){var r=xRange();return {chaps:chapList(),len:r[1]-r[0],wide:dvdAspect()==='16:9'};});
R.export=function(){
  if(!S.x)S.x=presetX(S.preset);
  /* ファイル名を直していなければ、今のプロジェクト名に合わせる（プロジェクトを開き直したときなど） */
  if(S.x.fileAuto!==false)S.x.file=defFile(presetFile());var x=S.x,f=xFmt(),bits=estBits(),dur=progDur(),rg=xRange(),dvd=isDvd();if(dvd)burnLoad(false);var est=(dvd?(dvdBitrate(rg[1]-rg[0])||0)+DVD_AUDIO:bits.v+bits.a)*(rg[1]-rg[0])/8,burn=xTile()==='dvd',ck=checks(),nw=ck.filter(function(c){return c[0]!=='ok';}).length,
    ext=f?f[2]:'mp4',cds=supported(x.audio?AM:VM).filter(function(z){return f&&z[3]===f[3];}).map(function(z){return z[0];}),raw=f&&(f[1]==='prores'||f[1]==='mjpeg'||f[1]==='pcm');
  var pl=S.queue.filter(function(q){return q.id===S.xplay;})[0];
  var mon=pl?'<video src="'+pl.url+'" controls autoplay style="height:calc(225px + var(--xh,0px)*.5);width:auto;aspect-ratio:16/9;max-width:100%;object-fit:contain;background:#000"></video><button class="b s" style="position:absolute;right:8px;top:8px"'+A('xback')+'>プレビューに戻る</button>'
    :'<canvas data-prog '+canvasAttrs()+' style="height:calc(225px + var(--xh,0px)*.5);width:auto;aspect-ratio:var(--ar,16/9);max-width:100%;object-fit:contain;display:block"></canvas>';
  return (dvd?chapPanel():presetPanel())+
  '<div class="pc">'+ph('プレビュー　シーケンス全体','<span class="x">'+(x.audio?'音声のみ':dvd?'DVD　'+(dvdPal()?'PAL':'NTSC')+'　'+dvdAspect():h(x.res)+'　'+h(x.fps))+'　'+mmss(dur)+'</span>')+
    '<div class="mon" style="height:calc(246px + var(--xh,0px)*.5)">'+mon+'<div style="position:absolute;left:0;right:0;bottom:0;height:7px;background:var(--bg0)"><i data-bar="edit" style="display:block;height:7px;width:'+(dur?S.t.edit/dur*100:0)+'%;background:var(--ac)"></i></div></div>'+
    '<div class="tp" style="border-top:0"><span class="tc" style="width:220px"><span data-time="edit">'+tc(S.t.edit)+'</span> / '+tc(dur)+'</span><span class="mid">'+ibtn('toStart','先頭へ','top')+playBtn(E.playing)+ibtn('nextCut','末尾へ','end')+'</span><span class="end" style="width:220px"></span></div>'+
    '<div class="xb"><div class="xl">'+ph('書き出し前のチェック',nw?'<span style="font-weight:400" class="t-wn">要確認 '+nw+'件</span>':'<span class="t-ok" style="font-weight:400">問題なし</span>')+
    '<div class="scroll xcks">'+ck.map(function(c){return '<div class="xck"><span class="chip '+(c[0]==='ok'?'c-ok':c[0]==='wn'?'c-wn':'c-er')+'" style="text-align:center">'+(c[0]==='ok'?'OK':c[0]==='wn'?'警告':'エラー')+'</span><span>'+h(c[1])+'</span><span class="d">'+h(c[2])+'</span><span style="text-align:right">'+(c[3]?btn(c[3],c[4],'','s'):'')+'</span></div>';}).join('')+'</div>'+
    ph('書き出しキュー',X&&X.run&&!HOST?'<span class="x">書き出し中はこのタブを表示したままにしてください</span>':'')+'<div class="scroll xq">'+(S.queue.length?S.queue.map(function(q){var st,btns;
      if(q.st==='done'){st='<span class="t-ok">'+(q.burned?'書き込み完了　':'完了　')+q.at+'　'+mb(q.size)+trialText(q)+(q.secs!=null?'（'+mmss(q.secs)+'で書き出し）':'')+'</span>';btns=(q.set.dvd?bb(q)+(q.burn?ibt('削除','xdel',q.id,'s'):''):/\.(mp4|m4a|webm|wav|mp3)$/i.test(q.n)?ibt('再生','xview',q.id,'s'):'')+revBtn(q)+(q.trial?ibt('削除','xdel',q.id,'s'):'')+(HOST||q.trial?'':btn('保存','xsave',q.id,'s on'));}
      else if(q.st==='wait'){st='<span class="mu">待機中</span>';btns=ibt('取り消し','xdel',q.id,'s');}
      else if(q.st==='err'){st='<span class="t-er">'+h(q.msg||'失敗しました')+'</span>';btns=bb(q)+ibt('削除','xdel',q.id,'s');}
      else{st='<span class="row" style="gap:8px"><span class="prog" style="width:200px"><i data-q="'+q.id+'" style="width:'+q.p+'%"></i></span><span class="t-ac" style="white-space:nowrap" data-qt="'+q.id+'">'+(q.step?stepText(q):Math.round(q.p)+'%')+(q.st==='pause'?'（一時停止中）':'')+'</span></span>';btns=(HOST?'':ibt(q.st==='pause'?'再開':'一時停止','xpause',q.id,'s'))+(q.step==='close'?'':ibt('中止','xcancel',q.id,'s'));}
      return '<div class="row" data-qrow="'+q.id+'" style="height:43px;gap:12px;padding:0 16px;border-bottom:1px solid var(--dv)"><span style="flex:0 1 190px;min-width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+h(q.n)+'">'+h(q.n)+'</span><span class="grow" style="flex:1 1 130px;line-height:1.4">'+st+'</span><span class="row" style="gap:6px">'+btns+'</span></div>';}).join('')
      :'')+'</div></div><div class="xr">'+ph('出力形式')+'<div class="scroll xts">'+tiles()+'</div></div></div></div>'+
  '<div class="pn r" style="width:'+insWidth()+'px">'+ph(dvd?'DVD の設定':'書き出し設定',dvd?'':'<span class="x">'+h(presetName())+'</span>')+'<div class="scroll" style="padding:4px 14px">'+
    [['コンテスト',contestRow()]].concat(seqMulti()?[['シーケンス',seqBtn('w')]]:[]).concat(burn?[]:[['ファイル名','<span class="row" style="gap:6px"><input class="inp grow" aria-label="ファイル名" data-in="xfile" value="'+h(x.file)+'"><span class="mu">.'+ext+'</span></span>']]).concat([['範囲',sel('範囲',D.opts.range,x.range||'シーケンス全体','width:100%','xrange')]].concat(dvd||!f?[]:[['コーデック',cds.length>1?sel('コーデック',cds.map(codecName),codecName(f[0]),'width:100%','xcodec'):'<span>'+h(codecName(f[0]))+'</span>']]))
     .concat(dvd?(burn?[['ドライブ',burnTargets().length?sel('ドライブ',burnTargets(),burnTarget(),'width:100%','xdst'):'<span class="mu">見つかりません</span>']]:[]).concat([['方式',sel('方式',DVD_STD,DVD_STD[dvdPal()?1:0],'width:100%','xdstd')],['画面の比率',sel('画面の比率',DVD_ASP,DVD_ASP[dvdAspect()==='4:3'?1:0],'width:100%','xasp')],['チャプター',sel('チャプター',CHAPS,x.chap||CHAPS[0],'width:100%','xchap')],['ディスク名','<input class="inp" style="width:100%" aria-label="ディスク名" data-in="xdisc" value="'+h(x.disc!=null?x.disc:x.file)+'">'],['メニュー',dvdMenuRow()]]):x.audio?(raw?[]:[['音声',sel('音声',D.opts.au,x.au,'width:100%','xau')]]):[['解像度',sel('解像度',D.opts.res,x.res,'width:100%','xres')],['フレームレート',sel('フレームレート',D.opts.fps,x.fps,'width:100%','xfps')]].concat(raw?[]:[['ビットレート',sel('ビットレート',D.opts.br,x.br,'width:100%','xbr')],['音声',sel('音声',D.opts.au,x.au,'width:100%','xau')]]))
     .concat([['ラウドネス',sel('ラウドネス',['そのまま'].concat(LUFS_TARGETS.map(function(t){return t[1];})),x.lufs||'そのまま','width:100%','xlufs')]])
     .concat(creditCount()&&!burn?[['クレジット','<label class="ck"><input type="checkbox" data-in="xcrtxt"'+(x.crTxt?' checked':'')+'> 文も保存する</label>']]:[])
     .map(function(r){return '<div style="display:grid;grid-template-columns:100px 1fr;align-items:center;height:40px"><span class="t2">'+r[0]+'</span>'+r[1]+'</div>';}).join('')+
    (dvd||!f?'':tuneBtn()+manyBtns())+'<div class="box" style="margin-top:12px;padding:14px;border:1px solid var(--dv);line-height:1.9">推定サイズ　'+(noEst()?'映像の内容で変わります':'約 '+mb(est||0))+(HOST?'<br>':'<br>書き出しにかかる時間　約 '+mmss(rg[1]-rg[0])+'（実際の長さと同じ）<br>')+'</div></div>'+
    '<div class="row" style="gap:8px;padding:12px 16px;border-top:1px solid var(--dv)">'+btn('キューに追加','qadd','','sec','','flex:1;height:36px')+btn(burn?'書き込み':'書き出し','xrun','','pri','','flex:1;height:36px')+'</div></div>';
};
}
