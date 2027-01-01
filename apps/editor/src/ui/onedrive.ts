// @ts-nocheck
/* ================================================================
   ブラウザ版：OneDrive に保存する・OneDrive から開く（docs/cloud-storage-plan.md の段階 4）
   - Yahibo Studio のサイト（/editor/）のときだけ使える。サイトのログインと同じ Microsoft のアプリ（/api/ping の clientId）を使い、
     戻る場所もサイトのログインと同じ /scenario/ にする（アプリの登録を増やさないため）。ポップアップで開き、
     戻ってきたアドレスの # から受け取る（Scenario Writer のログインは ? で受け取るので、ぶつからない）
   - 保存先は OneDrive の「Matsuko Editor」フォルダー（デスクトップ版で OneDrive を保存先にしたときと同じ場所）
   - 中身はデスクトップ版と同じプロジェクトファイル（.matsuko）。サーバー（D1）には何も置かない
   - ロックはデスクトップ版と同じ「名前.matsuko-lock」。版の確認は OneDrive の eTag（If-Match）
   - ログインの鍵はこのブラウザ（localStorage の matsuko.od）にだけ置く。「ログインの解除」で消す
   - Google ドライブも同じ画面で使う（docs/account-plan.md の段階 5-1。中身は gdrive.ts）。PV が今使うクラウド
   ================================================================ */
import { sendParts } from '../core/upSend';
import { fullFile, lightAfter, lightPrefs } from './cloudLight';
import { lightOf } from '../core/cloudLight';
import { shareNote } from './glb';
import { pjLabel } from '../team/panel';
import { putThumbNow, thumbSoon } from './projThumb';
import { S } from './state';
import { cmMerge } from './comments';
import { SITE as SITE0 } from '../core/site';
import { P } from './project';
import { HOST, AFTER_UNPACK, importPaths, mediaUrl, queueJobs, projName, forDisk, saveNow, unpackProject } from './desktop';
import { GA, gaSet, handCode, handKey, unseal } from '../core/gauth';
import { listen } from '@tauri-apps/api/event';
import { ACT } from './actions';
import { toast } from './menus';
import { btn, h } from './util';
import { bytes, progressHide, progressOn, progressSet, progressShow } from './progressDlg';
import { CM, buildProjectFile, openProjectBlob, openRemote } from './projectFile';
import { deskKeep, webCur, webCurId, webDrop, webMark, webUnmark, webUnsaved } from './webProjects';
import { GD, gdInit, gdPick, gdPickId, gdText } from './gdrive';
import { TM, tmList, tmCached, tmOn as TM_ON, tmWho } from './teamDrive';
import { LIB } from './library';
import { importFiles } from './importWeb';
import { draw } from './render';
import { dirOf, kindOfName } from '../core/library';
import { credFromDownload } from '../core/credits';
import { curKd, fresh } from './teamMedia';
import { CL, cloudName, cloudWrite, isTm, tmPvs, kdOf, cloudBlob, cloudPlayUrl, cloudList as mcList, cloudUpload as mcUpload, projMediaList, projMediaPut, projMediaWhere, tmFolder, tmSame, tmUse, cloudQuota, token as mcToken } from '../media/cloud';
import { sizeText } from '../core/library';
import { IDB, flushWeb, syncUnsaved } from './store';
import { coJoining, coKept, coLack, coLead, coLive, coSaved, coTeam } from './collab';
import { E } from './engine';
import { DRAG } from './pointer';
import { X } from './exporter';
import { XF, xfNote } from './transfers';

var AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0/';
var GRAPH = 'https://graph.microsoft.com/v1.0';
var SCOPE = 'openid profile offline_access User.Read Files.ReadWrite';
/* チームで共有されたほかの人の OneDrive のファイルを読み書きするとき（段階 4）。ログインに all を覚えておく */
var SCOPE_ALL = 'openid profile offline_access User.Read Files.ReadWrite.All';
function scope() { var t = load(); return t && t.all ? SCOPE_ALL : SCOPE; }
export function odAll() { var t = load(); return !!(t && t.all); }
var KEY = 'matsuko.od';
var DIR = 'Matsuko Editor';
var EXT = '.matsuko';
var STALE = 15 * 60; /* 秒。これより古いロックは無いものとみなす（デスクトップ版の pkglock.rs と同じ） */
var BEAT = 4 * 60 * 1000;
var CHUNK = 320 * 1024 * 16; /* 5 MiB（320 KiB の倍数） */
var RUN = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** cfg：undefined まだ調べていない・null 使えない・{clientId} 使える */
export var OD = { cfg: undefined, files: null, busy: false, link: null, glink: null, acct: '', before: null, saved: null };
/** 今使うクラウド：od（OneDrive）・gd（Google ドライブ） */
var PV = 'od';
function B() { return PV === 'gd' ? GD : PV === 'tm' ? TM : ODB; }
/** 場所の名前（'od'・'gd'・'tm:<チームのプロジェクト>'）から、使うクラウドを決める */
function setPv(pv) { if (/^tm:/.test(pv)) { TM.use(pv.slice(3)); PV = 'tm'; } else PV = pv === 'gd' ? 'gd' : 'od'; return PV; }
/** 開いた場所の名前（S.od から） */
function pvOf(c) { return c.pv === 'tm' ? 'tm:' + c.tm : c.pv; }
/** ブラウザの一覧に付ける印（開き直したときに、つなぎ直すため） */
function srcOf(b, id) { return b.id === 'tm' ? 'tm:' + TM.pj + '/' + id : b.id + ':' + id; }
function NM() { return B().name; }
/** 名前と助詞のあいだ：英字で終わる名前（OneDrive）だけ空ける */
function J(n) { return /[A-Za-z]$/.test(n) ? n + ' ' : n; }

function rnd(n) { var c = 'abcdefghijkmnpqrstuvwxyz23456789', a = new Uint8Array(n), s = ''; crypto.getRandomValues(a); for (var i = 0; i < n; i++) s += c[a[i] % c.length]; return s; }
function b64u(buf) { var s = '', b = new Uint8Array(buf); for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function now() { return Math.floor(Date.now() / 1000); }
function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
function store(v) { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch (e) { } }
/* ログインの戻り先（Entra・Google に登録したもの。小さなページ） */
function redir() { return location.origin + '/auth/'; }

/** 使えるか（サイトの /editor/ で、ログインのアプリが決まっているとき） */
export function odOn() { return !!(OD.cfg && OD.cfg.clientId); }
export function gdOn() { return !!(OD.cfg && OD.cfg.googleId); }
/** ログインしている人（なければ null） */
export function odUser() { var t = load(); return t && t.rt ? { name: t.name || '', email: t.email || '' } : null; }

/* デスクトップ版（docs/cloud-sync-plan.md の段階 3）：Google ドライブだけ API で使う（OneDrive は同期フォルダー）。
   ログインはいつものブラウザーでして、暗号にした鍵をサイトの /api/handoff で受け取る */
var SITE = SITE0 + '/';
function check() {
  if (OD.cfg !== undefined) return;
  OD.cfg = null;
  if (HOST) {
    fetch(SITE + 'api/ping', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || (!j.googleId && !j.clientId)) return;
      OD.cfg = { clientId: j.clientId || '', googleId: j.googleId || '' };
      if (j.googleId) { gdInit(j.googleId, !!j.gcode); GA.api = SITE + 'api/'; }
      GD.login = function () { return deskLogin('gd'); };
      ODB.login = function () { return deskLogin('od'); };
      afterCfg();
    }).catch(function () { });
    return;
  }
  if (!/^https:$/.test(location.protocol) || window.self !== window.top) return;
  fetch(location.origin + '/api/ping', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (j && (j.clientId || j.googleId)) { OD.cfg = { clientId: j.clientId || '', googleId: j.googleId || '' }; gdInit(OD.cfg.googleId, !!j.gcode, redir); afterCfg(); linked(); fromPortal(); }
  }).catch(function () { });
}
var afterCfg = function () { };

/* ---------- Yahibo アカウント（同じサイトの Portal・Scenario Writer と同じログイン。localStorage の ysw.team） ----------
   OneDrive にログインしたら、アカウントに OneDrive（メールアドレスだけ）を紐づける。
   ほかの端末・アプリでは、紐づけた OneDrive のアカウントを選んだ状態でログインの窓を開く */
function yahibo() {
  var t = null; try { t = JSON.parse(localStorage.getItem('ysw.team') || 'null'); } catch (e) { }
  return t && t.tok && /^(ms|ya)_/.test(t.pid || '') ? t : null;
}
function acct(body) {
  var y = yahibo(); if (!y) return Promise.resolve(null);
  var o = { method: body ? 'POST' : 'GET', headers: { 'x-pid': y.pid, 'x-tok': y.tok }, cache: 'no-store' };
  if (body) { o.headers['content-type'] = 'application/json'; o.body = JSON.stringify(body); }
  return fetch(location.origin + '/api/account', o).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { return j && j.account; }).catch(function () { return null; });
}
function linked() {
  acct().then(function (a) { var c = a && a.cloud || {}; OD.link = c.onedrive ? c.onedrive.email || '' : null; OD.glink = c.gdrive ? c.gdrive.email || '' : null; GD.hint = OD.glink; OD.acct = a ? a.name || a.email || '' : ''; afterCfg(); });
}
function linkNow() {
  var b = B(), u = b.user(), k = b.id === 'gd' ? 'gdrive' : 'onedrive', f = b.id === 'gd' ? 'glink' : 'link';
  if (!u || !u.email || !yahibo() || OD[f] === u.email) return;
  var c = {}; c[k] = { email: u.email };
  acct({ cloud: c }).then(function (a) { if (a) { OD[f] = u.email; if (b.id === 'gd') GD.hint = u.email; toast('Yahibo アカウントに ' + J(b.name) + 'を紐づけました'); } });
}

