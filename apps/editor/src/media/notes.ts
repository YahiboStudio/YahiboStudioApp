// @ts-nocheck
// 規約の写し：重要な言葉の印、確認メモ、追加のページ（docs/terms-copy-plan.md の T4）
import { MAT } from '../core/contestMat';
import { ANS, ASK, KW, ansLabel, countKw, pageId, pageKey, splitKey, splitKw } from '../core/termsNote';

let X = null; // web.ts から渡される道具
let pick = ''; // 根拠の行を選んでいる項目
let open = null; // 写しの画面で、確認メモを開いているか（はじめは、幅の広い画面だけ開く）
let F = null; // ページを追加する画面の入力
const at = {}; // 言葉ごとの、今いる場所
export function notesInit(x) { X = x; }

/* ---------- 記録（st.notes[持ち主][サイト][項目] = { v, byName, at }） ---------- */
export function notesSet(sc, L) { const o = {}; (L || []).forEach((r) => { (o[r.site] = o[r.site] || {})[r.k] = r; }); X.st.notes[sc] = o; }
export const noteOf = (sc, site, k) => ((X.st.notes[sc] || {})[site] || {})[k] || null;
async function put(sc, site, k, v) {
  const j = await X.api('media/terms/note', { scope: sc, site, k, v }), N = X.st.notes[sc] = X.st.notes[sc] || {}, o = N[site] = N[site] || {};
  if (v == null) delete o[k]; else o[k] = { site, k, v: j.v, at: j.at, byName: sc === 'me' ? '' : X.myName() };
}
/** 規約を最後に確かめた日（保存した日か、変更がないことを確かめた日の新しいほう） */
export const checkedAt = (sc, site, l) => { const c = noteOf(sc, site, 'chk'); return Math.max(l ? l.at : 0, c ? c.at : 0); };

/* ---------- 追加のページ ---------- */
export function pagesOf(sc, site) {
  const o = (X.st.notes[sc] || {})[site] || {};
  return Object.keys(o).filter((k) => k.startsWith('p.')).map((k) => ({ id: k.slice(2), key: pageKey(site, k.slice(2)), label: o[k].v.label, url: o[k].v.url, m: !!o[k].v.m, at: o[k].at })).sort((a, b) => a.m - b.m || a.at - b.at);
}
/** 「サイト__ページ」を、そのページを規約とするサイトとして返す */
export function pageSite(sc, id, L) {
  const { site, pid } = splitKey(id), b = pid && L.find((x) => x.id === site), n = b && noteOf(sc, site, 'p.' + pid);
  return n ? Object.assign({}, b, { id, base: site, name: b.name + '：' + n.v.label, label: n.v.label, terms: n.v.url, mat: !!n.v.m }) : null;
}
export async function addPage(sc, site, label, url, m) {
  const id = pageId(url); await put(sc, site, 'p.' + id, Object.assign({ label: String(label).trim().slice(0, 80), url }, m ? { m: 1 } : {})); return pageKey(site, id);
}
export function pagesBox(sc, s, ed) {
  const L = pagesOf(sc, s.id); if (!L.length && !ed) return '';
  return '<div class="fld"><label>ほかのページの規約</label>' + (L.length ? '<ul class="cps">' + L.map((p) => { const l = (X.st.latest[sc] || {})[p.key], c = X.st.chg[sc + '|' + p.key]; return '<li><span class="grow"><b>' + X.h(p.label) + '</b><span class="mu">' + (p.m ? '素材の配布ページ・' : '') + (c ? '<span class="t-wn">変更あり</span>' : l ? X.day(l.at) : '写しなし') + '</span></span>' + X.btn('sel', p.key, '開く', 'sm') + '</li>'; }).join('') + '</ul>' : '') +
    (ed ? '<div class="row">' + X.btn('ntPage', sc + '|' + s.id, 'ページを追加…') + '</div>' : '') + '</div>';
}

