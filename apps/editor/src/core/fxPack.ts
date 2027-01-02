/* ================================================================
   エフェクトのまとまり：コピー・貼り付けと、マイプリセットの中身。
   キーフレームの時刻は、クリップの頭（c.in）からの秒で持つ
   ================================================================ */
import { fxDisable, fxStash } from './fxToggle';
type Obj = Record<string, any>;
export interface FxItem {
  /** エフェクトの鍵（重ねた番号は付けない）。motion はモーション、tanim はアニメーション */
  u: string;
  v: Obj;
  kf?: Obj;
  /** 元のクリップで無効にしていた */
  off?: 1;
}
const copy = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const shift = (kf: Obj, f: (t: number) => number, pre: string, add: string): Obj => {
  const o: Obj = {};
  for (const k of Object.keys(kf)) o[add + k.slice(pre.length)] = copy(kf[k]).map((q: Obj) => ({ ...q, t: +f(q.t).toFixed(4) }));
  return o;
};
/** クリップのエフェクト 1 つを取り出す（クリップは変えない）。keys：値の鍵、keep：取り出さないキーフレーム */
export function takeFx(c: Obj, key: string, keys: string[], keep: string[]): FxItem | null {
  const d = copy({ type: c.type, in: c.in, ...c }), off = !!fxStash(d, key);
  if (!off) fxDisable(d, key, keys, keep);
  const s = fxStash(d, key);
  if (!s || !Object.keys(s.v || {}).length) return null;
  const pre = key.indexOf('~') >= 0 ? key + '/' : '', it: FxItem = { u: key.split('~')[0], v: s.v };
  if (s.kf) it.kf = shift(s.kf, (t) => t - (c.in || 0), pre, '');
  if (off) it.off = 1;
  return it;
}
/** 位置などの値（モーション）を取り出す */
export function takeVals(c: Obj, u: string, keys: string[]): FxItem | null {
  const v: Obj = {}, kf: Obj = {};
  for (const k of keys) { if (c[k] != null) v[k] = copy(c[k]); if (c.kf && c.kf[k] && c.kf[k].length) kf[k] = c.kf[k]; }
  if (!Object.keys(v).length && !Object.keys(kf).length) return null;
  const it: FxItem = { u, v };
  if (Object.keys(kf).length) it.kf = shift(kf, (t) => t - (c.in || 0), '', '');
  return it;
}
/** 取り出したものを入れる。key：入れる先の鍵（'stShadow~2' なら重ねたエフェクト）、k：時間の伸縮 */
export function putFx(c: Obj, it: FxItem, key: string, k = 1): void {
  const inst = key.indexOf('~') >= 0;
  if (inst) c.fxx = { ...(c.fxx || {}), [key]: copy(it.v) };
  else Object.assign(c, copy(it.v));
  const all: Obj = { ...(c.kf || {}) };
  /* 値だけのものに入れ替えるとき、前のキーフレームが残らないように */
  for (const p of Object.keys(it.v)) delete all[inst ? key + '/' + p : p];
  if (it.kf) Object.assign(all, shift(it.kf, (t) => Math.max(0, (c.in || 0) + t * k), '', inst ? key + '/' : ''));
  if (Object.keys(all).length) c.kf = all; else delete c.kf;
}
/** 保存したファイル・この端末の記録から読んだものが正しい形か */
export function cleanItems(a: unknown): FxItem[] {
  return (Array.isArray(a) ? a : []).filter((x) => x && typeof x.u === 'string' && /^[A-Za-z0-9]+$/.test(x.u) && x.v && typeof x.v === 'object' && !Array.isArray(x.v)).map((x) => {
    const it: FxItem = { u: x.u, v: {} }, bad = (k: string) => /^(id|type|m|tr|start|in|out|kf|fxx|fxOff|fxOrder|link|__proto__|constructor)$/.test(k);
    for (const k of Object.keys(x.v)) if (!bad(k)) it.v[k] = x.v[k];
    if (x.kf && typeof x.kf === 'object') for (const k of Object.keys(x.kf)) if (!bad(k) && Array.isArray(x.kf[k])) { const L = x.kf[k].filter((q: Obj) => q && isFinite(q.t) && isFinite(q.v)); if (L.length) (it.kf = it.kf || {})[k] = L; }
    if (x.off) it.off = 1;
    return it;
  });
}
