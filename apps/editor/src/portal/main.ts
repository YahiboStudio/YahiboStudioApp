import { flushScroll, keepScroll } from '../core/keepScroll';
import { teamView } from '../team/panel';
import { type Invite, invNote, keepTeams, teamNav, teamOfCard, teamPage, teamReset, teamSel, teamVal, uidRow } from './teamBox';
import { miniToast, type TeamEnv } from '../team/panel';
import { keepForm, waitIme } from './keepForm';
import { DESK_SRC_KEY, parseDesk } from '../core/deskSrc';
import '../ui/imeGuard';
// Yahibo Studio（docs/suite-plan.md）
// S1：アプリを開くホームと版の表示。S3：最近のプロジェクト、更新の確認とインストール
// 形は Creative Cloud 風（docs/mockups/suite-design/portal.html）。アプリはデスクトップ版と Web 版に分ける
import '@fontsource-variable/noto-sans-jp';
import './portal.css';
import { SITE as SITE0 } from '../core/site';
// ログイン・アカウントの見た目は Web 版と同じ（web.css）
import './web.css';
import { watchLook, beforeRender, afterRender } from './look';
import { settingsPage, settingsAction } from './settings';
watchLook();
// タイトルバーと上の帯を一体にする
import '../titlebar.js';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { scenarioProjects, type Recent } from './recent';
import { h, when, thumb, ICON, logo, deskCode, imgBg } from './view';
import { provBtns, provName, welcome, wlSteps, wlStart, wlMove, WKEY, HELP_BTN, type Prov, type WStep } from './welcome';
import { sortProjects, filterProjects, thumbBg, type WebProject } from './webdata';
import { mergeShares, shareKey, shareMeta, type EdShare, type TeamFile } from './share';
import { odGet, odSet, cloudUser, cloudCfg, cloudOn, cloudProjects, cloudProjCopy, cloudProjTrash, copyFileName } from '../media/cloud';
import { withMore, moreMenu, confirmBox, note } from './more';
import { gaState, gaUser, gaSet, handCode, handKey, unseal } from '../core/gauth';

export { h, when, thumb };

type Page = 'home' | 'team' | 'apps' | 'projects' | 'update' | 'account' | 'settings';
interface Avail { version: string; notes?: string | null; date?: string | null }
const st = {
  page: 'home' as Page,
  ver: '—',
  q: '',
  only: '' as '' | 'editor' | 'scenario',
  upd: { enabled: false, state: 'idle' as 'idle' | 'checking' | 'none' | 'found' | 'error' | 'installing', found: null as Avail | null, err: '', p: 0, ask: false },
  recent: [] as Recent[],
  cloud: null as CloudList | null,
  /* プロジェクトの保存先（アカウントのページ）：見つかった同期フォルダーと、今の保存先 */
  cfold: null as { service: string; name: string; path: string }[] | null,
  croot: '',
  /* Google ドライブ（アプリなし）に接続しているところ：確認コード */
  gdc: '',
  /* Google ドライブの Matsuko Editor のプロジェクト（API。docs/cloud-sync-plan.md の段階 3） */
  gdp: [] as { id: string; name: string; size: number; mt: number }[],
  odp: [] as { id: string; name: string; size: number; mt: number }[],
  odc: '',
  esh: [] as EdShare[],
  /* プロジェクトのサムネイル（thumbs.rs。Matsuko Editor が保存したときに置く）：鍵 → data URL */
  th: {} as Record<string, string>,
  /* Yahibo アカウント：ログインはブラウザーでして、受け渡しのコードで受け取る（サイトの /api/desk） */
  srv: 'checking' as 'checking' | 'none' | 'ok',
  cfg: {} as { ok?: boolean; clientId?: string; googleId?: string },
  dlg: '' as '' | 'login' | 'wait',
  code: '',
  prov: '' as Prov | '',
  err: '',
  msg: '',
  um: false,
  busy: false,
  acct: null as Account | null,
  /* サーバーの Scenario Writer のプロジェクト（ログインしているとき） */
  team: [] as WebProject[], inv: [] as Invite[],
  teamLoading: false,
  pdlg: '' as '' | 'new' | 'join',
  wl: '' as WStep | '',
};

/* ---- Yahibo アカウント ---- */
const SITE = SITE0 + '/';
const API = SITE + 'api/';
const AKEY = 'yahibo.acct';
interface Id { pid: string; tok: string; name?: string; email?: string; prov?: string }
interface Account { uid?: string; pid: string; name: string; email: string; idents: { prov: string; email: string }[]; cloud: Record<string, { email: string }> }
const CLOUD_NAME: Record<string, string> = { onedrive: 'OneDrive', gdrive: 'Google ドライブ', dropbox: 'Dropbox' };
function me(): Id | null {
  try { const v = JSON.parse(localStorage.getItem(AKEY) || 'null') as Id | null; return v && v.pid && v.tok ? v : null; } catch { return null; }
}
function setMe(v: Id | null): void {
  try { if (v) localStorage.setItem(AKEY, JSON.stringify(v)); else localStorage.removeItem(AKEY); } catch { /* 保存できない */ }
  /* Scenario Writer の窓（サイトの画面）と共有する */
  invoke('acct_set', { v: v ? JSON.stringify(v) : null }).catch(() => {});
}
/* Scenario Writer の窓でログインしたとき：共有のログインを受け取る */
async function adopt(): Promise<boolean> {
  const s = await invoke<string | null>('acct_get').catch(() => null);
  const m = me();
  /* 前の版でログインした（共有のファイルがない・違う）ときは、Portal のログインを共有のファイルに書く */
  if (m) { let o: Id | null = null; try { o = s ? JSON.parse(s) : null; } catch { o = null; } if (!o || o.pid !== m.pid || o.tok !== m.tok) invoke('acct_set', { v: JSON.stringify(m) }).catch(() => {}); return false; }
  if (!s) return false;
  try { localStorage.setItem(AKEY, s); } catch { return false; }
  return !!me();
}
async function api<T>(path: string, body?: unknown): Promise<T> {
  const id = me();
  const hd: Record<string, string> = id ? { 'x-pid': id.pid, 'x-tok': id.tok } : {};
  if (body) hd['content-type'] = 'application/json';
  const r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: hd, cache: 'no-store', body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((j as { error?: string }).error || 'HTTP ' + r.status), { status: r.status });
  return j as T;
}
function rnd(n: number): string {
  const c = 'abcdefghijkmnpqrstuvwxyz23456789', a = new Uint8Array(n);
  crypto.getRandomValues(a);
  let x = '';
  for (let i = 0; i < n; i++) x += c[a[i] % c.length];
  return x;
}
const provs = (): Prov[] => (st.srv === 'ok' ? ([st.cfg.clientId ? 'ms' : '', st.cfg.googleId ? 'google' : ''].filter(Boolean) as Prov[]) : []);
const openSite = (path: string) => invoke('app_open_web', { url: SITE + path }).catch((x) => alert(String(x)));

