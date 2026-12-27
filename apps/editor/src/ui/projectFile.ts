// @ts-nocheck
/* ================================================================
   ブラウザ版：プロジェクトをファイルに保存する・ファイルから開く
   1 つのファイル（プロジェクト名.matsuko。中身は zip）に、プロジェクト（project.json）と、読み込んだ素材のファイル（media/）をそのまま入れる。
   ほかの PC・タブレットのブラウザで開くと、素材ごと元どおりになる。
   - zip は圧縮しない形（素材の動画・音声はもともと圧縮されているため）。素材は読み出しながら CRC だけ計算し、中身はコピーしない（大きな動画でもメモリを使いすぎない）
   - ブラウザ版では 4GB を超えるファイルは作れない（デスクトップ版は ZIP64 で作る。開くのはどちらも読める）
   - デスクトップ版（src-tauri/src/package.rs）と同じ形なので、互いに開ける
   ================================================================ */
import { fullFile } from './cloudLight';
import { lightOf } from '../core/cloudLight';
import { seqOf } from '../core/nest';
import { webFromFile, webDbOf } from './webProjects';
import { P, migrate } from './project';
import { S } from './state';
import { IDB, saveP } from './store';
import { ask, resetProject, toast } from './menus';
import { DL, saveJob } from './exporter';
import { projName } from './desktop';
import { D } from './data';
import { IOS } from './engine';
import { bytes, progressHide, progressSet, progressShow } from './progressDlg';
import { typed } from '../core/mime';

var FORMAT = 1;

/* ---------- CRC-32 ---------- */
var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crcBytes(crc, b) { for (var i = 0; i < b.length; i++) crc = CRC[(crc ^ b[i]) & 255] ^ (crc >>> 8); return crc; }
/** ファイルを少しずつ読みながら CRC を求める */
function crcBlob(blob, onBytes) {
  if (blob.stream) {
    var r = blob.stream().getReader(), crc = 0xffffffff;
    return (function next() { return r.read().then(function (x) { if (x.done) return (crc ^ 0xffffffff) >>> 0; crc = crcBytes(crc, x.value); if (onBytes) onBytes(x.value.length); return next(); }); })();
  }
  return blob.arrayBuffer().then(function (a) { if (onBytes) onBytes(a.byteLength); return (crcBytes(0xffffffff, new Uint8Array(a)) ^ 0xffffffff) >>> 0; });
}

/* ---------- zip を作る（圧縮なし） ---------- */
function u16(v) { return [v & 255, (v >>> 8) & 255]; }
function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
function dosTime(d) { return [((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff, (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff]; }
function makeZip(entries) {
  var enc = new TextEncoder(), parts = [], cen = [], off = 0, now = dosTime(new Date());
  entries.forEach(function (e) {
    var name = enc.encode(e.name), size = e.blob.size;
    var common = [].concat(u16(20), u16(0x0800), u16(0), u16(now[0]), u16(now[1]), u32(e.crc), u32(size), u32(size), u16(name.length), u16(0));
    var local = new Uint8Array([].concat(u32(0x04034b50), common));
    parts.push(local, name, e.blob);
    cen.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), common, u16(0), u16(0), u16(0), u32(0), u32(off))), name);
    off += local.length + name.length + size;
  });
  var cenSize = cen.reduce(function (a, b) { return a + b.length; }, 0);
  if (off + cenSize > 0xfffffff0) throw new Error('4GB を超えるため保存できません');
  var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cenSize), u32(off), u16(0)));
  return new Blob(parts.concat(cen, [end]), { type: 'application/zip' });
}

