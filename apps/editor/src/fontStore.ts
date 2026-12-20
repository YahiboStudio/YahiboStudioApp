// @ts-nocheck
/* 追加したフォント（F3）。Media Browser で追加し、Matsuko Editor・Scenario Writer で使う。
   保存は IndexedDB（yahibo-fonts）。デスクトップ版は 3 つの窓が同じアプリの中なので、ブラウザ版は同じサイトなので、同じ場所を共有する。
   1 件：{ id, name, family（元のフォント名）, weight, license, licenseUrl, source（'fontsource'|'file'）, fsId, at, size,
          parts: [{ data: ArrayBuffer, range（unicode-range。なければ全部） }] }
   画面で使う名前は "YF-<id>"（同梱のフォント・PC のフォントと名前がぶつからないように） */

var DB = 'yahibo-fonts', ST = 'fonts', CH = 'yahibo-fonts';
var dbp = null;
function db() {
  if (!dbp) dbp = new Promise(function (ok, ng) {
    if (typeof indexedDB === 'undefined') return ng(new Error('IndexedDB を使えません'));
    var r = indexedDB.open(DB, 1);
    r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains(ST)) r.result.createObjectStore(ST, { keyPath: 'id' }); };
    r.onsuccess = function () { ok(r.result); };
    r.onerror = function () { ng(r.error); };
  });
  return dbp;
}
function tx(mode, fn) {
  return db().then(function (d) { return new Promise(function (ok, ng) { var t = d.transaction(ST, mode), s = t.objectStore(ST), out = fn(s); t.oncomplete = function () { ok(out && out.result !== undefined ? out.result : undefined); }; t.onerror = function () { ng(t.error); }; t.onabort = function () { ng(t.error || new Error('保存できませんでした')); }; }); });
}
/** 一覧（部品のデータなし） */
export function fontList() {
  return tx('readonly', function (s) { return s.getAll(); }).then(function (L) { return (L || []).map(meta).sort(function (a, b) { return a.name.localeCompare(b.name, 'ja'); }); }, function () { return []; });
}
function meta(r) { return { id: r.id, name: r.name, family: r.family, weight: r.weight || 400, license: r.license || '', licenseUrl: r.licenseUrl || '', source: r.source, fsId: r.fsId || '', at: r.at || 0, size: r.size || 0 }; }
export function fontSave(rec) {
  rec.size = (rec.parts || []).reduce(function (n, p) { return n + (p.data ? p.data.byteLength : 0); }, 0);
  rec.at = rec.at || Date.now();
  return tx('readwrite', function (s) { return s.put(rec); }).then(function () { notify(); return meta(rec); });
}
export function fontRemove(id) { return tx('readwrite', function (s) { return s.delete(id); }).then(function () { if (typeof document !== 'undefined' && document.fonts) REG[id] && REG[id].forEach(function (f) { document.fonts.delete(f); }); delete REG[id]; notify(); }); }
export function familyOf(id) { return 'YF-' + id; }

/* 画面に登録する（FontFace）。登録済みは飛ばす */
var REG = {};
export function fontRegisterAll() {
  if (typeof document === 'undefined' || !document.fonts || typeof FontFace === 'undefined') return fontList();
  return tx('readonly', function (s) { return s.getAll(); }).then(function (L) {
    (L || []).forEach(function (r) {
      if (REG[r.id]) return;
      REG[r.id] = (r.parts || []).map(function (p) {
        try { var f = new FontFace(familyOf(r.id), p.data, p.range ? { unicodeRange: p.range, weight: String(r.weight || 400) } : { weight: String(r.weight || 400) }); document.fonts.add(f); f.load().catch(function () {}); return f; } catch (e) { return null; }
      }).filter(Boolean);
    });
    return (L || []).map(meta);
  }, function () { return []; });
}