/* ブラウザーでログインしてもらい、受け渡しのコードでログインを受け取るまで待つ（10 分まで） */
let POLL = 0;
function desktopLogin(p: Prov): void {
  st.code = rnd(40); st.prov = p; st.dlg = 'wait'; st.err = ''; render();
  openSite('app/?desk=' + st.code + '&prov=' + p);
  const code = st.code, end = Date.now() + 600000;
  clearTimeout(POLL);
  const tick = () => {
    if (st.dlg !== 'wait' || st.code !== code) return;
    if (Date.now() > end) { st.dlg = 'login'; st.err = '有効期限が切れました。もう一度ログインしてください'; render(); return; }
    api<{ wait?: boolean; pid?: string; tok?: string; name?: string; email?: string; prov?: string }>('desk?c=' + code).then((j) => {
      if (st.dlg !== 'wait' || st.code !== code) return;
      if (j.wait || !j.pid || !j.tok) { POLL = window.setTimeout(tick, 2000); return; }
      setMe({ pid: j.pid, tok: j.tok, name: j.name, email: j.email, prov: j.prov });
      st.dlg = ''; st.code = ''; render(); loadAcct(); loadTeam();
    }, (x: Error) => {
      if (st.dlg !== 'wait' || st.code !== code) return;
      if ((x as Error & { status?: number }).status === 410) { st.dlg = 'login'; st.err = x.message; render(); return; }
      POLL = window.setTimeout(tick, 4000);
    });
  };
  POLL = window.setTimeout(tick, 2000);
}
async function loadAcct(): Promise<void> {
  if (!me() || st.srv !== 'ok') return;
  try { setAcct((await api<{ account: Account }>('account')).account); } catch (x) {
    /* ほかの端末でログアウトした・ログインが消えた */
    if ((x as Error & { status?: number }).status === 401) { setMe(null); st.acct = null; if (st.page === 'account') st.page = 'home'; } else st.msg = (x as Error).message;
  }
  render();
}
function setAcct(a: Account): void {
  st.acct = a;
  const id = me();
  if (id && (a.name !== id.name || a.email !== id.email)) setMe({ ...id, name: a.name || id.name, email: a.email || id.email });
}

/* ---- ようこそ画面（Web 版と同じ welcome.ts。インストールの画面は出さない） ---- */
const wlSaved = (): string | null => { try { return localStorage.getItem(WKEY); } catch { return 'x'; } };
const wlKeep = (v: string) => { try { localStorage.setItem(WKEY, v); } catch { /* 保存できない */ } };
const wlStepsNow = () => wlSteps(provs().length > 0 || !!me(), true, cloudOn('gd') || cloudOn('od') || !!(st.cfold && st.cfold.length));
/* クラウドの接続先：Google ドライブ（アプリなし）と、この PC の同期フォルダー */
function wlClouds() {
  const gs = gaState(), gu = gaUser(), out: NonNullable<Parameters<typeof welcome>[0]['clouds']> = [];
  if (cloudOn('gd')) out.push({ pv: 'gd:', name: 'Google ドライブ', state: st.gdc ? 'none' : gs === 'ok' ? (st.croot === 'gd:' ? 'ok' : 'use') : gs === 'expired' ? 'expired' : 'none', sub: st.gdc ? '確認コード ' + deskCode(st.gdc) : gs === 'ok' ? (gu && gu.email) || '' : 'アプリなしで使えます' });
  if (cloudOn('od')) { const ou = cloudUser('od') as { email?: string } | null; out.unshift({ pv: 'od:', name: 'Microsoft OneDrive', state: st.odc ? 'none' : ou ? (st.croot === 'od:' ? 'ok' : 'use') : 'none', sub: st.odc ? '確認コード ' + deskCode(st.odc) : ou ? ou.email || '' : 'アプリなしで使えます' }); }
  (st.cfold || []).filter((f) => !(f.service === 'onedrive' && cloudOn('od'))).forEach((f) => out.push({ pv: f.path, name: SVC[f.service] || f.name, state: st.croot === f.path ? 'ok' : 'use', sub: f.path }));
  return out;
}
function wlDlg(): string {
  if (!st.wl) return '';
  const ss = wlStepsNow();
  if (!ss.includes(st.wl)) st.wl = ss[ss.length - 1];
  const id = me();
  return welcome({ step: st.wl, steps: ss, user: { ms: !!id, name: id?.name, email: id?.email }, provs: provs(), inst: false, standalone: true, ios: false, guide: SITE + 'guide/', download: SITE + 'downloads/', desk: true, clouds: wlClouds() });
}
function wlClose(): void { st.wl = ''; wlKeep('done'); render(); }

/* ---- サーバーの Scenario Writer のプロジェクト。開くのはブラウザー（同じアカウントでログインしているとき） ---- */
async function loadTeam(): Promise<void> {
  if (!me() || st.srv !== 'ok') { st.team = []; st.inv = []; return; }
  st.teamLoading = true;
  try { const j = await api<{ projects: WebProject[]; invites?: Invite[] }>('projects'); st.team = sortProjects(j.projects || []); st.inv = j.invites || []; } catch { /* そのまま */ }
  try { { const j = await api<{ shares: EdShare[]; tfiles?: TeamFile[] }>('edshares'); st.esh = mergeShares(j.shares || [], j.tfiles); } } catch { /* 古いサーバー：出さない */ }
  st.teamLoading = false;
  render(); loadThumbs();
}
function team(max: number): string {
  if (!me() || st.srv !== 'ok') return '';
  const head = '<div class="sec"><h2>チームのプロジェクト</h2><span class="cat">Scenario Writer</span><span class="acts"><button class="b" data-a="pjoin">招待コードで参加</button><button class="b pri" data-a="pnew">新規プロジェクト</button></span></div>';
  if (st.teamLoading && !st.team.length) return head + '<div class="empty">読み込み中…</div>';
  const xs = filterProjects(st.team, st.q);
  if (!xs.length) return head + '<div class="empty">' + (st.q ? '見つかりません' : 'まだありません') + '</div>';
  return head + '<div class="files">' + xs.slice(0, max).map((p) => withMore(
    '<button class="file" data-tp="' + h(p.id) + '" title="' + h(p.name) + '"><div class="th" style="background:' + h(thumbBg(p, thumb(p.name, 'scenario'))) + '"><span class="lg sw">S</span>' +
    '<span class="mem" aria-label="メンバー ' + p.members + ' 人">' + p.members + ' 人</span></div><div class="nm">' + h(p.name) + '</div><div class="mt">' + teamOfCard(p) + h(p.roles.join('・') || '—') + '・' + when(p.edited || p.created) + '</div></button>', 'team:' + p.id, p.name)).join('') + '</div>';
}
const openTeam = (id: string, extra = '') => invoke('app_open_scenario', { url: SITE + 'scenario/?p=' + encodeURIComponent(id) + extra }).catch((x) => alert(String(x)));
function projDlg(): string {
  if (!st.pdlg) return '';
  const id = me(), isNew = st.pdlg === 'new';
  return '<div class="ov"><form class="dlg" role="dialog" aria-modal="true" aria-labelledby="pdT" data-f="pj"><b id="pdT">' + (isNew ? '新規プロジェクト' : 'プロジェクトに参加') + '</b>' +
    (isNew ? '<label class="fl">プロジェクト名<input id="p1" required maxlength="80" value="新しいプロジェクト"></label>' : '<label class="fl">招待コード<input id="p1" required autocomplete="off" autocapitalize="characters"></label>') +
    (isNew ? teamSel(st.team) : '') + '<label class="fl">表示名<input id="p2" required maxlength="80" value="' + h(id?.name || '') + '"></label>' +
    '<p class="er" role="alert">' + h(st.err) + '</p>' +
    '<div class="r"><button type="button" class="b" data-a="pcancel">キャンセル</button><button class="b pri"' + (st.busy ? ' disabled' : '') + '>' + (isNew ? '作成' : '参加する') + '</button></div></form></div>';
}

function account(): string {
  const id = me();
  if (id) {
    const nm = id.name || id.email || 'アカウント';
    return '<span class="umw"><button class="uav" data-a="umenu" title="' + h(nm) + '" aria-label="アカウント：' + h(nm) + '" aria-haspopup="menu" aria-expanded="' + (st.um ? 'true' : 'false') + '">' + h(nm.slice(0, 1).toUpperCase()) + '</button>' +
      (st.um ? '<div class="um" role="menu"><div class="um-hd"><span class="uav big" aria-hidden="true">' + h(nm.slice(0, 1).toUpperCase()) + '</span><div class="grow"><b>' + h(nm) + '</b><span>' + h(id.email || '') + '</span></div></div>' +
        '<button role="menuitem" data-go="account">アカウント</button><button role="menuitem" data-a="logout">ログアウト</button></div>' : '') + '</span>';
  }
  if (!provs().length) return '';
  return '<button class="b" data-a="login">ログイン</button>';
}