/* ---------- ログイン（コードと PKCE。ポップアップ） ---------- */
function odLoginRaw(all) {
  if (!odOn()) return Promise.reject(new Error('使えません'));
  var ver = rnd(64), st = 'od' + rnd(20);
  /* ポップアップは押した直後に開く（ブラウザが止めないように）。アドレスはあとで入れる */
  var w = window.open('', 'matsuko-od', 'width=520,height=680');
  if (!w) { toast('ポップアップを許可してください'); return Promise.reject(new Error('popup')); }
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(ver)).then(function (dg) {
    var q = new URLSearchParams({ client_id: OD.cfg.clientId, response_type: 'code', redirect_uri: redir(), response_mode: 'fragment', scope: all || odAll() ? SCOPE_ALL : SCOPE, state: st, code_challenge: b64u(dg), code_challenge_method: 'S256' });
    /* Yahibo アカウントに紐づけた OneDrive があれば、そのアカウントを選んだ状態で開く */
    if (OD.link) q.set('login_hint', OD.link); else q.set('prompt', 'select_account');
    w.location.href = AUTH + 'authorize?' + q.toString();
    return new Promise(function (ok, ng) {
      var t = setInterval(function () {
        if (w.closed) { clearInterval(t); ng(new Error('cancel')); return; }
        var href = ''; try { href = w.location.href; } catch (e) { return; }
        if (!href || href.indexOf(location.origin) !== 0) return;
        var hs = new URLSearchParams((w.location.hash || '').replace(/^#/, ''));
        if (hs.get('state') !== st) return;
        clearInterval(t); try { w.close(); } catch (e) { }
        if (hs.get('error')) ng(new Error(hs.get('error_description') || hs.get('error')));
        else ok(hs.get('code'));
      }, 100);
    });
  }).then(function (code) {
    return tokenReq({ grant_type: 'authorization_code', code: code, redirect_uri: redir(), code_verifier: ver, scope: all || odAll() ? SCOPE_ALL : SCOPE }, all || odAll());
  }).then(function () { return odUser(); });
}
/** 今のクラウドにログインする */
export function odLogin() {
  var b = B();
  return b.login().then(function (u) { toast(J(b.name) + 'にログインしました' + (u && u.name ? '（' + u.name + '）' : '')); linkNow(); return u; });
}
function tokenReq(p, all) {
  var body = new URLSearchParams(Object.assign({ client_id: OD.cfg.clientId, scope: scope() }, p));
  return fetch(AUTH + 'token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body }).then(function (r) { return r.json(); }).then(function (j) {
    if (!j.access_token) throw new Error(j.error_description || j.error || 'token');
    var old = load() || {}, id = {};
    try { if (j.id_token) id = JSON.parse(decodeURIComponent(escape(atob(j.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { }
    store({ at: j.access_token, rt: j.refresh_token || old.rt, exp: now() + (j.expires_in || 3600), name: id.name || old.name || '', email: id.preferred_username || old.email || '', all: all === undefined ? !!old.all || undefined : all || undefined });
    return j.access_token;
  });
}
function token() {
  var t = load();
  if (!t || !t.rt) return Promise.reject(new Error('LOGIN'));
  if (t.at && t.exp - 60 > now()) return Promise.resolve(t.at);
  return tokenReq({ grant_type: 'refresh_token', refresh_token: t.rt }).catch(function () { store(null); throw new Error('LOGIN'); });
}
/** ログインの解除：このブラウザの鍵を消す（使っているロックは先に手放す） */
export function odLogout() { var b = B(); return release().then(function () { b.clear(); OD.files = null; if (S.od && S.od.pv === b.id) S.od = null; toast(J(b.name) + 'のログインを解除しました'); }); }

/* ---------- Graph ---------- */
function g(path, o) {
  o = o || {};
  return token().then(function (at) {
    var hd = Object.assign({ Authorization: 'Bearer ' + at }, o.headers || {});
    return fetch(/^https:/.test(path) ? path : GRAPH + path, Object.assign({}, o, { headers: hd }));
  });
}
/** Graph に送る（teamHistory.ts） */
export function odReq(path, o) { return g(path, o); }
function itemPath(name) { return '/me/drive/root:/' + encodeURIComponent(DIR) + '/' + encodeURIComponent(name); }
function jsonOrThrow(r) { if (r.ok) return r.status === 204 ? null : r.json(); return r.json().catch(function () { return {}; }).then(function (j) { var e = new Error((j.error && j.error.message) || 'HTTP ' + r.status); e.status = r.status; throw e; }); }

/** 「Matsuko Editor」フォルダーのプロジェクトファイル（ロックの持ち主つき） */
/** re：一覧に出すファイルの名前（なければ .matsuko） */
function odListRaw(re) {
  re = re || /\.matsuko$/i;
  return g('/me/drive/root:/' + encodeURIComponent(DIR) + ':/children?$select=id,name,size,lastModifiedDateTime,eTag,file&$top=500').then(function (r) {
    if (r.status === 404) return { value: [] };
    return jsonOrThrow(r);
  }).then(function (j) {
    var all = (j.value || []).filter(function (x) { return x.file; });
    var locks = {};
    all.forEach(function (x) { if (/\.matsuko-lock$/i.test(x.name)) locks[x.name.slice(0, -5)] = x; });
    var L = all.filter(function (x) { return re.test(x.name) && x.name.indexOf('~$') !== 0; });
    return Promise.all(L.map(function (x) {
      var lk = locks[x.name];
      return (lk ? odReadLock(x.name) : Promise.resolve(null)).then(function (o) { return { id: x.id, name: x.name, size: x.size, mt: Date.parse(x.lastModifiedDateTime) || 0, eTag: x.eTag, lockedBy: other(o, ODB) }; });
    })).then(function (v) { v.sort(function (a, b) { return b.mt - a.mt; }); return v; });
  });
}

/* ---------- ロック（デスクトップ版の pkglock.rs と同じ形） ---------- */
function me(b) { var u = (b || B()).user() || {}; return { user: u.name || u.email || '', host: HOST ? 'デスクトップ版' : 'ブラウザ', run: RUN, app: 'Matsuko Editor' }; }
/** ほかの人が使っているロックか（自分のもの・古いものは null） */
export function other(o, b) {
  if (!o) return null;
  var m = me(b);
  if (o.run === m.run || (o.user === m.user && String(o.host).toLowerCase() === m.host.toLowerCase())) return null;
  if (now() - Math.max(o.beat || 0, o.since || 0) > STALE) return null;
  return o;
}
function odReadLock(name) {
  return g(itemPath(name + '-lock') + ':/content').then(function (r) { return r.ok ? r.json().catch(function () { return null; }) : null; }).catch(function () { return null; });
}
function odPutLock(name, o) { return g(itemPath(name + '-lock') + ':/content', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) }); }
function odDelLock(name) { return g(itemPath(name + '-lock'), { method: 'DELETE' }); }
function odDelLockNow(name) {
  var t = load(); if (!t || !t.at || t.exp <= now()) return;
  try { fetch(GRAPH + itemPath(name + '-lock'), { method: 'DELETE', keepalive: true, headers: { Authorization: 'Bearer ' + t.at } }); } catch (e) { }
}
/** OneDrive の読み書き（Google ドライブは gdrive.ts の GD。どちらも同じ形） */
var ODB = { id: 'od', name: 'OneDrive', on: odOn, user: odUser, ready: function () { return !!odUser(); }, login: odLoginRaw, clear: function () { store(null); },
  list: function (re) { return odListRaw(re); }, readLock: odReadLock, putLock: odPutLock, delLock: odDelLock, delLockNow: odDelLockNow,
  upload: function (name, blob, eTag, force, onp) { return odUpload(name, blob, eTag, force, onp); }, download: function (id, onp) { return odDownload(id, onp); },
  deskUpload: function (name, path, eTag, force) { return odDeskUpload(itemPath(name) + ':', path, eTag, force); },
  deskUploadById: function (id, path, eTag, force) { return odDeskUpload('/me/drive/items/' + encodeURIComponent(id), path, eTag, force); },
  deskDownload: function (id, name, drive) { return token().then(function (at) { return odInv('cloud_download', { pv: 'od', at: at, id: id, drive: drive || null, name: name }); }); } };
/* デスクトップ版：送るのは Rust（gdapi.rs の od_upload）。セッションはここで作る（版の確かめ・同じ名前の扱いはブラウザ版と同じ） */
function odInv(c, a) {
  return window.__TAURI_INTERNALS__.invoke(c, a).catch(function (e) {
    var m = String(e && e.message || e);
    if (m === 'LOGIN') { var t = load(); if (t) { t.exp = 0; store(t); } }
    throw new Error(m);
  });
}
function odDeskUpload(base, path, eTag, force) {
  var cb = force ? 'replace' : eTag ? 'replace' : 'fail';
  var hd = { 'content-type': 'application/json' }; if (eTag && !force) hd['If-Match'] = eTag;
  return g(base + '/createUploadSession', { method: 'POST', headers: hd, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': cb } }) }).then(jsonOrThrow)
    .catch(function (e) { if (e.status === 412) throw new Error('CHANGED'); if (e.status === 409) throw new Error('EXISTS'); throw e; })
    .then(function (s) { return odInv('od_upload', { url: s.uploadUrl, path: path }); });
}
function writeLock(b, name, since) {
  var o = me(b); o.since = since || now(); o.beat = now();
  return b.putLock(name, o).then(function () { if (LOCK && LOCK.b === b && LOCK.name === name) LOCK.at = Date.now(); return o; }).catch(function () { return null; });
}
var LOCK = null, BEATT = 0; /* { b, name, since } */
function take(name) {
  /* チームの保存先：ほかのチームの一覧を見ても、開いているファイルのチームに送る */
  var b = PV === 'tm' ? TM.at(TM.pj) : B(), same = LOCK && LOCK.b === b && LOCK.name === name;
  if (same && b.id === 'tm' && Date.now() - (LOCK.at || 0) < 2 * 60000) return Promise.resolve();
  var p = LOCK && !same ? release() : Promise.resolve();
  return p.then(function () { return writeLock(b, name, same ? LOCK.since : 0); }).then(function (o) {
    if (!o) return;
    LOCK = { b: b, name: name, since: o.since, at: Date.now() };
    clearInterval(BEATT);
    BEATT = setInterval(function () { var L = LOCK; if (!L) return; L.b.readLock(L.name).then(function (cur) { if (LOCK === L && !other(cur, L.b)) writeLock(L.b, L.name, L.since); }); }, b.id === 'tm' ? 6 * 60000 : BEAT); /* 中継は回数を減らす（15 分たつと使われていないとみなす） */
  });
}
function release() {
  clearInterval(BEATT);
  if (!LOCK) return Promise.resolve();
  var b = LOCK.b, name = LOCK.name; LOCK = null;
  return b.readLock(name).then(function (cur) {
    if (!cur || cur.run !== RUN) return;
    return b.delLock(name);
  }).catch(function () { });
}
/* 閉じるとき：ロックを消す（keepalive で、ページが閉じても送る） */
function releaseNow() {
  if (!LOCK) return;
  LOCK.b.delLockNow(LOCK.name);
  LOCK = null;
}

/* ---------- 保存（eTag で、ほかの人の変更を上書きしない） ---------- */
/** blob を name で保存する。eTag：上書きしてよい版（なければ新しいファイル。同じ名前があれば EXISTS）。force：確かめずに上書き */
export function odUpload(name, blob, eTag, force, onp) { return odUploadTo(itemPath(name) + ':', blob, eTag, force, onp); }
/** base：「/me/drive/root:/…/名前:」か「/drives/…/items/…」（ID で。チームで共有されたファイル） */
function odUploadTo(base, blob, eTag, force, onp) {
  var cb = force ? 'replace' : eTag ? 'replace' : 'fail';
  var hd = {}; if (eTag && !force) hd['If-Match'] = eTag;
  var fail = function (e) { if (e.status === 412) throw new Error('CHANGED'); if (e.status === 409) throw new Error('EXISTS'); throw e; };
  if (blob.size <= 4 * 1024 * 1024) {
    return g(base + '/content?@microsoft.graph.conflictBehavior=' + cb, { method: 'PUT', headers: Object.assign({ 'content-type': 'application/octet-stream' }, hd), body: blob }).then(jsonOrThrow).catch(fail);
  }
  return g(base + '/createUploadSession', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, hd), body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': cb } }) }).then(jsonOrThrow).catch(fail).then(function (s) {
    var url = s.uploadUrl, t0 = Date.now();
    return sendParts({ kind: 'od', blob: blob, chunk: CHUNK, put: function (o) { return fetch(url, o); }, onp: onp,
      done: function () { return g(base.replace(/:$/, '')).then(function (r) { return r.ok ? r.json() : null; }).then(function (x) { return x && x.size === blob.size && Date.parse(x.lastModifiedDateTime) > t0 - 600000 ? x : null; }); } });
  }).then(jsonOrThrow).catch(fail);
}
export function odDownload(id, onp, drive) {
  return g((drive ? '/drives/' + encodeURIComponent(drive) : '/me/drive') + '/items/' + encodeURIComponent(id) + '/content').then(function (r) {
    if (!r.ok) return jsonOrThrow(r);
    var total = +r.headers.get('content-length') || 0;
    if (!r.body || !onp) return r.blob();
    var rd = r.body.getReader(), parts = [], got = 0;
    return (function step() { return rd.read().then(function (x) { if (x.done) return new Blob(parts); parts.push(x.value); got += x.value.length; onp(got, total); return step(); }); })();
  });
}

/** 必要な部分だけ読む（projectFile.ts の openRemote）。ダウンロード用のアドレス（鍵が要らない）に範囲を付けて読む */
function odRemote(id, drive) {
  return g((drive ? '/drives/' + encodeURIComponent(drive) : '/me/drive') + '/items/' + encodeURIComponent(id)).then(jsonOrThrow).then(function (m) {
    var url = m['@microsoft.graph.downloadUrl'], size = +m.size || 0;
    if (!url) throw new Error('NORANGE');
    function get(a, b) {
      return fetch(url, { headers: { Range: 'bytes=' + a + '-' + (b - 1) } }).then(function (r) {
        if (!r.ok) return jsonOrThrow(r);
        if (r.status !== 206 && !(a === 0 && b >= size)) { try { r.body && r.body.cancel(); } catch (e) { } throw new Error('NORANGE'); }
        return r;
      });
    }
    return { size: size, range: function (a, b) { return get(a, b).then(function (r) { return r.arrayBuffer(); }); }, part: function (a, b) { return get(a, b).then(function (r) { return r.blob(); }); } };
  });
}
/** ブラウザ版：クラウドのファイルを開く。部分だけ読めないとき（NORANGE・通信の制限）は、今までどおり丸ごと受ける */
function webOpen(pv, id, drive, name, onp, quiet, after, size) {
  var whole = function () {
    var dl = pv === 'gd' ? GD.download(id, onp) : pv === 'tm' ? TM.download(id, onp) : odDownload(id, onp, drive);
    return dl.then(function (blob) {
      progressHide();
      return new Promise(function (ok) { openProjectBlob(new File([blob], name, { type: 'application/zip' }), function () { after(); ok(true); }, quiet); });
    });
  };
  return (pv === 'gd' ? GD.remote(id) : pv === 'tm' ? TM.remote(id, size) : odRemote(id, drive)).then(function (o) {
    o.name = name; o.src = pv === 'tm' ? 'tm:' + TM.pj + '/' + id : pv + ':' + id;
    return openRemote(o, after);
  }).catch(function (e) {
    var m = String(e && e.message || e);
    if (m === 'LOGIN' || e.status === 403 || e.status === 404) throw e;
    if (m === 'NORANGE' || e instanceof TypeError) return whole();
    throw e;
  });
}

/* ---------- 画面 ---------- */
/** 開いているプロジェクトの OneDrive のファイル（ほかのプロジェクトに切り替えたら null） */
function cur() { if (S.od && S.od.p !== P) { shRelease(); S.od = null; release(); } return S.od || null; }
function fname() { return (cur() && cur().name) || ((projName() || '無題のプロジェクト').replace(/[\\/:*?"<>|]/g, '_').trim() || 'project') + EXT; }
function needLogin(fn) { if (B().ready()) return fn(); return odLogin().then(fn, function (e) { if (e && e.message !== 'cancel' && e.message !== 'popup') toast('ログインできませんでした：' + e.message); }); }
function dlg(title, body, btns, w) {
  var d = document.getElementById('dlg');
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT" style="width:' + (w || 480) + 'px"><h2 id="dlgT">' + title + '</h2>' + body + '<div class="row" style="gap:8px;justify-content:flex-end;flex-wrap:wrap">' + btns + '</div></div>';
  d.hidden = false; var b = d.querySelector('.pri'); if (b) b.focus();
}
function close() { document.getElementById('dlg').hidden = true; }
/* ログインが切れたとき：その場で「再ログイン」を出し、ログインしたら続きをやり直す */
var again = null;
function relogin(pv, retry) {
  PV = pv; again = retry || null;
  var u = B().user() || {};
  dlg(J(NM()) + 'の接続が切れています', u.email ? '<p class="mu">' + h(u.name ? u.name + '（' + u.email + '）' : u.email) + '</p>' : '', btn('キャンセル', 'dlgNo', '', 'sec') + btn('再ログイン', 'odRelogin', pv, 'pri'), 420);
}
export function isLoginErr(e) { return String(e && e.message || e) === 'LOGIN'; }
function who(o) { return (o.user || '') + (o.host ? '（' + o.host + '）' : ''); }

/** OneDrive に保存（asNew：別の名前で保存） */
export function odSave(asNew, force, nameIn) {
  if (AUTO_S) return AUTO_S.then(function () { return odSave(asNew, force, nameIn); });
  if (P.media.some(function (m) { return m.loading; })) return toast('素材の読み込みが完了してから保存してください');
  if (coLive() && coLack()) return toast('ほかのメンバーが追加した素材を受け取っています。完了してから保存してください');
  return needLogin(function () {
    if (cur() && cur().ro && !asNew && !force) { roDlg(); return; }
    if (asNew && !nameIn) { nameDlg(); return; }
    var b = B(), c0 = cur(), c = c0 && c0.pv === b.id && (b.id !== 'tm' || c0.tm === TM.pj) ? c0 : null, name = nameIn || fname(), eTag = !asNew && c && c.name === name ? c.eTag : null;
    progressShow(J(b.name) + 'に保存しています', name); progressSet(null);
    var onp = function (d, t) { progressSet(t ? d / t : null, 'アップロードしています…（' + bytes(d) + '／' + bytes(t) + '）'); };
    /* チームで共有されたほかの人のファイル：ID で保存する */
    var sh = !asNew && c && c.sh ? c.sh : null, byId = sh && !sh.mine;
    /* 自分のファイル（チームで共有していないもの）は、素材をクラウドに 1 つずつ置き、変わった素材だけを送る */
    /* チームの変更履歴（teamHistory.ts）：保存を始めた時点の写し */
    var hs = b.id === 'tm' && OD.before ? OD.before() : null;
    var tj = TM.pj, diff = !sh && (b.id === 'tm' || (b.id === 'od' ? odOn() : gdOn())), usedCm = false;
    var job = shCheck(sh ? c : null, force).then(function () { return diff ? (GDP = onp, b.id === 'tm' ? cmPrep('tm:' + tj, onp).catch(function (e) { /* 素材を別に置く権限がない（このファイルだけ編集できる）：素材を入れた形で保存する */ if (e.status === 403) return null; throw e; }) : cmPrep(b.id, onp)) : null; }).then(function (cm) { if (b.id === 'tm') TM.use(tj); usedCm = !!(cm && Object.keys(cm).length); return HOST && b.deskUpload ? deskPack(name, cm).then(function (path) {
      progressShow(J(b.name) + 'に保存しています', name); progressSet(0, 'アップロードしています…'); GDP = onp;
      return byId ? b.deskUploadById(c.id, path, eTag, force) : b.deskUpload(name, path, eTag, force);
    }) : buildProjectFile(cm).then(function (r) {
      progressSet(0, 'アップロードしています…'); if (b.id === 'tm') TM.use(tj);
      return byId ? (b.id === 'gd' ? b.uploadById(c.id, r.blob, eTag, force, onp) : odUploadTo('/drives/' + encodeURIComponent(sh.drive) + '/items/' + encodeURIComponent(c.id), r.blob, eTag, force, onp).then(function (j) { return { id: j.id, name: j.name, eTag: j.eTag }; }))
        : b.upload(name, r.blob, eTag, force, onp);
    }); });
    return job.then(function (it) {
      GDP = null; progressHide(); if (b.id === 'tm') TM.use(tj);
      if (HOST) { S.dirty = false; syncUnsaved(); }
      S.od = { pv: b.id, tm: b.id === 'tm' ? tj : undefined, id: it.id, eTag: it.eTag, name: it.name, ro: null, p: P, sh: sh && sh.fid === it.id ? sh : null, diff: usedCm }; webMark(srcOf(b, it.id), it.eTag); putThumbNow();
      coSaved(S.od); if (hs) OD.saved(S.od, hs);
      if (S.od.sh) shSaved(S.od); else { clearInterval(SHT); SHT = 0; }
      if (!byId && (!coLive() || coLead())) take(it.name);
      afterCfg();
      if (!S.od.sh && b.id !== 'tm') attachShare();
      if (b.id === 'tm') moved(S.od);
      AS.off = null; AS.bad = 0; AS.at = Date.now(); cmLight();
      toast(b.id === 'tm' ? '「' + TM.title() + '」のチームの保存先に「' + it.name + '」を保存しました' : J(b.name) + 'の「' + DIR + '」に「' + it.name + '」を保存しました');
    }).catch(function (e) {
      GDP = null; progressHide(); var m = String(e && e.message || e);
      if (m === 'RO') roDlg();
      else if (m === 'CHANGED') changedDlg();
      else if (m === 'EXISTS') existsDlg(name);
      else if (m === 'LOGIN') relogin(b.id, function () { odSave(asNew, force, nameIn); });
      else toast('保存できませんでした：' + m);
    });
  });
}
function roDlg() {
  var c = cur(); if (c && c.pv) setPv(pvOf(c));
  if ((c.sh || c.pv === 'tm') && c.ro && (c.ro.viewer || c.ro.free)) {
    dlg('読み取り専用で開いています', '<p>「' + h(c.name) + '」は' + (c.ro.viewer ? '編集する権限がないため、上書き保存できません。' : '読み取り専用で開いています。') + '</p>', btn('キャンセル', 'dlgNo', '', 'sec') + (c.ro.viewer ? '' : btn('編集を始める', 'shTake', '', 'sec')) + btn('別の名前で保存', 'odSaveAs', 'dlg', 'pri'));
    return;
  }
  dlg('読み取り専用で開いています', '<p>「' + h(c.name) + '」は ' + h(who(c.ro)) + ' が編集中のため、上書き保存できません。</p>', btn('キャンセル', 'dlgNo', '', 'sec') + (c.sh ? btn('編集を引き継ぐ', 'shTake', '', 'sec') : '') + btn('別の名前で保存', 'odSaveAs', 'dlg', 'pri')); }
function changedDlg() { dlg('ほかの場所で保存されています', '<p>「' + h(fname()) + '」は、開いたあとにほかの PC・ブラウザで保存されています。上書きすると、その変更は消えます。</p>', btn('キャンセル', 'dlgNo', '', 'sec') + btn('上書きする', 'odForce', '', 'sec') + btn('別の名前で保存', 'odSaveAs', 'dlg', 'pri')); }
function existsDlg(name) { dlg('同じ名前のファイルがあります', '<p>' + J(NM()) + 'の「' + h(DIR) + '」に「' + h(name) + '」があります。</p>', btn('キャンセル', 'dlgNo', '', 'sec') + btn('上書きする', 'odForceAs', name, 'sec') + btn('別の名前で保存', 'odSaveAs', 'dlg', 'pri')); }
function nameDlg() {
  dlg(J(NM()) + 'に別の名前で保存', '<div class="fg" style="grid-template-columns:72px 1fr"><span class="t2">名前</span><input class="inp" id="odName" aria-label="ファイルの名前" value="' + h(fname().replace(/\.matsuko$/i, '')) + '"></div>',
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('保存', 'odSaveName', '', 'pri'), 420);
  var i = document.getElementById('odName'); if (i) { i.focus(); i.select(); i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); ACT.odSaveName(); } }); }
}

/** OneDrive から開く：一覧を出す */
export function odOpen() {
  return needLogin(function () {
    dlg(J(NM()) + 'から開く', '<p class="mu">読み込み中…</p>', btn('閉じる', 'dlgNo', '', 'sec'), 560);
    var b = B();
    b.list().then(function (L) { L.forEach(function (x) { if (x.lockedBy === undefined) x.lockedBy = other(x.lock, b); }); L.sort(function (x, y) { return y.mt - x.mt; }); OD.files = L; listDlg(); }).catch(function (e) { if (isLoginErr(e)) { relogin(b.id, odOpen); return; } OD.files = []; listDlg(String(e && e.message || e)); });
  });
}
function listDlg(err) {
  var L = OD.files || [], u = B().user() || {};
  var body = '<div class="row" style="gap:8px;justify-content:space-between;margin-bottom:8px"><span class="mu">' + J(NM()) + '› ' + h(DIR) + '</span><span class="mu">' + h(u.name || u.email || '') + '</span></div>' +
    (err ? '<p class="t-er">' + h(err) + '</p>' : '') +
    (L.length ? '<div class="odl">' + L.map(function (x, i) {
      return '<div class="odr"><div class="odn"><b title="' + h(x.name) + '">' + h(x.name.replace(/\.matsuko$/i, '')) + '</b><span class="mu">' + new Date(x.mt).toLocaleString() + '・' + bytes(x.size) + (x.lockedBy ? '・<span class="t-wn">' + h(who(x.lockedBy)) + ' が編集中</span>' : '') + '</span></div>' + btn('開く', 'odOpenItem', String(i), 's') + '</div>';
    }).join('') + '</div>' : err ? '' : '<p class="mu">まだありません</p>');
  dlg(J(NM()) + 'から開く', body, btn('再読み込み', 'odReload', '', 'sec') + btn('閉じる', 'dlgNo', '', 'pri'), 560);
}
/* Portal の「クラウドのプロジェクト」から：?cloud=od|gd&id=… で開く */
function fromPortal() {
  var u = new URL(location.href), pv = u.searchParams.get('cloud'), id = u.searchParams.get('id') || '';
  if (!pv) return;
  var pj = u.searchParams.get('share') || '';
  ['cloud', 'id', 'name', 'share'].forEach(function (k) { u.searchParams.delete(k); });
  history.replaceState(null, '', u.pathname + u.search + u.hash);
  if (pv === 'tm') openTeamFile(pj, id); else if (pj) openShare(pj, pv, id); else openById(pv, id);
}
/** チームの保存先のファイルを開く（Portal の「チームで共有」から。ブラウザ版・デスクトップ版） */
export function openTeamFile(pj, id) {
  if (!/^[a-z0-9]{1,40}$/.test(pj) || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) return;
  if (!TM_ON()) { toast('Yahibo Studio にログインしてください'); return; }
  progressShow('チームの保存先から読み込んでいます'); progressSet(null);
  tmList().then(function () { setPv('tm:' + pj); return TM.ready() ? null : tmList(true); }).then(function () {
    setPv('tm:' + pj);
    if (!TM.ready()) { stop('チームの保存先が接続されていません'); return; }
    /* 一覧を全部読まずに、このファイルだけを見る */
    return TM.item(id).then(function (x) { x.lockedBy = other(x.lock, TM); OD.files = [x]; openItem(0); }, function (e) { if (e.status !== 404) throw e; stop('ファイルが見つかりませんでした'); });
  }).catch(function (e) { stop('開けませんでした：' + (e && e.message || e)); });
}
/** クラウドのファイルを ID で開く（Portal から。デスクトップ版は Google ドライブだけ） */
/** 開き始めたらすぐ「読み込んでいます」を出して、前のプロジェクトを触れないようにする */
function early(pv) { if (!progressOn()) { progressShow(J(pv === 'gd' ? 'Google ドライブ' : 'OneDrive') + 'から読み込んでいます'); progressSet(null); } }
function stop(msg) { progressHide(); if (msg) toast(msg); }
export function openById(pv, id) {
  if ((pv !== 'od' && pv !== 'gd') || !/^[A-Za-z0-9!_.-]{1,200}$/.test(id)) return;
  early(pv);
  if (OD.cfg === undefined || (OD.cfg === null && HOST && !(openById.n > 20))) { openById.n = (openById.n || 0) + 1; check(); setTimeout(function () { openById(pv, id); }, 500); return; }
  if ((pv === 'od' && !odOn()) || (pv === 'gd' && !gdOn())) { stop('このクラウドは使えません'); return; }
  PV = pv;
  var go = function () {
    early(pv);
    B().list().then(function (L) {
      var b = B(); L.forEach(function (x) { if (x.lockedBy === undefined) x.lockedBy = other(x.lock, b); });
      OD.files = L;
      var i = L.findIndex(function (x) { return x.id === id; });
      if (i < 0) stop('ファイルが見つかりませんでした'); else openItem(i);
    }, function (e) { progressHide(); if (isLoginErr(e)) relogin(pv, go); else toast('開けませんでした：' + (e && e.message || e)); });
  };
  if (B().ready()) go();
  else { progressHide(); again = go; dlg(J(NM()) + 'にログイン', '', btn('キャンセル', 'dlgNo', '', 'sec') + btn('ログイン', 'odRelogin', pv, 'pri'), 420); }
}
/** 開く前に、クラウドの接続が生きているかを確かめる（切れていれば再ログインを出し、つないだあとに fn） */
function alive(pv, fn) {
  progressShow(J(pv === 'gd' ? 'Google ドライブ' : 'OneDrive') + 'に接続しています'); progressSet(null);
  var t = pv === 'gd' ? (clOk('gd'), mcToken('gd')) : token();
  t.then(function () { fn(); }, function (e) { progressHide(); if (isLoginErr(e) || /login|token|auth/i.test(String(e && e.message || e))) relogin(pv, fn); else fn(); });
}
function openItem(i, ok) {
  var x = (OD.files || [])[+i]; if (!x) return;
  close();
  var b = B();
  if (!ok) { if (b.id === 'tm') { openItem(i, true); return; } alive(b.id, function () { openItem(i, true); }); return; }
  if (HOST && b.deskDownload) {
    progressShow(J(b.name) + 'から読み込んでいます', x.name); progressSet(null);
    GDP = function (d, t) { progressSet(t ? d / t : null, bytes(d) + (t ? '／' + bytes(t) : '')); };
    var tj = b.id === 'tm' ? TM.pj : undefined, src = srcOf(b, x.id), vw = b.id === 'tm' && !TM.canWrite(), kept = '';
    b.deskDownload(x.id, x.name).then(function (path) { GDP = null; progressHide(); return deskKeep(src).then(function (k) { kept = k; return unpackProject(path); }); }).then(function (o) {
      if (!o) return;
      S.od = { pv: b.id, tm: tj, id: x.id, eTag: x.eTag, name: x.name, ro: x.lockedBy || (vw ? { user: '', host: '', viewer: true } : null), p: P }; webMark(src, x.eTag); thumbSoon();
      if (kept) keptToast();
      else if (S.od.ro && S.od.ro.viewer) toast('編集する権限がないため、読み取り専用で開きました');
      if (x.lockedBy) toast(who(x.lockedBy) + ' が編集中のため、読み取り専用で開きました');
      else if (!S.od.ro) take(x.name);
      if (b.id !== 'tm') attachShare(); afterCfg();
    }).catch(function (e) { GDP = null; progressHide(); if (isLoginErr(e)) relogin(b.id, function () { openItem(i); }); else toast('開けませんでした：' + (e && e.message || e)); });
    return;
  }
  progressShow(J(b.name) + 'から読み込んでいます', x.name); progressSet(null);
  webOpen(b.id, x.id, '', x.name, function (d, t) { progressSet(t ? d / t : null, bytes(d) + (t ? '／' + bytes(t) : '')); }, false, function () {
    S.od = { pv: b.id, tm: b.id === 'tm' ? TM.pj : undefined, id: x.id, eTag: x.eTag, name: x.name, ro: x.lockedBy || (b.id === 'tm' && !TM.canWrite() ? { user: '', host: '', viewer: true } : null), p: P }; webMark(srcOf(b, x.id), x.eTag); thumbSoon();
    if (S.od.ro && S.od.ro.viewer) toast('編集する権限がないため、読み取り専用で開きました');
    else if (x.lockedBy) toast(who(x.lockedBy) + ' が編集中のため、読み取り専用で開きました');
    else take(x.name);
    if (b.id !== 'tm') attachShare(); afterCfg();
  }, b.id === 'tm' ? x.size : 0).catch(function (e) { progressHide(); if (isLoginErr(e)) relogin(b.id, function () { openItem(i); }); else toast('開けませんでした：' + (e && e.message || e)); });
}

/** 環境設定の「クラウド」（ブラウザ版） */
/** 軽い版と、使っていない素材（デスクトップ版の環境設定 prefsDev.ts でも使う） */
/* 空き容量：環境設定の「クラウド」を開いたときだけ読む（5 分は読み直さない） */
var QT = {};
function quotaText(q) { return !q ? '調べています…' : q.err ? '読み取れませんでした' : !q.limit ? '上限なし' : sizeText(q.free) + '（全体 ' + sizeText(q.limit) + '）'; }
function quotaRow(prefRow) {
  var L = ['od', 'gd'].filter(clOk); if (!L.length) return '';
  L.forEach(function (pv) {
    var q = QT[pv]; if (q && (q.busy || Date.now() - q.at < 300000)) return;
    QT[pv] = { busy: 1, v: q && q.v };
    cloudQuota(pv).catch(function () { return { err: 1 }; }).then(function (v) { QT[pv] = { v: v, at: v.err ? 0 : Date.now() }; var e = document.querySelector('[data-quota="' + pv + '"]'); if (e) e.textContent = quotaText(v); });
  });
  return prefRow('空き容量', '<span class="t2" style="display:flex;flex-direction:column;gap:4px;text-align:right">' + L.map(function (pv) { return '<span>' + (pv === 'od' ? 'OneDrive' : 'Google ドライブ') + '　<span data-quota="' + pv + '">' + quotaText(QT[pv].v) + '</span></span>'; }).join('') + '</span>');
}
export function toolPrefs(prefRow) { return quotaRow(prefRow) + lightPrefs(prefRow) + (['od', 'gd'].some(clOk) ? prefRow('使っていない素材', btn('調べる…', 'tidyOpen', '', 's')) : ''); }
export function odPrefs(prefRow) {
  function row(b, pre) {
    var u = b.user();
    return prefRow(b.name, '<span class="row" style="gap:10px;flex-wrap:wrap;justify-content:flex-end">' + (u ? '<span class="t2">' + h(u.name || u.email) + '</span>' + (b.ready() ? '' : '<span class="t-wn">切れています</span>' + btn('再ログイン', pre + 'Login', '', 's')) + btn('ログインの解除', pre + 'Logout', '', 's') : '<span class="mu">ログインしていません</span>' + btn('ログイン', pre + 'Login', '', 's')) + '</span>');
  }
  var ln = [OD.link ? 'OneDrive：' + OD.link : '', OD.glink ? 'Google ドライブ：' + OD.glink : ''].filter(Boolean).join('、');
  return '<h3>クラウド</h3>' +
    (odOn() ? row(ODB, 'od') : '') + (gdOn() ? row(GD, 'gd') : '') +
    prefRow('保存する場所', '<span class="pdpath pdval">' + [odOn() ? 'OneDrive' : '', gdOn() ? 'Google ドライブ' : ''].filter(Boolean).join('・') + ' › ' + h(DIR) + '</span>') +
    toolPrefs(prefRow) +
    (yahibo() ? prefRow('Yahibo アカウント', '<span class="t2">' + h(OD.acct || '') + (ln ? '（' + h(ln) + '）' : '') + '</span>') : '');
}

/* ---------- デスクトップ版：保存の写し・ログインの受け渡し ---------- */
var GDP = null; /* 送り・受けの進み具合（gdapi.rs の gd-progress） */
function deskPack(name, cm) {
  if (!HOST.project.current) return Promise.reject(new Error('プロジェクトが開かれていません'));
  return saveNow().then(function () { return window.__TAURI_INTERNALS__.invoke('gd_path', { name: name, pv: B().id === 'tm' ? 'tm:' + TM.pj : null }); }).then(function (path) {
    pShow('プロジェクトをまとめています', name); progressSet(null);
    var pj = forDisk(); (pj.media || []).forEach(function (m) { if (cm && cm[m.id]) m.cm = cm[m.id]; else delete m.cm; });
    return HOST.project.pack(pj, path, true).then(function () { return path; });
  });
}
function deskCode(c) { var x = c.slice(0, 6).toUpperCase(); return x.slice(0, 3) + '-' + x.slice(3); }
var DESK = null, deskOpen = function () { };
function deskLogin(pv) {
  var c = handCode(), k = handKey(), end = Date.now() + 600000;
  var url = SITE + 'app/?gdesk=' + c + (pv === 'od' ? '&p=od' : '') + '#k=' + k;
  DESK = c;
  deskOpen = function () { window.__TAURI_INTERNALS__.invoke('app_open_web', { url: url }).catch(function (e) { toast(String(e)); }); };
  deskOpen();
  dlg((pv === 'od' ? 'OneDrive' : 'Google ドライブ') + 'にログイン', '<p class="mu" role="status">ブラウザでログインしています…</p>' +
    '<div class="odcode"><span class="mu">確認コード</span><b>' + h(deskCode(c)) + '</b></div><p class="t-er" id="odDeskErr" role="alert"></p>',
    btn('ブラウザをもう一度開く', 'gdDeskOpen', '', 'sec') + btn('キャンセル', 'dlgNo', '', 'sec'), 420);
  return new Promise(function (ok, ng) {
    function stop(e) { if (DESK === c) DESK = null; ng(e); }
    function tick() {
      if (DESK !== c || document.getElementById('dlg').hidden) return stop(new Error('cancel'));
      if (Date.now() > end) { close(); return stop(new Error('有効期限が切れました。もう一度ログインしてください')); }
      fetch(SITE + 'api/handoff?c=' + c, { cache: 'no-store' }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { st: r.status, ok: r.ok, j: j }; }); }).then(function (x) {
        if (DESK !== c) return stop(new Error('cancel'));
        if (x.st === 410) { close(); return stop(new Error(x.j.error || '有効期限が切れました')); }
        if (!x.ok || !x.j.d) { setTimeout(tick, 2000); return; }
        return unseal(k, x.j.d).then(function (v) {
          if (pv === 'od') { if (!v || typeof v.at !== 'string' || !v.rt) throw new Error('受け取れませんでした'); store({ at: v.at, rt: v.rt, exp: +v.exp || 0, name: v.name || '', email: v.email || '' }); }
          else if (!gaSet(v)) throw new Error('受け取れませんでした');
          DESK = null; close(); ok(B().user());
        }, function () { close(); stop(new Error('受け取れませんでした')); });
      }, function () { if (DESK === c) setTimeout(tick, 4000); });
    }
    setTimeout(tick, 2000);
  });
}

