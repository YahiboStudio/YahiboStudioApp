// 内蔵音源（docs/plugin-plan.md の「MIDI」M5）。Rust の crates/matsuko-audio/src/synth.rs と同じ計算。
//
// 音は「鳴り始めてからの秒」だけで決まる（前の状態を持たない）。どこから鳴らしても、どこで区切っても同じ音になる。
// 32 サンプルごとに位相と音量を計算し、間は直線でつなぐ。音色は instdefs.json（画面・Rust と共通）。
import DEFS from './instdefs.json';

type Wave = [string | number[], number?];
interface Drum { n: string; s?: number[]; nz?: [number, number, string]; clap?: number }
export interface InstDef {
  n: string; g: number; w?: Wave; w2?: Wave; bt?: number; a?: number; d?: number; s?: number; r?: number; kt?: number; det?: number;
  vib?: number[]; par?: number[][]; nz?: [number, number, string]; drum?: Record<string, Drum>; alias?: Record<string, string>;
}
/** トラックの音色：種類と、変えた項目（オクターブ・立ち上がり・余韻の秒） */
export interface Inst { k: string; oct?: number; a?: number; r?: number }
export const INSTS = DEFS as unknown as Record<string, InstDef>;
export const instOf = (i?: Inst | null): InstDef => INSTS[(i && i.k) || 'piano'] || INSTS.piano;
export const isDrum = (i?: Inst | null): boolean => !!instOf(i).drum;
export const drumOf = (p: number): Drum | null => { const d = INSTS.drums; return (d.drum as Record<string, Drum>)[(d.alias as Record<string, string>)[p] || p] || null; };

