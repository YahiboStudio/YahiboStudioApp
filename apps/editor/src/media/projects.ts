// @ts-nocheck
// Media Browser の「プロジェクト」：プロジェクトごとの素材・クレジット・素材サイトを見て、素材を追加・削除・差し替え・コピーする。
// 読み書きは projStore.ts、操作の中身は core/projMedia.ts
import { already, copyMedia, makeMedia, sameGroup, shown, stateOf, useCounts } from '../core/projMedia';
import { creditRows, creditText, cleanCred, credFromDownload, ymd } from '../core/credits';
import { kindOfName, dupKey } from '../core/library';
import { uid } from '../core/model';
import { convertFileSrc } from '@tauri-apps/api/core';
import { probeWeb } from './probeWeb';
import { cloudList, localProjects, readCloud, saveOps, webFile } from './projStore';
import { eachSeq } from '../core/seqs';

const DESK = !!window.__TAURI_INTERNALS__;
const call = (c, a) => window.__TAURI_INTERNALS__.invoke(c, a || {});
/** 画面の状態 */
const V = { loc: [], cl: [], ready: false, busy: false, work: '', tab: 'm', flt: 'all', sel: '', ck: new Set(), dlg: null, err: '', req: 0, urls: {} };
let X = null; // web.ts の部品（h・btn・ib・svg・sheet・draw・toast など）

export function projInit(ctx) { X = ctx; }
export const isPj = (v) => v === 'pj' || v.startsWith('pj:');
const all = () => V.loc.concat(V.cl);
const cur = () => { const v = X.view(); return v.startsWith('pj:') ? all().find((p) => p.key === v.slice(3)) || null : null; };
const msg = (e) => String((e && e.message) || e);

/* ---------- 読み込み ---------- */
let loading = null;
export function projLoad(cloud) {
  if (loading) return loading;
  V.busy = true;
  loading = (async () => {
    try { V.loc = await localProjects(); V.err = ''; } catch (e) { V.err = msg(e); }
    V.ready = true; X.draw();
    if (cloud) {
      const r = await cloudList();
      /* 前に読んだ中身は、変わっていなければそのまま使う */
      r.list.forEach((x) => { const o = V.cl.find((y) => y.key === x.key); if (o && o.at === x.at && o.project) x.project = o.project; });
      /* 読めなかったクラウドは、前の一覧を残す */
      V.cl = r.list.concat(V.cl.filter((x) => r.errs.some((y) => y[0] === x.cloud)));
      r.errs.forEach((y) => { const m = X.cloudErr(y[1], y[0]); if (m !== 'cancel') X.toast(m); });
    }
  })().finally(() => { loading = null; V.busy = false; X.draw(); });
  return loading;
}
/** ナビから開いたとき */
export function projEnter() {
  V.tab = 'm'; V.flt = 'all'; V.sel = ''; V.ck.clear(); V.dlg = null;
  Object.values(V.urls).forEach((u) => { if (u && u.startsWith('blob:')) URL.revokeObjectURL(u); }); V.urls = {};
  const e = cur();
  if (e && e.cloud) loadOne(e); else projLoad(true);
}
async function loadOne(e) {
  if (e.project) return;
  e.err = '';
  try { e.project = await readCloud(e); } catch (x) { const m = X.cloudErr(x, e.cloud); e.err = m === 'cancel' ? 'ログインが切れました' : m; }
  X.draw();
}

/* ---------- 集計 ---------- */
function info(e) {
  const p = e.project; if (!p) return null;
  if (e.inf && e.inf.p === p) return e.inf;
  const L = shown(p), n = useCounts(p), s = {};
  L.forEach((m) => { s[m.id] = stateOf(m, n[m.id]); });
  const bad = L.filter((m) => s[m.id] === 'missing' || s[m.id] === 'nocred').length;
  return (e.inf = { p, L, n, s, bad, size: L.reduce((a, m) => a + (+m.size || 0), 0) });
}
const big = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : X.fmtSize(n));
const ST = { missing: ['er', '見つかりません'], nocred: ['wn', 'ダウンロード元 未設定'], unused: ['no', '未使用'], used: ['ok', '使用中'] };
const FL = { all: ['すべて', () => true], unused: ['未使用', (m, i) => !i.n[m.id]], missing: ['見つかりません', (m, i) => i.s[m.id] === 'missing'], nocred: ['ダウンロード元 未設定', (m, i) => i.s[m.id] === 'nocred'] };
const badge = (i) => (i.bad ? '<span class="st st-wn">要確認 ' + i.bad + '</span>' : '<span class="st st-ok">問題なし</span>');
const fname = (m) => m.f || m.n || '';
const srcName = (m) => (m.cred ? m.cred.name : m.sample || m.r === 'own' || m.k === 'テイク' ? '自分の素材' : '—');

/** すべての素材の情報：この素材が入っているプロジェクト（デスクトップ版） */
export function projUsing(path) { return path ? V.loc.filter((e) => e.project.media.some((m) => m.path === path)).map((e) => e.name) : []; }

