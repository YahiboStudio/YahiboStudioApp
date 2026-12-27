// @ts-nocheck
/* ================================================================
   絵コンテのコマを、秒数とカメラワークのとおりにタイムラインへ並べる（内部の docs/storyboard-draw-plan.md の SB5）
   - 「絵コンテ」という映像トラックをいちばん下に足して並べる。あとから上のトラックに映像を置くと、コマが映像に置き換わっていく
   - 線のデータがあるコマは、線から大きな絵を作る（共有の画像は 640px まで）
   - 素材に sb { pj, i, v }（プロジェクト・カードの ID・絵の版）を付ける。同じ絵は使い回し、描き直した絵は配置を変えずに差し替えられる
   ================================================================ */
import { P, uid } from './project';
import { S } from './state';
import { btn, h } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { changed, mark } from './store';
import { HOST, ensureProject, importPaths } from './desktop';
import { importFiles } from './importWeb';
import { placeMedia } from './editOps';
import { lockHere } from './seqLock';
import { bins } from './bins';
import { go } from './render';
import { frameSec, seqWH } from './projectSettings';
import { dlg } from './mediaLink';
import { teamApi } from './onedrive';
import { allImgs, cardImg } from './swImg';
import { addTrack } from '../core/timeline';
import { eachSeq, mapOthers } from '../core/seqs';
import { boardCam, boardTimes, picVer } from '../core/boardTl';
import { clock, secOf } from '../draw/flow';

var B = null; /* 開いているダイアログ { pj, cards, scenes, sc, at, cam, busy } */
var YD = null;
function drawLib() { return YD || (YD = import('../draw/draw')); }

/** 台本ページから開く。pj はチームのプロジェクト（ファイルから読み込んだ台本では ''） */
export function openBoard(pj, cards, scenes) {
  if (!cards.length) return toast('絵コンテはまだありません');
  B = { pj: pj, cards: cards, scenes: scenes, sc: '', at: S.t.edit > 0.01 ? 'play' : 'head', cam: true, busy: false };
  show();
}
function mine(m) { return !!(m && m.sb && m.sb.pj === B.pj); }
function pickCards() { return B.cards.filter(function (c) { return !B.sc || (B.sc === '-' ? !B.scenes.some(function (s) { return s[0] === c.sceneId; }) : c.sceneId === B.sc); }); }
/* 配置してあって、あとから描き直されたコマ */
function stale() {
  var use = {}, by = {}; eachSeq(P).forEach(function (s) { s.clips.forEach(function (c) { if (c.m) use[c.m] = 1; }); });
  B.cards.forEach(function (c) { by[c.id] = c; });
  var out = {}; P.media.forEach(function (m) { if (use[m.id] && mine(m) && by[m.sb.i] && picVer(by[m.sb.i]) !== m.sb.v) out[m.sb.i] = by[m.sb.i]; });
  return Object.keys(out).map(function (k) { return out[k]; });
}
function radio(v, t) { return '<label class="row" style="gap:8px;min-height:28px"><input type="radio" name="bdat" value="' + v + '"' + (B.at === v ? ' checked' : '') + '>' + t + '</label>'; }
function show() {
  var L = pickCards(), st = stale(), none = B.scenes.length && B.cards.some(function (c) { return !B.scenes.some(function (s) { return s[0] === c.sceneId; }); });
  dlg('絵コンテをタイムラインに並べる',
    '<label class="swf"><span>並べるコマ</span><select class="inp" id="bdSc"><option value="">すべてのコマ</option>' + B.scenes.map(function (s) { return '<option value="' + h(s[0]) + '"' + (B.sc === s[0] ? ' selected' : '') + '>' + h(s[1]) + '</option>'; }).join('') + (none ? '<option value="-"' + (B.sc === '-' ? ' selected' : '') + '>シーン未割り当て</option>' : '') + '</select></label>' +
    '<div role="radiogroup" aria-label="配置する位置" style="margin:12px 0 4px"><span class="mu">配置する位置</span>' + radio('head', 'シーケンスの先頭') + radio('play', '再生ヘッドの位置') + '</div>' +
    '<label class="row" style="gap:8px;min-height:28px"><input type="checkbox" id="bdCam"' + (B.cam ? ' checked' : '') + '>カメラワークをキーフレームにする</label>' +
    '<p class="mu" id="bdMsg" role="status" style="margin:10px 0 16px">' + (L.length ? L.length + ' コマ・合計 ' + clock(L.reduce(function (a, c) { return a + secOf(c.sec); }, 0)) + '。いちばん下に映像トラックを追加して並べます' : 'このシーンのコマはありません') + '</p>' +
    (st.length ? '<div class="row" style="gap:12px;padding:10px 0;margin-bottom:12px;border-top:1px solid var(--dv)"><span style="flex:1;min-width:0">配置したあとに描き直されたコマが ' + st.length + ' 個あります</span>' + btn('絵を更新', 'bdUpd', '', 's') + '</div>' : ''),
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('並べる', 'bdGo', '', 'pri'), 480);
  var d = document.getElementById('dlg'), g = d.querySelector('.pri'); if (g) g.disabled = !L.length;
  d.querySelector('#bdSc').onchange = function (e) { B.sc = e.target.value; show(); d.querySelector('#bdSc').focus(); };
  d.querySelector('#bdCam').onchange = function (e) { B.cam = e.target.checked; };
  [].forEach.call(d.querySelectorAll('[name=bdat]'), function (r) { r.onchange = function () { B.at = r.value; }; });
}
function open1(b) { return B === b && !document.getElementById('dlg').hidden && !!document.getElementById('bdMsg'); }

