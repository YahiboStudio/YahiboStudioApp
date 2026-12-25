// @ts-nocheck
/* オーディオページの音声タイムライン（docs/audio-timeline-plan.md の段階 B・E）：選択範囲の操作・範囲の再生・キー・マーカー。
   計算は core/rangeEdit.ts。描画は audioTl.ts、マウスは audioTlInput.ts */
import { shgItems, shgPicItem } from './shigoroLink';
import { C, M, P, T, progDur } from './project';
import { S } from './state';
import { HIST, changed, mark } from './store';
import { draw } from './render';
import { E, progPlay, progStop, setProg, sync } from './engine';
import { ACT } from './actions';
import { openCx, toast } from './menus';
import { actionFor, audioActionFor, comboOf, keyOf } from './keys';
import { HOST } from './desktop';
import { RC, armTrack, recStart, recStop, recToggle, switchTake, takeGroup } from './recorder';
import { nudgeProp } from './mixer';
import { btn, h } from './util';
import { ctx } from './editOps';
import { waveCols } from './util';
import { clipLin } from './clipEdit';
import { aTracks, atl, paintSel, saveFmt, timeText } from './audioTl';
import { mediaAt } from '../core/speed';
import { cEnd, pasteClips } from '../core/timeline';
import { carveRange, clipsIn, copyRange, fadeRange, gainRange, normDb, reverseRange, rippleDelete, silenceRange, splitRange, trimToRange } from '../core/rangeEdit';
import { parseTime } from '../core/timefmt';
import { barSec, meterOf, parseBar } from '../core/midi';
import { midMenu, midName } from './midi';
import { frameSec } from './projectSettings';

/** 選択範囲（なければ null） */
export function sel() { var s = atl().sel; return s && s.b - s.a > 1e-4 ? s : null; }
/** 映像の帯も選んでいれば、映像トラックも足した一覧 */
function withV(s) { return s.v ? s.tr.concat(P.tracks.filter(function (t) { return t.kind === 'v'; }).map(function (t) { return t.id; })) : s.tr.slice(); }
/** 全体を選ぶ */
export function selectAll() { var d = progDur(); if (!(d > 0)) return; atl().sel = { a: 0, b: d, tr: aTracks().map(function (t) { return t.id; }), v: true }; draw(); }
export function clearSel() { var a = atl(); if (!a.sel) return false; a.sel = null; a.gainPop = false; draw(); return true; }

function done(keepSel) { if (!keepSel) { atl().sel = null; atl().gainPop = false; } changed(); sync(S.t.edit, E.playing); }
function need() { var s = sel(); if (!s) toast('範囲を選んでください'); return s; }

/* ノーマライズ：範囲のいちばん大きいところ（今の音量・フェード・エンベロープを入れた値） */
function peakIn(s) {
  var pk = 0, any = false, miss = false;
  clipsIn(P, s.tr, s.a, s.b).forEach(function (c) {
    var m = M(c.m); if (c.type !== 'media' || !m || m.k === '画像') return;
    var ta = Math.max(s.a, c.start), tb = Math.min(s.b, cEnd(c)), sa = ta - c.start, sb = tb - c.start, n = Math.max(8, Math.min(4000, Math.round((tb - ta) * 200)));
    var a0 = c.rev ? mediaAt(c, c.out - sb) : mediaAt(c, c.in + sa), b0 = c.rev ? mediaAt(c, c.out - sa) : mediaAt(c, c.in + sb);
    var cols = waveCols(m, a0, b0, n, 1); if (!cols) { miss = true; return; }
    any = true;
    for (var x = 0; x < n; x++) {
      var u = c.rev ? 1 - (x + 0.5) / n : (x + 0.5) / n, k = clipLin(c, sa + u * (sb - sa));
      for (var q = 0; q < cols.ch; q++) { var j = x * cols.ch + q; pk = Math.max(pk, cols.max[j] * k, -cols.min[j] * k); }
    }
  });
  return miss && !any ? null : pk;
}

