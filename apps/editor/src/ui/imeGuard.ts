// @ts-nocheck
/* 日本語入力（IME）の変換中は、入力のたびに画面を描き直さない。
   描き直すと入力欄が作り直され、「s い z う」のように子音と母音がばらばらになるため。
   変換中の input を止め、確定したときに input を 1 回送り直す（Matsuko Editor・ホーム・Media Browser で共通） */
document.addEventListener('input', function (e) { if (e.isComposing) e.stopImmediatePropagation(); }, true);
document.addEventListener('compositionend', function (e) {
  var t = e.target;
  setTimeout(function () { if (t && t.isConnected) t.dispatchEvent(new Event('input', { bubbles: true })); }, 0);
}, true);
