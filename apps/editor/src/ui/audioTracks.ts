// @ts-nocheck
/* オーディオページ：トラック・バスの追加・名前の変更・並び替え・削除
   並び替えは、ヘッダーの名前を上下にドラッグするか、右クリックのメニューの「上へ移動」「下へ移動」 */
import { P, T } from './project';
import { S } from './state';
import { changed, mark } from './store';
import { draw } from './render';
import { ACT } from './actions';
import { openCx, toast } from './menus';
import { addTrack, delTrack } from './editOps';
import { btn, h } from './util';

function buses() { return P.buses || []; }
function busById(id) { return buses().filter(function (b) { return b.id === id; })[0] || null; }
function aList() { return P.tracks.filter(function (t) { return t.kind === 'a'; }); }
/** 行の種類：音声トラック 'a'／バス 'b'（マスターは並び替え・削除しない） */
function kindOf(id) { return busById(id) ? 'b' : T(id) && T(id).kind === 'a' ? 'a' : null; }
function objOf(id) { return kindOf(id) === 'b' ? busById(id) : T(id); }

function addAudioTrack() { mark(); var t = addTrack('a'); S.mxSel = t.id; S.fxSel = null; S.audRt = 'tr'; changed(); toast(t.id + ' を追加しました'); }
function addBus() { ACT.busAdd(); var b = buses()[buses().length - 1]; if (b) toast(b.id + ' を追加しました'); }

/** 並び替え：同じ種類の中で、id を n 番目（0 から）へ動かす */
function moveTo(id, n) {
  var k = kindOf(id); if (!k) return;
  if (k === 'b') {
    var L = buses().slice(), i = L.findIndex(function (b) { return b.id === id; }); n = Math.max(0, Math.min(L.length - 1, n)); if (i < 0 || i === n) return;
    mark(); var x = L.splice(i, 1)[0]; L.splice(n, 0, x); P.buses = L; changed(); return;
  }
  /* 音声トラック：P.tracks の中の音声トラックの位置だけを入れ替える（映像トラックの並びは変えない） */
  var A = aList(), j = A.indexOf(T(id)); n = Math.max(0, Math.min(A.length - 1, n)); if (j < 0 || j === n) return;
  mark(); var slots = P.tracks.map(function (t, q) { return t.kind === 'a' ? q : -1; }).filter(function (q) { return q >= 0; });
  var t = A.splice(j, 1)[0]; A.splice(n, 0, t); slots.forEach(function (q, m) { P.tracks[q] = A[m]; }); changed();
}
function move(id, d) {
  var k = kindOf(id); if (!k) return;
  var L = k === 'b' ? buses() : aList(), i = L.indexOf(objOf(id)); if (i + d < 0 || i + d >= L.length) return;
  moveTo(id, i + d);
}
function del(id) {
  var k = kindOf(id); if (!k) return;
  if (k === 'b') { ACT.busDel(id); toast(id + ' を削除しました'); return; }
  var n = P.tracks.length; delTrack(id); if (P.tracks.length < n) { if (S.mxSel === id) S.mxSel = null; toast(id + ' を削除しました'); draw(); }
}
/** 名前を変える窓（#dlg） */
function rename(id) {
  var o = objOf(id); if (!o) return;
  var d = document.getElementById('dlg');
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT"><h2 id="dlgT">' + h(id) + ' の名前</h2>' +
    '<input class="inp" data-in="atRenName" value="' + h(o.name || '') + '" aria-label="名前" style="width:100%;margin:8px 0 14px">' +
    '<div class="row" style="gap:8px;justify-content:flex-end">' + btn('キャンセル', 'dlgNo', '', 'sec') + btn('変更', 'atRenGo', id, 'pri') + '</div></div>';
  d.hidden = false; var el = d.querySelector('input'); el.focus(); el.select();
  el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ACT.atRenGo(id); } });
}
function renameGo(id) {
  var o = objOf(id), el = document.querySelector('[data-in="atRenName"]'), d = document.getElementById('dlg');
  if (d) d.hidden = true; if (!o || !el) return;
  var v = el.value.trim(); if (v === (o.name || '')) return;
  mark(); if (v) o.name = v; else delete o.name; changed();
}

