// @ts-nocheck
// Media Browser の Web 版：OneDrive・Google ドライブの「Yahibo Media」フォルダー（デスクトップ版が写す場所・保存の場所）を使う。
// - ログインの鍵は、同じサイトの Matsuko Editor と同じ（localStorage の matsuko.od・matsuko.gd）。どちらかでログインすれば両方で使える
// - OneDrive：Files.ReadWrite。「Yahibo Media」を 2 段まで見る。横の .ymeta.json がダウンロード元
// - Google ドライブ：drive.file。このアプリが作ったファイルと、Picker で選んだファイル・フォルダーだけが見える
// - チームの保存先（pv は「tm:<プロジェクトの ID>」）：管理者がつないだ Google ドライブを、サーバーの中継（/api/p/<ID>/gdr）で使う。
//   メンバーは Google にログインしない。チームのフォルダー（appProperties の yteam）の中の「Yahibo Media」。
//   中継の回数を増やさないよう、ダウンロード元は横のファイルではなく、ファイルの説明（description）に書く
// - 整理の記録（スター・タグなど）は「Yahibo Media/.yahibo-library.json」（core/cloudLib.ts）
import { fileKey, sendKept } from '../core/upSend';
import { kindOfName } from '../core/library';
import { typed } from '../core/mime';
import { LIB_FILE, MEDIA_DIR, mergeLib, parseLib } from '../core/cloudLib';

const OD_AUTH = 'https://login.microsoftonline.com/common/oauth2/v2.0/';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const OD_SCOPE0 = 'openid profile offline_access User.Read Files.ReadWrite';
/* Matsuko Editor で、チームで共有されたファイルのために広げたログイン（all）はそのまま使う */
const odScope = () => ((load('od') || {}).all ? OD_SCOPE0 + '.All' : OD_SCOPE0);
const GAPI = 'https://www.googleapis.com/drive/v3';
const GUP = 'https://www.googleapis.com/upload/drive/v3';
import { GA, gaClear, gaExpire, gaInit, gaLoad, gaLogin, gaState, gaToken, gaUser } from '../core/gauth';
const FOLDER = 'application/vnd.google-apps.folder';
const KEYS = { od: 'matsuko.od', gd: 'matsuko.gd' };
export const NAMES = { od: 'OneDrive', gd: 'Google ドライブ' };

/* ---------- チームの保存先 ---------- */
/** 使う側（web.ts・onedrive.ts）が入れる。list は保存先のあるプロジェクト：{ id, name, viewer } */
export const TEAM = { api: '', who: () => null, list: [] };
export const isTm = (pv) => typeof pv === 'string' && pv.startsWith('tm:');
const tmOf = (pv) => (isTm(pv) && TEAM.who() ? TEAM.list.find((p) => p.id === pv.slice(3)) || null : null);
/** チームの素材の場所（チームに 1 つ。チームのもとになるプロジェクトのフォルダー） */
export const tmPvs = () => (TEAM.who() ? TEAM.list.filter((p) => !p.team || p.team === p.id).map((p) => 'tm:' + p.id) : []);
/** プロジェクトファイルの場所（プロジェクトごと） */
export const tmPjs = () => (TEAM.who() ? TEAM.list.map((p) => 'tm:' + p.id) : []);
/** 素材の場所としての名前 */
export const matName = (pv) => { const p = tmOf(pv); return p ? 'チーム：' + (p.teamName || p.name) : cloudName(pv); };
/** 変えられるか（閲覧者は見るだけ。サーバーでも確かめる） */
export const cloudWrite = (pv) => { if (!isTm(pv)) return true; const p = tmOf(pv); return !!p && !p.viewer; };
export const cloudName = (pv) => { if (!isTm(pv)) return NAMES[pv] || ''; const p = tmOf(pv); return 'チーム：' + ((p && p.name) || '保存先'); };
async function tmReq(pv, url, o) {
  const t = TEAM.who(); if (!t) throw new Error('Yahibo Studio にログインしてください');
  const u = url.startsWith('https://www.googleapis.com') ? url.slice(26) : url;
  const go = () => fetch(TEAM.api + 'p/' + encodeURIComponent(pv.slice(3)) + '/gdr?u=' + encodeURIComponent(u), Object.assign({}, o, { headers: Object.assign({ 'x-pid': t.pid, 'x-tok': t.tok }, o.headers || {}), cache: 'no-store' }));
  let r = await go();
  /* サーバーの鍵が切れた直後は、もう一度送ると新しい鍵になる */
  if (r.status === 401 && !o.method) r = await go();
  return r;
}

