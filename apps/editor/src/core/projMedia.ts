// プロジェクトの素材の管理（Yahibo Media Browser の「プロジェクト」）。
// 素材の状態（使用の数・見つからない・ダウンロード元）を求め、追加・削除・差し替えなどの操作をプロジェクトに当てる。
// Media Browser が閉じているプロジェクトを直接変えるときも、開いている Matsuko Editor が頼まれて変えるときも、同じ applyOps を使う。
import { eachSeq, mapOthers } from './seqs';
import type { Clip, Media, Project } from './model';
import { cleanCred, type Cred } from './credits';
import { dupKey } from './library';

export type PmOp =
  | { t: 'add'; media: Media[] }
  | { t: 'rm'; ids: string[] }
  | { t: 'cred'; ids: string[]; cred: Cred | null }
  /** 自分の素材（ダウンロード元なし） */
  | { t: 'own'; ids: string[] }
  /** 見つからない素材のファイルをつなぎ直す */
  | { t: 'link'; id: string; path?: string; f: string; size: number }
  /** 使う素材を from から to に変える（クリップの位置と長さは保つ） */
  | { t: 'swap'; from: string; to: string };

export interface PmResult { added: string[]; removed: string[]; linked: string[]; clips: number }

/** 素材ごとの使っている数：クリップの素材と、エフェクトなどの中で指している素材（画像の縁取り・重ねる素材） */
export function useCounts(p: Pick<Project, 'media' | 'clips' | 'tracks' | 'seqs' | 'seq'>): Record<string, number> {
  const n: Record<string, number> = {};
  (p.media || []).forEach((m) => { n[m.id] = 0; });
  const own = (id: unknown): id is string => typeof id === 'string' && Object.prototype.hasOwnProperty.call(n, id);
  const seen = (v: unknown, hit: Record<string, 1>, depth: number): void => {
    if (own(v)) { hit[v] = 1; return; }
    if (!v || typeof v !== 'object' || depth > 8) return;
    Object.values(v as object).forEach((x) => seen(x, hit, depth + 1));
  };
  eachSeq(p).forEach((sq) => {
  const links: Record<string, 1> = {};
  sq.clips.forEach((c) => {
    const hit: Record<string, 1> = {};
    Object.keys(c).forEach((k) => { if (k !== 'id' && k !== 'tr' && k !== 'link' && k !== 'label' && k !== 'm') seen((c as unknown as Record<string, unknown>)[k], hit, 0); });
    /* 同じ素材から作った映像と音声の組は 1 か所と数える */
    if (own(c.m)) { const lk = c.link ? c.m + '\n' + c.link : ''; if (!lk || !links[lk]) hit[c.m] = 1; if (lk) links[lk] = 1; }
    Object.keys(hit).forEach((id) => { n[id]++; });
  });
  sq.tracks.forEach((t) => { const hit: Record<string, 1> = {}; seen(t.fx, hit, 0); Object.keys(hit).forEach((id) => { n[id]++; }); });
  });
  return n;
}

export type PmState = 'missing' | 'nocred' | 'unused' | 'used';
/** ダウンロード元が決まっていない（自分の素材・録音・見本は除く。mediaState.ts の印と同じ決まり） */
export const noSource = (m: Media): boolean => !!m.file && !m.sample && !m.cred && m.r !== 'own' && (m.k as string) !== 'テイク' && (m.k as string) !== '台本';
export function stateOf(m: Media, uses: number): PmState {
  return m.missing ? 'missing' : noSource(m) ? 'nocred' : uses ? 'used' : 'unused';
}

/** 一覧に出す素材（台本は除く） */
export const shown = (p: Pick<Project, 'media'>): Media[] => (p.media || []).filter((m) => (m.k as string) !== '台本');

const VIS = ['映像', '画像'], AUD = ['音声', 'テイク'];
export function sameGroup(a: string, b: string): boolean {
  return (VIS.includes(a) && VIS.includes(b)) || (AUD.includes(a) && AUD.includes(b));
}

/** クリップの素材を from から to に変える。位置と長さは保つ（足りなければ、使う範囲を前へずらす）。変えた数を返す */
export function swapClips(clips: Clip[], from: string, to: Pick<Media, 'id' | 'k' | 'd'>): number {
  let n = 0;
  clips.forEach((c) => {
    if (c.m !== from) return;
    const len = c.out - c.in;
    c.m = to.id;
    if (to.k === '画像') { c.in = 0; c.out = len; }
    else if (to.d && c.out > to.d) { c.in = Math.max(0, to.d - len); c.out = c.in + len; }
    n++;
  });
  return n;
}

/** 素材の記号（V-01・ア-B など。importWeb.ts の nextCode と同じ） */
function nextCode(media: Media[], k: string): string {
  const pre: Record<string, string> = { 映像: 'V-', 画像: 'G-' };
  const n = media.filter((m) => m.k === k).length + 1;
  return pre[k] ? pre[k] + (n < 10 ? '0' : '') + n : ['ア', 'イ', 'ウ', 'エ', 'オ'][(n - 1) % 5] + '-' + String.fromCharCode(66 + Math.floor((n - 1) / 5));
}

