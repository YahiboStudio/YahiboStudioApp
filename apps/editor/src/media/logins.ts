// @ts-nocheck
// 素材サイトのログイン情報（デスクトップ版だけ。docs/media-login-plan.md）
// ほかのブラウザで書き出したパスワードの CSV から取り込み、OS のパスワードの保管場所に置く（src-tauri/src/mblogin.rs）。
// パスワードはこの画面には来ない。サーバーにも送らない
let X = null, L = [], F = null; // 道具・保存したもの・取り込みの画面 { rows, on: Set, all, done }
export function loginsInit(x) { X = x; }
export async function loginsLoad() { if (!X.DESK) return; try { L = (await X.call('mb_logins')) || []; } catch (e) { L = []; } }
const bare = (s) => String(s || '').toLowerCase().replace(/^www\./, '');
/** 保存したサイトで使えるページか（確かめ直しは Rust で行う） */
const fits = (saved, page) => { const s = bare(saved), p = bare(page); return s === p || (s.includes('.') && !/^[\d.]+$/.test(s) && p.endsWith('.' + s)); };
const hostOf = (u) => { try { return new URL(u).hostname; } catch (e) { return ''; } };
const forTab = (t) => (/^https:/.test(t.url || '') ? L.filter((x) => fits(x.host, hostOf(t.url))) : []);
/** 登録した素材サイトのログインか（adobe.com と auth.adobe.com のように、どちらかがもう一方の下でもよい） */
const known = (h) => X.sites().some((s) => [s.url, s.terms].some((u) => { const q = u && hostOf(u); return q && (fits(h, q) || fits(q, h)); }));
const who = (x) => X.h(x.user || '（ユーザー名なし）');

