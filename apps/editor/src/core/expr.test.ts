import { describe, expect, it } from 'vitest';
import { compile, reref, type ExprEnv } from './expr';
import { applyS, invS, loops2, mulS, vecS, type Sim } from './link2';
const env = (o: Partial<ExprEnv> = {}): ExprEnv => ({ T: 2, raw: (t) => (t <= 0 ? 0 : t >= 1 ? 10 : t * 10), keys: () => [0, 1], in: 0, out: 5, fps: 30, width: 1920, height: 1080, seed: 3, ref: (c, k, t) => { if (c === 'none') throw new Error('x'); return (c ? 100 : 1) + t + k.length; }, audio: () => 0.5, ...o });
const ev = (s: string, o?: Partial<ExprEnv>) => compile(s).run(env(o));
describe('式', () => {
  it('計算の順序・条件・変数', () => {
    expect(ev('1+2*3-4/2')).toBe(5); expect(ev('-2**2')).toBe(-4); expect(ev('2**3**2')).toBe(512); expect(ev('(1+2)*3 % 4')).toBe(1);
    expect(ev('time > 1 ? 5 : 6')).toBe(5); expect(ev('time>1 && time<3')).toBe(1); expect(ev('!0 + 1')).toBe(2);
    expect(ev('let a = 3; var b = a*2;\na + b')).toBe(9); expect(ev('if (time < 1) { 1 } else if (time < 3) { 20 } else 3')).toBe(20); expect(ev('let a = 1; if (time > 1) a = 7; a')).toBe(7); expect(ev('// メモ\n値 = 1'.replace('値 = 1', 'let 値 = 4; 値'))).toBe(4);
  });
  it('関数・時刻・値', () => {
    expect(ev('Math.round(Math.PI*100)')).toBe(314); expect(ev('clamp(20, 0, 10)')).toBe(10); expect(ev('linear(time, 0, 4, 0, 100)')).toBe(50); expect(ev('ease(0.5, 0, 10)')).toBe(5);
    expect(ev('value')).toBe(10); expect(ev('frame')).toBe(60); expect(ev('valueAtTime(0.5)')).toBe(5); expect(ev('audio()*100')).toBe(50); expect(ev('round(1.256, 2)')).toBe(1.26);
    expect(ev('posterizeTime(2); time', { T: 1.9 })).toBe(1.5); expect(ev('key(2)')).toBe(1);
  });
  it('ループ', () => {
    expect(ev('loopOut()', { T: 1.25 })).toBeCloseTo(2.5); expect(ev('loopOut("pingpong")', { T: 1.25 })).toBeCloseTo(7.5); expect(ev('loopOut("offset")', { T: 2.5 })).toBeCloseTo(25); expect(ev('loopOut("continue")', { T: 3 })).toBeCloseTo(30);
    expect(ev('loopIn()', { T: -0.25 })).toBeCloseTo(7.5); expect(ev('loopIn("pingpong")', { T: -0.25 })).toBeCloseTo(2.5); expect(ev('loopOut()', { T: 0.5 })).toBe(5);
  });
  it('揺れ：範囲の中で、同じ時刻なら同じ値', () => {
    const v = Array.from({ length: 200 }, (_, i) => ev('wiggle(3, 20)', { T: 1 + i / 30 })); v.forEach((x) => { expect(x).toBeGreaterThanOrEqual(-10); expect(x).toBeLessThanOrEqual(30); });
    expect(Math.max(...v) - Math.min(...v)).toBeGreaterThan(15); expect(ev('wiggle(3, 20)', { T: 1.3 })).toBe(ev('wiggle(3, 20)', { T: 1.3 })); expect(ev('wiggle(3,20)', { seed: 9 })).not.toBe(ev('wiggle(3,20)'));
    expect(ev('seedRandom(5, true); random(10)', { T: 1 })).toBe(ev('seedRandom(5, true); random(10)', { T: 4 })); expect(ev('random()')).not.toBe(ev('random()', { T: 3 }));
  });
  it('ほかの値の参照', () => {
    expect(ev('clip("c1").x * 2')).toBe(206); expect(ev('clip("c1").x.at(time - 1)')).toBe(102); expect(ev('thisLayer["zsr/a"]')).toBe(8); expect(compile('clip("a").x+clip("b").y+clip("a").z').refs).toEqual(['a', 'b']);
    expect(reref('clip("a").x + clip( \'b\' ).y', { a: 'q' })).toBe('clip("q").x + clip( \'b\' ).y'); expect(compile('value+1').value).toBe(true); expect(compile('time').value).toBe(false);
  });
  it('危険な命令・誤りは読み取らない', () => {
    ['', 'fetch("x")', 'window', 'constructor', 'toString()', 'Math.constructor("a")()', 'thisLayer.constructor("x")', 'while(1){}', 'function f(){}', 'a=1', '1 +', '(1', '"abc', '1 2', 'x => x', 'time = 3', '`a`', '(('.repeat(200), '__proto__', 'let __proto__x', 'clip(time).x'].forEach((s) => expect(() => ev(s), s).toThrow());
    expect(() => ev('1/0')).toThrow(/数値/); expect(() => ev('clip("a")')).toThrow(/項目/); expect(() => ev('"a"+1')).toThrow(); expect(() => ev('hasOwnProperty(1)')).toThrow(/関数/);
  });
});
describe('2D の親子', () => {
  it('合成と逆', () => {
    const a: Sim = [10, 5, 2, 30], b: Sim = [-3, 8, 0.5, -70], q = mulS(a, mulS(b, [4, 5, 1, 0])), p = applyS(a, ...applyS(b, 4, 5)); expect(q[0]).toBeCloseTo(p[0]); expect(q[1]).toBeCloseTo(p[1]);
    mulS(a, invS(a)!).forEach((v, i) => expect(v).toBeCloseTo([0, 0, 1, 0][i])); expect(invS([0, 0, 0, 0])).toBe(null); const v = vecS([9, 9, 2, 90], 0, 4); expect(v[0]).toBeCloseTo(2); expect(v[1]).toBeCloseTo(0);
  });
  it('輪になる親子は付けられない', () => { const M: any = { a: { id: 'a', pa: 'b' }, b: { id: 'b' }, c: { id: 'c' } }; expect(loops2('a', 'b', (i) => M[i])).toBe(true); expect(loops2('c', 'b', (i) => M[i])).toBe(false); });
});
