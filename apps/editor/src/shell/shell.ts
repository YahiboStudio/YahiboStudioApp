/* YahiboStudio のアプリで共通の、メニューバー・新規作成・開く／保存の画面（計画：common-shell-plan.md）
   - 見本は Matsuko Editor。見た目は build-shell.mjs が Matsuko Editor の CSS から取り出す（shell.gen.css）
   - Scenario Writer（build-shell.mjs が HTML に書き込む）と Shigoro（src/shell/ に写す）で使う。ほかのファイルは読み込まない
   - この部品は、プロジェクトの中身を知らない。一覧・開く・保存は、アプリが渡す関数に任せる */

export type Item = [label: string, act: string, key?: string, checked?: boolean, disabled?: boolean] | '-' | { h: string };
export interface Menu { n: string; items: () => Item[] }
const h = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const errOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const sv = (p: string, fill = false, s = 16): string => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"${fill ? '' : ' fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'}>${p}</svg>`;
const DIR = 'M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z';
/** 場所などのアイコン（Matsuko Editor の fileDialog.ts と同じ絵） */
export const IC = {
  x: sv('<path d="M6 6l12 12M18 6 6 18"/>'), back: sv('<path d="m14 6-6 6 6 6"/>'), fwd: sv('<path d="m10 6 6 6-6 6"/>'), up: sv('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  re: sv('<path d="M19 12a7 7 0 1 1-2-4.9M19 4v4h-4"/>'), nf: sv(`<path d="${DIR}"/><path d="M12 10.5v5M9.5 13h5"/>`), list: sv('<path d="M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01"/>'),
  grid: sv('<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>'),
  find: sv('<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>'), clock: sv('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>'), pc: sv('<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>'),
  web: sv('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>'), dir: sv(`<path d="${DIR}"/>`), trash: sv('<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>'),
  team: sv('<circle cx="9" cy="9" r="3.2"/><circle cx="17" cy="10" r="2.5"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5M15 15.2c3 0 5.2 1.3 6 3.8"/>'),
  od: sv('<path d="M7 18h11a4 4 0 0 0 .4-7.98A6 6 0 0 0 7.2 9.1 4.5 4.5 0 0 0 7 18z" fill="#2b88d8"/>', true),
  gd: sv('<path d="M8.5 3 2.5 13.5 6 19.5l6-10.5z" fill="#1fa463"/><path d="M15.5 3h-7l6 10.5h7z" fill="#ffd04b"/><path d="M6 19.5h12l3.5-6h-12z" fill="#4688f4"/>', true),
  menu: sv('<path d="M4 7h16M4 12h16M4 17h16"/>', false, 20), home: '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 9l7-6 7 6v8H12v-5H8v5H3z"/></svg>',
};
const pic = (p: string): string => `<svg viewBox="0 0 48 48" width="56" height="56" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
/** 新規作成のカードの絵 */
export const PIC = {
  plus: pic('<rect x="8" y="8" width="32" height="32" rx="2"/><path d="M24 17v14M17 24h14"/>'), folder: pic('<path d="M5 13a3 3 0 0 1 3-3h10l4 4h18a3 3 0 0 1 3 3v19a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z"/><path d="M5 20h38"/>'),
  team: pic('<circle cx="18" cy="17" r="5"/><circle cx="32" cy="19" r="4"/><path d="M8 38c1-6 5-9 10-9s9 3 10 9M28 30c4 0 8 3 9 8"/>'), of: pic,
};
export function when(t?: number): string {
  if (!t) return ''; const d = new Date(t), n = new Date(), p = (x: number) => String(x).padStart(2, '0');
  return (d.toDateString() === n.toDateString() ? '今日 ' : `${d.getFullYear() !== n.getFullYear() ? d.getFullYear() + '年' : ''}${d.getMonth() + 1}月${d.getDate()}日 `) + `${p(d.getHours())}:${p(d.getMinutes())}`;
}
const bytes = (n: number): string => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

/* ================= メニューバー ================= */
export interface MenuBar { close: () => void }
/** el の中にメニューを置く。menus の並びと中身はアプリが決める。狭い画面では ☰ の 1 つにまとまる */
export function menuBar(el: HTMLElement, menus: Menu[], run: (act: string) => void): MenuBar {
  el.classList.add('yxm'); el.setAttribute('role', 'menubar');
  el.innerHTML = menus.map((m, i) => `<button type="button" data-yxm="${i}" role="menuitem" aria-haspopup="true" aria-expanded="false">${h(m.n)}</button>`).join('') + `<button type="button" class="yxm-all" data-yxm="*" aria-label="メニュー" title="メニュー" aria-haspopup="true" aria-expanded="false">${IC.menu}</button>`;
  const dd = document.createElement('div'); dd.className = 'yxdd'; dd.setAttribute('role', 'menu'); dd.hidden = true; document.body.appendChild(dd);
  let cur: HTMLElement | null = null;
  const row = (x: Item): string => (x === '-' ? '<div class="yxs"></div>' : 'h' in x ? `<div class="yxh">${h(x.h)}</div>` : `<button type="button" class="yxi" role="menuitem" data-yxa="${h(x[1])}"${x[4] ? ' disabled' : ''}><span class="ck">${x[3] ? '✓' : ''}</span><span class="lb">${h(x[0])}</span><span class="sc">${h(x[2] || '')}</span></button>`);
  const close = (): void => { if (!cur) return; cur.setAttribute('aria-expanded', 'false'); cur = null; dd.hidden = true; };
  const open = (b: HTMLElement, focus: boolean): void => {
    close(); const k = b.dataset.yxm as string, all = k === '*';
    dd.innerHTML = (all ? menus.map((m, i) => (i ? '<div class="yxs"></div>' : '') + `<div class="yxh">${h(m.n)}</div>` + m.items().map(row).join('')) : menus[+k].items().map(row)).join('');
    dd.classList.toggle('all', all); dd.hidden = false; dd.scrollTop = 0; cur = b; b.setAttribute('aria-expanded', 'true');
    const r = b.getBoundingClientRect(); dd.style.top = r.bottom + 'px'; dd.style.maxHeight = innerHeight - r.bottom - 8 + 'px'; dd.style.left = Math.max(4, Math.min(r.left, innerWidth - dd.offsetWidth - 4)) + 'px';
    if (focus) dd.querySelector<HTMLElement>('.yxi:not(:disabled)')?.focus({ preventScroll: true });
  };
  el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-yxm]'); if (b) { if (cur === b) close(); else open(b, e.detail === 0); } });
  el.addEventListener('pointerover', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-yxm]'); if (b && cur && cur !== b && e.pointerType === 'mouse') open(b, false); });
  // 選んでいた入力欄・文字から、フォーカスを奪わない（切り取り・コピーのため）
  [el, dd].forEach((x) => x.addEventListener('mousedown', (e) => e.preventDefault()));
  dd.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-yxa]'); if (b && !b.disabled) { close(); run(b.dataset.yxa as string); } });
  document.addEventListener('pointerdown', (e) => { const t = e.target as Node; if (cur && !dd.contains(t) && !el.contains(t)) close(); }, true);
  document.addEventListener('keydown', (e) => {
    if (!cur) return; const k = e.key, b = cur;
    if (k === 'Escape') { close(); b.focus(); } else if (k === 'ArrowDown' || k === 'ArrowUp') { const L = [...dd.querySelectorAll<HTMLElement>('.yxi:not(:disabled)')], i = L.indexOf(document.activeElement as HTMLElement); L[(i + (k === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + L.length) % L.length]?.focus(); }
    else if ((k === 'ArrowLeft' || k === 'ArrowRight') && b.dataset.yxm !== '*') open(el.children[(+(b.dataset.yxm as string) + (k === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length] as HTMLElement, true);
    else if (k === 'Tab') { close(); return; } else if (k === 'Enter' || k === ' ') { const f = document.activeElement as HTMLElement; if (dd.contains(f)) f.click(); } else { if (!/^(Shift|Control|Alt|Meta)$/.test(k)) close(); return; }
    e.preventDefault(); e.stopPropagation();
  }, true);
  addEventListener('resize', close); addEventListener('blur', close);
  return { close };
}

/* ================= ダイアログの枠 ================= */
function modal(cls: string): HTMLDialogElement {
  const d = document.createElement('dialog'); d.className = 'yx ' + cls; d.setAttribute('aria-labelledby', 'yxT'); document.body.appendChild(d);
  d.addEventListener('close', () => d.remove());
  // アプリのショートカットや、全体のクリックの処理に渡さない
  d.addEventListener('keydown', (e) => e.stopPropagation()); d.addEventListener('click', (e) => e.stopPropagation());
  d.showModal(); return d;
}
const btn = (label: string, a: string, cls = '', off = false): string => `<button type="button" class="yxb ${cls}" data-a="${a}"${off ? ' disabled' : ''}>${h(label)}</button>`;

/* ================= 開く・保存 ================= */
export interface FileItem { id: string; name: string; mt?: number; size?: number; dir?: boolean; open?: boolean; tag?: string; thumb?: string; del?: boolean; raw?: unknown }
export interface Listing { items: FileItem[]; dir?: string; parent?: string | null; exists?: boolean }
export interface Place {
  id: string; name: string; icon: string; g?: string; sub?: boolean;
  /** 一覧の決まったフォルダー（パソコンの中） */ path?: string;
  /** クラウドの接続。なければ、いつでも使える */ state?: 'ok' | 'expired' | 'login'; login?: () => Promise<unknown>;
  /** 場所の名前の後ろに出すフォルダー（クラウドの決まった場所） */ folder?: string;
  /** 拡張子を付けない（ブラウザの中） */ plain?: boolean;
  /** 名前を変えられない */ fixed?: string;
  list: (dir: string | null) => Promise<Listing>; mkdir?: (dir: string, name: string) => Promise<unknown>; del?: (x: FileItem) => Promise<unknown>;
}
export interface FileOpts {
  mode: 'open' | 'save'; ext: string; exts?: string[]; name?: string; doc: string; places: () => Place[]; at?: { id: string; dir?: string | null };
  extra?: (p: Place) => { label: string; run: (name: string) => void } | null;
  onOpen?: (x: FileItem, p: Place) => void; onSave?: (name: string, p: Place, dir: string | null, hit: FileItem | null) => void; /** 何も選ばずに閉じた */ onCancel?: () => void; toast: (s: string) => void;
}
const VKEY = 'yahibo.fdView';
const sepOf = (d: string): string => (d.includes('\\') ? '\\' : '/');
export const joinPath = (d: string, n: string): string => { const s = sepOf(d), t = d.replace(/[\\/]+$/, ''); return (t || '') + s + n; };
export const cleanName = (n: string, exts: string[] = []): string => { let s = String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'); for (const e of exts) if (s.toLowerCase().endsWith(e)) s = s.slice(0, -e.length); return s.trim().replace(/[. ]+$/, '').slice(0, 100); };

export function fileDialog(o: FileOpts): void {
  const exts = o.exts || [o.ext], save = o.mode === 'save', stem = (n: string) => cleanName(n, exts);
  const d = modal('dlg fdg'), F = { id: '', dir: null as string | null, parent: null as string | null, exists: true, items: [] as FileItem[], st: 'load', err: '', sel: -1, q: '', name: stem(o.name || ''), ow: '', rm: -1, mk: false, hist: [] as [string, string | null][], fwd: [] as [string, string | null][] };
  let tok = 0, lt = 0, done = false; d.addEventListener('close', () => { if (!done) o.onCancel?.(); });
  const places = () => o.places(), P = (): Place => { const L = places(); return L.find((p) => p.id === F.id) || L[0]; };
  const view = (): string => { try { return localStorage.getItem(VKEY) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; } };
  const setView = (v: string): void => { try { localStorage.setItem(VKEY, v); } catch { /* 次に開いたときに戻るだけ */ } };
  const $ = <T extends HTMLElement>(q: string): T | null => d.querySelector<T>(q);
  const close = (): void => { tok = -1; d.close(); };
  const shown = () => { const q = F.q.trim().toLowerCase(); return F.items.map((x, i) => ({ x, i })).filter(({ x }) => !q || x.name.toLowerCase().includes(q)); };
  const canOk = (): boolean => F.st === 'ok' && (save || (!!F.items[F.sel] && !F.items[F.sel].dir));
  const ib = (icon: string, label: string, a: string, v = '', on = false, off = false) => `<button type="button" class="fd-ib${on ? ' on' : ''}" title="${label}" aria-label="${label}" data-a="${a}" data-v="${v}"${off ? ' disabled' : ''}>${icon}</button>`;
  const folder = (s: number) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true"><path d="${DIR}" fill="#6f9fd8"/></svg>`;
  const icon = (x: FileItem, big: boolean): string => (x.dir ? (big ? folder(56) : `<span class="fd-fi">${folder(22)}</span>`) : big && x.thumb ? `<span class="fd-th" style="background-image:url(${h(x.thumb)})"></span>` : `<img class="${big ? 'fd-big' : 'fd-doc'}" src="${o.doc}" alt="">`);
  const tag = (x: FileItem): string => (x.open ? '<span class="fd-tag">開いている</span>' : x.tag ? `<span class="fd-tag">${h(x.tag)}</span>` : '');
  function listHtml(): string {
    const p = P(), L = shown();
    if (F.st === 'load') return '<div class="fd-empty"><span class="mu">読み込み中…</span></div>';
    if (F.st === 'expired' || F.st === 'login') return `<div class="fd-empty"><div class="fd-login">${p.icon.replace('width="16" height="16"', 'width="44" height="44"')}<b>${F.st === 'expired' ? '接続が解除されています' : h(p.name) + 'にログインしていません'}</b>${btn(F.st === 'expired' ? '再ログイン' : 'ログイン', 'login', 'pri')}</div></div>`;
    if (F.st === 'err') return `<div class="fd-empty"><span class="er">${h(F.err)}</span></div>`;
    const mk = F.mk ? `<div class="fd-r fd-mk"><span class="fd-fi">${folder(22)}</span><input class="inp" id="yxMk" aria-label="新しいフォルダーの名前" value="新しいフォルダー"></div>` : '';
    if (!L.length && !mk) return `<div class="fd-empty"><span class="mu">${F.q ? '見つかりません' : 'ありません'}</span></div>`;
    if (view() === 'grid') return '<div class="fd-grid">' + L.map(({ x, i }) => `<button type="button" class="fd-card${i === F.sel ? ' sel' : ''}" data-a="sel" data-v="${i}" title="${h(x.name)}"><span class="fd-cic">${icon(x, true)}</span><span class="fd-cn">${h(x.dir ? x.name : stem(x.name) || x.name)}</span><span class="fd-cd">${tag(x) || h(when(x.mt))}</span></button>`).join('') + '</div>';
    return '<div class="fd-tbl"><div class="fd-hd"><span>名前</span><span>更新日時</span><span>サイズ</span><span>状態</span></div>' + mk + L.map(({ x, i }) => `<div class="fd-r${i === F.sel ? ' sel' : ''}"><button type="button" class="fd-rb" data-a="sel" data-v="${i}" aria-pressed="${i === F.sel}"><span class="fd-nm">${icon(x, false)}<span class="fd-n">${h(x.name)}</span></span><span class="mu">${h(when(x.mt))}</span><span class="mu">${x.size != null && !x.dir ? bytes(x.size) : ''}</span><span>${tag(x)}</span></button>${x.del && p.del ? `<button type="button" class="fd-ib fd-del" data-a="del" data-v="${i}" title="削除" aria-label="${h(x.name)} を削除">${IC.trash}</button>` : ''}</div>`).join('') + '</div>';
  }
  function crumb(): string {
    const p = P(), cur = (t: string) => `<span class="cur">${h(t)}</span>`;
    if (p.folder) return `<span>${h(p.name)}</span><i>›</i>${cur(p.folder)}`; if (!F.dir) return cur(p.name);
    const s = sepOf(F.dir), root = p.path && F.dir.startsWith(p.path) ? p.path : '', L: { n: string; d: string }[] = root ? [{ n: p.name, d: root }] : []; let acc = root;
    (root ? F.dir.slice(root.length) : F.dir).split(/[\\/]/).forEach((g, i) => { if (!g) { if (!i && !root) acc = s; return; } acc = acc ? (acc.endsWith(s) ? acc + g : acc + s + g) : /^[A-Za-z]:$/.test(g) ? g + s : g; L.push({ n: g, d: acc }); });
    const M = L.length > 4 ? [{ n: '…', d: L[L.length - 5].d }, ...L.slice(-4)] : L;
    return M.map((x, i) => (i === M.length - 1 ? cur(x.n) : `<button type="button" data-a="dir" data-v="${h(x.d)}">${h(x.n)}</button><i>›</i>`)).join('');
  }
  function foot(): string {
    const p = P(), ex = o.extra?.(p), left = `<span class="fd-sp">${ex ? btn(ex.label, 'extra') : ''}</span>`;
    if (F.items[F.rm]) return `<div class="fd-ft"><div class="fd-btns"><span class="fd-sp">「${h(F.items[F.rm].name)}」を削除しますか。削除すると、元に戻せません</span>${btn('キャンセル', 'rmNo')}${btn('削除する', 'rmOk', 'pri')}</div></div>`;
    if (F.ow) return `<div class="fd-ft"><div class="fd-btns"><span class="fd-sp">「${h(F.ow)}」を上書きしますか</span>${btn('キャンセル', 'owNo')}${btn('上書きする', 'ok', 'pri force')}</div></div>`;
    const tail = `<div class="fd-btns">${left}${btn('キャンセル', 'fdNo')}${btn(save ? '保存' : '開く', 'ok', 'pri', !canOk())}</div>`; if (!save) return `<div class="fd-ft">${tail}</div>`;
    return `<div class="fd-ft"><label class="fd-l" for="yxN">名前</label><input class="inp" id="yxN" value="${h(p.fixed ?? F.name)}" maxlength="100" autocomplete="off"${p.fixed != null ? ' disabled' : ''}><span class="mu">${p.plain ? '' : h(o.ext)}</span><span class="fd-l">保存先</span><span class="fd-to">${p.icon}<span>${h(p.folder ? `${p.name} › ${p.folder}` : F.dir || p.name)}</span></span><span></span>${tail}</div>`;
  }
  function draw(): void {
    const n = $<HTMLInputElement>('#yxN'), typing = document.activeElement === $('#yxQ'); if (n && !n.disabled) F.name = n.value; const p = P(), v = view(); let g = '';
    d.innerHTML = `<div class="fd-top"><h2 id="yxT">${save ? '名前を付けて保存' : '開く'}</h2>${ib(IC.x, '閉じる', 'fdNo')}</div><div class="fd-bd"><div class="fd-sb" role="navigation" aria-label="場所">${places().map((x) => { const t = x.g && x.g !== g ? `<h4>${h((g = x.g))}</h4>` : ''; return `${t}<button type="button" class="fd-pl${x.sub ? ' sub' : ''}${x.id === p.id ? ' on' : ''}" data-a="pl" data-v="${h(x.id)}">${x.icon}<span class="fd-pn">${h(x.name)}</span>${x.state ? `<span class="fd-dot${x.state === 'ok' ? '' : x.state === 'expired' ? ' wn' : ' off'}" title="${x.state === 'ok' ? '接続しています' : x.state === 'expired' ? '接続が解除されています' : 'ログインしていません'}"></span>` : ''}</button>`; }).join('')}</div>`
      + `<div class="fd-mn"><div class="fd-bar">${ib(IC.back, '戻る', 'back', '', false, !F.hist.length)}${ib(IC.fwd, '進む', 'fwd', '', false, !F.fwd.length)}${p.mkdir ? ib(IC.up, '上のフォルダー', 'up', '', false, !F.parent || F.dir === p.path) : ''}<div class="fd-crumb">${crumb()}</div>${p.mkdir && F.st === 'ok' && F.exists ? ib(IC.nf, '新しいフォルダー', 'mk') : ''}${ib(IC.re, '読み込み直す', 're')}<span class="fd-seg">${ib(IC.list, 'リスト', 'view', 'list', v === 'list')}${ib(IC.grid, 'アイコン', 'view', 'grid', v === 'grid')}</span><label class="fd-find">${IC.find}<input id="yxQ" placeholder="検索" aria-label="検索" value="${h(F.q)}"></label></div><div class="fd-list">${listHtml()}</div></div></div>${foot()}`;
    if (typing) $('#yxQ')?.focus(); else if (save && !F.ow) { const m = $<HTMLInputElement>('#yxN'); if (m && !m.disabled) { m.focus(); if (!n) m.select(); } }
  }
  function drawList(): void {
    const l = $('.fd-list'); if (!l) return; const y = l.scrollTop; l.innerHTML = listHtml(); l.scrollTop = y; const k = $<HTMLButtonElement>('[data-a="ok"]'); if (k && !F.ow && F.rm < 0) k.disabled = !canOk();
    const m = $<HTMLInputElement>('#yxMk'); if (m) { m.focus(); m.select(); }
  }
  async function load(): Promise<void> {
    const t = ++tok, p = P(); F.items = []; F.sel = -1; F.ow = ''; F.rm = -1; F.mk = false;
    if (p.state && p.state !== 'ok') { F.st = p.state; draw(); return; } F.st = 'load'; draw();
    try { const r = await p.list(F.dir); if (t !== tok) return; F.items = r.items; F.dir = r.dir ?? null; F.parent = r.parent ?? null; F.exists = r.exists !== false; F.st = 'ok'; } catch (e) { if (t !== tok) return; F.err = errOf(e); F.st = F.err === 'LOGIN' ? 'expired' : 'err'; }
    draw();
  }
  function go(id: string, dir: string | null, hist = true): void { if (hist && F.id) { F.hist.push([F.id, F.dir]); F.fwd = []; } F.id = id; F.dir = dir ?? P().path ?? null; F.q = ''; void load(); }
  function ok(force = false): void {
    const p = P(); if (!save) { const x = F.items[F.sel]; if (x?.dir) { go(p.id, x.id); return; } if (!canOk()) return; done = true; close(); o.onOpen?.(x, p); return; }
    const el = $<HTMLInputElement>('#yxN'), name = p.fixed ?? stem(el ? el.value : F.name); if (!name) { el?.focus(); return; } if (F.st !== 'ok') return; F.name = name;
    const full = p.plain ? name : name + o.ext, hit = F.items.find((x) => !x.dir && x.name.toLowerCase() === full.toLowerCase()) || null;
    if (hit && !force && !hit.open) { F.ow = full; draw(); return; } const dir = F.dir; done = true; close(); o.onSave?.(name, p, dir, hit);
  }
  const pick = (i: number): void => {
    const x = F.items[i]; if (!x) return; const two = F.sel === i && Date.now() - lt < 450; lt = two ? 0 : Date.now(); F.sel = i;
    if (two) { if (x.dir) go(F.id, x.id); else ok(); return; } if (save && !x.dir && P().fixed == null) { const n = $<HTMLInputElement>('#yxN'); F.name = stem(x.name); if (n) n.value = F.name; } drawList();
  };
  d.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-a]'); if (!b || b.disabled) return; const v = b.dataset.v || '';
    switch (b.dataset.a) {
      case 'fdNo': close(); break; case 'pl': go(v, null); break; case 'dir': go(F.id, v); break; case 'up': if (F.parent) go(F.id, F.parent); break; case 're': void load(); break;
      case 'back': { const x = F.hist.pop(); if (x) { F.fwd.push([F.id, F.dir]); go(x[0], x[1], false); } break; } case 'fwd': { const x = F.fwd.pop(); if (x) { F.hist.push([F.id, F.dir]); go(x[0], x[1], false); } break; }
      case 'view': setView(v); draw(); break; case 'mk': F.mk = true; if (view() === 'grid') { setView('list'); draw(); } drawList(); break;
      case 'sel': pick(+v); break; case 'ok': ok(b.classList.contains('force')); break; case 'owNo': F.ow = ''; draw(); break;
      case 'extra': { const n = $<HTMLInputElement>('#yxN'), x = o.extra?.(P()); done = true; close(); x?.run(stem(n ? n.value : F.name)); break; }
      case 'login': P().login?.().then(() => { if (d.open) void load(); }, (er) => { if (errOf(er) !== 'cancel') o.toast('ログインできませんでした'); }); break;
case 'del': F.rm = +v; draw(); break; case 'rmNo': F.rm = -1; draw(); break;
      case 'rmOk': P().del?.(F.items[F.rm]).then(() => { if (d.open) void load(); }, (er) => o.toast('削除できませんでした：' + errOf(er))); break;
    }
  });
  d.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.id === 'yxQ' && !(e as InputEvent).isComposing) { F.q = t.value; drawList(); } });
  d.addEventListener('compositionend', (e) => { const t = e.target as HTMLInputElement; if (t.id === 'yxQ') { F.q = t.value; drawList(); } });
  d.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement; if (e.isComposing) return;
    if (t.id === 'yxMk' && e.key === 'Escape') { e.preventDefault(); F.mk = false; drawList(); }
    else if (t.id === 'yxMk' && e.key === 'Enter') { e.preventDefault(); const p = P(), n = t.value.trim(); if (!n || !F.dir || !p.mkdir) { F.mk = false; drawList(); return; } p.mkdir(F.dir, n).then(() => { if (d.open) void load(); }, (er) => o.toast(errOf(er))); }
    else if (t.id === 'yxN' && e.key === 'Enter') { e.preventDefault(); ok(); }
  });
  const L = places(), at = o.at && L.some((p) => p.id === o.at?.id) ? o.at : { id: L[0].id, dir: null }; go(at.id, at.dir ?? null, false);
}

