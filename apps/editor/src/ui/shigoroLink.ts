// @ts-nocheck
/* Shigoro（音楽制作アプリ）との受け渡し。計算は core/shigoro.ts
   - 受け取る：曲のデータが入った WAV。同じ印（素材の shg）の素材があれば入れ替え、なければ素材に足す
   - 送る：「Shigoro で編集」（素材の曲と映像）・「Shigoro に映像を送る」・「Shigoro に送る」（MIDI の写し）
   ブラウザ版は、同じサイトのデータベース yahibo-link に置いて BroadcastChannel で知らせる。
   デスクトップ版は、ホームの .yahibo-studio/link に置く（src-tauri/src/shigoro.rs）。
   相手側は YahiboStudio_Shigoro の src/ui/link.ts。形を変えるときは両方をそろえる */
import { C, M, P, isUsed, isUsedHere } from './project';
import { S } from './state';
import { btn, tc } from './util';
import { ACT } from './actions';
import { draw } from './render';
import { toast } from './menus';
import { IDB, changed, mark, onRestore, saveP } from './store';
import { HOST, importPaths } from './desktop';
import { importFiles } from './importWeb';
import { addTrack, freeAudio, placeMedia } from './editOps';
import { E, dropEl } from './engine';
import { stopAll } from './source';
import { LIB } from './webProjects';
import { current } from '../core/webLib';
import { mapOthers } from '../core/seqs';
import { close, dlg } from './mediaLink';
import { linkOf, picOf, songInWav, songOfMidi, swapSong } from '../core/shigoro';

var ME = 'editor', DAY = 864e5, TAB = Math.random().toString(36).slice(2), seen = Date.now(), bc = null, dbp = null;
/** 今のプロジェクト：ブラウザ版はデータベースの名前、デスクトップ版はフォルダー */
function pj() { return HOST ? (HOST.project.current ? HOST.project.current.dir : '') : LIB ? current(LIB).db : ''; }

/* ---------- 置き場所（ブラウザ版） ---------- */
function db() { return dbp || (dbp = new Promise(function (ok, ng) { var r = indexedDB.open('yahibo-link', 1); r.onupgradeneeded = function () { r.result.createObjectStore('q', { autoIncrement: true }); }; r.onsuccess = function () { ok(r.result); }; r.onerror = function () { ng(r.error); }; })); }
function tx(f) { return db().then(function (d) { return new Promise(function (ok, ng) { var t = d.transaction('q', 'readwrite'), o = {}; f(t.objectStore('q'), o); t.oncomplete = function () { ok(o.v); }; t.onerror = t.onabort = function () { ng(t.error || new Error('このブラウザに保存できません')); }; }); }); }
/** 自分あてのものを取り出す。n があればそれだけ、なければ宛先のタブが決まっていないもの */
function takeRows(n) {
  return tx(function (s, o) {
    o.v = []; var r = s.openCursor();
    r.onsuccess = function () {
      var c = r.result; if (!c) return; var x = c.value;
      if (Date.now() - x.at > 7 * DAY) c.delete();
      else if (x.to === ME && (n != null ? c.key === n : !x.tab && Date.now() - x.at < DAY)) { o.v.push(x.body); c.delete(); }
      c.continue();
    };
  });
}
function findTab() {
  return new Promise(function (ok) {
    if (!bc) return ok(null); var id = TAB + Date.now(), L = [], f = function (e) { if (e.data && e.data.k === 'me' && e.data.id === id) L.push(e.data); };
    bc.addEventListener('message', f); bc.postMessage({ k: 'who', to: 'shigoro', id: id });
    setTimeout(function () { bc.removeEventListener('message', f); ok(L.sort(function (a, b) { return b.at - a.at; })[0] || null); }, 300);
  });
}
function hand(n, tab) {
  return new Promise(function (ok) {
    var end = function (v) { clearTimeout(t); bc.removeEventListener('message', f); ok(v); }, f = function (e) { if (e.data && e.data.k === 'got' && e.data.n === n) end(true); }, t = setTimeout(function () { end(false); }, 1500);
    bc.addEventListener('message', f); bc.postMessage({ k: 'go', to: 'shigoro', tab: tab, n: n });
  });
}
function openTab() { return window.open(new URL('../shigoro/', location.href).href, '_blank'); }

