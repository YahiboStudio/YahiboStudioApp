// @ts-nocheck
import { openRough } from './roughTl';
import { bake3 } from './three/export3';
import { threeReady } from './three/load';
import { render3 } from './three/render';
import { historyReset, historyTick } from './history';
// 画面本体（ブラウザ版から機械的に分けたもの）。型は少しずつ付けていく（docs/tauri-plan.md の M2）
import { C, M, P, migrate, setP } from './project';
import { S } from './state';
import { IDB } from './store';
import { HOST, loadOpened, openPending, refreshRecent, watchClose, watchPackageProgress } from './desktop';
import { E, clampProg, drawFrame, setProg, drawTitleClip } from './engine';
import { deskReq } from './exporter';
import { fxApply } from './colorUI';
import { setFxGpuOff } from './fxGL';
import { changed } from './store';
import { draw } from './render';
import { webBoot } from './webProjects';
import { cloudRelink } from './onedrive';
import { openNewProject } from './newProject';
import { toast } from './menus';
import { startShigoro } from './shigoroLink';
import { XF } from './transfers';
import { cloudPlayUrl } from '../media/cloud';


/* 読み込んだときの準備。元のファイルの順番を守るため、main.ts が順に呼ぶ */
export function init(){
/* テスト用：再生エンジンと、プロジェクトを差し替える関数（tests/playback.mjs が使う） */
window.__matsuko={E:E,S:S,P:function(){return P;},setP:setP,changed:changed,setProg:setProg,drawFrame:drawFrame,deskReq:deskReq,fxApply:fxApply,setFxGpuOff:setFxGpuOff,bake3:bake3,threeReady:threeReady,render3:render3,drawTitleClip:drawTitleClip,openRough:openRough,XF:XF,playUrl:cloudPlayUrl};
if(HOST){refreshRecent();
  /* .matsuko をダブルクリックして起動したときは、それを開く。そうでなければ前回のプロジェクト */
  openPending().then(function(done){if(done)return;return HOST.project.openLast().then(function(o){if(o){loadOpened(o);cloudRelink();}return refreshRecent().then(function(){openNewProject('recent');});});}).catch(function(e){toast('前回のプロジェクトを開けませんでした：'+e);});
  startShigoro();HOST.project.onOpenPackage(function(){openPending();});watchPackageProgress();watchClose();}
else{var _q=location.search;Promise.resolve(webBoot()).then(function(){startShigoro();if(!_q)openNewProject('recent');});}
}
