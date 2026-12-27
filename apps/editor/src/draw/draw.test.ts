import { describe, expect, it } from 'vitest';
import { bounds, bySpeed, curve, evenInk, firstOf, hasInk, newDoc, okDoc, pencilWidth, penWidth, realPressure, smooth, type Stroke } from './stroke';

const pen = (p: number[]): Stroke => ({ t: 'pen', c: '#000000', s: 6, o: 1, p });
describe('絵コンテを描く計算', () => {
  it('筆圧の感度は、やわらかいほど弱い力で太くなる', () => { expect(curve(.3, 1)).toBeGreaterThan(curve(.3, 3)); expect(curve(.3, 5)).toBeLessThan(.3); expect(curve(1, 5)).toBe(1); expect(curve(-1, 3)).toBe(0); });
  it('筆圧の届かないペンを見分ける', () => { expect([0, .5, 1].some(realPressure)).toBe(false); expect(realPressure(.31)).toBe(true); });
  it('速いと細くなる', () => { let a = .7, b = .7; for (let i = 0; i < 20; i++) { a = bySpeed(.1, a); b = bySpeed(4, b); } expect(a).toBeGreaterThan(b); expect(b).toBeGreaterThan(.3); });
  it('太さは筆圧と傾きで変わる', () => { expect(penWidth(10, 1)).toBe(10); expect(penWidth(10, 0)).toBeLessThan(2); expect(pencilWidth(4, .5, 70)).toBeGreaterThan(pencilWidth(4, .5, 0) * 2); });
  it('曲線は両端の点を通り、間を埋める', () => { const q = smooth([0, 0, 255, 0, 1000, 0, 0, 0]); expect(q[0].slice(0, 2)).toEqual([0, 0]); expect(q[0][2]).toBeGreaterThan(.9); expect(q[q.length - 1].map(Math.round)).toEqual([100, 0, 0, 0]); expect(q.length).toBeGreaterThan(30); expect(smooth([50, 60, 255, 0])).toEqual([[5, 6, 1, 0]]); expect(smooth([])).toEqual([]); });
  it('届く点の間隔がばらばらでも、並べ直すと等しい間隔になる', () => { const p: number[] = []; for (let i = 0; i < 40; i++) for (const d of [0, 1, 2, 12]) p.push((i * 20 + d) * 10, Math.round(Math.sin(i / 6) * 500), 128, 0); const q = smooth(p, 1.1), g = q.slice(1, -1).map((z, i) => Math.hypot(z[0] - q[i][0], z[1] - q[i][1])); expect(Math.max(...g)).toBeLessThan(1.2); expect(Math.min(...g)).toBeGreaterThan(.95); });
  it('筆圧が 1 点ごとに揺れても、濃さはならされる', () => { const p: number[] = []; for (let i = 0; i < 80; i++) p.push(i * 60, 0, i % 2 ? 200 : 60, 0); const q = smooth(p, 1.1, 16).slice(60, -60).map((z) => z[2]); expect(Math.max(...q) - Math.min(...q)).toBeLessThan(.03); });
  it('まばらで不ぞろいな点でも、円が角ばらず、小さくもならない', () => { const p: number[] = []; for (let i = 0; i < 30; i++) for (const d of [0, .1, .3, .45]) { const a = (i + d) * .35; p.push(Math.round(60 * Math.cos(a)) * 10, Math.round(60 * Math.sin(a)) * 10, 128, 0); } const q = smooth(p, 1.5).slice(20, -20), r = q.map((z) => Math.hypot(z[0], z[1])); expect(Math.min(...r)).toBeGreaterThan(58); expect(Math.max(...r)).toBeLessThan(61); let k = 0; for (let i = 4; i < q.length - 4; i++) { const a = Math.atan2(q[i][1] - q[i - 4][1], q[i][0] - q[i - 4][0]), b = Math.atan2(q[i + 4][1] - q[i][1], q[i + 4][0] - q[i][0]); k = Math.max(k, Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))); } expect(k).toBeLessThan(.2); });
  it('長い線でも速い', () => { const p: number[] = []; for (let i = 0; i < 4000; i++) p.push(Math.round((640 + 500 * Math.cos(i / 40)) * 10), Math.round((360 + 300 * Math.sin(i / 31)) * 10), 128, 0); const t = performance.now(); smooth(p, 1.5); expect(performance.now() - t).toBeLessThan(400); });
  it('傾きが 1 点おきに抜けても、点々にならない', () => { const p: number[] = []; for (let i = 0; i < 100; i++) p.push(i * 100, 0, 128, i % 4 ? 55 : 0); const q = smooth(p, 1.1, 24).map((z) => z[3]); expect(Math.max(...q) - Math.min(...q)).toBeLessThan(6); });
  it('すぐ近くのなぞり直しは濃くせず、離れてから重ねた線は濃くする', () => {
    const line = (P: number[]) => { const p: number[] = []; for (let i = 0; i < 40; i++) for (const d of P) p.push(Math.round((i + d) * 200), 0, 128, 0); return smooth(p, 1); };
    const ink = (q: number[][]) => { const E = evenInk(q, 1), B = new Array(900).fill(0); q.forEach((z, i) => { B[Math.max(0, Math.round(z[0] / 4))] += E[i]; }); const c = B.slice(15, 180).sort((x, y) => x - y); return c[c.length - 3] / c[c.length >> 1]; };
    for (const P of [[.25, .5, .75, 1], [-.7, .2, .6, 1], [-.5, -.25, 0, .25, .5, .75, 1], [1, .25, .5, .75, 1]]) expect(ink(line(P))).toBeLessThan(1.5);
    const back: number[][] = []; for (let i = 0; i < 200; i++) back.push([i, 0]); for (let i = 200; i > 0; i--) back.push([i, 0]); expect(evenInk(back, 1)[60]).toBe(1);
  });
  it('範囲は太さを含む', () => { expect(bounds([[10, 10, 1, 0]], () => 8)).toEqual([5, 5, 15, 15]); });
  it('すべて消したあとは、線がない', () => { const d = newDoc(); d.L[0].s.push(pen([0, 0, 9, 0])); expect(hasInk(d)).toBe(true); d.L[0].s.push({ t: 'clr' }); expect(hasInk(d)).toBe(false); expect(firstOf(d.L[0].s)).toBe(2); });
  it('壊れたデータは使わない', () => { expect(okDoc(newDoc(1280, 720, 'data:image/jpeg;base64,AA'))).toBeTruthy(); for (const x of [null, {}, { ...newDoc(), w: 1e9 }, { ...newDoc(), bg: 'https://x.test/a.png' }, { ...newDoc(), L: [{ s: [pen([1, 2, 3])] }] }, { ...newDoc(), L: [{ s: [pen([1, 2, NaN, 0])] }] }]) expect(okDoc(x)).toBeNull(); });
});
