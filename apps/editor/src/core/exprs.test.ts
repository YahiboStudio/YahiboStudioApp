import { describe, expect, it } from 'vitest';
import { EXPRS, exprFor, fitExpr, putExpr, takeExpr } from './exprs';
const VRM = ['happy', 'angry', 'sad', 'relaxed', 'surprised', 'aa', 'oh', 'blink', 'blinkLeft'], MMD = ['まばたき', '笑い', 'ウィンク', 'びっくり', 'じと目', '怒り', '困る', 'にこり', 'あ', 'お'];
describe('表情の見本', () => {
  it('モデルにある名前へ当てはめる', () => { expect(exprFor('smile', VRM)).toEqual({ happy: 100 }); expect(exprFor('smile', MMD)).toEqual({ 笑い: 100, にこり: 60 }); expect(exprFor('laugh', VRM)).toEqual({ happy: 100, aa: 70 }); expect(exprFor('stare', VRM)).toBe(null); expect(exprFor('none', [])).toEqual({}); expect(EXPRS.every((x) => new Set(EXPRS.map((y) => y.k)).size === EXPRS.length && !!x.n)).toBe(true); });
  it('保存した表情を、別のモデルに合わせる', () => { expect(fitExpr({ 笑い: 80, はぅ: 50 }, VRM)).toEqual({ happy: 80 }); expect(fitExpr({ happy: 100, aa: 30 }, MMD)).toEqual({ 笑い: 100, あ: 30 }); });
  it('組み合わせた表情は、中身に分けて保存する', () => { expect(takeExpr({ start: 0, in: 0, out: 5, 've%2aq': 50, vehappy: 10 }, { mn_q: { mnW: { happy: 100, aa: 40 } } }, VRM, ['*q'], 0)).toEqual({ happy: 60, aa: 20 }); });
  it('キーフレームがなければ値に、あれば今の時刻に置く', () => {
    const c: any = { start: 0, in: 0, out: 5, vesad: 50 }; putExpr(c, VRM, { happy: 100 }, 1); expect(c.vehappy).toBe(100); expect(c.vesad).toBeUndefined();
    const d: any = { start: 0, in: 0, out: 5, kf: { vehappy: [{ t: 0, v: 0 }, { t: 4, v: 0 }] } }; putExpr(d, VRM, { happy: 100, aa: 40 }, 2); expect(d.kf.vehappy.map((q: any) => [q.t, q.v])).toEqual([[0, 0], [2, 100], [4, 0]]); expect(d.kf.veaa.map((q: any) => [q.t, q.v])).toEqual([[0, 0], [2, 40], [4, 0]]); expect(d.kf.vesad).toBeUndefined();
  });
});
