// @ts-nocheck
/* DVD への書き込み（デスクトップ版）。ISO を作ってから、選んだドライブに書く。
   作った ISO はアプリのキャッシュに残し、失敗したときのやり直しと「もう 1 枚」に使う（次の書き込み・キューから削除・次の起動で消える） */
import { S } from './state';
import { HOST } from './desktop';
import { draw } from './render';
import { ask, toast } from './menus';
import { X, deskBurn, xStart, xTile } from './exporter';
import { canSave } from './storeLicense';

/* ドライブの一覧（null はまだ調べていない）と、選んだドライブに入っているディスク */
let DR = null, LOAD = false, MD = { id: null, m: null, err: '', busy: false };
/* 書き込むたびに増える番号。「消してよい」の返事は、返事のあとで最初に書く 1 枚だけに使う */
let SEQ = 0;

/** ドライブの一覧を調べる（はじめて DVD を選んだときと、「再確認」） */
export function burnLoad(force) {
  if (!HOST || (DR && !force)) return;
  if (!DR) DR = [];
  LOAD = true;
  HOST.burn.drives().then(function (l) { DR = l || []; MD.id = null; }).catch(function (e) { DR = []; toast(String(e)); }).then(function () { LOAD = false; draw(); });
}
function label(d) { var i = DR.indexOf(d), same = DR.slice(0, i).filter(function (x) { return x.name === d.name; }).length; return (d.name || 'DVD ドライブ') + (same ? '（' + (same + 1) + '）' : ''); }
/** ドライブの選択肢 */
export function burnTargets() { return (DR || []).map(label); }
/** 書き込むドライブ。出力形式が「DVD に書き込み」でなければ null。まだ選んでいなければ 1 台目 */
export function burnDrive() {
  if (xTile() !== 'dvd') return null;
  return (DR || []).filter(function (d) { return label(d) === (S.x && S.x.dst); })[0] || (DR || [])[0] || null;
}
export function burnTarget() { var d = burnDrive(); return d ? label(d) : ''; }

function peek(d) {
  if (MD.busy || MD.id === d.id || (X && X.run)) return;
  MD = { id: d.id, m: null, err: '', busy: true };
  HOST.burn.media(d.id).then(function (m) { MD.m = m; }).catch(function (e) { MD.err = String(e); }).then(function () { MD.busy = false; draw(); });
}
/** 書き出し前のチェックの「ディスク」 */
export function burnCheck() {
  if (xTile() !== 'dvd') return null;
  var d = burnDrive();
  if (!d) return LOAD ? ['ok', 'ディスク', '確認しています…'] : ['er', 'ディスク', 'DVD に書き込めるドライブが見つかりません', '再確認', 'burnRe'];
  peek(d);
  var m = MD.id === d.id ? MD.m : null, re = ['再確認', 'burnRe'];
  if (MD.err) return ['er', 'ディスク', MD.err].concat(re);
  if (!m) return ['ok', 'ディスク', X && X.run ? '書き出しのあとに確認します' : '確認しています…'];
  if (m.state === 'none') return ['wn', 'ディスク', 'ディスクが入っていません。何も書き込まれていない DVD を入れてください'].concat(re);
  if (m.state === 'used') return ['er', 'ディスク', (m.kind ? m.kind + '　' : '') + '書き込めないディスクです。何も書き込まれていない DVD を入れてください'].concat(re);
  if (m.state === 'rewritable') return ['wn', 'ディスク', m.kind + '　データが書き込まれています。書き込むと、今のデータは消去されます'].concat(re);
  return ['ok', 'ディスク', (m.kind ? m.kind + '　' : '') + '書き込めます'].concat(re);
}
export function burnRe() { MD = { id: null, m: null, err: '', busy: false }; burnLoad(true); }

/** ディスクを確かめ、必要なら消してよいか聞いてから fn を呼ぶ */
function ready(drive, j, fn) {
  HOST.burn.media(drive).then(function (m) {
    MD = { id: drive, m: m, err: '', busy: false }; draw();
    if (m.state === 'none') return toast('ディスクが入っていません');
    if (m.state === 'used') return toast('書き込めないディスクです。何も書き込まれていない DVD を入れてください');
    if (m.state !== 'rewritable') return fn();
    ask('ディスクのデータを消去しますか', '入っている ' + (m.kind || 'ディスク') + ' のデータをすべて消去してから書き込みます。消去したデータは元に戻せません。', '消去して書き込む', function () { j.erase = SEQ; fn(); });
  }).catch(function (e) { toast(String(e)); });
}

/** 書き出して、そのままディスクに書く */
export function burnEnqueue(j, run) {
  if (!canSave()) return;
  ready(j.burn, j, function () {
    /* 前に書き終えたものの ISO は、もう使わない */
    S.queue.forEach(function (q) { if (q.burn && q.st === 'done' && q.iso) { q.iso = false; HOST.burn.clear(q.id).catch(function () { }); } });
    HOST.burn.temp(j.id).then(function (p) {
      j.out = p; S.queue.push(j); draw();
      if (!run) return toast('キューに追加しました');
      if (X && X.run) toast('現在の書き出しが完了したら開始します'); else xStart(j);
    }).catch(function (e) { toast(String(e)); });
  });
}
/** できている ISO をディスクに書く（もう 1 枚・やり直し・保存した ISO） */
export function burnJob(id) {
  var j = S.queue.filter(function (q) { return q.id === id; })[0], d = burnDrive() || (DR || [])[0], drive = j && (j.burn || (d && d.id));
  if (!j || !drive) return toast('DVD に書き込めるドライブが見つかりません');
  if (X && X.run) return toast('書き出しの途中です。終わってからもう一度押してください');
  ready(drive, j, function () { if (X && X.run) return toast('書き出しの途中です。終わってからもう一度押してください'); burnGo(j, drive); });
}
export function burnGo(j, drive) {
  var erase = j.erase === SEQ; SEQ++; j.erase = null;
  deskBurn(j, drive || j.burn, erase);
}
/** 書き込みが終わった・失敗したあと：入っているディスクを調べ直す */
export function burnEnd() { MD = { id: null, m: null, err: '', busy: false }; }

/** キューの行に出す、書き込みのボタン（[文字, 操作]。なければ null） */
export function burnBtn(q) {
  if (!HOST || !q.set || !q.set.dvd || q.cloud || !q.iso) return null;
  if (!q.burn && !(DR || []).length) return null;
  return q.st === 'done' ? [q.burn || q.burned ? 'もう 1 枚書き込む' : 'ディスクに書き込む', 'burnJob'] : q.st === 'err' ? ['ディスクに書き込む', 'burnJob'] : null;
}
/** 進み具合の文字 */
export function stepText(j) { return j.step === 'nest' ? 'シーケンスを準備しています…　' + Math.round(j.p) + '%' : j.step === 'erase' ? 'ディスクを消去しています…' : j.step === 'close' ? 'ディスクを仕上げています…' : j.step === 'write' ? 'ディスクに書き込んでいます　' + Math.round(j.p) + '%' : ''; }
/** キューから削除：書き込み用の ISO も消す */
export function burnDrop(id) { if (HOST && S.queue.some(function (q) { return q.id === id && q.burn; })) HOST.burn.clear(id).catch(function () { }); }
export function init() { if (HOST && HOST.burn) HOST.burn.clear().catch(function () { }); }