/* 範囲の再生：b で止める（ループならはじめに戻る）。engine.ts の heads から毎フレーム呼ばれる */
export function onPlayHead(t) {
  /* パンチイン録音：範囲の終わりで止める（recorder.ts） */
  if (RC.on && RC.punch && !RC.punch.stopping && t >= RC.punch.b - 1e-3) { RC.punch.stopping = true; setTimeout(recStop, 0); return; }
  var a = atl(), s = sel();
  if (a.playEnd == null || a.ending) return;
  if (t < a.playEnd - 1e-3) return;
  a.ending = true;
  setTimeout(function () {
    var end = a.playEnd;
    a.ending = false;
    if (a.loop && s) { progStop(); setProg(s.a); progPlay(); }
    else { progStop(); a.playEnd = null; if (end != null) setProg(end); }
  }, 0);
}
/** 再生を始めたとき：ループがオンで、選択範囲の中から始めたら、範囲の終わりで止める・戻る */
export function onPlayStart(t) { var a = atl(), s = sel(); if (a.playEnd == null && a.loop && s && t >= s.a - 1e-3 && t < s.b) a.playEnd = s.b; }
export function playSel() {
  var s = sel(); if (!s) { ACT.play(); return; }
  var a = atl(); if (E.playing) progStop();
  setProg(s.a); a.playEnd = s.b; progPlay();
}