/* プロジェクトの保存先（Matsuko Editor の環境設定の「クラウド」と同じ。cloud.json） */
const SVC: Record<string, string> = { onedrive: 'OneDrive', gdrive: 'Google ドライブ', icloud: 'iCloud Drive', dropbox: 'Dropbox' };
function loadSave(): void {
  Promise.all([invoke<{ service: string; name: string; path: string }[]>('cloud_folders').catch(() => []), invoke<string | null>('cloud_root_get').catch(() => null)])
    .then(([L, r]) => { st.cfold = L || []; st.croot = r || ''; render(); });
}
function saveSec(): string {
  const L = st.cfold, cur = st.croot;
  const head = '<div class="sec"><h2>プロジェクトの保存先</h2><span class="cat">Matsuko Editor</span></div>';
  if (!L) return head + '<div class="acard"><div class="mu">調べています…</div></div>';
  const row = (name: string, path: string) => '<div class="arow"><b>' + h(name) + '</b><span class="grow mu" title="' + h(path) + '">' + h(path) + '</span>' +
    (path === cur ? '<span class="cbadge on">使用中</span>' : '<button class="b" data-a="croot" data-v="' + h(path) + '">使う</button>') + '</div>';
  const gs = gaState(), gu = gaUser();
  const gd = cloudOn('gd') ? '<div class="arow"><b>Google ドライブ</b><span class="grow mu">' +
    (st.gdc ? '確認コード ' + h(deskCode(st.gdc)) + '・ブラウザで接続しています…' : gs === 'ok' ? h((gu && gu.email) || '') + ' › Matsuko Editor' : gs === 'expired' ? '接続が解除されています' : 'アプリなしで使えます') + '</span>' +
    (st.gdc ? '<button class="b" data-a="gdcx">キャンセル</button>' : gs !== 'ok' ? '<button class="b' + (cur === 'gd:' ? ' pri' : '') + '" data-a="gdcon">' + (gs === 'expired' ? '再接続' : '接続') + '</button>' :
      cur === 'gd:' ? '<span class="cbadge on">使用中</span>' : '<button class="b" data-a="croot" data-v="gd:">使う</button>') + '</div>' : '';
  const os = odGet() && (odGet() as { rt?: string }).rt ? 'ok' : 'none', ou = cloudUser('od') as { email?: string } | null;
  const od = cloudOn('od') ? '<div class="arow"><b>OneDrive</b><span class="grow mu">' +
    (st.odc ? '確認コード ' + h(deskCode(st.odc)) + '・ブラウザで接続しています…' : os === 'ok' ? h((ou && ou.email) || '') + ' › Matsuko Editor' : 'アプリなしで使えます') + '</span>' +
    (st.odc ? '<button class="b" data-a="odcx">キャンセル</button>' : os !== 'ok' ? '<button class="b' + (cur === 'od:' ? ' pri' : '') + '" data-a="odcon">接続</button>' :
      cur === 'od:' ? '<span class="cbadge on">使用中</span>' : '<button class="b" data-a="croot" data-v="od:">使う</button>') + '</div>' : '';
  const rows = od + gd + L.filter((f) => !(f.service === 'onedrive' && cloudOn('od'))).map((f) => row(SVC[f.service] || f.name, f.path)).join('') + (cur && cur !== 'gd:' && cur !== 'od:' && !L.some((f) => f.path === cur) ? row(cur.split(/[\\/]/).filter(Boolean).pop() || cur, cur) : '');
  return head + '<div class="acard">' + (rows || '<div class="arow"><span class="grow mu">同期フォルダーが見つかりません</span><button class="b pri" data-a="link">クラウドを接続</button></div>') +
    '<div class="arow"><span class="grow"></span>' + (cur ? '<button class="b" data-a="croot" data-v="">使わない</button>' : '') + '<button class="b" data-a="cpick">フォルダーを選ぶ…</button></div></div>';
}
/* Google ドライブ（アプリなし）：いつものブラウザーでログインして、暗号にした鍵をサイトの /api/handoff で受け取る（Matsuko Editor と同じ） */
function gdConnect(): void {
  const c = handCode(), k = handKey(), end = Date.now() + 600000;
  st.gdc = c; render();
  invoke('app_open_web', { url: SITE + 'app/?gdesk=' + c + '#k=' + k }).catch((x) => note(String(x)));
  const tick = () => {
    if (st.gdc !== c) return;
    if (Date.now() > end) { st.gdc = ''; render(); note('有効期限が切れました。もう一度接続してください'); return; }
    fetch(SITE + 'api/handoff?c=' + c, { cache: 'no-store' }).then(async (r) => {
      const j = await r.json().catch(() => ({})) as { d?: string; error?: string };
      if (st.gdc !== c) return;
      if (r.status === 410) { st.gdc = ''; render(); note(j.error || '有効期限が切れました'); return; }
      if (!r.ok || !j.d) { setTimeout(tick, 2000); return; }
      const v = await unseal(k, j.d).catch(() => null);
      st.gdc = '';
      if (!v || !gaSet(v as Parameters<typeof gaSet>[0])) { render(); note('受け取れませんでした'); return; }
      note('Google ドライブに接続しました');
      if (!st.croot) setRoot('gd:'); else render();
      loadGd();
    }, () => { if (st.gdc === c) setTimeout(tick, 4000); });
  };
  setTimeout(tick, 2000);
}
/* OneDrive（アプリなし）：Google ドライブと同じ受け渡し（?gdesk=…&p=od） */
function odConnect(): void {
  const c = handCode(), k = handKey(), end = Date.now() + 600000;
  st.odc = c; render();
  invoke('app_open_web', { url: SITE + 'app/?gdesk=' + c + '&p=od#k=' + k }).catch((x) => note(String(x)));
  const tick = () => {
    if (st.odc !== c) return;
    if (Date.now() > end) { st.odc = ''; render(); note('有効期限が切れました。もう一度接続してください'); return; }
    fetch(SITE + 'api/handoff?c=' + c, { cache: 'no-store' }).then(async (r) => {
      const j = await r.json().catch(() => ({})) as { d?: string; error?: string };
      if (st.odc !== c) return;
      if (r.status === 410) { st.odc = ''; render(); note(j.error || '有効期限が切れました'); return; }
      if (!r.ok || !j.d) { setTimeout(tick, 2000); return; }
      const v = await unseal(k, j.d).catch(() => null) as { rt?: string } | null;
      st.odc = '';
      if (!v || !v.rt || !odSet(v)) { render(); note('受け取れませんでした'); return; }
      note('OneDrive に接続しました');
      if (!st.croot) setRoot('od:'); else render();
      loadOd();
    }, () => { if (st.odc === c) setTimeout(tick, 4000); });
  };
  setTimeout(tick, 2000);
}
async function loadOd(): Promise<void> {
  await cloudCfg(SITE + 'api/');
  if (!cloudOn('od') || !cloudUser('od')) { if (st.odp.length) { st.odp = []; render(); } return; }
  try { st.odp = await cloudProjects('od'); } catch { st.odp = []; }
  loadThumbs();
  render();
}
function setRoot(folder: string): void {
  invoke('cloud_root_set', { folder }).then(() => { st.croot = folder; note(folder ? '保存先を変えました' : '保存先を使わないようにしました'); loadCloud(); render(); }, (x) => note(String(x)));
}
function accountPage(): string {
  const id = me();
  if (!id) return '<h1>アカウント</h1><div class="sec"><h2>Yahibo アカウント</h2></div><div class="acard"><div class="arow"><span class="grow mu">ログインしていません</span>' + (provs().length ? '<button class="b pri" data-a="login">ログイン</button>' : '') + '</div></div>' + saveSec();
  const a = st.acct;
  if (!a) return '<h1>アカウント</h1><div class="empty">' + (st.msg ? h(st.msg) : '読み込み中…') + '</div>' + saveSec();
  const has = (p: string) => a.idents.some((i) => i.prov === p);
  const ids = a.idents.map((i) => '<div class="arow"><b>' + h(provName(i.prov)) + '</b><span class="grow mu">' + h(i.email) + '</span>' +
    (a.idents.some((x) => x.prov !== i.prov) ? '<button class="b" data-a="unlink" data-v="' + h(i.prov) + '">解除</button>' : '') + '</div>').join('');
  const add = provs().filter((p) => !has(p));
  const cl = Object.keys(a.cloud || {}).filter((k) => CLOUD_NAME[k]);
  return '<h1>アカウント</h1>' + (st.msg ? '<p class="amsg" role="status">' + h(st.msg) + '</p>' : '') +
    '<div class="sec"><h2>Yahibo アカウント</h2></div><form class="acard" data-f="name"><label class="fl">表示名<input id="an" required maxlength="80" value="' + h(a.name || id.name || '') + '"></label>' +
    '<div class="arow"><span class="grow mu">' + h(a.email) + '</span><button class="b pri"' + (st.busy ? ' disabled' : '') + '>保存</button></div></form>' +
    uidRow(a.uid) + '<div class="sec"><h2>ログインの方法</h2></div><div class="acard">' + ids + (add.length ? '<div class="aadd">' + provBtns(add, 'link', ' を追加') + '</div>' : '') + '</div>' +
    '<div class="sec"><h2>クラウド</h2></div><div class="acard">' + (cl.length ? cl.map((k) => '<div class="arow"><b>' + CLOUD_NAME[k] + '</b><span class="grow mu">' + h(a.cloud[k].email || '') + '</span><button class="b" data-a="uncloud" data-v="' + k + '">解除</button></div>').join('') : '<div class="arow"><span class="grow mu">接続されていません</span><button class="b pri" data-a="link">クラウドを接続</button></div>') + '</div>' +
    saveSec() + '<div class="sec"><span class="acts"><button class="b" data-a="logout">ログアウト</button></span></div>';
}