/* ---------- zip を読む ---------- */
function readU(dv, o, n) { return n === 2 ? dv.getUint16(o, true) : n === 8 ? dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 4294967296 : dv.getUint32(o, true); }
var FF = 0xffffffff;
function unzip(file) {
  var tail = Math.min(file.size, 65557 + 76), base = file.size - tail;
  return file.slice(base).arrayBuffer().then(function (ab) {
    var dv = new DataView(ab), e = -1;
    for (var i = ab.byteLength - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Matsuko Editor のプロジェクトファイルではありません');
    var n = readU(dv, e + 10, 2), cs = readU(dv, e + 12, 4), co = readU(dv, e + 16, 4);
    /* ZIP64（デスクトップ版で 4GB を超える素材を入れたとき）：すぐ前の「ZIP64 の終わり」の場所から読み直す */
    var z64 = e - 20 >= 0 && dv.getUint32(e - 20, true) === 0x07064b50 ? Promise.resolve(readU(dv, e - 12, 8)) : null;
    return (z64 || Promise.resolve(null)).then(function (zo) {
      if (zo == null) return;
      return file.slice(zo, zo + 56).arrayBuffer().then(function (b) { var d = new DataView(b); if (d.getUint32(0, true) !== 0x06064b50) return; n = readU(d, 32, 8); cs = readU(d, 40, 8); co = readU(d, 48, 8); });
    }).then(function () { return file.slice(co, co + cs).arrayBuffer(); }).then(function (cb) {
      var c = new DataView(cb), p = 0, out = [], dec = new TextDecoder();
      for (var k = 0; k < n; k++) {
        if (c.getUint32(p, true) !== 0x02014b50) throw new Error('ファイルが壊れています');
        var method = readU(c, p + 10, 2), size = readU(c, p + 20, 4), usize = readU(c, p + 24, 4), nl = readU(c, p + 28, 2), xl = readU(c, p + 30, 2), cl = readU(c, p + 32, 2), lo = readU(c, p + 42, 4);
        /* ZIP64 の追加情報（0x0001）：値が 0xffffffff のものだけ、この順に入っている */
        if (size === FF || usize === FF || lo === FF) {
          var x = p + 46 + nl, xe = x + xl;
          while (x + 4 <= xe) { var id = readU(c, x, 2), len = readU(c, x + 2, 2), q = x + 4;
            if (id === 1) { if (usize === FF) { usize = readU(c, q, 8); q += 8; } if (size === FF) { size = readU(c, q, 8); q += 8; } if (lo === FF) { lo = readU(c, q, 8); } break; }
            x += 4 + len; }
        }
        out.push({ name: dec.decode(new Uint8Array(cb, p + 46, nl)), method: method, size: size, lo: lo });
        p += 46 + nl + xl + cl;
      }
      /* クラウドから：中身の場所は、まとめて受けるときに読む（openRemote） */
      if (file.lazy) {
        var by = out.slice().sort(function (a, b) { return a.lo - b.lo; });
        by.forEach(function (x, i) { x.end = i + 1 < by.length ? by[i + 1].lo : co; });
        return out;
      }
      /* 中身の場所：それぞれのローカルヘッダーの長さを読む */
      return Promise.all(out.map(function (x) {
        return file.slice(x.lo, x.lo + 30).arrayBuffer().then(function (h) { var d = new DataView(h); x.data = x.lo + 30 + d.getUint16(26, true) + d.getUint16(28, true); return x; });
      }));
    });
  }).then(function (list) {
    var map = {}; list.forEach(function (x) { map[x.name] = x; });
    return { list: list, map: map, blob: function (x) { if (x.method !== 0) throw new Error('圧縮されたファイルは開けません（Matsuko Editor で保存したファイルを選んでください）'); return file.slice(x.data, x.data + x.size); } };
  });
}

function safe(s) { return String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80); }

