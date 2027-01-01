// @ts-nocheck
import { flushScroll, keepScroll } from '../core/keepScroll';
import { easeRefresh } from './easePop';
import { onPage as tipPage } from './tips';
import { PHONE, phoneHead, phoneLayout } from './phone';
import { SITE } from '../core/site';
import { applyProjectSettings } from './projectSettings';
import { syncNativeMenu } from './menus';
// 画面本体（ブラウザ版から機械的に分けたもの）。型は少しずつ付けていく（docs/tauri-plan.md の M2）
import { D } from './data';
import { M, P } from './project';
import { S, persist } from './state';
import { A, h } from './util';
import { HOST, projName } from './desktop';
import { unsavedMark } from './store';
import { E, redrawProg } from './engine';
import { srcEl, stopAll } from './source';
import { X } from './exporter';
import { R } from './pages/media';
import { tlAfter } from './pages/edit';
import { closeMenu } from './menus';
import { cloudBadge } from './onedrive';
import { coHead } from './collab';
import { modelEditDraw } from './modelEdit';
import { xfBadge } from './transfers';

/* ================================================================
   全体の描画
   ================================================================ */
/* Web 版の Yahibo Studio（ホームのアイコンの行き先。docs/web-suite-plan.md）。Yahibo Studio のサイトの /editor/ では、同じサイトの /app/ */
export var PORTAL_URL=/\/editor\/(index\.html)?$/.test(location.pathname)?new URL('../app/',location.href).href:SITE+'/app/';
export var lastPage;
export function head(){var m=D.meta[S.page],top=document.getElementById('top');
  /* デスクトップ版は、この帯がタイトルバーを兼ねる（titlebar.js：ウインドウの移動・最小化・最大化・閉じる） */
  /* ブラウザ版：アプリ名とメニューバーを 1 本の帯にまとめる（メニューバー #mb をこの帯の中へ移す。描き直す前にいったん外す） */
  var mb=document.getElementById('mb');if(mb&&mb.parentNode===top)top.removeChild(mb);
  /* スマホ：上の帯を作り直す（phone.ts）。メニューバーは ☰ の中に出すので、帯の中に入れて隠す */
  if(PHONE){top.innerHTML=phoneHead({portal:PORTAL_URL,unsaved:unsavedMark(),name:projName()||(P.sample?D.title:'新規プロジェクト'),saved:S.savedAt?'自動保存済み '+S.savedAt:'このブラウザに自動保存',badge:xfBadge()+cloudBadge()+coHead(),bare:m.bare});if(mb)top.appendChild(mb);return;}
  top.innerHTML=(HOST?'<button class="pthome"'+A('openPortal')+' title="Yahibo Studio" aria-label="Yahibo Studio">':'<a class="pthome" href="'+PORTAL_URL+'" title="Yahibo Studio" aria-label="Yahibo Studio">')+'<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 9l7-6 7 6v8H12v-5H8v5H3z"/></svg>'+(HOST?'</button>':'</a>')+'<span class="logo">Matsuko Editor</span><span class="grow"></span>'+(m.bare?'':'<button class="pjn"'+A('projRename')+'><span data-unsaved>'+unsavedMark()+'</span>'+h(projName()||(P.sample?D.title:'新規プロジェクト'))+'</button>')+'<span class="grow"></span>'+
    (m.bare?'':(P.sample?'<span class="mu">'+m.role+'</span>':'')+xfBadge()+cloudBadge()+coHead()+(S.pkgRo?'<span class="t-wn" title="'+h((S.pkgRo.user||'')+(S.pkgRo.host?'（'+S.pkgRo.host+'）':'')+' が編集中')+'">読み取り専用</span>':'')+''+
    (m.people&&P.sample?'<span class="av" aria-label="作業中のメンバー">'+D.people.map(function(p){return '<span style="background:'+p[1]+';color:'+p[2]+'">'+p[0]+'</span>';}).join('')+'</span>':''));
  /* テーマ「レトロ」：Windows のようにタイトルバーとメニューバーを分ける（メニューバーを帯のすぐ下に置く） */
  if(mb){mb.querySelectorAll('.pthome,.logo').forEach(function(x){x.remove();});
    /* テーマ「レトロ」：ホームのボタンを、メニューの項目と同じ大きさでメニューバーの先頭に置く（タイトルバーには MatsukoEditor.exe だけを表示：styles.css） */
    if(document.documentElement.dataset.skin==='win95'){top.parentNode.insertBefore(mb,top.nextSibling);var hm=top.querySelector('.pthome');if(hm)mb.insertBefore(hm,mb.firstChild);}
    else top.insertBefore(mb,top.querySelector('.logo').nextSibling);}
  if(HOST&&window.MTB){top.hidden=false;window.MTB.init(top);}}
/* ページの切り替え：選んでいるページの下地（テーマ「ガラス」で表示）を、前のページの位置から滑らせる。
   下地は描き直しても作り直さない（作り直すと、描き直すたびに動いてしまう） */
