// @ts-nocheck
// 規約の写しに付ける画像・PDF（docs/terms-copy-plan.md の T3）
// - チームの写し：チームの保存場所（Google ドライブ）の「Yahibo Media/.規約」に置き、一覧だけをサーバーに記録する。メンバー全員が見られる
// - 自分だけの写し：接続しているクラウドの同じ場所。クラウドがなければ、この端末（IndexedDB）
// - 読んだ画像は端末に覚えて、同じものを何度も取りに行かない
import { cloudBlob, cloudDelete, cloudExpired, cloudOn, cloudUser, cloudWrite, termsPut } from './cloud';
import { cleanEd, paintShot, scrollYs, toBox } from '../core/shotEdit';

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
  return '<section class="shs" data-shk="' + X.h(k) + '"><div class="sh"><h2>画像</h2><span class="mu">' + (L.length ? L.length + ' 件' : '') + '</span><span class="grow"></span>' + (old && ed ? X.btn('shOld', k, '以前のスクリーンショットを追加', 'sm') : '') + (ed && CANCAP() ? X.btn('shLive', k, '画面を撮影…', 'sm') : '') + (ed ? X.btn('shAdd', k, '画像を追加…', 'sm') : '') + '</div>' + warn +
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
  if (C && st.dlg !== C.dlg) capEnd(); // ほかの操作で閉じたら、画面の共有も終える
  if (C) return capDlg();
  if (st.dlg === 'shv' && V) {
    const x = V.L[V.i], ed = V.can, pdf = x.type === 'application/pdf';
    if (V.del) return X.sheet('画像を削除', '<p>「' + X.h(x.name) + '」を削除しますか？</p>' + (V.sc === 'me' ? '' : '<p class="mu">チームのメンバー全員の画面から削除されます。</p>') + err(), X.btn('shDelNo', null, 'キャンセル') + X.btn('shDelOk', null, '削除', 'dng'));
    return X.sheet(X.h(x.name), '<div class="shvw"><div class="row tpkbar">' + (ed && !pdf ? TOOLS.map(([k, l]) => '<button class="btn sm' + (V.tool === k ? ' pri' : '') + '" aria-pressed="' + (V.tool === k) + '" data-a="shTool" data-v="' + k + '">' + l + '</button>').join('') + '<button class="btn sm" data-a="shUndo"' + (V.H.length ? '' : ' disabled') + '>元に戻す</button><button class="btn sm" data-a="shClear"' + (cleanEd(V.ed) ? '' : ' disabled') + '>編集を解除</button>' : '') +
      '<span class="grow"></span>' + (ed && V.L.length > 1 && !x.local === !(V.L[V.i - 1] || x).local ? '<button class="btn sm" data-a="shMove" data-v="-1"' + (V.i ? '' : ' disabled') + '>前へ移動</button>' : '') + (ed && V.L.length > 1 ? '<button class="btn sm" data-a="shMove" data-v="1"' + (V.i < V.L.length - 1 && !x.local === !V.L[V.i + 1].local ? '' : ' disabled') + '>後ろへ移動</button>' : '') + (ed ? X.btn('shDel', null, '削除', 'sm') : '') + '</div>' +
      '<div class="shst" id="shst">' + (pdf ? '<div class="empty"><b>PDF</b>' + X.btn('shPdf', null, '開く') + '</div>' : '<canvas id="shc"' + (V.tool ? ' class="tool"' : '') + '></canvas>') + '</div>' + (V.tool ? '<p class="mu">' + (V.tool === 'c' ? '残す範囲' : V.tool === 'b' ? '隠す範囲' : '囲む範囲') + 'をドラッグしてください。元の画像は、編集を解除すると元に戻せます' + (V.tool === 'b' && V.sc !== 'me' ? '（ほかのメンバーも解除できます）' : '') + '。</p>' : '') + '<p class="mu">' + (x.byName ? X.h(x.byName) + '　' : '') + X.h(X.day(x.at)) + '</p>' + err() + '</div>',
      (V.L.length > 1 ? '<button class="btn" data-a="shGo" data-v="-1"' + (V.i ? '' : ' disabled') + '>前</button><span class="mu">' + (V.i + 1) + ' / ' + V.L.length + '</span><button class="btn" data-a="shGo" data-v="1"' + (V.i < V.L.length - 1 ? '' : ' disabled') + '>次</button>' : '') + '<span class="grow"></span>' + (ed && !pdf ? X.btn('close', null, 'キャンセル') + '<button class="btn pri" data-a="shSave"' + (st.busy ? ' disabled' : '') + '>完了</button>' : X.btn('close', null, '閉じる'))).replace('class="sheet"', 'class="sheet wide"');
  }
  if (st.dlg === 'tman' && M) {
    return X.sheet('規約を手動で追加', '<div class="form"><label class="fld"><span>規約のページの URL</span><input data-ch="tmUrl" value="' + X.h(M.url) + '" maxlength="2000" placeholder="https://"></label><label class="fld"><span>規約のテキスト（任意）</span><textarea data-ch="tmText" rows="9" placeholder="ページからコピーしたテキストを貼り付けてください">' + X.h(M.text) + '</textarea></label>' +
      '<div class="fld"><span>画像・PDF（任意）</span><div class="shf">' + M.files.map((f, i) => '<span class="wkf"><span>' + X.h(f.name || '画像') + '</span><button class="lnkb" data-a="tmDel" data-v="' + i + '">削除</button></span>').join('') + X.btn('tmFile', null, 'ファイルを追加…', 'sm') + '</div></div>' + err() + '</div>',
      X.btn('close', null, 'キャンセル') + '<button class="btn pri" data-a="tmOk"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? '保存しています…' : '保存') + '</button>');
  }
  return '';
}
const err = () => (X.st.err ? '<p class="er">' + X.h(X.st.err) + '</p>' : '');
let IMG = { id: '', m: null };
/** 編集の画面に絵を描く（描き直しのあと） */
export async function shotsStage() {
  if (C) capStage();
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

/* ---------- 画面の撮影（docs/terms-copy-plan.md の T2） ----------
   ブラウザ版：画面の共有で規約のタブを選んでもらい、そこから撮る。デスクトップ版：Media Browser の中で開いているページを撮る。
   範囲を選んだときは、その範囲だけを保存する（外側は残さない） */
const CANCAP = () => !X.DESK && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) && !matchMedia('(pointer: coarse)').matches;
let C = null; // { dlg, sc, site, id, stream, video, cv: 撮った画面, box, n: 追加した数 }
function capEnd() { if (C && C.stream) C.stream.getTracks().forEach((t) => t.stop()); C = null; }
function capDlg() {
  const st = X.st, b = st.busy ? ' disabled' : '';
  if (C.dlg === 'shpick') return X.sheet('規約の画面を撮影', '<div class="shpk"><button class="btn" data-a="shSnap">表示中の画面</button><p class="mu">撮影したあとで、必要な範囲を選べます。</p><button class="btn" data-a="shFull">ページ全体</button><p class="mu">上から下まで自動でスクロールして撮影します。</p></div>', X.btn('shCapEnd', null, 'キャンセル'));
  if (C.cv) return X.sheet('撮影した画面', '<div class="shvw"><p class="mu">必要な範囲だけを保存するときは、ドラッグして選んでください。</p><div class="shst"><canvas id="shcp" class="tool"></canvas></div>' + err() + '</div>',
    (C.box ? X.btn('shBoxNo', null, '範囲の選択を解除') : '') + '<span class="grow"></span>' + X.btn(C.stream ? 'shRetake' : 'shCapEnd', null, C.stream ? '撮り直す' : 'キャンセル') + '<button class="btn pri" data-a="shCapAdd"' + b + '>' + (C.box ? '選んだ範囲を追加' : '追加') + '</button>').replace('class="sheet"', 'class="sheet wide"');
  return X.sheet('画面を撮影', '<div class="shvw"><p class="mu">規約のページを表示して「撮影」を押してください。ページをスクロールすると、続けて撮影できます。</p><div class="shst shlv" id="shlv"></div>' + (C.n ? '<p class="mu">' + C.n + ' 件を追加しました</p>' : '') + err() + '</div>',
    X.btn('shCapEnd', null, C.n ? '終了' : 'キャンセル') + '<button class="btn pri" data-a="shShoot"' + b + '>撮影</button>').replace('class="sheet"', 'class="sheet wide"');
}
function capStage(tmp) {
  if (!C) return; const v = document.getElementById('shlv'); if (v && C.video && C.video.parentNode !== v) { v.appendChild(C.video); C.video.play().catch(() => { }); }
  const c = document.getElementById('shcp'), b = tmp || C.box; if (c && C.cv) paintShot(c, C.cv, C.cv.width, C.cv.height, b ? { c: b } : null, 1640, true);
}
let CD = null;
const cat = (e) => { const r = document.getElementById('shcp').getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
document.addEventListener('pointerdown', (e) => { if (!C || !C.cv || e.button || e.target.id !== 'shcp') return; e.preventDefault(); try { e.target.setPointerCapture(e.pointerId); } catch (x) { } CD = cat(e); });
document.addEventListener('pointermove', (e) => { if (CD && C && document.getElementById('shcp')) capStage(toBox(CD, cat(e))); });
document.addEventListener('pointerup', (e) => { if (!CD) return; const a = CD; CD = null; if (!C || !document.getElementById('shcp')) return; const b = toBox(a, cat(e)); if (b) C.box = b; X.draw(); });
document.addEventListener('pointercancel', () => { CD = null; capStage(); });
const two = (n) => String(n).padStart(2, '0');
function shotName(i) { const d = new Date(); return '利用規約の画面 ' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) + (i ? ' (' + i + ')' : ''); }
/** PNG にする。大きいときは JPEG */
async function toFile(c, i) {
  const b = await new Promise((ok) => c.toBlob(ok, 'image/png')); if (!b) throw new Error('画像を作成できませんでした');
  if (b.size <= 6e6) return new File([b], shotName(i) + '.png', { type: 'image/png' });
  return new File([await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9))], shotName(i) + '.jpg', { type: 'image/jpeg' });
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); return c; };
/** 画像を付ける写し。まだなければ、画像だけの写しを作る */
async function copyFor(sc, site, url) {
  const L = (await X.api('media/terms?scope=' + encodeURIComponent(sc) + '&site=' + encodeURIComponent(site))).copies || []; if (L.length) return L[0].id;
  const j = await X.api('media/terms/text', { scope: sc, site, url, plain: '画像だけの写し（' + X.at(Date.now()) + '）' }); return j.copy ? j.copy.id : j.last.id;
}
const nap = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const png = async (tab) => createImageBitmap(new Blob([await X.call('mb_tab_png', { id: tab })], { type: 'image/png' }));
/** ページ全体：スクロールしながら撮り、つなぐ。長いページは何枚かに分ける */
async function fullPage(tab) {
  const PART = 5000, MAX = 80, out = [], parts = {}; let W = 0, k = 0, cut = false;
  const go = (act, y) => X.call('mb_tab_scroll', { id: tab, act, y });
  const flush = async (upto, h) => { for (const i of Object.keys(parts).map(Number).sort((a, b) => a - b)) if ((i + 1) * PART <= upto) { const p = parts[i]; delete parts[i]; const n = Math.min(PART, h - i * PART); if (n < 1) continue; const c = canvas(W, Math.max(1, Math.round(n * k))); c.getContext('2d').drawImage(p, 0, 0); p.width = 0; out.push(await toFile(c, out.length + 1)); c.width = 0; } };
  let b = await go('begin', 0), url = b.url;
  try {
    for (let i = 0; ; i++) {
      const ys = scrollYs(b.h, b.vh, MAX); if (i >= ys.length) { cut = b.h > ys[ys.length - 1] + b.vh + 1; break; }
      b = await go('move', ys[i]); if (b.url !== url || X.st.tab !== tab || X.st.dlg) throw new Error('撮影中にページやタブが切り替わったため、中止しました'); await nap(i ? 260 : 400);
      if (i % 4 === 0) X.toast('ページ全体を撮影しています（' + (i + 1) + '/' + ys.length + '）');
      const m = await png(tab); if (!W) { W = Math.min(m.width, 1600); k = W / b.w; }
      for (let q = Math.floor(b.y / PART); q * PART < b.y + b.vh; q++) { if (!parts[q]) parts[q] = canvas(W, Math.round(PART * k)); parts[q].getContext('2d').drawImage(m, 0, (b.y - q * PART) * k, W, m.height * W / m.width); }
      m.close(); await flush(b.y, b.h);
    }
    await flush(Infinity, Math.min(b.h, b.y + b.vh));
  } finally { await go('end', 0).catch(() => { }); }
  if (out.length === 1) out[0] = new File([out[0]], out[0].name.replace(' (1)', ''), { type: out[0].type });
  return { files: out, url, cut };
}