/* ---------- 確認メモ ---------- */
const short = (t) => (t.length > 70 ? t.slice(0, 70) + '…' : t);
/* コンテストの素材の規定を、メモの横（狭い画面では下）に並べる。選んだコンテストは、この端末に覚える */
const CKEY = 'ymb.ctm';
const ctm = () => { try { const v = localStorage.getItem(CKEY) || ''; return MAT[v] ? v : ''; } catch (e) { return ''; } };
function ctBox(o, ed) {
  const k = ctm(), m = MAT[k], q = o['q.contest'], a = q ? q.v.v : '';
  return '<div class="ntc"><label class="ntcs"><span>コンテストの規定</span><select data-ch="ntCt"><option value="">選択しない</option>' + Object.keys(MAT).map((x) => '<option value="' + x + '"' + (x === k ? ' selected' : '') + '>' + X.h(MAT[x].n) + '</option>').join('') + '</select></label>' +
    (!m ? '' : '<p class="mu">' + X.h(m.r) + 'の素材に関する規定の要約</p><ul>' + m.u.map((x) => '<li>' + X.h(x.t) + '</li>').join('') + '</ul><b class="ntch">添付・記入するもの</b><ul>' + m.d.map((x) => '<li>' + X.h(x) + '</li>').join('') + '</ul>' +
      (a === 'n' ? '<div class="warnbox">この規約は「コンテスト・放送」が不可と記録されています</div>' : a === 'y' || !ed ? '' : '<p class="mu">「コンテスト・放送」を、' + (a === 'c' ? '条件と照らし合わせて確認してください' : '確認メモに記録してください') + '</p>') + '<p class="mu">提出の前に、公式の要項で確認してください</p>') + '</div>';
}
/** view は、写しを見ている画面（根拠の行を選べる） */
export function noteBox(sc, site, ed, view) {
  const l = (X.st.latest[sc] || {})[site], o = (X.st.notes[sc] || {})[site] || {}, any = ASK.some(([k]) => o['q.' + k]) || o.memo;
  if (!ed && !any) return '';
  const last = Object.keys(o).filter((k) => k[0] === 'q' || k === 'memo').map((k) => o[k]).sort((a, b) => b.at - a.at)[0];
  const old = l && ASK.some(([k]) => o['q.' + k] && o['q.' + k].v.v && o['q.' + k].at < l.at), id = sc + '|' + site;
  const sh = !view || (open == null ? innerWidth > 760 : open), sum = sh ? '' : '<span class="mu">' + (ASK.filter(([k]) => o['q.' + k] && o['q.' + k].v.v).length + ' / ' + ASK.length + ' 件を記録') + '</span>';
  const hd = '<section class="ntb"><div class="sh">' + (view ? '<button class="ntf0" data-a="ntOpen" aria-expanded="' + sh + '"><span>' + (sh ? '▼' : '▶') + '</span>確認メモ</button>' + sum : '<h2>確認メモ</h2>') + '</div>';
  if (!sh) return hd + '</section>';
  return hd + '<div class="ntg"><div>' + (old ? '<div class="warnbox">確認したあとに、規約の新しい写しが保存されています。もう一度確認してください</div>' : '') +
    ASK.map(([k, t]) => {
      const q = o['q.' + k], v = q ? q.v : { v: '' };
      return '<div class="ntr"><label for="nt-' + k + '">' + t + '</label>' + (ed ? '<select id="nt-' + k + '" data-ch="ntAns" data-k="' + X.h(id + '|' + k) + '">' + ANS.map(([a, b]) => '<option value="' + a + '"' + (a === v.v ? ' selected' : '') + '>' + b + '</option>').join('') + '</select>' : '<b class="nta-' + (v.v || 'x') + '">' + ansLabel(v.v) + '</b>') +
        '<div class="ntt">' + (v.t ? '<button class="lnkb ntq" data-a="ntGo" data-v="' + X.h(id + '|' + k) + '" title="' + X.h(v.t) + '">「' + X.h(short(v.t)) + '」</button>' : '') +
        (ed && view ? '<button class="lnkb" data-a="ntPick" data-v="' + X.h(k) + '">' + (pick === k ? '選択をやめる' : v.t ? '根拠を変更' : '根拠を選択') + '</button>' : '') + (ed && v.t ? '<button class="lnkb" data-a="ntClr" data-v="' + X.h(id + '|' + k) + '">根拠を削除</button>' : '') + '</div></div>';
    }).join('') +
    (ed ? '<textarea class="ntm" rows="2" maxlength="2000" data-ch="ntMemo" data-k="' + X.h(id) + '" aria-label="メモ" placeholder="メモ">' + X.h(o.memo ? o.memo.v : '') + '</textarea>' : o.memo ? '<div class="val pre">' + X.h(o.memo.v) + '</div>' : '') +
    '<p class="mu ntf">' + (last ? '最後の変更：' + X.h([last.byName, X.day(last.at)].filter(Boolean).join('　')) : 'ご自身で規約を読んで判断した結果を記録します') + '</p></div>' + ctBox(o, ed) + '</div></section>';
}
/** 素材の情報に出す、短いまとめ */
export function noteSum(sc, site) {
  const o = (X.st.notes[sc] || {})[site] || {};
  return ASK.filter(([k]) => o['q.' + k] && o['q.' + k].v.v).map(([k, t]) => '<span class="nts">' + t + '：<b class="nta-' + o['q.' + k].v.v + '">' + ansLabel(o['q.' + k].v.v) + '</b></span>').join('');
}

