// @ts-nocheck
/* 素材の状態（docs/media-browser-plan.md の MB9-1）
   - issuesOf：素材の一覧と素材の詳細に出す印（クレジット未設定・利用の期限・規約の変更・チームで未許可・重複）
   - orgOf：Media Browser の整理（スター・タグ・コレクション・期限）。読むだけで、書き換えない
     - このパソコンの記録（localStorage の ymb.meta。素材の場所ごと）
     - デスクトップ版：同期フォルダーの「Yahibo Media」の整理の記録（.yahibo-library.json）
   ブラウザ版の素材は、Media Browser の素材と場所で結びつかないので、整理は出ない
   - 右クリック（MB9-2）：Media Browser で表示・素材サイトのページを開く・素材を差し替え
     差し替えは、クリップの位置と長さを保ったまま、使う素材だけを変える（素材が短ければ、使う範囲を前へずらす）
   - クレジット一覧の「エンドロールに追加」（MB9-4）：使った素材のクレジットを、下から上へ流れるテロップ（st: 'credit'）にして
     タイムラインの最後に置く。置いたテロップには roll（なくても動く項目）を付け、次からは同じテロップの文と長さを更新する
   - 出力のページ（MB9-3）：使っている素材のうち印のあるものを、1 つの一覧（reviewDlg）にまとめる。
     「確認済み」で、その時点の印を素材の ack（プロジェクトに保存。なくても動く項目）に記録し、同じ印は出さない。
     新しい印（期限が近い → 過ぎた など）は、また出る */
import { P, M, isUsed } from './project';
import { S } from './state';
import { ACT } from './actions';
import { mark, changed } from './store';
import { btn, h } from './util';
import { toast } from './menus';
import { shgItems } from './shigoroLink';
import { dlg, close, mbSites, mbShow, mbFind, mbOpen, REPL, rollText } from './mediaLink';
import { addTitle } from './editOps';
import { HOST } from './desktop';
import { TERMS, ALLOW } from './mediaLink';
import { dupKey, expState } from '../core/library';
import { parseLib, relOf } from '../core/cloudLib';
import { swapClips } from '../core/projMedia';
import { draw, go } from './render';
import { eachSeq, mapOthers } from '../core/seqs';
import { goSeq } from './seqs';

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
      '<span class="row mrv-b">' + btn(cred ? 'ダウンロード元を設定' : 'メディアで表示', 'mrvMedia', m.id, 'sec s') + btn('Media Browser で確認', 'mrvMb', m.id, 'sec s') +
      btn('タイムラインで表示', 'mrvTl', m.id, 'sec s') + btn('確認済み', 'mrvAck', m.id, 's') + '</span></div>';
  }).join('');
  dlg('確認が必要な素材', rows ? '<p class="mu" style="margin:0 0 10px">書き出しはできます。内容を確かめたら「確認済み」をクリックしてください。</p><div class="odl">' + rows + '</div>' : '<p class="mu">ありません</p>', btn('閉じる', 'dlgNo', '', 'pri'), 760);
}