/* ---------- チームで共有（docs/cloud-sync-plan.md の段階 4） ----------
   - 持ち主が「チームに共有」で、チームのプロジェクト（Scenario Writer）のメンバーに、クラウドのファイルを共有する
     （メンバーが Yahibo アカウントに紐づけたクラウドのメールアドレスに、編集者として。中身はクラウドにだけ置く）
   - 編集するのは 1 人。サーバー（/api/p/<id>/edshare）に、編集中の人・保存の回数を置く。ほかの人は読み取り専用で開く
   - 編集中は 55 秒ごとに知らせる（サーバーは 2 分とだえたら、編集していないと見なす）。読み取り専用のあいだは 55 秒ごと（見ていないときは休む）に調べ、新しい版が保存されたら知らせる */
var SHB = 55000, SHT = 0, SHSEEN = 0;
export function teamWho() { var t = null; try { t = JSON.parse(localStorage.getItem(HOST ? 'yahibo.acct' : 'ysw.team') || 'null'); } catch (e) { } return t && t.pid && t.tok ? t : null; }
export function teamBase() { if (HOST) return SITE.replace(/\/$/, ''); return /^https:$/.test(location.protocol) && /\/editor\//.test(location.pathname) ? location.origin : ''; }
/** チームで共有できるか（Yahibo Studio にログインしているか） */
export function shareOk() { return !!(teamBase() && teamWho()); }
/* projThumb.ts からも使う */
export function teamApi(path, body, keep) { return tapi(path, body, keep); }
function tapi(path, body, keep) {
  var t = teamWho(); if (!t || !teamBase()) return Promise.reject(new Error(HOST ? 'Yahibo Studio でログインしてください' : 'Yahibo Studio にログインしてください'));
  var o = { method: body ? 'POST' : 'GET', headers: { 'x-pid': t.pid, 'x-tok': t.tok }, cache: 'no-store' };
  if (body) { o.headers['content-type'] = 'application/json'; o.body = JSON.stringify(body); }
  if (keep) o.keepalive = true;
  return fetch(teamBase() + '/api/' + path, o).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok && r.status !== 409) { var e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; throw e; } j.status = r.status; return j; });
  });
}
function shOp(sh, op, extra, keep) { return tapi('p/' + encodeURIComponent(sh.pj) + '/edshare', Object.assign({ op: op, prov: sh.pv, fid: sh.fid }, extra || {}), keep); }
function shName(x) { return (x.editorName || 'ほかのメンバー') + 'さん'; }
/** 同時編集（collab.ts）：lead なら、編集中の人としてロックを持つ。lead でなければ（同時編集を続けられないとき）、空いていれば持ち、だめなら読み取り専用にする */
export function coLock(c, lead) {
  var ro = function (u) { if (S.od === c) { c.ro = u; afterCfg(); } };
  if (c.sh) shOp(c.sh, 'take', lead ? { force: true } : null).then(function (r) { if (r.busy) ro({ user: shName(r.share), host: '' }); }).catch(function () { });
  if (c.sh && !c.sh.mine) return;
  setPv(pvOf(c)); var b = B();
  if (lead) { if (!LOCK || LOCK.name !== c.name) take(c.name); return; }
  b.readLock(c.name).then(function (o) { var x = other(o, b); if (x) ro(x); else take(c.name); });
}
/** 同時編集のチケットで分かった、このファイルを編集できるか（管理者がファイルごとに決めた権限も含む）。画面をその状態に合わせる */
export function coPerm(c, write) {
  if (!c || c.p !== P) return;
  if (!write && !(c.ro && c.ro.viewer)) {
    var was = !c.ro;
    c.ro = { user: '', host: '', viewer: true };
    if (LOCK && LOCK.name === c.name) release();
    toast(was ? 'ロールが「閲覧とコメント」のため、読み取り専用になりました' : '編集する権限がないため、読み取り専用で開きました'); afterCfg();
  } else if (write && c.ro && c.ro.viewer) {
    c.ro = null; coLock(c, false);
    toast('このプロジェクトを編集できます'); if (c.sh) shStart(); afterCfg();
  }
}
/** 同時編集：ほかの人が保存した（新しい版の印を受け取り、次の保存で「ほかの場所で保存されています」にならないようにする） */
export function coSavedBy(v) {
  var c = S.od; if (!c || c.p !== P) return;
  c.eTag = v.e; webUnsaved(false, v.e); if (c.sh) { c.sh.ver = Math.max(c.sh.ver, v.v); SHSEEN = c.sh.ver; }
  if (!v.a) toast((v.n || 'メンバー') + 'さんが保存しました');
}
/** 共有をやめる（このプロジェクトを閉じる・切り替えるとき）：編集を手放す */
function shRelease(keep) {
  clearInterval(SHT); SHT = 0;
  var c = S.od; if (!c || !c.sh || c.ro) return Promise.resolve();
  return shOp(c.sh, 'release', null, keep).catch(function () { });
}
document.addEventListener('visibilitychange', function () { if (!document.hidden && SHT && S.od && S.od.ro) shTick(); });
function shStart() {
  clearInterval(SHT);
  SHT = setInterval(shTick, SHB);
}
function shTick() {
  var c = S.od; if (!c || !c.sh || c.p !== P) { clearInterval(SHT); SHT = 0; return; }
  if (coLive()) return; /* 同時に編集しているあいだは、collab.ts が知らせる（coLock） */
  if (!c.ro) {
    shOp(c.sh, 'beat').then(function (j) {
      if (S.od !== c) return;
      if (j.lost && j.viewer) { coPerm(c, false); return; }
      if (j.lost) { c.ro = { user: shName(j.share), host: '' }; c.sh.editorName = j.share.editorName; toast(shName(j.share) + 'が編集を引き継ぎました。読み取り専用になりました'); afterCfg(); }
    }).catch(function () { });
    return;
  }
  if (document.hidden) return;
  tapi('p/' + encodeURIComponent(c.sh.pj) + '/edshare').then(function (j) {
    if (S.od !== c) return;
    var x = (j.shares || []).filter(function (y) { return y.prov === c.sh.pv && y.fid === c.sh.fid; })[0];
    if (!x) return;
    c.sh.editorName = x.editorName; c.ro = x.editor ? { user: shName(x), host: '' } : c.ro.viewer ? c.ro : { user: '', host: '', free: true };
    if (x.ver > c.sh.ver && x.ver > SHSEEN) {
      SHSEEN = x.ver;
      PV = c.pv;
      dlg('新しいバージョンが保存されました', '<p>「' + h(c.name.replace(/\.matsuko$/i, '')) + '」が' + (x.sbyName ? ' ' + h(x.sbyName) + ' さんによって' : '') + '保存されました。</p>', btn('あとで', 'dlgNo', '', 'sec') + btn('読み込み直す', 'shReload', '', 'pri'), 420);
    }
  }).catch(function () { });
}
/** 持ち主が自分のファイルを開いた・保存したとき：共有していれば、編集を始める */
function attachShare() {
  var c = S.od; if (!c || c.sh || !shareOk()) return;
  tapi('edshares').then(function (j) {
    if (S.od !== c) return;
    var x = (j.shares || []).filter(function (y) { return y.mine && y.prov === c.pv && y.fid === c.id; })[0];
    if (!x) return;
    c.sh = { pj: x.pj, pjName: x.pjName, pv: x.prov, fid: x.fid, drive: x.drive, ver: x.ver, mine: true, editorName: '' };
    return shOp(c.sh, 'take').then(function (r) {
      if (S.od !== c) return;
      if (r.busy) { c.ro = { user: shName(r.share), host: '' }; toast(shName(r.share) + 'が編集中のため、読み取り専用で開きました'); }
      shStart(); afterCfg();
    });
  }).catch(function () { });
}

