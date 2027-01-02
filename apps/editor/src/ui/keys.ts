// @ts-nocheck
import { frameSec } from './projectSettings';
// 画面本体（ブラウザ版から機械的に分けたもの）。型は少しずつ付けていく（docs/tauri-plan.md の M2）
import { S } from './state';
import { redo, undo } from './store';
import { openPicker } from './importWeb';
import { E, heads, progStop, setProg } from './engine';
import { nudge, primary } from './editOps';
import { draw, go } from './render';
import { openPrefs } from './prefs';
import { ACT, jump } from './actions';
import { P } from './project';
import { toast } from './menus';
import { mediaList } from './pages/media';
import { T } from './project';
import { curProp, fxClip } from './pages/fx';
import { linksOfRow } from './scriptLink';
import { markTarget } from './pointer';
import { atlReveal } from './audioTl';
import { key3 } from './view3';
import { fxNew } from './fxTl';

/* ---------- キーボードショートカット（ファイル → 環境設定 で変えられる） ----------
   [動作の id, 分類, 名前, 初期のキー]。キーは「Ctrl+Shift+Z」のように書く（Ctrl は Mac の ⌘ も含む） */
export var KB;
/* 変えられないマウス操作（一覧に参考として出す） */
export var MOUSE;
export var IS_MAC;
export var KEYMAP;
export function loadKeys(){KEYMAP={};KB.forEach(function(k){KEYMAP[k[0]]=k[3].slice();});try{var o=JSON.parse(localStorage.getItem('matsuko.keys')||'{}');Object.keys(o).forEach(function(id){if(KEYMAP[id]&&Array.isArray(o[id]))KEYMAP[id]=o[id];});}catch(e){}}
export function saveKeys(){var o={};KB.forEach(function(k){if(JSON.stringify(KEYMAP[k[0]])!==JSON.stringify(k[3]))o[k[0]]=KEYMAP[k[0]];});try{localStorage.setItem('matsuko.keys',JSON.stringify(o));}catch(e){}}
/* 押されたキーを「Ctrl+Shift+Z」の形にする。記号のキーは Shift を付けない（キーボードの配列で変わるため） */
export function comboOf(e){var k=e.key;if(!k||['Control','Shift','Alt','Meta','Dead','Process','Unidentified'].indexOf(k)>=0)return null;if(k===' ')k='Space';else if(e.altKey&&e.code&&/^(Key[A-Z]|Digit[0-9])$/.test(e.code))k=e.code.slice(-1);else if(k.length===1)k=k.toUpperCase();
  var sym=k.length===1&&!/[A-Z0-9]/.test(k),p=[];if(e.ctrlKey||e.metaKey)p.push('Ctrl');if(e.altKey)p.push('Alt');if(e.shiftKey&&!sym)p.push('Shift');p.push(k);return p.join('+');}
