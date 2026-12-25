// MIDI のデータ（docs/plugin-plan.md の「MIDI」M1）
//
// - MIDI トラックは、音声トラック（kind 'a'）に音色 inst を付けたもの。種類を増やすと、前のバージョンで開けなくなるため
// - MIDI クリップは type 'media' で、素材 m の代わりにノートの並び nt を持つ。時間は in・out と同じ目盛りの秒
//   （動かす・端を縮める・分割・コピーが、音声クリップと同じ計算で済む）
// - テンポと拍子は Project.mt（なければ 120・4/4）。テンポを変えたら、MIDI クリップの位置と長さを拍に合わせて伸び縮みさせる
import type { Clip, Project, Track } from './model';
import type { Inst } from './synth';

/** ノート：高さ（0〜127。60 が中央のド）・始まり（秒）・長さ（秒）・強さ（1〜127） */
export interface Note { p: number; t: number; d: number; v: number }
/** テンポ（1 分の拍の数）と拍子（n / d） */
export interface Meter { bpm: number; n: number; d: number }
export const METER: Meter = { bpm: 120, n: 4, d: 4 };
export const meterOf = (p: Pick<Project, 'mt'>): Meter => ({ ...METER, ...(p.mt || {}) });
/** 1 拍（拍子の分母の音符）の秒。テンポは 4 分音符の数 */
export const beatSec = (m: Meter): number => (60 / m.bpm) * (4 / m.d);
export const barSec = (m: Meter): number => beatSec(m) * m.n;
export const isMidiClip = (c?: Clip | null): boolean => !!(c && c.nt);
export const isMidiTrack = (t?: Track | null): boolean => !!(t && t.inst);

const r5 = (x: number): number => Math.round(x * 1e5) / 1e5;
export const cleanNote = (n: Note): Note => ({ p: Math.max(0, Math.min(127, Math.round(n.p))), t: r5(n.t), d: r5(Math.max(0.005, n.d)), v: Math.max(1, Math.min(127, Math.round(n.v))) });
export const sortNotes = (L: Note[]): Note[] => L.sort((a, b) => a.t - b.t || a.p - b.p);

/** 鳴らすノート：クリップの範囲だけを、クリップの頭からの秒で。端にかかるものは、範囲に入るところから鳴らす */
export function playNotes(c: Pick<Clip, 'in' | 'out' | 'nt'>): Note[] {
  const o: Note[] = [];
  for (const n of c.nt || []) {
    const a = Math.max(n.t, c.in), b = Math.min(n.t + n.d, c.out);
    if (b - a > 1e-4) o.push({ p: n.p, t: a - c.in, d: b - a, v: n.v });
  }
  return sortNotes(o);
}

/* ---------- 小節・拍 ---------- */
/** t 秒 →「小節.拍.百分の一」（1 から） */
export function barText(t: number, m: Meter): string {
  const b = Math.max(0, t) / beatSec(m) + 1e-6, bar = Math.floor(b / m.n), be = Math.floor(b - bar * m.n);
  return bar + 1 + '.' + (be + 1) + '.' + String(Math.floor((b - Math.floor(b)) * 100)).padStart(2, '0');
}
/** 「小節」「小節.拍」「小節.拍.百分の一」 → 秒 */
export function parseBar(s: string, m: Meter): number | null {
  const x = /^(\d+)(?:[.:](\d+))?(?:[.:](\d{1,2}))?$/.exec(String(s || '').trim());
  if (!x || +x[1] < 1) return null;
  return ((+x[1] - 1) * m.n + (x[2] ? Math.max(0, +x[2] - 1) : 0) + (x[3] ? +x[3].padEnd(2, '0') / 100 : 0)) * beatSec(m);
}
/** 目盛り：major（ラベルを出す間隔）と minor の秒。1 小節が狭ければ、2・4・8…小節ごと */
export function barSteps(m: Meter, pps: number, minPx = 70): { major: number; minor: number } {
  const bar = barSec(m), be = beatSec(m);
  if (be * pps >= minPx) { let k = 1; while (k < 8 && (be / (k * 2)) * pps >= 12) k *= 2; return { major: be, minor: be / k }; }
  if (bar * pps >= minPx) return { major: bar, minor: be * pps >= 6 ? be : bar };
  let k = 2; while (bar * k * pps < minPx && k < 4096) k *= 2;
  return { major: bar * k, minor: bar * (k / 2) };
}
/** ノートをそろえる間隔：名前と、4 分音符の何倍か */
export const GRIDS: [string, string, number][] = [
  ['1', '全音符', 4], ['2', '2 分音符', 2], ['4', '4 分音符', 1], ['8', '8 分音符', 0.5], ['8t', '3 連 8 分音符', 1 / 3],
  ['16', '16 分音符', 0.25], ['16t', '3 連 16 分音符', 1 / 6], ['32', '32 分音符', 0.125],
];
export const gridSec = (k: string, m: Meter): number => ((GRIDS.find((g) => g[0] === k) || GRIDS[5])[2] * 60) / m.bpm;

