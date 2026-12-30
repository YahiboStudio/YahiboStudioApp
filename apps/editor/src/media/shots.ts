// @ts-nocheck
// 規約の写しに付ける画像・PDF（docs/terms-copy-plan.md の T3）
// - チームの写し：チームの保存場所（Google ドライブ）の「Yahibo Media/.規約」に置き、一覧だけをサーバーに記録する。メンバー全員が見られる
// - 自分だけの写し：接続しているクラウドの同じ場所。クラウドがなければ、この端末（IndexedDB）
// - 読んだ画像は端末に覚えて、同じものを何度も取りに行かない
import { cloudBlob, cloudDelete, cloudExpired, cloudOn, cloudUser, cloudWrite, termsPut } from './cloud';
import { cleanEd, paintShot, toBox } from '../core/shotEdit';

let X = null, V = null, M = null; // 道具・見る画面・手動で追加する画面
export function shotsInit(x) { X = x; }
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'], MAX = 20 * 1048576, KEEP = 60;
const rid = () => { const a = new Uint8Array(12); crypto.getRandomValues(a); return Array.from(a, (n) => 'abcdefghijkmnpqrstuvwxyz23456789'[n % 32]).join(''); };
const keyOf = (sc, site, id) => sc + '|' + site + '|' + id;

/* ---------- この端末（IndexedDB） ---------- */
let dbp = null;
function db() {
  return dbp || (dbp = new Promise((ok, ng) => {
    const q = indexedDB.open('yahibo-terms', 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('shots', { keyPath: 'id' }).createIndex('k', 'k'); q.result.createObjectStore('cache', { keyPath: 'fid' }).createIndex('at', 'at'); };
    q.onsuccess = () => ok(q.result); q.onerror = () => { dbp = null; ng(new Error('この端末に保存できません')); };
  }));
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((ok, ng) => { const t = d.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => ng(t.error || new Error('この端末に保存できません')); });
}
const LOC = {}; // 写し → この端末だけの画像
async function loadLoc(k) { try { LOC[k] = (await idb('shots', 'readonly', (s) => s.index('k').getAll(k))).sort((a, b) => a.ord - b.ord || a.at - b.at).map((x) => Object.assign(x, { local: true })); } catch (e) { LOC[k] = []; } }
async function cached(fid) { try { const r = await idb('cache', 'readonly', (s) => s.get(fid)); return r ? r.blob : null; } catch (e) { return null; } }
async function cachePut(fid, blob) {
  try {
    await idb('cache', 'readwrite', (s) => s.put({ fid, blob, at: Date.now() }));
    const L = await idb('cache', 'readonly', (s) => s.index('at').getAllKeys()); if (L.length > KEEP) await idb('cache', 'readwrite', (s) => { L.slice(0, L.length - KEEP).forEach((x) => s.delete(x)); });
  } catch (e) { /* 覚えられなくても、表示はできる */ }
}