/* ログインの画面（Web 版の web.ts と同じ形） */
function loginDlg(): string {
  if (!st.dlg) return '';
  const card = (inner: string) => '<div class="ov lgn-ov"><div class="lgn" role="dialog" aria-modal="true" aria-labelledby="dlgT">' +
    '<button type="button" class="lgn-x" data-a="lcancel" title="閉じる" aria-label="閉じる"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
    '<div class="lgn-hd">' + logo('lgn-lg') + '<span>Yahibo Studio</span></div>' + inner + '</div></div>';
  if (st.dlg === 'wait') {
    return card('<h2 id="dlgT">ログイン</h2><p class="lgn-sub" role="status">ブラウザでログインしています…</p>' +
      '<div class="lgn-code"><span>確認コード</span><b>' + h(deskCode(st.code)) + '</b></div>' +
      '<p class="er" role="alert">' + h(st.err) + '</p>' +
      '<button type="button" class="b lgn-go" data-a="reopen">ブラウザをもう一度開く</button>' +
      '<div class="lgn-ft"><button type="button" class="lk" data-a="lcancel">キャンセル</button></div>');
  }
  const ps = provs();
  return card('<h2 id="dlgT">ログイン</h2><p class="lgn-sub">Yahibo アカウントでログイン</p>' +
    '<div class="lgn-or"><span>アカウントを選ぶ</span></div>' +
    '<div class="lgn-btns">' + (ps.length ? provBtns(ps, 'auth', ' でログイン') : '<div class="empty">' + (st.srv === 'checking' ? '読み込み中…' : 'サーバーに接続できません') + '</div>') + '</div>' +
    '<p class="er" role="alert">' + h(st.err) + '</p>' +
    '<div class="lgn-ft"><button type="button" class="lk" data-a="help">ログインのヘルプ</button>　<button type="button" class="lk" data-a="signup">アカウントを作成</button></div>' +
    '<div class="lgn-lg2"><button type="button" class="lk" data-a="site" data-v="privacy/">プライバシーポリシー</button><button type="button" class="lk" data-a="site" data-v="terms/">利用規約</button><button type="button" class="lk" data-a="site" data-v="admin/">管理者の方へ</button></div>');
}

/** クラウドの同期フォルダーのプロジェクトファイル（src-tauri/src/cloud.rs の cloud_projects） */
interface CloudProject { name: string; path: string; mt: number | null; size: number; locked_by: { user: string; host: string } | null; conflicts: number }
interface CloudList { dir: string | null; service: string | null; projects: CloudProject[] }
const SERVICE: Record<string, string> = { onedrive: 'OneDrive', gdrive: 'Google ドライブ', icloud: 'iCloud Drive', dropbox: 'Dropbox' };

interface App { id: string; name: string; sub: string; mark: string; cls: string; url?: string }
/** デスクトップ版（このパソコンに入っているもの） */
const DESK: App[] = [
  { id: 'editor', name: 'Matsuko Editor', sub: '動画編集', mark: 'M', cls: 'me' },
  { id: 'scenario', name: 'Scenario Writer', sub: '企画書・構成・絵コンテ・台本', mark: 'S', cls: 'sw' },
  { id: 'media', name: 'Media Browser', sub: '素材サイト・ダウンロードの記録', mark: 'B', cls: 'mb' },
];
/** Web 版（ブラウザーで開くもの。アドレスは src-tauri/src/apps.rs の WEB_APPS と同じ） */
const WEB: App[] = [
  { id: 'editor-web', name: 'Matsuko Editor', sub: '動画編集（Web 版）', mark: 'M', cls: 'me', url: SITE + 'editor/' },
  { id: 'scenario-web', name: 'Scenario Writer', sub: 'チームで共有（Web 版）', mark: 'S', cls: 'sw', url: SITE + 'scenario/' },
  { id: 'media-web', name: 'Media Browser', sub: '素材サイト（Web 版）', mark: 'B', cls: 'mb', url: SITE + 'media/' },
];

const hit = (s: string) => !st.q || s.toLowerCase().includes(st.q.toLowerCase());
const found = () => st.upd.state === 'found' && st.upd.found;

function appCard(a: App): string {
  const web = !!a.url;
  const stat = web
    ? '<span class="st" title="' + h(a.url || '') + '">' + h((a.url || '').replace(/^https:\/\/|\/$/g, '')) + '</span>'
    : found() ? '<span class="st up"><i></i>' + h(st.ver) + '・更新があります</span>' : '<span class="st"><i></i>' + h(st.ver) + (st.upd.state === 'none' ? '・最新' : '') + '</span>';
  return '<div class="app"><div class="hd"><span class="lg l ' + a.cls + (web ? ' web' : '') + '">' + a.mark + '</span><div class="grow"><div class="nm">' + h(a.name) + '</div><div class="ds">' + h(a.sub) + '</div></div></div>' +
    '<div class="ft">' + stat + '<button class="b' + (web ? '' : ' pri') + '" ' + (web ? 'data-web="' + h(a.url || '') + '"' : 'data-open="' + a.id + '"') + ' aria-label="' + h(a.name + (web ? '（Web 版）' : '')) + ' を開く">開く</button></div></div>';
}

function updNote(): string {
  if (!found()) return '';
  return '<div class="app note"><span class="lg po">↑</span><div><div style="font-weight:500">新しいバージョンがあります</div><div class="mu" style="font-size:12px">' + h(st.upd.found?.version || '') + '</div></div><button class="b" data-go="update" style="margin-left:12px">更新</button></div>';
}

