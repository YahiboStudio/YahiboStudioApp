// @ts-nocheck
/* ================================================================
   チームの管理（内部の docs/team-member-plan.md の TM1）
   画面は、Yahibo Studio のどのアプリでも同じ部品（team/panel.ts）。ここは、Matsuko Editor とのつなぎ：
   - 台本に紐づける・台本を開く・チームの保存先を接続する
   ================================================================ */
import { S } from './state';
import { ACT } from './actions';
import { toast } from './menus';
import { draw } from './render';
import { HOST } from './desktop';
import { SITE } from '../core/site';
import { teamApi, teamBase, teamWho } from './onedrive';
import { teamOk } from './teamScript';
import { tmConnect, tmForget, tmList } from './teamDrive';
import { scriptSettings, setScriptSetting } from './scriptLink';
import { swReload } from './swInfo';
import { openTeams } from '../team/panel';

function linkTo(p) {
  setScriptSetting('team', p.id); setScriptSetting('teamName', p.name || ''); setScriptSetting('path'); setScriptSetting('name', p.name || '');
  if (S.page === 'script' && (S.swTab || 'link') === 'link') S.swTab = 'plan';
  draw();
}
function open(o) {
  if (!teamOk()) return toast(HOST ? 'Yahibo Studio でログインしてください' : 'Yahibo Studio にログインしてください');
  document.getElementById('dlg').hidden = true;
  openTeams({
    api: function (p, b) { return teamApi(p, b); },
    me: function () { var t = teamWho() || {}; return { pid: t.pid || '', name: t.name || '' }; },
    site: SITE, c: { ov: 'ov', dlg: 'dlg', b: 'b', pri: 'pri', s: 's' }, toast: toast,
    open: function (id) {
      var u = (teamBase() || SITE.replace(/\/$/, '')) + '/scenario/?p=' + encodeURIComponent(id);
      if (HOST) HOST.openScenario(u).catch(function (e) { toast(String(e && e.message || e)); }); else window.open(u, '_blank', 'noopener');
    },
    link: { cur: function () { return scriptSettings().team || ''; }, set: linkTo },
    /* 接続の画面（ポップアップ）は、ブラウザ版だけで開ける */
    connect: HOST ? undefined : function (id) { return tmConnect(id).then(function () { return tmList(true); }); },
    changed: function (id, store) { if (store) tmForget(id); swReload(id); tmList(true).catch(function () { }); }
  }, o);
}
export function init() {
  ACT.teamMng = function (v) { open(v === 'link' ? { pick: true } : v ? { team: v } : {}); };
  ACT.tmNew = function () { open({ pick: true, view: 'new' }); };
}
