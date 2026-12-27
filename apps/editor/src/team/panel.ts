/* ================================================================
   チームの管理（内部の docs/team-member-plan.md の TM1）
   Yahibo Studio のどのアプリでも、同じ画面を使う：
   - ホーム（portal/）・Media Browser（media/）・Matsuko Editor（ui/teamMng.ts）は、この部品を読み込む
   - Scenario Writer（1 枚の HTML）は、サイトの /team-ui.js（scripts/build-team.mjs が作る）を使う
   アプリごとの違い（通信・見た目のクラス・開き方）は TeamEnv で受け取る。書いてよいかを確かめるのはサーバー
   ================================================================ */
import css from './panel.css?inline';
import { googleCode } from './gconnect';

export interface TeamPj { id: string; name: string; created: number; edited?: number; roles: string[]; members: number; team: string; teamName: string; store?: string }
export interface TeamEnv {
  /** 失敗したら Error を投げる */
  api(path: string, body?: unknown): Promise<any>;
  me(): { pid: string; name: string };
  site: string;
  /** アプリの見た目のクラス */
  c: { ov: string; dlg: string; b: string; pri: string; s: string };
  toast(t: string): void;
  /** 台本を開く（href があれば、リンクにする） */
  href?(id: string): string;
  open?(id: string): void;
  /** チームの中が変わった（一覧の読み直し）。store：保存先が変わった */
  changed?(id: string, store?: boolean): void;
  /** Matsuko Editor：台本をプロジェクトに紐づける */
  link?: { cur(): string; set(p: { id: string; name: string }): void };
  /** 保存先に Google ドライブを接続できるとき */
  connect?(id: string): Promise<unknown>;
}
export interface Team { id: string; name: string; roles: string[]; members: number; store: string; pjs: TeamPj[] }

export const ROLES = ['管理者', '講師・ディレクター', '企画担当', '台本担当', '素材担当', '編集担当', '音声担当', '確認担当', '閲覧者'];
const DOES: Record<string, string> = { '管理者': 'すべて', '講師・ディレクター': '担当・進捗、メモ', '企画担当': '企画書、構成、キャスト、メモ', '台本担当': '構成、キャスト、絵コンテ、台本、メモ', '素材担当': 'メモ', '編集担当': 'メモ', '音声担当': 'メモ', '確認担当': '担当・進捗、メモ', '閲覧者': '閲覧のみ' };
const COLORS = ['#e5484d', '#3e9b4f', '#0090ff', '#f76b15', '#8e4ec6', '#12a594', '#d6409f', '#ad7f58'];
const h = (s: unknown) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const msg = (e: unknown) => String((e as Error)?.message || e).replace(/^Error: /, '');

/** サーバーの一覧（プロジェクトごと）を、チームごとにまとめる。前のサーバーの返事（team がない）は、プロジェクトがそのままチーム */
export function groupTeams(list: Partial<TeamPj>[]): Team[] {
  const o = new Map<string, Team>();
  for (const x of list || []) {
    if (!x || !x.id) continue;
    const p = { ...x, name: x.name || '無題のプロジェクト', roles: x.roles || [], members: x.members || 1, created: x.created || 0, team: x.team || x.id, teamName: x.teamName || x.name || '無題のチーム' } as TeamPj;
    const t = o.get(p.team);
    if (t) { t.pjs.push(p); if (p.store) t.store = p.store; } else o.set(p.team, { id: p.team, name: p.teamName, roles: p.roles, members: p.members, store: p.store || '', pjs: [p] });
  }
  for (const t of o.values()) t.pjs.sort((a, b) => (b.edited || b.created) - (a.edited || a.created));
  return [...o.values()];
}
/** 選ぶ欄などに出す名前：チームに 1 つだけで名前も同じなら、プロジェクトの名前だけ */
export const pjLabel = (p: { name: string; team?: string; teamName?: string }) => (p.teamName && p.teamName !== p.name ? p.teamName + ' › ' + p.name : p.name);
export const canMake = (t: { roles: string[] }) => t.roles.includes('管理者') || t.roles.includes('企画担当');
export const inviteText = (name: string, code: string, site: string) => '「' + name + '」に招待します。\n' + site.replace(/\/$/, '') + '/ を開いてログインし、「招待コードで参加」で次のコードを入力してください。\n招待コード：' + code;
export function copyText(t: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(t);
  return Promise.reject(new Error('copy'));
}

interface Mem { uid?: string; name?: string; roles?: string[]; joined?: number }
type View = 'load' | 'err' | 'list' | 'team' | 'new' | 'join' | 'pj' | 'inv' | 'ask' | 'me' | 'code' | 'mat';
/** 通知の表示がないアプリ（ホーム）用 */
export function miniToast(t: string): void {
  let d = document.getElementById('ytmSt'); if (!d) { d = document.createElement('div'); d.id = 'ytmSt'; d.setAttribute('role', 'status'); document.body.appendChild(d); }
  d.textContent = t; d.className = 'on'; clearTimeout(MT); MT = setTimeout(() => { d!.className = ''; }, 2600);
}
let MT: ReturnType<typeof setTimeout> | undefined;
/* BOX：ダイアログ（またはページの中の、いま操作する部分）。PG：ページとして出しているときの入れ物（ホーム）。
   ページでは、一覧とチームの中身はページに、作成・参加・確認などの短い画面だけをダイアログに出す */
