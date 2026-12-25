// @ts-nocheck
/* MIDI トラック・クリップの操作と表示（docs/plugin-plan.md の「MIDI」M1）。データは core/midi.ts、再生は midiPlay.ts、ピアノロールは pianoRoll.ts */
import { C, P, T, cEnd, cLen, uid } from './project';
import { S } from './state';
import { E, audioInit, sync } from './engine';
import { HIST, changed, mark } from './store';
import { A, btn, h } from './util';
import { ACT } from './actions';
import { HOST } from './desktop';
import { closeMenu, toast } from './menus';
import { addTrack } from './editOps';
import { makeGroup } from './trackGroup';
import { nextStart } from './pointer';
import { atl } from './audioTl';
import { importFiles } from './importWeb';
import { go } from './render';
import { midiTap, renderClip } from './midiPlay';
import { openRoll } from './pianoRoll';
import { initMidiIn, miName } from './midiIn';
import { PLG, PLST, insFx, plugChoices, plugRefresh } from './mixer';
import { plugKey } from './prefsDev';
import { newFx } from '../core/fx';
import { barSec, cleanNote, meterOf, parseMid, setTempo, writeMid } from '../core/midi';
import { INSTS, instOf, isDrum } from '../core/synth';

/** MIDI クリップの名前 */
export function midName(c) { return c.label || 'MIDI'; }
export var meter = function () { return meterOf(P); };
export function hasMidi() { return P.clips.some(function (c) { return c.nt; }) || P.tracks.some(function (t) { return t.inst; }); }

/* ---- 表示：ノートの帯 ---- */
/** ノートの高さの範囲（少なくとも 1 オクターブ） */
function span(L) { var lo = 127, hi = 0; L.forEach(function (n) { if (n.p < lo) lo = n.p; if (n.p > hi) hi = n.p; }); if (lo > hi) { lo = 54; hi = 66; } var pad = Math.max(1, Math.ceil((12 - (hi - lo)) / 2)); return [lo - pad, hi + pad]; }
/** canvas に描く（オーディオページ）。xOf：クリップの頭からの秒 → px */
export function paintNotes(g, c, x0, x1, top, hh, xf, col) {
  var r = span(c.nt), k = hh / (r[1] - r[0] + 1), bh = Math.max(1.5, k - (k > 4 ? 1 : 0));
  g.fillStyle = col;
  c.nt.forEach(function (n) {
    var a = Math.max(x0, xf(n.t - c.in)), b = Math.min(x1, xf(n.t + n.d - c.in)); if (b <= a) return;
    g.globalAlpha = 0.45 + n.v / 127 * 0.55; g.fillRect(a, top + (r[1] - n.p) * k, Math.max(1, b - a - (b - a > 3 ? 0.6 : 0)), bh);
  });
  g.globalAlpha = 1;
}
/** SVG（編集ページなどのタイムライン） */
export function notesSvg(c, w, hh) {
  var L = cLen(c), r = span(c.nt), k = 100 / (r[1] - r[0] + 1), d = '', n = 0;
  c.nt.forEach(function (q) { var a = Math.max(0, q.t - c.in), b = Math.min(L, q.t + q.d - c.in); if (b <= a || ++n > 4000) return; d += 'M' + (a / L * 1000).toFixed(1) + ' ' + ((r[1] - q.p + 0.5) * k).toFixed(1) + 'H' + Math.max(b / L * 1000 - 0.4, a / L * 1000 + 0.6).toFixed(1); });
  return '<svg class="mnt" width="100%" height="100%" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" stroke-width="' + Math.max(1.5, Math.min(5, (hh - 16) / 100 * k * 0.8)).toFixed(1) + '" vector-effect="non-scaling-stroke"/></svg>';
}

