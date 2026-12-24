// @ts-nocheck
/* ================================================================
   チームの保存先（docs/team-drive-plan.md の段階 2）
   - チームのプロジェクト（Scenario Writer）の管理者がつないだ Google ドライブに、サーバーの中継（/api/p/<id>/gdr）で保存する
   - メンバーは Google にログインしない。Yahibo Studio のログイン（ysw.team）だけで使う
   - 読み書きの処理は gdrive.ts の driveCore と同じ。フォルダーは、プロジェクトごとに 1 つ（appProperties の yteam で見分ける）
   - ブラウザ版（Yahibo Studio のサイトの /editor/）と、デスクトップ版（ログインは yahibo.acct、API はサイト）
   ================================================================ */
import { pjLabel } from '../team/panel';
import { driveCore } from './gdrive';
import { GA, gaInit } from '../core/gauth';
import { SITE } from '../core/site';
import { TEAM } from '../media/cloud';

/* デスクトップ版（Tauri）。desktop.ts を読むと読み込みの順が回るので、ここで直接見る */
var DESK = !!(window as any).__TAURI_INTERNALS__;

var GAPI = 'https://www.googleapis.com';

function who() { var t = null; try { t = JSON.parse(localStorage.getItem(DESK ? 'yahibo.acct' : 'ysw.team') || 'null'); } catch (e) { } return t && t.pid && t.tok ? t : null; }
function base() { if (DESK) return SITE.replace(/\/$/, ''); return /^https?:$/.test(location.protocol) && /\/editor\//.test(location.pathname) ? location.origin : ''; }
/** 使えるか（サイトのブラウザ版かデスクトップ版で、ログインしている） */
export function tmOn() { return !!(base() && who()); }

/** チームのプロジェクトの一覧（{ id, name, store, admin }）。保存先がある・管理者のものだけ */
var LIST = null, LAT = 0;
var LGO = null;
export function tmList(force) {
  if (!tmOn()) return Promise.resolve([]);
  if (LIST && !force && Date.now() - LAT < 30000) return Promise.resolve(LIST);
  /* 同時に呼ばれたら、1 回の通信を分け合う */
  if (LGO) return LGO;
  return LGO = api('projects').then(function (j) {
    LIST = (j.projects || []).filter(function (p) { return p && p.id; }).map(function (p) {
      var r = p.roles || [];
      return { id: p.id, team: p.team || p.id, teamName: p.teamName || p.name || '', name: pjLabel(p) || '無題のプロジェクト', store: p.store || '', admin: r.indexOf('管理者') >= 0, viewer: !r.some(function (x) { return x !== '閲覧者'; }) };
    }).filter(function (p) { return p.store || p.admin; });
    LAT = Date.now();
    /* 素材（media/cloud.ts）でも、保存先のあるチームを使えるようにする */
    TEAM.api = base() + '/api/'; TEAM.who = who; TEAM.list = LIST.filter(function (p) { return p.store; });
    return LIST;
  }).finally(function () { LGO = null; });
}
/** ログインしている人（デスクトップ版の受け取りに使う） */
export function tmWho() { return who(); }
export function tmCached() { return LIST || []; }
function api(path, body) {
  var t = who(); if (!t || !base()) return Promise.reject(new Error('Yahibo Studio にログインしてください'));
  var o = { method: body ? 'POST' : 'GET', headers: { 'x-pid': t.pid, 'x-tok': t.tok }, cache: 'no-store' };
  if (body) { o.headers['content-type'] = 'application/json'; o.body = JSON.stringify(body); }
  return fetch(base() + '/api/' + path, o).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; throw e; } return j; });
  });
}