/* ---------- 送る ---------- */
function send(body) {
  body.pj = pj();
  if (HOST) {
    return HOST.shgHas().then(function (has) {
      if (!has) return toast('Shigoro のデスクトップ版が見つかりません。Shigoro を一度起動してから、もう一度お試しください');
      return HOST.shgSend(body).then(function () { return HOST.shgOpen().then(function () { toast('Shigoro に送りました'); }, function () { toast('送りました。Shigoro を開くと表示されます'); }); });
    }).catch(function (e) { toast('Shigoro に送れませんでした：' + e); });
  }
  return findTab().then(function (t) {
    var row = { to: 'shigoro', tab: t ? t.tab : '', at: Date.now(), body: body };
    return tx(function (s, o) { var r = s.add(row); r.onsuccess = function () { o.v = r.result; }; }).then(function (n) {
      if (!t) return false;
      return hand(n, t.tab).then(function (ok) { if (ok) return true; row.tab = ''; return tx(function (s) { var r = s.get(n); r.onsuccess = function () { if (r.result) s.put(row, n); }; }).then(function () { return false; }); });
    });
  }).then(function (ok) {
    if (ok) return toast('開いている Shigoro のタブに送りました');
    if (!openTab()) dlg('Shigoro に送りました', '<p class="mu" style="margin:0 0 12px">Shigoro を開くと表示されます。</p>', btn('閉じる', 'dlgNo', '', 'sec') + btn('Shigoro を開く', 'shgTab', '', 'pri'), 420);
  }).catch(function (e) { toast('Shigoro に送れませんでした：' + (e && e.message || e)); });
}
function pic(at, skip) { return picOf(P, at, skip, HOST ? function (m) { return m.missing ? '' : m.proxyPath || m.path || ''; } : null); }
/** 曲を開く。クリップからなら、その位置に映像を合わせる */
function edit(v) {
  var a = String(v).split('|'), m = M(a[0]), c = a[1] ? C(a[1]) : P.clips.filter(function (x) { return x.m === a[0]; }).sort(function (x, y) { return x.start - y.start; })[0];
  if (!m || !m.shg) return; if (m.loading) return toast('読み込みが完了するまでお待ちください'); if (HOST && (m.missing || !m.path)) return toast('曲のファイルが見つかりません');
  stopAll(); send({ type: 'edit', m: m.id, path: HOST ? m.path : undefined, pic: c ? pic(Math.max(0, c.start - c.in), m.shg) : null });
}
/** 映像だけを渡す。イン点があれば、そこを曲の頭にする */
function sendPic() {
  var p = pic(P.pin != null ? P.pin : 0, ''); if (!p) return toast('タイムラインに映像がありません');
  stopAll(); send({ type: 'pic', pic: p });
}
function sendMidi() {
  var t = songOfMidi(P); if (!t) return toast('MIDI クリップがありません');
  stopAll(); send({ type: 'song', text: t, pic: pic(0, '') });
}