/* ---------- 言葉の印 ---------- */
export const hl = (t) => splitKw(String(t)).map((x) => (x.k < 0 ? X.h(x.t) : '<mark data-kw="' + x.k + '">' + X.h(x.t) + '</mark>')).join('');
export function kwBar(t) {
  const n = countKw(t || ''); if (!n.some(Boolean)) return '';
  return '<div class="kwb" role="group" aria-label="重要な言葉">' + KW.map((k, i) => (n[i] ? '<button data-a="kwGo" data-v="' + i + '" title="次の「' + k.label + '」に移動">' + k.label + '<span class="mu">' + n[i] + '</span></button>' : '')).join('') + '</div>';
}
export const pickBar = () => (pick ? '<div class="ntp"><span>根拠になる行を選択してください（' + X.h((ASK.find((a) => a[0] === pick) || [])[1]) + '）</span>' + X.btn('ntPick', pick, 'キャンセル', 'sm') + '</div>' : '');
export const picking = () => !!pick;
export function notesLeave() { if (pick && !(X.cur() && !X.cur().web && X.cur().b)) pick = ''; }
const seen = (e) => e.getClientRects().length > 0;
const cells = () => [...document.querySelectorAll('.cmpw .dif td.r, .cmpw .uni>div:not(.fold):not(.u-d)')].filter(seen);
const textOf = (e) => (e.dataset.t != null ? e.dataset.t : e.textContent);
function flash(e) { document.querySelectorAll('.kwc').forEach((x) => x.classList.remove('kwc')); e.classList.add('kwc'); e.scrollIntoView({ block: 'center' }); }
document.addEventListener('click', async (e) => {
  if (!pick || !X) return; const c = e.target.closest('.cmpw .dif td.r, .cmpw .uni>div'), t = X.cur(); if (!c || !t || !cells().includes(c)) return;
  const tx = textOf(c).trim().slice(0, 400); if (!tx) return;
  const k = pick, site = splitKey(t.site).site, q = noteOf(t.scope, site, 'q.' + k); pick = '';
  try { await put(t.scope, site, 'q.' + k, { v: q ? q.v.v : '', t: tx, c: t.b, s: t.site }); X.toast('根拠を記録しました'); } catch (x) { X.toast(x.message || String(x)); }
  X.draw();
});
const parse = (v) => { const [sc, site, k] = v.split('|'); return { sc, site, k }; };
export function notesChange(k, el) {
  if (k === 'ntAns') { const p = parse(el.dataset.k), q = noteOf(p.sc, p.site, 'q.' + p.k), t = q && q.v.t; save(p.sc, p.site, 'q.' + p.k, el.value || t ? Object.assign({ v: el.value }, t ? { t, c: q.v.c, s: q.v.s } : {}) : null); return true; }
  if (k === 'ntCt') { try { localStorage.setItem(CKEY, el.value); } catch (e) { } X.draw(); return true; }
  if (k === 'ntMemo') { const p = parse(el.dataset.k); save(p.sc, p.site, 'memo', el.value.trim() ? el.value : null); return true; }
  return false;
}
async function save(sc, site, k, v) { try { await put(sc, site, k, v); } catch (e) { X.toast(e.message || String(e)); } X.draw(); }