/** いまのプロジェクトを、素材ごと 1 つのファイルにまとめる（{ name, blob }） */
/** プロジェクトファイル（.matsuko）を作る：{ name, blob }（OneDrive への保存でも使う：onedrive.ts） */
/** cm：クラウドに置いた素材（素材の ID → { pv, id, n, size }）。その素材はファイルに入れない（差分の保存：onedrive.ts） */
export function buildProjectFile(cm) { return buildFile(cm || null); }
/** クラウドの素材を受け取る（onedrive.ts が入れる）：(pv, id) → Blob */
/** list：クラウドに置いてある素材の一覧（(pv) → 名前ごと）。light：軽い版を探す（cloudLight.ts） */
export var CM = { get: null, list: null, light: null };
/** クラウドに置いた素材（m.cm）を受け取り、zip の中の素材と同じように読めるようにする */
function cmFill(o, z, src) {
  var files = o.meta.files || (o.meta.files = {}), blobs = {}, db = src ? webDbOf(src) : null;
  var L = (o.project.media || []).filter(function (m) { return m.cm && m.cm.id && !(files[m.id] && z.map[files[m.id]]); });
  if (!L.length) return Promise.resolve(z);
  if (!CM.get) return Promise.reject(new Error('クラウドに接続してから開いてください'));
  /* 素材は 3 つずつ同時に受け取る（1 つずつより速い） */
  var reused = 0, done = 0, next = 0, LT = {}, nl = 0;
  function one(m) {
    var lt = LT[m.id]; delete m.clt;
    return Promise.resolve(db ? oldFile(db, m.id) : null).then(function (b) {
      if (b && (!m.cm.size || b.size === m.cm.size)) { reused++; return b; }
      if (lt && b && b.size === lt.size) { reused++; m.clt = lightRef(m); return b; }
      progressShow('素材を受け取っています', m.f || m.n || ''); progressSet(done / L.length, '素材 ' + (done + 1) + '／' + L.length + '：' + (m.f || m.n || ''));
      if (!lt) return CM.get(m.cm.pv, m.cm.id);
      /* 軽い版を受け取れなければ、元を受け取る */
      return CM.get(lt.pv, lt.id).then(function (x) { if (x.size !== lt.size) throw new Error('size'); nl++; m.clt = lightRef(m); return new File([x], 'light.mp4', { type: 'video/mp4' }); }).catch(function () { delete m.clt; return CM.get(m.cm.pv, m.cm.id); });
    }).then(function (b) { var k = 'cm/' + m.id; blobs[k] = b; files[m.id] = k; z.map[k] = { name: k, method: 0, size: b.size }; done++; progressSet(done / L.length); });
  }
  function worker() { if (next >= L.length) return Promise.resolve(); var m = L[next++]; return one(m).then(worker); }
  return (CM.light ? CM.light(L) : Promise.resolve({})).then(function (o) {
    LT = o; var W = []; for (var w = 0; w < Math.min(3, L.length); w++) W.push(worker());
    return Promise.all(W);
  }).then(function () {
    progressHide();
    if (nl) setTimeout(function () { toast(nl + ' 件の動画を、軽い版で受け取りました。書き出すときは元の動画を使います'); }, 3000); else if (reused) toast('前に開いたときの素材を ' + reused + ' 件使いました');
    return { map: z.map, blob: function (x) { return blobs[x.name] || z.blob(x); } };
  }, function (e) { progressHide(); throw e; });
}
function lightRef(m) { return { pv: m.cm.pv, id: m.cm.id, n: m.cm.n || '', size: m.cm.size }; }
function buildFile(cm) {
  var name = safe(projName() || (P.sample ? D.title : '無題のプロジェクト')) || 'project';
  var proj = JSON.parse(JSON.stringify(P, function (k, v) { return k === 'url' || k === 'loading' || k === 'clt' ? undefined : v; }));
  var files = P.media.filter(function (m) { return m.file && !(cm && cm[m.id]); });
  proj.media.forEach(function (m) { if (cm && cm[m.id]) m.cm = cm[m.id]; else delete m.cm; });
  /* 手元にあるのが軽い版なら、元を受け取ってから入れる（1 つずつ） */
  var full = files.reduce(function (q, m) { return q.then(function () { return m.clt || m.cm ? IDB.get('files', m.id) : null; }).then(function (b) { var r = b && b.arrayBuffer && lightOf(m, b.size); return r ? fullFile(m, r) : null; }); }, Promise.resolve());
  return full.then(function () { return Promise.all(files.map(function (m) { return IDB.get('files', m.id).then(function (b) { return b && b.arrayBuffer ? { m: m, b: b } : null; }); })); }).then(function (L) { /* ない素材では b が true になる */
    L = L.filter(Boolean);
    /* 進み具合：素材を読み終えたバイト数 */
    var total = L.reduce(function (a, x) { return a + x.b.size; }, 0), done = 0;
    var entries = [], seq = Promise.resolve();
    L.forEach(function (x, i) {
      seq = seq.then(function () { progressSet(total ? done / total : 0, '素材 ' + (i + 1) + '／' + L.length + '：' + (x.m.f || x.m.n) + '（' + bytes(x.b.size) + '）'); return crcBlob(x.b, function (n) { done += n; progressSet(total ? done / total : 1); }); })
        .then(function (crc) { entries.push({ name: 'media/' + x.m.id + '_' + safe(x.m.f || x.m.n), blob: x.b, crc: crc, id: x.m.id }); });
    });
    return seq.then(function () {
      var meta = { app: 'Matsuko Editor', format: FORMAT, saved: new Date().toISOString(), files: {} };
      entries.forEach(function (e) { meta.files[e.id] = e.name; });
      var json = new Blob([JSON.stringify({ meta: meta, project: proj })], { type: 'application/json' });
      return crcBlob(json).then(function (crc) { return { name: name, blob: makeZip([{ name: 'project.json', blob: json, crc: crc }].concat(entries)) }; });
    });
  });
}