/* ---- トラックとクリップを足す ---- */
function newTrack(k, name) { var t = addTrack('a'); t.inst = { k: k || 'piano' }; if (name) t.name = name; return t; }
function addMidiTrack() { mark(); var t = newTrack('piano'); S.mxSel = t.id; S.fxSel = null; S.audRt = 'tr'; changed(); toast(t.id + ' を追加しました'); }
/** 空の MIDI クリップを置く（t を小節の頭にそろえ、1〜4 小節） */
export function addMidiClip(tid, t) {
  var tr = T(tid); if (!tr || tr.lock) return null;
  var bar = barSec(meter()), s = Math.floor(t / bar + 1e-6) * bar, on = P.clips.filter(function (c) { return c.tr === tid; });
  on.forEach(function (c) { if (c.start < t + 1e-6 && cEnd(c) > s) s = Math.max(s, cEnd(c)); });
  var nx = on.reduce(function (a, c) { return c.start > s - 1e-6 ? Math.min(a, c.start) : a; }, 1e9), len = Math.min(bar * 4, nx - s);
  if (on.some(function (c) { return c.start <= t && cEnd(c) > t; }) || len < 0.1) { toast('ここにはクリップがあります'); return null; }
  mark(); if (!tr.inst) tr.inst = { k: 'piano' };
  var c = { id: uid('c'), tr: tid, type: 'media', start: Math.round(s * 1e5) / 1e5, in: 0, out: Math.round(len * 1e5) / 1e5, nt: [], label: 'MIDI' };
  P.clips.push(c); S.sel = [c.id]; S.mxSel = tid; changed(); return c;
}

/* ---- .mid の読み込み ---- */
var AT = null;
/** ドロップした場所（秒）に置く。読み込みの前に呼ぶ */
export function midiAt(t) { AT = t; setTimeout(function () { AT = null; }, 1500); }
var isMid = function (n) { return /\.(mid|midi|kar)$/i.test(n || ''); };
function place(f, name, at) {
  var bar, had = P.mt || P.clips.some(function (c) { return c.nt; }), k = 1, made = [], ids = [];
  mark();
  if (!had) P.mt = f.meter; else k = f.meter.bpm / meter().bpm;
  bar = barSec(meter()); var s = Math.max(0, at);
  f.tracks.forEach(function (x, i) {
    var nm = x.name || (f.tracks.length > 1 ? instOf(x.inst).n : name), t = newTrack(x.inst.k, nm), end = 0;
    var L = x.notes.map(function (n) { var q = cleanNote({ p: n.p, v: n.v, t: n.t * k, d: n.d * k }); end = Math.max(end, q.t + q.d); return q; });
    var c = { id: uid('c'), tr: t.id, type: 'media', start: s, in: 0, out: Math.round(Math.ceil(end / bar - 1e-3) * bar * 1e5) / 1e5, nt: L, label: nm };
    P.clips.push(c); made.push(c.id); ids.push(t.id);
  });
  if (ids.length > 2) makeGroup(ids, name, false);
  S.sel = made; S.mxSel = ids[0]; changed();
  toast('「' + name + '」を読み込みました（' + ids.length + ' トラック）');
}
function load(bufs) {
  var at = AT != null ? AT : S.t.edit; AT = null;
  bufs.forEach(function (x) { x[1].then(function (b) { place(parseMid(b), x[0].split(/[\\/]/).pop().replace(/\.[^.]+$/, ''), at); }).catch(function (e) { toast('「' + x[0].split(/[\\/]/).pop() + '」を読み込めませんでした：' + (e && e.message || e)); }); });
  if (['audio', 'edit', 'cut', 'fx'].indexOf(S.page) < 0) go('audio');
}
/** ブラウザ版の読み込み（importWeb.ts）：.mid を受け持ち、残りを返す */
export function midFiles(files) { var L = files.filter(function (f) { return isMid(f.name); }); if (!L.length) return files; load(L.map(function (f) { return [f.name, f.arrayBuffer()]; })); return files.filter(function (f) { return !isMid(f.name); }); }
/** デスクトップ版の読み込み（desktop.ts） */
export function midPaths(paths) {
  var L = paths.filter(isMid); if (!L.length || !HOST) return paths;
  load(L.map(function (p) { return [p, fetch(HOST.media.url(p)).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); })]; })); return paths.filter(function (p) { return !isMid(p); });
}
function pick() {
  if (HOST) return HOST.media.pick(true).then(function (L) { if (L && L.length && midPaths(L).length) toast('MIDI ファイル（.mid）を選んでください'); }).catch(function (e) { toast(String(e)); });
  var i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.mid,.midi,.kar,audio/midi'; i.onchange = function () { if (i.files && i.files.length && midFiles([].slice.call(i.files)).length) toast('MIDI ファイル（.mid）を選んでください'); }; i.click();
}