/** キーの対象のトラック：選んでいるトラック（ミキサー・ヘッダーで選んだもの）、なければ録音するトラック */
function keyTrack() { var L = aTracks(), id = S.mxSel; return T(L.some(function (t) { return t.id === id; }) ? id : armTrack()) || L[0] || null; }
function selTrack(dir) {
  var L = aTracks(); if (!L.length) return; var i = L.findIndex(function (t) { return t.id === S.mxSel; });
  i = i < 0 ? (dir > 0 ? 0 : L.length - 1) : Math.max(0, Math.min(L.length - 1, i + dir));
  S.mxSel = L[i].id; S.fxSel = null; S.audRt = 'tr'; draw();
}
function trFlag(k, label) {
  var t = keyTrack(); if (!t) return;
  if (k === 'arm') { if (RC.on || RC.count) return; if (t.inst && !HOST) return toast('MIDI キーボードの録音は、デスクトップ版で使えます'); S.recTr = t.id; draw(); toast(t.id + ' を録音するトラックにしました'); return; }
  ACT['t' + k](t.id); var on = T(t.id) && T(t.id)[k];
  toast(t.id + ' の' + label + 'を' + (on ? 'オンにしました' : 'オフにしました'));
}
/** オートメーションの表示を順に切り替える（なし → 音量 → パン → なし） */
function autoNext() { var o = ['', 'vol', 'pan'], i = o.indexOf(S.auto || ''); S.auto = o[(i + 1) % o.length] || null; S.apSel = null; draw(); toast('オートメーション：' + ({ '': 'なし', vol: '音量', pan: 'パン' })[S.auto || '']); }
/** 選んだテイクのクリップを、同じテイクの次の録音に切り替える */
function takeNext() {
  if (RC.on || RC.count) return;
  var c = S.sel.map(C).filter(function (x) { var m = x && M(x.m); return m && m.k === 'テイク'; })[0]; if (!c) return toast('テイクのクリップを選んでください');
  var g = takeGroup(M(c.m)); if (g.length < 2) return toast('このクリップには、ほかのテイクがありません');
  var i = g.findIndex(function (m) { return m.id === c.m; }); switchTake(c.id, g[(i + 1) % g.length].id);
}
export function opsActs() {
  return {
    atlRec: function () { recToggle(); },
    atlCountIn: function () { if (RC.on || RC.count) return; S.countin = !S.countin; draw(); toast('カウントインを' + (S.countin ? 'オンにしました' : 'オフにしました')); },
    atlAutoNext: autoNext,
    atlWdb: function () { var a = atl(); a.wdb = !a.wdb; saveFmt(); draw(); },
    atlTrPrev: function () { selTrack(-1); }, atlTrNext: function () { selTrack(1); },
    atlArm: function () { trFlag('arm'); }, atlMute: function () { trFlag('mute', 'ミュート'); }, atlSolo: function () { trFlag('solo', 'ソロ'); }, atlLock: function () { trFlag('lock', 'ロック'); },
    atlVolUp: function () { nudgeProp(keyTrack(), 'vol', 1); }, atlVolDn: function () { nudgeProp(keyTrack(), 'vol', -1); },
    atlTakeNext: takeNext,
    atlSplitHead: splitHead,
    atlSelClip: function (v) { selClip(v); },
    atlMkPrev: function () { jumpMark(-1); },
    atlMkNext: function () { jumpMark(1); },
    /* 右クリックメニューから：クリップを選んでから、クリップの操作（clipPanel.ts など）をする */
    atlRetake: function (v) { if (RC.on || RC.count) return; if (!C(v)) return; recStart(v); },
    atlTakeSw: function (v) { var q = String(v).split('|'); if (RC.on || RC.count) return; switchTake(q[0], q[1]); },
    atlOnClip: function (v) { var q = String(v).split('|'), c = C(q[1]); if (!c || !ACT[q[0]]) return; S.sel = [c.id]; ACT[q[0]](); },
    atlHere: function (v) { setProg(Math.max(0, +v || 0)); },
    atlDesel: function () { clearSel(); },
    atlLoop: function () { var a = atl(); a.loop = !a.loop; if (!a.loop && E.playing && a.playEnd != null) a.playEnd = null; draw(); },
    atlPlaySel: playSel,
    atlSelAll: selectAll,
    atlRdel: function () {
      var s = need(); if (!s) return; mark();
      var r = rippleDelete(ctx(), s.a, s.b);
      if (r === 'locked') { HISTpop(); return toast('ロックされたトラックがあるため、詰められません'); }
      S.t.edit = s.a; done(false);
    },
    atlDel: function () { var s = need(); if (!s) return; mark(); carveRange(ctx(), withV(s), s.a, s.b); done(true); },
    atlSil: function () { var s = need(); if (!s) return; mark(); if (!silenceRange(P, s.tr, s.a, s.b)) { HISTpop(); return toast('範囲に音声クリップがありません'); } done(true); },
    atlSplit: function () { var s = need(); if (!s) return; mark(); if (!splitRange(ctx(), withV(s), s.a, s.b).length) { HISTpop(); return toast('分けられるクリップがありません'); } done(true); },
    atlKeep: function () { var s = need(); if (!s) return; mark(); trimToRange(ctx(), withV(s), s.a, s.b); done(true); },
    atlFin: function () { var s = need(); if (!s) return; mark(); if (!fadeRange(P, s.tr, s.a, s.b, 'in')) { HISTpop(); return toast('範囲に音声クリップがありません'); } done(true); },
    atlFout: function () { var s = need(); if (!s) return; mark(); if (!fadeRange(P, s.tr, s.a, s.b, 'out')) { HISTpop(); return toast('範囲に音声クリップがありません'); } done(true); },
    atlNorm: function () {
      var s = need(); if (!s) return; var pk = peakIn(s);
      if (pk == null) return toast('音を読み込んでいます');
      if (!(pk > 1e-5)) return toast('範囲に音がありません');
      var db = normDb(pk); if (Math.abs(db) < 0.05) return toast('すでにそろっています');
      mark(); gainRange(P, s.tr, s.a, s.b, db); done(true);
      toast('ノーマライズしました（' + (db > 0 ? '+' : '') + db.toFixed(1) + ' dB）');
    },
    atlGain: function () { if (!need()) return; var a = atl(); a.gainPop = !a.gainPop; draw(); var el = document.querySelector('[data-in="atlGainDb"]'); if (el) { el.focus(); el.select(); } },
    atlGainGo: function () {
      var s = need(); if (!s) return; var a = atl(), el = document.querySelector('[data-in="atlGainDb"]'), db = el ? parseFloat(el.value) : a.gainDb;
      if (!isFinite(db) || !db) { a.gainPop = false; draw(); return; }
      a.gainDb = Math.max(-60, Math.min(15, db)); a.gainPop = false;
      mark(); if (!gainRange(P, s.tr, s.a, s.b, a.gainDb)) { HISTpop(); draw(); return toast('範囲に音声クリップがありません'); } done(true);
    },
    atlRev: function () {
      var s = need(); if (!s) return; mark(); var r = reverseRange(ctx(), s.tr, s.a, s.b);
      if (!r.done) { HISTpop(); return toast(r.skipped ? '速度を変更したクリップは逆再生できません' : '範囲に音声クリップがありません'); }
      done(true); if (r.skipped) toast('速度を変更したクリップは逆再生しませんでした');
    },
    atlCopy: function () { var s = need(); if (!s) return; var cb = copyRange(P, withV(s), s.a, s.b); if (!cb.clips.length) return toast('範囲にクリップがありません'); S.clipboard = cb; toast('コピーしました'); },
    atlCut: function () { var s = need(); if (!s) return; var cb = copyRange(P, withV(s), s.a, s.b); if (!cb.clips.length) return toast('範囲にクリップがありません'); S.clipboard = cb; mark(); carveRange(ctx(), withV(s), s.a, s.b); done(false); toast('切り取りました'); },
    atlMkAdd: mkAdd,
    atlMkRen: mkRename,
    atlMkDel: mkDel,
    atlMkNameGo: mkNameGo,
    atlPaste: function () {
      if (!S.clipboard) return toast('貼り付けるものがありません');
      var s = sel(), t = s ? s.a : S.t.edit, dest = s ? s.tr[0] : S.mxSel && T(S.mxSel) ? S.mxSel : null;
      mark(); var made = pasteClips(ctx(), t, S.clipboard, dest);
      if (!made.length) { HISTpop(); return toast('貼り付けられるトラックがありません'); }
      S.sel = made.map(function (c) { return c.id; }); done(!!s);
    },
  };
}
function HISTpop() { HIST.pop(); }

