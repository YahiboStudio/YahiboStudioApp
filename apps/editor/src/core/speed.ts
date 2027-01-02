// 再生速度（映像・音声のクリップ）。
//
// クリップの in・out・キーフレームの時刻は、今までどおり「クリップの秒」（タイムラインと同じ速さで進む）。
// 素材の何秒目を映すかは、速さ（c.spd %、またはキーフレーム c.kf.spd）を積み重ねて求める：
//   素材の秒 = m0 + ∫[s0 → s] 速さ(u) du   （基準 c.sa = [s0, m0]。なければ [0, 0]）
// 速さが 100% なら、素材の秒 = クリップの秒（今までと同じ）。
// 速さを変えるときは、クリップの頭（in）で基準を取り直すので、頭の絵は動かない。

import { ease, interp } from './keyframes';
import type { Kf } from './keyframes';

export const SPD_MIN = 10;
export const SPD_MAX = 1000;

export interface Kf0 {
  t: number;
  v: number;
  e?: string;
}
export interface SpdClip {
  start: number;
  in: number;
  out: number;
  spd?: number;
  sa?: [number, number] | null;
  kf?: { [k: string]: Kf0[] | undefined } | null;
}

function easeOf(e: string | undefined, u: number): number {
  return ease(e, u);
}
const clampR = (v: number) => Math.max(SPD_MIN, Math.min(SPD_MAX, v || 100)) / 100;

function list(c: SpdClip): Kf0[] | null {
  const l = c.kf && c.kf.spd;
  return l && l.length ? l : null;
}
/* ---------- タイムリマップ（c.kf.trm） ----------
   クリップの秒ごとに「素材の何秒目を映すか」を直接決める。同じ値が続けば静止、減っていけば逆再生。
   付いている間は、再生速度（spd・sa・kf.spd）は使わない（消さずに残し、解除すると元に戻る）。
   最初のキーフレームより前・最後より後ろは、その絵で止まる */
function remap(c: SpdClip): Kf[] | null {
  const l = c.kf && c.kf.trm;
  return l && l.length ? (l as Kf[]) : null;
}
export const hasRemap = (c: SpdClip | null | undefined): boolean => !!c && !!remap(c);
/** タイムリマップを付ける（今の見え方は変えない）。end は素材の長さ */
export function addRemap(c: SpdClip, end = Infinity): void {
  if (remap(c)) return;
  const l: Kf0[] = [],
    put = (s: number) => l.push({ t: +s.toFixed(5), v: +Math.max(0, Math.min(end, mediaAt(c, s))).toFixed(4), e: 'linear' });
  if (!list(c)) {
    put(c.in);
    put(c.out);
  } else for (const q of speedSegments(c, 30, 60)) put(q[0]);
  if (list(c)) put(c.out);
  c.kf = c.kf || {};
  c.kf.trm = l;
}
export function dropRemap(c: SpdClip): void {
  if (!c.kf) return;
  delete c.kf.trm;
  if (!Object.keys(c.kf).length) c.kf = undefined;
}
/** 逆再生：映す範囲はそのままで、向きだけを逆にする */
export function reverseRemap(c: SpdClip, end = Infinity): void {
  addRemap(c, end);
  const l = remap(c)!,
    a = c.in + c.out;
  /* 範囲の端にキーフレームがなくても、端の絵が入れ替わるように、両端の値を入れてから裏返す */
  const inside = l.filter((q) => q.t > c.in + 1e-3 && q.t < c.out - 1e-3),
    all = [{ t: c.in, v: mediaAt(c, c.in), e: easeBefore(l, c.in) }, ...inside, { t: c.out, v: mediaAt(c, c.out), e: 'linear' }] as Kf[];
  c.kf!.trm = all
    .map((q, i) => ({ t: +(a - q.t).toFixed(5), v: +q.v.toFixed(4), e: flipEase(i ? all[i - 1].e : 'linear') }))
    .reverse();
}
function easeBefore(l: Kf[], s: number): string {
  const q = l.filter((x) => x.t <= s + 1e-3).pop();
  return (q && q.e) || 'linear';
}
/* 時間を逆にしたときの変わり方 */
function flipEase(e: string | undefined): string {
  if (e === 'in') return 'out';
  if (e === 'out') return 'in';
  if (e && e.startsWith('bz:')) {
    const p = e.slice(3).split(',').map(Number),
      f = (v: number) => +(1 - v).toFixed(3);
    return 'bz:' + [f(p[2]), f(p[3]), f(p[0]), f(p[1])].join(',');
  }
  const m = e && /^n(\d+)$/.exec(e);
  if (m && +m[1] >= 2) {
    const k = Math.floor((+m[1] - 2) / 4),
      w = (+m[1] - 2) % 4;
    return 'n' + (k * 4 + 2 + (w === 0 ? 1 : w === 1 ? 0 : w));
  }
  return e || 'linear';
}
/** クリップ全体を、クリップの秒 s の絵で止める */
export function freezeRemap(c: SpdClip, s: number): void {
  const v = +mediaAt(c, s).toFixed(4);
  c.kf = c.kf || {};
  c.kf.trm = [{ t: +s.toFixed(5), v, e: 'hold' }];
}

