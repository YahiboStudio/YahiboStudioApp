// @ts-nocheck
// 右下のヒント。起動したときと、ページを初めて開いたときに 1 つ出す（ヘルプ → ヒントを表示 でいつでも出せる）。
// 環境設定の「一般」→「ヒントを表示する」で止められる（localStorage の matsuko.tips が '0'）。
// {id} は、ショートカットの id（keys.ts の KB）。環境設定で変えたキーで表示する。
import { S } from './state';
import { keyOf } from './keys';
import { h } from './util';
import { t } from './i18n';
import { PHONE, touchUi } from './phone';

/* [ページ（all はどのページでも）, 文] */
export var TIPS = [
  ['all', 'ショートカットは、環境設定の「ショートカット」で変更できます。'],
  ['all', '{undo} で元に戻し、{redo} でやり直せます。'],
  ['all', 'Alt＋1〜7 で、メディア・台本・カット・編集・エフェクト・オーディオ・出力のページを切り替えられます。'],
  ['all', '{save} で保存、{saveAs} で名前を付けて保存できます。'],
  ['all', '{imp} で素材を読み込めます。ファイルを画面にドラッグして読み込むこともできます。'],
  ['all', '{prefs} で環境設定を開けます。'],
  ['all', 'テーマは、環境設定の「一般」で変更できます。標準・モダン・レトロ・ガラス・ハイコントラストから選べます。'],
  ['all', 'アクセントカラーの「＋」を押すと、好きな色をアクセントカラーにできます。'],
  ['all', '表示サイズ（大・デフォルト・小）は、環境設定の「一般」で変更できます。'],
  ['all', 'Esc を押すと、選択を解除できます。'],
  ['all', '{play} で再生と停止を切り替えられます。'],
  ['all', '{fb}・{ff} で 1 フレームずつ、{sb}・{sf} で 1 秒ずつ動かせます。'],
  ['all', '{top} で先頭へ、{end} で最後へ移動できます。'],
  ['edit', '選んだクリップを右クリックして「シーケンスにまとめる…」を選ぶと、1 つのクリップとして扱えます。'],
  ['edit', 'シーケンスを追加すると、素材のパネルに「シーケンス」が表示され、ほかのシーケンスの中に配置できます。'],
  ['edit', '配置したシーケンスをダブルクリックすると、そのシーケンスを開いて編集できます。'],
  ['media', '素材を読み込むと、メディアのページに一覧で表示されます。リストとグリッドの表示は、下のボタンで切り替えられます。'],
  ['media', '「素材サイトで探す」から、登録した素材サイトを開けます。'],
  ['media', 'ビンを作ると、素材をフォルダーのように分けて整理できます。'],
  ['script', '台本のページでは、Scenario Writer の台本を見ながら編集できます。'],
  ['script', 'クリップに台本行を付けておくと、どのカットが台本のどこにあたるかが分かります。'],
  ['cut', 'カットのページでは、{pin}・{pout} でソースの使う範囲を決めて、タイムラインに置けます。'],
  ['cut', 'カットのページで {delSel} を押すと、選んだカットを削除して詰めます。'],
  ['edit', '映像トラックの立方体のボタンを押すと、トラックのクリップをまとめて 3D にできます。'],
  ['edit', '3D のクリップは、{v3Move} で移動、{v3Rot} で回転、{v3Scl} で拡大・縮小のつまみに切り替えられます。'],
  ['edit', '{v3View} で、カメラの映像と作業用の視点を切り替えられます。{v3Two} で 2 画面にできます。'],
  ['edit', 'プレビューに表示される通り道の四角い点をドラッグすると、キーフレームの位置を変えられます。'],
  ['edit', '動きの通り道を曲線にすると、点から伸びる手をドラッグして形を変えられます。Alt を押しながらドラッグすると、片側の手だけが動きます。'],
  ['edit', '{split} で、再生ヘッドの位置でクリップを分割できます。'],
  ['edit', '{tSplit} の分割ツールでは、クリックした位置でクリップを分割できます。{tSel} で選択ツールに戻ります。'],
  ['edit', '{tHand} のハンドツールでは、ドラッグでタイムラインを動かせます。'],
  ['edit', '{delSel} で削除するとすき間が残ります。{rdel} で削除すると、後ろのクリップが詰まります。'],
  ['edit', 'クリップをドラッグして、Ctrl を押しながら離すと、後ろのクリップをずらして挿入できます。'],
  ['edit', 'Alt を押しながらクリップを離すと、複製して置けます。'],
  ['edit', 'クリップの端をドラッグすると、長さを変更できます。Ctrl を押しながらドラッグすると、後ろのクリップも一緒に動きます（リップル）。'],
  ['edit', 'Alt を押しながらクリックすると、リンクしたクリップを含めずに選べます。'],
  ['edit', 'Shift か Ctrl を押しながらクリックすると、選択に追加したり解除したりできます。'],
  ['edit', '何もないところからドラッグすると、囲んだクリップをまとめて選べます。'],
  ['edit', '{nl}・{nr} で、選んだクリップを 1 フレームずつ動かせます。'],
  ['edit', '{dup} で、選んだクリップをすぐ後ろに複製できます。'],
  ['edit', '{copy} でコピーして、{paste} で再生ヘッドの位置に貼り付けられます。'],
  ['edit', '{lnk} で、映像と音声のクリップをリンク・リンク解除できます。'],
  ['edit', '{snapT} で、スナップのオン・オフを切り替えられます。'],
  ['edit', 'Ctrl＋ホイールでタイムラインを拡大・縮小、Shift＋ホイールで横に動かせます。'],
  ['edit', '{zfit} で、タイムライン全体を表示できます。'],
  ['edit', '{pvMax} でプレビューを最大化できます。もう一度押すか、Esc で元に戻ります。'],
  ['edit', '{thUp}・{thDn} で、トラックの高さを変更できます。'],
  ['edit', '{pin}・{pout} で、書き出す範囲を決められます。'],
  ['edit', '{prev}・{next} で、前後の編集点に移動できます。'],
  ['edit', '{addTitle} で、再生ヘッドの位置にテロップを追加できます。'],
  ['edit', '図形を選んで Alt を押すと変形モードになり、ハンドルのドラッグで図形の幅と高さを直接変更できます。'],
  ['edit', '図形のタブには、基本図形・多角形・矢印・線があります。線は「線の長さ」と「線の太さ」を変更できます。'],
  ['edit', 'テロップのタブの「ニュース風」で、ニュース番組のような帯のテロップを付けられます。帯の色と札の文字も変更できます。'],
  ['edit', 'トランジションのタブの「演出」は、インスペクタで色を変更できます。'],
  ['edit', 'トラック名をダブルクリックすると、トラックの名前を変更できます。'],
  ['edit', 'トラックの見出しを右クリックすると、映像トラックや音声トラックを追加できます。'],
  ['edit', 'プレビューでテロップや図形をドラッグすると、位置を動かせます。四隅のハンドルで大きさを変更できます。'],
  ['fx', 'クロマキーを使うと、緑や青の背景を切り取れます。'],
  ['fx', '人物の切り抜きを使うと、背景を消して人物だけを残せます。'],
  ['fx', '「顔を隠す」で、顔にモザイク・ぼかし・塗りつぶしをかけられます。'],
  ['fx', '選択範囲を付けると、その下に重ねたエフェクトが、選んだ部分にだけかかります。四角形・楕円・パス・自動選択から選べます。'],
  ['fx', '選択範囲の「追跡」を使うと、動く被写体に合わせて選択範囲を動かせます。'],
  ['fx', 'パスを描くときは、辺をダブルクリックすると点を追加でき、Alt を押しながら点をクリックすると削除できます。'],
  ['fx', '自動選択では、色の範囲・人物・顔から選択範囲を作れます。'],
  ['fx', '画像・動画合成では、「画像・動画ファイルを読み込み」から、まだ読み込んでいないファイルも使えます。'],
  ['fx', 'ぼかしは縦横比、モザイクはタイルの溝の太さと濃さを変更できます。'],
  ['fx', 'エフェクトの値にキーフレームを付けると、時間とともに変化させられます。'],
  ['fx', 'トラッキングでは、標準トラッカーと AI トラッカーから、追いかけ方を選べます。'],
  ['fx', '色補正のプリセットを付けると、映像の色合いをまとめて変えられます。'],
  ['fx', '波紋・色ずれ・発光・閃光などのエフェクトで、映像に動きを付けられます。'],
  ['audio', '{aTEnv} のエンベロープツールで、音量の変化を描けます。'],
  ['audio', '{aTSil} の無音化ツールで、ドラッグした範囲を無音にできます。'],
  ['audio', '{aPlaySel} で、選択範囲だけを再生できます。{aLoop} でループ再生のオン・オフを切り替えられます。'],
  ['audio', '{aMark} でマーカーを追加し、{aMkPrev}・{aMkNext} でマーカーの間を移動できます。'],
  ['audio', '{aMix} で、ミキサーを開いたりたたんだりできます。'],
  ['audio', '{aFin}・{aFout} で、選択範囲をフェードイン・フェードアウトできます。'],
  ['audio', '{aNorm} で、選択範囲の音量をそろえられます（ノーマライズ）。'],
  ['audio', '{aGain} で、選択範囲の音量を数値で変更できます。'],
  ['audio', '{aRev} で、選択範囲を逆再生にできます。'],
  ['audio', '{aKeep} で、選択範囲だけを残して、ほかを削除できます。'],
  ['audio', '{aSil} で、選択範囲を無音にできます。'],
  ['audio', '{aSplit} で、選択範囲の両端でクリップを分割できます。'],
  ['audio', '{aSelClip} で、選んだクリップの範囲を選択できます。'],
  ['audio', 'オーディオエフェクトの「ノイズ除去」で、背景の雑音を減らせます。'],
  ['audio', 'オーディオエフェクトには、EQ・コンプレッサー・リミッター・ゲート・ディエッサー・リバーブ・ディレイがあります。'],
  ['export', 'フレーム画像は、PNG（透過）や JPG で書き出せます。'],
  ['export', '書き出しの保存先に、クラウドを選べます。'],
  ['export', '編集のページで {pin}・{pout} を決めておくと、その範囲だけを書き出せます。']
];