export const CL = { cfg: null };
const now = () => Math.floor(Date.now() / 1000);
function load(pv) { try { return JSON.parse(localStorage.getItem(KEYS[pv]) || 'null'); } catch (e) { return null; } }
function store(pv, v) { try { if (v) localStorage.setItem(KEYS[pv], JSON.stringify(v)); else localStorage.removeItem(KEYS[pv]); } catch (e) { } }
function rnd(n) { const c = 'abcdefghijkmnpqrstuvwxyz23456789', a = new Uint8Array(n); crypto.getRandomValues(a); let s = ''; for (let i = 0; i < n; i++) s += c[a[i] % c.length]; return s; }
function b64u(buf) { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
/* ログインの戻り先：Microsoft・Google とも /auth/（登録したもの） */
const redir = () => location.origin + '/auth/';
function q(v) { return "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }
async function okJson(r) {
  if (r.ok) return r.status === 204 ? null : r.json();
  const j = await r.json().catch(() => ({}));
  const e = new Error((typeof j.error === 'string' && !j.error_description && j.error) || (j.error && (j.error.message || j.error_description)) || j.error_description || 'HTTP ' + r.status); e.status = r.status; throw e;
}

/** サイトの設定（OneDrive・Google のクライアント ID）。サイトの上でだけ使える */
export async function cloudCfg(api) {
  if (CL.cfg !== null) return CL.cfg;
  CL.cfg = {};
  if (!/^https:$/.test(location.protocol) && !/^localhost$|^127\./.test(location.hostname) && !window.__TAURI_INTERNALS__) return CL.cfg;
  try { const r = await fetch(api + 'ping', { cache: 'no-store' }); const j = r.ok ? await r.json() : {}; CL.cfg = { od: j.clientId || '', gd: j.googleId || '' }; gaInit(j.googleId || '', !!j.gcode, api); GA.redir = redir; } catch (e) { }
  return CL.cfg;
}
export const cloudOn = (pv) => (isTm(pv) ? !!tmOf(pv) : !!(CL.cfg && CL.cfg[pv]));
/** ログインしている人（なければ null） */
export function cloudUser(pv) {
  if (isTm(pv)) { const t = tmOf(pv) && TEAM.who(); return t ? { name: t.name || '', email: '' } : null; }
  const t = load(pv);
  if (pv === 'od') return t && t.rt ? { name: t.name || '', email: t.email || '' } : null;
  return gaUser();
}
/** ログインが切れていて、再ログインが要るか */
/** デスクトップ版へ OneDrive のログインを渡す・受け取る（Portal の受け渡し） */
export function odGet() { return load('od'); }
export function odSet(v) { if (!v || typeof v.at !== 'string' || typeof v.exp !== 'number') return false; store('od', { at: v.at, rt: v.rt || '', exp: v.exp, name: v.name || '', email: v.email || '' }); return true; }
export function cloudExpired(pv) { return pv === 'gd' ? gaState() === 'expired' : false; }
export function cloudLogout(pv) { if (pv === 'gd') { gaClear(); delete G.gd; } else store(pv, null); }

/* ---------- ログイン（ポップアップ。戻り先はサイトの /scenario/） ---------- */
function popup(name) {
  const w = window.open('', name, 'width=520,height=680');
  if (!w) throw new Error('ポップアップを許可してください');
  return w;
}
function wait(w, st) {
  return new Promise((ok, ng) => {
    const t = setInterval(() => {
      if (w.closed) { clearInterval(t); ng(new Error('cancel')); return; }
      let href = ''; try { href = w.location.href; } catch (e) { return; }
      if (!href || href.indexOf(location.origin) !== 0) return;
      const hs = new URLSearchParams((w.location.hash || '').replace(/^#/, ''));
      if (hs.get('state') !== st) return;
      clearInterval(t); try { w.close(); } catch (e) { }
      if (hs.get('error')) ng(new Error(hs.get('error_description') || hs.get('error'))); else ok(hs);
    }, 100);
  });
}
export async function cloudLogin(pv) {
  if (!cloudOn(pv)) throw new Error('使えません');
  if (pv === 'od') {
    const w = popup('ymb-od'), ver = rnd(64), st = 'od' + rnd(20);
    const dg = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ver));
    const p = new URLSearchParams({ client_id: CL.cfg.od, response_type: 'code', redirect_uri: redir(), response_mode: 'fragment', scope: odScope(), state: st, code_challenge: b64u(dg), code_challenge_method: 'S256', prompt: 'select_account' });
    w.location.href = OD_AUTH + 'authorize?' + p.toString();
    const hs = await wait(w, st);
    await odToken({ grant_type: 'authorization_code', code: hs.get('code'), redirect_uri: redir(), code_verifier: ver });
    return cloudUser('od');
  }
  const before = (gaUser() || {}).email || '';
  const u = await gaLogin(before);
  if (before && u && u.email !== before) delete G.gd;
  return u;
}
async function odToken(p) {
  const body = new URLSearchParams(Object.assign({ client_id: CL.cfg.od, scope: odScope() }, p));
  const j = await fetch(OD_AUTH + 'token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }).then((r) => r.json());
  if (!j.access_token) throw new Error(j.error_description || j.error || 'token');
  const old = load('od') || {}; let id = {};
  try { if (j.id_token) id = JSON.parse(decodeURIComponent(escape(atob(j.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { }
  store('od', { at: j.access_token, rt: j.refresh_token || old.rt, exp: now() + (j.expires_in || 3600), name: id.name || old.name || '', email: id.preferred_username || old.email || '', all: old.all || undefined });
  return j.access_token;
}
export async function token(pv) {
  const t = pv === 'gd' ? gaLoad() : load(pv);
  if (t && t.at && t.exp - 60 > now()) return t.at;
  if (pv === 'od' && t && t.rt) { try { return await odToken({ grant_type: 'refresh_token', refresh_token: t.rt }); } catch (e) { store('od', null); } }
  if (pv === 'gd') return gaToken();
  throw new Error('LOGIN');
}
async function req(pv, url, o) {
  o = o || {};
  if (isTm(pv)) return tmReq(pv, url, o);
  const at = await token(pv);
  const r = await fetch(url, Object.assign({}, o, { headers: Object.assign({ Authorization: 'Bearer ' + at }, o.headers || {}) }));
  if (r.status === 401) { if (pv === 'gd') gaExpire(); else { const t = load(pv); if (t) { t.exp = 0; store(pv, t); } } throw new Error('LOGIN'); }
  return r;
}

/* ---------- OneDrive ---------- */
const odPath = (rel) => GRAPH + '/me/drive/root:/' + [MEDIA_DIR].concat(rel ? rel.split('/') : []).map(encodeURIComponent).join('/');
async function odKids(rel) {
  const r = await req('od', odPath(rel) + ':/children?$select=id,name,size,lastModifiedDateTime,file,folder&$expand=thumbnails&$top=500');
  if (r.status === 404) return [];
  return (await okJson(r)).value || [];
}
async function odList() {
  const files = [];
  async function walk(rel, depth) {
    const v = await odKids(rel);
    const subs = [];
    v.forEach((x) => {
      const p = rel ? rel + '/' + x.name : x.name;
      if (x.folder) { if (depth < 2 && x.name[0] !== '.') subs.push(walk(p, depth + 1)); }
      else if (x.file) files.push({ id: x.id, name: x.name, rel: p, size: x.size || 0, mt: Date.parse(x.lastModifiedDateTime) || 0, thumb: x.thumbnails && x.thumbnails[0] && x.thumbnails[0].medium ? x.thumbnails[0].medium.url : '' });
    });
    await Promise.all(subs);
  }
  await walk('', 0);
  return files;
}
/* 進み具合を知らせながら受け取る */
async function blobOf(r, onp) {
  if (!onp || !r.body) return r.blob();
  const t = +r.headers.get('content-length') || 0, rd = r.body.getReader(), L = []; let n = 0;
  for (;;) { const x = await rd.read(); if (x.done) return new Blob(L, { type: r.headers.get('content-type') || '' }); L.push(x.value); n += x.value.length; onp(n, t); }
}
async function odBlob(id, onp) { const r = await req('od', GRAPH + '/me/drive/items/' + encodeURIComponent(id) + '/content'); if (!r.ok) await okJson(r); return blobOf(r, onp); }
async function odText(rel) { const r = await req('od', odPath(rel) + ':/content'); if (r.status === 404) return ''; if (!r.ok) await okJson(r); return r.text(); }
async function odPut(rel, blob, onp) {
  if (blob.size <= 4 * 1024 * 1024) { const r = await req('od', odPath(rel) + ':/content?@microsoft.graph.conflictBehavior=rename', { method: 'PUT', body: blob }); return okJson(r); }
  const make = async () => (await okJson(await req('od', odPath(rel) + ':/createUploadSession', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'rename' } }) }))).uploadUrl, t0 = Date.now();
  return okJson(await sendKept(fileKey('od:' + rel, blob), make, (u) => ({ kind: 'od', blob, chunk: 320 * 1024 * 16, put: (o) => fetch(u, o), onp,
    done: async () => { const r = await req('od', odPath(rel)); if (!r.ok) return null; const x = await r.json(); return x.size === blob.size && Date.parse(x.lastModifiedDateTime) > t0 - 600000 ? x : null; } })));
}
async function odSetText(rel, text) { await okJson(await req('od', odPath(rel) + ':/content', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: text })); }
async function odDel(id) { const r = await req('od', GRAPH + '/me/drive/items/' + encodeURIComponent(id), { method: 'DELETE' }); if (!r.ok && r.status !== 404) await okJson(r); }

/* ---------- Google ドライブ ---------- */
const G = {}; // gd・tm:<ID> → 「Yahibo Media」フォルダーの ID
/** チームのフォルダー（ui/gdrive.ts の driveCore と同じ目印・同じ名前） */
async function tmDir(pv, make) {
  const id = pv.slice(3);
  const L = await gFind(pv, "appProperties has { key='yteam' and value=" + q(id) + ' } and mimeType=' + q(FOLDER) + " and 'root' in parents");
  if (L.length) return L[0].id;
  if (!make) return null;
  return gMkdir(pv, 'Yahibo チーム - ' + ((tmOf(pv) || {}).name || id), 'root', { yteam: id });
}
async function gMkdir(pv, name, parent, appProperties) {
  const m = { name, mimeType: FOLDER, parents: [parent] }; if (appProperties) m.appProperties = appProperties;
  return (await okJson(await req(pv, GAPI + '/files?fields=id', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) }))).id;
}
async function gFind(pv, qs, fields) {
  const r = await req(pv, GAPI + '/files?q=' + encodeURIComponent(qs + ' and trashed=false') + '&fields=' + encodeURIComponent('files(' + (fields || 'id,name') + ')') + '&pageSize=1000&spaces=drive');
  return (await okJson(r)).files || [];
}
function rootKey() { return 'ymb.gdroot.' + ((cloudUser('gd') || {}).email || ''); }
/** 「Yahibo Media」フォルダー（make：なければ作る） */
async function gRoot(pv, make) {
  if (G[pv]) return G[pv];
  if (isTm(pv)) {
    const d = await tmDir(pv, make); if (!d) return null;
    const L = await gFind(pv, 'name=' + q(MEDIA_DIR) + ' and mimeType=' + q(FOLDER) + ' and ' + q(d) + ' in parents');
    if (L.length) return (G[pv] = L[0].id);
    return make ? (G[pv] = await gMkdir(pv, MEDIA_DIR, d)) : null;
  }
  let id = ''; try { id = localStorage.getItem(rootKey()) || ''; } catch (e) { }
  if (id) {
    const r = await req(pv, GAPI + '/files/' + encodeURIComponent(id) + '?fields=id,trashed');
    if (r.ok) { const j = await r.json(); if (!j.trashed) return (G.gd = id); }
  }
  const L = await gFind(pv, 'name=' + q(MEDIA_DIR) + ' and mimeType=' + q(FOLDER) + " and 'root' in parents");
  if (L.length) return setRoot(L[0].id);
  if (!make) return null;
  return setRoot(await gMkdir(pv, MEDIA_DIR, 'root'));
}
function setRoot(id) { G.gd = id; try { localStorage.setItem(rootKey(), id); } catch (e) { } return id; }
/* チームの素材の印（appProperties）：ytm チームの ID・yby 追加した人・ynm その表示名・ykd 種類（v 動画・m 音楽・s 効果音・i 画像） */
const tmInfoOf = (x) => { const a = x.appProperties || {}; return x.createdTime ? { by: a.ynm || '', byId: a.yby || '', kd: a.ykd || '', used: !!a.yus, added: Date.parse(x.createdTime) || 0 } : {}; };
/* appProperties は、名前と値を合わせて 124 バイトまで */
const cut = (s, n) => { let o = ''; for (const c of String(s || '')) { if (new TextEncoder().encode(o + c).length > n) break; o += c; } return o; };
export const KDS = [['v', '動画'], ['m', '音楽'], ['s', '効果音'], ['i', '画像']];
/** 素材の種類。音声は、印がなければ音楽 */
export const kdOf = (name, kd) => { const k = kindOfName(name); return k === '映像' ? 'v' : k === '画像' ? 'i' : k === '音声' ? (kd === 's' ? 's' : 'm') : ''; };
/** 追加するときの種類。音声は、20 秒より短ければ効果音（あとで変えられる） */
export async function guessKd(file) {
  const k = kdOf(file.name); if (k !== 'm') return k;
  const u = URL.createObjectURL(file), a = new Audio();
  const d = await new Promise((ok) => { a.onloadedmetadata = () => ok(a.duration); a.onerror = () => ok(0); setTimeout(() => ok(0), 3000); a.preload = 'metadata'; a.src = u; });
  a.removeAttribute('src'); URL.revokeObjectURL(u);
  return d > 0 && d < 20 ? 's' : 'm';
}
export function tmMark(pv, kd) { const t = TEAM.who() || {}; return { ytm: pv.slice(3), yby: t.pid || '', ynm: cut(t.name, 110), ykd: kd || '' }; }
async function gPatch(pv, id, body) { return okJson(await req(pv, GAPI + '/files/' + encodeURIComponent(id) + '?fields=id', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })); }
/** 音楽・効果音を入れ替える */
export const tmSetKd = (pv, id, kd) => gPatch(pv, id, { appProperties: { ykd: kd } });
/** デスクトップ版が送り終えたファイルに、印とダウンロード元を付ける */
export const tmMarkFile = (pv, id, kd, meta) => gPatch(pv, id, Object.assign({ appProperties: tmMark(pv, kd) }, meta ? { description: JSON.stringify(meta) } : {}));
export const tmFolder = (pv, folder) => gSub(pv, folder, true);
/** 削除・種類の変更ができるか：追加した人と管理者（サーバーでも確かめる。前からある素材は、だれが追加したかの記録がない） */
export const tmCanDel = (pv, x) => { if (!isTm(pv)) return true; const p = tmOf(pv), t = TEAM.who(); return cloudWrite(pv) && (!!p.admin || !x.byId || !!t && x.byId === t.pid); };
/** 同じチームの場所か（チームの素材の場所は 1 つ。プロジェクトは複数ある） */
export const tmSame = (a, b) => { const x = tmOf(a), y = tmOf(b); return a === b || !!x && !!y && (x.team || x.id) === (y.team || y.id); };
/** プロジェクトから参照する素材に、使用中の印を付ける（サーバー）。使えるものの ID を返す */
const USED = new Set(); // この画面で確かめたもの（印の付いた素材は、アプリからは消えない）
export async function tmUse(pv, ids) {
  const t = TEAM.who(), L = ids.filter((x) => !USED.has(x)); if (!t) return ids.filter((x) => USED.has(x));
  for (let i = 0; i < L.length; i += 20) {
    const j = await okJson(await fetch(TEAM.api + 'p/' + encodeURIComponent(pv.slice(3)) + '/tuse', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pid': t.pid, 'x-tok': t.tok }, body: JSON.stringify({ ids: L.slice(i, i + 20) }) }));
    (j.ok || []).forEach((x) => USED.add(x));
  }
  return ids.filter((x) => USED.has(x));
}
/** ダウンロードする前に再生するための URL */
export async function tmPlayUrl(pv, id) {
  const t = TEAM.who(); if (!t) throw new Error('Yahibo Studio にログインしてください');
  const j = await okJson(await fetch(TEAM.api + 'p/' + encodeURIComponent(pv.slice(3)) + '/tplay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pid': t.pid, 'x-tok': t.tok }, body: JSON.stringify({ id }) }));
  return TEAM.api + j.u.replace(/^\/api\//, '');
}
/* Google ドライブの再生の中継（YahiboStudio の public/play-sw.js）。最初に再生するときだけ入れる。使えなければ false */
let PSW = null;
function playSw() {
  if (PSW) return PSW;
  const p = typeof location !== 'undefined' ? location.pathname.match(/^\/(editor|media)(\/|$)/) : null, sw = typeof navigator !== 'undefined' && navigator.serviceWorker;
  if (!p || !sw || !/^https?:$/.test(location.protocol)) return Promise.resolve(false);
  const wait = (f) => new Promise((ok) => { const t = setTimeout(() => ok(false), 6000); f((v) => { clearTimeout(t); ok(v); }); });
  PSW = wait(async (ok) => {
    try {
      sw.addEventListener('message', (e) => { if (e.data && e.data.playToken && e.ports[0]) token('gd').then((at) => e.ports[0].postMessage({ at }), () => e.ports[0].postMessage({ at: '' })); });
      if (!sw.controller) sw.addEventListener('controllerchange', () => ok(true), { once: true });
      await sw.register('/play-sw.js', { scope: '/' + p[1] + '/' });
      if (sw.controller) ok(true);
    } catch (e) { ok(false); }
  }).then((v) => { if (!v) PSW = null; return v; });
  return PSW;
}
const PLAY_MAX = 60 * 1048576;
/** 全部を受け取らずに再生する URL。x：{ id, name, size }。中継が使えない所では、60 MB までなら受け取って blob の URL にする */
export async function cloudPlayUrl(pv, x, onp) {
  if (isTm(pv)) return tmPlayUrl(pv, x.id);
  if (pv === 'od') {
    const m = await okJson(await req('od', GRAPH + '/me/drive/items/' + encodeURIComponent(x.id))), u = m['@microsoft.graph.downloadUrl'];
    if (u) return u;
  } else {
    await token(pv);
    if (await playSw()) return '/play/gd/' + encodeURIComponent(x.id) + '?s=' + (+x.size || 0) + '&t=' + encodeURIComponent(typed(new Blob([]), x.name || '').type || '');
  }
  if ((+x.size || 0) > PLAY_MAX) throw new Error('このブラウザでは、60 MB を超えるファイルは読み込んでから再生してください');
  return URL.createObjectURL(typed(await cloudBlob(pv, x.id, onp), x.name || ''));
}
async function gList(pv, lib) {
  const files = [], root = await gRoot(pv, false), seen = {};
  const F = 'id,name,size,modifiedTime,mimeType,thumbnailLink' + (isTm(pv) ? ',description,createdTime,appProperties' : '');
  const note = (x) => { if (!x.description) return {}; try { const m = JSON.parse(x.description); return m && typeof m === 'object' ? { meta: m } : {}; } catch (e) { return {}; } };
  async function walk(id, rel, depth) {
    const v = await gFind(pv, q(id) + ' in parents', F);
    const subs = [];
    v.forEach((x) => {
      const p = rel ? rel + '/' + x.name : x.name;
      if (x.mimeType === FOLDER) { if (depth < 2 && x.name[0] !== '.') subs.push(walk(x.id, p, depth + 1)); }
      else { seen[x.id] = 1; files.push({ id: x.id, name: x.name, rel: p, size: +x.size || 0, mt: Date.parse(x.modifiedTime) || 0, thumb: x.thumbnailLink || '', parent: id, ...note(x), ...tmInfoOf(x) }); }
    });
    await Promise.all(subs);
  }
  if (root) await walk(root, '', 0);
  /* Picker で選んだファイル（フォルダーの外にあるもの） */
  const more = (!isTm(pv) && lib && lib.gd || []).filter((id) => !seen[id]).slice(0, 300);
  await Promise.all(more.map(async (id) => {
    const r = await req(pv, GAPI + '/files/' + encodeURIComponent(id) + '?fields=' + encodeURIComponent(F + ',trashed'));
    if (!r.ok) return;
    const x = await r.json();
    if (x.trashed) return;
    if (x.mimeType === FOLDER) { await walk(x.id, x.name, 1); return; }
    files.push({ id: x.id, name: x.name, rel: 'gd:' + x.id, size: +x.size || 0, mt: Date.parse(x.modifiedTime) || 0, thumb: x.thumbnailLink || '', picked: true });
  }));
  return files;
}
async function gBlob(pv, id, onp) { const r = await req(pv, GAPI + '/files/' + encodeURIComponent(id) + '?alt=media'); if (!r.ok) await okJson(r); return blobOf(r, onp); }
async function gSub(pv, name, make) {
  const root = await gRoot(pv, make);
  if (!root) return null;
  if (!name) return root;
  const L = await gFind(pv, 'name=' + q(name) + ' and mimeType=' + q(FOLDER) + ' and ' + q(root) + ' in parents');
  if (L.length) return L[0].id;
  if (!make) return null;
  return gMkdir(pv, name, root);
}
/** 大きさにかかわらず、分けてアップロードする（id があれば中身を置き換える） */
async function gPut(pv, meta, blob, id, onp) {
  /* 小さいファイルは 1 回で送る（チームの中継の回数を減らす） */
  if (blob.size && blob.size <= 4 * 1024 * 1024) {
    const b = 'mk' + rnd(24), body = new Blob(['--' + b + '\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(id ? {} : meta) + '\r\n--' + b + '\r\ncontent-type: ' + (blob.type || 'application/octet-stream') + '\r\n\r\n', blob, '\r\n--' + b + '--']);
    const j1 = await okJson(await req(pv, GUP + '/files' + (id ? '/' + encodeURIComponent(id) : '') + '?uploadType=multipart&fields=id,name', { method: id ? 'PATCH' : 'POST', headers: { 'content-type': 'multipart/related; boundary=' + b }, body }));
    if (onp) onp(blob.size, blob.size);
    return j1;
  }
  const url = id ? GUP + '/files/' + encodeURIComponent(id) + '?uploadType=resumable&fields=id,name' : GUP + '/files?uploadType=resumable&fields=id,name';
  const make = async () => {
    const r0 = await req(pv, url, { method: id ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': blob.type || 'application/octet-stream', 'X-Upload-Content-Length': String(blob.size) }, body: JSON.stringify(id ? {} : meta) });
    if (!r0.ok) await okJson(r0);
    const loc = r0.headers.get(isTm(pv) ? 'x-gdr-location' : 'location'); if (!loc) throw new Error('アップロードを始められませんでした'); return loc;
  }, put = (loc) => (o) => (isTm(pv) ? tmReq(pv, loc, o) : fetch(loc, o));
  if (!blob.size) return okJson(await put(await make())({ method: 'PUT', body: blob }));
  const C = 256 * 1024 * (isTm(pv) ? 80 : 20);
  /* 途切れたら続きから。同じファイルをもう一度送るときも、前の受付が残っていれば続きから（core/upSend.ts） */
  return okJson(await sendKept(fileKey([pv, id || '', (meta && meta.parents) || ''].join(':'), blob), make, (loc) => ({ kind: 'gd', blob, chunk: C, min: 256 * 1024 * 20, put: put(loc), onp })));
}
async function gTrash(pv, id) { const r = await req(pv, GAPI + '/files/' + encodeURIComponent(id), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); if (!r.ok && r.status !== 404) await okJson(r); }
async function gLibFile(pv) { const root = await gRoot(pv, false); if (!root) return null; const L = await gFind(pv, 'name=' + q(LIB_FILE) + ' and ' + q(root) + ' in parents'); return L[0] || null; }

/* ---------- Picker（Google ドライブ） ---------- */
let gapiP = null;
function loadPicker() {
  if (gapiP) return gapiP;
  gapiP = new Promise((ok, ng) => {
    const sc = document.createElement('script'); sc.src = 'https://apis.google.com/js/api.js'; sc.async = true;
    sc.onload = () => window.gapi.load('picker', { callback: ok, onerror: () => ng(new Error('Google Picker を読み込めませんでした')) });
    sc.onerror = () => { gapiP = null; ng(new Error('Google Picker を読み込めませんでした')); };
    document.head.appendChild(sc);
  });
  return gapiP;
}
/** Google ドライブから選ぶ（ファイルとフォルダー）。選んだもの：[{ id, name, folder }] */
export async function gdPick() {
  let at = '';
  try { at = await token('gd'); } catch (e) { await cloudLogin('gd'); at = await token('gd'); }
  await loadPicker();
  const Pk = window.google.picker;
  return new Promise((ok, ng) => {
    const v = new Pk.DocsView(Pk.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(true).setMode(Pk.DocsViewMode.LIST);
    new Pk.PickerBuilder().setOAuthToken(at).setAppId(String(CL.cfg.gd).split('-')[0]).addView(v).enableFeature(Pk.Feature.MULTISELECT_ENABLED).setTitle('素材を選ぶ').setLocale('ja')
      .setCallback((d) => {
        if (d[Pk.Response.ACTION] === Pk.Action.PICKED) ok((d[Pk.Response.DOCUMENTS] || []).map((x) => ({ id: x[Pk.Document.ID], name: x[Pk.Document.NAME], folder: x[Pk.Document.MIME_TYPE] === FOLDER })));
        else if (d[Pk.Response.ACTION] === Pk.Action.CANCEL) ng(new Error('cancel'));
      }).build().setVisible(true);
  });
}
/** 選んだ「Yahibo Media」フォルダーを、このアカウントの素材の場所にする */
export function gdUseRoot(id) { setRoot(id); }

/* ---------- まとめ ---------- */
function pair(files) {
  const M = {};
  files.forEach((x) => { if (/\.ymeta\.json$/i.test(x.name)) M[x.rel.replace(/\.ymeta\.json$/i, '')] = x; });
  return files.filter((x) => !/\.ymeta\.json$/i.test(x.name) && x.name[0] !== '.' && x.name.indexOf('~$') !== 0 && !/\.part$/i.test(x.name))
    .map((x) => Object.assign(x, { metaFile: M[x.rel] || null, meta: x.meta || null }));
}
/** 一覧：素材（ダウンロード元つき）と整理の記録 */
export async function cloudList(pv) {
  try { return await listOf(pv); }
  /* 管理者が Google ドライブをつなぎ直すと、覚えているフォルダーがなくなる。探し直す */
  catch (e) { if (!isTm(pv) || !G[pv] || e.status !== 404) throw e; delete G[pv]; return listOf(pv); }
}
async function listOf(pv) {
  const lib = await cloudLib(pv);
  const files = pv === 'od' ? await odList() : await gList(pv, lib);
  const L = pair(files);
  const need = L.filter((x) => x.metaFile && !x.meta).slice(0, 300);
  await Promise.all(need.map(async (x) => {
    try { const t = await (await cloudBlob(pv, x.metaFile.id)).text(); const m = JSON.parse(t); if (m && typeof m === 'object') x.meta = m; } catch (e) { }
  }));
  return { items: L, lib };
}
export function cloudBlob(pv, id, onp) { return pv === 'od' ? odBlob(id, onp) : gBlob(pv, id, onp); }
export async function cloudLib(pv) {
  if (pv === 'od') return parseLib(await odText(LIB_FILE));
  const f = await gLibFile(pv);
  return parseLib(f ? await (await gBlob(pv, f.id)).text() : '');
}
/** 整理の記録を保存する（その時点のクラウドの記録と合わせてから書く） */
export async function cloudLibSave(pv, lib) {
  const cur = await cloudLib(pv);
  const m = mergeLib(cur, lib), text = JSON.stringify(m);
  if (pv === 'od') await odSetText(LIB_FILE, text);
  else { const f = await gLibFile(pv); await gPut(pv, { name: LIB_FILE, parents: [await gRoot(pv, true)], mimeType: 'application/json' }, new Blob([text], { type: 'application/json' }), f ? f.id : '', null); }
  return m;
}
/** アップロード：「Yahibo Media/<フォルダー>/<名前>」と、横にダウンロード元の記録 */
export async function cloudUpload(pv, folder, file, meta, onp, kd, each) {
  let name = file.name;
  if (pv === 'od') {
    const j = await odPut(folder + '/' + file.name, file, onp);
    name = j && j.name ? j.name : file.name;
    if (meta) await odSetText(folder + '/' + name + '.ymeta.json', JSON.stringify(Object.assign({}, meta, { name }), null, 2));
    return name;
  }
  const dir = await gSub(pv, folder, true);
  if (isTm(pv)) { const m = { name, parents: [dir], appProperties: tmMark(pv, kd || await guessKd(file)) }; if (meta) m.description = JSON.stringify(meta); const j = await gPut(pv, m, file, '', onp); if (each && j && j.id) each(j.id); return (j && j.name) || name; }
  const j = await gPut(pv, { name, parents: [dir] }, file, '', onp);
  name = j && j.name ? j.name : name;
  if (meta) await gPut(pv, { name: name + '.ymeta.json', parents: [dir], mimeType: 'application/json' }, new Blob([JSON.stringify(Object.assign({}, meta, { name }), null, 2)], { type: 'application/json' }), '', null);
  return name;
}
/** 削除（OneDrive はごみ箱、Google ドライブはゴミ箱へ。ダウンロード元の記録も一緒に） */
export async function cloudDelete(pv, x) {
  const del = pv === 'od' ? odDel : (id) => gTrash(pv, id);
  await del(x.id);
  if (x.metaFile) await del(x.metaFile.id).catch(() => { });
}

/* ---------- Matsuko Editor のプロジェクト（「Matsuko Editor」フォルダーの .matsuko。Portal の一覧。docs/cloud-sync-plan.md の段階 3） ---------- */
const ED_DIR = 'Matsuko Editor';
/** そのクラウドの Matsuko Editor のプロジェクト：[{ pv, id, name, size, mt }]（新しい順） */
export async function cloudProjects(pv) {
  let L = [];
  if (pv === 'od') {
    const r = await req('od', GRAPH + '/me/drive/root:/' + encodeURIComponent(ED_DIR) + ':/children?$select=id,name,size,lastModifiedDateTime,file&$top=500');
    if (r.status === 404) return [];
    L = ((await okJson(r)).value || []).filter((x) => x.file).map((x) => ({ id: x.id, name: x.name, size: x.size || 0, mt: Date.parse(x.lastModifiedDateTime) || 0 }));
  } else {
    const d = isTm(pv) ? await tmDir(pv, false) : ((await gFind(pv, 'name=' + q(ED_DIR) + ' and mimeType=' + q(FOLDER) + " and 'root' in parents", 'id'))[0] || {}).id;
    if (!d) return [];
    L = (await gFind(pv, q(d) + ' in parents', 'id,name,size,modifiedTime')).map((x) => ({ id: x.id, name: x.name, size: +x.size || 0, mt: Date.parse(x.modifiedTime) || 0 }));
  }
  return L.filter((x) => /\.matsuko$/i.test(x.name) && x.name.indexOf('~$') !== 0).map((x) => Object.assign(x, { pv })).sort((a, b) => b.mt - a.mt);
}
/** 自分のクラウドの空き容量。{ limit（無制限・不明なら 0）, free } */
export async function cloudQuota(pv) {
  if (pv === 'od') { const q = (await okJson(await req('od', GRAPH + '/me/drive?$select=quota'))).quota || {}; return { limit: +q.total || 0, free: Math.max(0, +q.remaining || 0) }; }
  const q = (await okJson(await req(pv, GAPI + '/about?fields=' + encodeURIComponent('storageQuota(limit,usage)')))).storageQuota || {};
  return { limit: +q.limit || 0, free: Math.max(0, (+q.limit || 0) - (+q.usage || 0)) };
}
/** 自分のクラウドにあるすべての .matsuko（使っていない素材を調べるとき）。Google ドライブはこのアプリが見えるファイルすべて、OneDrive は「Matsuko Editor」の中を 2 段まで。1 つでも読めなければエラー */
export async function cloudProjectsAll(pv) {
  const L = [], ok = (n) => /\.matsuko$/i.test(n) && n.indexOf('~$') !== 0;
  if (pv !== 'od') {
    let page = '';
    do {
      const j = await okJson(await req(pv, GAPI + '/files?q=' + encodeURIComponent("name contains 'matsuko' and trashed=false") + '&fields=' + encodeURIComponent('nextPageToken,files(id,name,size)') + '&pageSize=1000&spaces=drive' + (page ? '&pageToken=' + encodeURIComponent(page) : '')));
      (j.files || []).forEach((x) => { if (ok(x.name)) L.push({ id: x.id, name: x.name }); }); page = j.nextPageToken || '';
    } while (page);
    (await cloudProjects(pv)).forEach((x) => { if (!L.some((y) => y.id === x.id)) L.push({ id: x.id, name: x.name }); });
    return L;
  }
  const walk = async (path, depth) => {
    let u = GRAPH + '/me/drive/root:/' + path.map(encodeURIComponent).join('/') + ':/children?$select=id,name,file,folder&$top=500';
    while (u) {
      const r = await req('od', u); if (r.status === 404 && !depth) return;
      const j = await okJson(r), sub = [];
      (j.value || []).forEach((x) => { if (x.folder) { if (depth < 2) sub.push(x.name); } else if (ok(x.name)) L.push({ id: x.id, name: x.name }); });
      for (const n of sub) await walk(path.concat(n), depth + 1);
      u = j['@odata.nextLink'] || '';
    }
  };
  await walk([ED_DIR], 0);
  return L;
}
/** クラウドのファイルの一部だけを読む：{ size, range(a, b)→ArrayBuffer } */
export async function cloudRange(pv, id) {
  let size, get;
  if (pv === 'od') {
    const m = await okJson(await req('od', GRAPH + '/me/drive/items/' + encodeURIComponent(id)));
    const url = m['@microsoft.graph.downloadUrl']; if (!url) throw new Error('読み込めませんでした');
    size = +m.size || 0; get = (h) => fetch(url, { headers: h });
  } else {
    const u = GAPI + '/files/' + encodeURIComponent(id);
    size = +(await okJson(await req(pv, u + '?fields=size'))).size || 0; get = (h) => req(pv, u + '?alt=media', { headers: h });
  }
  return {
    size,
    range: async (a, b) => {
      const r = await get({ Range: 'bytes=' + a + '-' + (b - 1) });
      if (!r.ok) await okJson(r);
      /* 範囲で返らないときは、大きなファイルを丸ごと受けないように止める */
      if (r.status !== 206 && !(a === 0 && b >= size)) { try { r.body.cancel(); } catch (e) { } throw new Error('読み込めませんでした'); }
      return r.arrayBuffer();
    },
  };
}
/** Matsuko Editor のプロジェクトをごみ箱へ（OneDrive はごみ箱、Google ドライブはゴミ箱。あとで戻せる） */
export async function cloudProjTrash(pv, id) { if (pv === 'od') await odDel(id); else await gTrash(pv, id); }
/** 自分の「Matsuko Editor」フォルダー（なければ作る）。OneDrive は { id, drive }、Google ドライブは { id } */
async function edFolder(pv) {
  if (pv === 'od') {
    let r = await req('od', GRAPH + '/me/drive/root:/' + encodeURIComponent(ED_DIR));
    if (r.status === 404) r = await req('od', GRAPH + '/me/drive/root/children', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: ED_DIR, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }) });
    const j = await okJson(r);
    return { id: j.id, drive: j.parentReference && j.parentReference.driveId };
  }
  const L = await gFind(pv, 'name=' + q(ED_DIR) + " and mimeType='application/vnd.google-apps.folder' and 'root' in parents", 'id');
  if (L.length) return { id: L[0].id };
  const j = await okJson(await req('gd', GAPI + '/files?fields=id', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: ED_DIR, mimeType: 'application/vnd.google-apps.folder', parents: ['root'] }) }));
  return { id: j.id };
}
/** Matsuko Editor のプロジェクトを、自分の「Matsuko Editor」フォルダーに複製する（name：新しいファイルの名前。drive：ほかの人の OneDrive のファイルなら、そのドライブ） */
export async function cloudProjCopy(pv, id, name, drive) {
  const to = await edFolder(pv);
  if (pv === 'od') {
    const src = drive ? GRAPH + '/drives/' + encodeURIComponent(drive) + '/items/' + encodeURIComponent(id) : GRAPH + '/me/drive/items/' + encodeURIComponent(id);
    const r = await req('od', src + '/copy?@microsoft.graph.conflictBehavior=rename', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, parentReference: { driveId: to.drive, id: to.id } }) });
    if (r.status !== 202 && !r.ok) await okJson(r);
    return;
  }
  await okJson(await req('gd', GAPI + '/files/' + encodeURIComponent(id) + '/copy?fields=id', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, parents: [to.id] }) }));
}
/** 「<名前> のコピー.matsuko」（同じ名前があれば番号を付ける） */
export function copyFileName(name, taken) {
  const stem = String(name || '').replace(/\.matsuko$/i, '') || 'プロジェクト';
  const has = new Set((taken || []).map((x) => String(x).toLowerCase()));
  let n = stem + ' のコピー.matsuko', i = 2;
  while (has.has(n.toLowerCase())) n = stem + ' のコピー ' + (i++) + '.matsuko';
  return n;
}