function appSection(title: string, cat: string, list: App[], extra = ''): string {
  const xs = list.filter((a) => hit(a.name + a.sub));
  if (!xs.length && !extra) return '';
  return '<div class="sec"><h2>' + title + '</h2><span class="cat">' + cat + '</span></div><div class="apps">' + xs.map(appCard).join('') + extra + '</div>';
}

/* クラウドから開いたプロジェクトの、元の保存場所（Matsuko Editor が記す：core/deskSrc.ts） */
function srcName(dir?: string): string {
  let x: string | null = null; try { x = localStorage.getItem(DESK_SRC_KEY); } catch { x = null; }
  const s = (dir && parseDesk(x)[dir]?.src.slice(0, 3)) || '';
  return s === 'gd:' ? 'Google ドライブ' : s === 'od:' ? 'OneDrive' : s === 'tm:' ? 'チームの保存先' : '';
}
function files(max: number): string {
  const xs = st.recent.filter((r) => (!st.only || r.app === st.only) && hit(r.name));
  if (!xs.length) return '<div class="empty">' + (st.q ? '見つかりません' : 'まだありません') + '</div>';
  return '<div class="files">' + xs.slice(0, max).map((r) => {
    const i = st.recent.indexOf(r), ed = r.app === 'editor';
    return (ed && r.dir ? (c: string) => withMore(c, 'r:' + i, r.name) : (c: string) => c)('<button class="file" data-r="' + i + '" title="' + h(ed ? r.dir || r.name : r.name) + '"><div class="th" style="background:' + h(ed && r.dir ? imgBg(st.th['dir:' + r.dir], thumb(r.name, r.app)) : thumb(r.name, r.app)) + '"><span class="lg ' + (ed ? 'me' : 'sw') + '">' + (ed ? 'M' : 'S') + '</span>' +
      (r.pct != null ? '<span class="pg"><i style="width:' + r.pct + '%"></i></span>' : '') + '</div><div class="nm">' + h(r.name) + '</div><div class="mt">' + (ed ? srcName(r.dir) || 'Matsuko Editor' : 'Scenario Writer') + '・' + when(r.mt) + (r.pct != null ? '・' + r.pct + '%' : '') + '</div></button>');
  }).join('') + '</div>';
}

function cloud(max: number): string {
  const c = st.cloud;
  if (!c) return '';
  const cat = c.dir ? (c.service ? SERVICE[c.service] || c.service : 'フォルダー') : '';
  const head = '<div class="sec"><h2>クラウド</h2>' + (cat ? '<span class="cat" title="' + h(c.dir || '') + '">' + h(cat) + '</span>' : '') + '</div>';
  if (!c.dir && st.croot === 'od:') {
    if (cloudUser('od') && st.odp.length) return '';
    return '<div class="sec"><h2>クラウド</h2><span class="cat">OneDrive</span></div><div class="empty">' + (cloudUser('od') ? 'まだありません' : '接続されていません<button class="b" data-a="odcon">接続</button>') + '</div>';
  }
  if (!c.dir && st.croot === 'gd:') {
    if (gaState() === 'ok' && st.gdp.length) return '';
    return '<div class="sec"><h2>クラウド</h2><span class="cat">Google ドライブ</span></div><div class="empty">' + (gaState() === 'ok' ? 'まだありません' : '接続されていません<button class="b" data-a="gdcon">接続</button>') + '</div>';
  }
  if (!c.dir) return head + '<div class="empty">保存先が選ばれていません<button class="b" data-go="account">保存先を選ぶ</button></div>';
  const xs = c.projects.filter((p) => hit(p.name));
  if (!xs.length) return head + '<div class="empty">' + (st.q ? '見つかりません' : 'まだありません') + '</div>';
  return head + '<div class="files">' + xs.slice(0, max).map((p) => {
    const i = c.projects.indexOf(p);
    const who = p.locked_by ? (p.locked_by.user || '') + (p.locked_by.host ? '（' + p.locked_by.host + '）' : '') : '';
    return withMore('<button class="file" data-pkg="' + i + '" title="' + h(p.path) + '"><div class="th" style="background:' + h(imgBg(st.th['pkg:' + p.path], thumb(p.name, 'editor'))) + '"><span class="lg me">M</span>' +
      (p.locked_by || p.conflicts ? '<span class="cbs">' + (p.locked_by ? '<span class="cbadge" title="' + h(who + ' が編集中') + '">編集中</span>' : '') +
        (p.conflicts ? '<span class="cbadge wn" title="競合したコピー ' + p.conflicts + ' 件">競合 ' + p.conflicts + '</span>' : '') + '</span>' : '') + '</div>' +
      '<div class="nm">' + h(p.name) + '</div><div class="mt">' + (who ? h(who) + ' が編集中' : 'Matsuko Editor') + '・' + when(p.mt) + '</div></button>', 'pkg:' + i, p.name);
  }).join('') + '</div>';
}