/* ---------- 中継 ---------- */
var CUR = { pj: '', name: '' };
function cp(p) { return (LIST || []).filter(function (x) { return x.id === p; })[0] || null; }
/** url：API の後ろの部分（/files…）・完全な URL（https://www.googleapis.com/…）・中継の場所（/upload/drive/v3/…） */
function path(url) {
  if (url.indexOf(GAPI) === 0) return url.slice(GAPI.length);
  if (/^\/(upload\/)?drive\//.test(url)) return url;
  return '/drive/v3' + url;
}
function relay(url, o, keep, pj0) {
  o = o || {};
  var t = who(), pj = pj0 || CUR.pj;
  if (!t || !pj) return Promise.reject(new Error('Yahibo Studio にログインしてください'));
  var init = Object.assign({}, o, { headers: Object.assign({ 'x-pid': t.pid, 'x-tok': t.tok }, o.headers || {}), cache: 'no-store' });
  if (keep) init.keepalive = true;
  return fetch(base() + '/api/p/' + encodeURIComponent(pj) + '/gdr?u=' + encodeURIComponent(path(url)), init).then(function (r) {
    if (r.ok || r.status === 308) return r;
    /* サーバー（中継）のエラーは { error: '…' }。Google のエラーは { error: { message } } なので、そのまま返す */
    return r.clone().json().catch(function () { return null; }).then(function (j) {
      if (j && typeof j.error === 'string') { var e = new Error(j.error); e.status = r.status; throw e; }
      return r;
    });
  });
}
/* 読み書きは、チームごとに分ける（ほかのチームの一覧を見ても、開いているファイルのロック・フォルダーを取り違えない） */
var CORES = {};
function core(pj) {
  return CORES[pj] || (CORES[pj] = driveCore({
    /* 中継は回数に上限があるので、1 回に送る量を大きくする（Cloudflare の上限は 100 MB） */
    chunk: 256 * 1024 * 80,
    g: function (url, o) { return relay(url, o, false, pj); },
    put: function (loc, o) { return relay(loc, o, false, pj); },
    loc: function (r) { return r.headers.get('x-gdr-location'); },
    delNow: function (p) { try { relay(p, { method: 'DELETE' }, true, pj).catch(function () { }); } catch (e) { } },
    dirKey: function () { return pj; },
    dirName: function () { return 'Yahibo チーム - ' + ((cp(pj) || {}).name || pj); }
  }));
}
/** ロックを持つあいだ使う、そのチームだけの窓口 */
var ATS = {};
function at(pj) {
  var c = core(pj);
  return ATS[pj] || (ATS[pj] = { id: 'tm', name: TM.name, user: TM.user, readLock: function (n) { return c.readLock(n); }, putLock: function (n, o) { return c.putLock(n, o); }, delLock: function (n) { return c.delLock(n); }, delLockNow: function (n) { c.delLockNow(n); } });
}

/** 管理者：チームの保存先に Google ドライブをつなぐ（押した操作の中で呼ぶ） */
export function tmConnect(pj) {
  if (!GA.id || !GA.code) return Promise.reject(new Error('サーバーの設定がありません'));
  var w = window.open('', 'matsuko-tm', 'width=520,height=680');
  if (!w) return Promise.reject(new Error('popup'));
  var st = 'tm' + rnd(20), ver = rnd(64);
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(ver)).then(function (d) {
    var p = new URLSearchParams({ client_id: GA.id, redirect_uri: GA.redir(), scope: 'openid email https://www.googleapis.com/auth/drive.file', state: st, response_type: 'code', access_type: 'offline', prompt: 'consent select_account', code_challenge: b64u(d), code_challenge_method: 'S256' });
    w.location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + p.toString();
    return new Promise(function (ok, ng) {
      var t = setInterval(function () {
        if (w.closed) { clearInterval(t); ng(new Error('cancel')); return; }
        var href = ''; try { href = w.location.href; } catch (e) { return; }
        if (!href || href.indexOf(location.origin) !== 0) return;
        var u = new URL(href), hs = null;
        [u.search.replace(/^\?/, ''), u.hash.replace(/^#/, '')].forEach(function (s) { var q = new URLSearchParams(s); if (q.get('state') === st) hs = q; });
        if (!hs) return;
        clearInterval(t); try { w.close(); } catch (e) { }
        if (hs.get('error')) ng(new Error(hs.get('error_description') || hs.get('error'))); else ok(hs.get('code'));
      }, 100);
    });
  }).then(function (code) { return api('p/' + encodeURIComponent(pj) + '/tstore', { code: code, verifier: ver }); }).then(function (j) {
    var p = cp(pj); if (p) p.store = 'gd'; core(pj).reset(); delete HDIR[pj];
    TEAM.list = (LIST || []).filter(function (x) { return x.store; });
    return j.store;
  });
}
/** 管理者：つなぐのをやめる（Google ドライブのファイルは消さない） */
export function tmDisconnect(pj) { return api('p/' + encodeURIComponent(pj) + '/tstore', { op: 'off' }).then(function () { var p = cp(pj); if (p) p.store = ''; }); }
/** 状態（つないだ Google アカウントのメールなど） */
export function tmInfo(pj) { return api('p/' + encodeURIComponent(pj) + '/tstore'); }
export function tmInitGa(id, code) { if (id && !GA.id) gaInit(id, code); }

/* ---------- 変更履歴（teamHistory.ts）：チームのフォルダーの「変更履歴」に、素材を除いた写しを置く ----------
   appProperties の mhfid：どのプロジェクトファイルの写しか。description：だれが・いつ・名前など（JSON） */
var HDIR = {};
export function tmHist(pj) {
  function ok(r) { return r.json().catch(function () { return {}; }).then(function (j) { if (r.ok) return j; var e = new Error((j.error && j.error.message) || 'HTTP ' + r.status); e.status = r.status; throw e; }); }
  function call(url, o) { return relay(url, o, false, pj); }
  function qv(v) { return "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }
  function query(qs, more) { return call('/files?q=' + encodeURIComponent(qs + ' and trashed=false') + '&spaces=drive' + more).then(ok); }
  function mine(fid) { return "appProperties has { key='mhfid' and value=" + qv(fid) + ' }'; }
  function dir() {
    if (HDIR[pj]) return Promise.resolve(HDIR[pj]);
    return core(pj).folder(true).then(function (d) {
      return query("name='変更履歴' and mimeType='application/vnd.google-apps.folder' and " + qv(d) + ' in parents', '&fields=' + encodeURIComponent('files(id)')).then(function (j) {
        if (j.files && j.files[0]) return j.files[0];
        return call('/files?fields=id', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '変更履歴', mimeType: 'application/vnd.google-apps.folder', parents: [d] }) }).then(ok);
      });
    }).then(function (x) { return (HDIR[pj] = x.id); });
  }
  return {
    /** 最後の写しの時刻 */
    last: function (fid) { return query(mine(fid), '&orderBy=' + encodeURIComponent('createdTime desc') + '&pageSize=1&fields=' + encodeURIComponent('files(createdTime)')).then(function (j) { var x = (j.files || [])[0]; return x ? Date.parse(x.createdTime) || 0 : 0; }); },
    list: function (fid, more) {
      return query(mine(fid), '&orderBy=' + encodeURIComponent('createdTime desc') + '&pageSize=100&fields=' + encodeURIComponent('nextPageToken,files(id,description,createdTime)') + (more ? '&pageToken=' + encodeURIComponent(more) : '')).then(function (j) {
        return { L: (j.files || []).map(function (x) { var d = {}; try { d = JSON.parse(x.description || '{}') || {}; } catch (e) { } return Object.assign({}, d, { id: x.id, at: d.at || Date.parse(x.createdTime) || 0 }); }), more: j.nextPageToken || '' };
      });
    },
    /** 1 回の通信で、情報と中身を送る */
    add: function (fid, info, blob) {
      function go(again) {
        return dir().then(function (d) {
          var t = new Date(info.at), p2 = function (v) { return (v < 10 ? '0' : '') + v; }, b = 'mh' + rnd(24);
          var name = t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate()) + ' ' + p2(t.getHours()) + '-' + p2(t.getMinutes()) + '-' + p2(t.getSeconds()) + '.matsuko-history';
          var meta = { name: name, parents: [d], mimeType: 'application/octet-stream', description: JSON.stringify(info), appProperties: { mhfid: fid } };
          return call('/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'content-type': 'multipart/related; boundary=' + b }, body: new Blob(['--' + b + '\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + b + '\r\ncontent-type: application/octet-stream\r\n\r\n', blob, '\r\n--' + b + '--']) }).then(ok);
        }).catch(function (e) { /* フォルダーを削除されていたら、作り直す */ if (e.status === 404 && !again && HDIR[pj]) { delete HDIR[pj]; return go(true); } throw e; });
      }
      return go(false);
    },
    get: function (id) { return call('/files/' + encodeURIComponent(id) + '?alt=media').then(function (r) { return r.ok ? r.blob() : ok(r); }); },
    rename: function (r, name) {
      var o = Object.assign({}, r); delete o.id; if (name) o.name = name; else delete o.name;
      return call('/files/' + encodeURIComponent(r.id) + '?fields=id', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ description: JSON.stringify(o) }) }).then(ok);
    }
  };
}