function on() { try { return localStorage.getItem('matsuko.tips') !== '0'; } catch (e) { return true; } }
export function tipsOn() { return on(); }
export function setTipsOn(v) { try { localStorage.setItem('matsuko.tips', v ? '1' : '0'); } catch (e) {} if (!v) hide(); }

/** {id} をショートカットのキーにする（キーがないときは、そのヒントは出さない） */
function fill(src) {
  var ok = true;
  var s = t(src).replace(/\{([a-zA-Z0-9]+)\}/g, function (m, id) { var k = keyOf(id); if (!k) ok = false; return '<kbd>' + h(k) + '</kbd>'; });
  return ok ? s : null;
}
function pick(page) {
  var L = TIPS.filter(function (x) { return x[0] === page || x[0] === 'all'; });
  if (page && TIPS.some(function (x) { return x[0] === page; }) && Math.random() < 0.7) L = TIPS.filter(function (x) { return x[0] === page; });
  for (var n = 0; n < 20; n++) { var x = L[Math.floor(Math.random() * L.length)], s = fill(x[1]); if (s && !(touchUi() && /<kbd>|キー|クリック|ホイール|Alt|Shift|Ctrl|⌘|マウス|key|click|wheel|mouse/i.test(s))) return s; }
  return null;
}

var hideT = 0, seen = {}, box = null;
function hide() { clearTimeout(hideT); if (box) box.hidden = true; }
function ensure() {
  if (box) return box;
  box = document.createElement('div'); box.id = 'tip'; box.hidden = true; box.setAttribute('role', 'status');
  box.setAttribute('data-noi18n', '');
  box.innerHTML = '<div class="tiph"><span class="tipt">' + t('ヒント') + '</span><button class="tipx" data-tip="x" aria-label="' + t('閉じる') + '" title="' + t('閉じる') + '">×</button></div><p class="tipb"></p>' +
    '<div class="tipf"><button data-tip="off">' + t('今後表示しない') + '</button><button data-tip="next">' + t('次のヒント') + '</button></div>';
  document.body.appendChild(box);
  box.addEventListener('click', function (e) {
    var b = e.target.closest('[data-tip]'); if (!b) return;
    var a = b.dataset.tip;
    if (a === 'x') hide();
    else if (a === 'off') setTipsOn(false);
    else if (a === 'next') show(true);
  });
  drag(box);
  box.addEventListener('mouseenter', function () { clearTimeout(hideT); });
  box.addEventListener('mouseleave', function () { clearTimeout(hideT); hideT = setTimeout(hide, 6000); });
  return box;
}
/* 位置：一番近い角からの距離（{ h:'l'|'r', v:'t'|'b', x, y }）。ウィンドウの大きさが変わっても、その角に付いたまま */
var PK = 'matsuko.tipPos';
function getPos() { try { var p = JSON.parse(localStorage.getItem(PK) || 'null'); return p && typeof p.x === 'number' && typeof p.y === 'number' ? p : null; } catch (e) { return null; } }
function place() {
  if (!box) return;
  var p = getPos(), st = box.style;
  st.left = st.right = st.top = st.bottom = '';
  if (!p) return;
  var w = box.offsetWidth || 300, hh = box.offsetHeight || 120, W = innerWidth, H = innerHeight;
  var x = Math.max(0, Math.min(p.x, W - w)), y = Math.max(0, Math.min(p.y, H - hh));
  st.left = p.h === 'l' ? x + 'px' : 'auto'; st.right = p.h === 'l' ? 'auto' : x + 'px';
  st.top = p.v === 't' ? y + 'px' : 'auto'; st.bottom = p.v === 't' ? 'auto' : y + 'px';
}
function drag(b) {
  var hd = b.querySelector('.tiph');
  hd.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    var r = b.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    hd.setPointerCapture(e.pointerId); b.classList.add('drag'); clearTimeout(hideT);
    function mv(ev) {
      var W = innerWidth, H = innerHeight, w = r.width, hh = r.height;
      var l = Math.max(0, Math.min(ev.clientX - dx, W - w)), tp = Math.max(0, Math.min(ev.clientY - dy, H - hh));
      b.style.right = b.style.bottom = 'auto'; b.style.left = l + 'px'; b.style.top = tp + 'px';
    }
    function up() {
      hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up);
      b.classList.remove('drag');
      var q = b.getBoundingClientRect(), W = innerWidth, H = innerHeight;
      var p = { h: q.left + q.width / 2 < W / 2 ? 'l' : 'r', v: q.top + q.height / 2 < H / 2 ? 't' : 'b' };
      p.x = Math.round(p.h === 'l' ? q.left : W - q.right); p.y = Math.round(p.v === 't' ? q.top : H - q.bottom);
      try { localStorage.setItem(PK, JSON.stringify(p)); } catch (e) {}
      place();
    }
    hd.addEventListener('pointermove', mv); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
  });
  addEventListener('resize', place);
}
/** 環境設定の「位置を元に戻す」 */
export function resetTipPos() { try { localStorage.removeItem(PK); } catch (e) {} place(); }
/** ヒントを 1 つ出す（force：止めていても出す。ヘルプのメニューと「次のヒント」） */
export function show(force) {
  /* コメントのタブでは、送信ボタンに重なるので出さない */
  /* スマホ：ヒントはキーボードとマウスの操作の説明で、画面も狭いので出さない */
  if (PHONE) { hide(); return; }
  if (!force && (!on() || (S.page === 'edit' && S.insTab === 'cm'))) return;
  var s = pick(S.page); if (!s) return;
  var b = ensure();
  b.querySelector('.tipb').innerHTML = s;
  b.hidden = false; place(); b.classList.remove('in'); void b.offsetWidth; b.classList.add('in');
  clearTimeout(hideT); hideT = setTimeout(hide, 15000);
}
/** ページを開いたとき（ページごとに、1 回の起動で 1 回まで） */
export function onPage(p) {
  if (!on() || seen[p]) return;
  seen[p] = 1;
  setTimeout(function () { if (S.page === p) show(false); }, 1500);
}
export function init() {
  setTimeout(function () { seen[S.page] = 1; show(false); }, 5000);
}
