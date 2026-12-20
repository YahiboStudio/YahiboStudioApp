// @ts-nocheck
/* 日本語入力（IME）の変換中は、入力のたびに画面を描き直さない。
   描き直すと入力欄が作り直され、「s い z う」のように子音と母音がばらばらになるため。
   変換中の input を止め、確定したときに input を 1 回送り直す（Matsuko Editor・ホーム・Media Browser で共通）。
   描き直しで作り直されない入力欄（プレビューのテロップの文字など）は data-ime-live を付け、変換中もそのまま届ける */
function live(t) { return !!(t && t.dataset && t.dataset.imeLive); }
document.addEventListener('input', function (e) { if (e.isComposing && !live(e.target)) e.stopImmediatePropagation(); }, true);
document.addEventListener('compositionend', function (e) {
  var t = e.target;
  if (live(t)) return;
  setTimeout(function () { if (t && t.isConnected) t.dispatchEvent(new Event('input', { bubbles: true })); }, 0);
}, true);