/* 線のデータ：この端末になければ、サーバーから受け取る */
function strokes(b, c, Y) {
  if (!c.dw) return Promise.resolve();
  return Y.has(c.dw).then(function (ok) {
    if (ok || !b.pj) return;
    return teamApi('p/' + encodeURIComponent(b.pj) + '/cdraw?dw=' + encodeURIComponent(c.dw)).then(function (j) {
      if (!j.data) return; var s = atob(j.data), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
      return new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('gzip'))).json().then(function (d) { return Y.adopt(c.dw, d); });
    });
  }).catch(function () { /* 共有の画像で続ける */ });
}
/* カード → 素材。同じ絵の素材があれば使い回す。{ カードの ID: 素材 } を返す */
function makeMedia(b, L) {
  var out = {}, todo = L.filter(function (c) { var m = P.media.filter(function (m) { return mine(m) && m.sb.i === c.id && m.sb.v === picVer(c) && !m.gone; })[0]; if (m) out[c.id] = m; return !m; }), made = [];
  if (!todo.length) return Promise.resolve(out);
  return Promise.all([drawLib(), b.pj ? allImgs(b.pj) : null, ensureProject()]).then(function (r) {
    var Y = r[0];
    return todo.reduce(function (q, c, i) {
      return q.then(function () {
        if (!open1(b)) throw 0;
        document.getElementById('bdMsg').textContent = '画像を作成しています… ' + (i + 1) + ' / ' + todo.length;
        return strokes(b, c, Y).then(function () { return Y.picture({ dw: c.dw, img: (b.pj && cardImg(b.pj, c.id)) || c.img || '' }, false); }).catch(function () { return null; }).then(function (cv) {
          if (!cv) return;
          return new Promise(function (ok) { cv.toBlob(ok, 'image/png'); }).then(function (blob) {
            if (!blob) return; var n = '絵コンテ_' + String(b.cards.indexOf(c) + 1).padStart(3, '0'), x = { c: c, w: cv.width, h: cv.height };
            if (HOST) return HOST.media.psdPut(n, blob).then(function (p) { x.key = p; made.push(x); });
            x.key = n + '.png'; x.f = new File([blob], x.key, { type: 'image/png' }); made.push(x);
          });
        });
      });
    }, Promise.resolve());
  }).then(function () {
    if (!open1(b)) throw 0;
    if (!made.length) return out;
    var bin = bins().filter(function (x) { return x.name === '絵コンテ'; })[0]; if (!bin) bins().push(bin = { id: uid('bin'), name: '絵コンテ' });
    return new Promise(function (ok) {
      var each = function (m) { var x = made.filter(function (x) { return x.key === (HOST ? m.path : m.f); })[0]; if (!x) return; m.sb = { pj: b.pj, i: x.c.id, v: picVer(x.c), w: x.w, h: x.h }; m.bin = bin.id; out[x.c.id] = m; };
      if (HOST) importPaths(made.map(function (x) { return x.key; }), each, ok); else importFiles(made.map(function (x) { return x.f; }), each, ok);
    }).then(function () { return out; });
  });
}
function busy(on) { B.busy = on; [].forEach.call(document.querySelectorAll('#dlg select,#dlg input,#dlg .pri,#dlg [data-a="bdUpd"]'), function (e) { e.disabled = on; }); }
function fail(b) { return function (e) { if (B !== b) return; b.busy = false; if (e === 0 || !open1(b)) return; show(); toast('並べられませんでした：' + String(e && e.message || e)); }; }
function shut() { document.getElementById('dlg').hidden = true; B = null; }