/* 変わったことを、ほかの窓（タブ）に知らせる */
var bc = null;
function chan() { if (!bc && typeof BroadcastChannel !== 'undefined') bc = new BroadcastChannel(CH); return bc; }
function notify() { var c = chan(); if (c) c.postMessage('changed'); LIS.forEach(function (f) { f(); }); }
var LIS = [];
export function onFontsChanged(f) { LIS.push(f); var c = chan(); if (c) c.addEventListener('message', function () { f(); }); }

/* ---------- Fontsource（Google Fonts と同じ OFL のフォント） ---------- */
var API = 'https://api.fontsource.org/v1/fonts';
var CAT = null;
/** カタログ（一度読んだら覚えておく） */
export function fsCatalog() {
  if (!CAT) CAT = fetch(API).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (L) {
    return (L || []).filter(function (x) { return x && x.id && x.family && (x.styles || []).indexOf('normal') >= 0; });
  }).catch(function (e) { CAT = null; throw e; });
  return CAT;
}
/** 1 つのフォントを、選んだ太さで取り込む（each(済, 全部)：進み具合） */
export function fsAdd(x, weight, each) {
  return fetch(API + '/' + encodeURIComponent(x.id)).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (d) {
    var v = d.variants && d.variants[String(weight)] && d.variants[String(weight)].normal;
    if (!v) throw new Error('この太さはありません');
    var subs = Object.keys(v).filter(function (k) { return v[k] && v[k].url && v[k].url.woff2; });
    var parts = [], i = 0, done = 0;
    function next() {
      if (i >= subs.length) return Promise.resolve();
      var k = subs[i++];
      return fetch(v[k].url.woff2).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(function (b) {
        parts.push({ data: b, range: d.unicodeRange && d.unicodeRange[k] || '' }); done++; if (each) each(done, subs.length); return next();
      });
    }
    return Promise.all([next(), next(), next(), next(), next(), next()]).then(function () {
      var lic = d.license || {};
      return fontSave({ id: 'fs-' + x.id + '-' + weight, name: d.family + (weight !== 400 ? '（' + weight + '）' : ''), family: d.family, weight: weight, license: lic.type || x.license || '', licenseUrl: lic.url || '', source: 'fontsource', fsId: x.id, parts: parts });
    });
  });
}
/** 見本：Google Fonts から見本の文の字だけを読む（Google Fonts にないものは名前だけ） */
var PREV = {};
export function fsPreview(x, text) {
  if (typeof FontFace === 'undefined' || x.type !== 'google') return Promise.resolve('');
  var fam = 'YFP-' + x.id, key = x.id + '|' + text;
  if (PREV[key]) return PREV[key];
  var w = (x.weights || []).indexOf(400) >= 0 ? 400 : (x.weights || [400])[0];
  PREV[key] = fetch('https://fonts.googleapis.com/css2?family=' + encodeURIComponent(x.family).replace(/%20/g, '+') + ':wght@' + w + '&text=' + encodeURIComponent(text)).then(function (r) { return r.ok ? r.text() : ''; }).then(function (css) {
    var m = /url\((https:[^)]+)\)/.exec(css || ''); if (!m) return '';
    return fetch(m[1]).then(function (r) { return r.arrayBuffer(); }).then(function (b) { var f = new FontFace(fam, b); document.fonts.add(f); return f.load().then(function () { return fam; }); });
  }).catch(function () { return ''; });
  return PREV[key];
}

/* ---------- ファイルから追加 ---------- */
export function fileAdd(file, name) {
  return file.arrayBuffer().then(function (b) {
    var fam = 'YFT-' + Date.now();
    var test = new FontFace(fam, b);
    return test.load().then(function () {
      var id = 'f-' + Date.now().toString(36);
      return fontSave({ id: id, name: name || file.name.replace(/\.(ttf|otf|woff2?)$/i, ''), family: name || file.name, weight: 400, license: '', licenseUrl: '', source: 'file', parts: [{ data: b, range: '' }] });
    }, function () { throw new Error('フォントのファイルとして読めませんでした'); });
  });
}
