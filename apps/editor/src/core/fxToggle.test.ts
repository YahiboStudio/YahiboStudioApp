import { describe, expect, it } from 'vitest';
import { fxDisable, fxDrop, fxEnable, fxShown, offKeys } from './fxToggle';

describe('エフェクトの有効・無効', () => {
  const mk = () => ({ id: 'a', type: 'title', glS: 60, glR: 20, x: 5, kf: { glS: [{ t: 0, v: 1 }], x: [{ t: 0, v: 5 }] }, fxx: { 'glow~2': { glS: 9 } } }) as any;
  it('無効にすると値とキーフレームがなくなり、有効にすると元どおり', () => {
    const c = mk();
    fxDisable(c, 'glow', ['glS', 'glR']);
    expect(c.glS).toBeUndefined();
    expect(c.kf).toEqual({ x: [{ t: 0, v: 5 }] });
    expect(offKeys(c)).toEqual(['glow']);
    expect(fxShown(c, 'glow').glS).toBe(60);
    expect(c.glS).toBeUndefined();
    fxEnable(c, 'glow');
    expect(c).toEqual(mk());
  });
  it('重ねた 2 つ目も同じ', () => {
    const c = mk();
    c.kf['glow~2/glS'] = [{ t: 0, v: 9 }];
    const before = JSON.parse(JSON.stringify(c));
    fxDisable(c, 'glow~2', []);
    expect(c.fxx).toBeUndefined();
    expect(c.kf['glow~2/glS']).toBeUndefined();
    fxEnable(c, 'glow~2');
    expect(c).toEqual(before);
  });
  it('調整レイヤーの色補正は、何も変えない値になる', () => {
    const c = { type: 'adj', ccExp: 0.3 } as any;
    fxDisable(c, 'color', ['ccExp', 'ccSat']);
    expect(c.ccSat).toBe(0);
    fxEnable(c, 'color');
    expect(c).toEqual({ type: 'adj', ccExp: 0.3 });
  });
  it('無効のまま削除できる', () => {
    const c = mk();
    fxDisable(c, 'glow', ['glS', 'glR']);
    fxDrop(c, 'glow');
    expect(c.fxOff).toBeUndefined();
  });
});
