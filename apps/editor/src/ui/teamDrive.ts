// @ts-nocheck
/* ================================================================
   チームの保存先（docs/team-drive-plan.md の段階 2）
   - チームのプロジェクト（Scenario Writer）の管理者がつないだ Google ドライブに、サーバーの中継（/api/p/<id>/gdr）で保存する
   - メンバーは Google にログインしない。Yahibo Studio のログイン（ysw.team）だけで使う
   - 読み書きの処理は gdrive.ts の driveCore と同じ。フォルダーは、プロジェクトごとに 1 つ（appProperties の yteam で見分ける）
   - ブラウザ版（Yahibo Studio のサイトの /editor/）と、デスクトップ版（ログインは yahibo.acct、API はサイト）
   ================================================================ */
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
export function tmList(force) {
  if (!tmOn()) return Promise.resolve([]);
  if (LIST && !force && Date.now() - LAT < 30000) return Promise.resolve(LIST);
  return api('projects').then(function (j) {
    LIST = (j.projects || []).filter(function (p) { return p && p.id; }).map(function (p) {
      var r = p.roles || [];
      return { id: p.id, name: p.name || '無題のプロジェクト', store: p.store || '', admin: r.indexOf('管理者') >= 0, viewer: !r.some(function (x) { return x !== '閲覧者'; }) };
    }).filter(function (p) { return p.store || p.admin; });
    LAT = Date.now();
    /* 素材（media/cloud.ts）でも、保存先のあるチームを使えるようにする */
    TEAM.api = base() + '/api/'; TEAM.who = who; TEAM.list = LIST.filter(function (p) { return p.store; });
    return LIST;
  });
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
function relay(url, o, keep) {
  o = o || {};
  var t = who(), pj = CUR.pj;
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
var CORE = driveCore({
  g: function (url, o) { return relay(url, o); },
  put: function (loc, o) { return relay(loc, o); },
  loc: function (r) { return r.headers.get('x-gdr-location'); },
  delNow: function (p) { try { relay(p, { method: 'DELETE' }, true).catch(function () { }); } catch (e) { } },
  dirKey: function () { return CUR.pj; },
  dirName: function () { return 'Yahibo チーム - ' + (CUR.name || CUR.pj); }
});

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
    var p = cp(pj); if (p) p.store = 'gd';
    return j.store;
  });
}
/** 管理者：つなぐのをやめる（Google ドライブのファイルは消さない） */
export function tmDisconnect(pj) { return api('p/' + encodeURIComponent(pj) + '/tstore', { op: 'off' }).then(function () { var p = cp(pj); if (p) p.store = ''; }); }
/** 状態（つないだ Google アカウントのメールなど） */
export function tmInfo(pj) { return api('p/' + encodeURIComponent(pj) + '/tstore'); }
export function tmInitGa(id, code) { if (id && !GA.id) gaInit(id, code); }

function rnd(n) { var c = 'abcdefghijkmnpqrstuvwxyz23456789', a = new Uint8Array(n), s = ''; crypto.getRandomValues(a); for (var i = 0; i < n; i++) s += c[a[i] % c.length]; return s; }
function b64u(buf) { var s = '', b = new Uint8Array(buf); for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

/** onedrive.ts の ODB・GD と同じ形 */
export var TM = {
  id: 'tm', name: 'チームの保存先', hint: null,
  get pj() { return CUR.pj; },
  /** どのプロジェクトの保存先を使うか */
  use: function (pj) { if (CUR.pj !== pj) { CUR.pj = pj; CORE.reset(); } var p = cp(pj); CUR.name = p ? p.name : CUR.name; return TM; },
  title: function () { return TM.titleOf(CUR.pj); },
  titleOf: function (pj) { var p = cp(pj); return p ? p.name : 'チーム'; },
  /* 鍵の持ち主（ロックの名前）は、Yahibo Studio のメンバー */
  user: function () { var t = who(), p = cp(CUR.pj); return t && p && p.store ? { name: t.name || '', email: '' } : null; },
  ready: function () { var p = cp(CUR.pj); return !!(who() && p && p.store); },
  canWrite: function () { var p = cp(CUR.pj); return !!(p && !p.viewer); },
  isAdmin: function () { var p = cp(CUR.pj); return !!(p && p.admin); },
  login: function () { return tmConnect(CUR.pj).then(function () { return TM.user(); }); },
  clear: function () { },
  list: function (re) { return CORE.list(re); }, readLock: CORE.readLock, putLock: CORE.putLock, delLock: CORE.delLock, delLockNow: CORE.delLockNow,
  upload: CORE.upload, download: CORE.download, meta: CORE.meta, remote: CORE.remote, uploadById: CORE.uploadById
};
