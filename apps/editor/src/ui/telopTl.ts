// @ts-nocheck
/* ================================================================
   台本の、種別が「テロップ」の行を、まとめてタイムラインに並べる（計算は core/telopTl.ts）
   - 「テロップ」という映像トラックをいちばん上に足して並べる。同じ時間に重なるものは、別のトラックに分ける
   - クリップに swr { pj, r }（台本と行の ID）を付ける。並べた行は、次に開いたときは対象にしない
   - 取り込んだ台本の行なら、台本との紐づけも付ける（あとから文が変わると、台本ページで分かる）
   ================================================================ */
import { P, T, uid } from './project';
import { S } from './state';
import { btn, h } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { changed, mark } from './store';
import { lockHere } from './seqLock';
import { go } from './render';
import { frameSec } from './projectSettings';
import { dlg } from './mediaLink';
import { addTrack } from '../core/timeline';
import { eachSeq } from '../core/seqs';
import { rowText } from '../core/link';
import { rowSec, telopLanes, telopText, telopTimes } from '../core/telopTl';
import { presetById } from './titleStyles';
import { links } from './scriptLink';

var B = null; /* 開いているダイアログ { pj, rows, scenes, sc, at, sty } */

/** pj はチームのプロジェクト（ファイルから読み込んだ台本では ''）。rows は連携ファイルの形 */
export function openTelop(pj, rows, scenes) {
  if (!rows.some(function (r) { return !r.deleted && r.type === 'テロップ' && telopText(r); })) return toast('種別が「テロップ」の行がありません');
  B = { pj: pj || '', rows: rows, scenes: scenes, sc: '', at: S.t.edit > 0.01 ? 'play' : 'head', sty: 'plus' };
  show();
}
function placed() { var o = {}; eachSeq(P).forEach(function (s) { s.clips.forEach(function (c) { if (c.swr && c.swr.pj === B.pj) o[c.swr.r] = 1; }); }); return o; }
function pick() {
  var had = placed(), inSc = function (r) { return !B.sc || r.sceneId === B.sc; }, from = 0;
  /* シーンを選んだときは、そのシーンの最初の時間を 0 とする */
  if (B.sc) { var f = B.rows.filter(function (r) { return !r.deleted && inSc(r) && rowSec(r.time) !== null; })[0]; if (f) from = rowSec(f.time); }
  var all = B.rows.filter(function (r) { return !r.deleted && inSc(r) && r.type === 'テロップ' && telopText(r); }), rows = B.sc ? B.rows.filter(inSc) : B.rows;
  return { L: telopTimes(rows, function (r) { return !had[r.id]; }, from, 1 / (frameSec() || 1 / 30)), had: all.filter(function (r) { return had[r.id]; }).length, nt: all.filter(function (r) { return !had[r.id] && rowSec(r.time) === null; }).length };
}
function radio(n, cur, v, t) { return '<label class="row" style="gap:8px;min-height:28px"><input type="radio" name="' + n + '" value="' + v + '"' + (cur === v ? ' checked' : '') + '>' + t + '</label>'; }
function show() {
  var K = pick();
  dlg('テロップをタイムラインに並べる',
    '<label class="swf"><span>並べるテロップ</span><select class="inp" id="tpSc"><option value="">すべてのシーン</option>' + B.scenes.map(function (s) { return '<option value="' + h(s[0]) + '"' + (B.sc === s[0] ? ' selected' : '') + '>' + h(s[1]) + '</option>'; }).join('') + '</select></label>' +
    '<div role="radiogroup" aria-label="配置する位置" style="margin:12px 0 4px"><span class="mu">配置する位置</span>' + radio('tpat', B.at, 'head', 'シーケンスの先頭') + radio('tpat', B.at, 'play', '再生ヘッドの位置') + '</div>' +
    '<div role="radiogroup" aria-label="スタイル" style="margin:12px 0 4px"><span class="mu">スタイル</span>' + radio('tpst', B.sty, 'plus', 'テキスト＋') + radio('tpst', B.sty, 'sub', '字幕') + '</div>' +
    '<p class="mu" role="status" style="margin:10px 0 16px">' + (K.L.length ? K.L.length + ' 件を、台本の時間の位置に並べます。長さは文字数から決めます' : '並べるテロップはありません') + (K.nt ? '。時間が未入力の ' + K.nt + ' 件は、前のテロップのあとに続けます' : '') + (K.had ? '。配置済みの ' + K.had + ' 件は並べません' : '') + '</p>',
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('並べる', 'tpGo', '', 'pri'), 480);
  var d = document.getElementById('dlg'), g = d.querySelector('.pri'); if (g) g.disabled = !K.L.length;
  d.querySelector('#tpSc').onchange = function (e) { B.sc = e.target.value; show(); d.querySelector('#tpSc').focus(); };
  [['tpat', 'at'], ['tpst', 'sty']].forEach(function (x) { [].forEach.call(d.querySelectorAll('[name=' + x[0] + ']'), function (r) { r.onchange = function () { B[x[1]] = r.value; }; }); });
}
function place() {
  var b = B; if (!b) return; var L = pick().L; if (!L.length) return;
  if (lockHere()) return toast('ロックされたシーケンスには配置できません');
  var t0 = b.at === 'head' ? 0 : S.t.edit, pr = b.sty === 'sub' ? null : presetById('plus'), by = {}, ids = [];
  (P.script && P.script.rows || []).forEach(function (r) { by[r.id] = r; });
  mark();
  telopLanes(L).forEach(function (l, i) {
    var tr = addTrack(P, 'v'); tr.name = 'テロップ' + (i ? ' ' + (i + 1) : '');
    l.forEach(function (x) {
      var c = { id: uid('c'), tr: tr.id, type: 'title', start: +(t0 + x.a).toFixed(3), in: 0, out: +(x.b - x.a).toFixed(3), st: 'sub', label: x.text, swr: { pj: b.pj, r: x.id } };
      if (pr) Object.assign(c, { st: 'center', sz: '中', look: JSON.parse(JSON.stringify(pr.look)), lookId: pr.id, y: 35 });
      P.clips.push(c); ids.push(c.id); var r = by[x.id];
      if (r && !r.deleted) links().push({ id: uid('lk'), clipId: c.id, rowId: r.id, rev: r.rev, seen: rowText(r) });
    });
  });
  S.sel = ids; S.t.edit = t0; document.getElementById('dlg').hidden = true; B = null; if (S.page !== 'edit') go('edit'); changed();
  toast(ids.length + ' 件のテロップを並べました');
}
export function init() {
  ACT.tpGo = place;
  ACT.scrTelop = function () { var s = P.script; if (s) openTelop('', s.rows.slice().sort(function (a, b) { return a.order - b.order; }), s.scenes.slice().sort(function (a, b) { return a.order - b.order; }).map(function (x, i) { return [x.id, 'S' + (i + 1) + '　' + (x.title || '')]; })); };
}