/* ---------- 一覧・読み書き ---------- */
/** 画像を置く場所。なければ ''（この端末） */
function where(sc) {
  if (sc !== 'me') return cloudOn('tm:' + sc) && cloudWrite('tm:' + sc) ? 'tm:' + sc : '';
  return ['gd', 'od'].find((p) => cloudOn(p) && cloudUser(p) && !cloudExpired(p)) || '';
}
const pvOf = (sc, x) => (x.pv === 'tm' ? 'tm:' + sc : x.pv);
export async function shotsOf(sc, site, id) { const c = await X.copy(sc, site, id), k = keyOf(sc, site, id); if (!LOC[k]) await loadLoc(k); return (c.shots || []).concat(LOC[k]); }
export async function shotBlob(sc, x) {
  if (x.local) return x.blob;
  const c = await cached(x.fid); if (c) return c;
  const pv = pvOf(sc, x); if (!cloudOn(pv) || !cloudUser(pv)) throw new Error(x.pv === 'tm' ? 'チームの保存場所に接続できません' : (x.pv === 'od' ? 'OneDrive' : 'Google ドライブ') + ' に接続してください');
  const b = new Blob([await (await cloudBlob(pv, x.fid)).arrayBuffer()], { type: x.type }); await cachePut(x.fid, b); return b;
}
const post = (sc, site, id, o) => X.api('media/terms/shot', Object.assign({ scope: sc, site, id }, o));
async function reload(sc, site, id) { X.forget(id); LOC[keyOf(sc, site, id)] = null; await Promise.all([shotsOf(sc, site, id), X.loadCopies(sc, site)]); }
/** 使える形にそろえる（読めるほかの画像は JPEG にする） */
async function norm(f) {
  let type = f.type || (/\.pdf$/i.test(f.name) ? 'application/pdf' : '');
  if (!TYPES.includes(type)) {
    let b; try { b = await createImageBitmap(f); } catch (e) { throw new Error('「' + (f.name || '画像') + '」は追加できない形式です'); }
    const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); b.close();
    f = new File([await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92))], (f.name || '画像').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }); type = f.type;
  }
  if (f.size > MAX) throw new Error('「' + f.name + '」は大きすぎます（20 MB まで）');
  return new File([f], (f.name || '画像').slice(-120), { type });
}
/** 1 件足す。クラウドに置けたら true、この端末だけなら false（far：クラウドに置けなければ、何もしない） */
export async function putShot(sc, site, id, file, ed, far) {
  const f = await norm(file), pv = where(sc), sid = rid();
  if (pv) {
    let fid = '';
    try { fid = await termsPut(pv, id + '_' + sid + '_' + f.name.replace(/[\\/:*?"<>|#%]/g, '_'), f); } catch (e) { fid = ''; }
    if (fid) {
      try { await post(sc, site, id, { op: 'add', shot: { id: sid, pv: sc === 'me' ? pv : 'tm', fid, name: f.name, type: f.type, ed: ed || null } }); } catch (e) { cloudDelete(pv, { id: fid }).catch(() => { }); throw e; }
      await cachePut(fid, f); return true;
    }
  }
  if (far) return false;
  const k = keyOf(sc, site, id); if (!LOC[k]) await loadLoc(k);
  await idb('shots', 'readwrite', (s) => s.put({ id: sid, k, name: f.name, type: f.type, ed: ed || null, at: Date.now(), ord: Date.now(), blob: f })); LOC[k] = null; return false;
}
const HID = 'この端末だけに保存しました。';
export async function addShots(sc, site, id, files) {
  let n = 0, far = true;
  for (const f of files) {
    if (files.length > 1 || f.size > 2e6) X.toast('画像を追加しています（' + (n + 1) + '/' + files.length + '）');
    try { if (!(await putShot(sc, site, id, f))) far = false; n++; } catch (e) { X.toast(e.message || String(e)); }
  }
  if (n) { await reload(sc, site, id).catch(() => { }); X.toast(far ? n + ' 件の画像を追加しました' : HID + (sc === 'me' ? '' : 'メンバーには表示されません')); }
  X.draw(); return n;
}
/** 自分の写しの画像を、チームの写しへ写す */
export async function shareShots(site, id, to) {
  const L = await shotsOf('me', site, id); if (!L.length) return { n: 0 };
  X.forget(to.id); const have = await shotsOf(to.sc, to.site, to.id); X.forget(to.id); if (to.had && have.length) return { n: 0 };
  let n = 0, bad = 0;
  for (const x of L) { try { const b = await shotBlob('me', x); if (await putShot(to.sc, to.site, to.id, new File([b], x.name, { type: x.type }), x.ed)) n++; else bad++; } catch (e) { bad++; } }
  X.forget(to.id); return { n, bad };
}

/* ---------- 写しの画面の「画像」 ---------- */
export function shotsSec(sc, site, id) {
  const c = X.st.texts[id], k = keyOf(sc, site, id); if (!c) return '';
  if (!LOC[k]) { loadLoc(k).then(() => { if (LOC[k].length) X.draw(); }); }
  const loc = LOC[k] || [], L = (c.shots || []).concat(loc), ed = X.canEditScope(sc), old = X.oldShot(id); if (!L.length && !ed && !old) return '';
  const warn = sc !== 'me' && loc.length ? '<div class="shw"><span>' + loc.length + ' 件はこの端末だけにあり、メンバーには表示されません' + (where(sc) ? '' : '。チームの保存場所を設定すると共有できます') + '</span>' + (where(sc) && ed ? X.btn('shSend', k, 'チームに共有', 'sm') : '') + '</div>' : '';
  return '<section class="shs" data-shk="' + X.h(k) + '"><div class="sh"><h2>画像</h2><span class="mu">' + (L.length ? L.length + ' 件' : '') + '</span><span class="grow"></span>' + (old && ed ? X.btn('shOld', k, '以前のスクリーンショットを追加', 'sm') : '') + (ed ? X.btn('shAdd', k, '画像を追加…', 'sm') : '') + '</div>' + warn +
    (L.length ? '<div class="shg">' + L.map((x, i) => '<button class="sht" data-a="shOpen" data-v="' + X.h(k + '|' + i) + '" title="' + X.h(x.name) + '">' + (x.type === 'application/pdf' ? '<span class="shp">PDF</span>' : '<img data-shi="' + X.h(x.id) + '" alt="">') + '<span class="mu">' + X.h(x.name) + '</span></button>').join('') + '</div>' : ed ? '<p class="mu shd">ここにドラッグするか、コピーした画像を貼り付けて追加できます</p>' : '') + '</section>';
}
const TH = {}; // 画像と編集 → 小さい絵
async function render(b, ed, w, whole) { const m = await createImageBitmap(b), c = document.createElement('canvas'); paintShot(c, m, m.width, m.height, ed, w, whole); m.close(); return c; }
/** 小さい絵を入れる（描き直しのあと） */
export async function shotsFill() {
  const s = document.querySelector('.shs'); if (!s) return;
  const [sc, site, id] = s.dataset.shk.split('|'), L = await shotsOf(sc, site, id).catch(() => []);
  for (const x of L) {
    const el = () => document.querySelector('img[data-shi="' + x.id + '"]'); if (!el()) continue;
    const t = x.id + JSON.stringify(x.ed || 0);
    if (!TH[t]) TH[t] = shotBlob(sc, x).then((b) => render(b, x.ed, 240)).then((c) => c.toDataURL('image/jpeg', 0.8)).catch(() => { delete TH[t]; return ''; });
    const u = await TH[t], g = el(); if (g) { if (u) { if (g.src !== u) g.src = u; } else g.replaceWith(Object.assign(document.createElement('span'), { className: 'shp', textContent: '表示できません' })); }
  }
}
/** 仕上がり（PDF 用）。画像は canvas、PDF はファイル */
export async function shotPages(sc, site, id) {
  const o = []; for (const x of await shotsOf(sc, site, id)) { const b = await shotBlob(sc, x); o.push(x.type === 'application/pdf' ? new File([b], x.name, { type: x.type }) : await render(b, x.ed, 2400)); } return o;
}

/* ---------- 見る・編集する画面 ---------- */
const TOOLS = [['c', '切り抜き'], ['b', '黒塗り'], ['r', '枠線']];
export function shotsDlg() {
  const st = X && X.st; if (!st) return '';
  if (st.dlg === 'shv' && V) {
    const x = V.L[V.i], ed = V.can, pdf = x.type === 'application/pdf';
    if (V.del) return X.sheet('画像を削除', '<p>「' + X.h(x.name) + '」を削除しますか？</p>' + (V.sc === 'me' ? '' : '<p class="mu">チームのメンバー全員の画面から削除されます。</p>') + err(), X.btn('shDelNo', null, 'キャンセル') + X.btn('shDelOk', null, '削除', 'dng'));
    return X.sheet(X.h(x.name), '<div class="shvw"><div class="row tpkbar">' + (ed && !pdf ? TOOLS.map(([k, l]) => '<button class="btn sm' + (V.tool === k ? ' pri' : '') + '" aria-pressed="' + (V.tool === k) + '" data-a="shTool" data-v="' + k + '">' + l + '</button>').join('') + '<button class="btn sm" data-a="shUndo"' + (V.H.length ? '' : ' disabled') + '>元に戻す</button><button class="btn sm" data-a="shClear"' + (cleanEd(V.ed) ? '' : ' disabled') + '>編集を解除</button>' : '') +
      '<span class="grow"></span>' + (ed && V.L.length > 1 && !x.local === !(V.L[V.i - 1] || x).local ? '<button class="btn sm" data-a="shMove" data-v="-1"' + (V.i ? '' : ' disabled') + '>前へ移動</button>' : '') + (ed && V.L.length > 1 ? '<button class="btn sm" data-a="shMove" data-v="1"' + (V.i < V.L.length - 1 && !x.local === !V.L[V.i + 1].local ? '' : ' disabled') + '>後ろへ移動</button>' : '') + (ed ? X.btn('shDel', null, '削除', 'sm') : '') + '</div>' +
      '<div class="shst" id="shst">' + (pdf ? '<div class="empty"><b>PDF</b>' + X.btn('shPdf', null, '開く') + '</div>' : '<canvas id="shc"' + (V.tool ? ' class="tool"' : '') + '></canvas>') + '</div>' + (V.tool ? '<p class="mu">' + (V.tool === 'c' ? '残す範囲' : V.tool === 'b' ? '隠す範囲' : '囲む範囲') + 'をドラッグしてください。元の画像は、編集を解除すると元に戻せます' + (V.tool === 'b' && V.sc !== 'me' ? '（ほかのメンバーも解除できます）' : '') + '。</p>' : '') + '<p class="mu">' + (x.byName ? X.h(x.byName) + '　' : '') + X.h(X.day(x.at)) + '</p>' + err() + '</div>',
      (V.L.length > 1 ? '<button class="btn" data-a="shGo" data-v="-1"' + (V.i ? '' : ' disabled') + '>前</button><span class="mu">' + (V.i + 1) + ' / ' + V.L.length + '</span><button class="btn" data-a="shGo" data-v="1"' + (V.i < V.L.length - 1 ? '' : ' disabled') + '>次</button>' : '') + '<span class="grow"></span>' + (ed && !pdf ? X.btn('close', null, 'キャンセル') + '<button class="btn pri" data-a="shSave"' + (st.busy ? ' disabled' : '') + '>完了</button>' : X.btn('close', null, '閉じる'))).replace('class="sheet"', 'class="sheet wide"');
  }
  if (st.dlg === 'tman' && M) {
    return X.sheet('規約を手動で追加', '<div class="form"><label class="fld"><span>規約のページの URL</span><input data-ch="tmUrl" value="' + X.h(M.url) + '" maxlength="2000" placeholder="https://"></label><label class="fld"><span>規約の文（任意）</span><textarea data-ch="tmText" rows="9" placeholder="ページからコピーした文を貼り付けてください">' + X.h(M.text) + '</textarea></label>' +
      '<div class="fld"><span>画像・PDF（任意）</span><div class="shf">' + M.files.map((f, i) => '<span class="wkf"><span>' + X.h(f.name || '画像') + '</span><button class="lnkb" data-a="tmDel" data-v="' + i + '">削除</button></span>').join('') + X.btn('tmFile', null, 'ファイルを追加…', 'sm') + '</div></div>' + err() + '</div>',
      X.btn('close', null, 'キャンセル') + '<button class="btn pri" data-a="tmOk"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '保存しています…' : '保存') + '</button>');
  }
  return '';
}
const err = () => (X.st.err ? '<p class="er">' + X.h(X.st.err) + '</p>' : '');
let IMG = { id: '', m: null };
/** 編集の画面に絵を描く（描き直しのあと） */
export async function shotsStage() {
  if (!V || X.st.dlg !== 'shv' || V.del) return; const x = V.L[V.i], v = V; if (x.type === 'application/pdf') return;
  if (IMG.id !== x.id) { try { const m = await createImageBitmap(await shotBlob(v.sc, x)); if (IMG.m) IMG.m.close(); IMG = { id: x.id, m }; } catch (e) { if (V === v && !X.st.err) { X.st.err = e.message || '画像を表示できませんでした'; X.draw(); } return; } }
  if (V === v && V.L[V.i] === x) paint();
}
function paint(tmp) {
  const c = document.getElementById('shc'); if (!c || !IMG.m) return;
  const e = tmp ? put(V.ed, tmp) : V.ed; paintShot(c, IMG.m, IMG.m.width, IMG.m.height, e, 1640, V.can);
}
function put(ed, b) { const e = Object.assign({}, ed); if (V.tool === 'c') e.c = b; else e[V.tool] = (e[V.tool] || []).concat([b]); return e; }
let D = null;
const at = (e) => { const r = document.getElementById('shc').getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
document.addEventListener('pointerdown', (e) => { if (!V || !V.tool || e.button || e.target.id !== 'shc') return; e.preventDefault(); try { e.target.setPointerCapture(e.pointerId); } catch (x) { } D = { a: at(e), id: e.pointerId }; });
document.addEventListener('pointermove', (e) => { if (!D || e.pointerId !== D.id) return; const b = toBox(D.a, at(e)); paint(b); });
document.addEventListener('pointerup', (e) => { if (!D || e.pointerId !== D.id) return; const b = toBox(D.a, at(e)); D = null; if (b) { V.H.push(V.ed); V.ed = put(V.ed, b); X.draw(); } else paint(); });
document.addEventListener('pointercancel', () => { if (D) { D = null; paint(); } });

const show = (i) => { V.i = i; V.ed = V.L[i].ed || {}; V.H = []; V.tool = ''; X.st.err = ''; X.st.busy = false; };
async function saveEd() {
  const x = V.L[V.i], e = cleanEd(V.ed); if (JSON.stringify(e) === JSON.stringify(cleanEd(x.ed))) return false;
  if (x.local) await idb('shots', 'readwrite', (s) => { const o = Object.assign({}, x, { ed: e }); delete o.local; return s.put(o); }); else await post(V.sc, V.site, V.id, { op: 'ed', sid: x.id, ed: e });
  x.ed = e; return true;
}
async function busy(fn) { const st = X.st; if (st.busy) return; st.busy = true; st.err = ''; try { await fn(); } catch (e) { st.err = String((e && e.message) || e); } st.busy = false; X.draw(); }
function files(cb) { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = 'image/*,.pdf,application/pdf'; i.onchange = () => { if (i.files.length) cb([...i.files]); }; i.click(); }

export function shotsChange(k, el) { if (k === 'tmUrl') { M.url = el.value; return true; } if (k === 'tmText') { M.text = el.value; return true; } return false; }
/** 貼り付け・ドラッグ：写しを見ている画面か、手動で追加する画面だけで受け取る */
const imgs = (t) => [...((t && t.files) || [])].filter((f) => /^image\//.test(f.type) || f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
function take(L) {
  if (!L.length) return false;
  if (X.st.dlg === 'tman' && M) { M.files.push(...L); X.draw(); return true; }
  const s = !X.st.dlg && document.querySelector('.shs'); if (!s) return false; const [sc, site, id] = s.dataset.shk.split('|'); if (!X.canEditScope(sc)) return false;
  addShots(sc, site, id, L); return true;
}
document.addEventListener('paste', (e) => { if (X && take(imgs(e.clipboardData))) e.preventDefault(); });
const can = () => X && (X.st.dlg === 'tman' || (!X.st.dlg && document.querySelector('.shs')));
document.addEventListener('dragover', (e) => { if (can() && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => { if (!can() || !e.dataTransfer.files.length) return; e.preventDefault(); if (!take(imgs(e.dataTransfer))) X.toast('画像か PDF を追加できます'); });

export const SHOTS_ACT = {
  shAdd: (v) => { const [sc, site, id] = v.split('|'); files((L) => addShots(sc, site, id, L)); },
  shOpen: async (v) => { const [sc, site, id, i] = v.split('|'); try { V = { sc, site, id, can: X.canEditScope(sc), L: await shotsOf(sc, site, id) }; if (!V.L[+i]) return; show(+i); X.st.dlg = 'shv'; X.draw(); } catch (e) { X.toast(e.message || String(e)); } },
  shGo: (v) => busy(async () => { if (V.can) await saveEd(); show(V.i + +v); X.st.busy = true; }),
  shTool: (v) => { V.tool = V.tool === v ? '' : v; X.draw(); },
  shUndo: () => { if (V.H.length) V.ed = V.H.pop(); X.draw(); },
  shClear: () => { V.H.push(V.ed); V.ed = {}; X.draw(); },
  shSave: () => busy(async () => { await saveEd(); const v = V; await reload(v.sc, v.site, v.id); V = null; X.close(); }),
  shMove: (v) => busy(async () => {
    await saveEd(); const i = V.i, j = i + +v, L = V.L; if (!L[j] || !L[i].local !== !L[j].local) return;
    [L[i], L[j]] = [L[j], L[i]]; V.i = j;
    if (L[j].local) await idb('shots', 'readwrite', (s) => { L.filter((x) => x.local).forEach((x, n) => { x.ord = n + 1; const o = Object.assign({}, x); delete o.local; s.put(o); }); });
    else await post(V.sc, V.site, V.id, { op: 'order', ids: L.filter((x) => !x.local).map((x) => x.id) });
    await reload(V.sc, V.site, V.id);
  }),
  shDel: () => { V.del = true; X.draw(); }, shDelNo: () => { V.del = false; X.draw(); },
  shDelOk: () => busy(async () => {
    const v = V, x = v.L[v.i];
    if (x.local) await idb('shots', 'readwrite', (s) => s.delete(x.id));
    else { await post(v.sc, v.site, v.id, { op: 'del', sid: x.id }); await cloudDelete(pvOf(v.sc, x), { id: x.fid }).catch(() => { }); idb('cache', 'readwrite', (s) => s.delete(x.fid)).catch(() => { }); }
    await reload(v.sc, v.site, v.id); V = null; X.close(); X.toast('画像を削除しました');
  }),
  shPdf: async () => { const v = V, x = v.L[v.i]; const w = X.DESK ? null : window.open('', '_blank'); try { const b = await shotBlob(v.sc, x); if (X.DESK) { const p = await X.call('save_pick', { name: x.name, ext: 'pdf' }); if (p) { await window.__TAURI_INTERNALS__.invoke('save_write', new Uint8Array(await b.arrayBuffer())); X.toast('保存しました'); } return; } const u = URL.createObjectURL(b); if (w) w.location.href = u; setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { if (w) w.close(); X.toast(e.message || String(e)); } },
  /* この端末だけにある画像を、チームの保存場所へ送る */
  shSend: async (v) => {
    const [sc, site, id] = v.split('|'); if (X.st.saving) return; X.st.saving = v; let n = 0; const L = (LOC[v] || []).slice(); X.toast('共有しています…');
    for (const x of L) { try { if (await putShot(sc, site, id, new File([x.blob], x.name, { type: x.type }), x.ed, true)) { await idb('shots', 'readwrite', (s) => s.delete(x.id)); n++; } } catch (e) { X.toast(e.message || String(e)); } }
    await reload(sc, site, id).catch(() => { }); X.st.saving = ''; X.toast(n === L.length ? 'チームに共有しました' : '共有できなかった画像があります'); X.draw();
  },
  shOld: async (v) => { const [sc, site, id] = v.split('|'); try { const f = await X.readShot(X.oldShot(id)); if (await addShots(sc, site, id, [f])) { X.dropShot(id); X.draw(); } } catch (e) { X.toast('スクリーンショットを読み込めませんでした'); } },
  /* 手動で追加 */
  tMan: (v) => { const i = v.indexOf('|'), sc = v.slice(0, i), s = X.siteIn(sc, v.slice(i + 1)); if (!s) return; M = { sc, site: s.id, url: s.terms || s.url, text: '', files: [] }; X.st.err = ''; X.st.busy = false; X.st.dlg = 'tman'; X.draw(); },
  tmFile: () => files((L) => { if (M) { M.files.push(...L); X.draw(); } }),
  tmDel: (v) => { M.files.splice(+v, 1); X.draw(); },
  tmOk: () => busy(async () => {
    const m = M, t = m.text.trim(); if (!t && !m.files.length) throw new Error('規約の文か、画像・PDF を追加してください'); X.draw();
    const j = await X.api('media/terms/text', { scope: m.sc, site: m.site, url: m.url.trim(), plain: t || '画像だけの写し（' + X.at(Date.now()) + '）' }), id = j.copy ? j.copy.id : j.last.id;
    M = null; X.close(); if (m.files.length) await addShots(m.sc, m.site, id, m.files); await X.done(m.sc, m.site, j, id);
  }),
};