/* ---- 書き出す・音声に変換 ---- */
function midClips(id) { var L = id ? [C(id)] : S.sel.map(C); return L.filter(function (c) { return c && c.nt; }); }
function saveMid(id) {
  var L = midClips(id); if (!L.length) return toast('MIDI クリップを選んでください');
  var t0 = Math.min.apply(null, L.map(function (c) { return c.start; })), by = {};
  L.forEach(function (c) { var o = by[c.tr] = by[c.tr] || []; c.nt.forEach(function (n) { if (n.t + n.d > c.in && n.t < c.out) o.push({ p: n.p, v: n.v, t: Math.max(n.t, c.in) - c.in + c.start - t0, d: Math.min(n.t + n.d, c.out) - Math.max(n.t, c.in) }); }); });
  var b = writeMid(meter(), Object.keys(by).map(function (k) { return { name: (T(k) || {}).name || k, drum: isDrum(T(k).inst), notes: by[k] }; })), bl = new Blob([b], { type: 'audio/midi' }), fn = midName(L[0]).replace(/[\\/:*?"<>|]/g, '_'), a = document.createElement('a');
  if (HOST) return HOST.saveFile(fn, 'mid', bl).then(function (ok) { if (ok) toast('保存しました'); }).catch(function (e) { toast('保存できませんでした：' + e); });
  a.href = URL.createObjectURL(bl); a.download = fn + '.mid'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
}
/** 16 ビットの WAV */
export function wav16(ch, sr) {
  var n = ch[0].length, b = new DataView(new ArrayBuffer(44 + n * 4)), s = function (o, x) { for (var i = 0; i < x.length; i++) b.setUint8(o + i, x.charCodeAt(i)); };
  s(0, 'RIFF'); b.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, sr, true); b.setUint32(28, sr * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 4, true);
  for (var i = 0; i < n; i++) for (var k = 0; k < 2; k++) b.setInt16(44 + i * 4 + k * 2, Math.max(-32768, Math.min(32767, Math.round(ch[k][i] * 32767))), true);
  return b.buffer;
}
var BUSY = false;
function toAudio(id) {
  var c = midClips(id)[0]; if (!c) return toast('MIDI クリップを選んでください'); if (BUSY) return;
  BUSY = true; toast('音声に変換しています'); var sr = 48000, p = P, cid = c.id, nt = c.nt, nm = midName(c) + '.wav';
  renderClip(c, sr, true).then(function (ch) {
    BUSY = false; if (P !== p) return;
    var put = function (m) {
      (function wait() {
        if (P !== p || P.media.indexOf(m) < 0) return; if (m.loading) { setTimeout(wait, 100); return; }
        var x = C(cid); if (!x || x.nt !== nt) return toast('変換している間にクリップが変わったため、音声の素材だけを追加しました');
        mark(); var len = Math.min(m.d, Math.max(cLen(x), m.d), nextStart(x) - x.start); if (x.env) x.env = x.env.map(function (k) { return { t: k.t - x.in, v: k.v }; }); if (x.sil) x.sil = x.sil.map(function (r) { return [r[0] - x.in, r[1] - x.in]; });
        delete x.nt; delete x.label; x.m = m.id; x.in = 0; x.out = len; changed(); sync(S.t.edit, E.playing); toast('音声に変換しました');
      })();
    };
    var f = new File([wav16(ch, sr)], nm, { type: 'audio/wav' });
    importFiles([f], null, function (L) { if (L[0]) put(L[0]); });
  }, function (e) { BUSY = false; toast('音声に変換できませんでした：' + (e && e.message || e)); });
}

/* ---- テンポと拍子 ---- */
var SIGS = ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '9/8', '12/8'], TAP = [];
function tempoDlg() {
  closeMenu(); var m = meter(), d = document.getElementById('dlg'), sg = m.n + '/' + m.d, L = SIGS.indexOf(sg) < 0 ? SIGS.concat([sg]) : SIGS;
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT"><h2 id="dlgT">テンポと拍子</h2>' +
    '<div class="fg"><span>テンポ（BPM）</span><input class="inp" type="number" min="20" max="400" step="0.01" data-in="mdBpm" value="' + m.bpm + '" aria-label="テンポ（BPM）" style="width:110px"><span></span><div>' + btn('タップ', 'mdTap', '', 's') + '</div></div>' +
    '<div class="fg"><span>拍子</span><select class="inp" data-in="mdSig" aria-label="拍子">' + L.map(function (x) { return '<option' + (x === sg ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
    '<p class="mu" style="margin:10px 0 14px">MIDI クリップの位置と長さは、新しいテンポの拍に合わせて変わります。音声と映像のクリップは変わりません。</p>' +
    '<div class="row" style="gap:8px;justify-content:flex-end">' + btn('キャンセル', 'dlgNo', '', 'sec') + btn('変更', 'mdTempoGo', '', 'pri') + '</div></div>';
  d.hidden = false; TAP = []; var el = d.querySelector('input'); el.focus(); el.select(); el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ACT.mdTempoGo(); } });
}
function tempoGo() {
  var d = document.getElementById('dlg'), b = +d.querySelector('[data-in="mdBpm"]').value, g = d.querySelector('[data-in="mdSig"]').value.split('/'), m = meter(); d.hidden = true;
  if (!(b >= 20 && b <= 400)) return toast('テンポは 20〜400 で入力してください');
  var q = { bpm: Math.round(b * 100) / 100, n: +g[0], d: +g[1] }; if (q.bpm === m.bpm && q.n === m.n && q.d === m.d) return;
  mark(); setTempo(P, q); changed(); sync(S.t.edit, E.playing);
}
function tap() {
  var t = performance.now(); if (TAP.length && t - TAP[TAP.length - 1] > 2000) TAP = []; TAP.push(t); if (TAP.length > 8) TAP.shift(); if (TAP.length < 3) return;
  var el = document.querySelector('[data-in="mdBpm"]'); if (el) el.value = Math.max(20, Math.min(400, Math.round(60000 * (TAP.length - 1) / (t - TAP[0]))));
}
/** 道具の帯のテンポ（MIDI を使っているときだけ） */
export function tempoBtn() { if (!hasMidi() && !P.mt) return ''; var m = meter(); return '<button class="b s" title="テンポと拍子"' + A('mdTempo') + '>' + m.bpm + ' BPM　' + m.n + '/' + m.d + '</button>'; }

