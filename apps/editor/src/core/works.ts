// 使用した著作物（Scenario Writer の企画書の cw_…）。タイムラインで使った時間・許諾の番号・登録。画面には触らない。
// 番号の付け方と並びは Scenario Writer の cwSort と同じ。片方を変えたら、もう片方も変える
import type { Clip, Project } from './model';
import { seqOf, subOf } from './nest';
import { clipAt } from './speed';

export interface Work { o?: number; g: string; l: string; n?: string; c?: string; p?: string; s?: string; st?: number | string; no?: string; ty?: string; ow?: string; js?: string; cr?: string; /** 編集で使った時間（作品の中の秒） */ ut?: [number, number][]; /** 利用規約の写し */ tc?: { sc: string; site: string; id: string; at: number } }
export type Plan = Record<string, any>;
export interface Leaf { c: Clip; a: number; b: number }

/** 作品の部分（提出用に前後へ付けたものを除く）の始まりと終わり */
export function content(clips: Clip[]): [number, number] {
  const end = (c: Clip) => c.start + c.out - c.in, L = clips.filter((c) => !(c as any).lead), D = clips.filter((c) => (c as any).lead);
  const all = clips.reduce((n, c) => Math.max(n, end(c)), 0);
  if (!L.length || !D.length) return [0, all];
  const b = L.reduce((n, c) => Math.max(n, end(c)), 0), s = Math.min(...L.map((c) => c.start));
  return [D.filter((c) => end(c) <= s + 0.001).reduce((n, c) => Math.max(n, end(c)), 0), b];
}
/** 書き出される中身を、配置したシーケンスの中まで並べる（時間は作品の先頭から） */
export function leaves(p: Project): Leaf[] {
  const [t0, t1] = content(p.clips), out: Leaf[] = [];
  const go = (q: Project, map: (t: number) => number, lo: number, hi: number, kind: string, n: number) => {
    const solo = q.tracks.some((t) => t.kind === 'a' && (t as any).solo), tr = new Map(q.tracks.map((t) => [t.id, t as any]));
    for (const c of q.clips) {
      const t = tr.get(c.tr); if (!t || (c as any).lead || (kind && t.kind !== kind)) continue;
      if (t.kind === 'v' ? t.hide : t.mute || (solo && !t.solo)) continue;
      const a0 = c.start, b0 = c.start + c.out - c.in, a = Math.max(lo, map(a0)), b = Math.min(hi, map(b0));
      if (!(b - a > 0.001)) continue;
      const id = seqOf(c.m);
      if (!id) { out.push({ c, a, b }); continue; }
      const s = n < 6 ? subOf(p, id) : null; if (!s) continue;
      go(s, (x) => map(c.start + clipAt(c as any, x) - c.in), a, b, t.kind, n + 1);
    }
  };
  go(p, (t) => t - t0, 0, t1 - t0, '', 0);
  return out;
}
/** 素材ごとの使った時間。すき間が 0.5 秒より短いところはつなげる */
export function usage(L: Leaf[]): Map<string, [number, number][]> {
  const by = new Map<string, [number, number][]>();
  for (const x of L) if (x.c.m) { const o = by.get(x.c.m) || []; o.push([x.a, x.b]); by.set(x.c.m, o); }
  for (const [k, v] of by) by.set(k, merge(v));
  return by;
}
export function merge(v: [number, number][]): [number, number][] {
  const o: [number, number][] = [];
  for (const [a, b] of v.slice().sort((x, y) => x[0] - y[0])) { const q = o[o.length - 1]; if (q && a <= q[1] + 0.5) q[1] = Math.max(q[1], b); else o.push([a, b]); }
  return o.map(([a, b]) => [+a.toFixed(1), +b.toFixed(1)]);
}
export const total = (v: [number, number][]): number => v.reduce((n, x) => n + x[1] - x[0], 0);

export const workKeys = (p: Plan): string[] => Object.keys(p).filter((k) => k.startsWith('cw_') && p[k] && typeof p[k] === 'object').sort((a, b) => (p[a].o || 0) - (p[b].o || 0) || (a < b ? -1 : 1));
const CWR = /([アイ])\s*[-‐-―ー−－─│|]\s*([A-ZＡ-Ｚ]{1,2})(?![A-Za-z])/g;
const marks = (s: unknown): string[] => [...String(s || '').matchAll(CWR)].map((m) => m[1] + '-' + m[2].replace(/[Ａ-Ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)));
/** 使う順（台本の記号の順 → 編集で使った時間の順 → 登録した順） */
export function workOrder(p: Plan, rows: { mu?: string; deleted?: boolean }[]): string[] {
  const u: string[] = [];
  for (const r of rows || []) if (!r.deleted) for (const l of marks(r.mu)) if (!u.includes(l)) u.push(l);
  return workKeys(p).map((k, i): [string, number] => { const x = p[k] as Work, q = u.indexOf(x.g + '-' + x.l); return [k, q >= 0 ? q : x.ut && x.ut.length ? 1e3 + x.ut[0][0] : 1e4 + i]; }).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
}
const letter = (n: number): string => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
/** 権利処理番号：著作物は 1・2…、取材の許諾は A・B… */
export function workNos(p: Plan, rows: { mu?: string; deleted?: boolean }[]): [string, string][] {
  let a = 0, b = 0;
  return workOrder(p, rows).map((k) => [k, p[k].g === 'ウ' ? letter(b++) : String(++a)]);
}
/** 新しく足す著作物（記号と並びを決める） */
export function newWork(p: Plan, o: Partial<Work> & { g: string }): Work {
  const L = workKeys(p), used = new Set(L.filter((k) => p[k].g === o.g).map((k) => p[k].l));
  let n = 0; while (used.has(letter(n))) n++;
  return { st: 0, ...o, l: letter(n), o: L.reduce((m, k) => Math.max(m, +p[k].o || 0), 0) + 1 };
}
export const workKey = (): string => 'cw_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const norm = (s: unknown): string => String(s || '').normalize('NFKC').toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').replace(/[\s_\-‐・「」『』"]+/g, '');
/** 同じものと思える著作物（素材のページの URL か、名前が同じ） */
export function findWork(p: Plan, name: string, page?: string): string {
  const L = workKeys(p).filter((k) => p[k].g !== 'ウ'), n = norm(name);
  return (page && /^https?:/.test(page) && L.find((k) => String(p[k].s || '').split(/\s+/).includes(page))) || (n && L.find((k) => norm(p[k].n) === n)) || '';
}
/** シーンの長さ：シーンの最初のクリップから、次のシーンの最初のクリップまで。marks は [シーンの ID, 始まり] */
export function sceneLens(at: [string, number][], end: number): [string, number][] {
  const m = new Map<string, number>();
  for (const [s, t] of at) if (s) m.set(s, Math.min(t, m.get(s) ?? Infinity));
  const L = [...m].sort((a, b) => a[1] - b[1]);
  return L.map(([s, t], i) => [s, Math.max(1, Math.round((i + 1 < L.length ? L[i + 1][1] : end) - (i ? t : 0)))]);
}