/* チームで共有された Matsuko Editor のプロジェクト（段階 4）。Google ドライブはアプリで、OneDrive はブラウザ版で開く */
function shareSec(max: number): string {
  const xs = st.esh.filter((p) => hit(p.name) || hit(p.pjName));
  if (!xs.length || !me()) return '';
  return '<div class="sec"><h2>チームで共有</h2><span class="cat">Matsuko Editor</span></div><div class="files">' + xs.slice(0, max).map((p) => {
    const nm = p.name.replace(/\.matsuko$/i, '');
    const card = ('<button class="file" data-esh="' + st.esh.indexOf(p) + '" title="' + h(nm) + '"><div class="th" style="background:' + h(imgBg(st.th[shareKey(p)], thumb(nm, 'editor'))) + '"><span class="lg me">M</span></div>' +
      '<div class="nm">' + h(nm) + '</div><div class="mt">' + h(shareMeta(p)) + '・' + when(p.saved || p.at) + '</div></button>');
    return p.prov === 'tm' ? card : withMore(card, 'esh:' + st.esh.indexOf(p), nm);
  }).join('') + '</div>';
}
function pvSec(max: number): string { return odSec(max) + gdSec(max); }
function odSec(max: number): string {
  const xs = st.odp.filter((p) => hit(p.name));
  if (!xs.length) return '';
  return '<div class="sec"><h2>クラウド</h2><span class="cat">OneDrive</span></div><div class="files">' + xs.slice(0, max).map((p) => {
    const nm = p.name.replace(/\.matsuko$/i, '');
    return withMore('<button class="file" data-odp="' + h(p.id) + '" title="' + h(nm) + '"><div class="th" style="background:' + h(imgBg(st.th['od:' + p.id], thumb(nm, 'editor'))) + '"><span class="lg me">M</span></div>' +
      '<div class="nm">' + h(nm) + '</div><div class="mt">OneDrive・' + when(p.mt) + '</div></button>', 'odp:' + p.id, nm);
  }).join('') + '</div>';
}
function gdSec(max: number): string {
  const xs = st.gdp.filter((p) => hit(p.name));
  if (!xs.length) return '';
  return '<div class="sec"><h2>クラウド</h2><span class="cat">Google ドライブ</span></div><div class="files">' + xs.slice(0, max).map((p) => {
    const nm = p.name.replace(/\.matsuko$/i, '');
    return withMore('<button class="file" data-gdp="' + h(p.id) + '" title="' + h(nm) + '"><div class="th" style="background:' + h(imgBg(st.th['gd:' + p.id], thumb(nm, 'editor'))) + '"><span class="lg me">M</span></div>' +
      '<div class="nm">' + h(nm) + '</div><div class="mt">Google ドライブ・' + when(p.mt) + '</div></button>', 'gdp:' + p.id, nm);
  }).join('') + '</div>';
}
/* カードの「…」：複製・削除（ごみ箱へ） */
const errMsg = (x: unknown) => String((x as Error)?.message || x).replace(/^Error: /, '');
async function more(btn: HTMLElement): Promise<void> {
  const key = btn.dataset.more || '', i = key.indexOf(':'), kind = key.slice(0, i), v = key.slice(i + 1);
  let name = '', del = 'ごみ箱に入れる', ask = 'ごみ箱に入れますか？', done = 'ごみ箱に入れました', msg = 'ごみ箱に入れます。あとで元に戻せます。';
  let copy: () => Promise<unknown>, trash: () => Promise<unknown>, after: () => unknown;
  if (kind === 'r') {
    const x = st.recent[+v]; if (!x || !x.dir) return; name = x.name;
    copy = () => invoke('project_copy', { dir: x.dir }); trash = () => invoke('project_trash', { dir: x.dir }); after = loadRecent;
  } else if (kind === 'pkg') {
    const x = st.cloud?.projects[+v]; if (!x) return; name = x.name;
    copy = () => invoke('cloud_pkg_copy', { path: x.path }); trash = () => invoke('cloud_pkg_trash', { path: x.path }); after = loadCloud;
  } else if (kind === 'odp') {
    const x = st.odp.find((p) => p.id === v); if (!x) return; name = x.name.replace(/\.matsuko$/i, '');
    copy = () => cloudProjCopy('od', x.id, copyFileName(x.name, st.odp.map((p) => p.name)), '');
    trash = () => cloudProjTrash('od', x.id); after = loadOd; msg = 'OneDrive のごみ箱に入れます。あとで元に戻せます。';
  } else if (kind === 'gdp') {
    const x = st.gdp.find((p) => p.id === v); if (!x) return; name = x.name.replace(/\.matsuko$/i, '');
    copy = () => cloudProjCopy('gd', x.id, copyFileName(x.name, st.gdp.map((p) => p.name)), '');
    trash = () => cloudProjTrash('gd', x.id); after = loadGd; msg = 'Google ドライブのごみ箱に入れます。あとで元に戻せます。';
  } else if (kind === 'esh') {
    const x = st.esh[+v]; if (!x) return; name = x.name.replace(/\.matsuko$/i, '');
    copy = () => cloudProjCopy(x.prov, x.fid, copyFileName(x.name, []), x.drive || '');
    trash = () => api('p/' + encodeURIComponent(x.pj) + '/edshare', { op: 'del', prov: x.prov, fid: x.fid });
    after = loadTeam; del = '共有をやめる'; ask = '共有をやめますか？'; done = '共有をやめました'; msg = 'チームでの共有をやめます。クラウドのファイルは消えません。';
  } else if (kind === 'team') {
    const x = st.team.find((p) => p.id === v); if (!x) return; name = x.name;
    copy = () => api('projects/' + encodeURIComponent(x.id) + '/copy', {}); trash = () => api('projects/' + encodeURIComponent(x.id) + '/delete', {});
    after = loadTeam; del = '削除'; ask = '削除しますか？'; done = '削除しました'; msg = 'メンバー全員の一覧から消えます。元に戻せません。';
  } else return;
  const act = await moreMenu(btn, [{ act: 'copy', label: '複製' }, { act: 'del', label: del + '…', danger: true }]);
  if (act === 'copy') {
    note('複製しています…');
    try { await copy(); note('「' + name + '」を複製しました'); } catch (x) { note('複製できませんでした：' + errMsg(x)); return; }
  } else if (act === 'del') {
    if (!(await confirmBox('「' + name + '」を' + ask, msg, del))) return;
    try { await trash(); note(done); } catch (x) { note(errMsg(x)); return; }
  } else return;
  await after();
}
async function loadGd(): Promise<void> {
  await cloudCfg(SITE + 'api/');
  if (!cloudOn('gd') || gaState() !== 'ok') { if (st.gdp.length) { st.gdp = []; render(); } return; }
  try { st.gdp = await cloudProjects('gd'); } catch { st.gdp = []; }
  loadThumbs();
  render();
}

function seg(): string {
  const b = (v: typeof st.only, t: string) => '<button data-only="' + v + '" aria-pressed="' + (st.only === v) + '">' + t + '</button>';
  return '<div class="seg" role="group" aria-label="アプリで絞り込む">' + b('', 'すべて') + b('editor', 'Matsuko Editor') + b('scenario', 'Scenario Writer') + '</div>';
}

function home(): string {
  return '<h1>ホーム</h1>' + invNote(st.inv) +
    appSection('アプリ', 'デスクトップ版', DESK, updNote()) +
    appSection('Web 版', 'ブラウザで開く', WEB) +
    '<div class="sec"><h2>最近のプロジェクト</h2>' + seg() + '<button class="lk" data-go="projects">すべて表示</button></div>' + files(10) + team(8) + shareSec(10) + cloud(10) + pvSec(10);
}

function apps(): string {
  return '<h1>アプリ</h1>' + appSection('デスクトップ版', 'このパソコンに入っているアプリ', DESK, updNote()) + appSection('Web 版', 'ブラウザで開く', WEB);
}

function projects(): string {
  return '<h1>プロジェクト</h1><div class="sec">' + seg() + '</div>' + files(200) + team(500) + shareSec(500) + cloud(500) + pvSec(500);
}

function update(): string {
  const u = st.upd;
  let t = '', ds = '現在のバージョン：' + h(st.ver), btn = '';
  if (!u.enabled) t = '更新の確認はできません';
  else if (u.state === 'checking') t = '確認中…';
  else if (u.state === 'none') { t = '最新バージョンです'; btn = '<button class="b" data-a="check">もう一度確認</button>'; }
  else if (u.state === 'error') { t = '確認できませんでした'; ds = h(u.err); btn = '<button class="b" data-a="check">もう一度確認</button>'; }
  else if (u.state === 'found' && u.found) { t = 'Alpha ' + h(u.found.version) + ' があります'; ds = '3 つのアプリがまとめて新しくなります'; btn = '<button class="b pri" data-a="install">すべて更新</button>'; }
  else if (u.state === 'installing') {
    const p = Math.round(u.p * 100);
    t = '更新しています… ' + p + '%';
    btn = '<span class="prog" role="progressbar" aria-label="更新の進み具合" aria-valuenow="' + p + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + p + '%"></i></span>';
  } else { t = '更新'; btn = '<button class="b" data-a="check">確認</button>'; }
  const next = u.state === 'found' && u.found ? h(st.ver) + ' → ' + h(u.found.version) : h(st.ver);
  const chip = u.state === 'found' ? '<span class="chip up">更新があります</span>' : u.state === 'none' ? '<span class="chip">最新</span>' : '';
  const rows = [['me', 'M', 'Matsuko Editor'], ['sw', 'S', 'Scenario Writer'], ['po', 'P', 'Yahibo Studio']].map((a) =>
    '<div class="urow">' + (a[0] === 'po' ? logo('l', 'width:40px;height:40px') : '<span class="lg l ' + a[0] + '" style="width:40px;height:40px;font-size:20px">' + a[1] + '</span>') + '<div class="grow"><div class="nm">' + a[2] + '</div><div class="ds">' + next + '</div></div>' + chip + '</div>').join('');
  const notes = u.state === 'found' && u.found?.notes ? '<div class="sec"><h2>' + h(u.found.version) + ' の内容</h2></div><pre class="card notes">' + h(u.found.notes) + '</pre>' : '';
  return '<h1>更新</h1><div class="hero"><span class="lg l po">↑</span><div class="grow"><div class="t">' + t + '</div><div class="ds">' + ds + '</div></div>' + btn + '</div>' +
    '<div class="sec"><h2>入っているアプリ</h2></div><div class="card">' + rows + '</div>' + notes;
}

function ask(): string {
  if (!st.upd.ask) return '';
  return '<div class="ov"><div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT"><b id="dlgT">更新してアプリを再起動しますか？</b>' +
    '<p>Matsuko Editor・Scenario Writer・Yahibo Studio をすべて閉じてから更新します。</p>' +
    '<div class="r"><button class="b" data-a="cancel">キャンセル</button><button class="b pri" data-a="go">更新する</button></div></div></div>';
}