var navLast=null;
var navKey='';
export function nav(){var el=document.getElementById('pages');
  var ind=el.querySelector(':scope>.pgind'),fresh=!ind;
  /* ページも項目も前と同じなら、何もしない（描き直すたびにボタンを作り直して位置を測ると、画面全体の配置を計算し直すため重い） */
  var key=S.page+'|'+D.pages.map(function(p){return p[1];}).join(',');if(!fresh&&navKey===key&&ind.nextSibling)return;navKey=key;
  if(fresh){el.innerHTML='';ind=document.createElement('span');ind.className='pgind';ind.setAttribute('aria-hidden','true');ind.style.transition='none';el.appendChild(ind);}
  /* ボタンだけを入れ替える（下地は外さない。外すと動きが止まる） */
  while(ind.nextSibling)el.removeChild(ind.nextSibling);
  ind.insertAdjacentHTML('afterend',D.pages.map(function(p){return '<button'+A('go',p[0])+(S.page===p[0]?' aria-current="page"':'')+'>'+p[1]+'</button>';}).join(''));
  var cur=el.querySelector('[aria-current=page]');if(!cur)return;
  var to={x:cur.offsetLeft,w:cur.offsetWidth};if(!to.w)return;
  if(!navLast||navLast.x!==to.x||navLast.w!==to.w){ind.style.transform='translateX('+to.x+'px)';ind.style.width=to.w+'px';}
  if(fresh){getComputedStyle(ind).transform;ind.style.transition='';}
  navLast=to;}
function navFit(){var el=document.getElementById('pages'),ind=el&&el.querySelector('.pgind'),cur=el&&el.querySelector('[aria-current=page]');if(ind&&cur){ind.style.transition='none';ind.style.transform='translateX('+cur.offsetLeft+'px)';ind.style.width=cur.offsetWidth+'px';navLast={x:cur.offsetLeft,w:cur.offsetWidth};void ind.offsetWidth;ind.style.transition='';}}
addEventListener('resize',navFit);
/* 文字（フォント）が読み込まれて幅が変わったら、下線の位置を合わせ直す */
if(document.fonts&&document.fonts.addEventListener)document.fonts.addEventListener('loadingdone',navFit);
/* 描き直したあとに入力の位置を戻すため、同じ欄（種類・クリップ・値の鍵が同じもの）を探す。
   種類だけで探すと、上のほうの別の欄に移ってしまい、欄が先頭までスクロールしてしまう */
function sameIn(pg,f){var d=f.dataset;return [].filter.call(pg.querySelectorAll('[data-in="'+CSS.escape(d.in)+'"]'),function(e){var q=e.dataset;return q.cid===d.cid&&q.k===d.k&&q.key===d.key;});}
export function draw(){applyProjectSettings();if(S.page!=='fx'&&E)E.noFx=null;var pg=document.getElementById('page'),f=document.activeElement,fk=f&&f.dataset&&f.dataset.in,sw=f&&f.dataset&&f.dataset.sw,fi=fk?sameIn(pg,f).indexOf(f):-1,pos=f&&f.selectionStart;
  pg.innerHTML=R[S.page]();phoneLayout();head();nav();flushScroll();lastPage=S.page;
  if(fk){var n=sameIn(pg,f)[Math.max(0,fi)];if(n){n.focus({preventScroll:true});try{n.setSelectionRange(pos,pos);}catch(e){}}}
  if(sw){var sn=pg.querySelector('[data-sw="'+CSS.escape(sw)+'"]');if(sn){sn.focus({preventScroll:true});if(pos!=null)try{sn.setSelectionRange(pos,pos);}catch(e){}}}
  var box=pg.querySelector('[data-srcbox]');if(box){var m=M(S.src);var el=m&&srcEl(m);if(el)box.appendChild(el);}
  if(S.page==='edit'||(S.page==='fx'||S.page==='audio')&&document.querySelector('[data-tlwrap]'))tlAfter();
  if(X&&X.run&&X.cv)[].forEach.call(pg.querySelectorAll('canvas[data-prog]'),function(c){c.getContext('2d').drawImage(X.cv,0,0,c.width,c.height);});else redrawProg();
  document.title='Matsuko Editor — '+D.pages.filter(function(p){return p[0]===S.page;})[0][1];syncNativeMenu();easeRefresh();modelEditDraw();}
export function go(p){if(!R[p])return;S.mde=null;tipPage(p);stopAll(true);closeMenu();if(S.pvMax&&p!==S.page){S.pvMax=false;var pg=document.getElementById('page');if(pg)pg.classList.remove('pvmaxp');}S.page=p;persist();
  /* 対応する環境では、前の画面から新しい画面へ重ねて切り替える（ちらつかないように） */
  var vt=document.startViewTransition&&!PHONE&&p!==lastPage&&!matchMedia('(prefers-reduced-motion: reduce)').matches;if(vt){try{document.startViewTransition(function(){draw();});return;}catch(e){}}draw();}

/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
export function init(){
lastPage=null;
/* スクロールの位置：ページと、その欄のタブが同じ間だけ保つ。タイムラインなど、自分で位置を管理しているものは除く */
keepScroll({skip:'[data-body],[data-atlhs],.atl-hs,#phtb,.prl-tb',screen:function(e){var p=e.closest('.pn'),l=p&&p.classList.contains('l'),r=p&&p.classList.contains('r');
  return S.page+'|'+(l?[S.etab,S.ctab,S.audLt]:r?[S.insTab,S.audRt]:S.page==='script'?[S.swTab]:[]).join();}});
}
/* ダイアログが開いたときだけ、中身を浮かび上がらせる（中を描き直しても、くり返さない） */
(function(){var d=document.getElementById('dlg');if(!d||!window.MutationObserver)return;var was=d.hidden;new MutationObserver(function(){if(was&&!d.hidden){d.classList.add('mkin');clearTimeout(d.__mk);d.__mk=setTimeout(function(){d.classList.remove('mkin');},400);}was=d.hidden;}).observe(d,{attributes:true,attributeFilter:['hidden']});})();
