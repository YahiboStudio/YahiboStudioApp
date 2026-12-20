// @ts-nocheck
/* 素材の状態（docs/media-browser-plan.md の MB9-1）
   - issuesOf：素材の一覧と素材の詳細に出す印（クレジット未設定・利用の期限・規約の変更・チームで未許可・重複）
   - orgOf：Media Browser の整理（スター・タグ・コレクション・期限）。読むだけで、書き換えない
     - このパソコンの記録（localStorage の ymb.meta。素材の場所ごと）
     - デスクトップ版：同期フォルダーの「Yahibo Media」の整理の記録（.yahibo-library.json）
   ブラウザ版の素材は、Media Browser の素材と場所で結びつかないので、整理は出ない */
import { P } from './project';
import { HOST } from './desktop';
import { TERMS, ALLOW } from './mediaLink';
import { dupKey, expState } from '../core/library';
import { parseLib, relOf } from '../core/cloudLib';
import { draw } from './render';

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
/** 素材の印：[種類, 文, 色のクラス] の一覧 */
export function issuesOf(m, dups) {
  var o = [];
  if (!m || m.k === '台本' || m.sample) return o;
  if (m.file && !m.cred && m.r !== 'own' && m.k !== 'テイク') o.push(['cred', 'クレジット未設定', 'c-wn']);
  var g = orgOf(m), e = expState((g && g.exp) || m.ex || '', Date.now());
  if (e.st === 'past') o.push(['exp', '期限切れ', 'c-er']);
  else if (e.st === 'soon') o.push(['exp', '期限まで ' + e.days + ' 日', 'c-wn']);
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
