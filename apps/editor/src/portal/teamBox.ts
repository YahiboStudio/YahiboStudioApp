// ホームの「チーム」：左のメニューのボタンと、新規プロジェクトのチームの選択（Web 版・デスクトップ版で共通）。画面は team/panel.ts
import { h } from './view';
import { canMake, close, copyText, groupTeams, miniToast, mountTeams, type TeamEnv } from '../team/panel';
import type { WebProject } from './webdata';

const IC = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7.5" cy="7" r="2.7"/><path d="M2.5 16c.4-3 2.4-4.4 5-4.4s4.6 1.4 5 4.4"/><path d="M12.8 4.6a2.5 2.5 0 0 1 0 4.8M14.2 11.9c1.9.5 3 1.9 3.3 4.1"/></svg>';
export const teamNav = (on: boolean, n = 0) => '<button class="ni' + (on ? ' on" aria-current="page' : '') + '" data-go="team">' + IC + '<span>チーム</span>' + (n ? '<span class="n" aria-label="届いている招待 ' + n + ' 件">' + n + '</span>' : '') + '</button>';
export interface Invite { team: string; name: string; by: string }
/** ホームの上に出す、届いている招待の知らせ */
export const invNote = (xs: Invite[]) => (xs.length ? '<div class="invn" role="status"><span class="grow">' + (xs[0].by ? h(xs[0].by) + 'さんから' : '') + '「' + h(xs[0].name) + '」への招待が届いています' + (xs.length > 1 ? '（ほか ' + (xs.length - 1) + ' 件）' : '') + '</span><button class="b pri" data-go="team">確認</button></div>' : '');
/** 「チーム」のページの入れ物 */
export const teamPage = () => '<div id="teamPg"></div>';
let SHOWN = false;
/** 左のメニューの「チーム」を押したとき：一覧から始める */
export const teamReset = () => { if (SHOWN) close(); SHOWN = false; };
/** 描き直す前に呼び、返した関数を描き直した後に呼ぶ：開いているチーム・入力中の欄をそのままにする */
export function keepTeams(env: () => TeamEnv): () => void {
  const a = document.activeElement as HTMLElement | null, f = a?.closest('.ytm-pg') ? a : null;
  return () => {
    const host = document.getElementById('teamPg');
    if (!host) { if (SHOWN) close(); SHOWN = false; return; }
    SHOWN = true; mountTeams(env(), host); if (f?.isConnected) f.focus({ preventScroll: true });
  };
}
/** 「アカウント」のページの、ユーザー ID の行（前のサーバーの返事にはない） */
export const uidRow = (uid?: string) => (uid ? '<div class="sec"><h2>ユーザー ID</h2></div><div class="acard"><div class="arow"><b class="uid" data-noi18n>' + h(uid) + '</b><span class="grow"></span><button type="button" class="b" data-uid="' + h(uid) + '">コピー</button></div><p class="mu">アカウントごとに割り当てられる ID です。変更はできません。</p></div>' : '');
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest?.('[data-uid]') as HTMLElement | null;
  if (b) copyText(b.dataset.uid!).then(() => miniToast('ユーザー ID をコピーしました'), () => miniToast('コピーできませんでした'));
});
/** 新規プロジェクト：どのチームに作るか（作れるチームがあるときだけ） */
export function teamSel(list: WebProject[]): string {
  const ts = groupTeams(list).filter(canMake);
  return ts.length ? '<label class="fl">チーム<select id="fT"><option value="">新しいチームを作成</option>' + ts.map((t) => '<option value="' + h(t.id) + '">' + h(t.name) + '</option>').join('') + '</select></label>' : '';
}
export const teamVal = () => (document.getElementById('fT') as HTMLSelectElement | null)?.value || '';
/** カードの 2 行目に出すチームの名前（プロジェクトと同じ名前のときは出さない） */
export const teamOfCard = (p: WebProject) => (p.teamName && p.teamName !== p.name ? h(p.teamName) + '・' : '');