const teamEnv = (): TeamEnv => ({ api, me: () => ({ pid: me()?.pid || '', name: me()?.name || '' }), site: SITE, c: { ov: 'ov', dlg: 'dlg', b: 'b', pri: 'pri', s: '' }, toast: miniToast, open: (id) => openTeam(id), changed: () => loadTeam() });
keepScroll({ screen: () => st.page + (st.page === 'team' ? '|' + teamView() : '') });
function render(): void {
  if (waitIme(render)) return;
  const app = document.getElementById('app') as HTMLElement;
  const had = document.activeElement?.id === 'q';
  beforeRender(app);
  const back = keepForm(app), backT = keepTeams(teamEnv);
  const nav = (id: Page, t: string) => '<button class="ni' + (st.page === id ? ' on' : '') + '"' + (st.page === id ? ' aria-current="page"' : '') + ' data-go="' + id + '">' + ICON[id] + t +
    (id === 'update' && found() ? '<span class="n" aria-label="新しいバージョンがあります">1</span>' : '') + '</button>';
  if (st.page === 'team' && (!me() || st.srv !== 'ok')) st.page = 'home';
  const body = st.page === 'team' ? teamPage() : st.page === 'home' ? home() : st.page === 'apps' ? apps() : st.page === 'projects' ? projects() : st.page === 'account' ? accountPage() : st.page === 'settings' ? settingsPage() : update();
  app.innerHTML =
    '<header class="top"><div class="hd">' + logo() + 'Yahibo Studio</div><label class="srch">' + ICON.search +
    '<input id="q" type="search" placeholder="アプリ・プロジェクトを検索" aria-label="アプリ・プロジェクトを検索" value="' + h(st.q) + '"></label><div class="ver acc"><span>バージョン ' + h(st.ver) + '</span>' + account() + HELP_BTN + '</div></header>' +
    '<div class="body"><nav class="nav">' + nav('home', 'ホーム') + nav('apps', 'アプリ') + nav('projects', 'プロジェクト') + (me() && st.srv === 'ok' ? teamNav(st.page === 'team', st.inv.length) : '') + nav('update', '更新') + nav('account', 'アカウント') + nav('settings', '設定') +
    '<div class="nh">アプリ</div>' + DESK.map((a) => '<button class="na" data-open="' + a.id + '" title="' + h(a.name) + ' を開く"><span class="lg s ' + a.cls + '">' + a.mark + '</span>' + h(a.name) + '</button>').join('') +
    '<span class="sp"></span></nav><main class="cont">' + body + '</main></div>' + ask() + projDlg() + loginDlg() + wlDlg();
  (window as unknown as { MTB?: { init(e: Element | null): void } }).MTB?.init(app.querySelector('header.top'));
  back(); backT(); flushScroll();
  afterRender(app, st.page);
  if (had) { const q = document.getElementById('q') as HTMLInputElement; q.focus({ preventScroll: true }); q.setSelectionRange(q.value.length, q.value.length); }
}

function check(): void {
  if (!st.upd.enabled) return;
  st.upd.state = 'checking'; render();
  invoke<Avail | null>('update_check').then((a) => {
    st.upd.found = a; st.upd.state = a ? 'found' : 'none'; render();
  }, (e) => { st.upd.state = 'error'; st.upd.err = String(e); render(); });
}

function loadCloud(): void {
  invoke<CloudList>('cloud_projects').then((c) => { st.cloud = c; render(); loadThumbs(); }, () => { st.cloud = null; });
}

/* 一覧のプロジェクトのサムネイルを読む（変わったときだけ描き直す） */
function loadThumbs(): void {
  const keys = st.recent.filter((r) => r.app === 'editor' && r.dir).map((r) => 'dir:' + r.dir)
    .concat((st.cloud?.projects || []).map((p) => 'pkg:' + p.path))
    .concat(st.gdp.map((p) => 'gd:' + p.id), st.odp.map((p) => 'od:' + p.id))
    .concat(st.esh.map(shareKey));
  if (!keys.length) return;
  const cloudKeys = keys.filter((k) => /^(gd|od):/.test(k));
  const srv = me() && cloudKeys.length ? api<{ thumbs: Record<string, string> }>('edthumbs', { keys: Array.from(new Set(cloudKeys)).slice(0, 100) }).then((j) => j.thumbs || {}, () => ({})) : Promise.resolve({} as Record<string, string>);
  Promise.all([invoke<Record<string, string>>('thumb_get', { keys }).catch(() => ({} as Record<string, string>)), srv]).then(([m, sv]) => {
    /* この PC のものを先に。ほかの PC・メンバーが保存したものはサーバーから */
    const o: Record<string, string> = Object.assign({}, sv, m || {});
    if (JSON.stringify(o) === JSON.stringify(st.th)) return;
    st.th = o; render();
  }).catch(() => {});
}
window.addEventListener('focus', () => { loadThumbs(); if (st.page === 'account' && me()) loadAcct(); });

function loadRecent(): void {
  invoke<{ dir: string; name: string; mt?: number | null }[]>('project_recent').catch(() => []).then((ed) => {
    const list: Recent[] = (ed || []).map((r) => ({ app: 'editor', name: r.name, dir: r.dir, mt: r.mt ?? null, pct: null }));
    st.recent = list.concat(scenarioProjects(localStorage)).sort((a, b) => (b.mt || 0) - (a.mt || 0));
    render(); loadThumbs();
  });
}