/** タブの上のボタン */
export function fillBtn(t) { const M = forTab(t); return M.length ? (M.length === 1 ? X.btn('lgFill', M[0].id, 'ログイン情報を入力', 'sm') : X.btn('lgPick', t.id, 'ログイン情報を入力…', 'sm')) : ''; }
/** 右のパネル */
export function loginPane(t) {
  const M = forTab(t);
  return '<div class="fld"><label>ログイン情報</label>' + (M.length ? '<div class="val">' + M.map(who).join('<br>') + '</div>' : '<div class="mu">なし</div>') + '<div class="row">' + X.btn('lgDlg', null, '管理…', 'sm') + '</div></div>';
}
const shown = () => F.rows.filter((r) => F.all || F.mine.has(r.i));
export function loginsDlg() {
  const st = X && X.st; if (!st) return '';
  const er = st.err ? '<p class="er">' + X.h(st.err) + '</p>' : '', dis = st.busy ? ' disabled' : '';
  if (st.dlg === 'lgpick') {
    const t = X.tab(st.tab), M = t ? forTab(t) : [];
    return X.sheet('ログイン情報を選択', '<div class="shpk">' + M.map((x) => '<button class="btn" data-a="lgFill" data-v="' + X.h(x.id) + '">' + who(x) + '</button>').join('') + '</div>', X.btn('close', null, 'キャンセル'));
  }
  if (st.dlg === 'lgall') return X.sheet('ログイン情報をすべて削除', '<p>この PC に保存した ' + L.length + ' 件のログイン情報を削除しますか？</p><p class="mu">ほかのブラウザに保存されているパスワードは、そのまま残ります。</p>' + er, X.btn('lgDlg', null, 'キャンセル') + '<button class="btn dng" data-a="lgAllOk"' + dis + '>すべて削除</button>');
  if (st.dlg === 'lgin' && F) {
    if (F.done != null) return X.sheet('インポートが完了しました', '<p>' + F.done + ' 件のログイン情報をインポートしました。</p><p>選んだ CSV には、すべてのパスワードがそのまま読める形で入っています。使い終わったら削除してください。</p>' + er, '<button class="btn" data-a="lgEnd"' + dis + '>CSV を残す</button><button class="btn pri" data-a="lgEnd" data-v="1"' + dis + '>CSV を完全に削除</button>');
    const V = shown();
    return X.sheet('ログイン情報をインポート', '<div class="lgw"><p class="mu">' + (F.all ? 'CSV にあるすべてのサイトを表示しています。' : '登録した素材サイトのログイン情報を表示しています。') + '</p><label class="ck"><input type="checkbox" data-ch="lgShow"' + (F.all ? ' checked' : '') + '> ほかのサイトも表示（' + (F.rows.length - F.mine.size) + ' 件）</label>' +
      (V.length ? '<ul class="lgl">' + V.map((r) => '<li><label class="ck"><input type="checkbox" data-ch="lgOn" value="' + r.i + '"' + (F.on.has(r.i) ? ' checked' : '') + '><span><b>' + X.h(r.host) + '</b><span class="mu">' + who(r) + (r.have ? '・保存済み（上書き）' : '') + '</span></span></label></li>').join('') + '</ul>' : '<div class="empty">登録した素材サイトのログイン情報はありません</div>') + er + '</div>',
      '<button class="btn" data-a="lgCancel"' + dis + '>キャンセル</button><button class="btn pri" data-a="lgOk"' + (F.on.size && !st.busy ? '' : ' disabled') + '>' + (st.busy ? 'インポートしています…' : F.on.size + ' 件をインポート') + '</button>');
  }
  if (st.dlg === 'lg') {
    return X.sheet('素材サイトのログイン情報', '<div class="lgw"><p class="mu">ほかのブラウザに保存したパスワードを、CSV からインポートできます。パスワードはこの PC の安全な保管場所に保存し、サーバーには送信しません。</p>' +
      (L.length ? '<ul class="lgl">' + L.slice().sort((a, b) => (a.host < b.host ? -1 : 1)).map((x) => '<li><span><b>' + X.h(x.host) + '</b><span class="mu">' + who(x) + '</span></span><button class="lnkb" data-a="lgDel" data-v="' + X.h(x.id) + '">削除</button></li>').join('') + '</ul>' : '<div class="empty">保存したログイン情報はありません</div>') +
      '<details class="lgh"><summary>CSV の書き出し方</summary><ul><li>Chrome：設定の「Google パスワード マネージャー」→「設定」→「パスワードをエクスポート」</li><li>Edge：設定の「パスワード」→ メニューの「パスワードのエクスポート」</li><li>Firefox：メニューの「パスワード」→ 右上のメニューの「パスワードをエクスポート」</li><li>Safari：メニューの「ファイル」→「書き出す」から、パスワードを選択</li></ul><p class="mu">メニューの名前は、ブラウザのバージョンによって変わることがあります。</p></details>' + er + '</div>',
      (L.length ? X.btn('lgAll', null, 'すべて削除…') : '') + '<span class="grow"></span>' + X.btn('close', null, '閉じる') + '<button class="btn pri" data-a="lgCsv"' + dis + '>CSV を選択…</button>');
  }
  return '';
}
export function loginsChange(k, el) {
  if (k === 'lgShow') { F.all = el.checked; if (!F.all) F.on.forEach((i) => { if (!F.mine.has(i)) F.on.delete(i); }); X.draw(); return true; } // 見えていないものは取り込まない
  if (k === 'lgOn') { const i = +el.value; if (el.checked) F.on.add(i); else F.on.delete(i); X.draw(); return true; }
  return false;
}
async function busy(fn) { const st = X.st; if (st.busy) return; st.busy = true; st.err = ''; X.draw(); try { await fn(); } catch (e) { st.err = String((e && e.message) || e); } st.busy = false; X.draw(); }
const open = (d) => { X.st.err = ''; X.st.busy = false; X.st.dlg = d; X.draw(); };
export const LOGINS_ACT = {
  lgDlg: async () => { await loginsLoad(); open('lg'); },
  lgPick: () => open('lgpick'),
  lgAll: () => open('lgall'),
  lgAllOk: () => busy(async () => { try { await X.call('mb_login_del', { id: '' }); } finally { await loginsLoad(); } X.st.dlg = 'lg'; }),
  lgDel: (v) => busy(async () => { await X.call('mb_login_del', { id: v }); await loginsLoad(); }),
  lgCsv: () => busy(async () => {
    const R = await X.call('mb_login_pick'); if (!R) return;
    const mine = new Set(R.filter((r) => known(r.host)).map((r) => r.i)); F = { rows: R, mine, on: new Set(mine), all: false, done: null }; X.st.dlg = 'lgin';
  }),
  lgOk: () => busy(async () => { const n = await X.call('mb_login_import', { ids: [...F.on] }); await loginsLoad(); F.done = n; F.rows = []; }),
  lgCancel: async () => { F = null; await X.call('mb_login_done', { del: false }).catch(() => { }); open('lg'); },
  lgEnd: (v) => busy(async () => { await X.call('mb_login_done', { del: v === '1' }); F = null; X.st.dlg = 'lg'; X.toast(v === '1' ? 'CSV を削除しました' : 'ログイン情報をインポートしました'); }),
  lgFill: async (v) => {
    const st = X.st, id = st.tab; if (st.dlg) { st.dlg = ''; X.draw(); }
    try {
      const r = await X.call('mb_tab_login', { id, login: v });
      X.toast({ ok: 'ログイン情報を入力しました。内容を確認してログインしてください', user: 'ユーザー名を入力しました。次の画面でもう一度押すと、パスワードを入力します', none: 'ログインの入力欄が見つかりません。ログインのページを開いてください', new: '新しいパスワードを設定する画面には入力できません', moved: 'ページが切り替わったため、入力しませんでした' }[r] || '入力できませんでした');
    } catch (e) { X.toast(String((e && e.message) || e)); }
  },
};
/** ほかの操作でダイアログを閉じたら、読んだ CSV を捨てる */
export function loginsLeave() { if (F && X.st.dlg !== 'lgin') { F = null; X.call('mb_login_done', { del: false }).catch(() => { }); } }