let PG: HTMLElement | null = null;
let E: TeamEnv, BOX: HTMLElement | null = null, BACK: Element | null = null;
let V: View = 'load', ERR = '', PICK = false, BUSY = false, ED = '', N = 0;
let L: Team[] | null = null, T: { id: string; name: string; code: string; mem: Record<string, Mem>; inv: Inv[]; st?: Store } | null = null;
/* チームの保存先（TM4）。quota：空き容量（lost：接続が切れている）。stores：前に自分が接続した Google ドライブ */
interface Store { store?: { email?: string } | null; quota?: { limit: number; used: number; lost?: boolean } | null; stores?: string[]; recent?: Mat[] }
/** チームの素材（サーバーの tmedia・最近の素材） */
export interface Mat { id: string; name: string; size: number; at: number; by: string; kd: string }
/* 素材の名前を選ぶ画面（Scenario Writer の制作メモ） */
let ML: Mat[] | null = null, MQ = '', MPICK: ((name: string) => void) | null = null;
const matRow = (x: Mat, pick: boolean) => '<div class="ytm-r"><div class="ytm-n"><b data-noi18n>' + h(x.name) + '</b><span class="ytm-mu">' + (x.by ? '<span data-noi18n>' + h(x.by) + '</span>　' : '') + h(new Date(x.at).toLocaleDateString('ja-JP')) + '</span></div>' + (pick ? btn('選択', 'mpick', x.name, 's') : '') + '</div>';
const matList = () => { const w = MQ.trim().toLowerCase(), v = (ML || []).filter((x) => x.name.toLowerCase().includes(w)); return !ML ? '<p class="ytm-mu">読み込んでいます…</p>' : v.length ? '<div class="ytm-l">' + v.slice(0, 200).map((x) => matRow(x, true)).join('') + '</div>' : '<p class="ytm-mu">' + (w ? '該当する素材はありません' : 'チームの素材はありません') + '</p>'; };
let SV: string[] = [];
/* 招待（TM3）。INV：自分に届いている招待。IV：これから招待する人（作成・招待の画面） */
interface Inv { uid: string; name: string; roles: string[] }
let INV: { team: string; name: string; by: string; roles: string[] }[] = [];
let IV: Inv[] = [], MATES: { uid: string; name: string }[] | null = null;
let Q: { t: string; m: string; yes: string; go: () => void } | null = null;

