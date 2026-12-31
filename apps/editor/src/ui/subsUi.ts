// @ts-nocheck
/* ================================================================
   字幕ファイル（.srt・.vtt）の読み込みと書き出し（形の読み書きは core/subs.ts）
   - 読み込み：新しい「字幕」トラックに、時間のとおりにテロップを並べる。重なるものは別のトラックへ
   - 書き出し：テロップの文字と時間だけ。図形・クレジット・非表示のトラックは含めない
   ================================================================ */
import { P, T, uid } from './project';
import { S } from './state';
import { btn, h } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { changed, mark } from './store';
import { lockHere } from './seqLock';
import { go } from './render';
import { HOST } from './desktop';
import { dlg } from './mediaLink';
import { addTrack, cEnd } from '../core/timeline';
import { telopLanes } from '../core/telopTl';
import { decodeSub, isSub, parseSubs, writeSubs } from '../core/subs';
import { presetById } from './titleStyles';

var B = null, X = null, AT = null;
/** ドロップした場所（秒）。読み込みの前に呼ぶ */
export function subAt(t) { AT = t; setTimeout(function () { AT = null; }, 1500); }
var base = function (n) { return n.split(/[\\/]/).pop(); };
function load(L) {
  var at = AT; AT = null;
  Promise.all(L.map(function (x) { return x[1].then(function (b) { return { n: base(x[0]).replace(/\.[^.]+$/, ''), r: parseSubs(decodeSub(b)) }; }).catch(function (e) { toast('「' + base(x[0]) + '」を読み込めませんでした：' + (e && e.message || e)); return null; }); }))
    .then(function (R) { R = R.filter(Boolean); if (!R.length) return; B = { files: R, at: at != null ? 'drop' : 'head', t: at, sty: 'sub', off: 0 }; show(); });
}
/** ブラウザ版の読み込み（importWeb.ts）：字幕を受け持ち、残りを返す */
export function subFiles(files) { var L = files.filter(function (f) { return isSub(f.name); }); if (!L.length) return files; load(L.map(function (f) { return [f.name, f.arrayBuffer()]; })); return files.filter(function (f) { return !isSub(f.name); }); }
/** デスクトップ版の読み込み（desktop.ts） */
export function subPaths(paths) {
  var L = paths.filter(isSub); if (!L.length || !HOST) return paths;
  load(L.map(function (p) { return [p, fetch(HOST.media.url(p)).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); })]; })); return paths.filter(function (p) { return !isSub(p); });
}
function pick() {
  var bad = function () { toast('字幕ファイル（.srt・.vtt）を選んでください'); };
  if (HOST) return HOST.media.pick(true).then(function (L) { if (L && L.length && subPaths(L).length) bad(); }).catch(function (e) { toast(String(e)); });
  var i = document.createElement('input'); i.type = 'file'; i.multiple = true; if (!/iP(ad|hone|od)/.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform))) i.accept = '.srt,.vtt';
  i.onchange = function () { if (i.files && i.files.length && subFiles([].slice.call(i.files)).length) bad(); }; i.click();
}
function radio(n, cur, v, t) { return '<label class="row" style="gap:8px;min-height:28px"><input type="radio" name="' + n + '" value="' + v + '"' + (cur === v ? ' checked' : '') + '>' + t + '</label>'; }
function group(l, x) { return '<div role="radiogroup" aria-label="' + l + '" style="margin:12px 0 4px"><span class="mu">' + l + '</span>' + x + '</div>'; }
function show() {
  var n = B.files.reduce(function (s, f) { return s + f.r.cues.length; }, 0), bad = B.files.reduce(function (s, f) { return s + f.r.bad; }, 0), c0 = B.files[0].r.cues[0];
  dlg('字幕ファイルを読み込む', '<p>' + n + ' 件の字幕を、テロップとして新しいトラックに配置します。</p>' +
    '<div class="mu" data-noi18n style="white-space:pre-wrap;max-height:66px;overflow:hidden;padding-left:10px;border-left:2px solid var(--dv)">' + h(c0.text) + '</div>' +
    group('配置する位置', (B.t != null ? radio('sbat', B.at, 'drop', 'ドロップした位置') : '') + radio('sbat', B.at, 'head', 'シーケンスの先頭') + radio('sbat', B.at, 'play', '再生ヘッドの位置')) +
    group('スタイル', radio('sbst', B.sty, 'sub', '字幕') + radio('sbst', B.sty, 'plus', 'テキスト＋')) +
    '<label class="swf" style="margin-top:12px"><span>時間のずれを調整（秒）</span><input class="inp" type="number" step="0.1" id="sbOff" value="' + B.off + '" style="width:110px"></label>' +
    (bad ? '<p class="mu">時間を読み取れなかった ' + bad + ' 件は配置しません。</p>' : '') + '<div style="height:14px"></div>',
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('配置', 'subGo', '', 'pri'), 460);
  var d = document.getElementById('dlg');
  [['sbat', 'at'], ['sbst', 'sty']].forEach(function (x) { [].forEach.call(d.querySelectorAll('[name=' + x[0] + ']'), function (r) { r.onchange = function () { B[x[1]] = r.value; }; }); });
}
function place() {
  var b = B; if (!b) return; if (lockHere()) return toast('ロックされたシーケンスには配置できません');
  var off = +document.getElementById('sbOff').value || 0, t0 = (b.at === 'drop' ? b.t : b.at === 'play' ? S.t.edit : 0) + off, pr = b.sty === 'plus' ? presetById('plus') : null, ids = [], cut = 0;
  var all = b.files.map(function (f) { return telopLanes(f.r.cues.filter(function (q) { if (q.b + t0 > 0.05) return true; cut++; return false; }).map(function (q) { return { id: '', a: Math.max(0, q.a + t0), b: q.b + t0, text: q.text }; })); });
  if (!all.some(function (l) { return l.length; })) return toast('配置できる字幕がありません。時間のずれを確認してください');
  mark();
  all.forEach(function (lanes, fi) {
    lanes.forEach(function (l, i) {
      var tr = addTrack(P, 'v'); tr.name = (b.files.length > 1 ? b.files[fi].n : '字幕') + (i ? ' ' + (i + 1) : '');
      l.forEach(function (x) {
        var c = { id: uid('c'), tr: tr.id, type: 'title', start: +x.a.toFixed(3), in: 0, out: +(x.b - x.a).toFixed(3), st: 'sub', label: x.text };
        if (pr) Object.assign(c, { st: 'center', sz: '中', look: JSON.parse(JSON.stringify(pr.look)), lookId: pr.id, y: 35 });
        P.clips.push(c); ids.push(c.id);
      });
    });
  });
  S.sel = ids; document.getElementById('dlg').hidden = true; B = null; if (['edit', 'fx'].indexOf(S.page) < 0) go('edit'); changed();
  toast(ids.length + ' 件の字幕を配置しました' + (cut ? '（' + cut + ' 件は先頭より前のため除きました）' : ''));
}

