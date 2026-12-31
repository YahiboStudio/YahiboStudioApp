// @ts-nocheck
/* ================================================================
   取材の記録（Scenario Writer の「取材」→「素材の内容」）から、使う所を切り出して並べる（計算は core/rough.ts）
   - 記録の素材とプロジェクトの素材は、名前で対応させる。違うときは選び直せる
   - 新しいシーケンスに作るか、今のシーケンスの V1 の最後に続ける。クリップに swf { pj, k }（台本と記録の ID）を付ける
   ================================================================ */
import { M, P, T, uid, v1End } from './project';
import { S } from './state';
import { btn, h } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { changed, mark } from './store';
import { lockHere } from './seqLock';
import { go } from './render';
import { close, dlg } from './mediaLink';
import { placeMedia } from './editOps';
import { seqEdit, seqOld } from './seqs';
import { addSeq } from '../core/seqs';
import { addTrack } from '../core/timeline';
import { cutRange, matchMedia, roughPicks } from '../core/rough';

var B = null; /* { pj, r, scenes, map: 素材の鍵 → 素材の ID, on: 記録の鍵 → 1, pad, name, to } */
function cands() { return P.media.filter(function (m) { return (m.k === '映像' || m.k === '音声' || m.k === 'テイク') && !m.sample && !m.loading; }); }
export function openRough(pj, plan, scenes) {
  var r = roughPicks(plan, scenes); if (!r.picks.length) return toast(r.bad ? '開始の時間が入力された記録がありません' : '「素材の内容」の記録がありません');
  var L = cands().map(function (m) { return { id: m.id, names: [m.n, m.f].filter(Boolean) }; });
  B = { pj: pj, r: r, sc: scenes, map: {}, on: {}, pad: 0.5, name: true, to: P.clips.length ? 'seq' : 'end' };
  r.tapes.forEach(function (t) { B.map[t.k] = matchMedia(t.n, L); }); r.picks.forEach(function (p) { if (p.u === 1) B.on[p.k] = 1; }); show();
}
function hms(s) { return Math.floor(s / 60) + ':' + ('0' + Math.floor(s % 60)).slice(-2); }
function cuts() {
  var o = [], bad = 0; B.r.picks.forEach(function (p) { if (!B.on[p.k]) return; var m = M(B.map[p.tape]); if (!m) return; var g = cutRange(p, B.r.picks, m.d || 0, B.pad); if (g) o.push({ p: p, m: m, a: g[0], b: g[1] }); else bad++; });
  return { L: o, bad: bad };
}
function sumText() {
  var K = cuts(), no = B.r.picks.filter(function (p) { return B.on[p.k] && !M(B.map[p.tape]); }).length;
  return (K.L.length ? K.L.length + ' か所、合計 ' + hms(K.L.reduce(function (s, x) { return s + x.b - x.a; }, 0)) + ' を並べます' : '並べる記録がありません') + (no ? '。素材が未選択の ' + no + ' 件は並べません' : '') + (K.bad ? '。素材の長さを超えている ' + K.bad + ' 件は並べません' : '');
}
function show() {
  var L = cands(), six = {}; B.sc.forEach(function (s, i) { six[s.id] = 'S' + (i + 1); });
  dlg('取材の記録から並べる', '<p class="mu" style="margin-top:0">「使う」と記録した所を切り出し、シーンの順に並べます。元の素材は変わりません。</p><div class="wkl rgh">' + B.r.tapes.map(function (t) {
    return '<div class="rgt"><b data-noi18n>' + (six[t.sc] ? '<span class="mu">' + six[t.sc] + '　</span>' : '') + h(t.n || '（名前なし）') + '</b><select class="inp" data-rgm="' + h(t.k) + '" aria-label="' + h(t.n) + 'の素材"><option value="">素材を選択</option>' + L.map(function (m) { return '<option value="' + h(m.id) + '" data-noi18n' + (B.map[t.k] === m.id ? ' selected' : '') + '>' + h(m.n) + '</option>'; }).join('') + '</select></div>' +
      B.r.picks.filter(function (p) { return p.tape === t.k; }).map(function (p) { return '<label class="rgp"><input type="checkbox" data-rgp="' + h(p.k) + '"' + (B.on[p.k] ? ' checked' : '') + '><span class="mu">' + hms(p.a) + '〜' + (p.b !== null ? hms(p.b) : '') + '</span><span data-noi18n>' + (p.w ? '<b>' + h(p.w) + '</b>　' : '') + h(p.t || '') + '</span></label>'; }).join('');
  }).join('') + '</div><div class="row" style="gap:8px 22px;flex-wrap:wrap;margin:14px 0 4px"><label class="row" style="gap:8px">前後の余白（秒）<input class="inp" type="number" id="rgPad" min="0" max="5" step="0.1" value="' + B.pad + '" style="width:76px"></label><label class="row" style="gap:8px"><input type="checkbox" id="rgName"' + (B.name ? ' checked' : '') + '>話している人の名前をテロップにする</label></div>' +
    '<div role="radiogroup" aria-label="配置する場所" class="row" style="gap:4px 22px;flex-wrap:wrap">' + [['seq', '新しいシーケンス'], ['end', '今のシーケンスの最後']].map(function (x) { return '<label class="row" style="gap:8px;min-height:30px"><input type="radio" name="rgto" value="' + x[0] + '"' + (B.to === x[0] ? ' checked' : '') + '>' + x[1] + '</label>'; }).join('') + '</div><p class="mu" role="status" id="rgSum" style="margin:10px 0 16px"></p>',
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('並べる', 'rgGo', '', 'pri'), 640);
  var d = document.getElementById('dlg'), up = function () { d.querySelector('#rgSum').textContent = sumText(); d.querySelector('.pri').disabled = !cuts().L.length; }; up();
  [].forEach.call(d.querySelectorAll('[data-rgm]'), function (e) { e.onchange = function () { B.map[e.dataset.rgm] = e.value; up(); }; });
  [].forEach.call(d.querySelectorAll('[data-rgp]'), function (e) { e.onchange = function () { if (e.checked) B.on[e.dataset.rgp] = 1; else delete B.on[e.dataset.rgp]; up(); }; });
  [].forEach.call(d.querySelectorAll('[name=rgto]'), function (e) { e.onchange = function () { B.to = e.value; }; });
  d.querySelector('#rgPad').oninput = function (e) { B.pad = Math.max(0, Math.min(5, +e.target.value || 0)); up(); };
  d.querySelector('#rgName').onchange = function (e) { B.name = e.target.checked; };
}
function run(b, L) {
  var t = v1End(), all = [], last = '', nt = null, at = null;
  L.forEach(function (x) {
    var len = x.b - x.a, made;
    if (x.m.k === '映像') made = placeMedia(x.m, 'V1', t, x.a, x.b, false);
    else { /* 録音だけの素材（ラジオ番組など）は、1 本の音声トラックに続けて置く */
      if (!at) { at = P.tracks.filter(function (q) { return q.kind === 'a' && !q.lock && !q.inst && !P.clips.some(function (c) { return c.tr === q.id && c.start + c.out - c.in > t; }); })[0] || addTrack(P, 'a'); }
      made = placeMedia(x.m, at.id, t, x.a, x.b, false);
    }
    if (!made.length) return;
    made.forEach(function (c) { c.swf = { pj: b.pj, k: x.p.k }; all.push(c.id); });
    if (b.name && x.p.w && x.p.w !== last && x.m.k === '映像') {
      if (!nt) { nt = addTrack(P, 'v'); nt.name = '名前'; }
      P.clips.push({ id: uid('c'), tr: nt.id, type: 'title', start: +(t + Math.min(0.5, len / 4)).toFixed(3), in: 0, out: +Math.max(0.5, Math.min(4, len - Math.min(1, len / 2))).toFixed(3), st: 'name', sz: '中', label: x.p.w });
    }
    last = x.p.w || last; t += len;
  });
  S.sel = all; return all.length;
}
function place() {
  var b = B; if (!b) return; var L = cuts().L; if (!L.length) return;
  var msg = L.length + ' か所を並べました';
  if (b.to === 'seq') { if (seqOld()) return; close(); B = null; seqEdit(function () { addSeq(P, uid('q'), '粗編集'); run(b, L); S.t.edit = 0; }, msg); }
  else { if (lockHere()) return toast('ロックされたシーケンスには配置できません'); if (T('V1') && T('V1').lock) return toast('V1 がロックされています'); close(); B = null; mark(); S.t.edit = v1End(); run(b, L); changed(); toast(msg); }
  if (S.page !== 'edit') go('edit');
}
export function init() { ACT.rgGo = place; }