const SIZE = 2048, HN = [64, 48, 32, 24, 16, 12, 8, 6, 4, 3, 2, 1], TWO = Math.PI * 2, STEP = 32;
const TB = new Map<string, Float64Array>();
const amps = (w: Wave): number[] => {
  if (typeof w[0] !== 'string') return w[0];
  const o: number[] = [];
  for (let n = 1; n <= 64; n++) {
    const b = w[0] === 'saw' ? 1 / n : n % 2 === 0 ? 0 : w[0] === 'sq' ? 1 / n : 1 / (n * n);
    o.push(b * Math.exp(-(n - 1) / (w[1] || 8)));
  }
  return o;
};
/** 1 周期の表（倍音は 18 kHz まで） */
function table(w: Wave, f: number): Float64Array {
  const lim = Math.max(1, Math.floor(18000 / f)), hn = HN.find((n) => n <= lim) || 1, key = JSON.stringify(w) + hn;
  let t = TB.get(key);
  if (t) return t;
  const A = amps(w); let pw = 0;
  for (const a of A) pw += (a * a) / 2;
  const k = 0.3 / Math.sqrt(pw);
  t = new Float64Array(SIZE + 1);
  for (let n = 1; n <= Math.min(hn, A.length); n++) { const a = A[n - 1] * k; if (a) for (let i = 0; i < SIZE; i++) t[i] += a * Math.sin((TWO * n * i) / SIZE); }
  t[SIZE] = t[0];
  TB.set(key, t);
  return t;
}
const SINE: Wave = [[1]];
function look(t: Float64Array, p: number): number { const x = (p - Math.floor(p)) * SIZE, i = Math.floor(x), a = t[i]; return a + (t[i + 1] - a) * (x - i); }
function white(i: number, seed: number): number {
  let h = Math.imul((i ^ seed) | 0, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
  return (h >>> 0) / 2147483648 - 1;
}
function noise(m: string, i: number, s: number): number {
  const a = white(i, s);
  if (m === 'hp') return (a - white(i - 1, s)) / 2;
  if (m === 'hp2') return (a - 2 * white(i - 1, s) + white(i - 2, s)) / 4;
  if (m === 'lp') return (a + white(i - 1, s) + white(i - 2, s) + white(i - 3, s)) / 4;
  return a;
}
/** 鳴り終わるまでの長さ（鳴り始めからの秒）。d は押している秒 */
export function noteTail(inst: Inst | null | undefined, p: number, d: number): number {
  const I = instOf(inst);
  if (I.drum) { const q = drumOf(p); return q ? Math.max(q.s ? q.s[3] * 7 : 0, q.nz ? q.nz[1] * 7 : 0) + (q.clap ? 0.03 : 0) : 0; }
  return d + relOf(inst, I);
}
/** 鳴り始めから何サンプル目か。32 サンプルの区切りを鳴り始めにそろえ、どこから鳴らしても同じ値にする */
const idx = (e: number, sr: number): number => Math.max(0, Math.floor(e * sr + 1e-4));
const relOf = (i: Inst | null | undefined, I: InstDef): number => (i && i.r != null ? Math.max(0.005, i.r) : I.r || 0.1);

/**
 * ノートを 1 つ足す。p 高さ（0〜127）・v 強さ（1〜127）・d 押している秒・on 鳴り始め（秒）。
 * L・R は t0（秒）から始まる n サンプルぶん
 */
export function addNote(inst: Inst | null | undefined, p: number, v: number, d: number, on: number, t0: number, L: Float32Array, R: Float32Array, n: number, sr: number): void {
  const I = instOf(inst), i0 = Math.max(0, Math.ceil((on - t0) * sr - 1e-6)), end = on + noteTail(inst, p, d);
  const i1 = Math.min(n, Math.ceil((end - t0) * sr));
  if (i1 <= i0) return;
  const amp = Math.pow(Math.max(1, Math.min(127, v)) / 127, 1.5) * I.g, e0 = (i: number) => t0 + i / sr - on;
  if (I.drum) { const q = drumOf(p); if (q) drum(q, amp, p, e0, L, R, i0, i1, sr); return; }
  const f = 440 * Math.pow(2, (p + 12 * ((inst && inst.oct) || 0) - 69) / 12), kt = I.kt ? Math.pow(2, -(p - 60) / 24) : 1;
  const at = inst && inst.a != null ? Math.max(0.001, inst.a) : I.a || 0.002, su = I.s || 0, dk = (I.d || 1) * kt, rl = relOf(inst, I);
  const held = (e: number) => (e < at ? e / at : su + (1 - su) * Math.exp(-(e - at) / dk));
  const env = (e: number) => { if (e <= d) return held(Math.max(0, e)); const x = 1 - (e - d) / rl; return x <= 0 ? 0 : held(d) * x * x; };
  const det = Math.pow(2, (I.det || 0) / 1200), vr = I.vib ? I.vib[0] : 0, vd = I.vib ? (Math.pow(2, I.vib[1] / 1200) - 1) / (TWO * vr) : 0;
  const ph = (e: number) => e + (vd ? vd * (1 - Math.cos(TWO * vr * e)) : 0);
  const bri = Math.max(1, Math.min(127, v)) / 127, par = I.par;
  const tb = par ? null : table(I.w as Wave, f), td = par || !I.w2 ? tb : table(I.w2, f), sn = par ? table(SINE, 1) : null;
  const pt = par ? par.filter((q) => q[0] * f < 18000).map((q) => [q[0] * f, q[1] / 1.0, q[2] * kt]) : [];
  for (let i = i0; i < i1; ) {
    const k0 = idx(e0(i), sr), o = k0 % STEP, m = Math.min(STEP - o, i1 - i), ea = e0(i - o), eb = e0(i - o + STEP), ga = env(ea) * amp, gb = env(eb) * amp, dg = (gb - ga) / STEP;
    if (par) {
      for (const q of pt) {
        const a = q[1] * (par.length && q[2] ? 1 : 0), qa = a * Math.exp(-ea / q[2]), qb = a * Math.exp(-eb / q[2]), dq = (qb - qa) / STEP;
        let x = ph(ea) * q[0], y = x / det; x *= det;
        const dx = (ph(eb) * q[0] * det - x) / STEP, dy = ((ph(eb) * q[0]) / det - y) / STEP;
        x += dx * o; y += dy * o;
        for (let j = o; j < o + m; j++) { const g = (ga + dg * j) * (qa + dq * j); L[i - o + j] += look(sn as Float64Array, x) * g; R[i - o + j] += look(sn as Float64Array, y) * g; x += dx; y += dy; }
      }
    } else {
      const ba = td === tb ? 1 : Math.exp(-ea / (I.bt || 1)) * bri, bb = td === tb ? 1 : Math.exp(-eb / (I.bt || 1)) * bri, db = (bb - ba) / STEP;
      let x = ph(ea) * f, y = x / det; x *= det;
      const dx = (ph(eb) * f * det - x) / STEP, dy = ((ph(eb) * f) / det - y) / STEP, wide = det !== 1;
      x += dx * o; y += dy * o;
      for (let j = o; j < o + m; j++) {
        const g = ga + dg * j, b = ba + db * j;
        let s1 = look(td as Float64Array, x); if (b && td !== tb) s1 += (look(tb as Float64Array, x) - s1) * b;
        let s2 = s1; if (wide) { s2 = look(td as Float64Array, y); if (b && td !== tb) s2 += (look(tb as Float64Array, y) - s2) * b; }
        L[i - o + j] += (0.7 * s1 + 0.3 * s2) * g; R[i - o + j] += (0.3 * s1 + 0.7 * s2) * g; x += dx; y += dy;
      }
    }
    if (I.nz && ea < I.nz[1] * 7) {
      const na = I.nz[0] * amp * Math.exp(-ea / I.nz[1]), nb = I.nz[0] * amp * Math.exp(-eb / I.nz[1]);
      const rel = env(ea) > 0 ? 1 : 0;
      for (let j = o; j < o + m; j++) { const s = noise(I.nz[2], k0 - o + j, p * 7919) * (na + ((nb - na) / STEP) * j) * rel; L[i - o + j] += s; R[i - o + j] += s; }
    }
    i += m;
  }
}
function drum(q: Drum, amp: number, p: number, e0: (i: number) => number, L: Float32Array, R: Float32Array, i0: number, i1: number, sr: number): void {
  const s = q.s, nz = q.nz, sn = table(SINE, 1);
  const sw = (e: number) => (s as number[])[1] * e + ((s as number[])[0] - (s as number[])[1]) * (s as number[])[2] * (1 - Math.exp(-e / (s as number[])[2]));
  // 手拍子：短い山を 3 つ重ねてから、余韻
  const ne = (e: number) => { const N = nz as [number, number, string]; if (!q.clap) return N[0] * Math.exp(-e / N[1]); const c = e < 0.022 ? Math.exp(-((e % 0.011) / 0.004)) : Math.exp(-(e - 0.022) / N[1]); return N[0] * c; };
  const st = (e: number) => Math.min(1, e / 0.001);
  for (let i = i0; i < i1; ) {
    const k0 = idx(e0(i), sr), o = k0 % STEP, m = Math.min(STEP - o, i1 - i), ea = Math.max(0, e0(i - o)), eb = e0(i - o + STEP);
    if (s) {
      const ga = s[4] * Math.exp(-ea / s[3]) * st(ea) * amp * 3, gb = s[4] * Math.exp(-eb / s[3]) * st(eb) * amp * 3, dg = (gb - ga) / STEP;
      let x = sw(ea); const dx = (sw(eb) - x) / STEP; x += dx * o;
      for (let j = o; j < o + m; j++) { const y = look(sn, x) * (ga + dg * j); L[i - o + j] += y; R[i - o + j] += y; x += dx; }
    }
    if (nz) {
      const ga = ne(ea) * amp, gb = ne(eb) * amp, dg = (gb - ga) / STEP;
      for (let j = o; j < o + m; j++) { const g = ga + dg * j; L[i - o + j] += noise(nz[2], k0 - o + j, p * 7919) * g; R[i - o + j] += noise(nz[2], k0 - o + j, p * 7919 + 13) * g; }
    }
    i += m;
  }
}