/* 「チームに共有」：チームのプロジェクトを選ぶ → メンバーに共有 */
var SHL = [];
function shareStart() {
  var c = cur();
  if (!shareOk()) return toast(HOST ? 'Yahibo Studio でログインしてください' : 'Yahibo Studio にログインしてください');
  if (c && c.sh && !c.sh.mine) return moveOther(c);
  if (c && c.pv === 'tm') { dlg('チームに共有', '<p>「' + h(TM.titleOf(c.tm)) + '」のチームで共有しています。</p>', btn('招待コード…', 'teamMng', c.tm, 'sec') + btn('閉じる', 'dlgNo', '', 'pri'), 460); return; }
  if (c) PV = c.pv;
  dlg('チームに共有', '<p class="mu">読み込んでいます…</p>', btn('閉じる', 'dlgNo', '', 'sec'), 520);
  tapi('projects').then(function (j) {
    SHL = (j.projects || []).filter(function (p) { return p && p.id && (p.roles || []).some(function (r) { return r !== '閲覧者'; }); });
    var def = (c && c.sh && c.sh.pj) || ((P.settings && P.settings.script) || {}).team;
    dlg('チームに共有', '<p class="mu">' + (c ? J(NM()) + '› ' + h(DIR) + ' › ' + h(c.name) : h(projName() || '無題のプロジェクト')) + '</p>' + (SHL.length ? '<div class="odl">' + SHL.map(function (p, i) {
      var on = c && c.sh && c.sh.pj === p.id;
      return '<div class="odr"><div class="odn"><b title="' + h(pjLabel(p)) + '">' + h(pjLabel(p) || '無題のプロジェクト') + '</b><span class="mu">' + h((p.roles || []).join('・')) + '・' + (p.members || 1) + '人' + (on ? '・共有中' : p.store ? '・チームの保存先に保存' : '') + '</span></div>' +
        (on ? btn('共有をやめる', 'shareStop', String(i), 's') + (p.store ? btn('チームの保存先に移す…', 'shareMove', String(i), 's') : '') : '') + btn(on ? 'もう一度共有' : '共有', 'shareTo', String(i), p.id === def ? 'pri' : 'sec') + '</div>';
    }).join('') + '</div>' : '<p class="mu">チームのプロジェクトがありません</p>'), btn('チームの管理…', 'teamMng', '', 'sec') + btn('閉じる', 'dlgNo', '', SHL.length ? 'sec' : 'pri'), 520);
  }).catch(function (e) { dlg('チームに共有', '<p class="t-er">' + h(e.message) + '</p>', btn('閉じる', 'dlgNo', '', 'pri'), 480); });
}
/** チームの保存先に保存して共有する */
function shareStore(p) {
  var p0 = P;
  tmList(!tmCached().some(function (x) { return x.id === p.id && x.store; })).then(function () {
    return cloudSaveAs('tm:' + p.id, fname());
  }).then(function () { if (P === p0 && S.od && S.od.pv === 'tm' && S.od.tm === p.id) toast('「' + (p.name || '') + '」のチームに共有しました。これからの変更は、共有したプロジェクトに保存されます'); }, function (e) { toast('共有できませんでした：' + (e && e.message || e)); });
}
/** チームの保存先がなく、開けないメンバーがいる（mem）・まだクラウドに保存していない（null） */
function shareNo(i, p, mem) {
  var adm = (p.roles || []).indexOf('管理者') >= 0, can = adm && !HOST;
  dlg(mem ? 'クラウドに接続していないメンバーがいます' : 'チームの保存先がありません',
    (mem ? '<p>このまま共有すると、次のメンバーは開けません。</p><div class="odl">' + mem.map(function (m) { return '<div class="odr"><div class="odn"><b>' + h(m.name || '名前なし') + '</b></div></div>'; }).join('') + '</div>' : '') +
    '<p>' + (can ? '管理者の Google ドライブをチームの保存先にすると、メンバー全員が開けます。' : adm ? 'ブラウザ版で Google ドライブをチームの保存先にすると、メンバー全員が開けます。' : '管理者がチームの保存先を接続すると、メンバー全員が開けます。') + (mem ? '' : HOST ? 'Google ドライブに保存してから共有することもできます。' : 'OneDrive か Google ドライブに保存してから共有することもできます。') + '</p>',
    btn('キャンセル', 'dlgNo', '', 'sec') + (mem ? btn('このまま共有', 'shareAny', String(i), can ? 'sec' : 'pri') : '') + (can ? btn('Google ドライブを接続', 'shareConn', String(i), 'pri') : ''), 500);
}
function shareConn(i) {
  var p = SHL[+i]; if (!p) return;
  if (!tmCached().some(function (x) { return x.id === p.id; })) tmList(true);
  cloudLogin('tm:' + p.id).then(function () { p.store = 'gd'; return tmList(true); }).then(function () { close(); shareStore(p); }, function (e) { var m = String(e && e.message || e); if (m !== 'cancel') toast(m === 'popup' ? 'ポップアップを許可してください' : '接続できませんでした：' + m); });
}
function shareTo(i, any) {
  var p = SHL[+i], c = cur(); if (!p) return;
  /* 置き場所を自動で決める：チームの保存先があれば、そこに保存する（クラウドにつないでいないメンバーも開ける） */
  if (p.store && !(c && c.sh && c.sh.pj === p.id)) { close(); shareStore(p); return; }
  if (!c) { shareNo(i, p, null); return; }
  PV = c.pv; var b = B(), pv = c.pv;
  dlg('チームに共有', '<p class="mu" role="status">「' + h(p.name || '') + '」のメンバーに共有しています…</p>', btn('閉じる', 'dlgNo', '', 'sec'), 480);
  var mem = [];
  tapi('p/' + encodeURIComponent(p.id) + '/edshare?mails=' + pv).then(function (j) {
    mem = j.members || [];
    if (any !== 'any' && !(c.sh && c.sh.pj === p.id) && mem.some(function (m) { return !m.email; })) { shareNo(i, p, mem.filter(function (m) { return !m.email; })); throw new Error('STOP'); }
    var emails = mem.filter(function (m) { return m.email; }).map(function (m) { return m.email; });
    return (pv === 'gd' ? b.share(c.id, emails) : odShare(c.id, emails));
  }).then(function (res) {
    var drive = res.drive || '';
    return shOpAdd(p.id, pv, c, drive).then(function () { return res; });
  }).then(function (res) {
    var by = {}; (res.list || res).forEach(function (r) { by[r.email] = r; });
    c.sh = { pj: p.id, pjName: p.name || '', pv: pv, fid: c.id, drive: res.drive || '', ver: 0, mine: true, editorName: '' };
    if (!c.ro) shStart();
    /* 素材を別に置いて保存したファイルは、メンバーが読めるように、素材を入れた形で保存し直す */
    if (!c.ro && (c.diff || P.media.some(function (m) { return m.cm; }))) setTimeout(function () { odSave(false); }, 0);
    var rows = mem.map(function (m) {
      var r = m.email ? by[m.email] : null;
      var st = !m.email ? '<span class="t-wn">クラウドの紐づけがありません</span>' : r && r.ok ? '共有しました（' + h(m.email) + '）' : '<span class="t-er">共有できませんでした' + (r && r.err ? '：' + h(r.err) : '') + '</span>';
      return '<div class="odr"><div class="odn"><b>' + h(m.name || '名前なし') + '</b><span class="mu">' + st + '</span></div></div>';
    }).join('');
    dlg('「' + h(p.name || '') + '」に共有しました', rows ? '<div class="odl">' + rows + '</div>' : '<p class="mu">ほかのメンバーがいません</p>', btn('閉じる', 'dlgNo', '', 'pri'), 520);
  }).catch(function (e) {
    if (String(e && e.message) === 'STOP') return;
    if (isLoginErr(e)) { relogin(pv, function () { shareTo(i, any); }); return; }
    dlg('チームに共有', '<p class="t-er">共有できませんでした：' + h(e.message || e) + '</p>', btn('閉じる', 'dlgNo', '', 'pri'), 480);
  });
}
/* ---------- クラウドで共有しているファイルを、チームの保存先に移す（share-unify-plan.md の U2） ----------
   写しを保存先に作ってから、コメントとロールを写し、前の共有をやめる。元のファイルは残す。変更履歴は元のファイルに残る */