const has = (m: Mem | undefined, r: string) => !!m && (m.roles || []).includes(r);
const isAcct = () => /^(ms|ya)_/.test(E.me().pid);
const mine = () => T?.mem[E.me().pid];
const ko = (t: Team | null | undefined) => t?.pjs || [];
const cur = () => (L || []).find((t) => t.id === T?.id) || null;
const btn = (label: string, a: string, v = '', k = '') => '<button type="button" class="' + E.c.b + (k === 'pri' ? ' ' + E.c.pri : k === 's' ? ' ' + E.c.s + ' ytm-s' : '') + '" data-ytm="' + a + '"' + (v ? ' data-v="' + h(v) + '"' : '') + '>' + h(label) + '</button>';
const field = (id: string, label: string, v = '', x = '') => '<label class="ytm-f"><span>' + h(label) + '</span><input id="' + id + '" maxlength="' + (id === 'ytmCode' ? 400 : 80) + '" autocomplete="off" value="' + h(v) + '"' + x + '></label>';
const when = (t?: number) => (t ? new Date(t).toLocaleDateString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric' }) : '');

/** 今の画面（スクロールの位置を保ってよいかの見分けに使う） */
export const teamView = (): string => V + (T ? ':' + T.id : '');
const inPage = () => !!PG && ['load', 'err', 'list', 'team'].includes(V);
function frame(title: string, body: string, foot: string, w = 600): void {
  if (PG) {
    if (inPage()) { if (BOX !== PG) { BOX?.remove(); BOX = PG; } } else if (!BOX || BOX === PG) { BACK = document.activeElement; BOX = box(E.c.ov + ' ytm'); document.body.appendChild(BOX); }
  }
  if (!BOX) return;
  const a = document.activeElement as HTMLElement | null, key = a && BOX.contains(a) ? a.dataset.ytm ? '[data-ytm="' + a.dataset.ytm + '"]' + (a.dataset.v ? '[data-v="' + CSS.escape(a.dataset.v) + '"]' : '') : a.id ? '#' + a.id : '' : '';
  const top = BOX.querySelector('.ytm-b')?.scrollTop || 0, same = BOX.dataset.v === V;
  /* 開く動きは、最初の 1 回だけ */
  const moved = !!BOX.dataset.v;
  BOX.dataset.v = V;
  if (inPage()) {
    const at = scroller(PG!), y = at?.scrollTop || 0;
    BOX.innerHTML = '<h1>' + h(V === 'team' ? 'チームの管理' : 'チーム') + '</h1>' + (foot ? '<div class="phacts">' + foot + '</div>' : '') + body;
    if (same) { if (at) at.scrollTop = y; if (key) BOX.querySelector<HTMLElement>(key)?.focus({ preventScroll: true }); } else if (at) at.scrollTop = 0;
    return;
  }
  BOX.innerHTML = '<div class="' + E.c.dlg + ' ytm-d' + (moved ? ' ytm-n0' : '') + '" role="dialog" aria-modal="true" aria-labelledby="ytmT" style="width:' + w + 'px"><h2 id="ytmT">' + h(title) + '</h2><div class="ytm-b">' + body + '</div><div class="ytm-ft">' + foot + '</div></div>';
  if (same) { const b = BOX.querySelector('.ytm-b'); if (b) b.scrollTop = top; }
  const f = (same && key && BOX.querySelector<HTMLElement>(key)) || BOX.querySelector<HTMLElement>('input:not([type=checkbox]):not([data-name])') || BOX.querySelector<HTMLElement>('.ytm-ft button:last-child');
  f?.focus(); if (!same && f instanceof HTMLInputElement) f.select();
}
/** ページの、スクロールする要素 */
function scroller(e: HTMLElement): HTMLElement | null { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return document.scrollingElement as HTMLElement | null; }
const err = () => '<p class="ytm-er" role="alert">' + h(ERR) + '</p>';
function draw(): void {
  if (!BOX) return;
  if (V === 'load') return frame(PICK ? 'プロジェクトを選ぶ' : 'チームの管理', '<p class="ytm-mu">読み込んでいます…</p>', PG ? '' : btn('閉じる', 'close'));
  if (V === 'err') return frame('チームの管理', '<p class="ytm-er">チームを読み込めませんでした：' + h(ERR) + '</p>', PG ? btn('チームの一覧', 'list') : btn('閉じる', 'close', '', 'pri'));
  if (V === 'mat') return frame('チームの素材を選ぶ', '<label class="ytm-f"><span>素材を検索</span><input id="ytmMq" type="search" autocomplete="off" value="' + h(MQ) + '"></label><div class="ytm-ml">' + matList() + '</div>' + err(), btn('キャンセル', 'close'), 520);
  if (V === 'list') return list();
  if (V === 'team') return team();
  if (V === 'ask' && Q) return frame(Q.t, '<p>' + h(Q.m) + '</p>', btn('キャンセル', 'team') + btn(Q.yes, 'yes', '', 'pri'), 440);
  if (V === 'code' && T) return frame('招待コード', '<div class="ytm-big">' + h(T.code) + '</div><p class="ytm-mu ytm-c">' + h(E.site.replace(/^https?:\/\//, '').replace(/\/$/, '')) + '</p>', btn('閉じる', 'team', '', 'pri'), 720);
  const nm = E.me().name || '', back = btn('キャンセル', V === 'pj' || V === 'me' || V === 'inv' ? 'team' : 'list');
  if (V === 'new') return frame('チームを作成', field('ytmTeam', 'チームの名前', '') + field('ytmPj', '最初のプロジェクトの名前', '新しいプロジェクト') + field('ytmName', '表示名', nm) + (isAcct() ? '<div class="ytm-f"><span>招待するメンバー（あとからでも招待できます）</span></div>' + ivBox() + '<div class="ytm-sv">' + svBody() + '</div>' : '') + err(), back + btn('作成', 'go', '', 'pri'), 520);
  if (V === 'inv') return frame('メンバーを招待', ivBox() + '<p class="ytm-mu">招待された人が「参加する」を押すと、「' + h(T?.name) + '」のメンバーになります。</p>' + err(), back + btn('招待する', 'go', '', 'pri'), 520);
  if (V === 'join') return frame('招待コードで参加', field('ytmCode', '招待コード', '', ' class="ytm-cd" autocapitalize="characters"') + field('ytmName', '表示名', nm) + '<p class="ytm-mu">参加すると、最初は閲覧者になります。</p>' + err(), back + btn('参加する', 'go', '', 'pri'), 440);
  if (V === 'pj') return frame('プロジェクトを作成', field('ytmPj', 'プロジェクトの名前', '新しいプロジェクト') + '<p class="ytm-mu">「' + h(T?.name) + '」のメンバー全員が使えます。</p>' + err(), back + btn('作成', 'go', '', 'pri'), 440);
  if (V === 'me') return frame('表示名を変更', field('ytmName', '表示名', mine()?.name || nm) + err(), back + btn('変更', 'go', '', 'pri'), 440);
}
/* 作成の画面：前に接続した Google ドライブがあるときだけ、チームの保存先を選べる */
const svBody = () => (SV.length ? '<label class="ytm-f"><span>チームの保存先</span><select id="ytmSto"><option value="">あとで決める</option>' + SV.map((x) => '<option value="' + h(x) + '" data-noi18n>Google ドライブ（' + h(x) + '）</option>').join('') + '</select></label>' : '');
/** 'cancel' は何も言わない。ポップアップが止められたときは知らせる */
const conErr = (e: unknown) => { const m = msg(e); if (m !== 'cancel') E.toast(m === 'popup' ? 'ポップアップを許可してください' : '接続できませんでした：' + m); };
/* ブラウザ版ならどのアプリでも接続できる（デスクトップ版はポップアップが使えない） */
const canCon = () => !!E.connect || location.origin === E.site.replace(/\/$/, '');
const stApi = (id: string, b: unknown) => E.api('p/' + encodeURIComponent(id) + '/tstore', b);
const gb = (n: number) => { const x = n / 1073741824; return (x >= 100 ? Math.round(x) : Math.max(0, Math.floor(x * 10) / 10)) + ' GB'; };
function storeBox(t: Team | null, adm: boolean): string {
  const s = T?.st, q = s?.quota, on = !!t?.store, con = (l: string, p = '') => (canCon() ? btn(l, 'conn', '', p || 's') : '');
  if (on) return '<div class="ytm-l"><div class="ytm-r"><div class="ytm-n"><b>Google ドライブ</b><span class="ytm-mu"><span data-noi18n>' + h(s?.store?.email || '') + '</span>' + (q && !q.lost && q.limit ? '　空き容量 ' + gb(q.limit - q.used) + '（全体 ' + gb(q.limit) + '）' : '') + '</span>' +
    (q?.lost ? '<span class="ytm-er">接続が切れています。' + (adm ? (canCon() ? '接続し直してください。' : 'ブラウザ版で接続し直してください。') : '管理者に、接続し直すように伝えてください。') + '</span>' : '') + '</div>' + (adm ? (q?.lost ? con('接続し直す') : '') + btn('接続を解除…', 'stoff', '', 's') : '') + '</div></div>';
  return '<div class="ytm-l"><div class="ytm-r"><div class="ytm-n"><span>まだありません</span><span class="ytm-mu">' + (adm ? '接続すると、動画のプロジェクトと素材をチームで共有できます。ファイルは、接続した人の Google ドライブに保存されます。' + (canCon() ? '' : '新しい接続は、ブラウザ版で行えます。') : '管理者が接続すると、動画のプロジェクトと素材をチームで共有できます。') + '</span></div>' +
    (adm ? (s?.stores || []).map((x) => '<button type="button" class="' + E.c.b + ' ' + E.c.s + ' ytm-s" data-ytm="stuse" data-v="' + h(x) + '"><span data-noi18n>' + h(x) + '</span>&nbsp;を使う</button>').join('') + con('Google ドライブを接続') : '') + '</div></div>';
}
/** 保存先の状態は、画面を出してから読む（Google への問い合わせを待たせない） */
function loadStore(): void {
  const t = T, c = cur(); if (!t || t.st || !c || !(c.store || has(mine(), '管理者'))) return;
  E.api('p/' + encodeURIComponent(t.id) + '/tstore?quota=1').then((j) => { t.st = j; if (T === t && V === 'team') draw(); }, () => { /* 容量を出さないだけ */ });
}
function stored(id: string, on: boolean, t: string): void {
  const c = (L || []).find((x) => x.id === id); if (c) c.store = on ? 'gd' : '';
  if (T?.id === id) T.st = undefined; E.toast(t); E.changed?.(id, true);
  if (T?.id === id && V === 'team') { draw(); loadStore(); }
}

/* 招待する人を決める部分：ユーザー ID を入力するか、同じチームのメンバーから選ぶ。ここだけを描き直して、ほかの入力欄を消さない */
const ivBox = () => '<div class="ytm-iv">' + ivBody('') + '</div>';
function ivBody(t: string): string {
  const ms = (MATES || []).filter((m) => !IV.some((x) => x.uid === m.uid));
  return '<div class="ytm-ad"><input id="ytmUid" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="ユーザー ID" placeholder="ユーザー ID（YS-XXXX-XXXX）" value="' + h(t) + '">' + btn('追加', 'ivadd') + '</div>' +
    (IV.length ? '<div class="ytm-l">' + IV.map((x) => '<div class="ytm-r"><div class="ytm-n"><b data-noi18n>' + h(x.name || '名前なし') + '</b><span class="ytm-mu" data-noi18n>' + h(x.uid) + '</span></div><select data-ivr="' + h(x.uid) + '" aria-label="ロール">' + ROLES.map((r) => '<option' + (x.roles[0] === r ? ' selected' : '') + '>' + h(r) + '</option>').join('') + '</select>' + btn('削除', 'ivdel', x.uid, 's') + '</div>').join('') + '</div>' : '') +
    (ms.length ? '<div class="ytm-mt"><span class="ytm-mu">同じチームのメンバー</span>' + ms.map((m) => '<button type="button" class="' + E.c.b + ' ' + E.c.s + ' ytm-s" data-noi18n data-ytm="ivmate" data-v="' + h(m.uid) + '">' + h(m.name || m.uid) + '</button>').join('') + '</div>' : '');
}
function ivDraw(t = val('ytmUid'), focus = false): void {
  const b = BOX?.querySelector('.ytm-iv'); if (!b) return;
  const a = document.activeElement as HTMLElement | null, on = focus || a?.id === 'ytmUid'; b.innerHTML = ivBody(t);
  if (on) BOX?.querySelector<HTMLInputElement>('#ytmUid')?.focus();
}
const say = (t: string) => { const p = BOX?.querySelector('.ytm-er'); if (p) p.textContent = t; };
function ivStart(): void {
  IV = []; if (!isAcct()) return;
  if (V !== 'team') E.api('stores').then((j) => { SV = j.stores || []; const b = BOX?.querySelector('.ytm-sv'); if (b) b.innerHTML = svBody(); }, () => { /* あとで接続できる */ });
  if (MATES) return;
  E.api('mates').then((j) => { MATES = j.mates || []; ivDraw(); }, () => { /* 候補がなくても、ID で招待できる */ });
}
/** 入力したユーザー ID の人を追加する。追加できたか、欄が空なら true */
async function ivAdd(): Promise<boolean> {
  const t = val('ytmUid'); if (!t) return true;
  const n = N, no = (m: string) => { if (n === N) { say(m); BOX?.querySelector<HTMLInputElement>('#ytmUid')?.focus(); } return false; };
  if (IV.length >= 20) return no('一度に招待できるのは 20 人までです');
  say('');
  try {
    const j = await E.api('uid', { uid: t });
    if (n !== N) return false;
    if (j.me) return no('自分のユーザー ID です');
    if (!IV.some((x) => x.uid === j.uid)) IV.push({ uid: j.uid, name: j.name || MATES?.find((x) => x.uid === j.uid)?.name || '', roles: ['編集担当'] });
    ivDraw('', true); return true;
  } catch (e) { return no(msg(e)); }
}
const invRow = (x: typeof INV[0]) => '<div class="ytm-r"><div class="ytm-n"><b data-noi18n>' + h(x.name) + '</b><span class="ytm-mu">' + (x.by ? h(x.by) + 'さんからの招待　' : '') + 'ロール：' + h(x.roles.join('・')) + '</span></div>' + btn('辞退する', 'invno', x.team, 's') + btn('参加する', 'invok', x.team, 's') + '</div>';
async function answer(team: string, ok: boolean): Promise<void> {
  if (BUSY) return; BUSY = true; const n = N;
  try {
    await E.api('invites', { team, ok, name: E.me().name }); BUSY = false; INV = INV.filter((x) => x.team !== team);
    E.toast(ok ? 'チームに参加しました' : '招待を辞退しました'); E.changed?.(team); if (n !== N || !BOX) return;
    if (ok) { L = null; if (PICK) show('list'); else show('team', team); } else draw();
  } catch (e) { BUSY = false; E.toast(msg(e)); if (n === N && BOX) show('list'); }
}
function pjRow(p: TeamPj): string {
  const on = E.link && E.link.cur() === p.id, href = E.href?.(p.id);
  return '<div class="ytm-r"><div class="ytm-n"><b data-noi18n title="' + h(p.name) + '">' + h(p.name) + '</b><span class="ytm-mu">' + when(p.edited || p.created) + (on ? '　紐づけ中' : '') + '</span></div>' +
    (E.link && !on ? btn('紐づける', 'link', p.id, PICK ? '' : 's') : '') +
    (PICK ? '' : href ? '<a class="' + E.c.b + ' ' + E.c.s + ' ytm-s" href="' + h(href) + '">台本を開く</a>' : E.open ? btn('台本を開く', 'open', p.id, 's') : '') + '</div>';
}
/** 自分のユーザー ID（TM2）。変わらない値なので、1 度読んだら端末に置いて、通信を増やさない */
const UK = 'ys.uid';
let UB = '';
function myUid(): string {
  const pid = E.me().pid; if (!/^(ms|ya)_/.test(pid)) return '';
  try { const o = JSON.parse(localStorage.getItem(UK) || 'null'); if (o && o.pid === pid && o.uid) return o.uid; } catch { /* 読めない */ }
  if (UB !== pid) {
    UB = pid;
    E.api('account').then((j) => {
      const uid = j?.account?.uid; if (!uid) return;
      try { localStorage.setItem(UK, JSON.stringify({ pid, uid })); } catch { /* 保存できない */ }
      if (V === 'list' && BOX && !PICK) draw();
    }, () => { UB = ''; });
  }
  return '';
}
const uidRow = () => { const u = PICK ? '' : myUid(); return u ? '<div class="ytm-u"><span class="ytm-mu">自分のユーザー ID</span><b data-noi18n>' + h(u) + '</b>' + btn('コピー', 'uid', u, 's') + '</div>' : ''; };
function list(): void {
  const xs = L || [];
  const body = !xs.length ? '<p class="ytm-mu">チームはまだありません。チームを作成するか、招待コードで参加してください。</p>'
    : PICK ? xs.map((t) => '<div class="ytm-h">' + h(t.name) + '</div><div class="ytm-l">' + t.pjs.map(pjRow).join('') + '</div>').join('')
      : '<div class="ytm-l">' + xs.map((t) => '<div class="ytm-r"><div class="ytm-n"><b data-noi18n title="' + h(t.name) + '">' + h(t.name) + '</b><span class="ytm-mu">' + h(t.roles.join('・')) + '　メンバー ' + t.members + ' 人　プロジェクト ' + t.pjs.length + ' 件</span></div>' + btn('開く', 'team', t.id) + '</div>').join('') + '</div>';
  frame(PICK ? 'プロジェクトを選ぶ' : 'チームの管理', (INV.length ? '<div class="ytm-h"><span>届いている招待</span></div><div class="ytm-l">' + INV.map(invRow).join('') + '</div>' : '') + body + uidRow(), btn('招待コードで参加…', 'join') + btn('チームを作成…', 'new', '', PG || !xs.length ? 'pri' : '') + (PG ? '' : btn('閉じる', 'close', '', xs.length ? 'pri' : '')));
}
function team(): void {
  if (!T) return;
  const t = cur(), adm = has(mine(), '管理者'), me = E.me().pid;
  const ks = Object.keys(T.mem).sort((a, b) => (T!.mem[a].joined || 0) - (T!.mem[b].joined || 0));
  frame('チームの管理',
    '<div class="ytm-top">' + (adm ? '<input data-name maxlength="80" aria-label="チームの名前" value="' + h(T.name) + '">' : '<b data-noi18n title="' + h(T.name) + '">' + h(T.name) + '</b>') + '</div>' +
    '<div class="ytm-i"><div><span class="ytm-mu">招待コード</span><b>' + h(T.code || '—') + '</b></div>' + (T.code ? btn('コードをコピー', 'copy', 'code', 's') + btn('招待文をコピー', 'copy', 'text', 's') + btn('拡大表示', 'code', '', 's') : '') + (adm ? btn('再発行…', 'renew', '', 's') : '') +
    '<p class="ytm-mu">コードを知っている人は、閲覧者として参加できます。参加したあとで、管理者がロールを設定します。</p></div>' +
    '<div class="ytm-h"><span>プロジェクト</span>' + (t && canMake(t) ? btn('プロジェクトを作成…', 'pj', '', 's') : '') + '</div><div class="ytm-l">' + ko(t).map(pjRow).join('') + '</div>' +
    '<div class="ytm-h"><span>メンバー</span>' + (adm && isAcct() ? btn('メンバーを招待…', 'inv', '', 's') : '') + '</div><div class="ytm-l">' + ks.map((k, i) => {
      const m = T!.mem[k], n = m.name || '名前なし';
      return '<div class="ytm-r ytm-m"><span class="ytm-av" style="background:' + COLORS[i % COLORS.length] + '" aria-hidden="true">' + h(Array.from(n)[0]) + '</span><div class="ytm-n"><b><span data-noi18n title="' + h(n) + '">' + h(n) + '</span>' + (k === me ? '（自分）' : '') + '</b><span class="ytm-mu">' + h((m.roles || []).join('・')) + '</span></div>' +
        (k === me ? btn('表示名を変更', 'me', '', 's') : '') + (adm ? btn(ED === k ? '閉じる' : 'ロールを変更', 'role', k, 's') + (k !== me ? btn('削除', 'del', k, 's') : '') : '') +
        (ED === k ? '<div class="ytm-ro">' + ROLES.map((r) => '<label><input type="checkbox" data-role="' + h(r) + '"' + (has(m, r) ? ' checked' : '') + '><span>' + h(r) + '<small class="ytm-mu">' + h(DOES[r]) + '</small></span></label>').join('') + '</div>' : '') + '</div>';
    }).join('') + '</div>' +
    (T.inv.length ? '<div class="ytm-h"><span>招待中</span></div><div class="ytm-l">' + T.inv.map((x) => '<div class="ytm-r"><div class="ytm-n"><b data-noi18n>' + h(x.name || '名前なし') + '</b><span class="ytm-mu">' + h(x.roles.join('・')) + '　<span data-noi18n>' + h(x.uid) + '</span></span></div>' + btn('招待を取り消す', 'uninv', x.uid, 's') + '</div>').join('') + '</div>' : '') +
    '<div class="ytm-h"><span>チームの保存先</span></div>' + storeBox(t, adm) +
    (t?.store && T.st?.recent?.length ? '<div class="ytm-h"><span>最近の素材</span></div><div class="ytm-l">' + T.st.recent.map((x) => matRow(x, false)).join('') + '</div>' : ''),
    btn('チームの一覧', 'list') + (PG ? '' : btn('閉じる', 'close', '', 'pri')), 680);
}

async function loadList(): Promise<void> { const j = await E.api('projects'); L = groupTeams(j.projects || []); INV = j.invites || []; }
async function loadTeam(): Promise<void> {
  const t = T!, j = await E.api('teams/' + encodeURIComponent(t.id));
  t.mem = j.members || {}; t.code = j.code || ''; t.inv = j.invites || [];
}
/** 読み込んで表示する。途中で閉じたり、別の画面に移ったら、何もしない */
async function show(v: 'list' | 'team', id = ''): Promise<void> {
  const n = ++N; V = 'load'; ERR = ''; ED = ''; draw();
  try {
    if (v === 'list') { T = null; await loadList(); } else {
      if (!L) await loadList();
      const t = (L || []).find((x) => x.id === id || x.pjs.some((p) => p.id === id)); if (!t) throw new Error('このチームのメンバーではありません');
      if (n !== N) return;
      T = { id: t.id, name: t.name, code: '', mem: {}, inv: [] }; await loadTeam();
    }
    if (n !== N) return; V = v; if (v === 'team') loadStore();
  } catch (e) { if (n !== N) return; V = 'err'; ERR = msg(e); }
  draw();
}
const write = (op: string, path: string, data?: unknown) => E.api('p/' + encodeURIComponent(T!.id) + '/write', { op, path, data });
async function save(p: Promise<unknown>, ok: string): Promise<void> {
  const t = T!, n = N;
  try { await p; E.toast(ok); E.changed?.(t.id); } catch (e) {
    E.toast('変更できませんでした：' + msg(e));
    try { await loadList(); if (T === t) { await loadTeam(); t.name = cur()?.name || t.name; } } catch { /* そのまま */ }
  }
  if (n === N && T === t && V === 'team') draw();
}
function role(r: string, on: boolean): void {
  const k = ED, m = T?.mem[k]; if (!m) return;
  let x = (m.roles || []).filter((y) => y !== r); if (on) x.push(r);
  /* 閲覧者は、ほかのロールがないときだけ */
  if (on && r !== '閲覧者') x = x.filter((y) => y !== '閲覧者');
  if (!x.length) x = ['閲覧者'];
  if (has(m, '管理者') && !x.includes('管理者') && Object.values(T!.mem).filter((y) => has(y, '管理者')).length < 2) { E.toast('管理者がいなくなるため、変更できません'); return draw(); }
  m.roles = ROLES.filter((y) => x.includes(y)).concat(x.filter((y) => !ROLES.includes(y)));
  draw(); save(write('update', 'members/' + k, { roles: m.roles }), (m.name || '名前なし') + 'さんのロールを変更しました');
}
const val = (id: string) => (BOX?.querySelector<HTMLInputElement>('#' + id)?.value || '').trim();
function need(id: string, t: string): boolean { if (val(id)) return false; const p = BOX?.querySelector('.ytm-er'); if (p) p.textContent = t; BOX?.querySelector<HTMLInputElement>('#' + id)?.focus(); return true; }
async function go(): Promise<void> {
  if (BUSY) return;
  if ((V === 'new' || V === 'inv') && val('ytmUid')) { const n0 = N; if (!(await ivAdd()) || n0 !== N || BUSY) return; }
  if (V === 'inv') return sendInv();
  if (V === 'new' && need('ytmTeam', 'チームの名前を入力してください') || (V === 'new' || V === 'pj') && need('ytmPj', 'プロジェクトの名前を入力してください') || V === 'join' && need('ytmCode', '招待コードを入力してください') || V !== 'pj' && need('ytmName', '表示名を入力してください')) return;
  const sto = V === 'new' ? BOX?.querySelector<HTMLSelectElement>('#ytmSto')?.value || '' : '';
  const v = V, n = N, name = val('ytmName'), er = BOX?.querySelector('.ytm-er'); if (er) er.textContent = '';
  if (v === 'me') { const m = mine(); if (m) m.name = name; V = 'team'; draw(); await save(write('update', 'members/' + E.me().pid, { name }), '表示名を変更しました'); return; }
  BUSY = true;
  try {
    const j = v === 'new' ? await E.api('projects', { name: val('ytmPj'), teamName: val('ytmTeam'), me: name, init: true, invites: IV.map((x) => ({ uid: x.uid, roles: x.roles })) }) : v === 'pj' ? await E.api('projects', { name: val('ytmPj'), team: T!.id, init: true }) : await E.api('join', { code: val('ytmCode'), name });
    const se = sto ? await stApi(j.id, { op: 'use', email: sto }).then(() => '', msg) : '';
    BUSY = false; L = null; E.toast(v === 'new' ? 'チームを作成しました' : v === 'pj' ? 'プロジェクトを作成しました' : 'チームに参加しました'); if ((j.invited || []).some((x: { error?: string }) => x.error)) E.toast('チームを作成しましたが、招待できなかった人がいます'); if (se) E.toast('チームを作成しましたが、保存先に接続できませんでした：' + se); E.changed?.(j.id);
    if (n !== N || !BOX) return;
    if (PICK && v === 'join') show('list'); else if (PICK) { E.link?.set({ id: j.id, name: j.name }); PICK = false; close(); } else show('team', j.team || j.id);
  } catch (e) { BUSY = false; if (n === N && V === v) { const p = BOX?.querySelector('.ytm-er'); if (p) p.textContent = msg(e); } else E.toast(msg(e)); }
}
async function sendInv(): Promise<void> {
  if (!IV.length) return say('招待する人のユーザー ID を入力してください');
  BUSY = true; const n = N, t = T!;
  try {
    const j = await E.api('teams/' + encodeURIComponent(t.id) + '/invite', { list: IV.map((x) => ({ uid: x.uid, roles: x.roles })) }); BUSY = false;
    if (T === t) t.inv = j.invites || t.inv;
    const bad = (j.invited || []).filter((x: { error?: string }) => x.error) as { uid: string; error: string }[], ok = (j.invited || []).length - bad.length;
    if (ok) E.toast(ok + ' 人を招待しました');
    if (n !== N || !BOX) return;
    if (!bad.length) { N++; V = 'team'; draw(); return; }
    const nm = (u: string) => IV.find((x) => x.uid === u)?.name || u, er = bad.map((x) => nm(x.uid) + '：' + x.error).join('\n');
    IV = IV.filter((x) => bad.some((y) => y.uid === x.uid)); ivDraw(); say(er);
  } catch (e) { BUSY = false; if (n === N) say(msg(e)); else E.toast(msg(e)); }
}
export const newCode = () => { const c = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; return Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => c[x % c.length]).join(''); };
function ask(t: string, m: string, yes: string, f: () => void): void { Q = { t, m, yes, go: f }; V = 'ask'; draw(); }
function act(a: string, v: string): void {
  if (a === 'close') return close();
  if (a === 'list') { if (T || !L) { show('list'); } else { N++; V = 'list'; ERR = ''; draw(); } return; }
  if (a === 'team') { if (v) show('team', v); else { N++; V = 'team'; ERR = ''; draw(); } return; }
  if (a === 'new' || a === 'join' || a === 'pj' || a === 'me' || a === 'code' || a === 'inv') { if (a === 'new' || a === 'inv') ivStart(); N++; V = a; ERR = ''; draw(); return; }
  if (a === 'go') { go(); return; }
  if (a === 'ivadd') { if (!val('ytmUid')) say('ユーザー ID を入力してください'); else ivAdd(); return; }
  if (a === 'ivdel') { IV = IV.filter((x) => x.uid !== v); ivDraw(); return; }
  if (a === 'ivmate') { const m = (MATES || []).find((x) => x.uid === v); if (m && IV.length < 20) { IV.push({ ...m, roles: ['編集担当'] }); ivDraw(); } return; }
  if (a === 'invok' || a === 'invno') { answer(v, a === 'invok'); return; }
  if (a === 'yes') { const f = Q?.go; Q = null; V = 'team'; draw(); f?.(); return; }
  if (a === 'mpick') { const f = MPICK; close(); f?.(v); return; }
  if (a === 'uid') { copyText(v).then(() => E.toast('ユーザー ID をコピーしました'), () => E.toast('コピーできませんでした')); return; }
  if (a === 'open') { E.open?.(v); return; }
  if (a === 'link') { const p = (L || []).flatMap((t) => t.pjs).find((x) => x.id === v); if (!p) return; E.link?.set(p); E.toast('台本に紐づけました'); if (PICK) close(); else draw(); return; }
  if (!T) return;
  if (a === 'copy') { copyText(v === 'code' ? T.code : inviteText(T.name, T.code, E.site)).then(() => E.toast(v === 'code' ? '招待コードをコピーしました' : '招待文をコピーしました'), () => E.toast('コピーできませんでした')); return; }
  if (a === 'uninv') { const t = T, x = t.inv.find((y) => y.uid === v); ask('招待を取り消しますか？', '「' + (x?.name || '名前なし') + '」さんは、この招待で参加できなくなります。', '取り消す', () => { t.inv = t.inv.filter((y) => y.uid !== v); draw(); save(E.api('teams/' + encodeURIComponent(t.id) + '/uninvite', { uid: v }), '招待を取り消しました'); }); return; }
  if (a === 'role') { ED = ED === v ? '' : v; draw(); return; }
  if (a === 'renew') ask('招待コードを再発行しますか？', '今の招待コードは使えなくなります。参加済みのメンバーには影響しません。', '再発行', () => { const c = newCode(); T!.code = c; draw(); save(write('update', 'meta/project', { code: c }), '招待コードを再発行しました'); });
  if (a === 'del') ask('メンバーを削除しますか？', '「' + (T.mem[v]?.name || '名前なし') + '」さんは、このチームのプロジェクトをすべて開けなくなります。', '削除', () => { const p = write('delete', 'members/' + v); delete T!.mem[v]; const t = cur(); if (t) t.members--; draw(); save(p, 'メンバーを削除しました'); });
  if (a === 'conn') { const id = T.id; (E.connect ? E.connect(id) : googleCode().then((c) => stApi(id, c))).then(() => stored(id, true, 'チームの保存先に Google ドライブを接続しました'), conErr); }
  if (a === 'stuse') { const id = T.id; if (BUSY) return; BUSY = true; stApi(id, { op: 'use', email: v }).then(() => { BUSY = false; stored(id, true, 'チームの保存先に Google ドライブを接続しました'); }, (e) => { BUSY = false; conErr(e); }); }
  if (a === 'stoff') { const id = T.id; ask('チームの保存先の接続を解除しますか？', '保存先にある動画のプロジェクトと素材を、チームで開けなくなります。Google ドライブのファイルは削除されません。同じ Google ドライブを接続し直すと、また使えます。', '解除', () => { stApi(id, { op: 'off' }).then(() => stored(id, false, 'チームの保存先の接続を解除しました'), (e) => E.toast('解除できませんでした：' + msg(e))); }); }
}
/* ダイアログの外にフォーカスがあるとき、アプリのショートカットが動かないようにする */
function key(e: KeyboardEvent): void {
  if (!BOX) return;
  if (BOX === PG) { if (e.key === 'Enter' && !e.isComposing && (e.target as HTMLElement).dataset?.name !== undefined && PG.contains(e.target as Node)) { e.preventDefault(); (e.target as HTMLElement).blur(); } return; }
  /* Matsuko Editor の選ぶ欄の一覧が開いているときは、そちらに任せる */
  if (document.querySelector('.spkpop')) return;
  const inside = BOX.contains(e.target as Node);
  if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopImmediatePropagation(); if (V === 'ask' || V === 'code' || V === 'me' || V === 'pj' || V === 'inv') act('team', ''); else if (PG) act('list', ''); else close(); return; }
  if (e.key === 'Tab') {
    const f = [...BOX.querySelectorAll<HTMLElement>('button,input,select,a[href]')]; if (!f.length) return;
    const i = f.indexOf(document.activeElement as HTMLElement);
    if (i < 0 || (e.shiftKey ? i === 0 : i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    e.stopImmediatePropagation(); return;
  }
  if (!inside) { e.stopImmediatePropagation(); return; }
  if (e.key === 'Enter' && !e.isComposing && e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') { e.preventDefault(); if (e.target.dataset.name !== undefined) e.target.blur(); else act(e.target.id === 'ytmUid' && e.target.value.trim() ? 'ivadd' : 'go', ''); }
  if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
}
export const teamsOpen = () => !!BOX;
export function close(): void {
  if (!BOX) return;
  N++; BOX.remove(); BOX = null; PG?.remove(); PG = null; T = null; L = null; PICK = false; BUSY = false;
  removeEventListener('keydown', key, true); (BACK as HTMLElement | null)?.focus?.();
}
export type OpenTo = { team?: string; view?: 'new' | 'join'; pick?: boolean };
export function openTeams(env: TeamEnv, o: OpenTo = {}): void {
  close(); begin(env); PICK = !!o.pick;
  BACK = document.activeElement;
  BOX = box(E.c.ov + ' ytm'); document.body.appendChild(BOX);
  if (o.view) { N++; V = o.view; ERR = ''; if (o.view === 'new') ivStart(); draw(); } else if (o.team) show('team', o.team); else show('list');
}
/** チームの素材の名前を選ぶ。素材そのものは写さない */
export function pickMedia(env: TeamEnv, pj: string, done: (name: string) => void): void {
  close(); begin(env); BACK = document.activeElement; ML = null; MQ = ''; MPICK = done;
  BOX = box(E.c.ov + ' ytm'); document.body.appendChild(BOX); N++; V = 'mat'; ERR = ''; draw();
  const n = N;
  E.api('p/' + encodeURIComponent(pj) + '/tmedia').then((j) => { if (n === N && BOX) { ML = j.items || []; draw(); } }, (e) => { if (n === N && BOX) { ML = []; ERR = '読み込めませんでした：' + msg(e); draw(); } });
}
/** ページとして出す（ホーム）。描き直しのたびに呼んでよい：すでに出していれば、そのまま host に入れ直す */
export function mountTeams(env: TeamEnv, host: HTMLElement): void {
  if (PG) { E = env; host.appendChild(PG); return; }
  close(); begin(env);
  PG = BOX = box('ytm-pg'); host.appendChild(PG);
  show('list');
}
function begin(env: TeamEnv): void {
  E = env; L = null; T = null; INV = []; IV = []; SV = []; MATES = null;
  if (!document.getElementById('ytmCss')) { const s = document.createElement('style'); s.id = 'ytmCss'; s.textContent = css; document.head.appendChild(s); }
  addEventListener('keydown', key, true);
}
function box(cls: string): HTMLElement {
  const BOX = document.createElement('div'); BOX.className = cls;
  BOX.addEventListener('click', (e) => { if (cls !== 'ytm-pg') e.stopPropagation(); const b = (e.target as Element).closest<HTMLElement>('[data-ytm]'); if (b) act(b.dataset.ytm || '', b.dataset.v || ''); });
  const edit = (e: Event) => {
    e.stopPropagation(); const t = e.target as HTMLInputElement;
    if (t.dataset.ivr) { const x = IV.find((y) => y.uid === t.dataset.ivr); if (x) x.roles = [t.value]; }
    else if (t.dataset.role) { if (e.type === 'change') role(t.dataset.role, t.checked); }
    else if (t.dataset.name !== undefined && T && t.isConnected) {
      const v = t.value.trim(); if (!v || v === T.name) { t.value = T.name; return; }
      T.name = v; const c = cur(); if (c) c.name = v;
      save(E.api('teams/' + encodeURIComponent(T.id), { name: v }), 'チームの名前を変更しました');
    }
  };
  /* focusout：ページを描き直して入力欄を入れ直すと、change が起きないことがある */
  BOX.addEventListener('change', edit); BOX.addEventListener('focusout', edit);
  BOX.addEventListener('input', (e) => { const t = e.target as HTMLInputElement, m = BOX.querySelector('.ytm-ml'); if (t.id === 'ytmMq' && m) { MQ = t.value; m.innerHTML = matList(); } });
  for (const k of ['input', 'pointerdown', 'mousedown', 'contextmenu', 'dblclick', 'submit']) BOX.addEventListener(k, (e) => e.stopPropagation());
  return BOX;
}
