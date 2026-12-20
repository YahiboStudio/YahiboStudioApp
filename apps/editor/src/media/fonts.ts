// @ts-nocheck
/* Media Browser の「フォント」（F3）：Fontsource のカタログから探して追加・ファイルから追加・追加したフォントの一覧 */
import { fontList, fontRemove, fontRegisterAll, familyOf, fsCatalog, fsAdd, fsPreview, fileAdd, onFontsChanged } from '../fontStore';

var F = { cat: null, err: '', busy: false, mine: [], q: '', jp: true, kind: '', sample: '', adding: {}, prog: {}, w: {}, file: null, fileName: '', fileOk: false };
var X = null; // { h, btn, draw, toast }
var KIND = { 'sans-serif': 'ゴシック', serif: '明朝', display: 'デザイン', handwriting: '手書き風', monospace: '等幅' };
var LIMIT = 120;

export function fontsInit(ctx) {
  X = ctx;
  function re() { fontRegisterAll().then(function (L) { F.mine = L; if (X.isView()) X.draw(); }); }
  re(); onFontsChanged(re);
}
export function fontsCount() { return F.mine.length; }
function load() {
  if (F.cat || F.busy) return;
  F.busy = true; F.err = '';
  fsCatalog().then(function (L) { F.cat = L; }, function (e) { F.err = String(e && e.message || e); }).then(function () { F.busy = false; X.draw(); });
}
function sampleOf() { return F.sample || 'あいうえお 永 Abc 123'; }
function list() {
  var q = F.q.trim().toLowerCase();
  return (F.cat || []).filter(function (x) {
    return (!F.jp || (x.subsets || []).indexOf('japanese') >= 0) && (!F.kind || x.category === F.kind) && (!q || x.family.toLowerCase().indexOf(q) >= 0 || x.id.indexOf(q) >= 0);
  });
}
function wOf(x) { var W = x.weights || [400]; return F.w[x.id] || (W.indexOf(400) >= 0 ? 400 : W[0]); }

