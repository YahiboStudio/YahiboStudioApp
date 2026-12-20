// @ts-nocheck
// Microsoft Store 版の体験版（distribution-plan の段階 D4）。
// 体験が終わったら、保存と書き出しを止めて、購入を案内する（編集・プレビューはそのまま使える）。
// ストア版でないとき（GitHub 版・ブラウザ版）は、何もしない。
import { HOST } from './desktop';
import { toast } from './menus';
import { btn } from './util';

var L = null; /* {store,active,trial,daysLeft} */

function refresh() {
  if (!HOST || !HOST.storeLicense) return Promise.resolve(null);
  return HOST.storeLicense.get().then(function (l) { L = l; return l; }).catch(function () { return null; });
}

function dlg(inner) {
  var d = document.getElementById('dlg');
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT"><div class="ph2"><h2 id="dlgT">体験期間が終了しました</h2></div>' + inner + '</div>';
  d.hidden = false;
}
function showEnded() {
  dlg('<p>体験期間が終了したため、保存と書き出しはできません。Microsoft Store で購入すると、引き続きすべての機能を使用できます。</p>' +
    '<div class="row" style="justify-content:flex-end;gap:8px">' + btn('閉じる', 'dlgNo', '', 'sec') + btn('購入する', 'storeBuy', '', 'pri') + '</div>');
}

/** 保存・書き出しの前に呼ぶ。止めるときは購入の案内を出して false */
export function canSave() {
  if (!L || !L.store || L.active) return true;
  showEnded();
  return false;
}

export function buy() {
  if (!HOST || !HOST.storeLicense) return;
  HOST.storeLicense.purchase().then(function (r) {
    if (r === 'bought' || r === 'already') {
      return refresh().then(function () {
        var d = document.getElementById('dlg'); if (d) d.hidden = true;
        toast('購入ありがとうございます。保存と書き出しができるようになりました。');
      });
    }
    if (r.indexOf('error:') === 0) toast('購入の画面を開けませんでした：' + r.slice(6));
  }).catch(function (e) { toast('購入の画面を開けませんでした：' + String(e)); });
}

export function init() {
  refresh().then(function (l) {
    if (!l || !l.store) return;
    if (!l.active) return;
    /* 体験の残りが少ないときに知らせる */
    if (l.trial && l.daysLeft != null && l.daysLeft <= 7) toast('体験期間の残り：' + l.daysLeft + ' 日');
  });
  /* ストアのページから戻ったときなどに、読み直す */
  addEventListener('focus', function () { if (L && L.store) refresh(); });
}
