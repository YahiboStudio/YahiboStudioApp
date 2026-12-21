// @ts-nocheck
// 画面本体（ブラウザ版から機械的に分けたもの）。型は少しずつ付けていく（docs/tauri-plan.md の M2）
import { tipsOn } from './tips';
import { HOST } from './desktop';
import { allFonts, defFont, isFav, isHidden } from './fontPrefs';
import { canQueryLocalFonts, systemFontsState } from './titleStyles';
import { aiPrefs } from './aiParts';
import { aiHost } from './webAi';
import { S } from './state';
import { A, btn, h } from './util';
import { closeMenu, toast } from './menus';
import { KB, KEYMAP, MOUSE, SCOPE, keyLabel, saveKeys } from './keys';
import { devNav, devTab, langRow, loadDevPref } from './prefsDev';
import { odOn, gdOn, odPrefs } from './onedrive';

/* ---------- 環境設定（ファイル → 環境設定） ---------- */
export var PREF;
export function savePref(){try{localStorage.setItem('matsuko.pref',JSON.stringify(PREF));}catch(e){}}
export function openPrefs(tab){closeMenu();S.ptab=tab||S.ptab||'general';S.capture=null;renderPrefs();}
/* テーマ（見た目の種類）：小さな画面の見本つきで選ぶ。色は styles.css の data-skin と同じ */
var SKINS=[['default','標準',{dark:['#1c1c1c','#232323','#0d0d0d','#5a5a5a','#ebebeb','#4f4f4f',0],light:['#f5f5f5','#eeeeee','#9dc5cc','#9dc5cc','#2c2c2c','#595959',0]}],
  ['adobe','モダン',{dark:['#222222','#2c2c2c','#1b1b1b','#393939','#dbdbdb','#4069fd',10],light:['#ffffff','#e9e9e9','#f8f8f8','#dadada','#292929','#3b63fb',10]}],
  ['win95','レトロ',{dark:['#c0c0c0','#c0c0c0','#808080','#808080','#000000','#000080',0,1],light:['#c0c0c0','#c0c0c0','#808080','#808080','#000000','#000080',0,1]}],
  ['mac','ガラス',{dark:['rgba(36,38,48,.6)','rgba(60,62,76,.55)','linear-gradient(160deg,#20242c,#262229 55%,#28241f)','rgba(255,255,255,.2)','#ebebeb','#0a84ff',10,0,1],light:['rgba(255,255,255,.55)','rgba(255,255,255,.45)','linear-gradient(160deg,#e6ecf5,#efeaf3 55%,#f3ece6)','rgba(255,255,255,.8)','#2c2c2c','#007aff',10,0,1]}],
  ['hc','ハイコントラスト',{dark:['#000000','#000000','#ffffff','#ffffff','#ffffff','#ffff00',0],light:['#000000','#000000','#ffffff','#ffffff','#ffffff','#ffff00',0]}]];
function skinMock(c){var bg1=c[0],bg2=c[1],ln=c[2],bd=c[3],tx=c[4],ac=c[5],r=c[6]+'px',w95=c[7],gl=c[8];
  var top=w95?'background:linear-gradient(90deg,#000080,#1084d0);color:#fff':'background:'+bg1+';color:'+tx;
  var bt=w95?'background:#c0c0c0;border:1px solid;border-color:#fff #000 #000 #fff;box-shadow:inset -1px -1px #808080':'background:'+bg2+';border:1px solid '+bd+';border-radius:'+r;
  return '<span class="skm'+(gl?' gl':'')+'" style="background:'+ln+'"><span class="skt" style="'+top+'">Matsuko Editor</span><span class="skb">'+
    '<span class="sks" style="background:'+bg2+'"><i style="background:'+tx+'"></i><i style="background:'+tx+'"></i><i style="background:'+tx+'"></i></span>'+
    '<span class="skr" style="background:'+bg1+'"><span class="skbt" style="'+bt+'"></span><span class="skbt pri" style="background:'+ac+';border-radius:'+r+'"></span>'+
    '<span class="skl" style="background:'+bg2+'"><span style="background:'+ac+';border-radius:'+r+'"></span></span></span></span></span>';}
function skinCards(){var th=document.documentElement.dataset.theme==='light'?'light':'dark';
  return '<span class="skg">'+SKINS.map(function(x){return '<button class="skc sk-'+x[0]+' '+(S.skin===x[0]?' on':'')+'" aria-pressed="'+(S.skin===x[0])+'"'+A('pSkin',x[0])+'>'+skinMock(x[2][th])+'<span class="skn">'+x[1]+'</span></button>';}).join('')+'</span>';}
