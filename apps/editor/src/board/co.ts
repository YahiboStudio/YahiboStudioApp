// @ts-nocheck
// チームのボードの同時編集（サーバーは collab/worker/src/board.js）
// - 変えたものは手元の印（pd）に残し、サーバーが受け取るまで持っておく。つながっていないあいだも編集でき、つながったら送る
// - 同じものを 2 人が同時に変えたときは、あとからサーバーに届いた方が残る。別のものは、どちらも残る
// - つなぐのはボードを開いているあいだだけ。カーソルは、ほかに人がいるときだけ、0.3 秒に 1 回まで送る
import { IMG, okBoard } from './model';
import * as store from './store';

const COLORS = ['#e5484d', '#3e9b4f', '#0090ff', '#f76b15', '#8e4ec6', '#12a594', '#d6409f', '#ad7f58'];
const colorOf = (id) => COLORS[id % COLORS.length]; // 入った順の番号で決めるので、同じボードの中で重なりにくい
const PART = 300000, GAP = 150, CUR = 300;

/** T：{ pj, api(path, body), name }。cb：doc(all) 全部の置き換え / ops(ch) 変わった分 / to(ch) 変換の印 / name(t) / peers() / state(文) / gone() / deny(理由) / write(可否) / save() */
export function link(T, id, cur, cb) {
  // pd：ID → [変えた番号, サーバーが受け取ったか]。変換の印は「t:ID」
  const C = { ep: cur.ep || '', v: cur.v || 0, pd: { ...cur.pd }, peers: new Map(), w: true };
  let ws = null, dead = false, wait = 1000, timer = 0, sendT = 0, tick = Math.max(0, ...Object.values(C.pd).map((p) => p[0])), sent = 0, open = false, got = {}, fail = 0, busy = false, awT = 0, awAt = 0, aw = null, awJ = '';
  const upped = new Set(), n0 = {}; let first; C.first = new Promise((r) => { first = r; });
  for (const p of Object.values(C.pd)) p[2] = 0;
  const tell = (o) => { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; };
  const again = () => { clearTimeout(timer); if (dead) return; if (++fail > 1) cb.state('サーバーに接続できません。接続し直しています'); timer = setTimeout(connect, wait); wait = Math.min(wait * 2, 15000); };
  function drop() { const s = ws; ws = null; open = false; clearTimeout(sendT); sendT = 0; got = {}; if (C.peers.size) { C.peers.clear(); cb.peers(); } if (s) { s.onclose = s.onmessage = null; try { s.close(); } catch { /* 閉じている */ } } }
  async function connect() {
    if (dead || ws) return;
    let j; try { j = await T.api('p/' + T.pj + '/bd', { op: 'ticket', id }); } catch (e) { if (dead) return; const m = String(e && e.message); if (/削除されています/.test(m)) { stop(); first(false); cb.gone(); return; } again(); return; }
    if (dead) return; if (C.w !== !!j.write) { C.w = !!j.write; cb.write(C.w); }
    const u = new URL(`/api/p/${encodeURIComponent(T.pj)}/bdws?b=${id}&t=${encodeURIComponent(j.t)}`, location.href); u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    const s = ws = new WebSocket(u); s.onmessage = (e) => { if (ws === s) on(JSON.parse(e.data)); }; s.onclose = () => { if (ws !== s) return; drop(); again(); };
    s.onopen = () => { sent = 0; awJ = ''; for (const p of Object.values(C.pd)) p[2] = 0; tell({ k: 'hi', ep: C.ep, v: C.v }); };
  }
  const split = (ch) => { const a = {}, t = {}; for (const k in ch) if (k.startsWith('t:')) t[k.slice(2)] = ch[k]; else a[k] = ch[k]; return [a, t]; };
  /** 届いたものを確かめる。使えない中身は入れない（知らない種類のものは、そのまま残る） */
  const clean = (ch) => { const o = {}; for (const k in ch) { if (ch[k] === null) o[k] = null; else if (ch[k].k === 'link') { if (typeof ch[k].a === 'string' && typeof ch[k].b === 'string') o[k] = ch[k]; } else { const d = okBoard({ v: 1, items: { [k]: ch[k] } }); if (d && d.items[k]) o[k] = d.items[k]; } } return o; };
  let doc = null;
  function on(m) {
    if (m.k === 'hello') { C.peers = new Map(m.peers.map((p) => [p.id, { ...p, c: colorOf(p.id) }])); cb.peers(); if (C.w !== m.w) { C.w = m.w; cb.write(m.w); } return; }
    if (m.k === 'doc') {
      doc = Object.assign(doc || {}, m.ch); if (!m.end) return; const ch = doc; doc = null;
      for (const k in C.pd) if (C.pd[k][1]) { if (k in ch) delete C.pd[k]; else C.pd[k][1] = 0; } // 受け取られたあとの分：サーバーにあれば、そちらを使う。なければ送り直す
      for (const k in C.pd) delete ch[k];
      const [a, t] = split(ch); C.ep = m.ep; C.v = m.v; for (const i of Object.values(a)) if (i && i.k === 'img') upped.add(i.f);
      if (m.full) cb.doc(clean(a), t, C.pd); else { cb.ops(clean(a)); cb.to(t); }
      open = true; wait = 1000; if (fail > 1) cb.state(''); fail = 0; first(true); cb.save(); send(); return;
    }
    if (m.k === 'op') {
      C.v = Math.max(C.v, m.v); const ch = {}; for (const k in m.ch) { const p = C.pd[k]; if (p && !p[1]) continue; if (p) delete C.pd[k]; ch[k] = m.ch[k]; } // まだ受け取られていない自分の変更は、これより後になる
      const [a, t] = split(ch); for (const i of Object.values(a)) if (i && i.k === 'img') upped.add(i.f); if (Object.keys(a).length) cb.ops(clean(a)); if (Object.keys(t).length) cb.to(t); cb.save(); return;
    }
    if (m.k === 'got') { C.v = Math.max(C.v, m.v); const L = got[m.n]; for (const [k, n] of L || []) if (C.pd[k] && C.pd[k][0] === n) C.pd[k][1] = 1; idle(); return; }
    if (m.k === 'ok') { for (const n in got) if (+n <= m.n) { for (const [k, t] of got[n]) if (C.pd[k] && C.pd[k][0] === t) delete C.pd[k]; delete got[n]; } cb.save(); return; }
    if (m.k === 'aw') { const o = C.peers.get(m.id); C.peers.set(m.id, { id: m.id, n: m.n, u: m.u, s: m.s, c: colorOf(m.id) }); cb.peers(!o); if (!o && aw) { awJ = ''; aware(aw); } return; }
    if (m.k === 'gone') { C.peers.delete(m.id); cb.peers(true); return; }
    if (m.k === 'nm') { cb.name(m.t); return; }
    if (m.k === 'del') { stop(); cb.gone(); return; }
    if (m.k === 'deny') { for (const [k, n] of got[m.n] || []) if (C.pd[k] && C.pd[k][0] === n) delete C.pd[k]; C.ep = ''; C.v = 0; cb.deny(m.r); drop(); timer = setTimeout(connect, 500); }
  }
  /** 変えたものを、少し待ってまとめて送る */
  function send() { if (open && !sendT) sendT = setTimeout(flush, GAP); }
  async function flush() {
    clearTimeout(sendT); sendT = 0; if (!open || busy || !C.w) return; busy = true; const s = ws;
    try {
      const L = Object.entries(C.pd).filter(([, p]) => !p[1] && p[2] !== p[0]); let ch = {}, size = 0, ks = [];
      const out = () => { if (!ks.length) return; got[++sent] = ks; tell({ k: 'op', n: sent, ch }); ch = {}; ks = []; size = 0; };
      for (const [k, p] of L) {
        let i = cb.get(k); if (i && i.k === 'img' && !upped.has(i.f)) { await image(i.f); if (ws !== s) return; i = cb.get(k); }
        const j = JSON.stringify(i ?? null); if (size && size + j.length > PART) out(); ch[k] = i ?? null; size += j.length; ks.push([k, p[0]]); p[2] = p[0];
      }
      out();
    } catch { /* 画像を送れなかった：つなぎ直したときに、もう一度送る */ if (ws === s) { drop(); again(); } } finally { busy = false; if (Object.values(C.pd).some((p) => !p[1] && p[2] !== p[0])) send(); idle(); }
  }
  /** 画像は、縮めたものを 1 回だけ送る */
  async function image(f) {
    const b = await store.image(f).catch(() => null), u = b && await small(b).catch(() => ''); if (!u) { upped.add(f); return; }
    try { await T.api('p/' + T.pj + '/bd', { op: 'img', b: id, f, img: u }); } catch (e) { if (!/枚までです|大きすぎます/.test(String(e && e.message))) throw e; T.toast(e.message); } upped.add(f);
  }
  let idles = []; const idle = () => { if (!busy && !Object.values(C.pd).some((p) => !p[1])) { idles.forEach((r) => r()); idles = []; } };
  function aware(s) {
    aw = s; if (!open || !C.peers.size || awT) return; const t = performance.now() - awAt; if (t < CUR) { awT = setTimeout(() => { awT = 0; aware(aw); }, CUR - t); return; }
    const j = JSON.stringify(aw); if (j === awJ) return; awJ = j; awAt = performance.now(); tell({ k: 'aw', s: aw });
  }
  function stop() { dead = true; clearTimeout(timer); clearTimeout(awT); clearTimeout(sendT); removeEventListener('online', now); drop(); }
  const now = () => { if (!dead && !ws) { clearTimeout(timer); wait = 1000; connect(); } }; addEventListener('online', now);
  Object.assign(C, {
    start: connect, aware, stop,
    mark(L) { tick++; for (const k of L) C.pd[k] = [tick, 0, 0]; send(); },
    rename(t) { tell({ k: 'nm', t }); },
    /** 閉じる前：送り終わるのを、少しだけ待つ。受け取られたものは、部屋を出たときに保存される */
    async end() { if (open && C.w && Object.values(C.pd).some((p) => !p[1])) { flush(); await Promise.race([new Promise((r) => { idles.push(r); idle(); }), new Promise((r) => setTimeout(r, 2500))]); } for (const k in C.pd) if (C.pd[k][1]) delete C.pd[k]; stop(); },
  });
  return C;
}