var MOVE = null;
/** ほかのメンバーのファイル：管理者だけが移せる */
function moveOther(c) {
  var no = function () { toast('ほかのメンバーのファイルは共有できません'); };
  tapi('projects').then(function (j) {
    var p = (j.projects || []).filter(function (x) { return x && x.id === c.sh.pj; })[0];
    if (!p || !p.store || (p.roles || []).indexOf('管理者') < 0 || S.od !== c) return no();
    SHL = [p]; shareMove(0);
  }).catch(no);
}
function shareMove(i) {
  var p = SHL[+i], c = cur(); if (!p || !c || !c.sh) return;
  if (c.ro) return toast('読み取り専用で開いているため、移せません');
  if (coLive()) return toast('ほかのメンバーが開いています。全員がこのプロジェクトを閉じてから移してください');
  dlg('チームの保存先に移す', '<p>「' + h(c.name.replace(/\.matsuko$/i, '')) + '」の写しを「' + h(p.name || '') + '」のチームの保存先に保存し、これからはそちらを共有します。クラウドに接続していないメンバーも開けるようになります。</p>' +
    '<p class="mu">コメントと、メンバーごとのロールも移します。変更履歴は元のファイルに残ります。元のファイルは削除しませんが、共有は終了し、これからの変更は反映されません。</p>',
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('移す', 'shareMoveOk', String(i), 'pri'), 500);
}
function shareMoveOk(i) {
  var p = SHL[+i], c = cur(); close(); if (!p || !c || !c.sh || c.ro || coLive()) return;
  MOVE = { p: P, pj: p.id, sh: c.sh, at: Date.now() };
  tmList(!tmCached().some(function (x) { return x.id === p.id && x.store; })).then(function () { return cloudSaveAs('tm:' + p.id, fname()); }).catch(function (e) { MOVE = null; toast('移せませんでした：' + (e && e.message || e)); });
}
/* 保存先に保存できたとき（odSave から） */
function moved(c) {
  var m = MOVE; MOVE = null; if (!m || m.p !== P || m.pj !== c.tm || Date.now() - m.at > 1800000) return;
  shOp(m.sh, 'move', { to: c.id }).then(function () {
    toast('チームの保存先に移しました。これからの変更は、チームの保存先に保存されます');
    /* 先に読み込んだコメントの一覧に、移したコメントを足す */
    setTimeout(function () { if (S.od === c || (S.od && S.od.id === c.id)) tapi('p/' + encodeURIComponent(c.tm) + '/edcm?prov=tm&fid=' + encodeURIComponent(c.id)).then(function (j) { cmMerge(j.cm); }).catch(function () { }); }, 1500);
  }, function (e) { toast('チームの保存先に保存しましたが、コメントとロールを移せませんでした。前の共有も残っています：' + (e.message || e)); });
}
function shareStop(i) {
  var p = SHL[+i], c = cur(); if (!p || !c || !c.sh) return;
  dlg('共有をやめる', '<p>「' + h(p.name || '') + '」のメンバーの Yahibo Studio に、このプロジェクトを出さないようにします。クラウドのファイルとその共有の設定は、そのまま残ります。</p>',
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('共有をやめる', 'shareStopOk', String(i), 'pri'), 460);
}
function shareStopOk(i) {
  var p = SHL[+i], c = cur(); close(); if (!p || !c || !c.sh) return;
  shOp(c.sh, 'del').then(function () { c.sh = null; clearInterval(SHT); SHT = 0; toast('「' + (p.name || '') + '」との共有をやめました'); afterCfg(); }, function (e) { toast('共有をやめられませんでした：' + (e.message || e)); });
}
/** 上の帯：開いているクラウドのプロジェクトの状態（render.ts）。押すと、読み取り専用の窓か「チームに共有」 */
export function cloudBadge() {
  var c = S.od; if (!c || c.p !== P) return '';
  var NMS = { od: 'OneDrive', gd: 'Google ドライブ', tm: 'チームの保存先' };
  var t = c.pv === 'tm' ? TM.titleOf(c.tm) : c.sh ? (c.sh.pjName ? c.sh.pjName : 'チーム') : NMS[c.pv] || '';
  var ro = c.ro ? (c.ro.viewer ? '閲覧のみ' : c.ro.free ? '読み取り専用' : (c.ro.user || 'ほかのメンバー') + ' が編集中') : c.sh ? '編集中' : '';
  var tip = (c.sh ? 'チームで共有：' + (c.sh.pjName || '') + '（' + (NMS[c.pv] || '') + '）' : NMS[c.pv] + '：' + c.name) + (ro ? '・' + ro : '');
  return '<button class="odst' + (c.ro ? ' ro' : '') + '"' + (c.ro ? ' data-a="cloudRo"' : ' data-a="teamShare"') + ' title="' + h(tip) + '" aria-label="' + h(tip) + '">' +
    '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' + (c.sh || c.pv === 'tm' ? '<circle cx="7" cy="8" r="2.5"/><circle cx="13.5" cy="8" r="2.5"/><path d="M2.5 16c.6-2.4 2.3-3.6 4.5-3.6s3.9 1.2 4.5 3.6M11 12.6c.8-.2 1.6-.2 2.5-.2 2.2 0 3.9 1.2 4.5 3.6"/>' : '<path d="M6 15.5h8.5a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 5.3 7.7 4 4 0 0 0 6 15.5z"/>') + '</svg>' +
    '<span>' + h(t) + '</span>' + (ro ? '<span class="odst-s">' + h(ro) + '</span>' : '') + '</button>';
}
function shOpAdd(pj, pv, c, drive) { return tapi('p/' + encodeURIComponent(pj) + '/edshare', { op: 'add', prov: pv, fid: c.id, name: c.name, drive: drive || undefined }); }
/** OneDrive：メンバーを編集者にする（招待のメールは送らない）。{ list, drive } */
function odShare(id, emails) {
  return g('/me/drive/items/' + encodeURIComponent(id) + '?$select=id,parentReference').then(jsonOrThrow).then(function (it) {
    var drive = it.parentReference && it.parentReference.driveId || '';
    return Promise.all(emails.map(function (m) {
      return g('/me/drive/items/' + encodeURIComponent(id) + '/invite', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recipients: [{ email: m }], roles: ['write'], requireSignIn: true, sendInvitation: false }) })
        .then(jsonOrThrow).then(function () { return { email: m, ok: true }; }, function (e) { if (String(e.message) === 'LOGIN') throw e; return { email: m, ok: false, err: String(e.message || e) }; });
    })).then(function (list) { return { list: list, drive: drive }; });
  });
}

