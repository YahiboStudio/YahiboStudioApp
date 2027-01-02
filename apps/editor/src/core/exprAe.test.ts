import { describe, expect, it } from 'vitest';
import { compile, type ExprEnv } from './expr';
/* After Effects でよく使う式が、そのまま動くか */
const K = [0, 1], L1 = (t: number) => Math.max(0, Math.min(1, t));
const env = (o: Partial<ExprEnv> = {}): ExprEnv => ({ T: 2, raw: (t) => [L1(t) * 100, 50], keys: () => K, in: 0, out: 5, fps: 30, width: 1920, height: 1080, seed: 3, ref: () => 0, audio: () => 0, ...o });
const ev = (s: string, o?: Partial<ExprEnv>) => compile(s).val(env(o)), one = { raw: (t: number) => L1(t) * 100 };
describe('AE の式', () => {
  it('ベクトルの計算', () => {
    expect(ev('value + [10, 20]')).toEqual([110, 70]); expect(ev('value * 2')).toEqual([200, 100]); expect(ev('value / 2 - [1, 1]')).toEqual([49, 24]); expect(ev('-value')).toEqual([-100, -50]); expect(ev('value + 10')).toEqual([110, 50]); expect(ev('value + 10', { all: true })).toEqual([110, 60]); expect(ev('10 - value', { all: true })).toEqual([-90, -40]); expect(ev('[value[0], value[1] + 5]')).toEqual([100, 55]);
    expect(ev('add(value, [1, 2])')).toEqual([101, 52]); expect(ev('length([0, 0], [3, 4])')).toBe(5); expect(ev('normalize([3, 4])')).toEqual([0.6, 0.8]); expect(ev('dot([1,2,3],[4,5,6])')).toBe(32); expect(ev('cross([1,0,0],[0,1,0])')).toEqual([0, 0, 1]);
    expect(ev('linear(time, 0, 4, [0, 0], [100, 50])')).toEqual([50, 25]); expect(ev('clamp([5, -5], 0, 3)')).toEqual([3, 0]); expect(ev('x = value[0]; y = value[1]; [x, y]')).toEqual([100, 50]);
  });
  it('慣性で弾む', () => {
    const s = `amp = .1; freq = 2.0; decay = 2.0;
n = 0;
if (numKeys > 0){
n = nearestKey(time).index;
if (key(n).time > time){ n--; }}
if (n == 0){ t = 0; }else{ t = time - key(n).time; }
if (n > 0 && t < 1){
v = velocityAtTime(key(n).time - thisComp.frameDuration/10);
value + v*amp*Math.sin(freq*t*2*Math.PI)/Math.exp(decay*t);
}else{value}`, g = { global: (n: string) => (n === 'thisComp' ? undefined : undefined) };
    const r = s.replace('thisComp.frameDuration', '(1/30)'); const a = ev(r, { ...g, T: 1.1 }); expect(a[0]).not.toBe(100); expect(a[1]).toBe(50); expect(ev(r, { ...g, T: 3 })).toEqual([100, 50]);
  });
  it('キーフレームの後の繰り返し（配列）', () => { expect(ev('loopOut("cycle")', { T: 1.25 })[0]).toBeCloseTo(25); expect(ev('loopOut("offset")', { T: 1.25 })[0]).toBeCloseTo(125); expect(ev('loopOutDuration("pingpong", 0.5)', { T: 1.25 })[0]).toBeCloseTo(75); expect(ev('thisProperty.loopOut()', { T: 1.25 })[0]).toBeCloseTo(25); });
  it('文字', () => {
    const t = { raw: () => 'こんにちは', ...{} };
    expect(ev('value.substr(0, Math.floor(time))', t)).toBe('こん'); expect(ev('"残り " + Math.round(3.6) + " 秒"')).toBe('残り 4 秒'); expect(ev('`${time.toFixed(2)} 秒 ${[1,2].map(v => v * 2).join("/")}`')).toBe('2.00 秒 2/4');
    expect(ev('function addCommas(x){ return x.toString().replace(/\\B(?=(\\d{3})+(?!\\d))/g, ","); } addCommas(1234567)')).toBe('1,234,567'); expect(ev('"a b c".split(" ").reverse().join("")')).toBe('cba'); expect(ev('timeToTimecode(61.5)')).toBe('00:01:01:15'); expect(ev('Number("12") + 1')).toBe(13);
  });
  it('文法', () => {
    expect(ev('let s = 0; for (let i = 1; i <= 10; i++) { if (i == 5) continue; s += i; } s')).toBe(50); expect(ev('let n = 0; while (true) { n++; if (n > 6) break; } n')).toBe(7); expect(ev('const f = (a, b = 2) => a * b; f(4)')).toBe(8); expect(ev('const [a, , b] = [1, 2, 3]; a + b')).toBe(4); expect(ev('let o = {a: 1, b: {c: 5}}; o.b.c += 2; o.b.c + o["a"]')).toBe(8);
    expect(ev('switch (Math.floor(time)) { case 1: 10; break; case 2: 20; break; default: 30; }')).toBe(20); expect(ev('function fact(n) { return n <= 1 ? 1 : n * fact(n - 1); } fact(5)')).toBe(120); expect(ev('let t = 0; for (const v of [1, 2, 3]) t += v; t')).toBe(6); expect(ev('try { nothing.x } catch (e) { 5 }')).toBe(5); expect(ev('[3, 1, 2].sort((a, b) => a - b)[0]')).toBe(1);
    expect(ev('if (time > 1) 5; else 6;')).toBe(5); expect(ev('var a = 1, b = 2; a += b; a')).toBe(3); expect(ev('typeof zzz === "undefined" ? 1 : 0')).toBe(1); expect(ev('do { var q = 3 } while (false); q')).toBe(3); expect(ev('let f = function () { return [1, 2]; }; f()[1]')).toBe(2); expect(ev('Math.max(...[4, 9, 2])')).toBe(9); expect(ev('1 + 2 // 注\n/* x */')).toBe(3); expect(ev('null ?? 4')).toBe(4); expect(ev('0xff & 15')).toBe(15);
  });
  it('乱数・時刻', () => { expect(ev('seedRandom(1, true); random([10, 10], [20, 20])', { T: 1 })).toEqual(ev('seedRandom(1, true); random([10, 10], [20, 20])', { T: 4 })); expect(ev('wiggle(2, 10)')).toHaveLength(2); const w = ev('wiggle(2, 10)'); expect(w[0] - 100).not.toBeCloseTo(w[1] - 50); expect(ev('smooth(.2, 5)', { T: 1 })[0]).toBeCloseTo(97); expect(ev('speed', { T: 0.5 })).toBeCloseTo(100); expect(ev('hexToRgb("#ff0000")')).toEqual([1, 0, 0, 1]); ev('hslToRgb(rgbToHsl([.2, .4, .6, 1]))').forEach((v: number, i: number) => expect(v).toBeCloseTo([0.2, 0.4, 0.6, 1][i])); });
  it('終わらない式・危険な式は止まる', () => {
    ['while (true) {}', 'for (;;) {}', 'function f() { return f(); } f()', 'let s = "ab"; while (1) s += s; s', 'let a = []; while (1) a.push(1)', 'try { while (1) {} } catch (e) { 1 }', '"a".repeat(1e9)', 'new Array(1e9).fill(0).length', '/(a+)+b/.test("aaaa")', '/(a|a)*b/.test("aaaa")', '/a*a*a*a*b/.test("aaaa")'].forEach((s) => { const t = Date.now(); expect(() => ev(s), s).toThrow(); expect(Date.now() - t).toBeLessThan(2000); });
    ['window', 'globalThis', 'document', 'fetch("x")', 'eval("1")', 'new Function("return 1")()', '[].constructor', '"".constructor.constructor("return 1")()', '(() => 1).constructor("x")', '[]["constructor"]', '[]["const" + "ructor"]', '({}).__proto__', '({})["__proto__"].x', 'let {constructor} = []; constructor', 'import("x")', '[].map.call', 'Math["constructor"]', 'this', 'localStorage', '$.evalFile("x")', '"a".replace.constructor', 'thisProperty.constructor', 'thisProperty["at"].f'].forEach((s) => { let v: any; try { v = ev(s); } catch { return; } expect(v === undefined, s + ' → ' + String(v)).toBe(true); });
    expect(ev('let o = {}; o["x"] = 1; typeof ({}).polluted', one)).toBe('undefined');
  });
});
