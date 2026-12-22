// @ts-nocheck
/* ================================================================
   チームの変更履歴（docs/next-features-plan.md の「共同作業」C4-2）
   - チームの保存先：保存したときに、素材を除いた写しを、チームのフォルダーの「変更履歴」に置く（前の写しから 10 分以上たったときだけ）
     自動では削除しない。だれが・いつ・名前は、ファイルの説明（description）に入れるので、一覧は 1 回の問い合わせで出せる
   - 個人のクラウドで共有したファイル：持ち主でない人は隣にファイルを作れないので、Google ドライブ・OneDrive が自動で残す版を読む
     （プロジェクトの部分だけを読む。素材は受けない。古い版はクラウドが削除する）
   ================================================================ */
import { P } from './project';
import { S } from './state';
import { OD, odReq, teamWho } from './onedrive';
import { gdReq } from './gdrive';
import { TM, tmHist } from './teamDrive';
import { HX } from './history';
import { slimForSnapshot, summarize } from '../core/history';
import { pkgJsonAt } from '../core/projMedia';

/** 写しを残す間隔 */
export var GAP = 10 * 60 * 1000;
var LAST = {}; /* ファイルごとの、最後の写しの時刻 */
var ERR = '';

function cur() { var c = S.od; return c && c.p === P && c.id && (c.sh || c.pv === 'tm') ? c : null; }
function key(c) { return (c.tm || '') + '/' + c.id; }
function j(r) { return r.json().catch(function () { return {}; }).then(function (o) { if (r.ok) return o; var e = new Error((o.error && o.error.message) || (typeof o.error === 'string' && o.error) || 'HTTP ' + r.status); e.status = r.status; throw e; }); }

/* ---------- 写しを残す（チームの保存先） ---------- */
function pack(o) {
  var b = new Blob([JSON.stringify(o)], { type: 'application/json' });
  return typeof CompressionStream === 'function' ? new Response(b.stream().pipeThrough(new CompressionStream('gzip'))).blob() : Promise.resolve(b);
}
function unpack(blob) {
  return blob.slice(0, 2).arrayBuffer().then(function (a) {
    var v = new Uint8Array(a);
    return new Response(v[0] === 0x1f && v[1] === 0x8b ? blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob).json();
  });
}
function put(pj, fid, kind, snap, sum) {
  var w = teamWho() || {}, at = Date.now();
  return pack({ v: 1, project: snap }).then(function (b) {
    return tmHist(pj).add(fid, { v: 1, at: at, pid: w.pid || '', by: w.name || '', kind: kind, sum: sum }, b);
  }).then(function () { LAST[pj + '/' + fid] = at; ERR = ''; });
}
/** 保存を始めるとき：その時点の写しを取っておく */
function before() { return { p: slimForSnapshot(P), sum: summarize(P) }; }
/** 保存が終わったとき */
function saved(c, s) {
  if (c.pv !== 'tm' || !s) return Promise.resolve();
  var k = key(c), pj = c.tm, fid = c.id;
  if (LAST[k] && Date.now() - LAST[k] < GAP) return Promise.resolve();
  /* ほかの人が残した写しからも間隔をあける */
  return tmHist(pj).last(fid).then(function (at) {
    if (at && Date.now() - at < GAP) { LAST[k] = at; return; }
    return put(pj, fid, 'save', s.p, s.sum);
  }).catch(function (e) { ERR = String(e && e.message || e); });
}