/* ---------- 保存先のファイル（Chrome・Edge など、ファイルに直接書けるブラウザ） ----------
   「名前を付けて保存」で選んだファイル（または開いたファイル）を覚えておき、「保存」でそのファイルに上書きする。
   プロジェクトごとの印（P.saveId）と一緒にこのブラウザに覚える。ファイルに書けないブラウザ（iPad の Safari・Claude の Artifact の中など）は、毎回ダウンロードする */
var TARGET = null; // { id, h }
function canPick() { try { return typeof window.showSaveFilePicker === 'function' && window.self === window.top; } catch (e) { return false; } }
function target() {
  if (TARGET && TARGET.id === P.saveId) return Promise.resolve(TARGET.h);
  return IDB.get('kv', 'saveTarget').then(function (r) { if (r && r.id && r.id === P.saveId && r.h) { TARGET = r; return r.h; } return null; }).catch(function () { return null; });
}
function remember(h) { if (!P.saveId) P.saveId = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); TARGET = { id: P.saveId, h: h }; try { IDB.put('kv', 'saveTarget', TARGET); } catch (e) {} }
var FILE_TYPES = [{ description: 'Matsuko Editor のプロジェクト', accept: { 'application/x-matsuko-project': ['.matsuko'] } }];

/** 保存（asNew：名前を付けて保存。保存先を選び直す） */
export function saveProjectFile(asNew) {
  if (P.media.some(function (m) { return m.loading; })) return toast('素材の読み込みが完了してから保存してください');
  saveP();
  if (!canPick()) { progressShow('プロジェクトを保存しています'); return buildFile().then(function (r) { progressHide(); download(r.name, r.blob); }).catch(fail); }
  /* 保存先は、押した直後（ブラウザの許可が要るため）に決めてから、中身を作る */
  var name = safe(projName() || (P.sample ? D.title : '無題のプロジェクト')) || 'project';
  (asNew ? Promise.resolve(null) : target()).then(function (h) {
    if (h) return (h.requestPermission ? h.requestPermission({ mode: 'readwrite' }) : Promise.resolve('granted')).then(function (st) { return st === 'granted' ? h : null; });
    return null;
  }).then(function (h) {
    return h || window.showSaveFilePicker({ suggestedName: name + '.matsuko', types: FILE_TYPES }).then(function (nh) { remember(nh); saveP(); return nh; });
  }).then(function (h) {
    progressShow('プロジェクトを保存しています', h.name);
    return buildFile().then(function (r) { progressSet(1, 'ファイルに書き込んでいます…'); return h.createWritable().then(function (w) { return w.write(r.blob).then(function () { return w.close(); }); }); })
      .then(function () { progressHide(); toast('「' + h.name + '」に保存しました'); });
  }).catch(function (e) { if (e && e.name === 'AbortError') return; fail(e); });
}
function fail(e) { progressHide(); toast('保存できませんでした：' + (e && e.message || e)); }

