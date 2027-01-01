// @ts-nocheck
// 規約の写しの「必要な部分」とチームへの共有（docs/terms-copy-plan.md の T1）
// - 保存の前に、残す行を選ぶ。全文はサーバーに今までどおり残し、行の範囲（sel）だけを別に記録する
// - 自分だけの写しを、チームの写しとして写す（元は残す）
import { hasSite, siteData } from '../core/mediaSites';
import { splitKey, pageKey } from '../core/termsNote';
import { carry, fromPicked, guess, isHead, pickText, sectionEnd, toFlags, toLines, toSel } from '../core/termsSel';

let X = null; // web.ts から渡される道具
let T = null; // 選ぶ画面
let R = null; // 共有の画面
export function termsInit(x) { X = x; }
const E = encodeURIComponent;

/* ---------- 選ぶ画面 ---------- */
function openPick(o) { T = Object.assign({ only: false, last: -1 }, o); X.st.err = ''; X.st.busy = false; X.st.dlg = 'tsel'; X.draw(); }
const count = () => T.on.filter(Boolean).length;
const sumText = () => count() + ' / ' + T.L.length + ' 行';
function row(l, i) {
  const hd = T.hd[i];
  return '<div class="tpkr' + (T.on[i] ? ' on' : '') + (hd ? ' tpkh' : '') + '" data-ti="' + i + '"><input type="checkbox" data-tc="' + i + '" aria-label="' + X.h(l.slice(0, 60)) + '"' + (T.on[i] ? ' checked' : '') + '><span>' + X.hl(l) + '</span>' +
    (hd ? '<button class="lnkb" data-a="tsSec" data-v="' + i + '" title="次の見出しまでをまとめて切り替える">まとめて</button>' : '') + '</div>';
}
export function termsDlg() {
  const st = X && X.st; if (!st) return '';
  if (st.dlg === 'tsel' && T) {
    T.hd = T.hd || T.L.map((_, i) => isHead(T.L, i));
    const b = (k, l) => '<button class="btn sm" data-a="tsSet" data-v="' + k + '">' + l + '</button>';
    return X.sheet('必要な部分を選択', '<div class="tpkw"><div class="mu">' + X.h(T.name) + '　' + X.h(T.note || '') + '</div><div class="row tpkbar">' + b('all', 'すべて') + b('auto', '自動') + (T.prev ? b('prev', '前回と同じ') : '') + b('none', '解除') +
      '<span class="grow"></span><label class="ck"><input type="checkbox" data-ch="tsOnly"' + (T.only ? ' checked' : '') + '>選択した行だけ表示</label></div>' +
      '<div class="tpkl' + (T.only ? ' only' : '') + '" id="tpkl">' + T.L.map(row).join('') + '</div>' + (st.err ? '<p class="er">' + X.h(st.err) + '</p>' : '') + '</div>',
      '<span class="mu" id="tsn">' + sumText() + '</span><span class="grow"></span>' + X.btn('close', null, 'キャンセル') + '<button class="btn pri" id="tsok" data-a="tsOk"' + (st.busy || !count() ? ' disabled' : '') + '>' + (st.busy ? '保存しています…' : '保存') + '</button>').replace('class="sheet"', 'class="sheet wide"');
  }
  if (st.dlg === 'tshare' && R) {
    return X.sheet('チームに共有', '<div class="form"><p>' + X.h(R.name) + 'の規約の写し（' + X.h(X.day(R.at)) + '）</p><label class="fld"><span>チーム</span><select data-ch="tsTo">' + teams().map((p) => '<option value="' + X.h(p.id) + '"' + (p.id === R.to ? ' selected' : '') + '>' + X.h(p.name || '無題のチーム') + '</option>').join('') + '</select></label>' +
      '<p class="mu">チームのメンバー全員が見られるようになります。自分の写しは残ります。</p>' + (st.err ? '<p class="er">' + X.h(st.err) + '</p>' : '') + '</div>',
      X.btn('close', null, 'キャンセル') + '<button class="btn pri" data-a="tsShareOk"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '共有しています…' : '共有') + '</button>');
  }
  return '';
}
function mark(i, v) {
  if (T.on[i] === v) return; T.on[i] = v;
  const r = document.querySelector('#tpkl [data-ti="' + i + '"]'); if (r) { r.classList.toggle('on', v); r.firstChild.checked = v; }
}
function after() { const n = document.getElementById('tsn'), k = document.getElementById('tsok'); if (n) n.textContent = sumText(); if (k) k.disabled = X.st.busy || !count(); }
function span(a, b, v) { for (let i = Math.min(a, b); i <= Math.max(a, b); i++) mark(i, v); }

/* マウス：押したままなぞると続けて選ぶ。Shift で前に押した行からまとめて。指：押した行だけ（なぞるとスクロール） */
let P = null, skip = 0;
const rowAt = (t) => { const r = t && t.closest && t.closest('#tpkl [data-ti]'); return r ? +r.dataset.ti : -1; };
document.addEventListener('pointerdown', (e) => {
  if (!T || X.st.dlg !== 'tsel' || e.pointerType === 'touch' || e.button || e.target.closest('button')) return;
  const i = rowAt(e.target); if (i < 0) return;
  e.preventDefault(); skip = Date.now();
  if (e.shiftKey && T.last >= 0) { span(T.last, i, T.on[T.last]); T.last = i; after(); return; }
  P = { v: !T.on[i], i }; mark(i, P.v); T.last = i; after();
});
document.addEventListener('pointermove', (e) => { if (!P || !T) return; const i = rowAt(document.elementFromPoint(e.clientX, e.clientY)); if (i < 0 || i === P.i) return; span(P.i, i, P.v); P.i = T.last = i; after(); });
['pointerup', 'pointercancel'].forEach((k) => document.addEventListener(k, () => { if (P) { P = null; skip = Date.now(); if (T && T.only) X.draw(); } }));
document.addEventListener('click', (e) => {
  if (!T || X.st.dlg !== 'tsel' || e.target.closest('button') || e.target.dataset.tc != null) return;
  const i = rowAt(e.target); if (i < 0 || Date.now() - skip < 400) return;
  mark(i, !T.on[i]); T.last = i; after();
});
export function termsChange(k, el) {
  if (k === 'tsOnly') { T.only = el.checked; X.draw(); return true; }
  if (k === 'tsTo') { R.to = el.value; return true; }
  return false;
}
document.addEventListener('change', (e) => { const k = e.target.dataset && e.target.dataset.tc; if (k == null || !T) return; mark(+k, e.target.checked); T.last = +k; after(); });

/* ---------- 保存 ---------- */
/** 文を受け取って、選ぶ画面を出す。send(sel, want) が保存する */
async function begin(sc, s, j, send, picked, done) {
  let prev = null;
  if (j.last) { try { const c = await X.copy(sc, s.id, j.last.id); prev = carry(c.text, c.sel, j.text); } catch (e) { /* 引き継げないときは自動 */ } }
  const L = toLines(j.text), pk = picked ? fromPicked(L, picked) : null;
  openPick({ kind: 'new', sc, site: s.id, name: s.name, L, prev, on: pk || prev || guess(L), note: pk ? 'ページで選択した部分' : prev ? '前回の選択を引き継ぎました' : '', hash: j.hash, send, done });
}
/** ページの文を取ってきて選ぶ（Web 版はサーバー、デスクトップ版は開いているページの HTML） */
export async function pickAndSave(sc, s, body, act, picked, done) {
  const j = await X.api('media/terms/' + act, Object.assign({}, body, { save: false, text: true }));
  if (j.same) { await done(j); return; }
  await begin(sc, s, j, (sel, want) => X.api('media/terms/' + act, Object.assign({}, body, { save: true, sel, want })), picked, done);
}

/* ---------- 共有 ---------- */
const teams = () => X.st.projects.filter((p) => X.canEditScope(p.id));
export const canShare = () => teams().length > 0;
/** 自分の写しをチームへ写す。チームにサイトがなければ登録する */
export async function shareCopy(to, siteId, id) {
  const kk = splitKey(siteId), s = X.st.mine.find((x) => x.id === kk.site), pg = kk.pid ? X.siteIn('me', siteId) : null; if (!s) throw new Error('素材サイトが見つかりません');
  if (!X.st.team[to]) await X.loadTeam(to);
  const L = X.st.team[to] || [];
  let t = L.find((x) => x.id === s.id) || (hasSite(L, s.url) ? L.find((x) => hasSite([x], s.url)) : null);
  if (!t) {
    const m = X.me(); t = Object.assign({}, s, { by: m.pid, byName: (X.st.acct && X.st.acct.name) || m.name || '' });
    await X.api('p/' + E(to) + '/write', { op: 'set', path: 'media/sites/' + t.id, data: siteData(t) });
    X.st.team[to] = L.concat([t]);
  }
  /* 追加のページの写しは、チームのサイトにも同じページを登録して写す */
  const ts = kk.pid ? pageKey(t.id, kk.pid) : t.id;
  const j = await X.api('media/terms/share', { site: siteId, id, to, tosite: ts });
  if (pg) await X.addPage(to, t.id, pg.label, pg.terms, pg.mat);
  delete X.st.copies[to + '|' + ts]; await X.loadLatest(to).catch(() => { });
  const r = { sc: to, site: ts, id: j.id, at: j.at, had: j.had }, g = await X.shareShots(siteId, id, r).catch(() => ({ bad: 1 }));
  r.bad = g.bad || 0; return r;
}

export const TERMS_ACT = {
  tsSet: (v) => { T.on = v === 'all' ? T.L.map(() => true) : v === 'none' ? T.L.map(() => false) : v === 'prev' ? T.prev.slice() : guess(T.L); T.last = -1; X.draw(); },
  tsSec: (v) => { const a = +v, b = sectionEnd(T.L, a); let all = true; for (let i = a; i <= b; i++) if (!T.on[i]) all = false; span(a, b, !all); T.last = a; after(); },
  tsOk: async () => {
    const t = T, st = X.st; if (!t || st.busy || !count()) return;
    st.busy = true; st.err = ''; X.draw();
    try {
      const sel = toSel(t.on), j = await t.send(sel, t.hash);
      if (T !== t) return;
      if (j.moved) { t.L = toLines(j.text); t.hd = null; t.on = guess(t.L); t.prev = null; t.hash = j.hash; st.busy = false; st.err = 'ページの内容が変わったため、読み込み直しました。もう一度選択してください'; X.draw(); return; }
      T = null; st.busy = false; X.close(); await t.done(j);
    } catch (e) { if (T !== t) return; st.busy = false; st.err = String((e && e.message) || e); X.draw(); }
  },
  /* 保存した写しの選び直し：「持ち主|サイト|写し」 */
  tsEdit: async (v) => {
    const [sc, site, id] = v.split('|'), s = X.siteIn(sc, site);
    try {
      const c = await X.copy(sc, site, id), L = toLines(c.text);
      openPick({ kind: 'edit', sc, site, name: s ? s.name : '', L, prev: c.sel ? toFlags(c.sel, L.length) : null, on: c.sel ? toFlags(c.sel, L.length) : guess(L), hash: '', send: (sel) => X.api('media/terms/sel', { scope: sc, site, id, sel }),
        done: async () => { X.forget(id); await Promise.all([X.loadCopies(sc, site), X.copy(sc, site, id)]); X.toast('必要な部分を変更しました'); X.draw(); } });
    } catch (e) { X.toast(e.message || String(e)); }
  },
  tsShare: (v) => { const [site, id] = v.split('|'), s = X.siteIn('me', site), c = (X.st.copies['me|' + site] || []).find((x) => x.id === id), P0 = teams(); if (!s || !P0.length) return; R = { site, id, name: s.name, at: c ? c.at : 0, to: P0[0].id }; X.st.err = ''; X.st.busy = false; X.st.dlg = 'tshare'; X.draw(); },
  tsShareOk: async () => {
    const r = R, st = X.st; if (!r || st.busy) return; st.busy = true; st.err = ''; X.draw();
    try { const j = await shareCopy(r.to, r.site, r.id); if (R !== r) return; R = null; st.busy = false; X.close(); X.toast(j.bad ? '規約のテキストを共有しました。画像は共有できませんでした（チームの保存場所を確認してください）' : j.had ? '同じ写しがすでに共有されています' : 'チームに共有しました'); } catch (e) { if (R !== r) return; st.busy = false; st.err = String((e && e.message) || e); X.draw(); }
  },
};
export { pickText };