document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  /* アカウントのメニューは、外を押したら閉じる */
  if (st.um && !t.closest('.um') && !t.closest('[data-a="umenu"]')) { st.um = false; render(); if (!t.closest('[data-go],[data-a]')) return; }
  const o = t.closest('[data-open]') as HTMLElement | null;
  if (o) { invoke('app_open', { name: o.dataset.open }).catch((x) => alert(String(x))); return; }
  const w = t.closest('[data-web]') as HTMLElement | null;
  if (w) { invoke('app_open_web', { url: w.dataset.web }).catch((x) => alert(String(x))); return; }
  const f = t.closest('[data-only]') as HTMLElement | null;
  if (f) { st.only = (f.dataset.only || '') as typeof st.only; render(); return; }
  const g = t.closest('[data-go]') as HTMLElement | null;
  if (g) { if (g.dataset.go === 'team') teamReset(); st.page = g.dataset.go as Page; st.um = false; st.msg = ''; render(); if (st.page === 'account') { loadSave(); if (me()) loadAcct(); } return; }
  const mb = t.closest('[data-more]') as HTMLElement | null;
  if (mb) { e.preventDefault(); more(mb); return; }
  const tp = t.closest('[data-tp]') as HTMLElement | null;
  if (tp) { openTeam(tp.dataset.tp || ''); return; }
  /* サイトへのリンク（ようこそ画面の使い方など）は、いつものブラウザーで開く */
  const ln = t.closest('a[href^="' + SITE + '"]') as HTMLAnchorElement | null;
  if (ln) { e.preventDefault(); openSite(ln.href.slice(SITE.length)); return; }
  const es = t.closest('[data-esh]') as HTMLElement | null;
  if (es) {
    const x = st.esh[+(es.dataset.esh || 0)];
    if (x && x.prov === 'tm') invoke('app_open_gd', { id: 'tm:' + x.fid, name: 'tm:' + x.pj }).catch((y) => alert(String(y)));
    else if (x && x.prov === 'gd') invoke('app_open_gd', { id: x.fid, name: 'share:' + x.pj }).catch((y) => alert(String(y)));
    else if (x) openSite('editor/?share=' + encodeURIComponent(x.pj) + '&cloud=od&id=' + encodeURIComponent(x.fid));
    return;
  }
  const op = t.closest('[data-odp]') as HTMLElement | null;
  if (op) {
    const x = st.odp.find((p) => p.id === op.dataset.odp);
    if (x) invoke('app_open_gd', { id: 'od:' + x.id, name: x.name }).catch((y) => alert(String(y)));
    return;
  }
  const gp = t.closest('[data-gdp]') as HTMLElement | null;
  if (gp) {
    const x = st.gdp.find((p) => p.id === gp.dataset.gdp);
    if (x) invoke('app_open_gd', { id: x.id, name: x.name }).catch((y) => alert(String(y)));
    return;
  }
  const k = t.closest('[data-pkg]') as HTMLElement | null;
  if (k) {
    const x = st.cloud?.projects[+(k.dataset.pkg || 0)];
    if (x) invoke('app_open_package', { path: x.path }).catch((y) => alert(String(y)));
    return;
  }
  const r = t.closest('[data-r]') as HTMLElement | null;
  if (r) {
    const x = st.recent[+(r.dataset.r || 0)];
    if (!x) return;
    if (x.app === 'editor') invoke('app_open_project', { dir: x.dir }).catch((y) => alert(String(y)));
    else { try { localStorage.setItem('ysw.openLocal', '1'); } catch { /* 保存できない */ } invoke('app_open_scenario', { url: 'local' }).catch((y) => alert(String(y))); }
    return;
  }
  const ab = t.closest('[data-a]') as HTMLElement | null;
  const a = ab?.dataset.a, v = ab?.dataset.v || '';
  if (a === 'umenu') { st.um = !st.um; render(); return; }
  if (settingsAction(a, v)) { render(); return; }
  if (a === 'wl-open') { st.wl = 'intro'; render(); return; }
  if (a === 'wl-close') { wlClose(); return; }
  if ((a === 'wl-next' || a === 'wl-back') && st.wl) { const n = wlMove(wlStepsNow(), st.wl, a === 'wl-next' ? 1 : -1); if (n) { st.wl = n; render(); } else wlClose(); return; }
  if (a === 'wl-cloud') { if (v === 'gd:' && gaState() !== 'ok') gdConnect(); else if (v === 'od:' && !cloudUser('od')) odConnect(); else setRoot(v); return; }
  if (a === 'wl-login') { wlClose(); desktopLogin((v || provs()[0]) as Prov); return; }
  if (a === 'pnew' || a === 'pjoin') { st.pdlg = a === 'pnew' ? 'new' : 'join'; st.err = ''; st.busy = false; render(); (document.getElementById('p1') as HTMLInputElement | null)?.focus(); return; }
  if (a === 'pcancel') { st.pdlg = ''; render(); return; }
  if (a === 'login') { st.dlg = 'login'; st.err = ''; render(); return; }
  if (a === 'lcancel') { st.dlg = ''; st.code = ''; clearTimeout(POLL); render(); return; }
  if (a === 'auth') { desktopLogin(v as Prov); return; }
  if (a === 'reopen') { if (st.code) openSite('app/?desk=' + st.code + '&prov=' + st.prov); return; }
  if (a === 'help') { openSite('guide/portal/#login'); return; }
  if (a === 'site') { openSite(v); return; }
  if (a === 'signup') { const p = provs()[0]; if (p) desktopLogin(p); return; }
  if (a === 'link') { openSite('app/?acct=1'); return; }
  if (a === 'croot') { setRoot(v); return; }
  if (a === 'gdcon') { gdConnect(); return; }
  if (a === 'gdcx') { st.gdc = ''; render(); return; }
  if (a === 'odcon') { odConnect(); return; }
  if (a === 'odcx') { st.odc = ''; render(); return; }
  if (a === 'cpick') { invoke<string | null>('sys_pick_folder', { title: 'プロジェクトの保存先' }).then((p) => { if (p) setRoot(p); }); return; }
  if (a === 'unlink' || a === 'uncloud') {
    st.msg = '';
    const p = a === 'unlink' ? api<{ account: Account }>('account/unlink', { prov: v }) : api<{ account: Account }>('account', { cloud: { [v]: null } });
    p.then((j) => { setAcct(j.account); render(); }, (x: Error) => { st.msg = x.message; render(); });
    return;
  }
  if (a === 'logout') {
    st.um = false;
    api('logout', {}).catch(() => null).then(() => { setMe(null); st.acct = null; st.team = []; st.inv = []; if (st.page === 'account') st.page = 'home'; render(); });
    return;
  }
  if (a === 'check') check();
  else if (a === 'install') { st.upd.ask = true; render(); (document.querySelector('[data-a="go"]') as HTMLElement | null)?.focus(); }
  else if (a === 'cancel') { st.upd.ask = false; render(); }
  else if (a === 'go') {
    st.upd.ask = false; st.upd.state = 'installing'; st.upd.p = 0; render();
    invoke('update_install').catch((x) => { st.upd.state = 'error'; st.upd.err = String(x); render(); });
  }
});
document.addEventListener('submit', (e) => {
  if ((e.target as HTMLElement).closest('form[data-f="pj"]')) {
    e.preventDefault();
    const v1 = (document.getElementById('p1') as HTMLInputElement).value.trim(), v2 = (document.getElementById('p2') as HTMLInputElement).value.trim();
    if (!v1 || !v2) return;
    const isNew = st.pdlg === 'new', tm = isNew ? teamVal() : '';
    st.busy = true; st.err = ''; render();
    (tm ? api<{ id: string }>('projects', { name: v1, team: tm, init: true }) : isNew ? api<{ id: string }>('projects', { name: v1, me: v2 }) : api<{ id: string }>('join', { code: v1, name: v2 })).then((j) => {
      st.busy = false; st.pdlg = ''; render(); loadTeam();
      openTeam(j.id, isNew && !tm ? '&new=1&t=' + encodeURIComponent(v1) : '');
    }, (x: Error) => { st.busy = false; st.err = x.message; render(); });
    return;
  }
  const f = (e.target as HTMLElement).closest('form[data-f="name"]');
  if (!f) return;
  e.preventDefault();
  const name = (document.getElementById('an') as HTMLInputElement).value.trim();
  if (!name) return;
  st.busy = true; st.msg = ''; render();
  api<{ account: Account }>('account', { name }).then((j) => { setAcct(j.account); st.busy = false; st.msg = '保存しました'; render(); }, (x: Error) => { st.busy = false; st.msg = x.message; render(); });
});
document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'q') { st.q = t.value; render(); }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (st.upd.ask) { st.upd.ask = false; render(); }
  else if (st.um) { st.um = false; render(); }
  else if (st.dlg) { st.dlg = ''; st.code = ''; clearTimeout(POLL); render(); }
  else if (st.pdlg) { st.pdlg = ''; render(); }
  else if (st.wl) wlClose();
});

listen<{ p: number; done?: boolean }>('update-progress', (e) => { if (st.upd.state === 'installing') { st.upd.p = e.payload.p; render(); } }).catch(() => {});
/* ほかの窓（Scenario Writer）が保存したら、一覧を取り直す */
addEventListener('storage', () => loadRecent());
addEventListener('focus', () => { loadRecent(); loadCloud(); loadSave(); loadGd(); loadOd(); adopt().then((n) => { if (n) { render(); loadAcct(); } loadTeam(); }); });

Promise.all([invoke<{ enabled: boolean; current: string }>('update_info').catch(() => null)]).then(([info]) => {
  if (info) { st.ver = info.current; st.upd.enabled = info.enabled; }
  render(); loadRecent(); loadCloud(); loadSave(); check();
  fetch(API + 'ping', { cache: 'no-store' }).then((r) => r.json().then((j) => { st.cfg = j; st.srv = r.ok && j.ok ? 'ok' : 'none'; }), () => { st.srv = 'none'; }).then(() => adopt()).then(() => { st.wl = wlStart(wlSaved(), ''); render(); loadAcct(); loadTeam(); loadGd(); loadOd(); });
});
