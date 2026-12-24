// ホームの「チーム」：左のメニューのボタンと、新規プロジェクトのチームの選択（Web 版・デスクトップ版で共通）。画面は team/panel.ts
import { h } from './view';
import { canMake, groupTeams } from '../team/panel';
import type { WebProject } from './webdata';

const IC = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7.5" cy="7" r="2.7"/><path d="M2.5 16c.4-3 2.4-4.4 5-4.4s4.6 1.4 5 4.4"/><path d="M12.8 4.6a2.5 2.5 0 0 1 0 4.8M14.2 11.9c1.9.5 3 1.9 3.3 4.1"/></svg>';
export const teamNav = () => '<button class="ni" data-a="teams" aria-haspopup="dialog">' + IC + '<span>チーム</span></button>';
/** 新規プロジェクト：どのチームに作るか（作れるチームがあるときだけ） */
export function teamSel(list: WebProject[]): string {
  const ts = groupTeams(list).filter(canMake);
  return ts.length ? '<label class="fl">チーム<select id="fT"><option value="">新しいチームを作成</option>' + ts.map((t) => '<option value="' + h(t.id) + '">' + h(t.name) + '</option>').join('') + '</select></label>' : '';
}
export const teamVal = () => (document.getElementById('fT') as HTMLSelectElement | null)?.value || '';
/** カードの 2 行目に出すチームの名前（プロジェクトと同じ名前のときは出さない） */
export const teamOfCard = (p: WebProject) => (p.teamName && p.teamName !== p.name ? h(p.teamName) + '・' : '');