/* ================= 新規作成 ================= */
export interface Card { key: string; pic: string; title: string; sub?: string; lines?: string[]; thumb?: string; on?: boolean; wide?: boolean; /** 押したときの動き。false を返すと、画面を閉じない */ run: (v: Values) => void | false }
export interface Field { id: string; label: string; type?: 'text' | 'number' | 'select'; value: string; ph?: string; opts?: [string, string][]; min?: number; max?: number; step?: number; hidden?: (v: Values) => boolean }
export type Values = Record<string, string>;
export interface NewOpts { title: string; cats: [string, string][]; cat: string; cards: (cat: string, v: Values) => Card[]; wait?: (cat: string) => string; fields: () => Field[]; note?: string; /** 作れなければ、理由を投げる */ onCreate: (v: Values) => void | Promise<void> }
export interface NewDialog { draw: () => void; close: () => void; open: () => boolean; cat: (c: string) => void }
export function newDialog(o: NewOpts): NewDialog {
  const d = modal('dlg npd'), V: Values = {}, set = new Set<string>(); let cat = o.cat, err = '', busy = false, L: Card[] = [];
  const draw = (anim = false): void => {
    if (!d.open) return; const a = document.activeElement as HTMLInputElement | null, id = a && d.contains(a) ? a.id : '', y = d.querySelector('.npg')?.scrollTop || 0, s = id && 'selectionStart' in (a as object) ? [a?.selectionStart, a?.selectionEnd] : null;
    const Fs = o.fields(); for (const f of Fs) if (!set.has(f.id)) V[f.id] = f.value; L = o.cards(cat, V); const w = o.wait?.(cat);
    d.className = `yx dlg npd${anim ? ' npan' : ''}`;
    d.innerHTML = `<div class="npl"><div class="yxnt"><h2 id="yxT">${h(o.title)}</h2><button type="button" class="fd-ib" data-a="no" title="閉じる" aria-label="閉じる">${IC.x}</button></div><div class="nptab" role="tablist" aria-label="種類">${o.cats.map(([k, n]) => `<button type="button" role="tab" aria-selected="${k === cat}" data-a="cat" data-v="${k}">${h(n)}</button>`).join('')}</div><div class="npg">${L.map((c, i) => `<button type="button" class="npc${c.wide ? ' npr2' : ''}${c.on ? ' on' : ''}" data-a="card" data-v="${i}" aria-pressed="${!!c.on}" title="${h(c.title)}">${c.wide ? `<span class="npth">${c.thumb ? `<img src="${h(c.thumb)}" alt="">` : c.pic}</span>` : `<span class="npp">${c.pic}</span>`}<b>${h(c.title)}</b>${c.sub ? `<span class="npz">${h(c.sub)}</span>` : ''}${(c.lines || []).map((x) => `<span class="mu">${h(x)}</span>`).join('')}</button>`).join('')}${w ? `<p class="mu npnote">${h(w)}</p>` : ''}</div></div>`
      + `<div class="npr"><h3>詳しい設定</h3>${Fs.filter((f) => !f.hidden?.(V)).map((f) => `<label class="npf"><span>${h(f.label)}</span>${f.type === 'select' ? `<select class="inp" id="yx-${f.id}">${(f.opts || []).map(([k, n]) => `<option value="${h(k)}"${k === V[f.id] ? ' selected' : ''}>${h(n)}</option>`).join('')}</select>` : `<input class="inp" id="yx-${f.id}" type="${f.type || 'text'}" value="${h(V[f.id])}" placeholder="${h(f.ph || '')}" autocomplete="off"${f.type === 'number' ? ` min="${f.min}" max="${f.max}" step="${f.step}"` : ' maxlength="80"'}>`}</label>`).join('')}${o.note ? `<p class="mu npnote2">${h(o.note)}</p>` : ''}<p class="er npnote2" role="alert">${h(err)}</p><div class="yxft">${btn('キャンセル', 'no')}${btn('作成', 'ok', 'pri', busy)}</div></div>`;
    const g = d.querySelector('.npg'); if (g && !anim) g.scrollTop = y; const n = id ? (d.querySelector('#' + CSS.escape(id)) as HTMLInputElement | null) : anim ? d.querySelector<HTMLInputElement>('.npr .inp') : null;
    if (n) { n.focus({ preventScroll: true }); if (s && n.type === 'text') n.setSelectionRange(s[0] ?? null, s[1] ?? null); }
  };
  const close = (): void => d.close();
  const ok = async (): Promise<void> => { if (busy) return; busy = true; err = ''; draw(); try { await o.onCreate({ ...V }); close(); } catch (e) { busy = false; err = errOf(e); draw(); } };
  const keep = (e: Event): void => { const t = e.target as HTMLInputElement; if (t.id.startsWith('yx-')) { V[t.id.slice(3)] = t.value; set.add(t.id.slice(3)); if (t.tagName === 'SELECT') draw(); } };
  d.addEventListener('input', keep); d.addEventListener('change', keep);
  d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); void ok(); } });
  d.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-a]'); if (!b || b.disabled) return; const v = b.dataset.v || '';
    if (b.dataset.a === 'no') close(); else if (b.dataset.a === 'ok') void ok(); else if (b.dataset.a === 'cat') { cat = v; draw(true); }
    else if (b.dataset.a === 'card' && L[+v]) { if (L[+v].run(V) === false) { Object.keys(V).forEach((k) => set.add(k)); draw(); } else close(); }
  });
  draw(true); return { draw: () => draw(), close, open: () => d.open, cat: (c) => { cat = c; draw(true); } };
}
