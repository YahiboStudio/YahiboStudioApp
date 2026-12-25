import { describe, expect, it } from 'vitest';
import { newPace, pace } from './pace';
const run = (ms: (k: number) => number, n = 120) => { const p = newPace(); let t = 1000, k = 1; const L: number[] = []; for (let i = 0; i < n; i++) { t += ms(k); k = pace(p, t); L.push(k); } return L; };
describe('再生の速さに合わせた 3D の細かさ', () => {
  it('間に合っていれば変えない', () => { expect(run(() => 33).every((k) => k === 1)).toBe(true); });
  it('画素の数で遅いときは下げ、間に合ったところで止める', () => { const L = run((k) => 60 * k * k); expect(L[119]).toBe(0.75); expect(run((k) => 160 * k * k)[119]).toBe(0.5); });
  it('下げても速くならないときは、元に戻してそのままにする', () => { const L = run(() => 80); expect(Math.min(...L)).toBe(0.75); expect(L[119]).toBe(1); });
  it('同じコマの 2 つ目と、間の空いたコマは数えない', () => { const p = newPace(); let t = 0; for (let i = 0; i < 60; i++) { t += 33; pace(p, t); t += 1; expect(pace(p, t)).toBe(1); } t += 3000; expect(pace(p, t)).toBe(1); });
});