/* ---- 書き出し ---- */
function titles(tr) { return P.clips.filter(function (c) { return c.type === 'title' && c.st !== 'shape' && c.st !== 'credit' && !c.off && !c.hide && String(c.label || '').trim() && (!tr || c.tr === tr); }); }
function rows() { return P.tracks.filter(function (t) { return t.kind === 'v'; }).map(function (t) { return { t: t, n: titles(t.id).length }; }).filter(function (x) { return x.n; }); }
function out() {
  var R = rows(); if (!R.length) return toast('書き出せるテロップがありません');
  var sub = R.filter(function (x) { return P.clips.some(function (c) { return c.tr === x.t.id && c.type === 'title' && c.st === 'sub'; }) || /字幕|文字起こし/.test(x.t.name || ''); });
  X = { on: {}, k: 'srt', rng: 'all' }; (sub.length ? sub : R).forEach(function (x) { if (!x.t.hide) X.on[x.t.id] = 1; });
  var io = P.pin != null || P.pout != null;
  dlg('字幕ファイルを書き出す', '<p>テロップの文字と時間を書き出します。色や位置は含まれません。</p><div role="group" aria-label="トラック" style="margin:12px 0 4px"><span class="mu">トラック</span>' +
    R.slice().reverse().map(function (x) { return '<label class="row" style="gap:8px;min-height:28px"><input type="checkbox" data-sbtr="' + h(x.t.id) + '"' + (X.on[x.t.id] ? ' checked' : '') + '><span data-noi18n>' + h(x.t.name || x.t.id) + '</span><span class="mu">' + x.n + ' 件</span></label>'; }).join('') + '</div>' +
    group('形式', radio('sbk', 'srt', 'srt', 'SRT（YouTube・多くの編集ソフト）') + radio('sbk', 'srt', 'vtt', 'WebVTT（Web ページの動画）')) +
    (io ? group('範囲', radio('sbr', 'all', 'all', 'シーケンス全体') + radio('sbr', 'all', 'io', 'イン点からアウト点まで')) : '') + '<div style="height:14px"></div>',
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('書き出す', 'subSave', '', 'pri'), 460);
  var d = document.getElementById('dlg'), g = d.querySelector('.pri'), chk = function () { g.disabled = !Object.keys(X.on).length; }; chk();
  [].forEach.call(d.querySelectorAll('[data-sbtr]'), function (e) { e.onchange = function () { if (e.checked) X.on[e.dataset.sbtr] = 1; else delete X.on[e.dataset.sbtr]; chk(); }; });
  [['sbk', 'k'], ['sbr', 'rng']].forEach(function (x) { [].forEach.call(d.querySelectorAll('[name=' + x[0] + ']'), function (r) { r.onchange = function () { X[x[1]] = r.value; }; }); });
}
function save() {
  var x = X; if (!x) return; var a = x.rng === 'io' && P.pin != null ? P.pin : 0, z = x.rng === 'io' && P.pout != null ? P.pout : Infinity;
  var L = titles().filter(function (c) { return x.on[c.tr] && cEnd(c) > a && c.start < z; }).map(function (c) { return { a: Math.max(a, c.start) - a, b: Math.min(z, cEnd(c)) - a, text: String(c.label) }; });
  if (!L.length) return toast('この範囲にはテロップがありません');
  /* SRT は、BOM 付きの UTF-8 にする（Windows の古いプレーヤーで文字化けしないように） */
  var bl = new Blob([(x.k === 'srt' ? '\uFEFF' : '') + writeSubs(L, x.k)], { type: x.k === 'vtt' ? 'text/vtt' : 'application/x-subrip' }), fn = String(P.name || '字幕').replace(/[\\/:*?"<>|]/g, '_');
  document.getElementById('dlg').hidden = true; X = null;
  if (HOST) return HOST.saveFile(fn, x.k, bl).then(function (ok) { if (ok) toast(L.length + ' 件の字幕を書き出しました'); }).catch(function (e) { toast('保存できませんでした：' + e); });
  var el = document.createElement('a'); el.href = URL.createObjectURL(bl); el.download = fn + '.' + x.k; el.click(); setTimeout(function () { URL.revokeObjectURL(el.href); }, 5000); toast(L.length + ' 件の字幕を書き出しました');
}
export function init() { ACT.subIn = pick; ACT.subOut = out; ACT.subGo = place; ACT.subSave = save; }