export const SHOTS_ACT = {
  /* ブラウザ版：押したときに、すぐ画面の共有を始める（押した操作の中でしか始められない） */
  shLive: async (v) => {
    const [sc, site, id] = v.split('|'); let s;
    try { const o = { video: { frameRate: 5 }, audio: false, selfBrowserSurface: 'exclude' }; if (window.CaptureController) { o.controller = new window.CaptureController(); try { o.controller.setFocusBehavior('no-focus-change'); } catch (e) { } } s = await navigator.mediaDevices.getDisplayMedia(o); }
    catch (e) { if (!e || e.name !== 'NotAllowedError') X.toast('画面を撮影できませんでした'); return; }
    capEnd(); const video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = s;
    C = { dlg: 'shlive', sc, site, id, stream: s, video, n: 0 }; const me = C;
    s.getVideoTracks()[0].addEventListener('ended', () => { if (C === me) { C.stream = null; if (C.cv) X.draw(); else { capEnd(); X.close(); } } });
    X.st.err = ''; X.st.busy = false; X.st.dlg = 'shlive'; X.draw();
  },
  shShoot: () => { const v = C.video; if (!v.videoWidth) { X.st.err = '画面を読み込んでいます。少し待ってから、もう一度押してください'; X.draw(); return; } X.st.err = ''; const c = canvas(v.videoWidth, v.videoHeight); c.getContext('2d').drawImage(v, 0, 0); C.cv = c; C.box = null; X.draw(); },
  shRetake: () => { C.cv = null; C.box = null; X.st.err = ''; X.draw(); },
  shBoxNo: () => { C.box = null; X.draw(); },
  shCapEnd: () => { capEnd(); X.close(); },
  shCapAdd: () => busy(async () => {
    const me = C, m = me.cv, b = me.box || [0, 0, 1, 1], w = Math.max(1, Math.round(b[2] * m.width)), h = Math.max(1, Math.round(b[3] * m.height)), c = canvas(w, h);
    c.getContext('2d').drawImage(m, -Math.round(b[0] * m.width), -Math.round(b[1] * m.height)); const f = await toFile(c, 0);
    if (!me.id) me.id = await copyFor(me.sc, me.site, me.url);
    const n = await addShots(me.sc, me.site, me.id, [f]); if (!n) throw new Error('画像を追加できませんでした');
    if (C !== me) return; me.n += n; me.cv = null; me.box = null; if (!me.stream) { capEnd(); X.close(); }
  }),
  /* デスクトップ版：開いているページ */
  shPick: (v) => { const t = X.tab(v); if (!t || X.st.saving) return; C = { dlg: 'shpick', sc: t.scope, site: t.site, tab: v, n: 0 }; X.st.err = ''; X.st.busy = false; X.st.dlg = 'shpick'; X.draw(); },
  shSnap: async () => {
    const me = C; X.st.dlg = ''; C = null; X.st.saving = me.tab; X.draw(); let cv = null;
    try { await nap(450); const b = await X.call('mb_tab_scroll', { id: me.tab, act: 'end', y: -1 }), m = await png(me.tab); cv = canvas(m.width, m.height); cv.getContext('2d').drawImage(m, 0, 0); m.close(); me.url = b.url; } catch (e) { X.toast((e && e.message) || String(e)); }
    X.st.saving = ''; if (cv && !X.st.dlg) { C = Object.assign(me, { cv, dlg: 'shcap' }); X.st.dlg = 'shcap'; } X.draw();
  },
  shFull: async () => {
    const me = C; X.st.dlg = ''; C = null; X.st.saving = me.tab; X.draw();
    try { await nap(450); const r = await fullPage(me.tab), id = await copyFor(me.sc, me.site, r.url); const n = await addShots(me.sc, me.site, id, r.files); if (n && r.cut) X.toast('ページが長いため、途中まで追加しました'); } catch (e) { X.toast((e && e.message) || String(e)); }
    X.st.saving = ''; X.draw();
  },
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
    const m = M, t = m.text.trim(); if (!t && !m.files.length) throw new Error('規約のテキストか、画像・PDF を追加してください'); X.draw();
    const j = await X.api('media/terms/text', { scope: m.sc, site: m.site, url: m.url.trim(), plain: t || '画像だけの写し（' + X.at(Date.now()) + '）' }), id = j.copy ? j.copy.id : j.last.id;
    M = null; X.close(); if (m.files.length) await addShots(m.sc, m.site, id, m.files); await X.done(m.sc, m.site, j, id);
  }),
};
