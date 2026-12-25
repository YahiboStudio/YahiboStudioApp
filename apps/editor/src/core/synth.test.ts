import { describe, expect, it } from 'vitest';
// @ts-expect-error Node の型は入れていない
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { addNote, INSTS, isDrum, noteTail, type Inst } from './synth';

const SR = 48000;
function play(i: Inst, p: number, v: number, d: number, len: number, cut = 960) {
  const n = Math.round(len * SR), L = new Float32Array(n), R = new Float32Array(n);
  for (let a = 0; a < n; a += cut) { const m = Math.min(cut, n - a); addNote(i, p, v, d, 0.01, a / SR, L.subarray(a, a + m), R.subarray(a, a + m), m, SR); }
  return { L, R };
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length);

describe('内蔵音源', () => {
  it('どの音色も鳴り、大きさがそろい、鳴り終わる', () => {
    for (const k of Object.keys(INSTS)) {
      const i = { k }, p = isDrum(i) ? 38 : 60, { L, R } = play(i, p, 100, 0.5, 0.5), pk = L.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
      expect(pk, k).toBeGreaterThan(0.05); expect(pk, k).toBeLessThan(0.9); expect(rms(R), k).toBeGreaterThan(0.005);
      const e = noteTail(i, p, 0.5), z = play(i, p, 100, 0.5, e + 0.2).L;
      expect(rms(z.subarray(Math.round((e + 0.02) * SR))), k).toBe(0);
    }
  });
  it('区切り方が変わっても同じ音', () => {
    for (const k of Object.keys(INSTS)) {
      const a = play({ k }, 42, 90, 0.2, 0.3, 960).L, b = play({ k }, 42, 90, 0.2, 0.3, 501).L; let d = 0;
      for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i] - b[i]));
      expect(d, k).toBeLessThan(4e-3);
    }
  });
  it('高さが合っている', () => {
    const { L } = play({ k: 'flute' }, 69, 100, 1, 1); let z = 0;
    for (let i = 24000; i < 48000; i++) if (L[i - 1] <= 0 && L[i] > 0) z++;
    expect(Math.abs(z - 220)).toBeLessThanOrEqual(2);
  });
  it('Rust と比べる見本', () => {
    const f = 'src/core/synthRef.json', C: object[] = [];
    for (const k of Object.keys(INSTS)) for (const [p, v, d] of k === 'drums' ? [[36, 110, 0.1], [39, 90, 0.1], [46, 100, 0.1]] : [[48, 100, 0.2], [81, 60, 0.05]]) {
      const inst: Inst = k === 'lead' ? { k, oct: -1, a: 0.05, r: 0.2 } : { k }, { L, R } = play(inst, p, v, d, 0.3), s = [];
      for (let i = 0; i < L.length; i += 960) s.push([+L[i].toFixed(5), +R[i].toFixed(5)]);
      C.push({ inst, p, v, d, s });
    }
    const t = '[\n' + C.map((c) => JSON.stringify(c)).join(',\n') + '\n]\n';
    if (!existsSync(f)) writeFileSync(f, t);
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual(JSON.parse(t));
  });
});