/* ---------- ページを追加する画面 ---------- */
export function notesDlg() {
  const st = X && X.st; if (!st || st.dlg !== 'ntpage' || !F) return '';
  return X.sheet('ページを追加', '<form id="ntf" class="form" autocomplete="off"><p class="mu" style="margin:0 0 10px">よくある質問やライセンスなど、利用規約とは別のページも写しとして保存できます。</p>' +
    '<label class="fld"><span>名前</span><input data-in="f" name="label" list="ntl" maxlength="80" value="' + X.h(st.form.label || '') + '"><datalist id="ntl"><option value="よくある質問"><option value="ライセンス"><option value="ガイドライン"><option value="クレジット表記"></datalist></label>' +
    '<label class="fld"><span>ページの URL</span><input data-in="f" name="url" inputmode="url" placeholder="https://" value="' + X.h(st.form.url || '') + '"></label>' + (st.err ? '<p class="er">' + X.h(st.err) + '</p>' : '') + '</form>',
    X.btn('close', null, 'キャンセル') + '<button class="btn pri" type="submit" form="ntf"' + (st.busy ? ' disabled' : '') + '>追加</button>');
}
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'ntf') return; e.preventDefault();
  const st = X.st, f = F, L = (st.form.label || '').trim(), u = (st.form.url || '').trim(), s = X.siteIn(f.sc, f.site); if (st.busy) return;
  const bad = (t) => { st.err = t; X.draw(); };
  if (!L) return bad('名前を入力してください');
  if (!/^https:\/\/[^/\s]+\.[^/\s]+/.test(u)) return bad('ページの URL は https:// から入力してください');
  if (s && s.terms && pageId(s.terms) === pageId(u)) return bad('利用規約として登録しているページです');
  if (noteOf(f.sc, f.site, 'p.' + pageId(u))) return bad('このページはすでに追加されています');
  st.busy = true; st.err = ''; X.draw();
  try { const id = await addPage(f.sc, f.site, L, u); F = null; st.busy = false; X.close(); X.toast('ページを追加しました'); X.sel(id); } catch (x) { st.busy = false; bad(x.message || String(x)); }
});

export const NOTES_ACT = {
  ntPage: (v) => { const p = parse(v); F = p; X.st.form = { label: '', url: '' }; X.st.err = ''; X.st.busy = false; X.st.dlg = 'ntpage'; X.draw(); },
  ntPdel: async (v) => {
    const i = v.indexOf('|'), sc = v.slice(0, i), { site, pid } = splitKey(v.slice(i + 1)), n = noteOf(sc, site, 'p.' + pid);
    if (!n || !confirm('「' + n.v.label + '」を一覧から削除しますか？\n保存した写しは残り、同じ URL を追加するともう一度表示されます。')) return;
    try { await put(sc, site, 'p.' + pid, null); X.sel(site); X.toast('一覧から削除しました'); } catch (e) { X.toast(e.message || String(e)); }
  },
  ntPick: (v) => { pick = pick === v ? '' : v; X.draw(); if (pick) { const b = document.querySelector('.cmpb'); if (b) b.scrollIntoView({ block: 'start' }); } },
  ntOpen: () => { open = !(open == null ? innerWidth > 760 : open); X.draw(); },
  ntClr: (v) => { const p = parse(v), q = noteOf(p.sc, p.site, 'q.' + p.k); if (q) save(p.sc, p.site, 'q.' + p.k, q.v.v ? { v: q.v.v } : null); },
  ntGo: async (v) => {
    const p = parse(v), q = noteOf(p.sc, p.site, 'q.' + p.k); if (!q || !q.v.t) return;
    const go = () => { const c = cells().find((e) => textOf(e).trim().slice(0, 400) === q.v.t); if (c) flash(c); return !!c; }, t = X.cur();
    if (t && !t.web && t.b && go()) return;
    try { await X.copy(p.sc, q.v.s || p.site, q.v.c); } catch (e) { X.toast('根拠の写しが見つかりません'); return; }
    X.open(p.sc, q.v.s || p.site, '', q.v.c);
    /* 選んでいない部分の行なら、全文を表示する */
    setTimeout(() => { if (go()) return; X.st.full = true; X.draw(); setTimeout(() => { if (!go()) X.toast('根拠の行が見つかりません'); }, 60); }, 60);
  },
  kwGo: (v) => {
    const L = [...document.querySelectorAll('.cmpw .dif td.r mark[data-kw="' + v + '"], .cmpw .uni>div:not(.u-d) mark[data-kw="' + v + '"]')].filter(seen); if (!L.length) return;
    const now = L.findIndex((x) => x.classList.contains('kwc')); at[v] = now >= 0 ? (now + 1) % L.length : 0; flash(L[at[v]]);
  },
};
