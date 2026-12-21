// @ts-nocheck
// PSD の読み込み（ag-psd）。PSD を PNG にしてから、いつもの画像の読み込みに渡す。
//  - 1 枚の画像として：合成済みの画像（なければ、表示しているレイヤーを重ねたもの）
//  - レイヤーごとに：表示しているレイヤーを、それぞれ PSD と同じ大きさの透明な PNG にし、ビンにまとめて、
//    再生ヘッドの位置に同じ順番でトラックに重ねて置く（大きさをそろえてあるので、位置は動かさなくてよい）
// 調整レイヤー・レイヤースタイル・描画モードは反映しない（不透明度は反映する）。
import { P, uid } from './project';
import { makeGroup } from './trackGroup';
import { addTrack } from '../core/timeline';
import { S } from './state';
import { h } from './util';
import { changed, mark } from './store';
import { toast } from './menus';
import { HOST } from './desktop';
import { bins } from './bins';
import { freeTrack, placeMedia } from './editOps';
import { IDB, saveP } from './store';
import { hm } from './util';
import { draw } from './render';
import { parse, remember } from './tachie';
import { nextCode, thumbOf, grabColor } from './importWeb';

/* 立ち絵として読み込む：素材のファイルは PSD のまま。レイヤーの情報を m.psd に入れ、再生ヘッドの位置に置く */
function tachie(buf, name, base, file, path) {
  return parse(buf).then(function (r) {
    var full = r.full;
    if (!full) { full = document.createElement('canvas'); full.width = r.meta.w; full.height = r.meta.h; }
    var m = { id: uid('m'), n: base, k: '画像', d: 0, c: nextCode('画像'), r: 'wn', sr: '—', f: name, size: file ? file.size : 0, res: r.meta.w + '×' + r.meta.h, px: -1, ho: '—', src: '読み込んだファイル', pm: '未入力', ex: '—', line: '—', rate: '未確認', file: 1,
      col: grabColor(full) || ['#3a4a5a', '#2a3644'], thumb: thumbOf(full, r.meta.w, r.meta.h), added: hm(), psd: r.meta };
    if (path) { m.path = path; m.pl = 0; m.np = 0; } else IDB.put('files', m.id, file);
    remember(m, r.ly);
    return pngOf(full).then(function (b) { if (!path) m.url = URL.createObjectURL(b); return m; });
  }).then(function (m) {
    mark();
    P.media.push(m);
    var t = S.t.edit, tr = freeTrack(null, [[t, t + 5]], []);
    var made = placeMedia(m, tr.id, t, 0, 5, false) || [];
    S.media = m.id; S.sel = made.map(function (c) { return c.id; });
    changed(); saveP(); draw();
    toast('立ち絵「' + base + '」を、再生ヘッドの位置に配置しました。表示するレイヤーはインスペクタで選べます');
    return m;
  });
}

export function isPsd(name) { return /\.psd$/i.test(String(name || '')); }

/* 読み込み方を選ぶ（複数の PSD をまとめて読むときは 1 回だけ聞く） */
function askMode(names, fn) {
  var d = document.getElementById('dlg');
  var lab = names.length === 1 ? '「' + names[0] + '」' : names.length + ' 件の PSD';
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT" style="width:480px;max-width:calc(100vw - 32px)"><h2 id="dlgT">PSD の読み込み</h2>' +
    '<p>' + h(lab) + 'をどのように読み込みますか？</p>' +
    '<p class="mu">レイヤーごとに読み込むと、表示しているレイヤーをそれぞれ画像の素材にして、再生ヘッドの位置に同じ順番で重ねて配置します。</p>' +
    '<p class="mu">立ち絵として読み込むと、クリップごとに表示するレイヤー（表情・口など）を選べます。</p>' +
    '<p class="mu">調整レイヤー・レイヤースタイル・描画モードは反映されません。</p>' +
    '<div class="row" style="gap:8px;justify-content:flex-end;flex-wrap:wrap"><button class="b sec" data-psdm="">キャンセル</button><button class="b" data-psdm="tachie">立ち絵として</button><button class="b" data-psdm="layers">レイヤーごとに</button><button class="b pri" data-psdm="one">1 枚の画像として</button></div></div>';
  d.hidden = false;
  var b = d.querySelector('.pri'); if (b) b.focus();
  var done = function (v) { d.hidden = true; d.removeEventListener('click', on); removeEventListener('keydown', key, true); if (v) fn(v); };
  var on = function (e) { var x = e.target.closest && e.target.closest('[data-psdm]'); if (x) { e.stopPropagation(); done(x.dataset.psdm); } };
  var key = function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(''); } };
  d.addEventListener('click', on); addEventListener('keydown', key, true);
}

var LIB = null;
function lib() { return LIB || (LIB = import('ag-psd')); }

function canvasOf(w, hh) { var c = document.createElement('canvas'); c.width = w; c.height = hh; return c; }
function pngOf(cv) { return new Promise(function (res, rej) { cv.toBlob(function (b) { b ? res(b) : rej(new Error('PNG にできませんでした')); }, 'image/png'); }); }

