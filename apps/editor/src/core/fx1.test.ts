import { expect, test } from 'vitest';
import { easyEase, endSpeeds, flipEase, mergeMoved, niceStep, reverseKeys, scaleKeys, setSpeed, type Bz } from './kfEdit';
import { ease, interp, parseBz, type Kf } from './keyframes';
import { cleanItems, putFx, takeFx, takeVals } from './fxPack';
const of = (e?: string): Bz | null => (e === 'hold' ? null : e && e.startsWith('bz:') ? parseBz(e) : [1 / 3, 1 / 3, 2 / 3, 2 / 3]);
test('イージーイーズは、選んだキーフレームの両側だけを変える', () => {
  const kf = { x: [{ t: 0, v: 0 }, { t: 1, v: 10 }, { t: 2, v: 0 }] as Kf[] };
  expect(easyEase(kf, [['x', 1]], 'both', of)).toBe(2);
  expect(kf.x[0].e).toBe('bz:0.333,0.333,0.667,1'); expect(kf.x[1].e).toBe('bz:0.333,0,0.667,0.667'); expect(kf.x[2].e).toBeUndefined();
});
test('時間反転すると、元の動きを逆から見た値になる', () => {
  const src: Kf[] = [{ t: 1, v: 0, e: 'in' }, { t: 2, v: 10, e: 'bz:0.2,0,0.4,1' }, { t: 4, v: 5, e: 'n31' }, { t: 5, v: 8 }], kf = { x: JSON.parse(JSON.stringify(src)) as Kf[] };
  reverseKeys(kf, src.map((k) => ['x', k.t] as [string, number]));
  for (let t = 1; t <= 5; t += 0.13) expect(interp(kf.x, 6 - t)).toBeCloseTo(interp(src, t), 1);
  for (let n = 1; n <= 41; n++) for (const u of [0.2, 0.6]) expect(ease(flipEase(('n' + n) as never), 1 - u)).toBeCloseTo(1 - ease('n' + n, u), 6);
});
test('伸縮と、重なったときの片づけ', () => {
  const kf = { x: [{ t: 0, v: 0 }, { t: 1, v: 1 }, { t: 2, v: 2 }] as Kf[] };
  expect(scaleKeys(kf, [['x', 0], ['x', 1]], 0, 2)).toEqual([['x', 0], ['x', 2]]); expect(kf.x.map((k) => k.v)).toEqual([0, 1]);
  const a = { t: 1, v: 1 }, b = { t: 1, v: 2 }; expect(mergeMoved([a, b], [b])).toEqual([b]);
});
test('速度のハンドルは行き来しても変わらない', () => {
  const q: Bz = [0.3, 0.1, 0.5, 0.8], s = endSpeeds(q, 2, 50), r = setSpeed(setSpeed(q, 1, 0.3, s[0], 2, 50), 2, 0.5, s[1], 2, 50);
  r.forEach((v, i) => expect(v).toBeCloseTo(q[i], 6)); expect(niceStep(100, 5)).toBe(20); expect(niceStep(7, 5)).toBe(2);
});
test('エフェクトを取り出して、別のクリップに重ねて入れる', () => {
  const c = { id: 'a', type: 'title', in: 2, shOp: 50, shX: 3, x: 9, kf: { shX: [{ t: 2.5, v: 1 }], x: [{ t: 2, v: 0 }] } }, before = JSON.stringify(c);
  const it = takeFx(c, 'stShadow', ['shOp', 'shX'], ['x'])!; expect(JSON.stringify(c)).toBe(before);
  expect(it).toEqual({ u: 'stShadow', v: { shOp: 50, shX: 3 }, kf: { shX: [{ t: 0.5, v: 1 }] } });
  const d: any = { in: 1, shOp: 10 }; putFx(d, it, 'stShadow~2', 2); expect(d.shOp).toBe(10); expect(d.fxx['stShadow~2'].shX).toBe(3); expect(d.kf).toEqual({ 'stShadow~2/shX': [{ t: 2, v: 1 }] });
  expect(takeFx(d, 'stShadow~2', [], [])!.kf).toEqual({ shX: [{ t: 1, v: 1 }] });
  expect(takeVals(c, 'motion', ['x', 'y'])).toEqual({ u: 'motion', v: { x: 9 }, kf: { x: [{ t: 0, v: 0 }] } });
  expect(cleanItems([{ u: 'a', v: { id: 1, q: 2 } }, 3, { u: '<b>', v: {} }])).toEqual([{ u: 'a', v: { q: 2 } }]);
});