/* 保存：Claude の Artifact の中では、独自の拡張子（.matsuko）が断られることがあるので、そのときは .matsuko.zip にして保存し直す */
function download(name, blob) {
  if (DL) {
    DL.save({ filename: name + '.matsuko', data: blob }).then(function (r) { if (r && r.status === 'saved') toast('保存しました'); }).catch(function (e) {
      var c = e && e.code; if (c === 'declined') return;
      if (c === 'rejected_extension') return DL.save({ filename: name + '.matsuko.zip', data: blob }).then(function (r) { if (r && r.status === 'saved') toast('保存しました（このページでは .matsuko.zip になります。そのまま開けます）'); }).catch(function () { toast('このページでは保存できませんでした'); });
      toast(c === 'rate_limited' ? 'しばらく待ってから再度実行してください' : 'このページでは保存できませんでした');
    });
    return;
  }
  saveJob({ n: name + '.matsuko', blob: blob, url: URL.createObjectURL(blob) });
}

/** ファイルを選んで、プロジェクトを開く（このブラウザの新しいプロジェクトとして） */
export function openProjectFile() {
  /* ファイルに直接書けるブラウザは、開いたファイルを保存先として覚える（「保存」でそのファイルに上書き） */
  if (canPick() && typeof window.showOpenFilePicker === 'function') {
    window.showOpenFilePicker({ types: FILE_TYPES.concat([{ description: 'zip', accept: { 'application/zip': ['.zip'] } }]) }).then(function (hs) {
      var h = hs && hs[0]; if (h) return h.getFile().then(function (f) { loadFile(f, /\.matsuko$/i.test(h.name) ? h : null); });
    }).catch(function (e) { if (!e || e.name !== 'AbortError') toast('開けませんでした：' + (e && e.message || e)); });
    return;
  }
  var i = document.createElement('input'); i.type = 'file';
  /* iPad・iPhone は種類を付けると選べなくなることがあるので付けない */
  if (!IOS) i.accept = '.matsuko,.zip';
  i.style.display = 'none'; document.body.appendChild(i);
  i.addEventListener('change', function () { var f = i.files && i.files[0]; i.remove(); if (f) loadFile(f); });
  i.click();
}
/* ---------- クラウドから開く（ブラウザ版）：ファイルを丸ごと受けず、必要な部分だけ読む ----------
   - zip の目次と project.json だけを先に読み、素材は 1 つずつ受ける（大きなファイルを丸ごとメモリに置かない。iPad の Safari で読めなくなるのを防ぐ）
   - 前に同じファイルを開いたプロジェクトがこのブラウザにあれば、その素材（同じ ID・同じ大きさ）をそのまま使い、受けない
   o：{ name, size, src, range(a, b)→ArrayBuffer, part(a, b)→Blob } */