/* 共有されたプロジェクトを開く（Portal の「チームで共有」から） */
var SHOPEN = null;
export function openShare(pj, pv, fid) {
  if ((pv !== 'od' && pv !== 'gd') || !/^[A-Za-z0-9_-]{1,40}$/.test(pj) || !/^[A-Za-z0-9!_.-]{1,200}$/.test(fid)) return;
  early(pv);
  if (OD.cfg === undefined || (OD.cfg === null && HOST && !(openShare.n > 20))) { openShare.n = (openShare.n || 0) + 1; check(); setTimeout(function () { openShare(pj, pv, fid); }, 500); return; }
  if ((pv === 'od' && !odOn()) || (pv === 'gd' && !gdOn())) { stop('このクラウドは使えません'); return; }
  if (!shareOk()) { progressHide(); toast(HOST ? 'Yahibo Studio でログインしてください' : 'Yahibo Studio にログインしてください'); return; }
  SHOPEN = [pj, pv, fid];
  PV = pv;
  tapi('p/' + encodeURIComponent(pj) + '/edshare').then(function (j) {
    var x = (j.shares || []).filter(function (y) { return y.prov === pv && y.fid === fid; })[0];
    if (!x) { stop('共有されたファイルが見つかりませんでした'); return; }
    var go = function () { shOpen(pj, x); };
    if (!B().ready() || (pv === 'od' && !x.mine && !odAll())) progressHide();
    if (!B().ready()) { again = go; dlg(J(NM()) + 'にログイン', '', btn('キャンセル', 'dlgNo', '', 'sec') + btn('ログイン', 'odRelogin', pv, 'pri'), 420); return; }
    if (pv === 'od' && !x.mine && !odAll()) { again = go; dlg('OneDrive のアクセス権限を更新', '<p>ほかのメンバーの OneDrive のファイルを開くために、もう一度ログインしてください。</p>', btn('キャンセル', 'dlgNo', '', 'sec') + btn('ログイン', 'odLoginAll', '', 'pri'), 440); return; }
    go();
  }).catch(function (e) { progressHide(); toast('開けませんでした：' + (e && e.message || e)); });
}
function shOpen(pj, x, ok) {
  if (!ok) { PV = x.prov === 'gd' ? 'gd' : 'od'; alive(PV, function () { shOpen(pj, x, true); }); return; }
  var b = B(), pv = x.prov, mine = x.mine;
  if (HOST && pv === 'od' && !mine) { progressHide(); toast('OneDrive で共有されたプロジェクトは、ブラウザ版で開きます'); window.__TAURI_INTERNALS__.invoke('app_open_web', { url: SITE + 'editor/?share=' + pj + '&cloud=od&id=' + encodeURIComponent(x.fid) }).catch(function () { }); return; }
  var sh = { pj: pj, pjName: x.pjName || '', pv: pv, fid: x.fid, drive: x.drive, ver: x.ver, mine: mine, editorName: x.editorName };
  progressShow(J(b.name) + 'から読み込んでいます', x.name); progressSet(null);
  /* 1. 読めるか（Google ドライブ：選んでいなければ 404）と、今の版 */
  var metaP = pv === 'gd' ? b.meta(x.fid).then(function (m) { return { eTag: m.version, name: m.name }; })
    : g((x.drive && !mine ? '/drives/' + encodeURIComponent(x.drive) : '/me/drive') + '/items/' + encodeURIComponent(x.fid) + '?$select=id,name,eTag').then(jsonOrThrow).then(function (m) { return { eTag: m.eTag, name: m.name }; });
  var info = null, ro = null, kept = '';
  metaP.then(function (m) {
    info = m;
    /* 2. 編集を始める（ほかの人が編集中・閲覧者なら読み取り専用） */
    return shOp(sh, 'take').then(function (r) { if (r.busy) ro = { user: shName(r.share), host: '' }; }, function (e) { if (e.status === 403) ro = { user: '', host: '', viewer: true }; else throw e; });
  }).then(function () {
    var onp = function (d, t) { progressSet(t ? d / t : null, bytes(d) + (t ? '／' + bytes(t) : '')); };
    if (HOST && b.deskDownload) { GDP = onp; return b.deskDownload(x.fid, info.name, mine ? '' : x.drive).then(function (path) { GDP = null; progressHide(); return deskKeep(pv + ':' + x.fid).then(function (k) { kept = k; return unpackProject(path); }); }); }
    var old = RELOAD; RELOAD = '';
    return webOpen(pv, x.fid, mine ? '' : x.drive, info.name, onp, !!old, function () { if (old) webDrop(old); });
  }).then(function (o) {
    if (!o) { if (!ro) shOp(sh, 'release').catch(function () { }); return; }
    S.od = { pv: pv, id: x.fid, eTag: info.eTag, name: info.name, ro: ro, p: P, sh: sh };
    webMark(pv + ':' + x.fid, info.eTag);
    SHSEEN = sh.ver;
    if (kept) keptToast();
    if (ro) toast(ro.viewer ? '編集する権限がないため、読み取り専用で開きました' : ro.user + 'が編集中のため、読み取り専用で開きました');
    else if (mine) take(info.name);
    shStart(); afterCfg();
  }).catch(function (e) {
    GDP = null; progressHide();
    if (isLoginErr(e)) { relogin(pv, function () { shOpen(pj, x); }); return; }
    if (pv === 'gd' && !mine && (e.status === 404 || e.status === 403)) { gdNeedPick(pj, x); return; }
    toast('開けませんでした：' + (e && e.message || e));
  });
}
/* Google ドライブ：共有されたファイルは、選ぶまで読めない（drive.file の決まり） */
var PICKX = null;
function gdNeedPick(pj, x) {
  PICKX = [pj, x];
  if (HOST) {
    dlg('「' + h(x.name.replace(/\.matsuko$/i, '')) + '」を使えるようにする', '<p>ブラウザ版で、このファイルを一度選んでください。選んだあと、もう一度開いてください。</p>',
      btn('キャンセル', 'dlgNo', '', 'sec') + btn('ブラウザで開く', 'shPickWeb', '', 'sec') + btn('もう一度開く', 'shPickAgain', '', 'pri'), 460);
    return;
  }
  dlg('「' + h(x.name.replace(/\.matsuko$/i, '')) + '」を使えるようにする', '<p>' + h(x.ownerName || 'メンバー') + ' さんの Google ドライブのファイルです。一度だけ、ファイルを選んでください。</p>',
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('ファイルを選ぶ', 'shPick', '', 'pri'), 460);
}
function shReload() {
  var c = S.od; close(); if (!c || !c.sh) return;
  var sh = c.sh; clearInterval(SHT);
  /* ブラウザ版：前の写しは、新しい版を開いたあとに片付ける（一覧に同じプロジェクトが増えないように） */
  RELOAD = HOST ? '' : webCurId();
  if (!c.ro) shOp(sh, 'release').catch(function () { });
  S.od = null;
  openShare(sh.pj, sh.pv, sh.fid);
}
var RELOAD = '';
function shTake() {
  var c = cur(); close(); if (!c || !c.sh) return;
  shOp(c.sh, 'take', { force: true }).then(function (r) {
    if (S.od !== c) return;
    if (r.status === 409) { toast('編集を引き継げませんでした'); return; }
    /* 引き継ぐ前に保存された版があれば、読み込み直す */
    if (r.share && r.share.ver > c.sh.ver) { toast('新しいバージョンを読み込んでから編集します'); shReload(); return; }
    c.ro = null; toast('編集を引き継ぎました'); shStart(); afterCfg();
  }).catch(function (e) { toast(e.status === 403 ? '閲覧者は編集できません' : '編集を引き継げませんでした：' + (e.message || e)); });
}
/** 保存の前：共有のファイルなら、ほかの人が編集中でないか・新しい版がないかを確かめる */
function shCheck(c, force) {
  if (!c || !c.sh) return Promise.resolve();
  /* 同時に編集しているとき：保存する人が、いったん編集中の人になる（新しい版があるかは、クラウドの版の印で確かめる） */
  if (coLive()) return shOp(c.sh, 'take', { force: true });
  return tapi('p/' + encodeURIComponent(c.sh.pj) + '/edshare').then(function (j) {
    var x = (j.shares || []).filter(function (y) { return y.prov === c.sh.pv && y.fid === c.sh.fid; })[0];
    if (!x) { c.sh = null; return; }
    if (!x.editor) return shOp(c.sh, 'take').then(function (r) { if (r.busy) { c.ro = { user: shName(r.share), host: '' }; throw new Error('RO'); } if (!force && r.share && r.share.ver > c.sh.ver && r.share.sby !== (teamWho() || {}).pid) throw new Error('CHANGED'); });
    if (x.editor && x.editor !== (teamWho() || {}).pid) { c.ro = { user: shName(x), host: '' }; throw new Error('RO'); }
    if (!force && x.ver > c.sh.ver && x.sby !== (teamWho() || {}).pid) throw new Error('CHANGED');
  });
}
function shSaved(c) {
  if (!c || !c.sh) return;
  shOp(c.sh, 'saved').then(function (j) { if (j.share) { c.sh.ver = j.share.ver; SHSEEN = c.sh.ver; } }).catch(function () { });
}

/* 読み込んだときの準備（main.ts が、ACT ができた後に呼ぶ） *//* 読み込んだときの準備（main.ts が、ACT ができた後に呼ぶ） */
/* ---------- 保存・開くの画面（fileDialog.ts）から使う ---------- */
export var CLOUD_DIR = DIR;
export function cloudBack(pv) { return /^tm:/.test(pv) ? TM.use(pv.slice(3)) : pv === 'gd' ? GD : ODB; }
/** 一覧（新しい順。lockedBy：ほかの人が使っていれば、その人） */
export function cloudList(pv, re) {
  var b = cloudBack(pv);
  return b.list(re).then(function (L) { L.forEach(function (x) { if (x.lockedBy === undefined) x.lockedBy = other(x.lock, b); }); L.sort(function (x, y) { return y.mt - x.mt; }); return L; });
}
export function cloudLogin(pv) {
  if (setPv(pv) === 'tm') return TM.login().then(function (u) { toast('「' + TM.title() + '」のチームの保存先に Google ドライブをつなぎました'); afterCfg(); return u; });
  return odLogin().then(function (u) { afterCfg(); return u; }); }
/* ---------- ブラウザ版：写しをクラウドのファイルにつなぎ直す ----------
   開いたクラウドのファイルは、このブラウザに写しがある。読み込み直し・「最近使ったプロジェクト」・「このブラウザ」から写しを開いたときも、
   元のファイルにつないで、保存・同時編集を続けられるようにする。
   - クラウドの版が写しのもとと同じ：そのままつなぐ
   - クラウドのほうが新しい：クラウドのファイルを開く（保存していない変更のある写しは、webMark が別のプロジェクトとして残す） */
var HERE = HOST ? 'この PC ' : 'このブラウザ';
function keptToast() { toast('クラウドのファイルを開きました。クラウドに保存していなかった変更は、「' + (P.name || '無題のプロジェクト') + ' のコピー」としてこの PC に残しました'); }
var PORTAL = !HOST && /[?&]cloud=/.test(location.search), RLN = 0;
function srcNow() { var e = webCur(), m = e && /^(od|gd|tm):(.+)$/.exec(e.src || ''); if (!m) return null; var k = m[1] === 'tm' ? m[2].indexOf('/') : -1; return m[1] === 'tm' && k < 0 ? null : { pv: m[1], pj: k < 0 ? '' : m[2].slice(0, k), id: m[2].slice(k + 1), sv: e.sv, sd: e.sd }; }
/** つなぐ。結果：'ok'・'new'（クラウドのほうが新しい。つないでいない）・'login'・''（つなげない）。
    save：保存の前。新しくてもつなぐ（写しのもとの版の印を持たせるので、保存のときに確かめる画面が出る） */
function link(e, save) {
  var p = P, pv = e.pv, x = null, info = null, b;
  if (pv === 'tm' ? !TM_ON() : pv === 'od' ? !odOn() : !gdOn()) return Promise.resolve('');
  return (pv === 'tm' ? tmList() : shareOk() ? tapi('edshares').then(function (j) { x = (j.shares || []).filter(function (y) { return y.prov === pv && y.fid === e.id; })[0] || null; }) : Promise.resolve()).then(function () {
    setPv(pv === 'tm' ? 'tm:' + e.pj : pv); b = B();
    if (!b.ready()) return pv === 'tm' ? '' : x ? 'login' : '';
    return (pv !== 'od' ? b.meta(e.id).then(function (m) { return { eTag: m.version, name: m.name }; })
      : g((x && x.drive && !x.mine ? '/drives/' + encodeURIComponent(x.drive) : '/me/drive') + '/items/' + encodeURIComponent(e.id) + '?$select=id,name,eTag').then(jsonOrThrow)).then(function (m) {
      info = m; if (P !== p || cur()) return '';
      if (!save && String(m.eTag) !== e.sv) return 'new';
      var sh = x ? { pj: x.pj, pjName: x.pjName || '', pv: pv, fid: x.fid, drive: x.drive, ver: x.ver, mine: x.mine, editorName: x.editorName } : null, ro = null;
      return (sh ? shOp(sh, 'take').then(function (r) { if (r.busy) ro = { user: shName(r.share), host: '' }; }, function (er) { if (er.status === 403) ro = { user: '', host: '', viewer: true }; else throw er; })
        : pv === 'tm' && !TM.canWrite() ? Promise.resolve(ro = { user: '', host: '', viewer: true })
        : b.readLock(info.name).then(function (o) { ro = other(o, b); }, function () { })).then(function () {
        if (P !== p || cur()) { if (sh && !ro) shOp(sh, 'release').catch(function () { }); return ''; }
        setPv(pv === 'tm' ? 'tm:' + e.pj : pv);
        S.od = { pv: pv, tm: pv === 'tm' ? e.pj : undefined, id: e.id, eTag: e.sv || '?', name: info.name, ro: ro, p: P, sh: sh || undefined };
        if (sh) { SHSEEN = sh.ver; shStart(); }
        if (!ro && (!sh || sh.mine)) take(info.name);
        afterCfg(); draw(); return 'ok';
      });
    });
  });
}
/* ほかの画面（プロジェクトの一覧など）が開いている間は待つ。その間に別のプロジェクトを開いたら、何もしない */
function whenFree(n, fn) { if (n !== RLN) return; if (!document.getElementById('dlg').hidden || progressOn()) { setTimeout(function () { whenFree(n, fn); }, 400); return; } fn(); }
/** 写しを開いたとき（webProjects.ts の loadWeb から） */
export function cloudRelink(tries) {
  if (PORTAL) { PORTAL = false; return; }
  var n = tries ? RLN : ++RLN, e = srcNow(), p = P, key = e && e.pv + e.pj + e.id; if (!e || cur()) return;
  tries = tries || 1;
  /* クラウドの設定は、起動のあとに届く */
  if (e.pv !== 'tm' && !OD.cfg) { if (tries < 20) setTimeout(function () { if (n === RLN && P === p) cloudRelink(tries + 1); }, 500); return; }
  link(e, false).then(function (r) {
    if (n === RLN && r === 'ok' && e.sd && S.od && S.od.p === P) { S.dirty = true; S.edAt = Date.now(); draw(); }
    if (n !== RLN || r === 'ok' || !r) return;
    whenFree(n, function () {
      var z = srcNow(); if (!z || z.pv + z.pj + z.id !== key || cur()) return;
      if (r === 'login') return relogin(e.pv, function () { cloudRelink(); });
      /* 前の版で開いた写しは、保存していない変更があるか分からないので、残す */
      if (z.sv == null) webUnsaved(true);
      (HOST ? saveNow() : flushWeb()).then(function () { if (e.pv === 'tm') openTeamFile(e.pj, e.id); else openAny(e.pv, e.id); });
    });
  }, function (er) {
    if (n !== RLN || P !== p || cur()) return;
    if (isLoginErr(er)) return whenFree(n, function () { relogin(e.pv, function () { cloudRelink(); }); });
    if (er && (er.status === 404 || er.status === 403)) return toast('クラウドのファイルが見つからないため、' + HERE + 'に保存した内容を開きました');
    /* つながらないとき：間をあけてやり直す */
    if (tries === 1) toast('クラウドに接続できないため、' + HERE + 'に保存した内容を開きました。接続すると、自動で接続し直します');
    setTimeout(function () { if (n === RLN && P === p) cloudRelink(tries + 1); }, Math.min(60000, 5000 * Math.pow(2, tries - 1)));
  });
}
function openAny(pv, id) {
  if (!shareOk()) return openById(pv, id);
  tapi('edshares').then(function (j) { var x = (j.shares || []).filter(function (y) { return y.prov === pv && y.fid === id; })[0]; if (x && !x.mine) openShare(x.pj, pv, id); else openById(pv, id); }, function () { openById(pv, id); });
}
/** 保存の前に、開き直したプロジェクトをつなぎ直す（つなげたら true） */
export function cloudReattach() {
  var e = srcNow(); if (cur() || !e) return Promise.resolve(!!cur());
  RLN++;
  return link(e, true).then(function (r) { return r === 'ok'; }, function () { return false; });
}
/* ---------- 差分の保存：素材を「Yahibo Media/.projects」に 1 つずつ置く（media/cloud.ts） ----------
   素材の名前は「素材の ID_大きさ_名前」。同じ名前がもうあれば送らない。結果：素材の ID → { pv, id, n, size } */