function rnd(n) { var c = 'abcdefghijkmnpqrstuvwxyz23456789', a = new Uint8Array(n), s = ''; crypto.getRandomValues(a); for (var i = 0; i < n; i++) s += c[a[i] % c.length]; return s; }
function b64u(buf) { var s = '', b = new Uint8Array(buf); for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

function inv(c, a) { return (window as any).__TAURI_INTERNALS__.invoke(c, a).catch(function (e) { throw new Error(String(e && e.message || e)); }); }
function deskSend(a) { var t = who(); return inv('gd_upload', Object.assign({ at: t && t.tok, pid: t && t.pid, tm: CUR.pj }, a)).then(function (j) { return { id: j.id, name: j.name, eTag: j.version }; }); }

/** onedrive.ts の ODB・GD と同じ形 */
export var TM = {
  id: 'tm', name: 'チームの保存先', hint: null,
  get pj() { return CUR.pj; },
  /** どのプロジェクトの保存先を使うか */
  use: function (pj) { CUR.pj = pj; var p = cp(pj); CUR.name = p ? p.name : CUR.name; return TM; },
  title: function () { return TM.titleOf(CUR.pj); },
  titleOf: function (pj) { var p = cp(pj); return p ? p.name : 'チーム'; },
  /* 鍵の持ち主（ロックの名前）は、Yahibo Studio のメンバー */
  user: function () { var t = who(), p = cp(CUR.pj); return t && p && p.store ? { name: t.name || '', email: '' } : null; },
  ready: function () { var p = cp(CUR.pj); return !!(who() && p && p.store); },
  canWrite: function () { var p = cp(CUR.pj); return !!(p && !p.viewer); },
  isAdmin: function () { var p = cp(CUR.pj); return !!(p && p.admin); },
  login: function () { return tmConnect(CUR.pj).then(function () { return TM.user(); }); },
  clear: function () { },
  at: at,
  list: function (re) { return core(CUR.pj).list(re); }, item: function (id) { return core(CUR.pj).item(id); },
  readLock: function (n) { return core(CUR.pj).readLock(n); }, putLock: function (n, o) { return core(CUR.pj).putLock(n, o); }, delLock: function (n) { return core(CUR.pj).delLock(n); }, delLockNow: function (n) { core(CUR.pj).delLockNow(n); },
  /* デスクトップ版：ファイルは Rust（gdapi.rs）が、サイトの中継で送り・受ける。PC の作業用のフォルダーに取り出して開く */
  deskDownload: DESK ? function (id, name) { var t = who(), pj = CUR.pj; return inv('cloud_download', { pv: 'tm:' + pj, at: t && t.tok, pid: t && t.pid, id: id, drive: null, name: name }); } : undefined,
  deskUpload: DESK ? function (name, path, ver, force) {
    var C = core(CUR.pj);
    return C.folder(true).then(function (d) {
      return C.byName(name).then(function (f) {
        if (f && !ver && !force) throw new Error('EXISTS');
        if (f && ver && !force && String(f.version) !== String(ver)) throw new Error('CHANGED');
        return deskSend({ path: path, id: f ? f.id : null, parent: d, name: name });
      });
    });
  } : undefined,
  deskUploadById: DESK ? function (id, path, ver, force) {
    return core(CUR.pj).meta(id).then(function (f) {
      if (ver && !force && String(f.version) !== String(ver)) throw new Error('CHANGED');
      return deskSend({ path: path, id: f.id, parent: null, name: f.name });
    });
  } : undefined,
  upload: function (n, b, v, f, p) { return core(CUR.pj).upload(n, b, v, f, p); }, download: function (id, p) { return core(CUR.pj).download(id, p); }, meta: function (id) { return core(CUR.pj).meta(id); },
  remote: function (id, n) { return core(CUR.pj).remote(id, n); }, uploadById: function (id, b, v, f, p) { return core(CUR.pj).uploadById(id, b, v, f, p); }
};
