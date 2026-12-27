// 絵コンテを描く部品：線のデータと、線を描く計算（画面には触らない）
/** 1 点は 4 つの数：x・y（0.1 px 単位）、筆圧（0〜255）、傾き（0〜90 度） */
export interface Stroke { t: 'pen' | 'pencil' | 'era' | 'clr'; c?: string; s?: number; o?: number; p?: number[] }
export interface Doc { v: 1; w: number; h: number; bg?: string; L: { id: string; n: string; s: Stroke[] }[] }

export const newDoc = (w = 1280, h = 720, bg = ''): Doc => ({ v: 1, w, h, ...(bg ? { bg } : {}), L: [{ id: 'a', n: '線', s: [] }] });
/** ファイルやほかの端末から来たデータを確かめる。描けない形のものは null */
export function okDoc(d: any): Doc | null {
  if (!d || d.v !== 1 || !(d.w > 0 && d.w <= 8000) || !(d.h > 0 && d.h <= 8000) || !Array.isArray(d.L) || !d.L.length) return null;
  if (d.bg !== undefined && !/^data:image\/(png|jpeg|webp);base64,/.test(String(d.bg))) return null;
  for (const l of d.L) { if (!l || !Array.isArray(l.s)) return null; for (const s of l.s) { if (!s || (s.t !== 'clr' && (!Array.isArray(s.p) || s.p.length % 4 || !s.p.every(Number.isFinite)))) return null; } }
  return d as Doc;
}
/** 筆圧の感度（1 やわらかい … 3 標準 … 5 かたい）を筆圧に当てる */
export const curve = (p: number, k: number) => Math.pow(Math.min(1, Math.max(0, p)), [0.45, 0.7, 1, 1.5, 2.2][Math.min(5, Math.max(1, Math.round(k))) - 1]);
/** 筆圧の届かない入力（マウス・指・一部のペンタブ）：ゆっくりは太く、速いと細く。v は px/ms */
export const bySpeed = (v: number, prev: number) => prev + (0.85 - Math.min(0.5, v * 0.16) - prev) * 0.25;
/** ペンの筆圧が本物かどうか：0・0.5・1 しか来ないものは、筆圧の届かないペン */
export const realPressure = (p: number) => p > 0 && p !== 0.5 && p !== 1;
export const penWidth = (size: number, pr: number) => Math.max(0.4, size * (0.12 + 0.88 * pr));
export const pencilWidth = (size: number, pr: number, tilt: number) => Math.max(0.6, size * (0.55 + 0.45 * pr) * (1 + Math.max(0, tilt - 30) / 60 * 3));

/** 点の間をなめらかな曲線で埋める。返すのは [x, y, 筆圧 0〜1, 傾き] */
export function smooth(p: number[], step = 2.5): number[][] {
  const n = p.length / 4, at = (i: number) => { const k = Math.min(n - 1, Math.max(0, i)) * 4; return [p[k] / 10, p[k + 1] / 10, p[k + 2] / 255, p[k + 3]]; };
  if (!n) return [];
  const out = [at(0)];
  for (let i = 0; i < n - 1; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), m = Math.min(64, Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step)));
    for (let k = 1; k <= m; k++) {
      const t = k / m, f = (j: number) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      out.push([f(0), f(1), b[2] + (c[2] - b[2]) * t, b[3] + (c[3] - b[3]) * t]);
    }
  }
  return out;
}
/** 線の太さを含めた範囲 [左, 上, 右, 下] */
export function bounds(q: number[][], w: (a: number[]) => number): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const z of q) { const r = w(z) / 2 + 1; a = Math.min(a, z[0] - r); b = Math.min(b, z[1] - r); c = Math.max(c, z[0] + r); d = Math.max(d, z[1] + r); }
  return [a, b, c, d];
}
/** 今見えている線の始まり（最後の「すべて消す」の次） */
export const firstOf = (s: Stroke[], n = s.length) => { for (let i = n - 1; i >= 0; i--) if (s[i].t === 'clr') return i + 1; return 0; };
export const hasInk = (d: Doc) => d.L.some((l) => l.s.slice(firstOf(l.s)).some((s) => s.t !== 'era'));
