// @ts-nocheck
// Scenario Writer の「使用した著作物」との連携（docs/scenario-field-plan.md）
// - 素材の情報から、使用した著作物（企画書の cw_…）に 1 件追加する。書くときだけつなぐ（core/swRoom.ts）
// - 添付書類をまとめる：権利処理番号の順に、規約の写しと、手元の証明書（画像・PDF）を 1 つの PDF にする。
//   PDF はこの端末で作り、選んだファイルはどこにも送らない
import { imgPdf } from '../core/imgPdf';
import { editOnce, readSnap } from '../core/swRoom';
import { findWork, newWork, workKey, workNos } from '../core/works';
import { slices } from '../core/shotEdit';
import { pickText } from '../core/termsSel';
import { splitKey } from '../core/termsNote';
import { pjLabel } from '../team/panel';

let X = null; // web.ts から渡される道具
let F = null; // 開いている画面の入力
const ST = ['未確認', '許諾済み（証明書を添付）', '著作権フリー（規約を添付）', '許諾が不要（自作など）'];
const PKEY = 'ymb.wkpj';
export function worksInit(x) { X = x; }
const net = () => ({ api: X.api, base: X.API.replace(/\/api\/$/, ''), pid: (X.me() || {}).pid || '' });
const lastPj = () => { let v = ''; try { v = localStorage.getItem(PKEY) || ''; } catch (e) { } const L = X.pjs(); return L.some((p) => p.id === v) ? v : (L[0] || {}).id || ''; };
const keepPj = (v) => { try { localStorage.setItem(PKEY, v); } catch (e) { } };
const err = (e) => { X.st.err = String((e && e.message) || e); X.st.busy = false; X.draw(); };
const opt = (v, t, cur) => '<option value="' + X.h(v) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + X.h(t) + '</option>';
const pjSel = (cur) => '<label class="fld"><span>プロジェクト</span><select data-ch="wkPj">' + X.pjs().map((p) => opt(p.id, pjLabel(p) || '無題のプロジェクト', cur)).join('') + '</select></label>';
const fld = (k, l, ph) => '<label class="fld"><span>' + l + '</span><input data-ch="wk_' + k + '" value="' + X.h(F[k] || '') + '" maxlength="300"' + (ph ? ' placeholder="' + ph + '"' : '') + '></label>';

