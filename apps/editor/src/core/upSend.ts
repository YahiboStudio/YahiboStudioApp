// 大きなファイルを分けて送る（OneDrive・Google ドライブ・チームの中継で共通）。
// - 通信が途切れたら、どこまで届いたかを聞いて、その続きから送る。進んだら失敗の回数は数え直す
// - 同じファイルをもう一度送るときは、覚えておいた受付（セッション）の続きから送る（ページを閉じたあとでも）
export type Put = (o: { method: string; headers?: Record<string, string>; body?: Blob }) => Promise<Response>;
export interface SendOpt {
  kind: 'od' | 'gd';
  blob: Blob;
  put: Put;
  chunk: number;
  /** 途切れたときに小さくする下限（kind の単位の倍数） */
  min?: number;
  onp?: (sent: number, total: number) => void;
  /** 途中の受付を使うとき。先に、どこまで届いているかを聞く */
  resume?: boolean;
  /** 最後の返事だけを受け取れなかったときに、届いたファイルを探す */
  done?: () => Promise<unknown | null>;
  wait?: (ms: number) => Promise<void>;
  tries?: number;
}
/** 受付の期限が切れている。はじめから送り直す */
export const GONE = 'UPLOAD_GONE';
const unit = (k: SendOpt['kind']) => (k === 'od' ? 320 : 256) * 1024;
const sleep = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms); });
/** 通信できるようになるまで待つ（長くて ms） */
function online(ms: number): Promise<void> {
  if (typeof navigator === 'undefined' || navigator.onLine !== false || typeof addEventListener !== 'function') return sleep(ms);
  return new Promise((ok) => {
    const f = () => { clearTimeout(t); removeEventListener('online', f); ok(); }, t = setTimeout(f, Math.max(ms, 120000));
    addEventListener('online', f);
  });
}
const again = (s: number) => s === 408 || s === 429 || s >= 500;
/** 返事から、次に送る位置（分からなければ -1） */
export function nextOffset(kind: SendOpt['kind'], r: { headers: { get(k: string): string | null } }, j: { nextExpectedRanges?: string[] } | null): number {
  if (kind === 'od') { const m = /^(\d+)/.exec((j && j.nextExpectedRanges && j.nextExpectedRanges[0]) || ''); return m ? +m[1] : -1; }
  const m = /-(\d+)$/.exec(r.headers.get('range') || ''); return m ? +m[1] + 1 : -1;
}
/** 最後まで送って、届いたファイルの返事（Response。形の確かめは呼ぶ側）を返す */
export async function sendParts(o: SendOpt): Promise<Response> {
  const { kind, blob, put } = o, total = blob.size, U = unit(kind), wait = o.wait || online, max = o.tries || 6;
  const more = kind === 'od' ? 202 : 308;
  let size = Math.max(U, Math.floor(o.chunk / U) * U), off = 0, bad = 0, ask = !!o.resume, first = !!o.resume;
  for (;;) {
    let r: Response;
    try {
      if (ask) {
        r = kind === 'od' ? await put({ method: 'GET' }) : await put({ method: 'PUT', headers: { 'Content-Range': 'bytes */' + total } });
        if (again(r.status)) throw new TypeError('HTTP ' + r.status);
        if (r.status === 404 || r.status === 410 || (first && r.status >= 400)) {
          /* 受付がない：最後の返事だけを落としたのなら、もう届いている */
          const j = !first && o.done ? await o.done() : null;
          if (j) return new Response(JSON.stringify(j), { status: 200, headers: { 'content-type': 'application/json' } });
          throw new Error(GONE);
        }
        if (kind === 'gd' && r.status !== more) return r; // もう届いている、または断られた
        if (kind === 'od' && !r.ok) return r;
        const n = nextOffset(kind, r, kind === 'od' ? await r.json().catch(() => null) : null);
        off = n >= 0 && n < total ? n : kind === 'gd' && n < 0 ? 0 : Math.min(off, Math.max(0, total - 1));
        ask = first = false;
      }
      if (o.onp) o.onp(off, total);
      const end = Math.min(off + size, total);
      r = await put({ method: 'PUT', headers: { 'Content-Range': 'bytes ' + off + '-' + (end - 1) + '/' + total }, body: blob.slice(off, end) });
      if (again(r.status)) throw new TypeError('HTTP ' + r.status);
      if (kind === 'od' && r.status === 416) throw new TypeError('HTTP 416');
      if (r.status !== more) { if (r.ok && o.onp) o.onp(total, total); return r; }
      const n = nextOffset(kind, r, kind === 'od' ? await r.json().catch(() => null) : null), to = n > 0 && n <= total ? n : end;
      if (to > off) bad = 0;
      off = to;
    } catch (e) {
      if (!(e instanceof TypeError) || ++bad > max) throw e;
      size = Math.max(Math.min(size, o.min || U * 16), Math.floor(size / 2 / U) * U);
      await wait(Math.min(30000, 1000 * 2 ** (bad - 1)));
      ask = true;
    }
  }
}

/* ---- 受付を覚えておく（同じファイルをもう一度送るとき用） ---- */
const KEY = 'yahibo.up', KEEP = 3 * 86400000;
type Mem = Record<string, { u: string; at: number }>;
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
function read(s: Store, now: number): Mem {
  let m: Mem = {};
  try { m = JSON.parse(s.getItem(KEY) || '{}') || {}; } catch (e) { m = {}; }
  Object.keys(m).forEach((k) => { if (!m[k] || !m[k].u || now - m[k].at > KEEP) delete m[k]; });
  return m;
}
const write = (s: Store, m: Mem) => { try { s.setItem(KEY, JSON.stringify(m)); } catch (e) { /* 覚えられなくても送れる */ } };
/** 選んだファイルの目印。更新日時のないもの（その場で作ったデータ）は空 */
export const fileKey = (dest: string, b: Blob): string => { const f = b as File; return f.lastModified && f.name ? [dest, f.name, f.size, f.lastModified].join('|') : ''; };
/** 受付を作る（覚えていれば続き）→ 送る → 終わったら忘れる。make は受付の URL を返す */
export async function sendKept(key: string, make: () => Promise<string>, opt: (url: string) => SendOpt, s: Store = localStorage, now = Date.now): Promise<Response> {
  const drop = () => { if (!key) return; const m = read(s, now()); delete m[key]; write(s, m); };
  const old = key ? read(s, now())[key] : null;
  for (const u of [old ? old.u : '', '']) {
    const url = u || (await make());
    if (key && !u) { const m = read(s, now()); m[key] = { u: url, at: now() }; write(s, m); }
    try { const r = await sendParts(Object.assign(opt(url), { resume: !!u })); drop(); return r; } catch (e) {
      if ((e as Error).message !== GONE) throw e; // 覚えたまま。次に同じファイルを送ると続きから
      drop(); if (!u) throw new Error('アップロードの受付の期限が切れました。もう一度お試しください');
    }
  }
  throw new Error('アップロードできませんでした');
}
