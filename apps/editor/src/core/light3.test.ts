import { describe, expect, it } from 'vitest';
import { AMB_DEF, boxPts, dirBox, hasAt, hasPos, isLight, lightAt, lightKeys, litOf, mapSize, newLight, setLightKind, stepUp } from './light3';
import { isAux, isCam, type V3 } from './scene3';

const o = { id: 'l', tr: 'V3', start: 0, out: 5 }, I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
describe('3D のライト', () => {
  it('調整レイヤーとして作り、カメラとは別のもの・映らないものとして扱う', () => {
    const c = newLight('dir', o);
    expect(c.type).toBe('adj'); expect(c.ccSat).toBe(0);
    expect([isLight(c), isAux(c), isCam(c), hasPos(c), hasAt(c)]).toEqual([true, true, false, true, true]);
    expect(hasPos(newLight('amb', o))).toBe(false); expect(hasAt(newLight('point', o))).toBe(false);
    expect(isLight({ type: 'adj', lgt: 'x' })).toBe(false);
  });
  it('種類ごとに、動かせる項目が決まる', () => {
    expect(lightKeys(newLight('amb', o))).toEqual(['lgI']);
    expect(lightKeys(newLight('spot', o))).toEqual(['cx', 'cy', 'cz', 'tx', 'ty', 'tz', 'lgI', 'lgA', 'lgF', 'lgD', 'lgB']);
    expect(lightKeys({ ...newLight('point', o), lgK: 'q', lgS: 0 })).toEqual(['cx', 'cy', 'cz', 'lgI', 'lgR']);
  });
  it('種類を変えても、位置・色・明るさは残る', () => {
    const c: any = { ...newLight('dir', o), cx: 12, lgC: '#ff0000' };
    setLightKind(c, 'spot');
    expect([c.lgt, c.cx, c.lgC, c.lgI, c.lgA]).toEqual(['spot', 12, '#ff0000', 80, 60]);
    const a: any = newLight('amb', o); setLightKind(a, 'point'); expect([a.cz, a.lgI, a.lgS]).toEqual([-800, AMB_DEF, 1]);
  });
  it('親の動きと、キーフレームが入る', () => {
    const p = { id: 'n', type: 'adj', nul: 1, start: 0, in: 0, out: 5, x: 50 }, c: any = { ...newLight('point', o), par: 'n', kf: { lgI: [{ t: 0, v: 0 }, { t: 4, v: 100 }] } };
    const l = lightAt(c, 2, 16 / 9, (id) => (id === 'n' ? p : null));
    expect(l.pos[0]).toBeCloseTo(960); expect(l.I).toBeGreaterThan(0.2); expect(l.I).toBeLessThan(0.8);
  });
  it('レイヤーは、何も決めていなければ光も影も受ける', () => {
    expect(litOf({}, 0)).toEqual({ lit: true, cast: true, recv: true, gloss: 0 });
    expect(litOf({ lgOn: 0, lgCs: 0, lgRs: 0, lgSp: 50 }, 0)).toEqual({ lit: false, cast: false, recv: false, gloss: 0.5 });
  });
  it('大きくぼかすほど影の絵を粗くし、ぼかしの間隔を保つ', () => {
    expect(mapSize(2000, 0)).toEqual([2048, 1.5]);
    for (const b of [1, 5, 20, 80, 200]) { const [n, r] = mapSize(3000, b); expect(r).toBeLessThanOrEqual(6); if (n < 2048) expect(r).toBeGreaterThan(4.8); if (r > 1.5) expect((r / n) * 3000).toBeCloseTo(b); }
  });
  it('平行光の影の範囲に、影を落とすものが全部入り、少し動かしても細かさが変わらない', () => {
    const L = lightAt(newLight('dir', o), 0, 16 / 9, () => null);
    const at = (x: number) => dirBox(L, boxPts([1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0], 400, 200), boxPts([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 800], 1920, 1080))!;
    const a = at(0), F = [0, 1, 2].map((i) => (a.at[i] - a.pos[i]) / 1000) as V3;
    boxPts(I, 400, 200).forEach((p) => {
      const q = p.map((v, i) => v - a.pos[i]), z = q[0] * F[0] + q[1] * F[1] + q[2] * F[2];
      expect(Math.hypot(...q.map((v, i) => v - F[i] * z))).toBeLessThan(a.h * Math.SQRT2); expect(z).toBeGreaterThan(0); expect(z).toBeLessThan(a.far);
    });
    expect([at(3).h, at(3).size]).toEqual([a.h, a.size]); expect(stepUp(1000)).toBe(1024);
    // ずれは、いつも影の絵の 1 画素の整数倍
    const r = [-F[2], 0, F[0]].map((v) => v / Math.hypot(F[0], F[2])), px = (a.h * 2) / a.size, m = r.reduce((s, v, i) => s + v * (at(3).pos[i] - a.pos[i]), 0) / px;
    expect(Math.abs(m - Math.round(m))).toBeLessThan(1e-6);
    expect(dirBox({ ...L, pos: [0, -500, 0] }, boxPts(I, 10, 10), [])!.pos.every(Number.isFinite)).toBe(true);
  });
});