/* 下の帯の数字（開始・終了・長さ）を書き換えたとき */
export function onSelField(k, v) {
  var s = sel(); if (!s) return;
  var t = atl().fmt === 'bar' ? parseBar(v, meterOf(P)) : parseTime(v, atl().fmt, 1 / (frameSec() || 1 / 30), 48000);
  if (t == null) { paintSel(); return toast('時間を読めませんでした'); }
  var d = progDur() + 600;
  if (k === 'atlSelA') s.a = Math.max(0, Math.min(t, s.b - 0.001));
  else if (k === 'atlSelB') s.b = Math.max(s.a + 0.001, Math.min(d, t));
  else s.b = Math.max(s.a + 0.001, Math.min(d, s.a + t));
  draw();
}

/* キー（オーディオページのタイムラインのときだけ。キーは環境設定の「オーディオ」で変えられる（keys.ts の KB）。
   範囲を選んでいないなど、ここで使わないときは、ほかの決まりに任せる） */
var NEED_SEL = { aDel: 'atlDel', aRdel: 'atlRdel', aSil: 'atlSil', aSplit: 'atlSplit', aKeep: 'atlKeep', aCut: 'atlCut', aCopy: 'atlCopy', aFin: 'atlFin', aFout: 'atlFout', aNorm: 'atlNorm', aGain: 'atlGain', aRev: 'atlRev' };
/* 範囲がなく、クリップを選んでいるとき：クリップに対して */
var CLIP_SEL = { aDel: 'delSel', aRdel: 'rdel', aCopy: 'copy', aCut: 'cut2' };
/* 共通のタイムラインのキー → オーディオページの動作 */
var COMMON2A = { trPrev: 'aTrPrev', trNext: 'aTrNext', trMute: 'aMute', trSolo: 'aSolo', trLock: 'aLock', selAll: 'aSelAll', delSel: 'aDel', rdel: 'aRdel', cut2: 'aCut', copy: 'aCopy', paste: 'aPaste', split: 'aSplitHead', zin: 'aZin', zout: 'aZout', zfit: 'aZfit', tSel: 'aTSel', tSplit: 'aTSplit' };
var ALWAYS = { aRec: 'atlRec', aCountIn: 'atlCountIn', aAuto: 'atlAutoNext', aWdb: 'atlWdb', aTrPrev: 'atlTrPrev', aTrNext: 'atlTrNext', aArm: 'atlArm', aMute: 'atlMute', aSolo: 'atlSolo', aLock: 'atlLock', aVolUp: 'atlVolUp', aVolDn: 'atlVolDn', aTakeNext: 'atlTakeNext',  aPlaySel: 'atlPlaySel', aSelAll: 'atlSelAll', aMark: 'atlMkAdd', aSplitHead: 'atlSplitHead', aSelClip: 'atlSelClip', aLoop: 'atlLoop', aStop: 'atlStop', aMkPrev: 'atlMkPrev', aMkNext: 'atlMkNext', aZin: 'atlZin', aZout: 'atlZout', aZfit: 'atlZfit', aMix: 'atlMix' };
var TOOL_KEY = { aTEnv: 'env', aTSil: 'sil', aTSel: 'sel', aTSplit: 'split' };
function onKey(e) {
  if (S.page !== 'audio') return;
  var ae = document.activeElement; if (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return;
  var dlg = document.getElementById('dlg'); if (dlg && !dlg.hidden) return;
  var s = sel(), stop = function () { e.preventDefault(); e.stopImmediatePropagation(); };
  if (e.key === 'Escape' && (s || atl().gainPop)) { stop(); clearSel(); return; }
  /* オーディオだけの動作が先。なければ、共通のタイムラインのキーをオーディオの動作に置き換える */
  var c = comboOf(e), id = c && (audioActionFor(c) || COMMON2A[actionFor(c)]); if (!id) return;
  if (ALWAYS[id]) { stop(); ACT[ALWAYS[id]](); return; }
  if (TOOL_KEY[id]) { stop(); ACT.atlTool(TOOL_KEY[id]); return; }
  if (id === 'aPaste') { if (S.clipboard) { stop(); ACT.atlPaste(); } return; }
  if (NEED_SEL[id] && s) { stop(); ACT[NEED_SEL[id]](); return; }
  if (CLIP_SEL[id] && S.sel.length) { stop(); ACT[CLIP_SEL[id]](); }
}

/* ---------------- マーカー（P.marks。時間順） ---------------- */
function marks() { return P.marks || (P.marks = []); }
export function sortMarks() { if (P.marks) P.marks.sort(function (x, y) { return x.t - y.t; }); }
function mkAdd(v) {
  var t = v != null && v !== '' && isFinite(+v) ? Math.max(0, +v) : S.t.edit, L = marks();
  if (L.some(function (m) { return Math.abs(m.t - t) < 1e-3; })) return toast('ここにはマーカーがあります');
  var n = L.reduce(function (a, m) { var q = /^マーカー (\d+)$/.exec(m.name || ''); return Math.max(a, q ? +q[1] : 0); }, 0) + 1;
  mark(); L.push({ t: Math.round(t * 1000) / 1000, name: 'マーカー ' + n }); sortMarks(); changed();
}
/** 名前を変える窓（#dlg） */
export function mkRename(i) {
  var m = marks()[+i]; if (!m) return;
  var d = document.getElementById('dlg');
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT"><h2 id="dlgT">マーカーの名前</h2>' +
    '<input class="inp" data-in="atlMkName" data-i="' + (+i) + '" value="' + h(m.name || '') + '" aria-label="マーカーの名前" style="width:100%;margin:8px 0 14px">' +
    '<div class="row" style="gap:8px;justify-content:flex-end">' + btn('キャンセル', 'dlgNo', '', 'sec') + btn('変更', 'atlMkNameGo', String(+i), 'pri') + '</div></div>';
  d.hidden = false; var el = d.querySelector('input'); el.focus(); el.select();
}
function mkNameGo(i) {
  var m = marks()[+i], el = document.querySelector('[data-in="atlMkName"]'), d = document.getElementById('dlg');
  if (d) d.hidden = true; if (!m || !el) return;
  var v = el.value.trim(); if (v === (m.name || '')) return;
  mark(); if (v) m.name = v; else delete m.name; changed();
}
function mkDel(i) { var L = marks(); if (!L[+i]) return; mark(); L.splice(+i, 1); if (!L.length) delete P.marks; changed(); }
/** マーカーを右クリックしたとき（i がなければ目盛りの何もない所。t はその時間） */
export function mkMenu(x, y, i, t) {
  if (i != null) openCx(x, y, [{ h: (marks()[i] && marks()[i].name) || 'マーカー' }, ['名前を変更', 'atlMkRen@' + i], ['削除', 'atlMkDel@' + i]]);
  else openCx(x, y, [['マーカーを追加', 'atlMkAdd@' + t.toFixed(3), keyOf('aMark')]]);
}

/* ---------------- 再生ヘッドで分割・クリップの範囲・マーカーへ移動 ---------------- */
function splitHead() {
  var t = S.t.edit, cs = S.sel.map(C).filter(function (c) { return c && c.start < t && cEnd(c) > t; });
  var tids = cs.length ? cs.map(function (c) { return c.tr; }) : aTracks().filter(function (x) { return !x.lock; }).map(function (x) { return x.id; });
  mark(); if (!splitRange(ctx(), tids, t, t).length) { HISTpop(); return toast('再生ヘッドの位置にクリップがありません'); }
  changed(); sync(S.t.edit, E.playing);
}
function selClip(id) {
  var L = (id ? [C(id)] : S.sel.map(C)).filter(function (c) { return c && T(c.tr) && T(c.tr).kind === 'a'; });
  if (!L.length) return toast('音声クリップを選んでください');
  var a = Math.min.apply(null, L.map(function (c) { return c.start; })), b = Math.max.apply(null, L.map(cEnd)), tr = [];
  L.forEach(function (c) { if (tr.indexOf(c.tr) < 0) tr.push(c.tr); });
  atl().sel = { a: a, b: b, tr: aTracks().map(function (x) { return x.id; }).filter(function (x) { return tr.indexOf(x) >= 0; }) }; draw();
}
function jumpMark(d) {
  var t = S.t.edit, to = null;
  marks().forEach(function (m) { var x = m.t; if (d > 0 ? x > t + 1e-3 && (to == null || x < to) : x < t - 1e-3 && (to == null || x > to)) to = x; });
  if (to == null) return toast(d > 0 ? '後ろにマーカーがありません' : '前にマーカーがありません');
  setProg(to);
}

/* ---------------- 右クリックメニュー（レーン） ---------------- */
/** レーンの右クリック：選択範囲の上・クリップの上・何もないところで項目を変える */
export function laneMenu(x, y, t, tid, cid) {
  var s = sel(), it = function (l, a, id) { return [l, a, id ? keyOf(id) : '']; }, L = [];
  if (s && t >= s.a && t <= s.b && s.tr.indexOf(tid) >= 0) {
    L.push({ h: '選択範囲' }, it('範囲を再生', 'atlPlaySel', 'aPlaySel'), '-',
      it('切り取り', 'atlCut', 'aCut'), it('コピー', 'atlCopy', 'aCopy'), it('貼り付け', 'atlPaste', 'aPaste'), '-',
      it('削除（すき間を残す）', 'atlDel', 'aDel'), it('削除して詰める', 'atlRdel', 'aRdel'), it('無音化', 'atlSil', 'aSil'), it('範囲の端で分割', 'atlSplit', 'aSplit'), it('範囲だけ残す', 'atlKeep', 'aKeep'), '-',
      it('フェードイン', 'atlFin', 'aFin'), it('フェードアウト', 'atlFout', 'aFout'), it('ノーマライズ', 'atlNorm', 'aNorm'), it('音量…', 'atlGain', 'aGain'), it('逆再生', 'atlRev', 'aRev'), '-',
      ['選択を解除', 'atlDesel', 'Esc']);
    return openCx(x, y, L);
  }
  var c = cid && C(cid);
  if (c) {
    if (S.sel.indexOf(c.id) < 0) { S.sel = [c.id]; draw(); }
    var on = function (a) { return 'atlOnClip@' + a + '|' + c.id; };
    L.push({ h: h(c.nt ? midName(c) : (M(c.m) || {}).n || 'クリップ') }, it('クリップの範囲を選ぶ', 'atlSelClip@' + c.id, 'aSelClip'), it('再生ヘッドで分割', 'atlSplitHead', 'aSplitHead'), '-',
      it('切り取り', on('cut2'), 'aCut'), it('コピー', on('copy'), 'aCopy'), it('削除（すき間を残す）', on('delSel'), 'aDel'), it('削除して詰める', on('rdel'), 'aRdel'), '-');
    L = L.concat(shgItems(M(c.m), c.id)); if (c.nt) L = L.concat(midMenu(c)); else L.push(['ノーマライズ', on('weNorm')], ['逆再生', on('weRev'), '', !!c.rev]);
    if (c.sil && c.sil.length) L.push(['無音化を解除', on('weUnsil')]);
    if (c.env && c.env.length) L.push(['エンベロープを削除', on('weEnvClr')]);
    var cm = M(c.m);
    if (cm && cm.k === 'テイク') {
      L.push('-', ['新規テイクを録音', 'atlRetake@' + c.id]);
      var tg = takeGroup(cm);
      if (tg.length > 1) L.push({ h: 'テイクを切り替え' }); if (tg.length > 1) tg.forEach(function (m) { L.push([m.n, 'atlTakeSw@' + c.id + '|' + m.id, '', m.id === cm.id]); });
    }
    return openCx(x, y, L);
  }
  L.push(['ここに再生ヘッドを移動', 'atlHere@' + t.toFixed(3)]);
  if (T(tid) && T(tid).inst && !T(tid).lock) L.push(['MIDI クリップを追加', 'mdNew@' + tid + '|' + t.toFixed(3)]);
  if (S.clipboard) L.push(it('貼り付け', 'atlPaste', 'aPaste'));
  L.push(it('全体を選ぶ', 'atlSelAll', 'aSelAll'), ['マーカーを追加', 'atlMkAdd@' + t.toFixed(3), keyOf('aMark')], it('再生ヘッドで分割', 'atlSplitHead', 'aSplitHead'), '-', shgPicItem);
  openCx(x, y, L);
}

export function initOps() { document.addEventListener('keydown', onKey, true); }