export interface NewMedia { id: string; f: string; k: string; d: number; size: number; res?: string; path?: string; cred?: Cred | null; np?: boolean; pl?: boolean; noAudio?: boolean; thumb?: string; col?: [string, string]; added?: string }
/** 新しい素材（読み込んだときと同じ形） */
export function makeMedia(x: NewMedia): Media {
  const cred = cleanCred(x.cred);
  const m: Record<string, unknown> = {
    id: x.id, n: x.f.replace(/\.[^.]+$/, ''), k: x.k, d: x.k === '画像' ? 0 : x.d, r: cred ? 'free' : 'wn', sr: '—', f: x.f, size: x.size, res: x.res || '',
    px: x.np ? 0 : -1, ho: '—', src: cred ? cred.name : '読み込んだファイル', pm: '未入力', ex: '—', line: '—', rate: '未確認', file: 1, col: x.col || ['#3a4a5a', '#2a3644'], added: x.added || '',
  };
  if (x.path) { m.path = x.path; m.np = x.np ? 1 : 0; m.pl = x.pl ? 1 : 0; }
  if (cred) m.cred = cred;
  if (x.thumb) m.thumb = x.thumb;
  if (x.k === '映像') { m.inP = 0; m.outP = x.d; if (x.noAudio) m.noAudio = 1; }
  return m as unknown as Media;
}

/** ほかのプロジェクトに写す素材：その PC・プロジェクトだけの項目を除く */
export function copyMedia(m: Media, id: string): Media {
  const o = JSON.parse(JSON.stringify(m)) as Media & Record<string, unknown>;
  ['c', 'cSet', 'bin', 'url', 'loading', 'missing', 'proxyPath', 'rel', 'cm', 'clt', 'ack', 'take', 'adopt', 'sample'].forEach((k) => { delete o[k]; });
  o.id = id;
  if (o.path) o.px = o.np ? 0 : -1;
  return o;
}

/** 同じ素材がもう入っているか：場所が同じ、または名前と大きさが同じ */
export function already(p: Pick<Project, 'media'>, x: { path?: string; f?: string; size?: unknown }): Media | null {
  const k = x.f && x.size ? dupKey(x.f, x.size as number) : '';
  return (p.media || []).find((m) => (!!x.path && m.path === x.path) || (!!k && !!m.f && !!m.size && dupKey(m.f, m.size as number) === k)) || null;
}

/** 操作をプロジェクトに当てる（p を書き換える）。知らない ID は無視する */
export function applyOps(p: Project, ops: PmOp[]): PmResult {
  const r: PmResult = { added: [], removed: [], linked: [], clips: 0 };
  const by = (id: string) => p.media.find((m) => m.id === id);
  ops.forEach((o) => {
    if (o.t === 'add') {
      o.media.forEach((m) => {
        if (!m || !m.id || by(m.id)) return;
        const x = { ...m }; if (!x.c) (x as Record<string, unknown>).c = nextCode(p.media, x.k);
        p.media.push(x); r.added.push(x.id);
      });
    } else if (o.t === 'rm') {
      const del = o.ids.filter((id) => by(id));
      p.media = p.media.filter((m) => !del.includes(m.id));
      const cut = (L: Clip[]) => { const o = L.filter((c) => !c.m || !del.includes(c.m)); r.clips += L.length - o.length; return o; };
      p.clips = cut(p.clips); mapOthers(p, cut); r.removed.push(...del);
    } else if (o.t === 'cred') {
      const c = o.cred ? cleanCred(o.cred) : null;
      o.ids.forEach((id) => {
        const m = by(id) as (Media & Record<string, unknown>) | undefined; if (!m) return;
        if (c) { m.cred = { ...c }; m.src = c.name; if (m.r === 'wn' || m.r === 'own') m.r = 'free'; }
        else { delete m.cred; m.src = '読み込んだファイル'; if (m.r === 'free' || m.r === 'own') m.r = 'wn'; }
      });
    } else if (o.t === 'own') {
      o.ids.forEach((id) => { const m = by(id) as (Media & Record<string, unknown>) | undefined; if (m) { delete m.cred; m.r = 'own'; m.src = '読み込んだファイル'; } });
    } else if (o.t === 'link') {
      const m = by(o.id) as (Media & Record<string, unknown>) | undefined; if (!m) return;
      if (o.path) m.path = o.path;
      m.f = o.f; m.size = o.size;
      delete m.missing; delete m.rel; delete m.cm; delete m.tmf; delete (m as { clt?: unknown }).clt;
      r.linked.push(m.id);
    } else if (o.t === 'swap') {
      const to = by(o.to); if (to && by(o.from) && o.to !== o.from) { r.clips += swapClips(p.clips, o.from, to); mapOthers(p, (L) => { r.clips += swapClips(L, o.from, to); return L; }); }
    }
  });
  return r;
}

/** クラウドの .matsuko の先頭から project.json の場所を調べる（どちらの版も、いちばん前に圧縮なしで入れる） */
export function pkgJsonAt(head: ArrayBuffer): { from: number; size: number } | null {
  const v = new DataView(head);
  if (head.byteLength < 30 || v.getUint32(0, true) !== 0x04034b50) return null;
  const flags = v.getUint16(6, true), method = v.getUint16(8, true), size = v.getUint32(22, true), n = v.getUint16(26, true), x = v.getUint16(28, true);
  if (method !== 0 || flags & 8 || size === 0xffffffff || head.byteLength < 30 + n) return null;
  if (new TextDecoder().decode(new Uint8Array(head, 30, n)) !== 'project.json') return null;
  return { from: 30 + n + x, size };
}
