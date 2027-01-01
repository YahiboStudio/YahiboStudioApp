// @ts-nocheck
/* ================================================================
   クラウドの整理：保存したプロジェクトの素材（「Yahibo Media/.projects」）のうち、どのプロジェクトでも使っていないものを一覧にして、選んだものをごみ箱に移す
   - 調べるもの：自分の OneDrive・Google ドライブのプロジェクトと、この端末のプロジェクト。1 つでも読めなければ、削除できない（core/cloudUnused.ts）
   - 自動では消さない。選んで、確かめてから、ごみ箱に移す（クラウドのごみ箱から戻せる）
   - チームの保存先と、自分で追加した素材（「Yahibo Media」の見えるフォルダー）は対象にしない
   ================================================================ */
import { ACT } from './actions';
import { P } from './project';
import { btn, h } from './util';
import { close, dlg } from './mediaLink';
import { toast } from './menus';
import { clOk } from './onedrive';
import { cloudDelete, cloudName, cloudProjectsAll, projMediaList } from '../media/cloud';
import { localContents, readCloud } from '../media/projStore';
import { addRefs, newRefs, unusedCopies } from '../core/cloudUnused';
import { sizeText } from '../core/library';

var R = null; /* { pv → { list, err, n } }, sel */
var ID = 0;
function msg(e) { var m = String(e && e.message || e); return m === 'LOGIN' ? 'ログインの有効期限が切れました' : m; }
/** 使っている素材を集める。pvs のどのクラウドを調べるときも、つないだクラウドすべてのプロジェクトを見る */
function collect(step) {
  var r = newRefs(), bad = [], pvs = ['od', 'gd'].filter(clOk);
  addRefs(r, P);
  return localContents().then(function (L) { L.forEach(function (x) { addRefs(r, x); }); }).then(function () {
    return Promise.all(pvs.map(function (pv) { return cloudProjectsAll(pv).then(function (L) { return L.map(function (x) { return { cloud: pv, id: x.id, name: x.name }; }); }); }));
  }).then(function (A) {
    var L = [].concat.apply([], A), i = 0, done = 0;
    function one() {
      if (i >= L.length) return Promise.resolve();
      var x = L[i++];
      return readCloud(x).then(function (p) { addRefs(r, p); }).catch(function (e) { bad.push({ name: x.name, m: msg(e) }); }).then(function () { step(++done, L.length); return one(); });
    }
    return Promise.all([one(), one(), one()]).then(function () { return { refs: r, bad: bad, n: L.length }; });
  });
}
function foot(del) { return btn('閉じる', 'dlgNo', '', del ? 'sec' : 'pri') + (del ? btn('ごみ箱に移す…', 'tidyDel', '', 'pri') : ''); }
function show() {
  var T = '使っていないクラウドの素材', sum = 0, n = 0;
  if (R.bad.length) {
    dlg(T, '<p>読み込めないプロジェクトがあるため、使っていない素材を判定できません。</p><div class="odl">' + R.bad.slice(0, 50).map(function (x) { return '<div class="odr"><div class="odn"><b data-noi18n>' + h(x.name) + '</b><span class="mu">' + h(x.m) + '</span></div></div>'; }).join('') + '</div>', foot(false), 520); return;
  }
  var body = R.L.map(function (g) {
    var s = g.list.reduce(function (a, x) { return a + x.size; }, 0); sum += s; n += g.list.length;
    if (!g.list.length) return '';
    return '<div class="lbd">' + h(cloudName(g.pv)) + '　' + g.list.length + ' 件・' + sizeText(s) + '</div><div class="odl">' + g.list.map(function (x) {
      var k = g.pv + ':' + x.id;
      return '<label class="odr"><input type="checkbox" data-tidy="' + h(k) + '"' + (R.sel[k] ? ' checked' : '') + '><div class="odn"><b data-noi18n>' + h(x.light ? x.name : x.file) + '</b><span class="mu">' + sizeText(x.size) + '・' + new Date(x.mt).toLocaleDateString('ja-JP') + (x.light ? '・軽い版' : '') + '</span></div></label>';
    }).join('') + '</div>';
  }).join('');
  dlg(T, n ? '<p>保存したプロジェクトの素材のうち、' + R.n + ' 件のプロジェクトのどれでも使っていないものです。</p>' + '<label class="row" style="gap:8px;margin:4px 0"><input type="checkbox" data-tidyall> すべて選択</label>' + body +
    '<p class="mu">ほかの PC やブラウザだけに保存したプロジェクトと、「Matsuko Editor」フォルダーの外に移した OneDrive のプロジェクトは調べていません。変更履歴から以前のバージョンに戻すと、ごみ箱に移した素材は表示されません。</p>' : '<p>使っていない素材はありません。</p>', foot(n > 0), 560);
}
function open() {
  var pvs = ['od', 'gd'].filter(clOk), id = ++ID; if (!pvs.length) return toast('クラウドに接続してから調べてください');
  var live = function () { return id === ID && !!document.getElementById('tidySt'); };
  dlg('使っていないクラウドの素材', '<p id="tidySt" role="status">プロジェクトを調べています…</p>', btn('キャンセル', 'dlgNo', '', 'sec'), 440);
  collect(function (d, t) { var e = document.getElementById('tidySt'); if (e && id === ID) e.textContent = 'プロジェクトを調べています… ' + d + '／' + t; }).then(function (c) {
    return Promise.all(pvs.map(function (pv) { return c.bad.length ? { pv: pv, list: [] } : projMediaList(pv).then(function (o) { return { pv: pv, list: unusedCopies(Object.keys(o).map(function (k) { return { id: o[k].id, name: k, size: o[k].size, mt: o[k].mt }; }), c.refs, Date.now()) }; }); }))
      .then(function (L) { if (!live()) return; R = { L: L, bad: c.bad, n: c.n, sel: {}, at: Date.now() }; show(); });
  }).catch(function (e) { if (live()) dlg('使っていないクラウドの素材', '<p class="t-er">調べられませんでした：' + h(msg(e)) + '</p>', foot(false), 440); });
}
function picked() { var o = []; R.L.forEach(function (g) { g.list.forEach(function (x) { if (R.sel[g.pv + ':' + x.id]) o.push({ pv: g.pv, x: x }); }); }); return o; }
function del() {
  if (!R) return; var L = picked(); if (!L.length) return toast('素材を選択してください');
  dlg('ごみ箱に移す', '<p>選択した ' + L.length + ' 件（' + sizeText(L.reduce(function (a, y) { return a + y.x.size; }, 0)) + '）を、クラウドのごみ箱に移します。必要になったときは、クラウドのごみ箱から元に戻せます。</p>', btn('キャンセル', 'tidyBack', '', 'sec') + btn('ごみ箱に移す', 'tidyGo', '', 'pri'), 440);
}
function go() {
  if (!R) return;
  /* 調べてから時間がたっていたら、その間に保存されたプロジェクトがあるかもしれないので、調べ直す */
  if (Date.now() - R.at > 600000) { toast('時間がたったため、もう一度調べます'); return open(); }
  var L = picked(), ok = 0, bad = '', i = 0, id = ++ID;
  dlg('ごみ箱に移す', '<p id="tidySt" role="status">ごみ箱に移しています…</p>', '', 440);
  (function next() {
    if (i >= L.length || bad) { if (id === ID) close(); R = null; toast(ok + ' 件をごみ箱に移しました' + (bad ? '。残りは移せませんでした：' + bad : '')); return; }
    var y = L[i++], e = document.getElementById('tidySt'); if (e && id === ID) e.textContent = 'ごみ箱に移しています… ' + i + '／' + L.length;
    cloudDelete(y.pv, { id: y.x.id }).then(function () { ok++; next(); }, function (er) { bad = msg(er); next(); });
  })();
}
export function init() {
  Object.assign(ACT, { tidyOpen: open, tidyDel: del, tidyGo: go, tidyBack: function () { if (R) show(); } });
  document.addEventListener('change', function (e) {
    var t = e.target, d = t && t.dataset; if (!R || !d) return;
    if (d.tidy) { if (t.checked) R.sel[d.tidy] = 1; else delete R.sel[d.tidy]; }
    else if (d.tidyall != null) document.querySelectorAll('[data-tidy]').forEach(function (x) { x.checked = t.checked; if (t.checked) R.sel[x.dataset.tidy] = 1; else delete R.sel[x.dataset.tidy]; });
  });
}
