// @ts-nocheck
/* 素材の状態（docs/media-browser-plan.md の MB9-1）
   - issuesOf：素材の一覧と素材の詳細に出す印（クレジット未設定・利用の期限・規約の変更・チームで未許可・重複）
   - orgOf：Media Browser の整理（スター・タグ・コレクション・期限）。読むだけで、書き換えない
     - このパソコンの記録（localStorage の ymb.meta。素材の場所ごと）
     - デスクトップ版：同期フォルダーの「Yahibo Media」の整理の記録（.yahibo-library.json）
   ブラウザ版の素材は、Media Browser の素材と場所で結びつかないので、整理は出ない
   - 出力のページ（MB9-3）：使っている素材のうち印のあるものを、1 つの一覧（reviewDlg）にまとめる。
     「確認済み」で、その時点の印を素材の ack（プロジェクトに保存。なくても動く項目）に記録し、同じ印は出さない。
     新しい印（期限が近い → 過ぎた など）は、また出る */
import { P, M, isUsed } from './project';
import { S } from './state';
import { ACT } from './actions';
import { mark, changed } from './store';
import { btn, h } from './util';
import { toast } from './menus';
import { dlg, close, mbSites } from './mediaLink';
import { HOST } from './desktop';
import { TERMS, ALLOW } from './mediaLink';
import { dupKey, expState } from '../core/library';
import { parseLib, relOf } from '../core/cloudLib';
import { draw, go } from './render';

var ORG = { meta: {}, libs: [], at: 0, busy: false };
function readMeta() { try { return JSON.parse(localStorage.getItem('ymb.meta') || '{}') || {}; } catch (e) { return {}; } }

/** Media Browser の整理を読み直す（30 秒に 1 回まで） */
export function orgLoad(force) {
  if (ORG.busy || (!force && Date.now() - ORG.at < 30000)) return;
  ORG.meta = readMeta(); ORG.at = Date.now();
  if (!HOST || !HOST.mbConf || !HOST.mbCloudLib) return;
  ORG.busy = true;
  HOST.mbConf().then(function (c) {
    var F = (c && c.found) || [];
    return Promise.all(F.map(function (f) {
      return HOST.mbCloudLib(f.path).then(function (t) { return { root: f.path, items: parseLib(t).items }; }).catch(function () { return null; });
    }));
  }).then(function (L) { ORG.libs = (L || []).filter(Boolean); }).catch(function () { }).then(function () { ORG.busy = false; draw(); });
}
/** 素材の整理（なければ null） */
export function orgOf(m) {
  if (!m || !m.path) return null;
  for (var i = 0; i < ORG.libs.length; i++) {
    var r = relOf(m.path, ORG.libs[i].root);
    if (r && ORG.libs[i].items[r]) return ORG.libs[i].items[r];
  }
  return ORG.meta[m.path] || null;
}
/** Media Browser のタグの一覧（素材の数つき） */
export function orgTags() {
  var o = {};
  P.media.forEach(function (m) { var g = orgOf(m); ((g && g.tags) || []).forEach(function (t) { o[t] = (o[t] || 0) + 1; }); });
  return Object.keys(o).sort().map(function (t) { return [t, o[t]]; });
}

function dupSet() {
  var by = {};
  P.media.forEach(function (m) { if (m.file && m.size) { var k = dupKey(m.f || m.n, m.size); by[k] = (by[k] || 0) + 1; } });
  return by;
}
/** 素材の印：[種類, 文, 色のクラス] の一覧。all でなければ、確認済み（m.ack）の印は除く */
export function issuesOf(m, dups, all) {
  var o = rawIssues(m, dups);
  return all || !m || !m.ack || !m.ack.length ? o : o.filter(function (x) { return m.ack.indexOf(x[0]) < 0; });
}
function rawIssues(m, dups) {
  var o = [];
  if (!m || m.k === '台本' || m.sample) return o;
  if (m.file && !m.cred && m.r !== 'own' && m.k !== 'テイク') o.push(['cred', 'クレジット未設定', 'c-wn']);
  var g = orgOf(m), e = expState((g && g.exp) || m.ex || '', Date.now());
  if (e.st === 'past') o.push(['expPast', '期限切れ', 'c-er']);
  else if (e.st === 'soon') o.push(['expSoon', '期限まで ' + e.days + ' 日', 'c-wn']);
  if (m.cred && TERMS.list.some(function (x) { return x.site === m.cred.site && x.sc === (m.cred.sc || 'me'); })) o.push(['terms', '規約の変更', 'c-wn']);
  if (ALLOW.miss.indexOf(m) >= 0) o.push(['allow', 'チームで未許可', 'c-er']);
  if (m.file && m.size && ((dups || dupSet())[dupKey(m.f || m.n, m.size)] || 0) > 1) o.push(['dup', '重複', 'c-mu']);
  return o;
}
/** 一覧に出す印（HTML） */
export function issueChips(m, dups) {
  return issuesOf(m, dups).map(function (x) { return '<span class="chip ' + x[2] + ' mis">' + x[1] + '</span>'; }).join('');
}
export { dupSet };

/* ---------- 出力のページ：確認が必要な素材の一覧（MB9-3） ---------- */
/** 使っている素材のうち、確認が必要なもの */
export function reviewList() {
  var D = dupSet();
  return P.media.filter(function (m) { return isUsed(m) && issuesOf(m, D).length > 0; });
}
function chipsOf(L) { return L.map(function (x) { return '<span class="chip ' + x[2] + ' mis">' + x[1] + '</span>'; }).join(''); }
export function reviewDlg() {
  var D = dupSet(), L = reviewList();
  var rows = L.map(function (m) {
    var is = issuesOf(m, D), cred = is.some(function (x) { return x[0] === 'cred'; });
    return '<div class="odr mrv"><div class="odn"><b>' + h(m.n) + '</b><span class="mis-r">' + chipsOf(is) + '</span></div>' +
      '<span class="row mrv-b">' + btn(cred ? '素材の元を設定' : 'メディアで表示', 'mrvMedia', m.id, 'sec s') + btn('Media Browser で確認', 'mrvMb', m.id, 'sec s') +
      btn('タイムラインで表示', 'mrvTl', m.id, 'sec s') + btn('確認済み', 'mrvAck', m.id, 's') + '</span></div>';
  }).join('');
  dlg('確認が必要な素材', rows ? '<p class="mu" style="margin:0 0 10px">書き出しはできます。内容を確かめたら「確認済み」をクリックしてください。</p><div class="odl">' + rows + '</div>' : '<p class="mu">ありません</p>', btn('閉じる', 'dlgNo', '', 'pri'), 760);
}
export function init() {
  Object.assign(ACT, {
    mrvDlg: function () { reviewDlg(); },
    mrvMedia: function (v) { var m = M(v); if (!m) return; close(); S.bin = 'all'; S.media = m.id; go('media'); },
    mrvMb: function () { close(); mbSites(); },
    mrvTl: function (v) {
      var c = P.clips.filter(function (x) { return x.m === v; }).sort(function (a, b) { return a.start - b.start; })[0];
      if (!c) return;
      close(); go('edit'); S.sel = [c.id]; S.t.edit = c.start; draw();
    },
    mrvAck: function (v) {
      var m = M(v); if (!m) return;
      mark(); m.ack = issuesOf(m, null, true).map(function (x) { return x[0]; }); changed();
      if (reviewList().length) reviewDlg(); else { close(); toast('すべての素材を確認しました'); }
    }
  });
}