function place() {
  var b = B, L = b && pickCards(); if (!b || b.busy || !L.length) return;
  if (lockHere()) return toast('ロックされたシーケンスには配置できません');
  busy(true);
  makeMedia(b, L).then(function (by) {
    if (!open1(b)) return;
    var t0 = b.at === 'head' ? 0 : S.t.edit, TM = boardTimes(L, t0, 1 / (frameSec() || 1 / 30)), wh = seqWH(), made = [], miss = 0;
    if (!L.some(function (c) { return by[c.id]; })) throw new Error('画像のあるコマがありません');
    mark();
    var tr = addTrack(P, 'v'), last = -1; tr.name = '絵コンテ';
    P.tracks.splice(P.tracks.indexOf(tr), 1); P.tracks.forEach(function (x, i) { if (x.kind === 'v') last = i; }); P.tracks.splice(last + 1, 0, tr);
    L.forEach(function (c, i) {
      var m = by[c.id]; if (!m) { miss++; return; }
      var len = TM[i][1] - TM[i][0];
      placeMedia(m, tr.id, TM[i][0], 0, len, false).forEach(function (k) { if (b.cam) Object.assign(k, boardCam(c.cam, len, m.sb.w, m.sb.h, wh[0], wh[1])); made.push(k); });
    });
    S.sel = made.map(function (c) { return c.id; }); S.t.edit = t0; shut(); if (S.page !== 'edit') go('edit'); changed();
    toast(made.length + ' コマを「絵コンテ」トラックに並べました' + (miss ? '。画像のない ' + miss + ' コマは空けてあります' : ''));
  }).catch(fail(b));
}
/* 描き直されたコマの絵だけを差し替える。長さ・位置・キーフレームは変えない */
function update() {
  var b = B, L = b && stale(); if (!b || b.busy || !L.length) return;
  if (lockHere()) return toast('ロックされたシーケンスは変更できません');
  busy(true);
  makeMedia(b, L).then(function (by) {
    if (!open1(b)) return;
    var to = {}, n = 0; P.media.forEach(function (m) { if (mine(m) && by[m.sb.i] && by[m.sb.i] !== m) to[m.id] = by[m.sb.i].id; });
    if (!Object.keys(by).length) throw new Error('画像を読み込めませんでした');
    var f = function (c) { if (c.m && to[c.m]) { c.m = to[c.m]; n++; } };
    mark(); P.clips.forEach(f); mapOthers(P, function (C) { C.forEach(f); return C; }); shut(); changed(); toast('絵コンテの絵を更新しました（' + n + ' 個のクリップ）');
  }).catch(fail(b));
}
export function init() {
  ACT.bdGo = place; ACT.bdUpd = update;
  /* ファイル（.swdx）から読み込んだ台本の絵コンテ */
  ACT.scrBoard = function () { var s = P.script; if (s) openBoard('', s.cards || [], (s.scenes || []).slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).map(function (x, i) { return [x.id, 'S' + (i + 1) + '　' + (x.title || '')]; })); };
}