/* ---- 右のパネル ---- */
function row(l, b) { return '<div class="mxf"><span>' + l + '</span>' + b + '</div>'; }
function numIn(k, id, v, lo, hi, st, label) { return '<input class="inp mxnum" type="number" data-in="' + k + '" data-id="' + h(id) + '" value="' + v + '" min="' + lo + '" max="' + hi + '" step="' + st + '" aria-label="' + label + '">'; }
/** 音源の名前（ミキサー） */
export function instName(tr) { var f = insFx(tr); return f && HOST ? f.n || 'プラグイン' : instOf(tr.inst).n; }
/** 音源の選択（楽器のプラグインがあるときだけ）と、プラグインが鳴らないときの説明 */
function srcRows(tr, f) {
  var L = plugChoices(true), key = f ? plugKey({ path: f.path, id: f.pid }) : '', o = '';
  if (HOST && (L.length || f)) {
    var opt = L.map(function (p) { return [plugKey(p), p.n + (p.v ? '（' + p.v + '）' : '')]; }); if (f && !opt.some(function (x) { return x[0] === key; })) opt.push([key, f.n || 'プラグイン']);
    o = row('音源', '<select class="inp" data-in="mdSrc" data-id="' + h(tr.id) + '" aria-label="音源"><option value="">内蔵音源</option>' + opt.map(function (x) { return '<option value="' + h(x[0]) + '"' + (x[0] === key ? ' selected' : '') + ' data-noi18n>' + h(x[1]) + '</option>'; }).join('') + '</select>');
  }
  if (!f) return [o, true];
  var bad = !HOST || f.off || PLST.blocked.indexOf(f.path) >= 0 || !!PLST.failed[f.path + '#' + f.pid];
  if (HOST) { var gon = !!PLG.open[tr.id + '/' + f.id]; o += '<div class="row clpb" style="flex-wrap:wrap">' + (bad ? '' : btn(gon ? 'プラグインの画面を閉じる' : 'プラグインの画面を開く', 'plugGui', tr.id + '|' + f.id, 's' + (gon ? ' on' : ''))) + btn('プラグインの設定', 'fxSel', tr.id + '|' + f.id, 's') + '</div>'; }
  if (bad) o += '<div class="mxnote t-wn">' + (!HOST ? 'ブラウザ版では、「' + h(f.n || 'プラグイン') + '」の代わりに内蔵音源で鳴ります' : f.off ? 'バイパス中のため、内蔵音源で鳴ります' : '「' + h(f.n || 'プラグイン') + '」を開けないため、内蔵音源で鳴ります') + '</div>';
  return [o, bad];
}
export function instSection(tr) {
  if (!tr || !tr.inst) return ''; var i = tr.inst, I = instOf(i), dr = !!I.drum, q = srcRows(tr, insFx(tr));
  return '<div class="mxh2">音源</div>' + q[0] + (q[1] ? row('音色', '<select class="inp" data-in="mdInst" data-id="' + h(tr.id) + '" aria-label="音色">' + Object.keys(INSTS).map(function (k) { return '<option value="' + k + '"' + (INSTS[k] === I ? ' selected' : '') + '>' + INSTS[k].n + '</option>'; }).join('') + '</select>') +
    (dr ? '' : row('オクターブ', numIn('mdOct', tr.id, i.oct || 0, -3, 3, 1, 'オクターブ')) + row('アタック（秒）', numIn('mdAtk', tr.id, i.a != null ? i.a : I.a, 0, 3, 0.01, 'アタック（秒）')) + row('リリース（秒）', numIn('mdRel', tr.id, i.r != null ? i.r : I.r, 0, 5, 0.05, 'リリース（秒）'))) : '') +
    (HOST ? row('MIDI キーボード', '<span class="mu" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0" title="' + h(miName()) + '">' + h(miName()) + '</span>') : '');
}
/** 音源を選ぶ：'' なら内蔵音源、ほかはプラグイン（plugKey）。プラグインはトラックのエフェクトの先頭に置く */
function setSrc(t, key) {
  var old = insFx(t), p = plugChoices(true).filter(function (x) { return plugKey(x) === key; })[0]; if (key && !p) return;
  mark(); t.fx = (t.fx || []).filter(function (f) { return f !== old; });
  if (p) { var f = newFx('plug', t.fx); f.fmt = String(p.f).toLowerCase(); f.path = p.path; f.pid = p.id; f.n = p.n; if (p.v) f.v = p.v; f.ins = 1; t.fx.unshift(f); }
  if (!t.fx.length) delete t.fx; changed(); if (p) plugRefresh(1500);
}
/** 選んだ MIDI クリップの区切り（オーディオページの右のパネル） */
export function midSection() {
  var c = midClips()[0]; if (!c) return '';
  return '<div class="mxh2 clph"><span>クリップ</span><span class="mu">' + h(midName(c)) + '</span></div>' + row('ノート', '<span class="mu">' + c.nt.length + ' 個</span>') +
    row('音量（dB）', '<input class="inp mxnum" type="number" data-in="mdVol" value="' + (+c.vol || 0).toFixed(1) + '" min="-60" max="15" step="0.1" aria-label="音量（dB）">') + midBtns(c);
}
export function midBtns(c) { return '<div class="row clpb" style="flex-wrap:wrap">' + btn('ピアノロールを開く', 'mdRoll', c.id, 's pri') + btn('音声に変換', 'mdBounce', c.id, 's') + btn('.mid で保存', 'mdSave', c.id, 's') + '</div>'; }
/** クリップの右クリックに足す項目 */
export function midMenu(c) { return [['ピアノロールを開く', 'mdRoll@' + c.id], ['名前を変更…', 'mdRen@' + c.id], ['音声に変換', 'mdBounce@' + c.id], ['.mid で保存…', 'mdSave@' + c.id], ['Shigoro に送る', 'shgMidi']]; }
function rename(id) {
  var c = C(id), d = document.getElementById('dlg'); if (!c) return;
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT"><h2 id="dlgT">クリップの名前</h2><input class="inp" data-in="mdName" value="' + h(midName(c)) + '" aria-label="名前" style="width:100%;margin:8px 0 14px"><div class="row" style="gap:8px;justify-content:flex-end">' + btn('キャンセル', 'dlgNo', '', 'sec') + btn('変更', 'mdRenGo', id, 'pri') + '</div></div>';
  d.hidden = false; var el = d.querySelector('input'); el.focus(); el.select(); el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ACT.mdRenGo(id); } });
}