export function fontsView() {
  var h = X.h, btn = X.btn;
  load();
  var mine = F.mine.length ? '<section class="fsec"><h2>追加したフォント（' + F.mine.length + '）</h2>' + F.mine.map(function (f) {
    return '<div class="frow"><div class="fpv" style="font-family:\'' + h(familyOf(f.id)) + '\',sans-serif">' + h(sampleOf()) + '</div><div class="fmeta"><b>' + h(f.name) + '</b><span class="mu">' + h([f.source === 'file' ? 'ファイルから追加' : 'Fontsource', f.license, Math.round(f.size / 1024 / 1024 * 10) / 10 + ' MB'].filter(Boolean).join('・')) + '</span></div>' +
      '<div class="fops">' + (f.licenseUrl ? X.web(f.licenseUrl, 'ライセンス') : '') + btn('fontDel', f.id, '削除') + '</div></div>';
  }).join('') + '</section>' : '';
  var L = list(), more = L.length > LIMIT;
  var have = {}; F.mine.forEach(function (f) { have[f.fsId + '-' + f.weight] = 1; });
  var cat = F.busy ? '<p class="mu">フォントの一覧を読み込んでいます…</p>' : F.err ? '<p class="mu">フォントの一覧を読み込めませんでした：' + h(F.err) + '</p>' + btn('fontRetry', null, '読み込み直す') :
    (L.length ? L.slice(0, LIMIT).map(function (x) {
      var w = wOf(x), done = have[x.id + '-' + w], pr = F.prog[x.id];
      return '<div class="frow"><div class="fpv" data-fsp="' + h(x.id) + '">' + h(sampleOf()) + '</div><div class="fmeta"><b>' + h(x.family) + '</b><span class="mu">' + h([KIND[x.category] || x.category, x.license].filter(Boolean).join('・')) + '</span></div>' +
        '<div class="fops">' + ((x.weights || []).length > 1 ? '<select data-ch="fontW" data-v="' + h(x.id) + '" aria-label="太さ">' + x.weights.map(function (n) { return '<option value="' + n + '"' + (n === w ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select>' : '') +
        (done ? '<span class="tag">追加済み</span>' : pr ? '<span class="mu">' + pr + '</span>' : btn('fontAdd', x.id, '追加', 'pri')) + '</div></div>';
    }).join('') + (more ? '<p class="mu">ほかに ' + (L.length - LIMIT) + ' 件あります。名前で絞り込んでください。</p>' : '') : '<p class="mu">該当するフォントはありません</p>');
  var kinds = '<select data-ch="fontKind" aria-label="分類"><option value="">すべての分類</option>' + Object.keys(KIND).map(function (k) { return '<option value="' + k + '"' + (F.kind === k ? ' selected' : '') + '>' + KIND[k] + '</option>'; }).join('') + '</select>';
  return '<main class="main fonts"><div class="hd"><h1>フォント</h1>' + btn('fontFile', null, 'ファイルから追加…') + '</div>' +
    '<p class="mu fnote">追加したフォントは、Matsuko Editor のテロップで使えます。「探す」の一覧は Fontsource（Google Fonts と同じ SIL Open Font License などのフォント）です。</p>' +
    '<div class="ftool"><input data-in="fontQ" placeholder="フォントを検索" aria-label="フォントを検索" value="' + h(F.q) + '"><input data-in="fontS" placeholder="見本の文" aria-label="見本の文" value="' + h(F.sample) + '">' + kinds +
    '<label class="ck"><input type="checkbox" data-ch="fontJp"' + (F.jp ? ' checked' : '') + '>日本語のフォントだけ</label></div>' +
    mine + '<section class="fsec"><h2>探す</h2>' + cat + '</section></main>';
}
/** 描いたあと：見えている行の見本を読む */
export function fontsAfter() {
  if (!F.cat) return;
  var s = sampleOf(), byId = {}; F.cat.forEach(function (x) { byId[x.id] = x; });
  document.querySelectorAll('[data-fsp]').forEach(function (el) {
    var x = byId[el.dataset.fsp]; if (!x) return;
    fsPreview(x, s).then(function (fam) { if (fam && el.isConnected) el.style.fontFamily = "'" + fam + "',sans-serif"; });
  });
}
export function fontsDlg() {
  var h = X.h, btn = X.btn;
  if (F.del) return '<div class="shade"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="fdT"><h2 id="fdT">「' + h(F.del.name) + '」を削除しますか？</h2><p class="mu">このフォントを使っているテロップは、ゴシックで表示されます。</p>' +
    '<div class="ft">' + btn('fontDelNo', null, 'キャンセル') + btn('fontDelGo', null, '削除', 'pri') + '</div></div></div>';
  if (!F.file) return '';
  return '<div class="shade"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="ffT"><h2 id="ffT">ファイルからフォントを追加</h2>' +
    '<div class="fld"><span>ファイル</span><span>' + h(F.file.name) + '</span></div>' +
    '<label class="fld"><span>名前</span><input data-in="fontName" value="' + h(F.fileName) + '"></label>' +
    '<label class="ck" style="margin-top:10px"><input type="checkbox" data-ch="fontOk"' + (F.fileOk ? ' checked' : '') + '>このフォントを動画で使ってよいか、ライセンスを確かめました</label>' +
    '<div class="ft">' + btn('fontFileNo', null, 'キャンセル') + '<button class="btn pri" data-a="fontFileGo"' + (F.fileOk ? '' : ' disabled') + '>追加</button></div></div></div>';
}
export function fontsInput(k, el) {
  if (k === 'fontQ') { F.q = el.value; X.draw(); return true; }
  if (k === 'fontS') { F.sample = el.value; document.querySelectorAll('.fonts .fpv').forEach(function (p) { p.textContent = sampleOf(); }); clearTimeout(F.t); F.t = setTimeout(fontsAfter, 400); return true; }
  if (k === 'fontName') { F.fileName = el.value; return true; }
  return false;
}
export function fontsChange(k, el) {
  if (k === 'fontJp') { F.jp = el.checked; X.draw(); return true; }
  if (k === 'fontKind') { F.kind = el.value; X.draw(); return true; }
  if (k === 'fontW') { F.w[el.dataset.v] = +el.value; X.draw(); return true; }
  if (k === 'fontOk') { F.fileOk = el.checked; X.draw(); return true; }
  return false;
}
export var FONT_ACT = {
  fontRetry: function () { F.err = ''; load(); X.draw(); },
  fontAdd: function (id) {
    var x = (F.cat || []).find(function (y) { return y.id === id; }); if (!x || F.prog[id]) return;
    F.prog[id] = '読み込んでいます…'; X.draw();
    fsAdd(x, wOf(x), function (n, all) { F.prog[id] = n + ' / ' + all; var el = document.querySelector('[data-fsp="' + id + '"]'); if (el) { var o = el.parentNode.querySelector('.fops .mu'); if (o) o.textContent = F.prog[id]; } })
      .then(function () { X.toast('「' + x.family + '」を追加しました'); }, function (e) { X.toast('追加できませんでした：' + (e && e.message || e)); })
      .then(function () { delete F.prog[id]; X.draw(); });
  },
  fontDel: function (id) {
    var f = F.mine.find(function (y) { return y.id === id; }); if (!f) return;
    F.del = f; X.draw();
  },
  fontDelNo: function () { F.del = null; X.draw(); },
  fontDelGo: function () { var f = F.del; F.del = null; X.draw(); if (f) fontRemove(f.id).then(function () { X.toast('「' + f.name + '」を削除しました'); }); },
  fontFile: function () {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.ttf,.otf,.woff,.woff2';
    inp.onchange = function () { var f = inp.files && inp.files[0]; if (!f) return; F.file = f; F.fileName = f.name.replace(/\.(ttf|otf|woff2?)$/i, ''); F.fileOk = false; X.draw(); };
    inp.click();
  },
  fontFileNo: function () { F.file = null; X.draw(); },
  fontFileGo: function () {
    if (!F.file || !F.fileOk) return;
    var f = F.file, n = F.fileName.trim() || f.name; F.file = null; X.draw();
    fileAdd(f, n).then(function () { X.toast('「' + n + '」を追加しました'); }, function (e) { X.toast('追加できませんでした：' + (e && e.message || e)); });
  }
};