/* ---------- Matsuko Editor のクラウドのプロジェクトの素材（差分で保存する。docs/cloud-sync-plan.md） ----------
   素材は「Yahibo Media/.projects」に 1 つずつ置く（「.」で始まるので、素材の一覧には出ない）。名前は「素材の ID_大きさ_名前」 */
export const PROJ_DIR = '.projects';
/** 置いてある素材：名前 → { id, size } */
const PDIR = {}; // チームの「.projects」フォルダーの ID（毎回探さない）
async function pDir(pv, make) { if (PDIR[pv]) return PDIR[pv]; const d = await gSub(pv, PROJ_DIR, make); if (d && isTm(pv)) PDIR[pv] = d; return d; }
export async function projMediaList(pv, retry) {
  const o = {};
  if (pv === 'od') { (await odKids(PROJ_DIR)).forEach((x) => { if (x.file) o[x.name] = { id: x.id, size: x.size || 0, mt: Date.parse(x.lastModifiedDateTime) || 0 }; }); return o; }
  if (isTm(pv) && !retry && PDIR[pv]) { try { return await projMediaList(pv, true); } catch (e) { if (e.status !== 404) throw e; delete PDIR[pv]; delete G[pv]; } }
  const d = await pDir(pv, false); if (!d) return o;
  (await gFind(pv, q(d) + ' in parents', 'id,name,size,modifiedTime')).forEach((x) => { o[x.name] = { id: x.id, size: +x.size || 0, mt: Date.parse(x.modifiedTime) || 0 }; });
  return o;
}
/** 素材を 1 つ送る（ブラウザ版）。{ id } を返す */
export async function projMediaPut(pv, name, blob, onp) {
  if (pv === 'od') { const j = await odPut(PROJ_DIR + '/' + name, blob, onp); return { id: j && j.id }; }
  const d = await pDir(pv, true);
  const j = await gPut(pv, { name, parents: [d] }, blob, null, onp);
  return { id: j && j.id };
}
/** 規約の写しの画像・PDF を置く（「.」で始まるので、素材の一覧には出ない）。ファイルの ID を返す */
export async function termsPut(pv, name, blob) {
  if (pv === 'od') return (await odPut('.規約/' + name, blob, null)).id;
  const go = async () => (await gPut(pv, { name, parents: [await gSub(pv, '.規約', true)] }, blob, '', null)).id;
  try { return await go(); } catch (e) { if (!isTm(pv) || e.status !== 404 || !G[pv]) throw e; delete G[pv]; return go(); }
}
/** デスクトップ版の送り先：OneDrive は Graph の場所、Google ドライブはフォルダーの ID */
export async function projMediaWhere(pv, name) {
  if (pv === 'od') return '/me/drive/root:/' + [MEDIA_DIR, PROJ_DIR, name].map(encodeURIComponent).join('/') + ':';
  return pDir(pv, true);
}