/* 表示しているレイヤー（グループの中も）を、下から上の順に集める */
function leaves(list, out, path) {
  (list || []).forEach(function (l) {
    if (l.hidden) return;
    if (l.children) leaves(l.children, out, path.concat([l.name || '']));
    else if (l.canvas && l.canvas.width && l.canvas.height) out.push({ l: l, name: path.concat([l.name || 'レイヤー']).filter(Boolean).join(' / ') });
  });
  return out;
}
/* レイヤーを PSD と同じ大きさの透明な絵に置く */
function layerCanvas(psd, x) {
  var c = canvasOf(psd.width, psd.height), g = c.getContext('2d');
  g.globalAlpha = x.l.opacity == null ? 1 : x.l.opacity;
  g.drawImage(x.l.canvas, x.l.left || 0, x.l.top || 0);
  return c;
}

/* 1 つの PSD を PNG（{name, blob}）の並びにする */
function convert(buf, base, mode) {
  return lib().then(function (A) {
    var psd = A.readPsd(buf, { skipThumbnail: true, skipLinkedFilesData: true, skipLayerImageData: false });
    var L = leaves(psd.children, [], []);
    if (mode === 'layers' && L.length) {
      return Promise.all(L.map(function (x) { return pngOf(layerCanvas(psd, x)).then(function (b) { return { name: base + '_' + x.name, blob: b }; }); }));
    }
    var c = psd.canvas;
    if (!c) { c = canvasOf(psd.width, psd.height); var g = c.getContext('2d'); L.forEach(function (x) { g.drawImage(layerCanvas(psd, x), 0, 0); }); }
    return pngOf(c).then(function (b) { return [{ name: base, blob: b }]; });
  });
}

/* レイヤーごとに読んだ素材を、ビンにまとめて、再生ヘッドの位置に下から順に重ねる */
function placeLayers(name, added) {
  if (!added || !added.length) return;
  mark();
  var b = { id: uid('bin'), name: name };
  bins().push(b);
  added.forEach(function (m) { m.bin = b.id; });
  var t = S.t.edit, base = null, made = [], tids = [];
  added.forEach(function (m) {
    var tr = addTrack(P, 'v');
    made = made.concat(placeMedia(m, tr.id, t, 0, 5, false) || []);
    base = tr.id; tids.push(tr.id);
  });
  if (tids.length > 1) makeGroup(tids, name, true);
  S.sel = made.map(function (c) { return c.id; });
  S.bin = 'b:' + b.id;
  changed();
  toast('「' + name + '」のレイヤー ' + added.length + ' 個を、再生ヘッドの位置に重ねて配置しました');
}

/* ブラウザ版：File の並びから PSD を取り出して処理し、残りを返す。imp は importFiles */
export function psdFiles(list, each, done, imp) {
  var files = [].slice.call(list || []), psds = files.filter(function (f) { return isPsd(f.name); });
  if (!psds.length) return files;
  askMode(psds.map(function (f) { return f.name; }), function (mode) {
    psds.reduce(function (pr, f) {
      var base = f.name.replace(/\.[^.]+$/, '');
      if (mode === 'tachie') return pr.then(function () { return f.arrayBuffer(); }).then(function (buf) { return tachie(buf, f.name, base, f, null); }).then(function (m) { if (done) done([m]); }).catch(function (e) { toast('「' + f.name + '」を読み込めませんでした：' + (e && e.message || e)); });
      return pr.then(function () { return f.arrayBuffer(); }).then(function (buf) { return convert(buf, base, mode); }).then(function (outs) {
        var fl = outs.map(function (o) { return new File([o.blob], o.name + '.png', { type: 'image/png' }); });
        return new Promise(function (res) { imp(fl, each, function (a) { if (mode === 'layers') placeLayers(base, a); if (done) done(a); res(); }); });
      }).catch(function (e) { toast('「' + f.name + '」を読み込めませんでした：' + (e && e.message || e)); });
    }, Promise.resolve());
  });
  return files.filter(function (f) { return !isPsd(f.name); });
}

/* デスクトップ版：パスの並びから PSD を取り出して処理し、残りを返す。imp は importPaths */
export function psdPaths(paths, each, done, imp) {
  var psds = (paths || []).filter(isPsd);
  if (!psds.length || !HOST) return paths;
  askMode(psds.map(function (p) { return p.split(/[\\/]/).pop(); }), function (mode) {
    psds.reduce(function (pr, p) {
      var base = p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
      if (mode === 'tachie') return pr.then(function () { return fetch(HOST.media.url(p)); }).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); })
        .then(function (buf) { return tachie(buf, p.split(/[\\/]/).pop(), base, null, p); }).then(function (m) { if (done) done([m]); })
        .catch(function (e) { toast('「' + base + '.psd」を読み込めませんでした：' + (e && e.message || e)); });
      return pr.then(function () { return fetch(HOST.media.url(p)); }).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); })
        .then(function (buf) { return convert(buf, base, mode); })
        .then(function (outs) { return Promise.all(outs.map(function (o) { return HOST.media.psdPut(o.name, o.blob); })); })
        .then(function (ps) { return new Promise(function (res) { imp(ps, each, function (a) { if (mode === 'layers') placeLayers(base, a); if (done) done(a); res(); }); }); })
        .catch(function (e) { toast('「' + base + '.psd」を読み込めませんでした：' + (e && e.message || e)); });
    }, Promise.resolve());
  });
  return paths.filter(function (p) { return !isPsd(p); });
}