function onChange(e) {
  var k = e.target.dataset && e.target.dataset.in, v = e.target.value; if (!k || k.slice(0, 2) !== 'md' || k === 'mdBpm' || k === 'mdSig') return;
  if (k === 'mdVol') { var c = midClips()[0], d = parseFloat(v); if (!c || !isFinite(d)) return; mark(); d = Math.round(Math.max(-60, Math.min(15, d)) * 10) / 10; if (d) c.vol = d; else delete c.vol; changed(); sync(S.t.edit, E.playing); return; }
  var t = T(e.target.dataset.id); if (!t || !t.inst) return; if (k === 'mdSrc') return setSrc(t, v); var i = Object.assign({}, t.inst), n = parseFloat(v);
  if (k === 'mdInst') { i = { k: v }; }
  else { if (!isFinite(n)) return; if (k === 'mdOct') { n = Math.max(-3, Math.min(3, Math.round(n))); if (n) i.oct = n; else delete i.oct; } else if (k === 'mdAtk') i.a = Math.max(0, Math.min(3, n)); else if (k === 'mdRel') i.r = Math.max(0, Math.min(5, n)); else return; }
  mark(); t.inst = i; changed(); sync(S.t.edit, E.playing);
  if (!E.playing) { audioInit(); midiTap(t.id, isDrum(i) ? 38 : 60, 100, 0.4); }
}
export function midActs() {
  return {
    atAddMidi: addMidiTrack, mdImport: pick, mdTempo: tempoDlg, mdTempoGo: tempoGo, mdTap: tap,
    mdNew: function (v) { var q = String(v).split('|'), c = addMidiClip(q[0], +q[1]); if (c) openRoll(c.id); },
    /* トラックから開く：再生位置のクリップ → いちばん近いクリップ → なければ、再生位置に作る */
    mdTrk: function (id) {
      var t = S.t.edit, far = function (c) { return Math.max(c.start - t, t - cEnd(c), 0); }, L = P.clips.filter(function (c) { return c.tr === id && c.nt; }).sort(function (a, b) { return far(a) - far(b); });
      if (L[0]) return openRoll(L[0].id); if (T(id) && T(id).lock) return toast('ロックされたトラックは編集できません'); ACT.mdNew(id + '|' + t);
    },
    mdRoll: function (id) { openRoll(id); }, mdBounce: toAudio, mdSave: saveMid, mdRen: rename,
    mdRenGo: function (id) { var c = C(id), el = document.querySelector('[data-in="mdName"]'), d = document.getElementById('dlg'), v = el && el.value.trim(); if (d) d.hidden = true; if (!c || !v || v === midName(c)) return; mark(); c.label = v; changed(); },
  };
}
export function initMidi() {
  initMidiIn();
  document.addEventListener('change', onChange);
  /* MIDI クリップのダブルクリックでピアノロール。空いているところなら、クリップを作って開く。1 回目で描き直すため、時間で見分ける */
  var last = null;
  document.addEventListener('pointerup', function (e) {
    var t = e.target; if (e.button !== 0 || !t.closest || S.page === 'fx' && !t.closest('[data-c]')) return;
    var ce = t.closest('[data-atlc],[data-c]'), id = ce && (ce.dataset.atlc || ce.dataset.c), ln = !ce && t.closest('[data-atlln]'), key = id || ln && 'ln' + ln.dataset.atlln;
    if (!key || t.closest('[data-alane]')) { last = null; return; }
    var q = last; last = { k: key, t: Date.now(), x: e.clientX, y: e.clientY };
    if (!q || q.k !== key || last.t - q.t > 450 || Math.abs(q.x - e.clientX) + Math.abs(q.y - e.clientY) > 8) return; last = null;
    if (id) { var c = C(id); if (c && c.nt) setTimeout(function () { openRoll(id); }, 0); return; }
    var tr = T(ln.dataset.atlln); if (tr && tr.inst && atl().tool === 'sel') setTimeout(function () { ACT.mdNew(tr.id + '|' + S.t.edit); }, 0);
  });
}