/** 速さが変わっているか（100% でない、またはキーフレーム・タイムリマップがある） */
export function hasSpeed(c: SpdClip): boolean {
  return !!remap(c) ||  !!list(c) || (c.spd != null && Math.abs(c.spd - 100) > 1e-9);
}

/** クリップの秒 s のときの速さ（倍） */
export function rateAt(c: SpdClip, s: number): number {
  const q = remap(c);
  if (q) {
    const h = 1 / 240;
    return (interp(q, s + h) - interp(q, s)) / h; // 0 は静止、負は逆再生
  }
  const l = list(c);
  if (!l) return clampR(c.spd ?? 100);
  if (s <= l[0].t) return clampR(l[0].v);
  const last = l[l.length - 1];
  if (s >= last.t) return clampR(last.v);
  let i = 0;
  while (i < l.length - 2 && s >= l[i + 1].t) i++;
  const a = l[i],
    b = l[i + 1],
    span = b.t - a.t;
  return clampR(a.v + (b.v - a.v) * easeOf(a.e, span > 0 ? (s - a.t) / span : 1));
}

/* キーフレームのあいだの積み重ね（最初のキーフレームから）を表にして覚えておく */
interface Table {
  sig: string;
  t: number[];
  f: number[];
}
const CACHE = new WeakMap<Kf0[], Table>();
function table(l: Kf0[]): Table {
  const sig = JSON.stringify(l);
  const old = CACHE.get(l);
  if (old && old.sig === sig) return old;
  const c = { kf: { spd: l } } as unknown as SpdClip;
  const t = [l[0].t],
    f = [0];
  for (let i = 0; i < l.length - 1; i++) {
    const a = l[i].t,
      b = l[i + 1].t,
      n = Math.max(8, Math.min(4000, Math.ceil((b - a) * 240)));
    let prev = rateAt(c, a + 1e-9);
    for (let k = 1; k <= n; k++) {
      const s = a + ((b - a) * k) / n,
        r = rateAt(c, k === n ? s - 1e-9 : s);
      f.push(f[f.length - 1] + ((prev + r) / 2) * ((b - a) / n));
      t.push(s);
      prev = r;
    }
  }
  const tb = { sig, t, f };
  CACHE.set(l, tb);
  return tb;
}
/** 最初のキーフレーム（なければ 0）から s までの積み重ね */
function F(c: SpdClip, s: number): number {
  const l = list(c);
  if (!l) return s * clampR(c.spd ?? 100);
  const tb = table(l),
    t0 = tb.t[0],
    tn = tb.t[tb.t.length - 1];
  if (s <= t0) return (s - t0) * clampR(l[0].v);
  if (s >= tn) return tb.f[tb.f.length - 1] + (s - tn) * clampR(l[l.length - 1].v);
  let lo = 0,
    hi = tb.t.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (tb.t[m] <= s) lo = m;
    else hi = m;
  }
  const u = (s - tb.t[lo]) / Math.max(1e-12, tb.t[hi] - tb.t[lo]);
  return tb.f[lo] + (tb.f[hi] - tb.f[lo]) * u;
}