/** テンポを変える：MIDI クリップの位置・長さ・ノートを、拍に合わせて伸び縮みさせる */
export function setTempo(p: Project, mt: Meter): void {
  const k = meterOf(p).bpm / mt.bpm;
  p.mt = mt;
  if (Math.abs(k - 1) < 1e-9) return;
  const s = (x: number) => r5(x * k), S = (x?: number) => (x == null ? x : s(x));
  for (const c of p.clips) {
    if (!c.nt) continue;
    c.start = s(c.start); c.in = s(c.in); c.out = s(c.out);
    c.nt = c.nt.map((n) => ({ ...n, t: s(n.t), d: s(n.d) }));
    if (c.fin != null) c.fin = S(c.fin);
    if (c.fout != null) c.fout = S(c.fout);
    if (c.env) c.env = c.env.map((e) => ({ ...e, t: s(e.t) }));
    if (c.sil) c.sil = c.sil.map((r) => [s(r[0]), s(r[1])] as [number, number]);
  }
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** 音の名前（60 が C4） */
export const noteName = (p: number): string => NAMES[((p % 12) + 12) % 12] + (Math.floor(p / 12) - 1);
export const isBlack = (p: number): boolean => [1, 3, 6, 8, 10].indexOf(((p % 12) + 12) % 12) >= 0;

/* ---------- .mid ---------- */
export interface MidTrack { name: string; inst: Inst; notes: Note[] }
export interface MidFile { meter: Meter; tracks: MidTrack[]; tempos: number }
/** GM の音色の番号 → 内蔵音源 */
export function gmInst(g: number): string {
  if (g < 4) return 'piano'; if (g < 8) return 'epiano'; if (g < 12) return 'bell'; if (g < 14) return 'mallet'; if (g < 16) return 'bell';
  if (g < 24) return 'organ'; if (g < 32) return 'guitar'; if (g < 38) return 'bass'; if (g < 40) return 'sbass'; if (g === 45 || g === 46) return 'guitar'; if (g === 47) return 'mallet'; if (g < 56) return 'strings';
  if (g < 68) return 'brass'; if (g < 80) return 'flute'; if (g < 88) return 'lead'; if (g < 104) return 'pad'; if (g < 108) return 'guitar'; if (g < 112) return 'strings'; if (g < 120) return 'mallet';
  return 'pad';
}
const text = (b: Uint8Array): string => {
  for (const e of ['utf-8', 'shift_jis']) { try { return new TextDecoder(e, { fatal: true }).decode(b).replace(/\0/g, '').trim(); } catch { /* 次の文字コード */ } }
  return '';
};
/** .mid を読む。時間は、ファイルの中のテンポの変化どおりの秒。読めなければ Error */
export function parseMid(buf: ArrayBuffer): MidFile {
  const b = new Uint8Array(buf), dv = new DataView(buf), tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  let o = 0;
  if (b.length > 20 && tag(0) === 'RIFF') { while (o < b.length - 4 && tag(o) !== 'MThd') o++; }
  if (b.length < o + 14 || tag(o) !== 'MThd') throw new Error('MIDI ファイルではありません');
  const div = dv.getUint16(o + 12), smpte = div & 0x8000, tick = smpte ? 1 / ((256 - (div >> 8)) * (div & 255)) : 0, ppq = smpte ? 480 : div || 480;
  o += 8 + dv.getUint32(o + 4);
  interface Ev { p: number; v: number; a: number; b: number }
  const trs: { name: string; ch: Map<number, { ev: Ev[]; pg: number | null }> }[] = [], tempo: [number, number][] = [];
  let sig: [number, number] | null = null;
  while (o + 8 <= b.length) {
    const len = dv.getUint32(o + 4), end = Math.min(b.length, o + 8 + len), ok = tag(o) === 'MTrk';
    let i = o + 8, t = 0, st = 0; o = end;
    if (!ok) continue;
    const T = { name: '', ch: new Map<number, { ev: Ev[]; pg: number | null }>() }, on = new Map<number, Ev[]>(), sus = new Map<number, boolean>(), held = new Map<number, Ev[]>();
    const vl = () => { let v = 0, k = 0, x; do { x = b[i++]; v = v * 128 + (x & 127); } while (x & 128 && ++k < 4 && i < end); return v; };
    const C = (c: number) => { let x = T.ch.get(c); if (!x) T.ch.set(c, (x = { ev: [], pg: null })); return x; };
    const off = (c: number, p: number) => { const L = on.get(c * 128 + p), e = L && L.shift(); if (!e) return; if (sus.get(c)) { const h = held.get(c) || []; h.push(e); held.set(c, h); } else e.b = t; };
    while (i < end) {
      t += vl(); let s = b[i];
      if (s & 128) { i++; if (s < 0xf0) st = s; } else s = st;
      if (s === 0xff) {
        const k = b[i++], n = vl(), d = b.subarray(i, i + n); i += n;
        if (k === 0x51 && n === 3) tempo.push([t, (d[0] << 16) | (d[1] << 8) | d[2]]);
        else if (k === 0x58 && n >= 2 && !sig) sig = [d[0] || 4, 1 << d[1]];
        else if (k === 3 && !T.name) T.name = text(d);
        else if (k === 0x2f) break;
        continue;
      }
      if (s === 0xf0 || s === 0xf7) { i += vl(); continue; }
      if (s < 0x80) break;
      const c = s & 15, h = s >> 4, d1 = b[i++], d2 = h === 12 || h === 13 ? 0 : b[i++];
      if (h === 9 && d2 > 0) { const e = { p: d1 & 127, v: d2 & 127, a: t, b: -1 }, k = c * 128 + e.p, L = on.get(k) || []; C(c).ev.push(e); L.push(e); on.set(k, L); }
      else if (h === 8 || h === 9) off(c, d1 & 127);
      else if (h === 12) { const x = C(c); if (x.pg == null) x.pg = d1 & 127; }
      else if (h === 11 && d1 === 64) { const dn = d2 >= 64; sus.set(c, dn); if (!dn) { (held.get(c) || []).forEach((e) => { e.b = t; }); held.delete(c); } }
    }
    T.ch.forEach((x) => x.ev.forEach((e) => { if (e.b < 0) e.b = t; }));
    trs.push(T);
  }
  tempo.sort((x, y) => x[0] - y[0]);
  if (!tempo.length || tempo[0][0] > 0) tempo.unshift([0, 500000]);
  const at: number[] = [0];
  for (let k = 1; k < tempo.length; k++) at[k] = at[k - 1] + ((tempo[k][0] - tempo[k - 1][0]) / ppq) * (tempo[k - 1][1] / 1e6);
  const sec = (t: number) => { if (smpte) return t * tick; let lo = 0, hi = tempo.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tempo[m][0] <= t) lo = m; else hi = m - 1; } return at[lo] + ((t - tempo[lo][0]) / ppq) * (tempo[lo][1] / 1e6); };
  const out: MidTrack[] = [], pgs = new Map<number, number>();
  trs.forEach((T) => T.ch.forEach((x, c) => { if (x.pg != null && !pgs.has(c)) pgs.set(c, x.pg); }));
  for (const T of trs) for (const [c, x] of [...T.ch].sort((p, q) => p[0] - q[0])) {
    if (!x.ev.length) continue;
    const g = x.pg != null ? x.pg : pgs.get(c), k = c === 9 ? 'drums' : gmInst(g || 0);
    out.push({ name: T.name, inst: { k }, notes: sortNotes(x.ev.map((e) => cleanNote({ p: e.p, v: e.v, t: sec(e.a), d: sec(e.b) - sec(e.a) }))) });
  }
  if (!out.length) throw new Error('MIDI ファイルに音符がありません');
  const us = tempo[0][1], bpm = Math.max(20, Math.min(400, Math.round((6e7 / us) * 100) / 100));
  return { meter: { bpm, n: sig ? Math.min(32, sig[0]) : 4, d: sig && [1, 2, 4, 8, 16].indexOf(sig[1]) >= 0 ? sig[1] : 4 }, tracks: out, tempos: new Set(tempo.map((x) => x[1])).size };
}
/** ノートを .mid にする（トラックごと。時間は 1 つのテンポで拍に直す） */
export function writeMid(meter: Meter, tracks: { name: string; drum: boolean; notes: Note[] }[]): Uint8Array {
  const ppq = 480, tk = (s: number) => Math.max(0, Math.round((s * meter.bpm * ppq) / 60)), en = new TextEncoder();
  const vl = (v: number) => { const o = [v & 127]; while ((v >>= 7)) o.unshift((v & 127) | 128); return o; };
  const chunk = (id: string, d: number[]) => [...en.encode(id), (d.length >>> 24) & 255, (d.length >> 16) & 255, (d.length >> 8) & 255, d.length & 255, ...d];
  const us = Math.round(6e7 / meter.bpm), parts: number[][] = [chunk('MThd', [0, 1, 0, tracks.length + 1, ppq >> 8, ppq & 255]),
    chunk('MTrk', [0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, meter.n, Math.round(Math.log2(meter.d)), 24, 8, 0, 0xff, 0x2f, 0])];
  let ch = 0;
  for (const T of tracks) {
    const c = T.drum ? 9 : ch % 16; if (!T.drum) { ch++; if (ch % 16 === 9) ch++; }
    const nm = en.encode(T.name), d: number[] = [0, 0xff, 3, ...vl(nm.length), ...nm], ev: [number, number, number, number][] = [];
    for (const n of T.notes) { const a = tk(n.t); ev.push([a, 0x90 | c, n.p, n.v], [Math.max(a + 1, tk(n.t + n.d)), 0x80 | c, n.p, 0]); }
    ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let last = 0; for (const e of ev) { d.push(...vl(e[0] - last), e[1], e[2], e[3]); last = e[0]; }
    d.push(0, 0xff, 0x2f, 0); parts.push(chunk('MTrk', d));
  }
  return new Uint8Array(parts.flat());
}