/* ---------- 画面 ---------- */
export function projNav(n, hd) {
  const row = (e) => { const i = info(e); return n('pj:' + e.key, e.cloud ? (e.cloud.startsWith('tm:') ? 'team' : 'cloud') : 'film', e.name, i ? i.bad || i.L.length || '' : '', i && i.bad ? 'wn' : ''); };
  const L = V.loc.slice(0, 6).concat(V.cl.slice(0, 4)), e = cur();
  if (e && !L.includes(e)) L.push(e);
  return hd('プロジェクト') + n('pj', 'grid', 'すべてのプロジェクト', all().length || '') + L.map(row).join('');
}
const art = (e, cls) => (e.thumb ? '<img class="' + cls + '" src="' + X.h(e.thumb) + '" alt="">' : '<span class="' + cls + ' none">' + X.svg('film') + '</span>');
function listView() {
  const h = X.h, q = X.q().trim().toLowerCase(), L = all().filter((e) => !q || e.name.toLowerCase().includes(q));
  const cards = L.map((e) => {
    const i = info(e);
    return '<button class="pjc" data-a="view" data-v="' + h('pj:' + e.key) + '">' + art(e, 'pjt') + '<span class="in"><b>' + h(e.name) + '</b><span class="mu">' + h(e.place + (e.at ? '・' + X.whenOf(e.at) : '')) + '</span>' +
      '<span class="mu">' + h(i ? '素材 ' + i.L.length + (i.size ? '・' + big(i.size) : '') : e.bytes ? big(e.bytes) : '') + '</span>' + (i ? badge(i) : '') + '</span></button>';
  }).join('');
  return '<main class="main"><div class="hd"><h1>すべてのプロジェクト</h1><span class="mu">' + L.length + ' 件</span><span class="grow"></span>' + X.ib('pjReload', null, 'reload', '読み込み直す') + '</div>' +
    (V.err ? '<p class="er">' + h(V.err) + '</p>' : '') + (cards ? '<div class="pjg">' + cards + '</div>' : '<div class="empty">' + (V.busy || !V.ready ? '読み込んでいます…' : q ? '該当するプロジェクトはありません' : 'プロジェクトはありません') + '</div>') + '</main>';
}
function thOf(m) {
  if (m.thumb && String(m.thumb).startsWith('data:image/')) return '<img class="pth" src="' + X.h(m.thumb) + '" alt="" loading="lazy">';
  const k = m.k === '映像' || m.k === '画像' ? 'visual' : 'music';
  return '<span class="ext k-' + k + '">' + X.h(((/\.([a-z0-9]+)$/i.exec(fname(m)) || [])[1] || m.k).toUpperCase().slice(0, 4)) + '</span>';
}
function matsTab(e, i) {
  const h = X.h, ed = !e.cloud, q = X.q().trim().toLowerCase();
  const L = i.L.filter((m) => FL[V.flt][1](m, i) && (!q || (fname(m) + ' ' + (m.n || '') + ' ' + srcName(m)).toLowerCase().includes(q)));
  const on = L.length > 0 && L.every((m) => V.ck.has(m.id));
  const flt = '<div class="flt" role="group" aria-label="絞り込み">' + Object.keys(FL).map((k) => '<button class="fl' + (V.flt === k ? ' on' : '') + '" aria-pressed="' + (V.flt === k) + '" data-a="pjFlt" data-v="' + k + '">' + FL[k][0] + ' ' + i.L.filter((m) => FL[k][1](m, i)).length + '</button>').join('') + '</div>';
  const bulk = V.ck.size ? '<div class="bulk"><b>' + V.ck.size + ' 件を選択</b><span class="grow"></span>' + X.btn('pjLib', null, 'すべての素材に追加', 'sm') + (X.tms().length ? X.btn('pjTm', null, 'チームの保存先に追加…', 'sm') : '') + X.btn('pjCopy', null, '別のプロジェクトにコピー…', 'sm') + X.btn('pjCred', null, 'ダウンロード元を設定…', 'sm') + X.btn('pjDel', null, 'プロジェクトから削除', 'sm dng') + '</div>' : '';
  if (!L.length) return flt + '<div class="empty">' + (i.L.length ? '該当する素材はありません' : '素材はありません') + '</div>';
  return flt + bulk + '<table class="tbl mt"><thead><tr>' + (ed ? '<th class="ckc"><input type="checkbox" data-a="pjAll" aria-label="すべて選択"' + (on ? ' checked' : '') + '></th>' : '') + '<th class="c-nm">名前</th><th class="c-by hide-s">ダウンロード元</th><th class="c-n hide-s">使用</th><th class="c-t2">状態</th><th class="c-sz hide-s">サイズ</th></tr></thead><tbody>' +
    L.map((m) => {
      const s = ST[i.s[m.id]], n = i.n[m.id];
      return '<tr class="' + (V.sel === m.id ? 'sel' : '') + '" data-a="pjSel" data-v="' + h(m.id) + '">' + (ed ? '<td class="ckc"><input type="checkbox" data-a="pjCk" data-v="' + h(m.id) + '" aria-label="' + h(fname(m)) + ' を選択"' + (V.ck.has(m.id) ? ' checked' : '') + '></td>' : '') +
        '<td class="c-nm">' + thOf(m) + '<span class="nmw"><b>' + h(fname(m)) + '</b><span class="mu">' + h(m.k) + '</span></span></td><td class="c-by hide-s">' + h(srcName(m)) + '</td><td class="c-n hide-s">' + (n ? n + ' か所' : '—') + '</td><td class="c-t2"><span class="st st-' + s[0] + '">' + s[1] + '</span></td><td class="c-sz hide-s">' + h(big(+m.size || 0)) + '</td></tr>';
    }).join('') + '</tbody></table>';
}
const credits = (e, i) => creditText(creditRows(e.project.media, Object.fromEntries(i.L.filter((m) => i.n[m.id]).map((m) => [m.id, 1]))));
function credTab(e, i) {
  const t = credits(e, i);
  return t ? '<pre class="crt">' + X.h(t) + '</pre><div class="row">' + X.btn('pjCopyCred', null, 'コピー', 'pri') + '</div>' : '<div class="empty">クレジットはありません</div>';
}
function siteTab(i) {
  const h = X.h, by = {};
  i.L.forEach((m) => { const c = cleanCred(m.cred); if (!c) return; const k = (c.sc || 'me') + '|' + (c.site || c.name); (by[k] = by[k] || { c, n: 0, tat: 0, tids: {} }).n++; if (c.tid) by[k].tids[c.tid] = 1; if ((c.tat || 0) > by[k].tat) by[k].tat = c.tat; });
  const L = Object.values(by); if (!L.length) return '<div class="empty">素材サイトはありません</div>';
  return '<table class="tbl"><thead><tr><th class="c-nm">サイト</th><th class="c-n">素材</th><th class="c-t">規約の写し</th><th class="c-op"></th></tr></thead><tbody>' + L.map((x) => {
    const c = x.c, last = c.site ? X.latest(c.sc || 'me', c.site) : null, chg = (c.site && X.changed(c.sc || 'me', c.site)) || (last && Object.keys(x.tids).some((t) => t !== last.id));
    return '<tr><td class="c-nm">' + X.fv(c) + '<span class="nmw"><b>' + h(c.name) + '</b></span></td><td class="c-n">' + x.n + '</td><td class="c-t">' + (chg ? '<span class="tag warn">規約が変わりました</span>' : '<span class="mu">' + h(x.tat ? ymd(x.tat).replace(/-/g, '/') : '—') + '</span>') + '</td><td class="c-op">' + (/^https?:/.test(c.su || '') ? X.openLink(c.su, '開く', '', c.site) : '') + '</td></tr>';
  }).join('') + '</tbody></table>';
}
function oneView(e) {
  const h = X.h, i = info(e);
  const head = '<div class="phd">' + art(e, 'pjh') + '<div class="t"><h1>' + h(e.name) + '</h1><span class="mu">' + h([e.place, e.at ? X.whenOf(e.at) : '', i ? '素材 ' + i.L.length : '', i && i.size ? big(i.size) : ''].filter(Boolean).join('・')) + '</span>' + (i ? badge(i) : '') + '</div>' +
    '<div class="row">' + X.btn('pjOpen', null, 'Matsuko Editor で開く') + (e.cloud ? '' : X.btn('pjAdd', null, X.svg('plus') + '素材を追加', 'pri')) + X.ib('pjReload', null, 'reload', '読み込み直す') + '</div></div>';
  if (!i) return '<main class="main">' + head + '<div class="empty">' + (e.err ? h(e.err) + '<div class="row">' + X.btn('pjReload', null, '読み込み直す') + '</div>' : '読み込んでいます…') + '</div></main>';
  const tabs = '<div class="ptb" role="tablist">' + [['m', '素材'], ['c', 'クレジット'], ['s', '素材サイト']].map((t) => '<button role="tab" aria-selected="' + (V.tab === t[0]) + '" class="' + (V.tab === t[0] ? 'on' : '') + '" data-a="pjTab" data-v="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>';
  return '<main class="main">' + head + (V.work ? '<div class="bulk" role="status">' + h(V.work) + '</div>' : '') + tabs + (V.tab === 'm' ? matsTab(e, i) : V.tab === 'c' ? credTab(e, i) : siteTab(i)) + '</main>';
}
export function projView() {
  if (X.view() === 'pj') return listView();
  const e = cur();
  if (e) return oneView(e);
  return '<main class="main"><div class="empty">' + (V.busy || !V.ready ? '読み込んでいます…' : 'プロジェクトが見つかりません<div class="row">' + X.btn('view', 'pj', 'すべてのプロジェクト') + '</div>') + '</div></main>';
}
const selM = () => { const e = cur(), i = e && info(e); return i && V.tab === 'm' ? i.L.find((m) => m.id === V.sel) || null : null; };
export const projHasSel = () => !!selM();
export function projPanel() {
  const e = cur(), m = selM(); if (!m) return '';
  const h = X.h, i = info(e), s = ST[i.s[m.id]], n = i.n[m.id], ed = !e.cloud;
  const kv = (k, v) => (v ? '<span class="k">' + k + '</span><span class="v">' + v + '</span>' : '');
  const can = ed && !m.missing && m.file && /^(映像|画像|音声|テイク)$/.test(m.k);
  const prev = can ? '<div class="mpv" data-mpv="' + h('p:' + m.id) + '"></div>' : m.thumb && String(m.thumb).startsWith('data:image/') ? '<div class="mprev cp"><img src="' + h(m.thumb) + '" alt=""></div>' : '<div class="mprev k-' + (sameGroup(m.k, '画像') ? 'visual' : 'music') + '">' + X.svg(sameGroup(m.k, '画像') ? 'image' : 'note') + '</div>';
  const swap = ed && n && (sameGroup(m.k, '画像') || sameGroup(m.k, '音声'));
  return '<aside class="rp" aria-label="素材の情報"><div class="rph">' + X.ib('pjSel', '', 'back', '戻る', 'only-s') + '<b>素材の情報</b><span class="grow"></span>' + X.ib('pjSel', '', 'x', '閉じる', 'hide-s') + '</div><div class="rpb">' + prev +
    '<div><div class="mnm">' + h(fname(m)) + '</div><div class="mu">' + h([m.k, big(+m.size || 0)].filter(Boolean).join('・')) + '</div></div>' +
    '<div class="kvg">' + kv('状態', '<span class="st st-' + s[0] + '">' + s[1] + '</span>') + kv('使用', n ? n + ' か所' : 'なし') + kv('ダウンロード元', m.cred ? h(m.cred.name) : srcName(m) === '—' ? '<span class="t-wn">未設定</span>' : h(srcName(m))) + kv('クレジット', m.cred ? h(m.cred.credit || '') : '') + kv('場所', DESK && m.path ? '<span title="' + h(m.path) + '">' + h(m.path) + '</span>' : '') + '</div>' +
    (ed ? (m.missing ? X.btn('pjLink', m.id, 'ファイルを探す…', 'pri wide') : '') + '<div class="row">' + (m.sample ? '' : X.btn('pjCred', m.id, 'ダウンロード元を設定…')) + (swap ? X.btn('pjSwap', m.id, '素材を差し替え…') : '') + X.btn('pjDel', m.id, 'プロジェクトから削除', 'dng') + '</div>' : '') + '</div></aside>';
}
/** 素材の情報のプレビュー（web.ts の mountPrev が使う） */
export function projPrev(key) {
  if (!key.startsWith('p:')) return null;
  const e = cur(), m = selM(); if (!m || 'p:' + m.id !== key) return null;
  return { key, kind: m.k === 'テイク' ? '音声' : m.k, name: fname(m), ctx: {}, src: async () => {
    if (DESK) return convertFileSrc(m.path);
    if (!V.urls[m.id]) { const b = await webFile(e, m.id); if (!b) return ''; V.urls[m.id] = URL.createObjectURL(b); }
    return V.urls[m.id];
  } };
}

/* ---------- ダイアログ ---------- */
const act = (a, label, off, cls) => '<button class="btn ' + (cls || 'pri') + '" data-a="' + a + '"' + (off ? ' disabled' : '') + '>' + label + '</button>';
function libRows(L, type) {
  const h = X.h, d = V.dlg;
  return L.map((x) => '<label class="rrow"><input type="' + type + '" name="pjl" data-a="pjPick" data-v="' + h(x.key) + '"' + (d.pick.has(x.key) ? ' checked' : '') + '>' + (x.thumb ? '<img class="thm" src="' + h(x.thumb) + '" alt="" referrerpolicy="no-referrer">' : '<span class="fv">' + h(((/\.([a-z0-9]+)$/i.exec(x.name) || [])[1] || '').toUpperCase().slice(0, 4)) + '</span>') + '<span class="grow"><b>' + h(x.name) + '</b><span class="mu">' + h(x.sub || '') + '</span></span></label>').join('');
}
const libOf = (e, ok) => X.mats().filter((x) => !x.twin && ok(x) && !already(e.project, { path: DESK && !x.cloud ? x.path : '', f: x.name, size: x.size })).map((x) => ({ key: 'l:' + x.key, name: x.name, thumb: x.thumb, sub: [x.ctx.name, x.cloud && x.cloud.pv.startsWith('tm:') ? x.where[0] : ''].filter(Boolean).join('・'), x }));
function pickList(e) {
  const d = V.dlg, w = (d.q || '').trim().toLowerCase(), hit = (x) => !w || (x.name + ' ' + x.sub).toLowerCase().includes(w);
  if (d.t === 'add') return libOf(e, (x) => /^(映像|音声|画像)$/.test(x.kind)).filter(hit);
  const m = e.project.media.find((y) => y.id === d.id); if (!m) return [];
  return info(e).L.filter((y) => y.id !== m.id && !y.missing && y.file && sameGroup(m.k, y.k)).map((y) => ({ key: 'm:' + y.id, name: fname(y), thumb: y.thumb, sub: 'このプロジェクト' })).concat(libOf(e, (x) => sameGroup(m.k, x.kind))).filter(hit);
}
export function projDlg() {
  const d = V.dlg, e = cur(); if (!d || !e || !e.project) return '';
  const h = X.h, no = X.btn('pjNo', null, 'キャンセル'), er = d.err ? '<p class="er" role="alert">' + h(d.err) + '</p>' : '', off = !!V.work;
  const busy = V.work ? '<span class="grow mu" role="status">' + h(V.work) + '</span>' : '';
  if (d.t === 'add' || d.t === 'swap') {
    const L = pickList(e).slice(0, 200), add = d.t === 'add', m = add ? null : e.project.media.find((y) => y.id === d.id);
    return X.sheet(add ? '「' + h(e.name) + '」に素材を追加' : '「' + h(m ? fname(m) : '') + '」を差し替え',
      '<label class="srch pjq">' + X.svg('srch') + '<input data-in="pjq" type="search" placeholder="検索" aria-label="検索" value="' + h(d.q || '') + '"></label>' +
      (L.length ? '<div class="recl pjl">' + libRows(L, add ? 'checkbox' : 'radio') + '</div>' : '<div class="empty">該当する素材はありません</div>') + er,
      (busy || X.btn('pjFile', null, 'ファイルを選ぶ…') + '<span class="grow"></span>') + no + act(add ? 'pjAddOk' : 'pjSwapOk', add ? '追加' : '差し替える', off || !d.pick.size));
  }
  if (d.t === 'link') return X.sheet('ファイルを探す', er, busy + no + act('pjFile', 'ファイルを選ぶ…', off));
  if (d.t === 'del') {
    const u = d.ids.filter((id) => info(e).n[id]).length;
    return X.sheet('プロジェクトから削除', '<p>' + d.ids.length + ' 件の素材を「' + h(e.name) + '」から削除します。元のファイルは' + (DESK ? '残ります。' : 'パソコンに残りますが、このブラウザに保存した写しは削除されます。') + '</p>' + (u ? '<p class="er">使用中の素材が ' + u + ' 件あります。タイムラインのクリップも削除されます。</p>' : '') + er, busy + no + act('pjDelOk', '削除', off, 'dngp'));
  }
  if (d.t === 'copy') {
    const L = V.loc.filter((x) => x !== e);
    return X.sheet('別のプロジェクトにコピー', (L.length ? '<div class="recl pjl">' + L.map((x) => '<label class="rrow"><input type="radio" name="pjl" data-a="pjPick" data-v="' + h(x.key) + '"' + (d.pick.has(x.key) ? ' checked' : '') + '><span class="grow"><b>' + h(x.name) + '</b><span class="mu">' + h(x.place + (x.at ? '・' + X.whenOf(x.at) : '')) + '</span></span></label>').join('') + '</div>' : '<div class="empty">ほかのプロジェクトはありません</div>') + er, busy + no + act('pjCopyOk', 'コピー', off || !d.pick.size));
  }
  if (d.t === 'tm') return X.sheet('チームの保存先に追加', '<p class="mu">' + d.ids.length + ' 件</p><div class="recl pjl">' + X.tms().map((x) => '<label class="rrow"><input type="radio" name="pjl" data-a="pjPick" data-v="' + h(x.pv) + '"' + (d.pick.has(x.pv) ? ' checked' : '') + '><span class="grow"><b>' + h(x.name) + '</b></span></label>').join('') + '</div>' + er, busy + no + act('pjTmOk', '追加', off || !d.pick.size));
  if (d.t === 'cred') {
    const row = (k, name, sub) => '<label class="rrow"><input type="radio" name="pjl" data-a="pjPick" data-v="' + h(k) + '"' + (d.pick.has(k) ? ' checked' : '') + '><span class="grow"><b>' + h(name) + '</b>' + (sub ? '<span class="mu">' + h(sub) + '</span>' : '') + '</span></label>';
    return X.sheet('ダウンロード元を設定', '<div class="recl pjl">' + row('own', '自分の素材') + X.sites().map((x, k) => row('s:' + k, x.s.name, [x.label, x.s.credit].filter(Boolean).join('・'))).join('') + row('none', '未設定にする') + '</div>' + er, busy + no + act('pjCredOk', '設定', off || !d.pick.size));
  }
  return '';
}
export const projDlgOpen = () => !!V.dlg;
export function projClose() { if (V.work) return; V.dlg = null; V.err = ''; X.draw(); }
/** 検索の欄：入れるたびに一覧を絞り込む */
export function projInput(k, el) { if (k !== 'pjq' || !V.dlg) return false; V.dlg.q = el.value; X.draw(); return true; }
export function projChange(k, el) {
  if (k !== 'pjf') return false;
  const L = Array.from(el.files || []); el.value = ''; if (L.length) useFiles(L); return true;
}

/* ---------- 操作 ---------- */
/** ファイルを選ぶ欄。選んでいる間に画面を描き直しても切れないように、描き直さない場所（body）に置く */
function fileIn() {
  let f = document.getElementById('pjf');
  if (!f) { f = document.createElement('input'); f.type = 'file'; f.id = 'pjf'; f.dataset.ch = 'pjf'; f.hidden = true; document.body.appendChild(f); }
  return f;
}
/** 長くかかる作業：進み具合を出し、失敗はダイアログ（なければ知らせ）に出す */
async function run(text, fn) {
  if (V.work) return;
  V.work = text; if (V.dlg) V.dlg.err = ''; X.draw();
  try { await fn((t) => { V.work = t; X.draw(); }); V.dlg = null; }
  catch (e) { const m = X.cloudErr(e, X.pv()); if (m !== 'cancel') { if (V.dlg) V.dlg.err = m; else X.toast(m); } }
  V.work = ''; X.draw();
}
async function commit(e, ops, files) {
  await saveOps(e, ops, files);
  await (loading || Promise.resolve()); await projLoad(false);
  if (e.pkg || e.src) X.toast('変更しました。クラウドや .matsuko ファイルには、Matsuko Editor で保存すると反映されます');
}
const hm = () => { const d = new Date(), z = (n) => ('0' + n).slice(-2); return z(d.getHours()) + ':' + z(d.getMinutes()); };

/** 素材のファイル → プロジェクトの素材。src：{ path } か { blob }、cred：ダウンロード元。files に中身を入れる */
async function toMedia(L, tell, files) {
  const out = [];
  if (DESK) {
    /* チームの保存先の素材は、先にこの PC に置く */
    for (const x of L) if (x.cloud) { tell('「' + x.name + '」を読み込んでいます…'); x.path = (await X.keep(x)).path; }
    const R = await call('media_probe', { paths: L.map((x) => x.path) });
    R.forEach((r, k) => {
      const i = r.info; if (!i) throw new Error('「' + r.file + '」を読み込めませんでした' + (r.error ? '：' + r.error : ''));
      out.push(makeMedia({ id: uid('m'), f: r.file, k: i.kind, d: i.duration, size: r.size, res: i.res, path: r.path, np: !!i.needsProxy, pl: !!i.playable, noAudio: !i.hasAudio, cred: L[k].cred, added: hm() }));
    });
    return out;
  }
  for (const [k, x] of L.entries()) {
    tell('読み込んでいます ' + (k + 1) + '／' + L.length);
    const b = x.blob || (await X.cloudBlob(x.cloud.pv, x.cloud.id)), kind = kindOfName(x.name);
    if (kind === 'その他') throw new Error('「' + x.name + '」は対応していない形式です');
    let i; try { i = await probeWeb(X.typed(b, x.name), kind); } catch (e) { throw new Error('「' + x.name + '」：' + msg(e)); }
    const m = makeMedia({ id: uid('m'), f: x.name, k: kind, d: i.d, size: b.size, res: i.res, thumb: i.thumb, noAudio: i.noAudio, cred: x.cred, added: hm() });
    if (i.wf) { m.wf = i.wf; m.peaks = i.peaks; }
    files[m.id] = b; out.push(m);
  }
  return out;
}
const fromLib = (x) => ({ name: x.name, path: x.path, cloud: x.cloud, size: x.size, url: x.url, page: x.page, ctx: x.ctx, cred: credFromDownload({ url: x.url, page: x.page, at: x.at, ctx: x.ctx }) });
const picked = (e) => { const d = V.dlg; return pickList(Object.assign({}, e)).concat(d.q ? (() => { const q = d.q; d.q = ''; const L = pickList(e); d.q = q; return L; })() : []).filter((x, i, A) => d.pick.has(x.key) && A.findIndex((y) => y.key === x.key) === i); };
async function addThese(e, L, tell) {
  const files = {}, M = await toMedia(L, tell, files);
  tell('保存しています…');
  await commit(e, [{ t: 'add', media: M }], files);
  X.toast(M.length + ' 件を追加しました');
}
async function swapTo(e, id, to, tell) {
  const m = e.project.media.find((y) => y.id === id); if (!m) throw new Error('素材が見つかりません');
  const files = {}, ops = [];
  let tid = to.mid;
  if (!tid) { const N = (await toMedia([to], tell, files))[0]; if (!sameGroup(m.k, N.k)) throw new Error(m.k + 'の素材を選んでください'); ops.push({ t: 'add', media: [N] }); tid = N.id; }
  ops.push({ t: 'swap', from: id, to: tid });
  tell('保存しています…');
  await commit(e, ops, files); V.sel = tid;
  X.toast('差し替えました');
}
/** 選んだファイル（ブラウザ版は File、デスクトップ版は場所） */
function useFiles(L) {
  const e = cur(), d = V.dlg; if (!e || !d) return;
  const S = L.map((f) => (typeof f === 'string' ? { name: f.split(/[\\/]/).pop(), path: f } : { name: f.name, blob: f, size: f.size }));
  if (d.t === 'swap') { run('読み込んでいます…', (t) => swapTo(e, d.id, S[0], t)); return; }
  if (d.t === 'link') {
    run('読み込んでいます…', async (tell) => {
      const m = e.project.media.find((y) => y.id === d.id), files = {}; if (!m) throw new Error('素材が見つかりません');
      const N = (await toMedia([S[0]], tell, files))[0];
      if (!sameGroup(m.k, N.k)) throw new Error(m.k + 'のファイルを選んでください');
      const len = Math.max(0, ...eachSeq(e.project).flatMap((s) => s.clips.filter((c) => c.m === m.id).map((c) => c.out)));
      if (N.k !== '画像' && N.d + 0.1 < len) throw new Error('選んだファイルは、使っている範囲より短いため、つなぎ直せません');
      await commit(e, [{ t: 'link', id: m.id, path: N.path, f: N.f, size: N.size }], S[0].blob ? { [m.id]: S[0].blob } : {});
      X.toast('ファイルをつなぎ直しました');
    });
    return;
  }
  const F = S.filter((x) => !already(e.project, { path: x.path, f: x.name, size: x.size }));
  if (!F.length) { d.err = 'すでにプロジェクトにある素材です'; X.draw(); return; }
  run('読み込んでいます…', (t) => addThese(e, F, t));
}
const chosen = (v) => (v ? [v] : Array.from(V.ck)).filter((id) => cur().project.media.some((m) => m.id === id));

const ctx = (c) => (c ? { site: c.site || '', scope: c.sc || 'me', name: c.name, credit: c.credit || '', url: c.su || '', tid: c.tid || '', tat: c.tat || 0 } : null);
const metaOf = (m) => (m.cred ? { url: m.cred.dl || '', page: m.cred.page || m.cred.su || '', site: ctx(m.cred) } : null);
/** 素材のファイルの中身（ブラウザ版は IndexedDB、デスクトップ版は PC のファイル） */
async function fileOf(e, m) { if (!DESK) return webFile(e, m.id); const r = await fetch(await X.srcOf(m.path)); if (!r.ok) throw new Error('「' + fname(m) + '」が見つかりません'); return r.blob(); }

export const PROJ_ACT = {
  pjReload: () => { const e = cur(); if (e && e.cloud) { e.project = null; e.inf = null; X.draw(); loadOne(e); } else projLoad(true); },
  pjTab: (v) => { V.tab = v; X.draw(); },
  pjFlt: (v) => { V.flt = v; V.ck.clear(); X.draw(); },
  pjSel: (v) => { V.sel = v || ''; X.draw(); },
  pjCk: (v) => { if (V.ck.has(v)) V.ck.delete(v); else V.ck.add(v); X.draw(); },
  pjAll: (v, ev) => { const e = cur(), i = info(e), on = ev.target.checked; document.querySelectorAll('[data-a="pjCk"]').forEach((x) => { if (on) V.ck.add(x.dataset.v); else V.ck.delete(x.dataset.v); }); if (!i) V.ck.clear(); X.draw(); },
  pjNo: () => projClose(),
  pjPick: (v, ev) => { const d = V.dlg; if (!d) return; if (ev.target.type === 'radio') d.pick = new Set([v]); else if (d.pick.has(v)) d.pick.delete(v); else d.pick.add(v); X.draw(); },
  pjAdd: () => { V.dlg = { t: 'add', pick: new Set(), q: '' }; X.draw(); X.loadTm(); },
  pjSwap: (v) => { V.dlg = { t: 'swap', id: v, pick: new Set(), q: '' }; X.draw(); X.loadTm(); },
  pjLink: (v) => { V.dlg = { t: 'link', id: v }; X.draw(); PROJ_ACT.pjFile(); },
  pjDel: (v) => { V.dlg = { t: 'del', ids: chosen(v) }; X.draw(); },
  pjCopy: () => { V.dlg = { t: 'copy', ids: chosen(), pick: new Set() }; X.draw(); },
  pjCred: (v) => { V.dlg = { t: 'cred', ids: chosen(v), pick: new Set() }; X.draw(); },
  pjFile: async () => {
    if (!DESK) { const f = fileIn(); f.multiple = V.dlg.t === 'add'; f.click(); return; }
    try { const L = await call('media_pick', { multiple: V.dlg.t === 'add' }); if (L && L.length && V.dlg) useFiles(L); } catch (e) { X.toast(msg(e)); }
  },
  pjAddOk: () => { const e = cur(), L = picked(e).map((y) => fromLib(y.x)); if (L.length) run('読み込んでいます…', (t) => addThese(e, L, t)); },
  pjSwapOk: () => { const e = cur(), id = V.dlg.id, y = picked(e)[0]; if (y) run('読み込んでいます…', (t) => swapTo(e, id, y.x ? fromLib(y.x) : { mid: y.key.slice(2) }, t)); },
  pjDelOk: () => { const e = cur(), ids = V.dlg.ids; run('削除しています…', async () => { await commit(e, [{ t: 'rm', ids }]); V.ck.clear(); if (ids.includes(V.sel)) V.sel = ''; X.toast(ids.length + ' 件を削除しました'); }); },
  pjCredOk: () => {
    const e = cur(), ids = V.dlg.ids, k = Array.from(V.dlg.pick)[0], x = k.startsWith('s:') ? X.sites()[+k.slice(2)] : null;
    let op;
    if (k === 'own') op = { t: 'own', ids };
    else if (!x) op = { t: 'cred', ids, cred: null };
    else { const l = X.latest(x.sc, x.s.id); op = { t: 'cred', ids, cred: cleanCred({ site: x.s.id, sc: x.sc, name: x.s.name, su: x.s.url, credit: x.s.credit, at: Date.now(), tid: l ? l.id : '', tat: l ? l.at : undefined }) }; }
    run('保存しています…', async () => { await commit(e, [op]); V.ck.clear(); X.toast('ダウンロード元を設定しました'); });
  },
  pjCopyOk: () => {
    const e = cur(), to = V.loc.find((x) => V.dlg.pick.has(x.key)), ids = V.dlg.ids; if (!to) return;
    run('コピーしています…', async (tell) => {
      const files = {}, M = []; let had = 0, lost = 0;
      for (const id of ids) {
        const m = e.project.media.find((y) => y.id === id);
        if (!m || !m.file || m.missing) { lost++; continue; }
        if (already(to.project, { path: m.path, f: m.f, size: m.size })) { had++; continue; }
        const c = copyMedia(m, uid('m'));
        if (!DESK) { const b = await webFile(e, id); if (!b) { lost++; continue; } files[c.id] = b; tell('コピーしています ' + (M.length + 1) + '／' + ids.length); }
        M.push(c);
      }
      if (!M.length) throw new Error(had ? '「' + to.name + '」にすでにある素材です' : 'コピーできる素材がありません');
      await commit(to, [{ t: 'add', media: M }], files); V.ck.clear();
      X.toast('「' + to.name + '」に ' + M.length + ' 件をコピーしました' + (had ? '（' + had + ' 件はすでにあります）' : '') + (lost ? '（' + lost + ' 件はファイルがありません）' : ''));
    });
  },
  pjLib: () => {
    const e = cur(), L = chosen().map((id) => e.project.media.find((m) => m.id === id)).filter((m) => m.file && !m.missing);
    if (!L.length) { X.toast('追加できる素材がありません'); return; }
    if (!DESK && !X.pv()) { X.toast('クラウドにログインしてください'); return; }
    run('追加しています…', async (tell) => {
      let n = 0;
      if (DESK) n = await call('mb_library_add', { items: L.map((m) => { const c = m.cred || {}; return { id: uid('p'), at: Date.now(), name: String(m.path).split(/[\\/]/).pop(), path: m.path, url: c.dl || '', page: c.page || '', ctx: ctx(m.cred) || {}, state: 'done', size: +m.size || 0 }; }) });
      else {
        const have = new Set(X.mats().map((x) => dupKey(x.name, x.size)));
        for (const m of L) {
          const b = await webFile(e, m.id); if (!b || have.has(dupKey(m.f, b.size))) continue;
          tell('アップロードしています ' + (n + 1) + '／' + L.length);
          await X.upload(m.f, b, metaOf(m)); n++;
        }
      }
      V.ck.clear(); if (n) await X.reloadMats();
      X.toast(n ? 'すべての素材に ' + n + ' 件を追加しました' : 'すでに追加されています');
    });
  },
  pjTm: () => { const T = X.tms(); V.dlg = { t: 'tm', ids: chosen(), pick: new Set(T.length === 1 ? [T[0].pv] : []) }; X.draw(); },
  pjTmOk: () => {
    const e = cur(), pv = Array.from(V.dlg.pick)[0], L = V.dlg.ids.map((id) => e.project.media.find((m) => m.id === id)).filter((m) => m && m.file && !m.missing);
    run('追加しています…', async (tell) => {
      if (!L.length) throw new Error('追加できる素材がありません');
      const have = await X.tmHas(pv); let n = 0;
      for (const m of L) {
        const b = await fileOf(e, m); if (!b || have.has(dupKey(m.f, b.size))) continue;
        tell('アップロードしています ' + (n + 1) + '／' + L.length);
        await X.upload(m.f, b, metaOf(m), pv); n++;
      }
      V.ck.clear(); if (n) X.tmReload(pv);
      X.toast(n ? 'チームの保存先に ' + n + ' 件を追加しました' : 'すでに追加されています');
    });
  },
  pjCopyCred: () => { const e = cur(); X.copyText(credits(e, info(e))).then(() => X.toast('コピーしました'), () => X.toast('コピーできませんでした')); },
  pjOpen: () => {
    const e = cur(); if (!e) return;
    if (e.cloud && e.cloud.startsWith('tm:')) {
      if (DESK) call('app_open_gd', { id: 'tm:' + e.id, name: e.cloud }).catch((x) => X.toast(msg(x)));
      else location.href = new URL('../editor/', location.href).href + '?share=' + encodeURIComponent(e.cloud.slice(3)) + '&cloud=tm&id=' + encodeURIComponent(e.id);
      return;
    }
    if (DESK) (e.cloud ? call('app_open_gd', { id: (e.cloud === 'od' ? 'od:' : '') + e.id, name: e.file }) : call('app_open_project', { dir: e.dir })).catch((x) => X.toast(msg(x)));
    else location.href = new URL('../editor/', location.href).href + (e.cloud ? '?cloud=' + e.cloud + '&id=' : '?open=') + encodeURIComponent(e.id);
  },
};
