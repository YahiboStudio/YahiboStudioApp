// @ts-nocheck
/* 複数のプリセットをまとめてキューに追加する画面と、短い範囲の試し書き出し */
import { S } from './state';
import { P, progDur } from './project';
import { btn, h, mb, mmss } from './util';
import { HOST } from './desktop';
import { ACT } from './actions';
import { draw } from './render';
import { toast } from './menus';
import { canSave } from './storeLicense';
import { exportDlg } from './fileDialog';
import { cloudList } from './onedrive';
import { X, defFile, isDvd, xStart } from './exporter';
import { presetList, presetSet } from './exportPresets';
import { newJob } from './pages/export';
import { xRange } from './pages/edit';
import { manyName, trialRange, wholeSize } from '../core/exportMany';

export function manyBtns() { return '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:8px 0 2px">' + btn('試し書き出し', 'xTry').replace('<button', '<button title="再生位置から 10 秒だけ書き出して、画質と大きさを確かめます"') + btn('まとめて追加…', 'xMany').replace('<button', '<button title="複数のプリセットを、一度にキューに追加します"') + '</div>'; }
/** 試し書き出しの結果：全体の大きさの目安 */
export function trialText(q) { return q.trial ? '　全体の目安 約 ' + mb(wholeSize(q.size, q.trial[0], q.trial[1])) : ''; }

/* ---------- 試し書き出し ---------- */
function tryOut() {
  if (!canSave() || isDvd()) return;
  if (S.queue.some(function (q) { return q.trial && (q.st === 'run' || q.st === 'pause' || q.st === 'wait'); })) { toast('試し書き出しは、もう始まっています'); return; }
  var all = xRange(), rg = trialRange(all[0], all[1], S.t.edit), j = newJob(rg); if (!j) return;
  S.queue = S.queue.filter(function (q) { return !q.trial; });
  if (!HOST && S.queue.indexOf(j) < 0) S.queue.push(j);
  j.trial = [rg[1] - rg[0], all[1] - all[0]]; j.crTxt = ''; j.n = '試し書き出し' + j.n.match(/\.[a-z0-9]+$/i)[0];
  var go = function () { draw(); if (X && X.run) toast('現在の書き出しが完了したら開始します'); else xStart(j); };
  if (!HOST) return go();
  HOST.export.cloudPath(j.n).then(function (p) { return HOST.export.allow(p); }).then(function (p) { j.out = p; S.queue.push(j); go(); }).catch(function (e) { toast(String(e)); });
}

/* ---------- まとめて追加 ---------- */
var PICK = {};
function manyOpen() {
  var d = document.getElementById('dlg'), L = presetList();
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT" style="width:460px"><h2 id="dlgT">まとめてキューに追加</h2><div style="max-height:50vh;overflow:auto">' +
    L.map(function (p) { return '<label class="ck" style="display:flex;gap:10px;padding:9px 2px;border-bottom:1px solid var(--dv)' + (p[3] ? '' : ';opacity:.5') + '"><input type="checkbox" data-xm="' + p[0] + '"' + (p[3] && PICK[p[1]] ? ' checked' : '') + (p[3] ? '' : ' disabled') + '><span class="grow"><span>' + h(p[1]) + '</span><br><small class="t2">' + h(p[3] ? p[2] : 'この環境では使えません') + '</small></span></label>'; }).join('') +
    '</div><p class="t2" style="margin:12px 0 0">範囲は今の設定（' + h(S.x.range || 'シーケンス全体') + '）を使います。ファイル名の後ろに、プリセットの名前を付けます。</p>' +
    '<div class="row" style="gap:8px;margin-top:16px;justify-content:flex-end">' + btn('キャンセル', 'dlgNo', '', 'sec') + btn('キューに追加', 'xManyGo', '', 'sec') + btn('書き出し', 'xManyGo', 'run', 'pri') + '</div></div>';
  d.hidden = false; var i = d.querySelector('input:not([disabled])'); if (i) i.focus();
}
function manyGo(run) {
  var L = presetList(), ids = [].filter.call(document.querySelectorAll('#dlg [data-xm]'), function (e) { return e.checked; }).map(function (e) { return +e.dataset.xm; });
  if (!ids.length) { toast('プリセットを選択してください'); return; }
  PICK = {}; L.forEach(function (p) { if (ids.indexOf(p[0]) >= 0) PICK[p[1]] = 1; });
  if (HOST && !canSave()) return;
  document.getElementById('dlg').hidden = true;
  /* 書き出しの画面の設定を、プリセットごとに入れ替えて作り、終わったら戻す */
  var keep = S.x, q0 = S.queue.slice(), jobs = [], ok = true;
  try { ids.forEach(function (i) { var x = ok && presetSet(i); if (!x) return; x.range = keep.range; x.crTxt = keep.crTxt; x.file = L.filter(function (p) { return p[0] === i; })[0][1]; S.x = x; var j = newJob(); if (j) jobs.push(j); else ok = false; }); }
  finally { S.x = keep; S.queue = q0; }
  if (!ok || !jobs.length) { draw(); return; }
  /* クレジットの文は同じなので、1 つだけ保存する */
  jobs.forEach(function (j, i) { if (i) j.crTxt = ''; });
  var base = defFile({ file: '地元商店街' }), add = function () {
    S.queue = S.queue.concat(jobs); draw();
    if (!run) toast(jobs.length + ' 件をキューに追加しました'); else if (X && X.run) toast('現在の書き出しが完了したら開始します'); else xStart(jobs[0]);
  };
  var name = function (b, have) { jobs.forEach(function (j) { j.n = manyName(b, j.n, have); have.push(j.n); }); };
  if (!HOST) { name(base, S.queue.map(function (q) { return q.n; })); add(); return; }
  var exts = jobs.map(function (j) { return j.n.match(/\.([a-z0-9]+)$/i)[1]; }).filter(function (e, i, A) { return A.indexOf(e) === i; });
  exportDlg({ title: '保存先を選択（' + jobs.length + ' 件）', name: base, formats: [{ id: 'all', label: 'プリセットごとの形式', ext: exts[0] }], fmt: 'all', onPick: function (d) {
    var b = d.name.replace(/\.[a-z0-9]+$/i, ''), dir = d.k === 'cl' ? '' : d.path.replace(/[^\\/]+$/, '');
    (d.k === 'cl' ? cloudList(d.pv, /./) : (d.mk ? HOST.sys.fsMkdir(d.dir) : Promise.resolve()).then(function () { return HOST.sys.fsList(d.dir, exts); }).then(function (r) { return r.items; })).then(function (I) {
      name(b, (I || []).map(function (x) { return x.name; }).concat(S.queue.filter(function (q) { return q.st !== 'done' && q.st !== 'err'; }).map(function (q) { return q.n; })));
      return jobs.reduce(function (p, j) { return p.then(function () {
        if (d.k !== 'cl') return dir + j.n;
        j.cloud = { pv: d.pv, name: j.n, force: false, where: d.where }; return HOST.export.cloudPath(j.n);
      }).then(function (p2) { return HOST.export.allow(p2); }).then(function (o) { j.out = o; }); }, Promise.resolve());
    }).then(add, function (e) { toast(String(e && e.message || e)); });
  } });
}
export function init() {
  ACT.xTry = tryOut; ACT.xMany = manyOpen; ACT.xManyGo = function (v) { manyGo(v === 'run'); };
}