export function keyLabel(c){if(!c)return '';return c.split('+').map(function(x){return {Ctrl:IS_MAC?'⌘':'Ctrl',Alt:IS_MAC?'⌥':'Alt',Shift:IS_MAC?'⇧':'Shift',ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',Space:'Space',Escape:'Esc'}[x]||x;}).join(IS_MAC?'':'+');}
/* 以前のオーディオページだけのキーの id は、共通のキーに統一した（メニューの表示用に読み替える） */
var A2C={aTrPrev:'trPrev',aTrNext:'trNext',aMute:'trMute',aSolo:'trSolo',aLock:'trLock',aSelAll:'selAll',aDel:'delSel',aRdel:'rdel',aCut:'cut2',aCopy:'copy',aPaste:'paste',aSplitHead:'split',aZin:'zin',aZout:'zout',aZfit:'zfit',aTSel:'tSel',aTSplit:'tSplit'};
export function keyOf(id){if(!KEYMAP[id]&&A2C[id])id=A2C[id];return KEYMAP[id]&&KEYMAP[id][0]?keyLabel(KEYMAP[id][0]):'';}
/* ページだけで効く分類（同じキーをほかのページの動作に使える）。オーディオは audioActionFor で受ける */
export var SCOPE={'メディア':'media','台本':'script','カット':'cut','出力':'export','オーディオ':'audio','エフェクトの行':'fx'};
/* 今のページの分類 → どのページでも効く分類 の順に探す */
export function actionFor(c){var pg=S.page,i;for(i=0;i<KB.length;i++)if(SCOPE[KB[i][1]]===pg&&pg!=='audio'&&(pg!=='fx'||fxNew())&&KEYMAP[KB[i][0]].indexOf(c)>=0)return KB[i][0];for(i=0;i<KB.length;i++)if(!SCOPE[KB[i][1]]&&KEYMAP[KB[i][0]].indexOf(c)>=0)return KB[i][0];return null;}
/** オーディオページのタイムラインのキーの動作（なければ null） */
export function audioActionFor(c){for(var i=0;i<KB.length;i++)if(KB[i][1]==='オーディオ'&&KEYMAP[KB[i][0]].indexOf(c)>=0)return KB[i][0];return null;}
/* 動作を実行する（ページによって意味が変わるものはここで振り分ける） */
export var KEY_GLOBAL;
export function runKey(a,e){var pg=S.page;
  /* オーディオページのキー（audioTlOps.ts が先に受ける。ほかのページでは何もしない） */
  if(/^a[A-Z]/.test(a))return;
  if(KEY_GLOBAL[a]){e.preventDefault();KEY_GLOBAL[a]();return;}
  if(a==='undo'||a==='redo'){e.preventDefault();a==='undo'?undo():redo();return;}
  if(a==='ramPv'){if(pg==='edit'||pg==='fx'){e.preventDefault();ACT.ramPv();}return;}
  if(a==='play'){if(['edit','export','cut','fx','audio'].indexOf(pg)>=0){e.preventDefault();ACT.play();}else if(pg==='media'&&S.media){e.preventDefault();ACT.mKey(S.media);}return;}
  if(pg==='cut'){var cm={pin:'setIn',pout:'setOut',fb:'sfb',ff:'sff',cIns:'cutIns',cOvr:'cutOvr',cDetect:'detect',cDelAll:'delAll'};if(cm[a]){e.preventDefault();ACT[cm[a]]();}
    else if(/^cRate[123]$/.test(a)){e.preventDefault();ACT.rate(['採用','保留','不採用'][+a.slice(-1)-1]);}
    else if(a==='prev'||a==='next'){var Ls=[].map.call(document.querySelectorAll('[data-a="csrc"]'),function(x){return x.dataset.v;}),q=Ls.indexOf(S.src);if(Ls.length){e.preventDefault();ACT.csrc(Ls[Math.max(0,Math.min(Ls.length-1,q<0?0:q+(a==='prev'?-1:1)))]);}}
    else if((a==='delSel'||a==='rdel')&&primary()&&primary().tr==='V1'){e.preventDefault();ACT.rdel();}return;}
  /* エフェクトページ：タイムラインの拡大・縮小・全体表示 */
  if(/^fx(Pos|Scl|Rot|Opa)$/.test(a)){e.preventDefault();ACT[a]();return;}
  var KT={ezEasy:'both',ezIn:'in',ezOut:'out'};if(KT[a]||a==='kfOnly'||a==='gfNext'){if(pg==='fx'){e.preventDefault();KT[a]?ACT.ezEasy(KT[a]):ACT[a]();}return;}
  if(a==='attrPaste'){if(pg==='fx'||pg==='edit'){e.preventDefault();ACT.attrPaste();}return;}
  if(pg==='fx'&&(a==='zin'||a==='zout'||a==='zfit')){e.preventDefault();ACT[a]();return;}
  /* エフェクトページ：キーフレームのコピー・切り取り・貼り付け（キーフレームを選んでいなければ、クリップ） */
  if(pg==='fx'&&(a==='copy'||a==='cut2'||a==='paste')){e.preventDefault();ACT[a]();return;}
  /* エフェクトページのタイムラインでも、編集ページと同じ操作 */
  if(a==='keyList'||a==='help'){e.preventDefault();a==='help'?ACT.help():openPrefs('keys');return;}
  /* メディアページ：↑↓（PageUp・PageDown）で素材を選ぶ、Enter でタイムラインに追加、Delete で削除 */
  if(pg==='media'){var L=mediaList(),i=L.findIndex(function(m){return m.id===S.media;});
    if((a==='prev'||a==='next')&&L.length){e.preventDefault();var n=L[Math.max(0,Math.min(L.length-1,i<0?0:i+(a==='prev'?-1:1)))];S.media=n.id;draw();var r=document.querySelector('.selr[data-a="mrow"]');if(r&&r.scrollIntoView)r.scrollIntoView({block:'nearest'});}
    else if(a==='mAdd'&&S.media){e.preventDefault();ACT.addtl(S.media);}
    else if(a==='mDel'&&S.media){e.preventDefault();ACT.mdel(S.media);}
    else if(a==='mView'){e.preventDefault();ACT.mview(S.mview==='list'?'thumb':'list');}
    else if((a==='mMb'||a==='mFind')&&S.media){e.preventDefault();ACT[a==='mMb'?'mbOpen':'mbFind'](S.media);}
    return;}
  /* 台本ページ：↑↓ で行を選ぶ、Enter で選んだクリップを紐づける、Shift+Enter で紐づいたクリップへ */
  if(pg==='script'){var R=[].map.call(document.querySelectorAll('[data-srow]'),function(x){return x.dataset.srow;}),j=R.indexOf(S.scrRow);
    if((a==='prev'||a==='next')&&R.length){e.preventDefault();S.scrRow=R[Math.max(0,Math.min(R.length-1,j<0?0:j+(a==='prev'?-1:1)))];draw();var el=document.querySelector('[data-srow="'+S.scrRow+'"]');if(el&&el.scrollIntoView)el.scrollIntoView({block:'nearest'});}
    else if(a==='sLink'&&S.scrRow){e.preventDefault();ACT.scrLink(S.scrRow);}
    else if(a==='sGoto'&&S.scrRow){e.preventDefault();var ls=linksOfRow(S.scrRow);if(ls.length)ACT.scrClip(ls[0].clipId);else toast('この行には、クリップが紐づいていません');}
    return;}
  /* 出力ページ */
  if(pg==='export'){var xm={xRun:'xrun',xQueue:'qadd',xCancel:'xcancel'};if(xm[a]){e.preventDefault();ACT[xm[a]]();}return;}
  if(/^v3[A-Z]/.test(a)){if(pg==='edit'||pg==='fx'){e.preventDefault();key3(a);}return;}
  /* エフェクトページ・編集ページ：トラック */
  if((pg==='edit'||pg==='fx')&&TRK[a]){e.preventDefault();TRK[a]();return;}
  /* タイムラインのキーは、編集・エフェクト・オーディオで共通（オーディオだけの動作は audioTlOps.ts が先に受ける） */
  if(pg==='audio'&&!AUDIO_OK[a])return;
  if(pg!=='edit'&&pg!=='fx'&&pg!=='audio')return;e.preventDefault();
  var step={fb:-frameSec(),ff:frameSec(),sb:-1,sf:1};if(a in step){if(E.playing)progStop();setProg(S.t.edit+step[a]);head();return;}
  if(a==='prev'||a==='next'){jump(a==='prev'?-1:1);return;}if(a==='top'||a==='end'){if(E.playing)progStop();ACT[a]();head();return;}
  var tool={tSel:'select',tSplit:'split',tHand:'hand'};if(tool[a]){S.tool=tool[a];draw();return;}
  if(a==='nl'||a==='nr'){nudge(a==='nl'?-frameSec():frameSec());return;}
  if(a==='gin'||a==='gout'){var t=a==='gin'?P.pin:P.pout;if(t==null){toast(a==='gin'?'イン点がありません':'アウト点がありません');return;}if(E.playing)progStop();setProg(t);head();return;}
  if(a==='kfAdd'){if(pg!=='fx')return;var fc=fxClip();if(fc)ACT.kfTog(fc.id+'|'+curProp(fc));return;}
  if(a==='baTog'){if(pg==='fx')ACT.ba(S.ba==='before'?'after':'before');return;}
  if((a==='kfPrev'||a==='kfNext')&&pg!=='fx')return;
  if(a==='insToggle'||a==='tToHead'){ACT[a]();return;}
  if(a==='addTitle'){ACT.addTitle('center');return;}if(ACT[a])ACT[a]();}
/* 編集・エフェクトページのトラック：選んでいるクリップのトラック、なければ対象のトラック（貼り付け先） */
function curTrack(){var c=primary();return T(c?c.tr:S.tgtTrack)||null;}
var TRK={
  trPrev:function(){stepTrack(-1);},trNext:function(){stepTrack(1);},
  trMute:function(){var t=curTrack();if(!t)return toast('トラックを選んでください');if(t.kind==='v'){ACT.thide(t.id);flagToast(t,'hide','非表示');}else{ACT.tmute(t.id);flagToast(t,'mute','ミュート');}},
  trSolo:function(){var t=curTrack();if(!t)return toast('トラックを選んでください');if(t.kind==='v')return toast('ソロは音声のトラックだけです');ACT.tsolo(t.id);flagToast(t,'solo','ソロ');},
  trLock:function(){var t=curTrack();if(!t)return toast('トラックを選んでください');ACT.tlock(t.id);flagToast(t,'lock','ロック');}};
function flagToast(t,k,label){var n=T(t.id);toast(t.id+' の'+label+'を'+(n&&n[k]?'オンにしました':'オフにしました'));}
function stepTrack(d){var L=P.tracks.filter(function(t){return t.kind==='v'||t.kind==='a';}),c=curTrack(),i=c?L.indexOf(c):-1;if(!L.length)return;i=i<0?0:Math.max(0,Math.min(L.length-1,i+d));
  S.sel=[];S.tgtTrack=L[i].id;draw();markTarget();toast(L[i].id+' を選びました');}
/* キーで再生ヘッドを動かしたあと、見える位置まで表示を動かす。
   オーディオページでは heads(true) が「再生中の追従」として扱われるため、専用の処理で動かす */
function head(){if(S.page==='audio'){heads(false);atlReveal(S.t.edit);}else heads(true);}
/* オーディオページでも効く、共通のタイムラインのキー */
var AUDIO_OK={trPrev:1,trNext:1,trMute:1,trSolo:1,trLock:1,fb:1,ff:1,sb:1,sf:1,prev:1,next:1,top:1,end:1,gin:1,gout:1,nl:1,nr:1,dup:1,lnk:1,snapT:1,thUp:1,thDn:1,selFwd:1,selNone:1};

/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
export function init(){
KB=[['play','再生','再生／停止',['Space']],['ramPv','再生','先読みプレビュー（編集・エフェクト）',['Shift+Space']],
  ['fb','再生','1 フレーム戻る',['ArrowLeft']],['ff','再生','1 フレーム進む',['ArrowRight']],['sb','再生','1 秒戻る',['Shift+ArrowLeft']],['sf','再生','1 秒進む',['Shift+ArrowRight']],
  ['prev','再生','前の編集点へ（メディア：前の素材）',['ArrowUp','PageUp']],['next','再生','次の編集点へ（メディア：次の素材）',['ArrowDown','PageDown']],['top','再生','先頭へ',['Home']],['end','再生','最後へ',['End']],
  ['pin','再生','イン点（編集：書き出し範囲／カット：ソース）',['I']],['pout','再生','アウト点',['O']],['gin','再生','イン点へ移動',['Shift+I']],['gout','再生','アウト点へ移動',['Shift+O']],['pclear','再生','イン点・アウト点を消去',['Alt+X']],
  ['tSel','ツール','選択ツール',['V']],['tSplit','ツール','分割ツール',['C']],['tHand','ツール','ハンドツール',['H']],['addTitle','ツール','テロップを追加',['T']],['snapT','ツール','スナップのオン／オフ',['N']],
  ['split','編集','再生ヘッドで分割',['S','Ctrl+K']],['delSel','編集','削除（すき間を残す）',['Delete','Backspace']],['rdel','編集','削除して詰める',['Shift+Delete','Shift+Backspace']],
  ['nl','編集','選んだクリップを左へ 1 フレーム',['Alt+ArrowLeft']],['nr','編集','選んだクリップを右へ 1 フレーム',['Alt+ArrowRight']],
  ['cut2','編集','切り取り',['Ctrl+X']],['copy','編集','コピー',['Ctrl+C']],['paste','編集','再生ヘッドに貼り付け',['Ctrl+V']],['dup','編集','すぐ後ろに複製',['Ctrl+D']],['tToHead','編集','選んだクリップを再生ヘッドへ移動',['Alt+H']],
  ['selAll','編集','すべて選択',['Ctrl+A']],['selFwd','編集','再生ヘッドから後ろのクリップをすべて選択',['A']],['selNone','編集','選択を解除',['Ctrl+Shift+A']],['lnk','編集','リンク／リンク解除',['Ctrl+L']],['undo','編集','元に戻す',['Ctrl+Z']],['redo','編集','やり直し',['Ctrl+Y','Ctrl+Shift+Z']],
  ['zin','表示','タイムラインを拡大',['+','=',';']],['zout','表示','タイムラインを縮小',['-']],['zfit','表示','タイムライン全体を表示',['\\','¥']],['pvMax','表示','プレビューを最大化／元に戻す（編集）',['F']],['insToggle','表示','インスペクタの表示／非表示',['Alt+I']],['thUp','表示','トラックを高くする（選んだクリップのトラック、なければすべて）',['Alt+ArrowUp']],['thDn','表示','トラックを低くする（同じ）',['Alt+ArrowDown']],
  ['aPlaySel','オーディオ','選択範囲を再生',['Shift+Space']],['aSil','オーディオ','選択範囲を無音化',['Ctrl+L']],['aSplit','オーディオ','選択範囲の端で分割',['Ctrl+I']],['aKeep','オーディオ','選択範囲だけ残す',['Ctrl+T']],['aMark','オーディオ','マーカーを追加',['M']],['aTEnv','オーディオ','エンベロープツール',['E']],['aTSil','オーディオ','無音化ツール',['B']],
  ['aFin','オーディオ','選択範囲をフェードイン',['Shift+I']],['aFout','オーディオ','選択範囲をフェードアウト',['Shift+O']],
  ['aNorm','オーディオ','選択範囲をノーマライズ',['Shift+N']],['aGain','オーディオ','選択範囲の音量…',['Shift+G']],['aRev','オーディオ','選択範囲を逆再生',['Shift+R']],
  ['aSelClip','オーディオ','選んだクリップの範囲を選ぶ',['Shift+A']],['aLoop','オーディオ','ループ再生のオン／オフ',['L']],['aStop','オーディオ','停止して再生開始位置へ戻る',['Shift+Enter']],
  ['aMkPrev','オーディオ','前のマーカーへ',[',']],
  ['aRec','オーディオ','録音／録音を止める',['R']],['aCountIn','オーディオ','カウントインのオン／オフ',['Shift+C']],['aTakeNext','オーディオ','選んだクリップのテイクを切り替え',['Alt+T']],
  ['aArm','オーディオ','選んだトラックを録音するトラックにする',['Alt+R']],['aVolUp','オーディオ','選んだトラックの音量を 1 dB 上げる',['Alt+Shift+ArrowUp']],['aVolDn','オーディオ','選んだトラックの音量を 1 dB 下げる',['Alt+Shift+ArrowDown']],
  ['aAuto','オーディオ','オートメーションの表示を切り替え（なし・音量・パン）',['Shift+E']],['aWdb','オーディオ','波形の表示（直線／dB）を切り替え',['Shift+D']],['aMkNext','オーディオ','次のマーカーへ',['.']],
  ['aMix','オーディオ','ミキサーを開く／たたむ',['X']],
  ['fxPos','エフェクトの行','位置だけを表示',['P']],['fxScl','エフェクトの行','拡大率だけを表示',['S']],['fxRot','エフェクトの行','回転だけを表示',['R']],['fxOpa','エフェクトの行','不透明度だけを表示',['T']],
  ['trmTog','エフェクト','タイムリマップのオン／オフ',['Ctrl+Alt+T']],['trmRev','エフェクト','逆再生',['Ctrl+Alt+R']],
  ['kfAdd','エフェクト','キーフレームを追加／削除',['K']],['kfPrev','エフェクト','前のキーフレームへ',['[']],['kfNext','エフェクト','次のキーフレームへ',[']']],['ezEasy','エフェクト','イージーイーズ',['F9']],['ezIn','エフェクト','イージーイーズ（入る側）',['Shift+F9']],['ezOut','エフェクト','イージーイーズ（出る側）',['Ctrl+Shift+F9']],['gfNext','エフェクト','値のグラフ・速度のグラフの切り替え',['Shift+F3']],['kfOnly','エフェクト','キーフレームのある項目だけを表示',['U']],['attrPaste','エフェクト','属性を貼り付け',['Ctrl+Alt+V']],['baTog','エフェクト','適用前・適用後の切り替え',['Alt+B']],
  ['v3Move','3D','位置を動かす',['W']],['v3Rot','3D','回転する',['E']],['v3Scl','3D','拡大・縮小する',['R']],['v3Cam','3D','カメラの操作を切り替え（回り込み・上下左右・前後）',['Q']],['v3View','3D','カメラと作業用の視点を切り替え',['Shift+V']],['v3Two','3D','2 画面で表示',['Shift+W']],['v3Grid','3D','グリッドを表示',['G']],['v3Fit','3D','全体が入る視点にする',['Shift+F']],
  ['trPrev','トラック','前のトラックを選ぶ',['Ctrl+ArrowUp']],['trNext','トラック','次のトラックを選ぶ',['Ctrl+ArrowDown']],['trMute','トラック','選んだトラックのミュート（映像は非表示）',['Alt+M']],['trSolo','トラック','選んだトラックのソロ',['Alt+S']],['trLock','トラック','選んだトラックのロック',['Alt+L']],
  ['mView','メディア','表示の切り替え（サムネイル・リスト）',['Alt+V']],['mMb','メディア','Media Browser で管理',['Alt+B']],['mFind','メディア','似た素材を探す',['Alt+F']],
  ['sLink','台本','選んだクリップをこの行に紐づける',['Enter']],['sGoto','台本','この行に紐づいたクリップへ移動',['Shift+Enter']],
  ['cIns','カット','仮編集へ追加（挿入）',[',']],['cOvr','カット','上書き',['.']],['cDetect','カット','無音を検出',['Alt+D']],['cDelAll','カット','不要部分を削除',['Alt+Delete','Alt+Backspace']],
  ['cRate1','カット','評価：採用',['1']],['cRate2','カット','評価：保留',['2']],['cRate3','カット','評価：不採用',['3']],
  ['xRun','出力','書き出しを開始',['Ctrl+Enter']],['xQueue','出力','キューに追加',['Ctrl+Shift+Enter']],['xCancel','出力','書き出しを中止',['Shift+Escape']],
  ['open','ファイル','プロジェクトを開く',['Ctrl+O']],['save','ファイル','保存',['Ctrl+S']],['saveAs','ファイル','名前を付けて保存',['Ctrl+Shift+S']],['imp','ファイル','素材を読み込む',['Ctrl+I']],['toExport','ファイル','書き出し',['Ctrl+M']],['prefs','ファイル','環境設定',['Ctrl+,']],['keyList','ファイル','ショートカットの一覧',['?']],['help','ファイル','使い方（ガイド）',['F1']],['mAdd','メディア','選んだ素材をタイムラインに追加',['Enter']],['mDel','メディア','選んだ素材を削除',['Delete','Backspace']]];
MOUSE=[['クリック','選ぶ（リンクしたクリップも一緒に）'],['Shift／Ctrl＋クリック','選択に追加・解除'],['Alt＋クリック','リンク先を含めずに選ぶ'],['何もないところからドラッグ','囲んで選ぶ'],
  ['ドラッグ','移動（トラック間も移動可能）。重なる位置には配置できず、近くの空きスペースに配置します'],['Ctrl を押しながら離す','挿入（後ろをずらす）'],['Alt を押しながら離す','複製して置く'],['端をドラッグ','長さの調整（Ctrl でリップル）'],
  ['Ctrl＋ホイール','タイムラインの拡大・縮小'],['Shift＋ホイール','タイムラインを横に動かす'],['Esc','選択を解除'],['Alt＋1〜7','ページを切り替える']];
IS_MAC=/Mac|iPhone|iPad/.test(navigator.platform||'');
KEYMAP={};
loadKeys();
KEY_GLOBAL={save:function(){ACT.save();},imp:function(){openPicker();},toExport:function(){go('export');},prefs:function(){openPrefs();}};
}