/** クリップの秒 s のときの、素材の秒 */
export function mediaAt(c: SpdClip, s: number): number {
  const q = remap(c);
  if (q) return interp(q, s);
  if (!hasSpeed(c) && !c.sa) return s;
  const a = c.sa || [0, 0];
  return a[1] + F(c, s) - F(c, a[0]);
}
/** 素材の秒 m を映す、クリップの秒（mediaAt の逆） */
export function clipAt(c: SpdClip, m: number): number {
  const q = remap(c);
  if (q) return remapAt(c, m);
  if (!hasSpeed(c) && !c.sa) return m;
  if (!list(c)) {
    const a = c.sa || [0, 0];
    return a[0] + (m - a[1]) / clampR(c.spd ?? 100);
  }
  /* 速さは 10% 以上なので、素材の秒は必ず増える。挟み撃ちで探す */
  let lo = c.in - 1,
    hi = c.out + 1;
  while (mediaAt(c, lo) > m) lo -= (hi - lo) * 2 + 1;
  while (mediaAt(c, hi) < m) hi += (hi - lo) * 2 + 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (mediaAt(c, mid) < m) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
/* タイムリマップ：素材の秒 m を最初に映す時刻。映さないときは、いちばん近い絵の時刻 */
function remapAt(c: SpdClip, m: number): number {
  const n = Math.max(2, Math.min(2000, Math.ceil((c.out - c.in) * 60)));
  let p = mediaAt(c, c.in) - m,
    best = Math.abs(p),
    at = c.in;
  for (let i = 1; i <= n; i++) {
    const s = c.in + ((c.out - c.in) * i) / n,
      d = mediaAt(c, s) - m;
    if (p <= 0 !== d <= 0 && p !== d) return s - ((c.out - c.in) / n) * (d / (d - p));
    if (Math.abs(d) < best - 1e-9) {
      best = Math.abs(d);
      at = s;
    }
    p = d;
  }
  return at;
}
/** タイムラインの時刻 T のときの、素材の秒 */
export function mediaAtT(c: SpdClip, T: number): number {
  return mediaAt(c, c.in + (T - c.start));
}
/** 素材の秒 m を映す、タイムラインの時刻 */
export function timeOfMedia(c: SpdClip, m: number): number {
  return c.start + (clipAt(c, m) - c.in);
}

/** 速さを変える前に呼ぶ：クリップの頭（in）の絵が動かないよう、基準を頭に取り直す */
export function anchorHead(c: SpdClip): void {
  if (remap(c)) return;
  c.sa = [c.in, +mediaAt(c, c.in).toFixed(6)];
}

/**
 * キーフレームのない速さを v（%）にする。素材の同じ範囲を映すよう、長さとキーフレームの時刻を縮める・伸ばす。
 * maxLen：長さの上限（次のクリップまで・素材の終わりまで）
 */
export function setConstSpeed(c: SpdClip, v: number, maxLen = Infinity): void {
  if (remap(c)) return;
  const r1 = clampR(c.spd ?? 100),
    r2 = clampR(v),
    k = r1 / r2,
    a = c.in;
  anchorHead(c);
  const len = Math.max(0.05, Math.min(maxLen, (c.out - c.in) * k));
  c.out = +(a + len).toFixed(6);
  if (c.kf)
    for (const p of Object.keys(c.kf)) {
      const l = c.kf[p];
      if (l) c.kf[p] = l.map((q) => ({ ...q, t: +(a + (q.t - a) * k).toFixed(4) }));
    }
  if (Math.abs(r2 - 1) < 1e-9) delete c.spd;
  else c.spd = +(r2 * 100).toFixed(3);
  /* 100% に戻って、基準が素材の秒と同じなら、基準も消す（元の形に戻す） */
  if (!c.spd && !list(c) && c.sa && Math.abs(c.sa[0] - c.sa[1]) < 1e-6) delete c.sa;
}

/**
 * 書き出し用：速さの変わるクリップを、速さが一定の短い区間に分ける。
 * 返すのは区間ごとの [クリップの秒の始め, 終わり, 素材の秒の始め, 速さ（倍）]
 */
export function speedSegments(c: SpdClip, fps: number, maxSeg = 150): [number, number, number, number][] {
  const a = c.in,
    b = c.out;
  if (remap(c)) return remapSegments(c, fps, maxSeg);
  if (!list(c)) return [[a, b, mediaAt(c, a), clampR(c.spd ?? 100)]];
  const n = Math.max(1, Math.round((b - a) * fps)),
    step = Math.max(1, Math.ceil(n / maxSeg)),
    out: [number, number, number, number][] = [];
  for (let q = 0; q < n; q += step) {
    const s0 = a + (q / n) * (b - a),
      s1 = q + step >= n ? b : a + ((q + step) / n) * (b - a),
      m0 = mediaAt(c, s0),
      m1 = mediaAt(c, s1),
      r = (m1 - m0) / Math.max(1e-9, s1 - s0);
    const last = out[out.length - 1];
    if (last && Math.abs(last[3] - r) < 0.005) {
      last[1] = s1;
      last[3] = (m1 - last[2]) / Math.max(1e-9, s1 - last[0]);
    } else out.push([s0, s1, m0, r]);
  }
  return out;
}

/* タイムリマップの区間：直線とのずれが許せる間はつなげる（一定の速さ・静止は 1 つの区間になる）。
   数が多すぎるときは、許すずれを広げてやり直す。逆再生は、書き出しで絵をためるので短く区切る */
const REV_MAX = 0.5;
function remapSegments(c: SpdClip, fps: number, maxSeg: number): [number, number, number, number][] {
  const a = c.in,
    b = c.out,
    n = Math.max(1, Math.round((b - a) * fps)),
    S: number[] = [],
    V: number[] = [];
  for (let i = 0; i <= n; i++) {
    S.push(i === n ? b : a + i / fps);
    V.push(mediaAt(c, Math.min(b, a + i / fps)));
  }
  for (let tol = 0.3 / fps; ; tol *= 2) {
    const out: [number, number, number, number][] = [];
    let i = 0;
    while (i < n) {
      let j = i + 1,
        lo = -Infinity,
        hi = Infinity;
      /* 始めの絵を通る直線のうち、どのコマともずれが tol 以内のものがある所まで伸ばす */
      for (let k = i + 1; k < n || k === i + 1; k++) {
        const w = k - i;
        lo = Math.max(lo, (V[k] - tol - V[i]) / w);
        hi = Math.min(hi, (V[k] + tol - V[i]) / w);
        if (lo > hi) break;
        j = k + 1;
      }
      j = Math.min(n, j);
      const e = Math.max(i + 1, j - 1);
      let r = ((V[e] - V[i]) / (e - i)) * fps;
      if (j - i === 1) r = 0; // 1 コマだけなら、その絵を出せばよい
      if (Math.abs(r) < 0.01) r = 0;
      out.push([S[i], S[j], V[i], r]);
      i = j;
    }
    if (out.length <= maxSeg || tol > 1) return out.flatMap((q) => chop(q, fps));
  }
}
function chop(q: [number, number, number, number], fps: number): [number, number, number, number][] {
  const len = q[1] - q[0];
  if (q[3] >= 0 || len * -q[3] <= REV_MAX) return [q];
  const f = Math.max(1, Math.round((REV_MAX / -q[3]) * fps)) / fps,
    out: [number, number, number, number][] = [];
  for (let s = 0; s < len - 1e-6; s += f) out.push([q[0] + s, Math.min(q[1], q[0] + s + f), q[2] + s * q[3], q[3]]);
  return out;
}

/* ---------- コマ落とし ----------
   1 秒に f 枚になるよう、クリップの秒を区切る（分割しても区切りがずれないように、クリップの秒で数える） */
export const holdSec = (s: number, f: number): number => (f > 0 ? Math.floor(s * f + 1e-4) / f : s);