/* ---------- 右クリック：Media Browser との連携・素材の差し替え（MB9-2） ---------- */
var VIS = ['映像', '画像'], AUD = ['音声', 'テイク'];
function sameGroup(a, b) { return (VIS.indexOf(a.k) >= 0 && VIS.indexOf(b.k) >= 0) || (AUD.indexOf(a.k) >= 0 && AUD.indexOf(b.k) >= 0); }
export function mbItems(m) {
  var o = shgItems(m);
  if (HOST && m.path) o.push(['Media Browser で表示', 'mbShow@' + m.id]);
  if (m.cred && /^https?:\/\//.test(m.cred.page || '')) o.push(['素材サイトのページを開く', 'credPage@' + m.id]);
  if (isUsed(m) && (VIS.indexOf(m.k) >= 0 || AUD.indexOf(m.k) >= 0)) o.push(['素材を差し替え…', 'mrep@' + m.id]);
  return o;
}
/** クリップの素材を from から to に変える。位置と長さは保つ。変えたクリップの数を返す */
export function replaceMedia(from, to) { var n = swapClips(P.clips, from.id, to); mapOthers(P, function (L) { n += swapClips(L, from.id, to); return L; }); return n; }
function doReplace(fromId, to) {
  var from = M(fromId); if (!from || !to || from.id === to.id) return;
  mark(); var n = replaceMedia(from, to); changed();
  toast('「' + from.n + '」のクリップ ' + n + ' 件を「' + to.n + '」に差し替えました' + (to.d && to.k !== '画像' && P.clips.some(function (c) { return c.m === to.id && c.out - c.in > to.d + 0.01; }) ? '（差し替えた素材のほうが短いため、最後は止まって表示されます）' : ''));
}
function repDlg(id) {
  var m = M(id); if (!m) return;
  var L = P.media.filter(function (x) { return x.id !== m.id && sameGroup(m, x) && x.url && !x.loading; });
  var rows = L.map(function (x) { return '<div class="odr"><div class="odn"><b>' + h(x.n) + '</b><span class="mu">' + h(x.k) + '</span></div>' + btn('差し替える', 'mrepGo', x.id, 'sec s') + '</div>'; }).join('');
  REP_FROM = id;
  dlg('「' + m.n + '」を差し替え', '<p class="mu" style="margin:0 0 10px">タイムラインのクリップの位置と長さはそのままで、使う素材だけを変えます。</p>' +
    (rows ? '<div class="odl">' + rows + '</div>' : '<p class="mu">差し替えられる素材がプロジェクトにありません。</p>'),
    (HOST ? btn('Media Browser で選ぶ', 'mrepMb', id, 'sec') : '') + btn('閉じる', 'dlgNo', '', 'pri'), 560);
}
var REP_FROM = '';
/* ---------- 書き出したとき（MB9-5） ----------
   - 使った素材の記録：素材の場所ごとに、使ったプロジェクトの名前と時刻を localStorage の ymb.used に残す（新しい順に 10 件。デスクトップ版）。
     Media Browser の素材の情報に「使ったプロジェクト」として出る */
export function recordUse() {
  var U = {}; try { U = JSON.parse(localStorage.getItem('ymb.used') || '{}') || {}; } catch (e) { U = {}; }
  var name = P.name || '無題のプロジェクト', now = Date.now(), n = 0;
  P.media.forEach(function (m) {
    if (!m.path || !isUsed(m)) return;
    var L = (U[m.path] || []).filter(function (u) { return u && u.n !== name; });
    L.unshift({ n: name, at: now }); U[m.path] = L.slice(0, 10); n++;
  });
  if (n) try { localStorage.setItem('ymb.used', JSON.stringify(U)); } catch (e) { }
}
function rollLen(txt) { return Math.max(8, Math.min(60, Math.round(txt.split('\n').length * 1.5 + 4))); }
export function creditRoll() {
  var txt = rollText(), d = rollLen(txt), c = P.clips.filter(function (x) { return x.type === 'title' && x.roll; })[0];
  close();
  if (c) { mark(); c.label = txt; c.out = c.in + d; changed(); S.sel = [c.id]; go('edit'); toast('エンドロールを更新しました'); return; }
  var t = Math.max(0, P.clips.reduce(function (m, x) { return Math.max(m, x.start + x.out - x.in); }, 0));
  addTitle('credit', t);
  c = P.clips.filter(function (x) { return x.id === S.sel[0]; })[0];
  if (!c) return;
  c.label = txt; c.out = c.in + d; c.roll = 1; changed();
  toast('エンドロールをタイムラインの最後に追加しました。テキストはインスペクタで変更できます');
}
export function init() {
  Object.assign(ACT, {
    mbShow: function (v) { mbShow(v); },
    mbOpen: function (v) { mbOpen(v); },
    creditRoll: function () { creditRoll(); },
    credPage: function (v) {
      var m = M(v); if (!m || !m.cred || !/^https?:\/\//.test(m.cred.page || '')) return;
      if (HOST && HOST.mbFind) HOST.mbFind({ page: m.cred.page, site: m.cred.site || '', sc: m.cred.sc || 'me' }).then(function () { return HOST.openApp('media'); }).catch(function (e) { toast(String(e)); });
      else window.open(m.cred.page, '_blank', 'noopener');
    },
    mrep: function (v) { repDlg(v); },
    mrepGo: function (v) { close(); doReplace(REP_FROM, M(v)); },
    mrepMb: function (v) {
      close();
      REPL.hook = function (to) { doReplace(v, to); };
      mbFind(v);
      toast('Media Browser で素材を選び、「Matsuko Editor に送る」をクリックすると差し替えます');
    },
    mrvDlg: function () { reviewDlg(); },
    mrvMedia: function (v) { var m = M(v); if (!m) return; close(); S.bin = 'all'; S.media = m.id; go('media'); },
    mrvMb: function () { close(); mbSites(); },
    mrvTl: function (v) {
      var at = eachSeq(P).filter(function (s) { return s.clips.some(function (x) { return x.m === v; }); })[0];
      if (!at || !goSeq(at.id)) return;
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