/** 自分だけの写しを共有できるチーム（書き込むプロジェクトのチーム） */
function shTo() { const p = F && F.tc && (F.tc.sc || 'me') === 'me' && X.pjs().find((x) => x.id === F.pj), t = p && (p.team || p.id); return t && X.canEditScope(t) ? t : ''; }
export function worksDlg() {
  const st = X && X.st; if (!st || !F) return '';
  if (st.dlg === 'wkAdd') {
    return X.sheet('使用した著作物に追加', '<div class="form">' + pjSel(F.pj) +
      '<label class="fld"><span>種類</span><select data-ch="wk_g">' + opt('ア', '音楽・効果音', F.g) + opt('イ', '写真・図・映像', F.g) + '</select></label>' + fld('n', F.g === 'ア' ? '曲名' : '名称') +
      (F.g === 'ア' ? fld('c', '作詞・作曲者名') + fld('p', '歌手・演奏家名') : fld('p', '著作者名')) + fld('s', '配布元（サイト名と URL）') +
      '<label class="fld"><span>許諾</span><select data-ch="wk_st">' + ST.map((t, i) => opt(i, t, F.st)).join('') + '</select></label>' +
      '<p class="mu">' + (F.tc ? '規約の写し（' + X.h(X.day(F.tc.at)) + '）も記録します' : '規約の写しはありません') + '</p>' + (shTo() ? '<label class="ck"><input type="checkbox" data-ch="wkSh"' + (F.sh ? ' checked' : '') + '> 規約の写しをチームに共有する</label>' : '') + (st.err ? '<p class="er">' + X.h(st.err) + '</p>' : '') + '</div>',
      X.btn('close', null, 'キャンセル') + '<button class="btn pri" data-a="wkAddOk"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '追加しています…' : '追加') + '</button>');
  }
  if (st.dlg === 'wkDocs') {
    const L = F.L;
    const rows = !L ? '<p class="mu">' + (st.err ? '' : '読み込んでいます…') + '</p>' : !L.length ? '<p class="mu">使用した著作物は、まだ登録されていません</p>' : '<div class="wkds">' + L.map((w, i) => '<div class="wkd"><b class="wkno">' + w.no + '</b><div class="grow"><b>' + X.h(w.x.n || '名称未記入') + '</b><span class="mu">' + X.h(ST[+w.x.st || 0].replace(/（.*/, '')) + '</span>' +
      (w.tc ? '<label class="ck"><input type="checkbox" data-ch="wkTc" value="' + i + '"' + (w.on ? ' checked' : '') + '> 規約の写し（' + X.h(X.day(w.tc.at)) + '）' + (w.ex.length ? '・ほかのページ ' + w.ex.length + ' 件' : '') + '</label>' : '') +
      w.files.map((f, j) => '<span class="wkf"><span>' + X.h(f.name) + '</span><button class="lnkb" data-a="wkFdel" data-v="' + i + ':' + j + '">削除</button></span>').join('') +
      (!w.tc && !w.files.length && +w.x.st !== 3 ? '<span class="t-wn">書類がありません</span>' : '') + '</div>' + X.btn('wkFile', i, 'ファイルを追加…', 'sm') + '</div>').join('') + '</div>';
    const n = (L || []).reduce((a, w) => a + (w.tc && w.on ? 1 : 0) + w.files.length, 0);
    return X.sheet('添付書類をまとめる', '<div class="form">' + pjSel(F.pj) + rows + (L && L.length ? '<label class="ck"><input type="checkbox" data-ch="wkIdx"' + (F.idx ? ' checked' : '') + '> 先頭に一覧のページを付ける</label><p class="mu">番号の順に並べ、各ページの右上に番号を赤で入れます。追加したファイルは、この端末の中だけで使います。</p>' : '') + (st.err ? '<p class="er">' + X.h(st.err) + '</p>' : '') + '</div>',
      X.btn('close', null, 'キャンセル') + '<button class="btn pri" data-a="wkPdf"' + (st.busy || !n ? ' disabled' : '') + '>' + (st.busy ? '作成しています…' : 'PDF を作る') + '</button>');
  }
  return '';
}
export function worksChange(k, el) {
  if (k === 'wkPj') { F.pj = el.value; keepPj(F.pj); X.st.err = ''; if (X.st.dlg === 'wkDocs') docs(); else X.draw(); return true; }
  if (k === 'wkTc') { F.L[+el.value].on = el.checked; X.draw(); return true; }
  if (k === 'wkSh') { F.sh = el.checked; return true; }
  if (k === 'wkIdx') { F.idx = el.checked; return true; }
  if (k.startsWith('wk_')) { F[k.slice(3)] = el.value; if (k === 'wk_g') X.draw(); return true; }
  return false;
}
async function docs() {
  const f = F; f.L = null; X.draw();
  try {
    const tp = X.pjs().find((x) => x.id === f.pj), tm = tp && (tp.team || tp.id);
    const s = (await Promise.all([readSnap(net(), f.pj), X.loadTm(tm).catch(() => { })]))[0]; if (F !== f || s.id !== f.pj) return;
    f.title = s.plan.title || '';
    f.L = workNos(s.plan, s.rows).map(([k, no]) => { const x = s.plan[k], tc = x.g === 'ウ' ? null : x.tc && x.tc.id ? x.tc : bySite(x.s); return { no, x, tc, on: !!tc && +x.st !== 3, ex: more(tc, x), files: [] }; });
    X.draw();
  } catch (e) { if (F === f) err(e); }
}
/** 同じサイトの、ほかのページの写し。素材の配布ページは、出典に書いた URL と同じものだけ */
function more(tc, x) {
  if (!tc || splitKey(tc.site).pid) return []; const sc = tc.sc || 'me';
  return X.pagesOf(sc, tc.site).filter((p) => !p.m || String(x.s || '').includes(p.url)).map((p) => { const l = (X.st.latest[sc] || {})[p.key]; return l ? { sc, site: p.key, id: l.id, at: l.at } : null; }).filter(Boolean);
}
/** 出典に書いたサイトの、いちばん新しい写し */
function bySite(s) {
  const t = String(s || '').toLowerCase(), host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const p = X.pjs().find((x) => x.id === F.pj), tm = p && (p.team || p.id);
  for (const [sc, L] of [[tm, X.st.team[tm] || []], ['me', X.st.mine]]) {
    const y = t && L.find((q) => (q.name && t.includes(q.name.toLowerCase())) || (host(q.url) && t.includes(host(q.url)))), l = y && (X.st.latest[sc] || {})[y.id];
    if (l) return { sc, site: y.id, id: l.id, at: l.at };
  }
  return null;
}

/* ---------- PDF ---------- */
const W = 1240, H = 1754, MX = 100;
function page(no) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#000'; g.textBaseline = 'top';
  if (no) { g.save(); g.fillStyle = '#d00000'; g.font = '700 54px "Noto Sans JP","Yu Gothic",sans-serif'; g.textAlign = 'right'; g.fillText(no, W - 60, 44); g.restore(); }
  return { c, g };
}
const jpg = (c) => new Promise((ok, ng) => c.toBlob((b) => (b ? b.arrayBuffer().then((a) => { const p = { jpg: new Uint8Array(a), w: c.width, h: c.height }; c.width = c.height = 0; ok(p); }) : ng(new Error('ページを作成できませんでした'))), 'image/jpeg', 0.86));
const font = (px, b) => (b ? '700 ' : '') + px + 'px "Noto Sans JP","Yu Gothic",sans-serif';
function wrap(g, s, w) {
  const o = []; let l = '';
  for (const t of String(s).match(/[A-Za-z0-9.,:;/?&=%#@+~_'-]+|[\s\S]/gu) || []) {
    if (g.measureText(l + t).width <= w) { l += t; continue; }
    if (g.measureText(t).width > w) { for (const ch of t) { if (g.measureText(l + ch).width > w) { o.push(l); l = ''; } l += ch; } continue; }
    o.push(l); l = t === ' ' ? '' : t;
  }
  o.push(l); return o;
}
/** 文をページに流す。L は [文, 大きさ, 太字] */
async function textPages(no, L) {
  const out = []; let p = page(no), y = 120;
  for (const [s, px, b] of L) {
    p.g.font = font(px, b); const lh = Math.round(px * 1.6);
    for (const l of wrap(p.g, s, W - MX * 2)) {
      if (y + lh > H - 90) { out.push(await jpg(p.c)); p = page(no); p.g.font = font(px, b); y = 120; }
      p.g.fillText(l, MX, y); y += lh;
    }
  }
  out.push(await jpg(p.c)); return out;
}
function fit(p, img, w, h) { const top = 120, s = Math.min((W - 120) / w, (H - top - 60) / h); p.g.drawImage(img, (W - w * s) / 2, top, w * s, h * s); }
let PJ = null;
function pdfjs() {
  return PJ || (PJ = new Promise((ok, ng) => {
    const b = X.DESK ? new URL('/sw/', location.href).href : 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/', s = document.createElement('script');
    s.src = b + 'pdf.min.js'; s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = b + 'pdf.worker.min.js'; ok(window.pdfjsLib); }; s.onerror = () => { PJ = null; ng(new Error('PDF を読み込めません。画像（JPG・PNG）でお試しください')); }; document.head.appendChild(s);
  }));
}
async function filePages(no, f) {
  if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
    const lib = await pdfjs(); let d; try { d = await lib.getDocument({ data: await f.arrayBuffer(), isEvalSupported: false }).promise; } catch (e) { throw new Error('「' + f.name + '」を開けませんでした'); }
    const o = [];
    for (let i = 1; i <= d.numPages; i++) {
      const q = await d.getPage(i), v0 = q.getViewport({ scale: 1 }), v = q.getViewport({ scale: Math.min(3, (W - 120) / v0.width) }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height;
      await q.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; const p = page(no); fit(p, c, c.width, c.height); c.width = 0; o.push(await jpg(p.c));
    }
    d.destroy(); return o;
  }
  let b; try { b = await createImageBitmap(f); } catch (e) { throw new Error('「' + f.name + '」を開けませんでした'); }
  const p = page(no); fit(p, b, b.width, b.height); b.close(); return [await jpg(p.c)];
}
/** 縦に長いスクリーンショットは、読める大きさのままページに分ける */
async function longPages(no, c) {
  const o = [];
  for (const [y, n] of slices(c.width, c.height, W - 120, H - 180)) { const p = page(no), s = Math.min((W - 120) / c.width, (H - 180) / n); p.g.drawImage(c, 0, y, c.width, n, (W - c.width * s) / 2, 120, c.width * s, n * s); o.push(await jpg(p.c)); }
  c.width = 0; return o;
}
/** 写し 1 件のページ（文と画像） */
async function copyPages(no, tc, sub) {
  const sc = tc.sc || 'me'; let c = null; try { c = await X.copy(sc, tc.site, tc.id); } catch (e) { /* 下で知らせる */ }
  if (!c) throw new Error((no ? no + ' の' : '') + '規約の写しを読み込めませんでした。保存したメンバーが作成するか、チェックを解除してください');
  const s = X.siteOf(sc, tc.site), t = pickText(c.text, c.sel), u = c.url || (s && s.terms) || '';
  const out = await textPages(no, [['利用規約の写し' + (c.sel ? '（抜粋）' : '') + (s ? '　' + s.name : ''), 32, 1], [(u ? u + '　' : '') + '保存した日　' + X.day(tc.at || c.at), 20], ...(c.sel ? [['全文は、上の URL のページから保存したものです。必要な部分だけを載せています。', 20]] : []), ...(sub ? [[sub, 20]] : []), [' ', 16]].concat(t.replace(/\n{3,}/g, '\n\n').split('\n').map((l) => [l || ' ', 22])));
  for (const q of await X.shotPages(sc, tc.site, tc.id)) out.push(...(q instanceof File ? await filePages(no, q) : await longPages(no, q)));
  return out;
}
/** 写し 1 件を PDF で保存する */
export async function copyPdf(sc, site, id) {
  const s = X.siteOf(sc, site), n = (s ? s.name : '規約') + ' 規約の写し';
  return save(n.replace(/[\\/:*?"<>|]/g, '_') + '.pdf', await imgPdf(await copyPages('', { sc, site, id }, ''), n));
}
async function make(f) {
  const out = [];
  if (f.idx) out.push(...await textPages('', [['添付書類の一覧', 40, 1], [f.title, 28], [' ', 20]].concat(f.L.flatMap((w) => [[w.no + '　' + (w.x.n || '名称未記入'), 26, 1], ...([w.x.c, w.x.p, w.x.s].some(Boolean) ? [['　　' + [w.x.c, w.x.p, w.x.s].filter(Boolean).join('　'), 22]] : []), ['　　許諾：' + ST[+w.x.st || 0].replace(/（.*/, '') + '　書類：' + ([w.tc && w.on ? '規約の写し' : ''].concat(w.files.map((q) => q.name)).filter(Boolean).join('、') || 'なし'), 22], [' ', 12]]))));
  for (const w of f.L) {
    if (w.tc && w.on) for (const tc of [w.tc].concat(w.ex)) out.push(...await copyPages(w.no, tc, '対象　' + (w.x.n || '')));
    for (const q of w.files) out.push(...await filePages(w.no, q));
  }
  return imgPdf(out, (f.title || '番組') + ' 添付書類');
}
async function save(name, u8) {
  if (X.DESK) { const p = await X.call('save_pick', { name, ext: 'pdf' }); if (!p) return false; await window.__TAURI_INTERNALS__.invoke('save_write', u8); return true; }
  const a = document.createElement('a'), u = URL.createObjectURL(new Blob([u8], { type: 'application/pdf' })); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return true;
}
const open = (d) => { X.st.err = ''; X.st.busy = false; X.st.dlg = d; };

export const WORKS_ACT = {
  wkAdd: (v) => {
    const x = X.mat(v); if (!x) return; const c = x.ctx || {}, s = x.site, k = X.kind(x), l = c.site ? (X.st.latest.me || {})[c.site] : null;
    F = { pj: lastPj(), g: k === 'music' || k === 'se' ? 'ア' : 'イ', n: x.name.replace(/\.[^.]+$/, ''), c: '', p: '', s: [c.name || (s && s.name) || '', x.page].filter(Boolean).join(' '), st: 0, cr: c.credit || (s && s.credit) || '', page: x.page,
      sh: true, tc: c.tid ? { sc: c.scope || 'me', site: c.site, id: c.tid, at: c.tat || 0 } : l ? { sc: 'me', site: c.site, id: l.id, at: l.at } : null };
    open('wkAdd'); X.draw();
  },
  wkAddOk: async () => {
    const f = F, st = X.st; if (st.busy) return; if (!String(f.n).trim()) { st.err = (f.g === 'ア' ? '曲名' : '名称') + 'を入力してください'; X.draw(); return; }
    st.busy = true; st.err = ''; X.draw(); keepPj(f.pj);
    try {
      const sn = await readSnap(net(), f.pj); let had = false;
      const chk = (p) => findWork(p, f.n, f.page), to = f.sh && shTo();
      if (to && !chk(sn.plan)) { try { const j = await X.shareCopy(to, f.tc.site, f.tc.id); f.tc = { sc: j.sc, site: j.site, id: j.id, at: j.at }; } catch (e) { throw new Error('規約の写しを共有できませんでした：' + ((e && e.message) || e)); } }
      if (chk(sn.plan)) had = true;
      else await editOnce(net(), sn, ['plan'], (d) => { const p = d.read('plan'); if (chk(p)) { had = true; return; } const w = newWork(p, { g: f.g, n: f.n.trim(), c: f.g === 'ア' ? f.c : '', p: f.p, s: f.s, st: +f.st || 0 }); if (f.cr) w.cr = f.cr; if (f.tc) w.tc = f.tc; d.set('plan', '', workKey(), w); });
      if (F !== f) return; X.close(); F = null; X.toast(had ? 'すでに登録されています' : '使用した著作物に追加しました');
    } catch (e) { if (F === f) err(e); }
  },
  wkDocs: () => { F = { pj: lastPj(), L: null, idx: true, title: '' }; open('wkDocs'); docs(); },
  wkFile: (v) => { const f = F, i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = 'image/*,.pdf,application/pdf'; i.onchange = () => { if (F !== f || !f.L) return; f.L[+v].files.push(...i.files); X.draw(); }; i.click(); },
  wkFdel: (v) => { const [i, j] = v.split(':').map(Number); F.L[i].files.splice(j, 1); X.draw(); },
  wkPdf: async () => {
    const f = F, st = X.st; if (st.busy) return; st.busy = true; st.err = ''; X.draw();
    try { const u = await make(f); if (F !== f) return; const ok = await save((f.title || '番組').replace(/[\\/:*?"<>|]/g, '_') + '_添付書類.pdf', u); st.busy = false; if (ok) { X.close(); F = null; X.toast('添付書類を保存しました'); } else X.draw(); } catch (e) { if (F === f) err(e); }
  },
};