/* ---------- クラウドが残している版（共有したファイル） ---------- */
/** 先頭から、プロジェクトの部分だけを読む。範囲で読めないクラウドでは、必要なところまで受けて止める */
function headJson(get) {
  function read(n) {
    return get(n).then(function (r) {
      if (!r.ok) return j(r);
      if (!r.body) return r.arrayBuffer().then(function (a) { return new Uint8Array(a); });
      var rd = r.body.getReader(), L = [], got = 0;
      return (function step() {
        return rd.read().then(function (x) {
          if (!x.done) { L.push(x.value); got += x.value.length; if (got < n) return step(); rd.cancel().catch(function () { }); }
          var o = new Uint8Array(got), p = 0; L.forEach(function (v) { o.set(v, p); p += v.length; }); return o;
        });
      })();
    });
  }
  function pick(u) { return pkgJsonAt(u.buffer.slice(u.byteOffset, u.byteOffset + u.length)); }
  function parse(u, a) { return JSON.parse(new TextDecoder().decode(u.subarray(a.from, a.from + a.size))).project; }
  return read(1024 * 1024).then(function (u) {
    var a = pick(u); if (!a) throw new Error('このバージョンは読み込めません');
    if (u.length >= a.from + a.size) return parse(u, a);
    return read(a.from + a.size).then(function (v) { if (v.length < a.from + a.size) throw new Error('このバージョンは読み込めません'); return parse(v, a); });
  });
}
function rng(n) { return { headers: { Range: 'bytes=0-' + (n - 1) } }; }
function gdVers(c) {
  var u = '/files/' + encodeURIComponent(c.id) + '/revisions';
  return {
    list: function () {
      var all = [];
      return (function page(t) {
        return gdReq(u + '?pageSize=200&fields=' + encodeURIComponent('nextPageToken,revisions(id,modifiedTime,size,lastModifyingUser/displayName)') + (t ? '&pageToken=' + encodeURIComponent(t) : '')).then(j).then(function (o) { all = all.concat(o.revisions || []); return o.nextPageToken ? page(o.nextPageToken) : all; });
      })('').then(function (L) { return L.map(function (x) { return { id: x.id, at: Date.parse(x.modifiedTime) || 0, by: (x.lastModifyingUser || {}).displayName || '', kind: 'save', size: +x.size || 0 }; }); });
    },
    get: function (id) { return headJson(function (n) { return gdReq(u + '/' + encodeURIComponent(id) + '?alt=media', rng(n)); }); }
  };
}
function odVers(c) {
  var u = (c.sh && c.sh.drive && !c.sh.mine ? '/drives/' + encodeURIComponent(c.sh.drive) : '/me/drive') + '/items/' + encodeURIComponent(c.id) + '/versions';
  var DU = {};
  return {
    list: function () {
      return odReq(u).then(j).then(function (o) { return (o.value || []).map(function (x) { DU[x.id] = x['@microsoft.graph.downloadUrl'] || ''; var by = x.lastModifiedBy || {}; return { id: x.id, at: Date.parse(x.lastModifiedDateTime) || 0, by: (by.user || {}).displayName || '', kind: 'save', size: +x.size || 0 }; }); });
    },
    get: function (id) { return headJson(function (n) { return DU[id] ? fetch(DU[id], rng(n)) : odReq(u + '/' + encodeURIComponent(id) + '/content', rng(n)); }); }
  };
}

/** 変更履歴の画面（history.ts）から使う。チームのプロジェクトでなければ null */
function open() {
  var c = cur(); if (!c || !teamWho()) return null;
  var tm = c.pv === 'tm', H = tm ? tmHist(c.tm) : null, V = tm ? null : c.pv === 'gd' ? gdVers(c) : odVers(c);
  return {
    c: c, err: ERR, name: tm, ro: !!c.ro,
    note: tm ? '' : (c.pv === 'gd' ? 'Google ドライブ' : 'OneDrive ') + 'に残っているバージョンです。古いものは、' + (c.pv === 'gd' ? 'Google ドライブ' : 'OneDrive ') + 'が自動で削除することがあります。',
    /** { L, more }。新しい順 */
    list: function (more) {
      if (tm) return H.list(c.id, more);
      return V.list().then(function (L) { L.sort(function (a, b) { return b.at - a.at; }); if (L[0]) L[0].now = true; return { L: L, more: '' }; });
    },
    get: function (id) { return tm ? H.get(id).then(unpack).then(function (o) { return o.project; }) : V.get(id); },
    rename: function (r, name) { return H.rename(r, name); },
    /** 復元する前の状態を残す */
    before: function () { return tm ? put(c.tm, c.id, 'restore', slimForSnapshot(P), summarize(P)) : Promise.resolve(); }
  };
}
export function init() { HX.team = open; OD.before = before; OD.saved = saved; }