/* 環境設定の左の項目のアイコン */
var PNAV_IC={fonts:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 16L8 4l5 12M4.8 11.8h6.4M13.5 16v-5.2a2.5 2.5 0 0 1 5 0V16M13.5 13.2h5"/></svg>',general:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h2.6M9.4 5H17M3 10h8.6M15.4 10H17M3 15h3.6M10.4 15H17"/><circle cx="7.5" cy="5" r="1.9"/><circle cx="13.5" cy="10" r="1.9"/><circle cx="8.5" cy="15" r="1.9"/></svg>',timeline:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h9M3 10h14M3 14h7"/><path d="M14 3v14"/></svg>',audio:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8v4h3l4 3.5v-11L6 8z"/><path d="M13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a6.3 6.3 0 0 1 0 9"/></svg>',video:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="11" height="10" rx="1.5"/><path d="M13.5 9l4-2.5v7l-4-2.5"/></svg>',plugins:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3v3.5M13 3v3.5M5 6.5h10v3a5 5 0 0 1-10 0z"/><path d="M10 14.5V17"/></svg>',cache:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="10" cy="5" rx="6" ry="2.3"/><path d="M4 5v10c0 1.3 2.7 2.3 6 2.3s6-1 6-2.3V5M4 10c0 1.3 2.7 2.3 6 2.3s6-1 6-2.3"/></svg>',cloud:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15.5h8a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 5.2 7.2 4 4 0 0 0 6 15.5z"/></svg>',keys:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="15" height="10" rx="1.5"/><path d="M5.5 8h1M9.5 8h1M13.5 8h1M6 12h8"/></svg>',ai:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6z"/><path d="M15.5 13.5l.6 1.5 1.4.5-1.4.5-.6 1.5-.6-1.5-1.4-.5 1.4-.5z"/></svg>'};
var FQ={q:'',sample:''};
export function setFontQ(k,v){FQ[k]=v;}
var STAR='<svg viewBox="0 0 20 20" width="15" height="15" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.8l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7z"/></svg>';
var EYE='<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z"/><circle cx="10" cy="10" r="2.3"/></svg>';
var EYEX='<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l14 14M8.3 5c.5-.1 1.1-.2 1.7-.2 5 0 8 5.2 8 5.2s-.8 1.5-2.4 2.9M5.4 6.4C3.2 7.9 2 10 2 10s3 5.5 8 5.5c1.3 0 2.5-.3 3.5-.9"/></svg>';
function fontsTab(){
  var L=allFonts(),q=FQ.q.trim().toLowerCase(),smp=FQ.sample||'あいうえお 永 Abc 123',df=defFont();
  var opts='<option value="">'+h(L[0].name)+'</option>'+L.filter(function(f){return f.id!==L[0].id;}).map(function(f){return '<option value="'+h(f.id)+'"'+(df===f.id?' selected':'')+'>'+h(f.name)+'</option>';}).join('');
  var row=function(f){var fv=isFav(f.id),hd=isHidden(f.id);
    return '<div class="fprow'+(hd?' hid':'')+'" data-fn="'+h(f.name.toLowerCase())+'"><button class="b s ico fpst'+(fv?' fav':'')+'" aria-pressed="'+fv+'" aria-label="'+(fv?'お気に入りから削除':'お気に入りに追加')+'" title="'+(fv?'お気に入りから削除':'お気に入りに追加')+'"'+A('fontFav',f.id)+'>'+STAR+'</button>'+
      '<div class="fpb"><div class="fps" style="font:'+h(f.css)+'">'+h(smp)+'</div><div class="mu">'+h(f.name)+'</div></div>'+
      '<button class="b s ico" aria-pressed="'+hd+'" aria-label="'+(hd?'表示':'非表示')+'" title="'+(hd?'表示':'非表示')+'"'+A('fontHide',f.id)+'>'+(hd?EYEX:EYE)+'</button></div>';};
  var grp=function(g,label){var M=L.filter(function(f){return (g.indexOf('app:')===0?f.group==='app'&&f.cat===g.slice(4):f.group===g)&&(!q||f.name.toLowerCase().indexOf(q)>=0);});return M.length?'<div class="pgrp">'+label+'（'+M.length+'）</div>'+M.map(row).join(''):'';};
  var sysNote=!HOST&&systemFontsState()==='none'&&canQueryLocalFonts()?'<div class="row" style="margin:8px 0">'+btn('PC のフォントを読み込む','fontSysLoad','','s')+'</div>':'';
  return '<div class="row" style="gap:12px;align-items:center;margin:10px 0 12px"><h3 style="margin:0">フォント</h3>'+btn('Media Browser からフォントを追加','mbFonts','','s')+'</div>'+prefRow('新しいテロップのフォント','<select class="inp" data-in="pFontDef" aria-label="新しいテロップのフォント">'+opts+'</select>')+
    '<div class="row" style="gap:8px;margin:12px 0"><input class="inp grow" type="search" data-in="pFontQ" placeholder="フォントを検索" aria-label="フォントを検索" value="'+h(FQ.q)+'"><input class="inp grow" data-in="pFontSample" placeholder="見本の文" aria-label="見本の文" value="'+h(FQ.sample)+'"></div>'+
    '<div class="mu" style="margin-bottom:6px">星をクリックするとお気に入りになり、テロップのフォントの選ぶ欄の一番上に表示されます。</div>'+
    ['ゴシック','明朝','丸ゴシック','デザイン','手書き風'].map(function(c){return grp('app:'+c,c);}).join('')+grp('add','追加したフォント')+grp('sys','PC のフォント')+sysNote;}
export function prefRow(label,ctl){return '<div class="prow"><div><div>'+label+'</div></div><div>'+ctl+'</div></div>';}
export function renderPrefs(){var d=document.getElementById('dlg'),t=S.ptab,body='';
  var dv=devTab(t);
  if(dv!=null)body=dv;
  else if(t==='fonts')body=fontsTab();
  else if(t==='general')body='<h3>一般</h3>'+langRow()+
    '<div class="prow skrow"><div><div>テーマ</div></div><div>'+skinCards()+'</div></div>'+
    prefRow('カラーモード','<span class="seg">'+[['light','ライト'],['dark','ダーク'],['system','システムに合わせる']].map(function(x){return btn(x[1],'pTheme',x[0],'s'+(S.theme===x[0]?' on':''));}).join('')+'</span>')+
    prefRow('表示サイズ','<span class="seg">'+[[0.9,'大'],[0.75,'デフォルト'],[0.65,'小']].map(function(x){return btn(x[1],'pUi',x[0],'s'+(PREF.ui===x[0]?' on':''));}).join('')+'</span>')+
    prefRow('アクセントカラー','<span class="row" style="gap:8px">'+[['blue','黒','#000000'],['green','青','#000fe6'],['orange','赤','#fa0000'],['purple','紫','#b200d6']].map(function(x){return '<button class="sw'+(S.accent===x[0]?' on':'')+'" aria-label="'+x[1]+'" aria-pressed="'+(S.accent===x[0])+'" title="'+x[1]+'"'+A('pAcc',x[0])+' style="background:'+x[2]+'"></button>';}).join('')+accCustom(S.accent==='custom')+'</span>')+
    prefRow('ヒント','<div class="row" style="gap:12px;flex-wrap:wrap"><label class="row" style="gap:6px"><input type="checkbox" data-in="pTips"'+(tipsOn()?' checked':'')+'>ヒントを表示する</label>'+btn('位置を元に戻す','tipReset')+'</div>')+
    (window.MatsukoHost&&window.MatsukoHost.desktop?prefRow('更新','<span class="row" style="gap:10px"><label class="row" style="gap:6px"><input type="checkbox" data-in="pAutoUpd"'+(PREF.autoUpdate?' checked':'')+'>起動したときに確認する</label>'+btn('今すぐ確認','updCheck','','s')+'</span>'):'');
  else if(t==='timeline')body='<h3>タイムライン</h3>'+
    prefRow('スナップ','<label class="row" style="gap:6px"><input type="checkbox" data-in="pSnap"'+(PREF.snap?' checked':'')+'>起動時にオンにする</label>')+
    prefRow('再生中の表示','<label class="row" style="gap:6px"><input type="checkbox" data-in="pFollow"'+(PREF.follow?' checked':'')+'>再生ヘッドに合わせてスクロール</label>');
  else if(t==='cloud')body=odPrefs(prefRow);
  else if(t==='ai')body='<h3>AI 機能</h3>'+aiPrefs();
  else{var groups=[];KB.forEach(function(k){if(groups.indexOf(k[1])<0)groups.push(k[1]);});
    body='<h3>ショートカット</h3>'+
    groups.map(function(g){return '<div class="pgrp">'+g+'</div>'+KB.filter(function(k){return k[1]===g;}).map(function(k){var cap=S.capture===k[0],keys=KEYMAP[k[0]],custom=JSON.stringify(keys)!==JSON.stringify(k[3]);
      return '<div class="krow'+(cap?' cap':'')+'" data-krow="'+k[0]+'"><span>'+h(k[2])+'</span><span class="row" style="gap:4px;flex-wrap:wrap">'+(cap?'<span class="t-ac">キーを押してください…</span>':keys.length?keys.map(function(c){return '<kbd>'+h(keyLabel(c))+'</kbd>';}).join(''):'<span class="mu">なし</span>')+'</span>'+
        '<span class="row" style="gap:4px;justify-content:flex-end">'+(cap?btn('取り消し','kCancel','','s'):btn('変更','kSet',k[0],'s'))+(custom&&!cap?btn('戻す','kReset',k[0],'s'):'')+'</span></div>';}).join('');}).join('')+
    '<div class="pgrp">マウス操作（変更できません）</div>'+MOUSE.map(function(m){return '<div class="krow"><span>'+h(m[1])+'</span><span><kbd>'+h(m[0])+'</kbd></span><span></span></div>';}).join('')+
    '<div class="row" style="justify-content:flex-end;margin-top:12px">'+btn('すべて初期設定に戻す','kResetAll','','s')+'</div>';}
  d.innerHTML='<div class="dlg prefs" role="dialog" aria-modal="true" aria-labelledby="dlgT"><div class="ph2"><h2 id="dlgT">環境設定</h2>'+btn('閉じる','dlgNo','','s')+'</div><div class="pbody"><nav class="pnav" aria-label="設定の分類">'+
    [['general','一般'],['timeline','タイムライン']].concat(devNav(),odOn()||gdOn()?[['cloud','クラウド']]:[],[['fonts','フォント'],['keys','ショートカット']],aiHost()?[['ai','AI 機能']]:[]).filter(function(x,i,L){return L.findIndex(function(y){return y[0]===x[0];})===i;}).map(function(x){return '<button'+(t===x[0]?' aria-current="true"':'')+A('ptab',x[0])+'>'+(PNAV_IC[x[0]]||'')+'<span>'+x[1]+'</span></button>';}).join('')+'</nav><div class="pcont">'+body+'</div></div></div>';
  d.hidden=false;var sc=d.querySelector('.pcont');if(sc&&renderPrefs.st&&renderPrefs.tab===t)sc.scrollTop=renderPrefs.st;renderPrefs.tab=t;
  if(sc)sc.addEventListener('scroll',function(){renderPrefs.st=sc.scrollTop;});
  var fr=S.kFocus&&d.querySelector('[data-krow="'+S.kFocus+'"]');if(fr)fr.scrollIntoView({block:'nearest'});}
export function assignKey(id,c){var au=function(k){return SCOPE[k[1]]||'';},me=KB.filter(function(k){return k[0]===id;})[0];KB.forEach(function(k){if(k[0]!==id&&(!me||au(k)===au(me))){var i=KEYMAP[k[0]].indexOf(c);if(i>=0){KEYMAP[k[0]].splice(i,1);toast('「'+keyLabel(c)+'」を「'+k[2]+'」から削除しました');}}});KEYMAP[id]=[c];saveKeys();}

/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
export function init(){
PREF={snap:true,follow:true,ui:0.75,uiv:2,autoUpdate:true};loadDevPref(null);
try{var pf=JSON.parse(localStorage.getItem('matsuko.pref')||'{}');loadDevPref(pf);if(typeof pf.snap==='boolean')PREF.snap=pf.snap;if(typeof pf.follow==='boolean')PREF.follow=pf.follow;if(typeof pf.autoUpdate==='boolean')PREF.autoUpdate=pf.autoUpdate;if(pf.uiv===2){if([0.65,0.75,0.9].indexOf(pf.ui)>=0)PREF.ui=pf.ui;else if(pf.ui===1)PREF.ui=0.9; /* 前の「大」（100%） */}
  /* 前の倍率（大 125%・デフォルト 100%・小 85% など）は、同じ名前の新しい倍率にする */
  else if(typeof pf.ui==='number')PREF.ui=pf.ui>=1.2?0.9:pf.ui>=0.95?0.75:0.65;}catch(e){}
S.snap=PREF.snap;
}
/* アクセントカラー「カスタムカラー」：虹色の丸を押すと、色を選ぶ欄が開く（選んだ色は maccentc に保存） */
export function accCustom(on){var c='';try{c=localStorage.getItem('maccentc')||'';}catch(e){}if(!/^#[0-9a-f]{6}$/i.test(c))c='#7bb1ba';
  return '<label class="sw acc-c'+(on?' on':'')+'" title="カスタムカラー" aria-label="カスタムカラー" style="background:'+(on?c:'var(--bg3)')+'">'+(on?'':'<span class="acc-plus" aria-hidden="true">+</span>')+'<input type="color" class="acc-pick" value="'+c+'"></label>';}
(window as any).__accDone=function(){renderPrefs();};
