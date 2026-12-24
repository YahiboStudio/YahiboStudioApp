// Scenario Writer 用の入口。サイトの /team-ui.js になる（scripts/build-team.mjs）。window.YSWT.open() で開く
import { groupTeams, openTeams, pjLabel, type OpenTo } from './panel';
type YSW = { api(p: string, b?: unknown): Promise<unknown>; me(): { pid: string; name: string }; pj: string };
declare global { interface Window { YSWT?: unknown } }
window.YSWT = {
  groupTeams, pjLabel,
  open(o: OpenTo = {}, toast: (t: string) => void, changed?: (id: string) => void) {
    const Y = (window as unknown as { YSW: YSW }).YSW;
    openTeams({
      api: (p, b) => Y.api(p, b), me: () => Y.me(), site: location.origin, c: { ov: '', dlg: 'cbox', b: 'b', pri: 'pri', s: '' }, toast,
      href: (id) => location.pathname + '?p=' + encodeURIComponent(id), changed,
    }, o);
  },
};