/** ヘッダーの右クリック */
function menu(x, y, id) {
  var k = kindOf(id), L = k === 'b' ? buses() : aList(), i = L.indexOf(objOf(id));
  var items = [['音声トラックを追加', 'atAddTrack'], ['MIDI トラックを追加', 'atAddMidi'], ['MIDI ファイルを読み込み…', 'mdImport'], ['バスを追加', 'atAddBus']];
  if (k) items.push('-', ['名前を変更…', 'atRen@' + id], ['上へ移動', 'atUp@' + id, '', false, i <= 0], ['下へ移動', 'atDn@' + id, '', false, i >= L.length - 1], '-', [id + ' を削除', 'atDel@' + id]);
  openCx(x, y, items);
}
function onCx(e) {
  if (S.page !== 'audio' || !e.target.closest) return;
  var hd = e.target.closest('.atl-hd'); if (!hd || hd.classList.contains('atl-c0')) { if (!e.target.closest('.atl-add')) return; }
  var row = e.target.closest('[data-atlrow],[data-atlbusrow]'), id = row ? row.dataset.atlrow || row.dataset.atlbusrow : null;
  e.preventDefault(); e.stopPropagation();
  menu(e.clientX, e.clientY, id === 'master' ? null : id);
}

/* ---- ドラッグで並び替え：ヘッダーの名前をつかんで上下に動かす ---- */
var DR = null;
function rowsOf(k) { return [].slice.call(document.querySelectorAll(k === 'b' ? '[data-atlbusrow]' : '[data-atlrow]')).filter(function (r) { return r.dataset.atlbusrow !== 'master'; }); }
function onDown(e) {
  if (S.page !== 'audio' || e.button !== 0 || !e.target.closest) return;
  var nm = e.target.closest('.atl-nm'), row = nm && nm.closest('[data-atlrow],[data-atlbusrow]'); if (!row) return;
  var id = row.dataset.atlrow || row.dataset.atlbusrow, k = kindOf(id); if (!k) return;
  DR = { id: id, k: k, y0: e.clientY, on: false, n: -1, line: null };
}
function onMove(e) {
  if (!DR) return;
  if (!DR.on) { if (Math.abs(e.clientY - DR.y0) < (e.pointerType === 'touch' ? 12 : 5)) return; DR.on = true; document.body.classList.add('atl-drag'); }
  var R = rowsOf(DR.k); if (!R.length) return;
  var n = R.length, y = e.clientY;
  for (var i = 0; i < R.length; i++) { var r = R[i].getBoundingClientRect(); if (y < r.top + r.height / 2) { n = i; break; } }
  DR.n = n;
  var ref = n < R.length ? R[n].getBoundingClientRect() : R[R.length - 1].getBoundingClientRect(), top = n < R.length ? ref.top : ref.bottom;
  if (!DR.line) { DR.line = document.createElement('div'); DR.line.className = 'atl-dropln'; document.body.appendChild(DR.line); }
  DR.line.style.top = (top - 2) + 'px'; DR.line.style.left = ref.left + 'px'; DR.line.style.width = ref.width + 'px';
}
function onUp() {
  if (!DR) return; var d = DR; DR = null;
  if (d.line) d.line.remove(); document.body.classList.remove('atl-drag');
  if (!d.on || d.n < 0) return;
  /* 離したあとのクリック（トラックを選ぶ）は止める */
  var stop = function (ev) { ev.stopPropagation(); ev.preventDefault(); }; document.addEventListener('click', stop, true); setTimeout(function () { document.removeEventListener('click', stop, true); }, 0);
  var L = d.k === 'b' ? buses() : aList(), i = L.indexOf(objOf(d.id)), n = d.n > i ? d.n - 1 : d.n;
  moveTo(d.id, n);
}

export function atActs() {
  return {
    atAddTrack: addAudioTrack, atAddBus: addBus,
    atRen: function (v) { rename(v); }, atRenGo: function (v) { renameGo(v); },
    atUp: function (v) { move(v, -1); }, atDn: function (v) { move(v, 1); },
    atDel: function (v) { del(v); },
  };
}
/** トラックの一覧の下の「＋ 音声」「＋ MIDI」「＋ バス」 */
export function addRow() {
  return '<div class="atl-add"><button class="b s"' + ' data-a="atAddTrack" title="音声トラックを追加">＋ 音声</button><button class="b s" data-a="atAddMidi" title="MIDI トラックを追加">＋ MIDI</button><button class="b s" data-a="atAddBus" title="バスを追加">＋ バス</button></div>';
}
export function initTracks() {
  document.addEventListener('contextmenu', onCx, true);
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
}