function oldFile(db, id) {
  return new Promise(function (ok) {
    if (!db || !window.indexedDB) return ok(null);
    var q; try { q = indexedDB.open(db); } catch (e) { return ok(null); }
    q.onerror = function () { ok(null); };
    q.onupgradeneeded = function () { try { q.transaction.abort(); } catch (e) { } ok(null); };
    q.onsuccess = function () {
      var d = q.result;
      try { var r = d.transaction('files').objectStore('files').get(id); r.onsuccess = function () { d.close(); ok(r.result || null); }; r.onerror = function () { d.close(); ok(null); }; } catch (e) { d.close(); ok(null); }
    };
  });
}
export function openRemote(o, after) {
  progressShow('プロジェクトを読んでいます', o.name); progressSet(null);
  /* 通信の回数を減らす：小さいファイルは 1 回で全部受け、大きいファイルは終わりの 1 MB（目次）をまとめて受ける */
  var HEAD = o.size <= 8 * 1048576 ? 0 : o.size - 1048576, tailP = null;
  function read(a, b) {
    if (a < HEAD) return o.range(a, b);
    if (!tailP) tailP = o.range(HEAD, o.size);
    return tailP.then(function (ab) { return ab.slice(a - HEAD, b - HEAD); });
  }
  function part(a, b) { return a < HEAD ? o.part(a, b) : read(a, b).then(function (ab) { return new Blob([ab]); }); }
  var R = { size: o.size, lazy: true, slice: function (a, b) { return { arrayBuffer: function () { return read(a, b == null ? o.size : Math.min(b, o.size)); } }; } };
  function dataAt(ab, at) { var d = new DataView(ab, at, 30); return at + 30 + d.getUint16(26, true) + d.getUint16(28, true); }
  var z, pj, blobs = {};
  return unzip(R).then(function (zz) {
    z = zz; var x = z.map['project.json']; if (!x) throw new Error('Matsuko Editor のプロジェクトファイルではありません');
    if (x.method !== 0) throw new Error('圧縮されたファイルは開けません');
    return read(x.lo, x.end).then(function (ab) { var p = dataAt(ab, 0); return ab.slice(p, p + x.size); });
  }).then(function (ab) {
    pj = JSON.parse(new TextDecoder().decode(ab));
    if (!pj || !pj.project || !pj.meta || pj.meta.app !== 'Matsuko Editor') throw new Error('Matsuko Editor のプロジェクトファイルではありません');
    var files = pj.meta.files || {}, db = webDbOf(o.src);
    var L = (pj.project.media || []).map(function (m) { var e = files[m.id] && z.map[files[m.id]]; return e && e.method === 0 ? { id: m.id, e: e, n: m.f || m.n || e.name } : null; }).filter(Boolean);
    var total = L.reduce(function (a, x) { return a + x.e.size; }, 0), done = 0, reused = 0, seq = Promise.resolve();
    /* 前に開いたときの素材を先に調べ、残りを、ファイルの中で隣り合うものごとにまとめて受ける（1 回に 32 MB まで） */
    var need = [], n = 0;
    L.forEach(function (x) {
      seq = seq.then(function () { return oldFile(db, x.id); }).then(function (b) {
        if (b && b.size === x.e.size) { blobs[x.e.name] = b; reused++; done += x.e.size; } else need.push(x);
      });
    });
    return seq.then(function () {
      need.sort(function (a, b) { return a.e.lo - b.e.lo; });
      var G = [];
      need.forEach(function (x) { var g = G[G.length - 1]; if (g && g.b === x.e.lo && x.e.end - g.a <= 32 * 1048576) { g.b = x.e.end; g.L.push(x); } else G.push({ a: x.e.lo, b: x.e.end, L: [x] }); });
      var s2 = Promise.resolve();
      G.forEach(function (g) {
        s2 = s2.then(function () {
          var x = g.L[0];
          progressShow('素材を受け取っています', o.name);
          progressSet(total ? done / total : 0, '素材 ' + (reused + n + 1) + '／' + L.length + '：' + x.n + '（' + bytes(g.b - g.a) + '）');
          return part(g.a, g.b);
        }).then(function (b) {
          return Promise.all(g.L.map(function (x) {
            var at = x.e.lo - g.a;
            return b.slice(at, at + 30).arrayBuffer().then(function (h) { var p = at + dataAt(h, 0), c = b.slice(p, p + x.e.size); if (c.size !== x.e.size) throw new Error('素材を受け取れませんでした'); blobs[x.e.name] = c; done += x.e.size; n++; });
          }));
        });
      });
      return s2.then(function () { return reused; });
    });
  }).then(function (reused) {
    progressHide();
    var zf = { map: z.map, blob: function (x) { if (!blobs[x.name]) throw new Error('素材を受け取れませんでした'); return blobs[x.name]; } };
    return cmFill(pj, zf, o.src).then(function (z2) { return { reused: reused, z: z2 }; });
  }).then(function (r) {
    var nm = (pj.project && pj.project.name) || o.name.replace(/\.(matsuko|zip)$/i, '');
    return new Promise(function (ok) { webFromFile(nm, function () { apply(pj, r.z); if (r.reused) toast('前に開いたときの素材を ' + r.reused + ' 件使いました'); if (after) after(); ok(true); }); });
  }, function (e) { progressHide(); throw e; });
}
/** ファイル（File）から、このブラウザの新しいプロジェクトとして開く。after：開いたあと（onedrive.ts） */
/** quiet：確かめずに開く（チームで共有したプロジェクトを読み込み直すとき） */
export function openProjectBlob(f, after, quiet) { loadFile(f, null, after, quiet); }
function loadFile(f, handle, after, quiet) {
  progressShow('プロジェクトファイルを読んでいます', f.name); progressSet(null);
  unzip(f).then(function (z) {
    progressHide();
    var pj = z.map['project.json']; if (!pj) throw new Error('Matsuko Editor のプロジェクトファイルではありません');
    return z.blob(pj).text().then(function (t) {
      var o = JSON.parse(t); if (!o || !o.project || !o.meta || o.meta.app !== 'Matsuko Editor') throw new Error('Matsuko Editor のプロジェクトファイルではありません');
      /* このブラウザの新しいプロジェクトとして開く（今のプロジェクトは「プロジェクトを開く」の一覧に残る：webProjects.ts） */
      var nm = (o.project && o.project.name) || f.name.replace(/\.(matsuko|zip)$/i, '');
      var go = function () { cmFill(o, z, '').then(function (z2) { webFromFile(nm, function () { apply(o, z2); if (after) after(); if (handle) { remember(handle); saveP(); } }); }, function (e) { toast('開けませんでした：' + (e && e.message || e)); }); };
      if (quiet) go(); else ask('プロジェクトを開く', '「' + f.name + '」を、このブラウザの新しいプロジェクトとして開きます。', '開く', go);
    });
  }).catch(function (e) { progressHide(); toast('開けませんでした：' + (e && e.message || e)); });
}
function apply(o, z) {
  var np = migrate(o.project), files = o.meta.files || {}, put = [];
  np.media.forEach(function (m) {
    var x = files[m.id] && z.map[files[m.id]];
    /* デスクトップ版で保存したファイル：素材は PC のファイル（path）なので、ブラウザ版の素材（file）として入れ直す */
    if (x && !m.file) { m.file = 1; ['path', 'rel', 'proxyPath', 'missing', 'job'].forEach(function (k) { delete m[k]; }); }
    if (!m.file || !x) return;
    var b = z.blob(x), file = typed(new File([b], m.f || m.n || 'media', { type: b.type || '' }), m.f || m.n || 'media');
    m.url = URL.createObjectURL(file); put.push([m.id, file]);
  });
  /* ファイルが見つからなかった素材は外す（タイムラインのクリップも） */
  var lost = np.media.filter(function (m) { return (m.file || m.path) && !m.url; }).length;
  np.media = np.media.filter(function (m) { return m.url || !m.file && !m.path; });
  var ids = {}; np.media.forEach(function (m) { ids[m.id] = 1; });
  np.clips = (np.clips || []).filter(function (c) { return !c.m || ids[c.m] || seqOf(c.m); });
  resetProject(np);
  S.sel = [];
  /* 素材をこのブラウザに入れる（大きな動画は時間がかかるので、1 つずつ入れて進み具合を出す） */
  var total = put.reduce(function (a, p) { return a + p[1].size; }, 0), done = 0, seq = Promise.resolve();
  if (put.length) progressShow('プロジェクトを開いています');
  put.forEach(function (p, i) {
    seq = seq.then(function () { progressSet(total ? done / total : 0, '素材 ' + (i + 1) + '／' + put.length + '：' + p[1].name + '（' + bytes(p[1].size) + '）'); return IDB.put('files', p[0], p[1]); })
      .then(function () { done += p[1].size; progressSet(total ? done / total : 1); });
  });
  seq.then(function () { progressHide(); toast('プロジェクトを開きました' + (lost ? '（' + lost + ' 件の素材が見つかりませんでした）' : '')); })
    .catch(function (e) { progressHide(); toast('素材をこのブラウザに保存できませんでした：' + (e && e.message || e)); });
}