/* ---------- 受け取る ---------- */
/** 入れ替えた素材（元に戻すで使う）と、[前, 後] の組。ファイルは、次にプロジェクトを開いたときに、使わなくなったほうを削除する */
var OLD = {}, PAIR = [];
function takeOut(m) { OLD[m.id] = m; P.media = P.media.filter(function (x) { return x !== m; }); }
function retire(was, m) {
  PAIR.push([was.id, m.id]); takeOut(was);
  if (!HOST) IDB.get('kv', 'retired').then(function (L) { IDB.put('kv', 'retired', (Array.isArray(L) ? L : []).concat([was.id, m.id])); });
}
/** 元に戻した・やり直したとき：クリップが使うほうの素材だけを、一覧に出す */
function revive() {
  var add = function (L) { (L || []).forEach(function (c) { if (c.m && OLD[c.m] && !M(c.m)) P.media.push(OLD[c.m]); }); };
  add(P.clips); (P.seqs || []).forEach(function (s) { add(s.clips); });
  PAIR.forEach(function (q) { var a = M(q[0]), b = M(q[1]); if (!a || !b) return; var x = isUsed(a), y = isUsed(b); if (x !== y) { takeOut(x ? b : a); if (S.media === (x ? b : a).id) S.media = (x ? a : b).id; } });
}
/** プロジェクトを開いたとき：入れ替えて使わなくなったファイルを削除する（ブラウザ版） */
export function sweepRetired(o) {
  OLD = {}; PAIR = []; return IDB.get('kv', 'retired').then(function (L) {
    if (!Array.isArray(L) || !L.length) return; var use = {}; (o.media || []).forEach(function (m) { use[m.id] = 1; });
    L.forEach(function (id) { if (!use[id]) IDB.del('files', id); }); IDB.put('kv', 'retired', []);
  }).catch(function () { });
}
function found(id) { var L = P.media.filter(function (m) { return m.shg === id; }); return L.filter(isUsedHere)[0] || L.filter(isUsed)[0] || L[L.length - 1] || null; }
/** 読み込みが終わるまで待つ。読めなければ null */
function ready(m, f) { if (!M(m.id)) return f(null); if (m.loading) return setTimeout(function () { ready(m, f); }, 150); f(m); }
function got(o) {
  return new Promise(function (ok) {
    if (!o || o.type !== 'song' || !o.id) return ok();
    var id = String(o.id), was = o.fresh ? null : found(id), here = pj();
    var each = function (m) {
      m.shg = id; m.src = 'Shigoro';
      if (was) { ['n', 'c', 'cSet', 'bin', 'r', 'ho', 'pm', 'ex', 'line', 'sr', 'rate'].forEach(function (k) { if (was[k] !== undefined) m[k] = was[k]; }); } else { m.n = String(o.name || m.n); m.r = 'own'; }
    };
    var done = function (added) {
      var m = added && added[0]; if (!m) return ok();
      ready(m, function (x) {
        if (!x) return ok(); if (was && !M(was.id)) was = null;
        if (was) put(was, m); else add(m, o, here && o.pj === here); ok();
      });
    };
    if (HOST) importPaths([o.path], each, done); else importFiles([o.file], each, done);
  });
}
function put(was, m) {
  mark(); var r = swapSong(P.clips, was, m), len = r.len, n = r.n;
  mapOthers(P, function (L) { var q = swapSong(L, was, m); n += q.n; len += q.len; return L; });
  var i = P.media.indexOf(was); retire(was, m); P.media = P.media.filter(function (x) { return x !== m; }); P.media.splice(i, 0, m);
  Object.keys(E.els).forEach(function (id) { var c = C(id); if (c && c.m === m.id) dropEl(id); });
  if (S.src === was.id) S.src = m.id; S.media = m.id; changed();
  toast('「' + m.n + '」を新しくしました' + (len ? '。曲の長さに合わせて、クリップ ' + len + ' 件の長さを変えました' : n ? '（クリップ ' + n + ' 件）' : ''));
}
function add(m, o, same) {
  if (o.at == null || !same) { draw(); return toast('Shigoro から「' + m.n + '」を読み込みました'); }
  var at = Math.max(0, +o.at || 0); mark(); var tr = freeAudio(at, at + m.d) || (addTrack('a') || {}).id; placeMedia(m, tr, at, 0, m.d, false); changed();
  toast('Shigoro から「' + m.n + '」を読み込み、' + tr + ' の ' + tc(at) + ' に置きました');
}
var line = Promise.resolve();
function all(L) { (L || []).forEach(function (o) { line = line.then(function () { return got(o); }).catch(function (e) { toast('Shigoro から受け取れませんでした：' + (e && e.message || e)); }); }); }

/** 手で読み込んだ WAV に曲が入っていれば、印を付ける（ブラウザ版） */
export function tagSong(m, f) { if (m.shg || !/\.wav$/i.test(f.name || '')) return; songInWav(f).then(function (t) { var id = linkOf(t); if (id && M(m.id)) { m.shg = id; saveP(); draw(); } }).catch(function () { }); }

/* ---------- メニュー ---------- */
export function shgItems(m, cid) { return m && m.shg ? [['Shigoro で編集', 'shgEdit@' + m.id + (cid ? '|' + cid : '')]] : []; }
export var shgPicItem = ['Shigoro に映像を送る', 'shgPic'];

/** プロジェクトを開いたあとに呼ぶ */
export function initShigoro() {
  Object.assign(ACT, { shgEdit: edit, shgPic: sendPic, shgMidi: sendMidi, shgTab: function () { close(); openTab(); } });
  onRestore.push(revive);
}
export function startShigoro() {
  if (HOST) {
    if (!HOST.shgTake) return; var busy = false, poll = function () { if (busy || !pj()) return; busy = true; HOST.shgTake().then(all, function () { }).then(function () { busy = false; }); };
    window.addEventListener('focus', poll); setInterval(poll, 2500); poll(); return;
  }
  if (!('BroadcastChannel' in window)) return; bc = new BroadcastChannel('yahibo-link'); window.addEventListener('focus', function () { seen = Date.now(); });
  bc.addEventListener('message', function (e) {
    var d = e.data; if (!d || d.to !== ME) return;
    if (d.k === 'who') bc.postMessage({ k: 'me', id: d.id, tab: TAB, pj: pj(), name: P.name || '', at: seen });
    else if (d.k === 'go' && d.tab === TAB) takeRows(d.n).then(function (L) { if (L.length) { bc.postMessage({ k: 'got', n: d.n }); all(L); } }, function () { });
  });
  takeRows().then(all, function () { });
}