function cmKey(m, size) { return (m.id + '_' + size + '_' + String(m.f || m.n || 'media').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')).slice(0, 180); }
var SLIM = 512 * 1024, CMH = null; /* CMH：最後に調べた .projects の中身（軽い版を作るとき） */
/** デスクトップ版：PC のファイルを .projects に送る */
export function cmSend(pv, key, path) {
  return projMediaWhere(pv, key).then(function (w) {
    if (isTm(pv)) { var t = tmWho(); return window.__TAURI_INTERNALS__.invoke('gd_upload', { at: t && t.tok, pid: t && t.pid, tm: pv.slice(3), path: path, id: null, parent: w, name: key }); }
    return pv === 'od' ? odDeskUpload(w, path, null, true) : mcToken('gd').then(function (at) { return window.__TAURI_INTERNALS__.invoke('gd_upload', { at: at, path: path, id: null, parent: w, name: key }); });
  });
}
function cmLight() { var c = CMH; CMH = null; if (c) lightAfter(c.pv, c.out, c.have); }
function cmPrep(pv, onp) {
  clOk(pv);
  progressSet(null, '素材を確かめています…');
  return projMediaList(pv).then(function (have) {
    var L = P.media.filter(function (m) { return m.file && (!HOST || (m.path && !m.missing)); });
    var out = {}, tm = isTm(pv), slim = 0, ids = {}, use = {};
    if (tm) shareNote(true, L); /* 再配布に条件のある 3D モデル（glb.ts） */
    Object.keys(have).forEach(function (k) { ids[have[k].id] = 1; });
    /* チームの素材（m.tmf）：写しを送らず、その素材を参照する。確かめられないとき・削除されたときは、今までどおり送る */
    var ref = function (m) { return tm && m.tmf && m.tmf.id && isTm(m.tmf.pv) && tmSame(m.tmf.pv, pv) ? m.tmf.id : ''; };
    var ask = L.filter(function (m) { return ref(m) && !ids[ref(m)] && +m.tmf.size > SLIM; }).map(ref).filter(function (x, i, a) { return a.indexOf(x) === i; });
    var seq = ask.length ? tmUse(pv, ask).then(function (r) { r.forEach(function (x) { use[x] = 1; }); }, function () { }) : Promise.resolve();
    L.forEach(function (m, i) {
      seq = seq.then(function () {
        return (HOST ? Promise.resolve({ size: m.size || 0 }) : IDB.get('files', m.id).then(function (b) { return b && b.arrayBuffer ? { size: b.size, b: b, lt: lightOf(m, b.size) } : null; })).then(function (x) {
          if (!x) return;
          /* 手元にあるのが軽い版：元の素材をそのまま参照する。参照できないときだけ、元を受け取ってから送る */
          if (x.lt) x.size = x.lt.size;
          var key = cmKey(m, x.size), o = have[key];
          if (o) { out[m.id] = { pv: pv, id: o.id, n: key, size: x.size }; return; }
          var rf = ref(m); if (rf && x.size === +m.tmf.size && (ids[rf] || use[rf])) { out[m.id] = { pv: pv, id: rf, n: key, size: x.size }; return; }
          if (x.lt && x.lt.pv === pv && ids[x.lt.id]) { out[m.id] = { pv: pv, id: x.lt.id, n: x.lt.n || key, size: x.size }; return; }
          /* チーム：小さい素材は、合わせて 3 MB までプロジェクトのファイルに入れる（1 つずつ送るより回数が少ない） */
          if (tm && x.size && x.size <= SLIM && slim + x.size <= 3 * 1048576) { slim += x.size; return; }
          progressSet(0, '素材を送っています ' + (i + 1) + '／' + L.length + '：' + (m.f || m.n || ''));
          var up = xfNote(m.f || m.n || '', 'up', isTm(pv) ? 'チームの保存先' : cloudName(pv), x.size, function (on2) { var both = function (d, t) { on2(d, t); if (onp) onp(d, t); }; return HOST ? cmSend(pv, key, m.path) : (x.lt ? fullFile(m, x.lt) : Promise.resolve(x.b)).then(function (b) { return projMediaPut(pv, key, b, both); }); });
          return up.then(function (j) { if (j && j.id) { out[m.id] = { pv: pv, id: j.id, n: key, size: x.size }; have[key] = { id: j.id, size: x.size }; } });
        });
      });
    });
    return seq.then(function () { CMH = { pv: pv, out: out, have: have }; return out; });
  });
}
/** デスクトップ版：開いたプロジェクトのクラウドの素材（m.cm）を PC に置いて使えるようにする */
export function cmDesk() {
  if (!HOST) return Promise.resolve();
  var L = P.media.filter(function (m) { return m.cm && m.cm.id && (!m.path || m.missing); });
  if (!L.length) return Promise.resolve();
  /* 3 つずつ同時に受け取る */
  var bad = 0, done = 0, next = 0;
  progressShow('素材を受け取っています'); progressSet(0, '素材 0／' + L.length);
  function one(m) {
    var pv = isTm(m.cm.pv) ? m.cm.pv : m.cm.pv === 'gd' ? 'gd' : 'od', t = isTm(pv) ? tmWho() : null; if (!t) clOk(pv);
    return (t ? Promise.resolve(t.tok) : pv === 'gd' ? mcToken('gd') : token()).then(function (at) { return window.__TAURI_INTERNALS__.invoke('cloud_media_get', { pv: pv, at: at, pid: t ? t.pid : null, id: m.cm.id, drive: null, name: m.cm.n || m.f || 'media' }); })
      .then(function (path) { m.path = path; m.file = 1; delete m.missing; delete m.rel; delete m.proxyPath; m.url = mediaUrl(m); queueJobs(m); }, function () { bad++; })
      .then(function () { done++; progressSet(done / L.length, '素材 ' + done + '／' + L.length + '：' + (m.f || m.n || '')); });
  }
  function worker() { if (next >= L.length) return Promise.resolve(); return one(L[next++]).then(worker); }
  var W = []; for (var w = 0; w < Math.min(3, L.length); w++) W.push(worker());
  var seq = Promise.all(W);
  return seq.then(function () { GDP = null; progressHide(); saveNow(); draw(); if (bad) toast(bad + ' 件の素材を受け取れませんでした'); });
}
export function cloudOpen(pv, x) { setPv(pv); OD.files = [x]; openItem(0); }
/** 名前を決めて保存する（force：同じ名前のファイルに上書きする） */
export function cloudSaveAs(pv, name, force) { setPv(pv); return odSave(true, !!force, name); }
/* ---------- チームのプロジェクトの自動保存 ----------
   同時編集のサーバーは、全員が抜けると中身を消す。あとから開いたメンバーに変更が届くように、クラウドのファイルにも保存しておく。
   - 手を止めて 20 秒たち、前の保存から 2 分以上たったとき（通信の回数を減らすため）。1 人になったときは、2 分を待たない
   - 同時編集中は、まとめ役（ロックを持つ人）だけが保存する
   - 画面は止めない。素材を丸ごと送り直す形（クラウドのファイルを共有したもの）は、合わせて 100 MB までのときだけ */
var AUTO_S = null, AS = { at: 0, bad: 0, off: null, live: false }, QUIET = 20000, GAP = 120000, BIG = 100 * 1048576;
function pShow(a, b) { if (!AUTO_S) progressShow(a, b); }
function autoOk(c) {
  var now = Date.now(), live = coLive(); if (AS.live && !live) AS.at = 0; AS.live = live;
  if (!c || c.p !== P || c.ro || AS.off === c || !coTeam() || !S.dirty || AUTO_S || !P.media) return false;
  if (now - (S.edAt || 0) < QUIET || now - AS.at < (AS.bad ? GAP * Math.min(8, AS.bad * 2) : GAP)) return false;
  if ((live && !coLead()) || coJoining() || coLack()) return false;
  if (E.playing || DRAG || (X && X.run) || progressOn() || !document.getElementById('dlg').hidden) return false;
  if (P.media.some(function (m) { return m.loading; })) return false;
  return !c.sh || P.media.reduce(function (a, m) { return a + (m.file ? +m.size || 0 : 0); }, 0) <= BIG;
}
function autoTick() {
  var c = S.od; if (!autoOk(c)) return;
  setPv(pvOf(c)); var b = B(), n0 = S.edN, tj = TM.pj, sh = c.sh || null, byId = sh && !sh.mine; if (!b.ready()) return;
  var hs = b.id === 'tm' && OD.before ? OD.before() : null, chk = function () { if (S.od !== c || c.p !== P || c.ro) throw new Error('STOP'); };
  AS.at = Date.now(); GDP = null;
  AUTO_S = shCheck(sh ? c : null).then(function () { return sh ? null : cmPrep(b.id === 'tm' ? 'tm:' + tj : b.id).catch(function (e) { if (b.id === 'tm' && e.status === 403) return null; throw e; }); }).then(function (cm) {
    chk(); n0 = S.edN; if (b.id === 'tm') TM.use(tj);
    return HOST && b.deskUpload ? deskPack(c.name, cm).then(function (path) { chk(); return byId ? b.deskUploadById(c.id, path, c.eTag) : b.deskUpload(c.name, path, c.eTag); })
      : buildProjectFile(cm).then(function (r) {
        chk(); if (b.id === 'tm') TM.use(tj);
        return byId ? (b.id === 'gd' ? b.uploadById(c.id, r.blob, c.eTag) : odUploadTo('/drives/' + encodeURIComponent(sh.drive) + '/items/' + encodeURIComponent(c.id), r.blob, c.eTag)) : b.upload(c.name, r.blob, c.eTag);
      });
  }).then(function (it) {
    AS.bad = 0; c.eTag = it.eTag; if (S.od !== c || c.p !== P) return; cmLight();
    var more = S.edN !== n0; if (b.id === 'tm') TM.use(tj);
    webMark(srcOf(b, c.id), it.eTag); if (more) { S.dirty = true; webUnsaved(true); }
    coSaved(c, true); if (hs) OD.saved(c, hs); if (sh) shSaved(c); syncUnsaved();
  }).catch(function (e) {
    var m = String(e && e.message || e); AS.bad++; if (m === 'STOP' || S.od !== c) return;
    if (m === 'CHANGED' || m === 'RO') { AS.off = c; toast('ほかの場所で保存されたため、自動保存を停止しました。「保存」を押して確認してください'); }
    else if (AS.bad === 1) toast('自動保存できませんでした：' + (m === 'LOGIN' ? J(b.name) + 'の接続が切れています' : m));
  }).then(function () { AUTO_S = null; });
}
/** 今のプロジェクトを、クラウドのファイルから切り離す（ほかの場所に保存したとき） */
export function cloudDetach() { if (!S.od) { if (HOST) webUnmark(); return; } shRelease(); release(); clearInterval(SHT); SHT = 0; S.od = null; webUnmark(); afterCfg(); }
export function lockWho(o) { return who(o); }
export function teamList() { return tapi('edshares').then(function (j) {
  /* チームの保存先のファイルも、同じ一覧に入れる（チームごとの一覧を読まない） */
  return (j.shares || []).concat((j.tfiles || []).map(function (t) { var m = me(TM), k = t.lock; if (k && k.user === m.user && String(k.host).toLowerCase() === m.host.toLowerCase()) k = null; return { pj: t.pj, pjName: t.pjName, prov: 'tm', fid: t.fid, name: t.name, size: t.size, saved: t.mt, at: t.mt, mine: false, editor: k ? 'lock' : '', editorName: k ? k.user : '' }; }));
}); }
export function teamShareStart() { shareStart(); }

export function init(rerender) {
  afterCfg = rerender || function () { };
  CM.get = function (pv, id) { if (isTm(pv)) return tmList().then(function () { return cloudBlob(pv, id); }); clOk(pv); return cloudBlob(pv, id); };
  CM.list = function (pv) { return isTm(pv) ? tmList().then(function () { return projMediaList(pv); }) : (clOk(pv), projMediaList(pv)); };
  AFTER_UNPACK.push(cmDesk);
  try { var q0 = new URL(location.href).searchParams.get('cloud'); if (!HOST && (q0 === 'od' || q0 === 'gd')) early(q0); else if (!HOST && q0 === 'tm') { progressShow('チームの保存先から読み込んでいます'); progressSet(null); } } catch (e) { }
  check();
  addEventListener('pagehide', function () { shRelease(true); releaseNow(); });
  setInterval(autoTick, 2000);
  /* チームのプロジェクトをまだクラウドに保存していないとき（同じ内容を開いているメンバーがいれば、そのメンバーが保存する） */
  if (!HOST) addEventListener('beforeunload', function (e) { var c = S.od; if (S.dirty && c && c.p === P && !c.ro && coTeam() && !coKept()) { e.preventDefault(); e.returnValue = ''; } });
  if (HOST) {
    listen('gd-progress', function (e) { if (GDP && e.payload) GDP(e.payload.d, e.payload.t); }).catch(function () { });
    ACT.gdDeskOpen = function () { deskOpen(); };
  }
  Object.assign(ACT, {
    odSave: function () { PV = 'od'; odSave(false); },
    gdSave: function () { PV = 'gd'; odSave(false); },
    cloudSave: function () { var c = cur(); if (c) setPv(pvOf(c) || 'od'); odSave(false); },
    gdSaveAs: function () { PV = 'gd'; close(); odSave(true); },
    odSaveAs: function (v) { if (v !== 'dlg') PV = 'od'; close(); odSave(true); },
    odSaveName: function () { var i = document.getElementById('odName'), v = (i && i.value || '').trim().replace(/[\\/:*?"<>|]/g, '_'); if (!v) return; close(); odSave(true, false, /\.matsuko$/i.test(v) ? v : v + EXT); },
    odForce: function () { close(); odSave(false, true); },
    odForceAs: function (name) { close(); odSave(true, true, name); },
    odOpen: function () { PV = 'od'; odOpen(); },
    gdOpen: function () { PV = 'gd'; odOpen(); },
    odReload: function () { odOpen(); },
    odOpenItem: openItem,
    gdLogin: function () { PV = 'gd'; ACT.odLogin(true); },
    gdLogout: function () { PV = 'gd'; odLogout().then(function () { QT = {}; afterCfg(); }); },
    odLogin: function (keep) { if (keep !== true) PV = 'od'; odLogin().then(function () { afterCfg(); }, function (e) { if (e && e.message !== 'cancel' && e.message !== 'popup') toast('ログインできませんでした：' + e.message); }); },
    odLogout: function () { PV = 'od'; odLogout().then(function () { QT = {}; afterCfg(); }); },
    teamShare: shareStart, shareAny: function (v) { shareTo(v, 'any'); }, shareConn: shareConn,
    shareStop: shareStop,
    shareStopOk: shareStopOk, shareMove: shareMove, shareMoveOk: shareMoveOk,
    cloudRo: function () { if (cur()) roDlg(); },
    shareTo: shareTo,
    shReload: shReload,
    shTake: shTake,
    shPick: function () { var x = PICKX; close(); if (!x) return; gdPickId(x[1].fid, x[1].name).then(function () { shOpen(x[0], x[1]); }, function (e) { var m = String(e && e.message || e); if (m !== 'cancel') toast(m === 'LOGIN' ? 'もう一度 Google ドライブにログインしてください' : m); }); },
    shPickWeb: function () { var x = PICKX; if (!x) return; window.__TAURI_INTERNALS__.invoke('app_open_web', { url: SITE + 'editor/?share=' + x[0] + '&cloud=gd&id=' + encodeURIComponent(x[1].fid) }).catch(function (e) { toast(String(e)); }); },
    shPickAgain: function () { var x = PICKX; close(); if (x) shOpen(x[0], x[1]); },
    odLoginAll: function () { PV = 'od'; var f = again; again = null; close(); odLoginRaw(true).then(function () { afterCfg(); if (f) f(); }, function (e) { if (e && e.message !== 'cancel' && e.message !== 'popup') toast('ログインできませんでした：' + e.message); }); },
    odRelogin: function (pv) { PV = pv === 'gd' ? 'gd' : 'od'; var f = again; again = null; close(); odLogin().then(function () { afterCfg(); if (f) f(); }, function (e) { if (e && e.message !== 'cancel' && e.message !== 'popup') toast('ログインできませんでした：' + e.message); }); }
  });
}

/* ---------- 素材ブラウザ（library.ts）：クラウドの素材をブラウザ版に読み込む ----------
   OneDrive：「Yahibo Media」フォルダー（デスクトップ版の Media Browser が写す場所）を 2 段まで見る。横の .ymeta.json がダウンロード元
   Google ドライブ：Picker で選んだファイル（素材と .ymeta.json を一緒に選ぶ） */
var MEDIA_DIR = 'Yahibo Media';
function metaCred(m) { return m && typeof m === 'object' ? credFromDownload({ url: m.url, page: m.page, at: m.at, ctx: m.site }) : null; }
function webItem(pv, x, meta, where) {
  var c = metaCred(meta), dl = isTm(pv) ? function (id, onp) { return cloudBlob(pv, id, onp); } : pv === 'gd' ? GD.download : odDownload;
  return { key: pv + ':' + x.id, name: x.name, path: '', at: (meta && meta.at) || x.mt || 0, size: x.size || 0, src: c ? c.name : '', where: where, cred: c, kind: kindOfName(x.name), thumb: x.thumb || '',
    /* 読み込まずに再生する（チームの素材は teamMedia.ts）。デスクトップ版の Google ドライブは、PC に置いてから再生する（読み込むときに使い回す） */
    play: isTm(pv) ? null : function () {
      if (HOST && pv === 'gd') return xfNote(x.name, 'down', where, +x.size || 0, function () { return mcToken('gd').then(function (at) { return window.__TAURI_INTERNALS__.invoke('cloud_media_get', { pv: pv, at: at, pid: null, id: x.id, drive: null, name: x.name }); }); }).then(function (path) { return HOST.media.url(path); });
      return cloudPlayUrl(pv, x);
    },
    web: function (each0, done) {
      /* チームの素材：元を覚えておく（保存のときに写しを作らない：cmPrep）。作り直して読み込んだもの（PSD など）は、大きさが違うので使わない */
      var each = function (m) { if (isTm(pv) && x.size && +m.size === +x.size) m.tmf = { pv: pv, id: x.id, size: +x.size }; if (each0) each0(m); };
      /* 裏で受け取る。その間にほかのプロジェクトを開いたら、読み込まない */
      var p0 = P, run = function (f) { XF.add({ n: x.name, dir: 'down', where: where, size: +x.size || 0, run: f, end: xfEnd(pv, '読み込めませんでした：') }); };
      if (HOST) {
        /* デスクトップ版：PC に置いて（前に置いたものは使い回す）、ファイルとして読み込む */
        var tw = isTm(pv) ? tmWho() : null;
        run(function () { return (tw ? Promise.resolve(tw.tok) : pv === 'gd' ? mcToken('gd') : token()).then(function (at) { return window.__TAURI_INTERNALS__.invoke('cloud_media_get', { pv: pv, at: at, pid: tw ? tw.pid : null, id: x.id, drive: null, name: x.name }); })
          .then(function (path) { if (P !== p0) return; importPaths([path], each, function (a) { if (done && a[0]) done(a[0]); }); }); });
        return;
      }
      run(function (onp) { return dl(x.id, onp).then(function (b) { if (P !== p0) return; importFiles([new File([b], x.name, { type: b.type || '' })], each, function (a) { if (done && a[0]) done(a[0]); }); }); });
    } };
}
function pair(files, readMeta, pv, where) {
  var metas = {}, L = [];
  files.forEach(function (x) { if (/\.ymeta\.json$/i.test(x.name)) metas[x.name.replace(/\.ymeta\.json$/i, '')] = x; else if (kindOfName(x.name) !== 'その他' && x.name.indexOf('~$') !== 0) L.push(x); });
  return Promise.all(L.slice(0, 300).map(function (x) {
    var mf = metas[x.name];
    return (mf ? readMeta(mf.id).then(function (t) { try { return JSON.parse(t); } catch (e) { return null; } }, function () { return null; }) : Promise.resolve(null)).then(function (m) { return webItem(pv, x, m, where); });
  }));
}
function odChildren(path) {
  return g('/me/drive/root:/' + path.split('/').map(encodeURIComponent).join('/') + ':/children?$select=id,name,size,lastModifiedDateTime,file,folder&$top=500').then(function (r) { return r.status === 404 ? { value: [] } : jsonOrThrow(r); }).then(function (j) { return j.value || []; });
}
function odMedia() {
  var all = [];
  function walk(path, depth) {
    return odChildren(path).then(function (v) {
      var subs = [];
      v.forEach(function (x) { if (x.folder) { if (depth < 2) subs.push(walk(path + '/' + x.name, depth + 1)); } else if (x.file) all.push({ id: x.id, name: x.name, size: x.size, mt: Date.parse(x.lastModifiedDateTime) || 0 }); });
      return Promise.all(subs);
    });
  }
  return walk(MEDIA_DIR, 0).then(function () { return pair(all, function (id) { return odDownload(id).then(function (b) { return b.text(); }); }, 'od', 'OneDrive'); });
}
/* ---------- 素材ブラウザ：つないだクラウドの「Yahibo Media」を自動で並べる・クラウドへ素材を追加する（ブラウザ版） ---------- */
var AUTO = { at: 0, busy: 0, tm: 0 };
export function clOk(pv) { if (!OD.cfg) return false; CL.cfg = { od: OD.cfg.clientId || '', gd: OD.cfg.googleId || '' }; return pv === 'gd' ? gdOn() && !!GD.user() : odOn() && !!odUser(); }
/** つないだクラウドの素材を一覧に出す（force：すぐに読み直す） */
/** only：チームの素材だけ（編集のページ。10 分に 1 度） */
export function libAuto(force, only) {
  if (AUTO.busy || (!force && Date.now() - (only ? AUTO.tm : AUTO.at) < (only ? 600000 : 60000)) || (only && !TM_ON())) return;
  var pvs = only ? [] : ['od', 'gd'].filter(clOk);
  if (!only) AUTO.at = Date.now(); if (!pvs.length && !TM_ON()) return;
  AUTO.busy = 1; draw();
  /* チームの保存先（管理者がつないだ Google ドライブ）の素材も並べる */
  /* 中継の回数を増やさないよう、10 分に 1 度だけ */
  var tmGo = force || Date.now() - AUTO.tm > 600000; if (tmGo) AUTO.tm = Date.now();
  tmList().then(tmPvs, function () { return []; }).then(function (tms) {
    LIB.web = LIB.web.filter(function (x) { return x.key.indexOf('tm:') !== 0 || tms.some(function (pv) { return x.key.indexOf(pv + ':') === 0; }); });
    return Promise.all(pvs.concat(tmGo ? tms : []).map(function (pv) {
    return mcList(pv).then(function (r) {
      var where = cloudName(pv);
      return { pv: pv, items: r.items.map(function (x) { var it = webItem(pv, { id: x.id, name: x.name, size: x.size, mt: x.mt, thumb: x.thumb }, x.meta, where); it.dir = x.picked ? '' : dirOf(x.rel); if (isTm(pv)) { it.tm = pv; it.fid = x.id; it.by = x.by || ''; it.byId = x.byId || ''; it.kd = kdOf(x.name, x.kd); it.used = !!x.used; if (x.added) it.at = x.added; } return it; }).filter(function (x) { return x.kind !== 'その他'; }) };
    }, function () { return null; });
  })); }).then(function (R) {
    R.forEach(function (r) {
      if (!r) return;
      var have = {}; r.items.forEach(function (x) { have[x.key] = 1; });
      LIB.web = LIB.web.filter(function (x) { return x.key.indexOf(r.pv + ':') !== 0 || !have[x.key] && r.pv === 'gd'; }).concat(r.items);
    });
  }).catch(function () { }).then(function () { AUTO.busy = 0; draw(); });
}
/** クラウドの状態：{ od: 'ok'|'login'|'', gd: … } */
export function libAutoBusy() { return !!AUTO.busy; }
export function libCloudState() { var o = {}; ['od', 'gd'].forEach(function (pv) { o[pv] = !(pv === 'gd' ? gdOn() : odOn()) ? '' : clOk(pv) ? 'ok' : 'login'; }); return o; }
/** 「＋ OneDrive に追加…」：ファイルを選んで「Yahibo Media/Matsuko Editor」に送る */
/** 「メディアを読み込む」：ファイルを選び、つないだクラウドが 2 つなら保存先を選ぶ */
var UPF = null;
export function libUpPick(v) {
  var pvs = v === 'team' ? tmPvs().filter(cloudWrite).filter(function (pv) { return !isTm(S.libPv) || pv === S.libPv; }) : ['od', 'gd'].filter(clOk); if (!pvs.length) { libConnPick(); return; }
  var inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = 'video/*,audio/*,image/*';
  inp.onchange = function () {
    var L = [].slice.call(inp.files || []); if (!L.length) return;
    if (pvs.length === 1) { libUp(pvs[0], L); return; }
    UPF = L;
    dlg('保存先を選ぶ', '<p class="mu">' + L.length + ' 件</p>', btn('キャンセル', 'dlgNo', '', 'sec') + pvs.map(function (pv, i) { return btn(cloudName(pv), 'libUpTo', pv, i === pvs.length - 1 ? 'pri' : 'sec'); }).join(''), 420);
  };
  inp.click();
}
/** デスクトップ版：PC のファイルを、画面のメモリーに読まずに Rust から送る */
export function libUpPaths(pv, paths) {
  if (!clOk(pv)) { libConnect(pv); return; }
  var L = paths.filter(function (p) { return !!kdOf(p); }), ok = 0, dup = 0, nm = cloudName(pv);
  if (!L.length) { toast('動画・音声・画像のファイルを追加できます'); return; }
  var end = function () { if (ok || dup) toast(ok ? ok + '件を' + nm + 'に追加しました' : 'すでに「' + nm + '」にあります'); if (ok) libAuto(true); ok = dup = 0; };
  xfBatch(L.map(function (p) {
    var n = p.split(/[\\/]/).pop();
    return { n: n, run: function (onp) {
      return deskNum(onp, function () {
        return pv === 'od' ? odDeskUpload('/me/drive/root:/' + ['Yahibo Media', 'Matsuko Editor', n].map(encodeURIComponent).join('/') + ':', p, null, false)
          : tmFolder(pv, 'Matsuko Editor').then(function (d) { return mcToken('gd').then(function (at) { return window.__TAURI_INTERNALS__.invoke('gd_upload', { at: at, path: p, id: null, parent: d, name: n }); }); });
      }).then(function () { ok++; }, function (e) { if (String(e && e.message || e) !== 'EXISTS') throw e; dup++; });
    } };
  }), pv, nm, end);
}
/** デスクトップ版の送信の進み具合（gd-progress）を、プロジェクトの保存中でなければ受け取る */
export function deskNum(onp, f) { var mine = !GDP; if (mine) GDP = onp; var off = function () { if (mine && GDP === onp) GDP = null; }; return f().then(function (x) { off(); return x; }, function (e) { off(); throw e; }); }
function xfEnd(pv, head) { return function (ok, e) { if (ok) return; var m = String(e && e.message || e); if (m === 'LOGIN' || isLoginErr(e)) { if (!progressOn()) relogin(pv === 'gd' ? 'gd' : isTm(pv) ? pv : 'od', function () { XF.retry(); }); } else toast(head + m + '（「転送の状況」から再試行できます）'); }; }
/** 裏で続けて送る。全部が終わったら end（失敗したものは一覧に残る） */
export function xfBatch(L, pv, where, end) {
  var left = L.length, er = xfEnd(pv, '追加できませんでした：');
  L.forEach(function (x) { var first = true; XF.add({ n: x.n, dir: 'up', where: where, size: x.size || 0, run: x.run, end: function (ok, e) { er(ok, e); if (first) { first = false; left--; } if (!left) end(); } }); });
}
export function libUpTo(pv) { var L = UPF; UPF = null; close(); if (L) libUp(pv, L); }
/** 「クラウドに接続」：つなげるクラウドが 2 つなら選ぶ */
export function libConnPick() {
  var st = libCloudState(), pvs = ['od', 'gd'].filter(function (pv) { return st[pv]; });
  if (pvs.length === 1) { libConnect(pvs[0]); return; }
  dlg('クラウドに接続', '', btn('キャンセル', 'dlgNo', '', 'sec') + (st.od === 'login' ? btn('OneDrive', 'libConnTo', 'od', 'sec') : '') + (st.gd === 'login' ? btn('Google ドライブ', 'libConnTo', 'gd', 'pri') : ''), 420);
}
export function libUp(pv, files, meta, each) {
  if (!isTm(pv) && !clOk(pv)) { libConnect(pv); return; }
  var go = function (L) {
    var name = isTm(pv) ? 'チームの素材' : cloudName(pv), ok = 0, all = L.length;
    if (isTm(pv)) { L = fresh(pv, L); if (!L.length) { toast('すでにチームの素材にあります'); return; } }
    var kd0 = isTm(pv) ? curKd(pv) : '';
    xfBatch(L.map(function (f) {
      return { n: f.name, size: f.size, run: function (onp) { return mcUpload(pv, 'Matsuko Editor', f, isTm(pv) ? meta || null : { name: f.name, at: Date.now(), site: 'Matsuko Editor' }, onp, kd0 ? kdOf(f.name, kd0) : '', each).then(function () { ok++; }); } };
    }), pv, name, function () { if (ok) { toast(ok + '件を' + name + 'に追加しました' + (all > L.length ? '（すでにある ' + (all - L.length) + ' 件を除く）' : '')); ok = 0; libAuto(true); } });
  };
  if (files) { go(files); return; }
  var inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = 'video/*,audio/*,image/*';
  inp.onchange = function () { var L = [].slice.call(inp.files || []); if (L.length) go(L); };
  inp.click();
}
/** つなぐ（ログインのあと一覧を読む） */
export function libConnect(pv) {
  PV = pv === 'gd' ? 'gd' : 'od';
  odLogin().then(function () { afterCfg(); libAuto(true); }, function (e) { if (e && e.message !== 'cancel' && e.message !== 'popup') toast('ログインできませんでした：' + e.message); });
}
/** 「OneDrive から選ぶ…」「Google ドライブから選ぶ…」 */
export function libWeb(v) {
  var p;
  if (v === 'gd') {
    if (!gdOn()) return toast('Google ドライブは、Yahibo Studio のサイトで使えます');
    p = gdPick().then(function (files) { return pair(files, gdText, 'gd', 'Google ドライブ'); });
  } else {
    if (!odOn()) return toast('OneDrive は、Yahibo Studio のサイトで使えます');
    p = (odUser() ? Promise.resolve() : odLoginRaw()).then(odMedia);
  }
  p.then(function (items) {
    var pre = v === 'gd' ? 'gd:' : 'od:';
    var keep = LIB.web.filter(function (x) { return x.key.indexOf(pre) !== 0 || v === 'gd'; });
    var have = {}; keep.forEach(function (x) { have[x.key] = 1; });
    LIB.web = keep.concat(items.filter(function (x) { return !have[x.key]; }));
    S.libTab = 'cloud';
    toast(items.length ? items.length + '件の素材があります' : '素材が見つかりませんでした');
    draw();
  }, function (e) { var m = String(e && e.message || e); if (m === 'LOGIN') relogin(v === 'gd' ? 'gd' : 'od', function () { libWeb(v); }); else if (m !== 'cancel' && m !== 'popup') toast(m); });
}