/** 送る画像：長い辺 1280 px まで、文字にして 40 万文字まで */
async function small(b) {
  const u = URL.createObjectURL(b);
  try {
    const im = new Image(); im.src = u; await im.decode(); const w = im.naturalWidth, h = im.naturalHeight;
    for (const [m, q] of [[1280, 0.85], [1280, 0.7], [1024, 0.7], [800, 0.65], [600, 0.5]]) {
      const k = Math.min(1, m / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
      let clear = false; if (b.type !== 'image/jpeg') { const d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { clear = true; break; } }
      let s = c.toDataURL(clear ? 'image/webp' : 'image/jpeg', q); if (clear && !s.startsWith('data:image/webp')) s = c.toDataURL('image/png'); if (s.length <= 400000) return s;
    }
    return '';
  } finally { URL.revokeObjectURL(u); }
}
/** ほかのメンバーが置いた画像を、この端末に入れる */
export async function fetchImage(T, id, f) {
  if (!IMG.test(f)) return null; const j = await T.api(`p/${T.pj}/bd?b=${id}&f=${encodeURIComponent(f)}`); if (!j.img) return null;
  const b = await (await fetch(j.img)).blob(); await store.putImage(f, await b.arrayBuffer()); return b;
}
/** この端末だけのボードを、チームのボードにする */
export async function share(T, id) {
  const m = await store.get(id), d = await store.read(id); if (!m || !d) throw new Error('NONE');
  await T.api('p/' + T.pj + '/bd', { op: 'new', id, name: m.name, thumb: /^data:image\/jpeg/.test(m.thumb) && m.thumb.length <= 80000 ? m.thumb : '', doc: d });
  await store.save(id, { sv: 1, ep: '', v: 0, pd: {} }); let bad = 0;
  for (const f of new Set(Object.values(d.items).filter((i) => i.k === 'img').map((i) => i.f))) { const b = await store.image(f).catch(() => null), u = b && await small(b).catch(() => ''); try { if (!u) throw 0; await T.api('p/' + T.pj + '/bd', { op: 'img', b: id, f, img: u }); } catch { bad++; } }
  return bad;
}
/** プロジェクトファイルに入れる分：チームのボードを読み、画像も端末に入れる */
export async function pull(T, L) {
  const o = []; let bad = 0;
  for (const x of L) { try { const m = await store.get(x.id), own = m && m.pd && Object.keys(m.pd).length ? await store.read(x.id) : null, d = own || okBoard((await T.api(`p/${T.pj}/bd?doc=${x.id}`)).doc); if (!d) throw 0; for (const i of Object.values(d.items)) if (i.k === 'img' && !(await store.image(i.f).catch(() => null))) await fetchImage(T, x.id, i.f).catch(() => null); o.push({ ...d, name: x.name, thumb: x.thumb || '' }); } catch { bad++; } }
  return { L: o, bad };
}
