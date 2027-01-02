// 式（エクスプレッション）：項目の値を、After Effects と同じ書き方の計算で決める。
// JavaScript としては実行しない。ここで読み取れる計算だけができ（外への通信・画面や保存したデータの操作は書けない）、くり返しにも上限があるので、
// ほかの人が作ったプロジェクトを開いても、式が勝手に何かをしたり、止まらなくなったりすることはない。
// クリップ・コンポジションなどの中身は Host として渡す（ui/exprAe.ts）。ここは文法と、時刻・数・配列・文字の計算だけ。
export type Val = any;
export interface ExprEnv {
  /** 配列と数の足し算・引き算を、すべての要素に掛けるか */
  all?: boolean;
  /** タイムラインの秒 */
  T: number;
  /** 式を掛ける前の値（キーフレームの動きを含む）。位置などは配列 */
  raw(t: number): Val;
  /** その項目のキーフレームの時刻（タイムラインの秒、昇順） */
  keys(): number[];
  in: number;
  out: number;
  fps: number;
  /** クリップの大きさ（AE の width・height と同じ） */
  width: number;
  height: number;
  /** 乱数の種（クリップと項目で変わる） */
  seed: number;
  /** ほかの値。clip が null なら自分のクリップ。見つからないときは例外 */
  ref(clip: string | null, key: string, t: number): Val;
  /** 音の大きさ 0〜1 */
  audio(t: number, smooth: number): number;
  /** thisComp・thisLayer・position など、プロジェクトの中身を指す名前。なければ undefined */
  global?(name: string, x: Ctx): Val;
}
export class ExprError extends Error {}
export const bad = (m: string): never => { throw new ExprError(m); };
/** 1 回の計算の間の状態 */
export interface Ctx { e: ExprEnv; T: number; sc: Scope; rn: number; sd: number; still: boolean; n: number; dep: number; last: Val; self: Prop }
class Scope { v = new Map<string, Val>(); constructor(public up: Scope | null, public fn: boolean) {} find(n: string): Scope | null { let s: Scope | null = this; while (s && !s.v.has(n)) s = s.up; return s; } }
const LIMIT = 200000, LEN = 20000;
const tick = (x: Ctx, k = 1) => { if ((x.n += k) > LIMIT) bad('計算の回数が多すぎます（くり返しが終わらない式になっていないか確認してください）'); };

/* ---------- 値 ---------- */
/** クリップ・コンポジション・エフェクトなど */
export class Host {
  kind = 'もの';
  get(_n: string, _x: Ctx): Val { return undefined; }
  /** かっこを付けて呼んだとき（effect("名前")("値") の 2 つ目など） */
  invoke(_a: Val[], _x: Ctx): Val { return bad('「' + this.kind + '」の後ろに ( ) は書けません'); }
}
/** 名前と中身を並べただけのもの */
export class Bag extends Host { constructor(public kind: string, public m: Record<string, (x: Ctx) => Val>) { super(); } get(n: string, x: Ctx) { return Object.hasOwn(this.m, n) ? this.m[n](x) : undefined; } }
/** 呼び出せるもの */
export class Func { constructor(public f: (a: Val[], x: Ctx) => Val, public name = '') {} }
class Obj { m = new Map<string, Val>(); }
class Rx { constructor(public r: RegExp, public heavy: boolean) {} }
/** 項目（位置・スライダーの値など）。計算の中では、その時刻の値として扱う */
export class Prop extends Host {
  kind = '項目';
  constructor(public name: string, public at: (t: number, x: Ctx) => Val, public keys: () => number[] = () => [], public more: Record<string, (x: Ctx) => Val> = {}, public note: (i: number) => Record<string, Val> = () => ({})) { super(); }
  key(i: number, x: Ctx): Val { const K = this.keys(), T = K[i - 1]; if (T == null) bad(K.length ? i + ' 番目のキーフレームがありません' : 'キーフレームがありません'); const nt = this.note(i - 1); return new Key({ time: () => T, index: () => i, value: () => this.at(T, x), ...Object.fromEntries(Object.entries(nt).map(([k, v]) => [k, () => v])) }); }
  get(n: string, x: Ctx): Val {
    if (Object.hasOwn(this.more, n)) return this.more[n](x);
    const at = (t: number) => this.at(t, x), vel = (t: number) => vmap2(at(t + 0.005), at(t - 0.005), (a, b) => (a - b) / 0.01), F1 = (f: (a: Val[]) => Val) => new Func((a) => f(a), n), nn = (v: Val, d: number) => (v == null ? d : num(v, x));
    switch (n) {
      case 'value': return at(x.T); case 'name': return this.name; case 'numKeys': return this.keys().length; case 'propertyIndex': return 1;
      case 'velocity': return vel(x.T); case 'speed': return vlen(vel(x.T));
      case 'valueAtTime': case 'at': return F1((a) => at(num(a[0], x))); case 'velocityAtTime': return F1((a) => vel(num(a[0], x))); case 'speedAtTime': return F1((a) => vlen(vel(num(a[0], x))));
      case 'key': return F1((a) => { const v = un(a[0], x); if (typeof v === 'string') { const i = this.keys().findIndex((_t, j) => this.note(j).comment === v); return i < 0 ? bad('「' + v + '」というマーカーがありません') : this.key(i + 1, x); } return this.key(Math.round(num(v, x)), x); });
      case 'nearestKey': return F1((a) => { const t = num(a[0], x), K = this.keys(); let b = 0; K.forEach((q, i) => { if (Math.abs(q - t) < Math.abs(K[b] - t)) b = i; }); return this.key(b + 1, x); });
      case 'wiggle': return F1((a) => { need(a, 2, 5, n); return wiggle(x, at, num(a[0], x), un(a[1], x), nn(a[2], 1), nn(a[3], 0.5), nn(a[4], x.T)); });
      case 'temporalWiggle': return F1((a) => { need(a, 2, 5, n); const t = nn(a[4], x.T); return at(t + num(wiggle(x, () => 0, num(a[0], x), num(a[1], x), nn(a[2], 1), nn(a[3], 0.5), t), x)); });
      case 'smooth': return F1((a) => { const w = nn(a[0], 0.2), s = Math.max(1, Math.min(101, Math.round(nn(a[1], 5)))), t = nn(a[2], x.T); tick(x, s * 20); let v: Val = null; for (let i = 0; i < s; i++) { const q = at(s > 1 ? t - w / 2 + (w * i) / (s - 1) : t); v = v == null ? q : vmap2(v, q, (p, r) => p + r); } return vmap(v, (p) => p / s); });
      case 'loopOut': case 'loopIn': case 'loopOutDuration': case 'loopInDuration': return F1((a) => { need(a, 0, 2, n); return loop(x, this, n.startsWith('loopOut'), a[0] == null ? 'cycle' : str(a[0], x), nn(a[1], 0), n.endsWith('Duration')); });
      case 'propertyGroup': return bad('propertyGroup には対応していません');
    }
    /* 位置などは、配列の機能（length・map など）も使える */
    const v = at(x.T); return typeof v === 'string' || Array.isArray(v) ? member(v, n, x) : undefined;
  }
}
/* キーフレーム。数として使うと、その時刻になる */
class Key extends Bag { constructor(m: Record<string, () => Val>) { super('キーフレーム', m); } }
/** 項目は今の値に、キーフレームは時刻に直す */
export function un(v: Val, x: Ctx): Val { for (let i = 0; v instanceof Prop && i < 8; i++) v = v.at(x.T, x); return v instanceof Key ? v.m.time(x) : v; }
export function num(v: Val, x: Ctx): number {
  v = un(v, x); if (typeof v === 'number') return v; if (typeof v === 'boolean') return v ? 1 : 0; if (v === null) return 0;
  if (typeof v === 'string') return v.trim() === '' ? 0 : Number(v);
  if (Array.isArray(v) && v.length) return num(v[0], x); /* 拡大率のように配列になる項目は、1 つ目の値 */
  return bad(v === undefined ? '値のないものを、計算に使っています' : v instanceof Func ? '「' + (v.name || '関数') + '」の後ろに ( ) が必要です' : v instanceof Host ? '「' + v.kind + '」の後ろに、項目名が必要です' : '数値が必要な所に、別のものがあります');
}
export function str(v: Val, x: Ctx): string {
  v = un(v, x); if (v == null) return String(v); if (Array.isArray(v)) return cap(v.map((q) => (q == null ? '' : str(q, x))).join(','));
  if (typeof v === 'object') bad(v instanceof Host ? '「' + v.kind + '」は、文字にできません' : 'オブジェクトは、文字にできません'); return String(v);
}
const cap = <A extends string | Val[]>(s: A): A => (s.length > LEN ? bad('文字・配列が長すぎます') : s);
const truthy = (v: Val, x: Ctx) => { v = un(v, x); return typeof v === 'number' ? v !== 0 && !Number.isNaN(v) : !!v; };
const need = (a: Val[], lo: number, hi: number, n: string) => { if (a.length < lo || a.length > hi) bad(n + ' に渡す値の数が違います'); };
/* 配列（ベクトル）の計算。片方が数のとき：たし算・引き算は 1 つ目だけ（AE と同じ）、かけ算・割り算はすべて */
const vmap = (a: Val, f: (v: number) => number): Val => (Array.isArray(a) ? a.map(f) : f(a));
function vmap2(a: Val, b: Val, f: (a: number, b: number) => number): Val {
  const A = Array.isArray(a), B = Array.isArray(b); if (!A && !B) return f(+a, +b); const p = A ? a : [a], q = B ? b : [b], o = []; for (let i = 0; i < Math.max(p.length, q.length); i++) o.push(f(+(p[i] ?? 0), +(q[i] ?? 0))); return o;
}
const vlen = (a: Val): number => (Array.isArray(a) ? Math.hypot(...a) : Math.abs(a));
function arith(o: string, a: Val, b: Val, x: Ctx): Val {
  a = un(a, x); b = un(b, x);
  if (o === '+' && (typeof a === 'string' || typeof b === 'string')) return cap(str(a, x) + str(b, x));
  const A = Array.isArray(a), B = Array.isArray(b);
  if (A || B) {
    const nn = (v: Val) => num(v, x);
    /* 拡大率だけは、数を足すと縦横の両方に足す（片方だけ伸びるのを防ぐ） */
    if (x.e.all && A !== B) { if (A) b = a.map(() => b); else a = (b as Val[]).map(() => a); return arith(o, a, b, x); }
    if (o === '+') return vmap2(A ? a.map(nn) : nn(a), B ? b.map(nn) : nn(b), (p, q) => p + q); if (o === '-') return vmap2(A ? a.map(nn) : nn(a), B ? b.map(nn) : nn(b), (p, q) => p - q);
    if (A && !B && (o === '*' || o === '/' || o === '%')) { const k = nn(b); return a.map((v: Val) => (o === '*' ? nn(v) * k : o === '/' ? nn(v) / k : nn(v) % k)); } if (B && !A && o === '*') { const k = nn(a); return b.map((v: Val) => nn(v) * k); }
  }
  const p = num(a, x), q = num(b, x);
  switch (o) { case '+': return p + q; case '-': return p - q; case '*': return p * q; case '/': return p / q; case '%': return p % q; case '**': return p ** q; case '&': return p & q; case '|': return p | q; case '^': return p ^ q; case '<<': return p << q; case '>>': return p >> q; default: return p >>> q; }
}
function same(a: Val, b: Val, strict: boolean, x: Ctx): boolean {
  a = un(a, x); b = un(b, x); if (a === b) return true; if (strict) return false; if (a == null || b == null) return a == b; if (typeof a === 'object' && typeof b === 'object') return false;
  if (typeof a === 'string' || typeof b === 'string') return typeof a === typeof b ? false : typeof a === 'object' || typeof b === 'object' ? str(a, x) === str(b, x) : Number(a) === Number(b); return num(a, x) === num(b, x);
}
function less(o: string, a: Val, b: Val, x: Ctx): boolean { a = un(a, x); b = un(b, x); if (typeof a !== 'string' || typeof b !== 'string') { a = num(a, x); b = num(b, x); } return o === '<' ? a < b : o === '>' ? a > b : o === '<=' ? a <= b : a >= b; }

/* ---------- 時刻・乱数 ---------- */
const hash = (n: number): number => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** なめらかな乱数 −1〜1（整数の時刻の間をなめらかにつなぐ） */
export function smooth(t: number, seed: number): number {
  const i = Math.floor(t), f = t - i, u = f * f * f * (f * (f * 6 - 15) + 10), a = hash(i + seed * 57.31), b = hash(i + 1 + seed * 57.31);
  return (a + (b - a) * u) * 2 - 1;
}
/* 2・3 次元のなめらかな乱数 */
function noiseN(a: number[], s: number): number { if (a.length < 2) return smooth(a[0] || 0, s); const r = a.slice(0, -1), z = a[a.length - 1], i = Math.floor(z), f = z - i, u = f * f * f * (f * (f * 6 - 15) + 10), p = noiseN(r, s + hash(i * 1.37 + 9) * 997), q = noiseN(r, s + hash((i + 1) * 1.37 + 9) * 997); return p + (q - p) * u; }
function wiggle(x: Ctx, at: (t: number) => Val, f: number, amp: Val, oct: number, mu: number, t: number): Val {
  const oc = Math.max(1, Math.min(8, Math.round(oct))), b = at(t), one = (v: number, d: number) => { let s = 0, k = 1, q = f; const sd = x.e.seed + x.sd * 7.1 + d * 23.7; for (let i = 0; i < oc; i++) { s += smooth(t * q, sd + i * 3.3) * k; k *= mu; q *= 2; } return v + s * (Array.isArray(amp) ? num(amp[Math.min(d, amp.length - 1)], x) : num(amp, x)); };
  tick(x, oc * 2); return Array.isArray(b) ? b.map((v, d) => one(num(v, x), d)) : one(num(b, x), 0);
}
/* キーフレームの範囲の外を、くり返しや延長でつなぐ */
function loop(x: Ctx, p: Prop, out: boolean, type: string, n: number, dur: boolean): Val {
  const K = p.keys(), T = x.T, at = (t: number) => p.at(t, x); if (K.length < 2) return at(T);
  const m = n > 0 && !dur ? Math.min(Math.round(n), K.length - 1) : K.length - 1; let a = out ? K[K.length - 1 - m] : K[0], b = out ? K[K.length - 1] : K[m]; if (dur && n > 0) { if (out) a = b - n; else b = a + n; }
  const d = b - a; if (out ? T <= b : T >= a) return at(T); if (!(d > 1e-6)) return at(T);
  if (type === 'continue') { const h = Math.min(0.001, d / 4), q = out ? b : a, v = vmap2(out ? at(b) : at(a + h), out ? at(b - h) : at(a), (r, s) => (r - s) / h); return vmap2(at(q), v, (r, s) => r + s * (T - q)); }
  const s = out ? T - b : a - T, k = Math.floor(s / d + 1e-9), r = Math.max(0, s - k * d);
  if (type === 'pingpong') return at(out ? (k % 2 ? a + r : b - r) : k % 2 ? b - r : a + r);
  const v = at(out ? a + r : b - r);
  if (type === 'offset') { const e = vmap2(at(b), at(a), (q, w) => q - w); return vmap2(v, e, (q, w) => q + (out ? 1 : -1) * (k + 1) * w); }
  if (type !== 'cycle') bad('くり返し方は "cycle"・"pingpong"・"offset"・"continue" から選択します');
  return v;
}
const rnd = (x: Ctx) => hash(x.e.seed * 3.7 + x.sd * 91.7 + ++x.rn * 13.3 + (x.still ? 0 : Math.round(x.T * 1000) * 0.617));
const gauss = (x: Ctx) => 0.5 + (Math.sqrt(-2 * Math.log(1 - rnd(x) * 0.999999)) * Math.cos(2 * Math.PI * rnd(x))) / 3.29;
function range(x: Ctx, a: Val[], f: (x: Ctx) => number): Val {
  const p = un(a[0], x), q = un(a[1], x); if (!a.length) return f(x); const lo = a.length > 1 ? p : 0, hi = a.length > 1 ? q : p;
  return Array.isArray(lo) || Array.isArray(hi) ? vmap2(Array.isArray(lo) ? lo : hi.map(() => num(lo, x)), Array.isArray(hi) ? hi : lo.map(() => num(hi, x)), (u, v) => u + (v - u) * f(x)) : num(lo, x) + (num(hi, x) - num(lo, x)) * f(x);
}
function remap(f: (u: number) => number) {
  return (a: Val[], x: Ctx): Val => {
    const long = a.length >= 5, t = num(a[0], x), t0 = long ? num(a[1], x) : 0, t1 = long ? num(a[2], x) : 1, v0 = un(a[long ? 3 : 1], x), v1 = un(a[long ? 4 : 2], x);
    const u = t0 === t1 ? (t < t0 ? 0 : 1) : f(Math.max(0, Math.min(1, (t - t0) / (t1 - t0)))); return Array.isArray(v0) || Array.isArray(v1) ? vmap2(v0, v1, (p, q) => p + (q - p) * u) : num(v0, x) + (num(v1, x) - num(v0, x)) * u;
  };
}
/** 時刻を 0:00:00:00 の形に */
function code(t: number, fps: number): string { const s = t < 0 ? '-' : '', f = Math.round(fps), n = Math.round(Math.abs(t) * f), p = (v: number) => String(v).padStart(2, '0'); return s + p(Math.floor(n / f / 3600)) + ':' + p(Math.floor(n / f / 60) % 60) + ':' + p(Math.floor(n / f) % 60) + ':' + p(n % f); }
const RAD = Math.PI / 180, arr = (v: Val, x: Ctx): number[] => { v = un(v, x); return (Array.isArray(v) ? v : [v]).map((q: Val) => num(q, x)); };
function hsl(c: number[], to: boolean): number[] {
  const [a, b, d] = c, w = c.slice(3);
  if (to) { const M = Math.max(a, b, d), m = Math.min(a, b, d), l = (M + m) / 2, k = M - m; if (!k) return [0, 0, l, ...w]; return [(M === a ? (b - d) / k + (b < d ? 6 : 0) : M === b ? (d - a) / k + 2 : (a - b) / k + 4) / 6, l > 0.5 ? k / (2 - M - m) : k / (M + m), l, ...w]; }
  const q = d < 0.5 ? d * (1 + b) : d + b - d * b, p = 2 * d - q, h = (t: number) => { t = ((t % 1) + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; }; return [h(a + 1 / 3), h(a), h(a - 1 / 3), ...w];
}

/* ---------- 関数 ---------- */
type Def = [number, number, (a: Val[], x: Ctx) => Val];
const m1 = (f: (v: number) => number): Def => [1, 1, (a, x) => f(num(a[0], x))];
/* Math.○○ でも、そのままの名前でも使える */
const MATH: Record<string, Def> = {
  abs: m1(Math.abs), floor: m1(Math.floor), ceil: m1(Math.ceil), sign: m1(Math.sign), trunc: m1(Math.trunc), sqrt: m1(Math.sqrt), cbrt: m1(Math.cbrt), exp: m1(Math.exp), log: m1(Math.log), log2: m1(Math.log2), log10: m1(Math.log10),
  sin: m1(Math.sin), cos: m1(Math.cos), tan: m1(Math.tan), asin: m1(Math.asin), acos: m1(Math.acos), atan: m1(Math.atan), sinh: m1(Math.sinh), cosh: m1(Math.cosh), tanh: m1(Math.tanh), atan2: [2, 2, (a, x) => Math.atan2(num(a[0], x), num(a[1], x))],
  round: [1, 2, (a, x) => { const p = 10 ** Math.round(a[1] == null ? 0 : num(a[1], x)); return Math.round(num(a[0], x) * p) / p; }], pow: [2, 2, (a, x) => num(a[0], x) ** num(a[1], x)],
  min: [1, LEN, (a, x) => Math.min(...a.map((v) => num(v, x)))], max: [1, LEN, (a, x) => Math.max(...a.map((v) => num(v, x)))], hypot: [1, LEN, (a, x) => Math.hypot(...a.map((v) => num(v, x)))],
};
const V2 = (f: (p: number, q: number) => number): Def => [2, 2, (a, x) => { const p = un(a[0], x), q = un(a[1], x); return vmap2(Array.isArray(p) ? arr(p, x) : num(p, x), Array.isArray(q) ? arr(q, x) : num(q, x), f); }];
const self = (n: string, lo: number, hi: number): Def => [lo, hi, (a, x) => (x.self.get(n, x) as Func).f(a, x)];
const FN: Record<string, Def> = {
  ...MATH,
  mod: [2, 2, (a, x) => { const p = num(a[0], x), q = num(a[1], x); return p - Math.floor(p / q) * q; }],
  clamp: [3, 3, (a, x) => { const v = un(a[0], x), p = un(a[1], x), q = un(a[2], x), c = (z: Val, i: number) => { const l = num(Array.isArray(p) ? p[i] : p, x), h = num(Array.isArray(q) ? q[i] : q, x); return Math.max(Math.min(l, h), Math.min(Math.max(l, h), num(z, x))); }; return Array.isArray(v) ? v.map(c) : c(v, 0); }],
  linear: [3, 5, remap((u) => u)], ease: [3, 5, remap((u) => u * u * (3 - 2 * u))], easeIn: [3, 5, remap((u) => u * u)], easeOut: [3, 5, remap((u) => 1 - (1 - u) * (1 - u))],
  add: V2((p, q) => p + q), sub: V2((p, q) => p - q), mul: [2, 2, (a, x) => arith('*', a[0], a[1], x)], div: [2, 2, (a, x) => arith('/', a[0], a[1], x)],
  dot: [2, 2, (a, x) => { const p = arr(a[0], x), q = arr(a[1], x); return p.reduce((s, v, i) => s + v * (q[i] || 0), 0); }], cross: [2, 2, (a, x) => { const [p, q, r = 0] = arr(a[0], x), [s, t, u = 0] = arr(a[1], x); return [q * u - r * t, r * s - p * u, p * t - q * s]; }],
  length: [1, 2, (a, x) => (a.length > 1 ? vlen(vmap2(arr(a[0], x), arr(a[1], x), (p, q) => p - q)) : vlen(arr(a[0], x)))], normalize: [1, 1, (a, x) => { const v = arr(a[0], x), l = vlen(v); return l ? v.map((q) => q / l) : v; }],
  lookAt: [2, 2, (a, x) => { const f = arr(a[0], x), t = arr(a[1], x), d = [0, 1, 2].map((i) => (t[i] || 0) - (f[i] || 0)); return [Math.atan2(-d[1], Math.hypot(d[0], d[2])) / RAD, Math.atan2(d[0], d[2]) / RAD, 0]; }],
  degreesToRadians: m1((v) => v * RAD), radiansToDegrees: m1((v) => v / RAD),
  rgbToHsl: [1, 1, (a, x) => hsl(arr(a[0], x), true)], hslToRgb: [1, 1, (a, x) => hsl(arr(a[0], x), false)], hexToRgb: [1, 1, (a, x) => { const s = str(a[0], x).replace(/^(#|0x)/, ''); if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) bad('hexToRgb には "#ff8800" の形で書きます'); return [0, 2, 4, 6].map((i) => (s[i] ? parseInt(s.slice(i, i + 2), 16) / 255 : 1)); }],
  wiggle: self('wiggle', 2, 5), temporalWiggle: self('temporalWiggle', 2, 5), smooth: self('smooth', 0, 3), loopOut: self('loopOut', 0, 2), loopIn: self('loopIn', 0, 2), loopOutDuration: self('loopOutDuration', 0, 2), loopInDuration: self('loopInDuration', 0, 2),
  valueAtTime: self('valueAtTime', 1, 1), velocityAtTime: self('velocityAtTime', 1, 1), speedAtTime: self('speedAtTime', 1, 1), key: self('key', 1, 1), nearestKey: self('nearestKey', 1, 1),
  noise: [1, 1, (a, x) => noiseN(arr(a[0], x).slice(0, 4), x.e.seed + x.sd * 7.1)], random: [0, 2, (a, x) => range(x, a, rnd)], gaussRandom: [0, 2, (a, x) => range(x, a, gauss)],
  seedRandom: [1, 2, (a, x) => { x.sd = num(a[0], x); x.still = a[1] == null ? false : truthy(a[1], x); x.rn = 0; return undefined; }],
  posterizeTime: [1, 1, (a, x) => { const f = num(a[0], x); if (f > 0) x.T = Math.floor(x.T * f + 1e-6) / f; return undefined; }],
  timeToFrames: [0, 3, (a, x) => Math.floor((a[0] == null ? x.T : num(a[0], x)) * (a[1] == null ? x.e.fps : num(a[1], x)) + 1e-4)], framesToTime: [1, 2, (a, x) => num(a[0], x) / (a[1] == null ? x.e.fps : num(a[1], x))],
  timeToTimecode: [0, 3, (a, x) => code(a[0] == null ? x.T : num(a[0], x), a[1] == null ? x.e.fps : num(a[1], x))], timeToCurrentFormat: [0, 4, (a, x) => code(a[0] == null ? x.T : num(a[0], x), a[1] == null ? x.e.fps : num(a[1], x))], timeToNTSCTimecode: [0, 3, (a, x) => code(a[0] == null ? x.T : num(a[0], x), 30)],
  audio: [0, 1, (a, x) => x.e.audio(x.T, a[0] == null ? 0.15 : Math.max(0.01, num(a[0], x)))],
  clip: [1, 1, (a, x) => { const id = str(a[0], x); return (x.e.global && x.e.global('clip:' + id, x)) || new Clip(id); }],
  Number: [1, 1, (a, x) => num(a[0], x)], String: [1, 1, (a, x) => str(a[0], x)], Boolean: [1, 1, (a, x) => truthy(a[0], x)], isNaN: [1, 1, (a, x) => Number.isNaN(num(a[0], x))], isFinite: [1, 1, (a, x) => Number.isFinite(num(a[0], x))],
  parseInt: [1, 2, (a, x) => parseInt(str(a[0], x), a[1] == null ? 10 : num(a[1], x))], parseFloat: [1, 1, (a, x) => parseFloat(str(a[0], x))], Array: [0, LEN, (a, x) => (a.length === 1 && typeof a[0] === 'number' ? cap(Array(Math.min(LEN + 1, Math.max(0, a[0] | 0)))).fill(undefined) : (tick(x, a.length), a))],
};
/* プロジェクトの中身を渡していないときの clip("…") */
class Clip extends Host { kind = 'クリップ'; constructor(public id: string | null) { super(); } get(n: string) { return new Prop(n, (t, x) => x.e.ref(this.id, n, t)); } }
const VAR: Record<string, (x: Ctx) => Val> = {
  time: (x) => x.T, value: (x) => x.e.raw(x.T), thisProperty: (x) => x.self, inPoint: (x) => x.e.in, outPoint: (x) => x.e.out, duration: (x) => x.e.out - x.e.in, frame: (x) => Math.round(x.T * x.e.fps), fps: (x) => x.e.fps, width: (x) => x.e.width, height: (x) => x.e.height,
  numKeys: (x) => x.e.keys().length, velocity: (x) => x.self.get('velocity', x), speed: (x) => x.self.get('speed', x), PI: () => Math.PI, E: () => Math.E, Infinity: () => Infinity, NaN: () => NaN, undefined: () => undefined, colorDepth: () => 8,
};
const MC: Record<string, number> = { PI: Math.PI, E: Math.E, SQRT2: Math.SQRT2, SQRT1_2: Math.SQRT1_2, LN2: Math.LN2, LN10: Math.LN10, LOG2E: Math.LOG2E, LOG10E: Math.LOG10E };
const fnOf = (d: Def, n: string) => new Func((a, x) => { need(a, d[0], d[1], n); return d[2](a, x); }, n), FC = new Map<string, Func>();
const built = (T: Record<string, Def>, n: string): Func | undefined => { if (!Object.hasOwn(T, n)) return undefined; let f = FC.get(n); if (!f) FC.set(n, (f = fnOf(T[n], n))); return f; };
const NS: Record<string, (n: string, x: Ctx) => Val> = {
  Math: (n, x) => (Object.hasOwn(MC, n) ? MC[n] : n === 'random' ? fnOf([0, 0, () => rnd(x)], n) : built(MATH, n)),
  Array: (n) => (n === 'isArray' ? fnOf([1, 1, (a, x) => Array.isArray(un(a[0], x))], n) : n === 'from' ? fnOf([1, 2, (a, x) => { const s = un(a[0], x), L = s instanceof Obj ? Array(Math.min(LEN, num(s.m.get('length') ?? 0, x) | 0)).fill(undefined) : typeof s === 'string' ? Array.from(s) : Array.isArray(s) ? s.slice() : bad('Array.from に渡せるのは、配列・文字・{length: 数} です'); tick(x, L.length); return a[1] ? L.map((v: Val, i: number) => run(a[1], [v, i], x)) : L; }], n) : undefined),
  Object: (n) => (n === 'keys' || n === 'values' || n === 'entries' ? fnOf([1, 1, (a) => (a[0] instanceof Obj ? (n === 'keys' ? [...a[0].m.keys()] : n === 'values' ? [...a[0].m.values()] : [...a[0].m.entries()].map((q) => [...q])) : bad('Object.' + n + ' には、{ } のオブジェクトを渡します'))], n) : undefined),
  Number: (n) => (n === 'isInteger' ? fnOf([1, 1, (a, x) => Number.isInteger(num(a[0], x))], n) : n === 'isNaN' || n === 'parseFloat' || n === 'parseInt' || n === 'isFinite' ? built(FN, n) : n === 'MAX_SAFE_INTEGER' ? Number.MAX_SAFE_INTEGER : undefined),
  String: (n) => (n === 'fromCharCode' || n === 'fromCodePoint' ? fnOf([1, LEN, (a, x) => a.map((v) => String.fromCodePoint(Math.max(0, Math.min(0x10ffff, num(v, x) | 0)))).join('')], n) : undefined),
};
/** 使える名前（入力の助け・説明に使う） */
export const EXPR_NAMES = Object.keys(VAR).concat(Object.keys(FN), ['thisLayer', 'thisComp', 'Math', 'true', 'false']);
function run(f: Val, a: Val[], x: Ctx): Val { if (f instanceof Func) { tick(x); if (++x.dep > 120) bad('関数の呼び出しが深すぎます'); try { return f.f(a, x); } finally { x.dep--; } } if (f instanceof Host) return f.invoke(a, x); return bad('関数ではないものを呼び出しています'); }

/* ---------- 文字・配列・数の機能（ここに書いたものだけ） ---------- */
const S1 = ['toUpperCase', 'toLowerCase', 'trim', 'trimStart', 'trimEnd', 'charAt', 'charCodeAt', 'codePointAt', 'indexOf', 'lastIndexOf', 'includes', 'startsWith', 'endsWith', 'slice', 'substring', 'substr', 'at', 'concat', 'toString', 'valueOf'];
function member(v: Val, n: string, x: Ctx): Val {
  if (v instanceof Prop || v instanceof Host) { const r = v.get(n, x); return r === undefined ? bad('「' + v.kind + '」に「' + n + '」はありません') : r; }
  const fn = (f: (a: Val[]) => Val) => new Func((a) => f(a), n), prim = (a: Val[]) => a.map((q) => { q = un(q, x); return q == null || typeof q !== 'object' ? q : str(q, x); });
  if (typeof v === 'string') {
    if (n === 'length') return v.length; if (S1.includes(n)) return fn((a) => cap((v as any)[n](...prim(a))));
    switch (n) {
      case 'repeat': case 'padStart': case 'padEnd': return fn((a) => { const k = num(a[0], x); if (!(k >= 0) || k * (n === 'repeat' ? Math.max(1, v.length) : 1) > LEN) bad('文字が長すぎます'); return n === 'repeat' ? v.repeat(k) : v[n](k, a[1] == null ? ' ' : str(a[1], x)); });
      case 'split': return fn((a) => { const q = a[0]; tick(x, v.length); return a.length ? (q instanceof Rx ? v.split(ready(q, v)) : v.split(str(q, x))).slice(0, a[1] == null ? LEN : num(a[1], x)) : [v]; });
      case 'replace': case 'replaceAll': return fn((a) => { const q = a[0], r = a[1], by = r instanceof Func ? (...m: Val[]) => str(run(r, m.filter((z) => typeof z !== 'object'), x), x) : str(r, x), pat = q instanceof Rx ? ready(q, v) : str(q, x); tick(x, v.length); return cap(n === 'replace' ? v.replace(pat, by as any) : v.split(typeof pat === 'string' ? pat : bad('replaceAll には文字を渡します')).join(typeof by === 'string' ? by : bad('replaceAll には文字を渡します'))); });
      case 'match': return fn((a) => { const m = a[0] instanceof Rx ? v.match(ready(a[0], v)) : v.match(str(a[0], x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); return m ? [...m] : null; }); case 'search': return fn((a) => (a[0] instanceof Rx ? v.search(ready(a[0], v)) : v.indexOf(str(a[0], x))));
    }
  } else if (Array.isArray(v)) {
    const cb = (a: Val[]) => (q: Val, i: number) => run(a[0], [q, i, v], x);
    switch (n) {
      case 'length': return v.length; case 'map': return fn((a) => v.map(cb(a))); case 'filter': return fn((a) => v.filter((q, i) => truthy(cb(a)(q, i), x))); case 'forEach': return fn((a) => { v.slice().forEach(cb(a)); }); case 'some': return fn((a) => v.some((q, i) => truthy(cb(a)(q, i), x))); case 'every': return fn((a) => v.every((q, i) => truthy(cb(a)(q, i), x)));
      case 'find': return fn((a) => v.find((q, i) => truthy(cb(a)(q, i), x))); case 'findIndex': return fn((a) => v.findIndex((q, i) => truthy(cb(a)(q, i), x)));
      case 'reduce': return fn((a) => { let i = 0, r = a.length > 1 ? a[1] : v[i++]; for (; i < v.length; i++) r = run(a[0], [r, v[i], i, v], x); return r; });
      case 'push': case 'unshift': return fn((a) => { const r = (v as any)[n](...a); cap(v); return r; }); case 'pop': return fn(() => v.pop()); case 'shift': return fn(() => v.shift()); case 'reverse': return fn(() => v.reverse()); case 'slice': return fn((a) => v.slice(...(a.map((q) => num(q, x)) as [number?, number?]))); case 'splice': return fn((a) => { const r = v.splice(num(a[0], x), a[1] == null ? LEN : num(a[1], x), ...a.slice(2)); cap(v); return r; });
      case 'concat': return fn((a) => cap(v.concat(...a.map((q) => un(q, x))))); case 'join': return fn((a) => cap(v.map((q) => (q == null ? '' : str(q, x))).join(a[0] == null ? ',' : str(a[0], x)))); case 'toString': return fn(() => str(v, x)); case 'fill': return fn((a) => v.fill(a[0], a[1] == null ? 0 : num(a[1], x), a[2] == null ? v.length : num(a[2], x)));
      case 'indexOf': return fn((a) => v.findIndex((q) => same(q, a[0], true, x))); case 'includes': return fn((a) => v.some((q) => same(q, a[0], true, x))); case 'at': return fn((a) => v.at(num(a[0], x))); case 'flat': return fn(() => cap(v.flat()));
      case 'sort': return fn((a) => { tick(x, v.length * 4); return a[0] ? v.sort((p, q) => num(run(a[0], [p, q], x), x)) : v.sort((p, q) => { const s = str(p, x), t = str(q, x); return s < t ? -1 : s > t ? 1 : 0; }); });
    }
  } else if (typeof v === 'number') {
    switch (n) { case 'toFixed': case 'toPrecision': return fn((a) => { const d = a[0] == null ? (n === 'toFixed' ? 0 : 6) : num(a[0], x); return v[n](Math.max(n === 'toFixed' ? 0 : 1, Math.min(20, Math.round(d)))); }); case 'toString': return fn((a) => v.toString(a[0] == null ? 10 : Math.max(2, Math.min(36, num(a[0], x) | 0)))); case 'valueOf': return fn(() => v);
      case 'toLocaleString': return fn((a) => { const o: Record<string, number> = {}; if (a[1] instanceof Obj) ['minimumFractionDigits', 'maximumFractionDigits', 'minimumIntegerDigits'].forEach((k) => { const q = a[1].m.get(k); if (q != null) o[k] = Math.max(0, Math.min(20, num(q, x) | 0)); }); try { return v.toLocaleString(a[0] == null ? 'ja-JP' : str(a[0], x), o); } catch { return bad('toLocaleString の指定が正しくありません'); } }); }
  } else if (typeof v === 'boolean') { if (n === 'toString') return fn(() => String(v)); } else if (v instanceof Obj) return v.m.get(n); else if (v instanceof Rx && n === 'test') return fn((a) => { const s = str(a[0], x); return ready(v, s).test(s); });
  else if (v == null) return bad('値のないものに「.' + n + '」が付いています');
  return bad('「.' + n + '」は使用できません');
}
/* 文字を探す形（正規表現）：時間がかかりすぎる書き方は使えない */
function regex(s: string, f: string): Rx {
  if (s.length > 80 || !/^[gimsu]*$/.test(f)) bad('正規表現が長すぎるか、使用できない指定があります'); const t = s.replace(/\\./g, 'a').replace(/\[[^\]]*\]/g, 'a'), st: boolean[] = []; let many = 0;
  for (let i = 0; i < t.length; i++) { const c = t[i], q = /^([+*]|\{\d+,\d*\})/.exec(t.slice(i + 1)); if (c === '(') st.push(false); else if (c === '|' && st.length) st[st.length - 1] = true; else if (c === ')') { const k = st.pop(); if (k && q) bad('この正規表現は、計算に時間がかかりすぎるため使用できません'); if ((k || q) && st.length) st[st.length - 1] = true; } else if (q && st.length) st[st.length - 1] = true; if (q) many++; }
  if (many > 3) bad('この正規表現は、計算に時間がかかりすぎるため使用できません'); try { return new Rx(new RegExp(s, f), many > 1); } catch { return bad('正規表現の書き方が正しくありません'); }
}
const ready = (r: Rx, s: string): RegExp => { if (s.length > (r.heavy ? 400 : 5000)) bad('正規表現で調べる文字が長すぎます'); r.r.lastIndex = 0; return r.r; };
function index(o: Val, k: Val, x: Ctx): Val {
  const raw = o; o = un(o, x); k = un(k, x); if (Array.isArray(o) || typeof o === 'string') { const i = typeof k === 'string' && k.trim() !== '' ? Number(k) : k; if (typeof i === 'number') return Number.isNaN(i) ? member(o, str(k, x), x) : o[i]; }
  if (typeof raw !== 'object' && typeof raw !== 'string') return bad('[ ] は、配列・クリップの後ろに書きます'); if (typeof k === 'number' && raw instanceof Prop) return k === 0 ? o : bad('「' + raw.name + '」は配列ではありません');
  return raw instanceof Obj ? raw.m.get(str(k, x)) : member(raw, str(k, x), x);
}

/* ---------- 字句 ---------- */
type Tok = { k: 'n' | 's' | 'i' | 'o' | 'e' | 't' | 'r'; v: string; p: number; nl: boolean; x?: any };
const OPS = ['>>>=', '===', '!==', '**=', '...', '>>>', '<<=', '>>=', '&&=', '||=', '??=', '=>', '**', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '<<', '>>', '+', '-', '*', '/', '%', '<', '>', '!', '?', ':', '(', ')', '[', ']', '{', '}', ',', ';', '.', '=', '&', '|', '^', '~'];
const ESC: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' };
const unesc = (s: string) => s.replace(/\\(?:u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2})|\r?\n|([\s\S]))/gi, (_m, a, b, c, d) => (a || b || c ? String.fromCodePoint(Math.min(0x10ffff, parseInt(a || b || c, 16))) : d == null ? '' : (ESC[d] ?? d)));
function lex(s: string): Tok[] {
  const o: Tok[] = []; let i = 0, nl = false; const put = (k: Tok['k'], v: string, n: number, x?: any) => { o.push({ k, v, p: i, nl, x }); i += n; nl = false; };
  while (i < s.length) {
    const c = s[i], r = s.slice(i);
    let m = /^(\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(r); if (m) { if (m[0].includes('\n')) nl = true; i += m[0].length; continue; }
    if ((m = /^0x[0-9a-f]+/i.exec(r) || /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(r))) { put('n', m[0], m[0].length); continue; }
    if ((m = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(r))) { put('i', m[0], m[0].length); continue; }
    if ((m = /^"((?:[^"\\\n]|\\[\s\S])*)"|^'((?:[^'\\\n]|\\[\s\S])*)'/.exec(r))) { put('s', unesc(m[1] ?? m[2]), m[0].length); continue; }
    if (c === '"' || c === "'") bad('文字列が閉じられていません');
    if (c === '`') { const q: string[] = ['']; const e: string[] = []; let j = 1; for (;;) { if (j >= r.length) bad('文字列が閉じられていません'); if (r[j] === '\\') { q[q.length - 1] += r.slice(j, j + 2); j += 2; } else if (r[j] === '`') break; else if (r.startsWith('${', j)) { let d = 1, k = j + 2; while (k < r.length && d) { if (r[k] === '{') d++; else if (r[k] === '}') d--; k++; } if (d) bad('「}」が足りません'); e.push(r.slice(j + 2, k - 1)); q.push(''); j = k; } else q[q.length - 1] += r[j++]; } put('t', '`', j + 1, [q.map(unesc), e]); continue; }
    const l = o[o.length - 1];
    if (c === '/' && (!l || (l.k === 'o' && !/^[)\]}]$/.test(l.v)) || (l.k === 'i' && l.v === 'return')) && (m = /^\/((?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+)\/([a-z]*)/.exec(r))) { put('r', m[0], m[0].length, regex(m[1], m[2])); continue; }
    const q = OPS.find((z) => r.startsWith(z)); if (!q) bad('使用できない文字「' + c + '」があります'); put('o', q as string, (q as string).length);
  }
  put('e', '', 0); return o;
}

/* ---------- 構文 ---------- */
export interface Expr { run(e: ExprEnv): number; val(e: ExprEnv): Val; refs: string[]; value: boolean; audio: boolean; /** 参照先が、計算するまで決まらない（番号・親など） */ dyn: boolean }
const MAX = 20000, CACHE = new Map<string, Expr | ExprError>();
/** 式を読み取る。書き方の誤りは ExprError */
export function compile(src: string): Expr {
  let r = CACHE.get(src);
  if (!r) { try { r = parse(src); } catch (e) { r = e instanceof ExprError ? e : new ExprError('式を読み取れません'); } if (CACHE.size > 500) CACHE.clear(); CACHE.set(src, r); }
  if (r instanceof ExprError) throw r; return r;
}
type Fn = (x: Ctx) => Val;
/* 代入できるもの：値を読む・書く */
type Ref = Fn & { set?: (x: Ctx, v: Val) => void; id?: string };
class Ret { constructor(public v: Val) {} }
const BRK = { b: 1 }, CNT = { c: 1 };
type St = (x: Ctx) => undefined | Ret | typeof BRK | typeof CNT;
const KEYW = ['var', 'let', 'const', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'break', 'continue', 'switch', 'case', 'default', 'try', 'catch', 'finally', 'throw', 'new', 'typeof', 'class', 'this', 'import', 'export', 'async', 'await', 'yield', 'delete', 'void', 'with', 'in', 'of', 'instanceof', 'eval', 'super'];
const BAN = ['__proto__', 'constructor', 'prototype'];
function parse(src: string): Expr {
  if (src.length > MAX) bad('式が長すぎます（' + MAX + ' 文字まで）');
  const info = { refs: [] as string[], value: false, audio: false, dyn: false }; let dep = 0;
  const unit = (L: Tok[], one: boolean): Fn | St[] => {
    let i = 0;
    const is = (v: string) => L[i].k === 'o' && L[i].v === v, eat = (v: string) => (is(v) ? (i++, true) : false), word = (v: string) => L[i].k === 'i' && L[i].v === v, kw = (v: string) => (word(v) ? (i++, true) : false);
    const need = (v: string) => { if (!eat(v)) bad(L[i].k === 'e' ? '「' + v + '」が足りません' : '「' + L[i].v + '」の前に「' + v + '」が必要です'); };
    const deep = <A,>(f: () => A): A => { if (++dep > 90) bad('かっこの入れ子が深すぎます'); const r = f(); dep--; return r; };
    const name = (): string => { const t = L[i++]; if (t.k !== 'i') bad('名前が必要な所に「' + (t.v || '式の終わり') + '」があります'); if (KEYW.includes(t.v) || BAN.includes(t.v)) bad('「' + t.v + '」は使用できません'); return t.v; };
    const end = () => { if (eat(';') || L[i].k === 'e' || is('}') || L[i].nl) return; bad('「' + L[i].v + '」の前に、計算の記号か「;」が必要です'); };
    const list = (close: string): Fn => { /* 呼び出しの値・配列の中身（...で広げられる） */
      const o: [Fn, boolean][] = []; while (!eat(close)) { if (is(',')) { i++; o.push([() => undefined, false]); continue; } const sp = eat('...'); o.push([deep(asg), sp]); if (!is(close)) need(','); }
      return (x) => { const r: Val[] = []; for (const [f, sp] of o) { const v = f(x); if (sp) { const a = un(v, x); tick(x, a?.length || 0); r.push(...(typeof a === 'string' || Array.isArray(a) ? a : bad('「...」の後ろには配列を書きます'))); } else r.push(v); } return cap(r); };
    };
    /* 受け取る名前：a・a = 1・[a, b]・{a, b}・...a */
    type Pat = (x: Ctx, v: Val, s: Scope) => void;
    const pat = (): Pat => {
      let p: Pat;
      if (eat('[')) { const o: (Pat | null)[] = []; let rest: Pat | null = null; while (!eat(']')) { if (is(',')) { i++; o.push(null); continue; } if (eat('...')) rest = pat(); else o.push(pat()); if (!is(']')) need(','); } p = (x, v, s) => { const a = un(v, x); if (!Array.isArray(a) && typeof a !== 'string') bad('[ ] で受け取れるのは配列です'); o.forEach((q, j) => q && q(x, a[j], s)); if (rest) rest(x, a.slice(o.length), s); }; }
      else if (eat('{')) { const o: [string, Pat][] = []; while (!eat('}')) { const n = L[i].v; if (L[i + 1].k === 'o' && L[i + 1].v === ':') { i += 2; o.push([n, pat()]); } else o.push([n, pat()]); if (!is('}')) need(','); } p = (x, v, s) => o.forEach(([n, q]) => q(x, v instanceof Obj ? v.m.get(n) : member(v, n, x), s)); }
      else { const n = name(); p = (_x, v, s) => { s.v.set(n, v); }; }
      if (eat('=')) { const d = deep(asg), q = p; p = (x, v, s) => q(x, v === undefined ? d(x) : v, s); } return p;
    };
    const params = (): Pat => { const o: Pat[] = []; let rest: Pat | null = null; while (!eat(')')) { if (eat('...')) rest = pat(); else o.push(pat()); if (!is(')')) need(','); } return (x, a, s) => { o.forEach((q, j) => q(x, a[j], s)); if (rest) rest(x, a.slice(o.length), s); }; };
    const mkFn = (ps: Pat, body: St | null, ex: Fn | null, nm: string): Fn => (x) => { const up = x.sc; return new Func((a, x2) => { const sv = x2.sc, s = new Scope(up, true); x2.sc = s; try { ps(x2, a, s); if (ex) return ex(x2); const r = body!(x2); return r instanceof Ret ? r.v : undefined; } finally { x2.sc = sv; } }, nm); };
    const arrowAt = (): boolean => { if (L[i].k === 'i') return L[i + 1].k === 'o' && L[i + 1].v === '=>'; if (!is('(')) return false; let d = 0, j = i; for (; L[j].k !== 'e'; j++) if (L[j].k === 'o') { if (/^[([{]$/.test(L[j].v)) d++; else if (/^[)\]}]$/.test(L[j].v) && !--d) break; } return L[j + 1]?.k === 'o' && L[j + 1].v === '=>'; };
    const arrow = (): Fn => { let ps: Pat; if (eat('(')) ps = params(); else { const n = name(); ps = (_x, a, s) => { s.v.set(n, a[0]); }; } need('=>'); return is('{') ? mkFn(ps, block(), null, '') : mkFn(ps, null, deep(asg), ''); };
    const look = (n: string): Ref => { const f: Ref = (x) => {
      const s = x.sc.find(n); if (s) return s.v.get(n); const g = x.e.global && x.e.global(n, x); if (g !== undefined) return g; if (Object.hasOwn(VAR, n)) return VAR[n](x); const b = built(FN, n); if (b) return b; if (n === 'thisLayer') return new Clip(null);
      return bad('「' + n + '」という名前はありません'); }; f.id = n; f.set = (x, v) => { const s = x.sc.find(n); if (s) s.v.set(n, v); else { if (Object.hasOwn(VAR, n)) bad('「' + n + '」には代入できません'); let t = x.sc; while (t.up) t = t.up; t.v.set(n, v); } }; return f; };
    const prim = (): Ref => {
      const t = L[i];
      if (t.k === 'n') { i++; const v = Number(t.v); return () => v; }
      if (t.k === 's') { i++; return () => t.v; } if (t.k === 'r') { i++; return () => t.x; }
      if (t.k === 't') { i++; const [q, e] = t.x as [string[], string[]], fs = e.map((s) => deep(() => unit(lex(s), true) as Fn)); return (x) => cap(q.reduce((a, s, j) => a + str(fs[j - 1](x), x) + s)); }
      if (t.k === 'o' && arrowAt()) return arrow();
      if (eat('(')) { const e = deep(expr); need(')'); return (x) => e(x); }
      if (eat('[')) return deep(() => list(']'));
      if (eat('{')) { const o: [Fn, Fn][] = []; while (!eat('}')) { const q = L[i]; if (eat('[')) { const k = deep(asg); need(']'); need(':'); o.push([k, deep(asg)]); } else { if (q.k === 'e') bad('「}」が足りません'); if (q.k === 'o') bad('「' + q.v + '」の位置が正しくありません'); i++; if (is('(')) { i++; const ps = params(); o.push([() => q.v, mkFn(ps, block(), null, q.v)]); } else o.push([() => q.v, eat(':') ? deep(asg) : look(q.v)]); } if (!is('}')) need(','); } return (x) => { const r = new Obj(); o.forEach(([k, v]) => r.m.set(str(k(x), x), v(x))); return r; }; }
      if (t.k === 'i') {
        if (arrowAt()) return arrow();
        if (t.v === 'true' || t.v === 'false' || t.v === 'null') { i++; const v = t.v === 'null' ? null : t.v === 'true'; return () => v; }
        if (kw('function')) { const n = is('(') ? '' : name(); need('('); const ps = params(); return mkFn(ps, block(), null, n); }
        if (kw('new')) { if (!word('Array')) bad('「new ' + L[i].v + '」は使用できません'); return prim(); }
        if (Object.hasOwn(NS, t.v) && L[i + 1].k === 'o' && L[i + 1].v === '.' && L[i + 2].k === 'i') { const ns = NS[t.v], n = L[i + 2].v; i += 3; return (x) => { const r = ns(n, x); return r === undefined ? bad('「' + t.v + '.' + n + '」は使用できません') : r; }; }
        const n = name(); if (/^(value|velocity|speed|thisProperty|wiggle|temporalWiggle|smooth|loop.*|(value|velocity|speed)AtTime|key|nearestKey)$/.test(n)) info.value = true; if (n === 'audio') info.audio = true;
        /* 参照先のクリップ（先読みのコマを作り直すため）。文字で直接書いてあるとき以外は、計算するまで決まらない */
        if (n === 'parent' || n === 'hasParent') info.dyn = true; if (n === 'clip' && is('(')) { if (L[i + 1].k === 's') refs(L[i + 1].v); else info.dyn = true; } return look(n);
      }
      return bad(t.k === 'e' ? '式が途中で終わっています' : '「' + t.v + '」の位置が正しくありません');
    };
    const refs = (v: string) => { if (!info.refs.includes(v)) info.refs.push(v); };
    const post = (): Ref => {
      let a: Ref = prim();
      for (;;) {
        const opt = is('?.');
        if (opt || is('.')) {
          i++; if (!(opt && (is('(') || is('[')))) { const t = L[i++]; if (t.k !== 'i') bad('「.」の後ろに名前が必要です'); const n = t.v, b = a; if (BAN.includes(n)) bad('「' + n + '」は使用できません'); if (n === 'layer' && is('(')) { if (L[i + 1].k === 's') refs(L[i + 1].v); else info.dyn = true; } if (n === 'parent') info.dyn = true;
            a = (x) => { const o = b(x); return opt && un(o, x) == null ? undefined : member(o, n, x); }; a.set = (x, v) => { const o = b(x); if (o instanceof Obj) o.m.set(n, v); else bad('「.' + n + '」には代入できません'); }; continue; }
        }
        if (is('(') ) { i++; const g = deep(() => list(')')), b = a; a = (x) => { const f = b(x); return opt && f == null ? undefined : run(f, g(x), x); }; continue; }
        if (is('[') ) { i++; const k = deep(expr), b = a; need(']'); a = (x) => { const o = b(x); return opt && un(o, x) == null ? undefined : index(o, k(x), x); }; a.set = (x, v) => { const o = b(x), q = un(k(x), x); if (Array.isArray(o)) { const j = num(q, x); if (!(j >= 0 && j < LEN)) bad('配列の番号が正しくありません'); o[j | 0] = v; } else if (o instanceof Obj) o.m.set(str(q, x), v); else bad('この値は書き換えられません。一度 let で配列を作ってください（例：let p = [value[0], value[1]];）'); }; continue; }
        if ((is('++') || is('--')) && !L[i].nl) { const d = L[i++].v === '++' ? 1 : -1, b = a; if (!b.set) bad('「++」「--」は、名前の後ろに書きます'); a = (x) => { const v = num(b(x), x); b.set!(x, v + d); return v; }; continue; }
        return a;
      }
    };
    const unary = (): Ref => deep(() => {
      if (L[i].k === 'o') { const o = L[i].v;
        if (o === '-') { i++; const a = unary(); return (x: Ctx) => { const v = un(a(x), x); return Array.isArray(v) ? v.map((q) => -num(q, x)) : -num(v, x); }; } if (o === '+') { i++; const a = unary(); return (x: Ctx) => num(a(x), x); } if (o === '!') { i++; const a = unary(); return (x: Ctx) => !truthy(a(x), x); } if (o === '~') { i++; const a = unary(); return (x: Ctx) => ~num(a(x), x); }
        if (o === '++' || o === '--') { i++; const a = unary(); if (!a.set) bad('「' + o + '」は、名前に付けます'); return (x: Ctx) => { const v = num(a(x), x) + (o === '++' ? 1 : -1); a.set!(x, v); return v; }; } }
      if (kw('typeof')) { const a = unary(); return (x: Ctx) => { let v: Val; try { v = un(a(x), x); } catch { return 'undefined'; } return v instanceof Func ? 'function' : v === null ? 'object' : typeof v; }; }
      const a = post(); if (eat('**')) { const b = unary(); return (x: Ctx) => arith('**', a(x), b(x), x); } return a;
    });
    const LV: [string[], (o: string, a: Fn, b: Fn) => Fn][] = [
      [['??'], (_o, a, b) => (x) => { const v = a(x); return v == null ? b(x) : v; }], [['||'], (_o, a, b) => (x) => { const v = a(x); return truthy(v, x) ? v : b(x); }], [['&&'], (_o, a, b) => (x) => { const v = a(x); return truthy(v, x) ? b(x) : v; }],
      ...[['|'], ['^'], ['&']].map((q) => [q, (o: string, a: Fn, b: Fn) => (x: Ctx) => arith(o, a(x), b(x), x)] as [string[], (o: string, a: Fn, b: Fn) => Fn]),
      [['==', '!=', '===', '!=='], (o, a, b) => (x) => same(a(x), b(x), o.length === 3, x) === (o[0] === '=')], [['<', '>', '<=', '>='], (o, a, b) => (x) => less(o, a(x), b(x), x)],
      ...[['<<', '>>', '>>>'], ['+', '-'], ['*', '/', '%']].map((q) => [q, (o: string, a: Fn, b: Fn) => (x: Ctx) => arith(o, a(x), b(x), x)] as [string[], (o: string, a: Fn, b: Fn) => Fn]),
    ];
    const lev = (n: number): Ref => { if (n === LV.length) return unary(); let a = lev(n + 1); while (L[i].k === 'o' && LV[n][0].includes(L[i].v)) { const o = L[i++].v; a = LV[n][1](o, a, lev(n + 1)); } return a; };
    const asg = (): Fn => {
      const a = lev(0);
      if (eat('?')) { const p = deep(asg); need(':'); const q = deep(asg); return (x) => (truthy(a(x), x) ? p(x) : q(x)); }
      const t = L[i]; if (t.k !== 'o' || !/^(=|\+=|-=|\*=|\/=|%=|\*\*=|<<=|>>=|>>>=|&&=|\|\|=|\?\?=)$/.test(t.v)) return a;
      if (!a.set) bad('「' + t.v + '」の左には、名前を書きます'); i++; const b = deep(asg), o = t.v.slice(0, -1);
      return (x) => { let v: Val; if (!o) v = b(x); else { const c = a(x); if (o === '&&' || o === '||' || o === '??') { if (o === '&&' ? !truthy(c, x) : o === '||' ? truthy(c, x) : c != null) return c; v = b(x); } else v = arith(o, c, b(x), x); } a.set!(x, v); return v; };
    };
    const expr = (): Fn => { let a = asg(); while (eat(',')) { const p = a, q = asg(); a = (x) => { p(x); return q(x); }; } return a; };
    /* 文。最後に計算した値（x.last）が、項目の値になる */
    const seq = (o: St[]): St => (x) => { for (const s of o) { const r = s(x); if (r) return r; } return undefined; };
    const scoped = (s: St): St => (x) => { const sv = x.sc; x.sc = new Scope(sv, false); try { return s(x); } finally { x.sc = sv; } };
    /* function の宣言は、書いた場所より前でも使えるように先に置く */
    const body = (close: boolean): St[] => { const f: St[] = [], o: St[] = []; while (close ? !eat('}') : L[i].k !== 'e') { if (L[i].k === 'e') bad('「}」が足りません'); const d = word('function') && L[i + 1].k === 'i'; (d ? f : o).push(deep(stat)); } return f.concat(o); };
    const block = (): St => { need('{'); return scoped(seq(body(true))); };
    const one1 = (): St => (is('{') ? block() : deep(stat));
    const decl = (): St => { const v = L[i++].v === 'var', o: [Pat, Fn | null][] = []; do { const p = patNoDef(), e = eat('=') ? deep(asg) : null; o.push([p, e]); } while (eat(',')); return (x) => { let s = x.sc; if (v) while (!s.fn && s.up) s = s.up; for (const [p, e] of o) p(x, e ? e(x) : undefined, s); return undefined; }; };
    const patNoDef = (): Pat => { if (is('[') || is('{')) { /* [a, b] = … の「=」は、宣言のほうで読む */ const at = i; let d = 0, j = at; for (; L[j].k !== 'e'; j++) if (L[j].k === 'o') { if (/^[[{(]$/.test(L[j].v)) d++; else if (/^[\]})]$/.test(L[j].v) && !--d) break; } const eq = L[j + 1]; if (eq && eq.v === '=') { L[j + 1] = { ...eq, k: 'e', v: '' }; const p = pat(); L[j + 1] = eq; return p; } return pat(); } const n = name(); return (_x, v, s) => { s.v.set(n, v); }; };
    const isDecl = () => word('var') || word('let') || word('const');
    const loopB = (x: Ctx, s: St): undefined | Ret | typeof BRK => { tick(x, 3); const r = s(x); return r === CNT ? undefined : (r as any); };
    const stat = (): St => {
      if (eat(';')) return () => undefined; if (is('{')) return block();
      if (isDecl()) { const d = decl(); end(); return d; }
      if (word('function') && L[i + 1].k === 'i') { i++; const n = name(); need('('); const ps = params(), f = mkFn(ps, block(), null, n); return (x) => { x.sc.v.set(n, f(x)); return undefined; }; }
      if (kw('if')) { need('('); const c = expr(); need(')'); const a = one1(); let b: St | null = null; if (is(';') && L[i + 1].k === 'i' && L[i + 1].v === 'else') i++; if (kw('else')) b = one1(); return (x) => (truthy(c(x), x) ? a(x) : b ? b(x) : undefined); }
      if (kw('return')) { const e = is(';') || is('}') || L[i].k === 'e' || L[i].nl ? null : expr(); end(); return (x) => new Ret(e ? e(x) : undefined); }
      if (kw('break')) { end(); return () => BRK; } if (kw('continue')) { end(); return () => CNT; }
      if (kw('throw')) { const e = expr(); end(); return (x) => bad(str(e(x), x)); }
      if (kw('while')) { need('('); const c = expr(); need(')'); const s = one1(); return (x) => { while (truthy(c(x), x)) { const r = loopB(x, s); if (r === BRK) break; if (r) return r; } return undefined; }; }
      if (kw('do')) { const s = one1(); if (!kw('while')) bad('「while」が足りません'); need('('); const c = expr(); need(')'); eat(';'); return (x) => { do { const r = loopB(x, s); if (r === BRK) break; if (r) return r; } while (truthy(c(x), x)); return undefined; }; }
      if (kw('for')) {
        need('('); const d = isDecl(); let j = i, k = 0; for (; L[j].k !== 'e'; j++) { if (L[j].k === 'o' && /^[([{]$/.test(L[j].v)) k++; if (L[j].k === 'o' && /^[)\]}]$/.test(L[j].v) && k-- === 0) break; if (!k && L[j].k === 'i' && (L[j].v === 'of' || L[j].v === 'in')) break; }
        if (L[j].k === 'i') { if (d) i++; const p = pat(), ofs = L[i++].v === 'of', e = expr(); need(')'); const s = one1();
          return scoped((x) => { const v = un(e(x), x), A = ofs ? (typeof v === 'string' ? Array.from(v) : Array.isArray(v) ? v.slice() : bad('for … of には配列を書きます')) : v instanceof Obj ? [...v.m.keys()] : Object.keys(Array.isArray(v) || typeof v === 'string' ? v : bad('for … in には配列かオブジェクトを書きます')); for (const q of A) { const sv = x.sc; x.sc = new Scope(sv, false); p(x, q, x.sc); const r = loopB(x, s); x.sc = sv; if (r === BRK) break; if (r) return r; } return undefined; }); }
        const a: St = is(';') ? () => undefined : d ? decl() : ((e: Fn): St => (x) => { e(x); return undefined; })(expr()); need(';'); const c = is(';') ? null : expr(); need(';'); const n = is(')') ? null : expr(); need(')'); const s = one1();
        return scoped((x) => { a(x); for (; !c || truthy(c(x), x); n && n(x)) { const r = loopB(x, s); if (r === BRK) break; if (r) return r; } return undefined; });
      }
      if (kw('switch')) { need('('); const v = expr(); need(')'); need('{'); const cs: [Fn | null, St[]][] = []; while (!eat('}')) { const c = kw('case') ? expr() : kw('default') ? null : bad('switch の中には case を書きます'); need(':'); const o: St[] = []; while (!word('case') && !word('default') && !is('}')) { if (L[i].k === 'e') bad('「}」が足りません'); o.push(deep(stat)); } cs.push([c, o]); }
        return scoped((x) => { const q = v(x); let j = cs.findIndex(([c]) => c && same(q, c(x), true, x)); if (j < 0) j = cs.findIndex(([c]) => !c); for (; j >= 0 && j < cs.length; j++) { const r = seq(cs[j][1])(x); if (r === BRK) return undefined; if (r) return r; } return undefined; }); }
      if (kw('try')) { const a = block(); let n = '', b: St | null = null, f: St | null = null; if (kw('catch')) { if (eat('(')) { n = name(); need(')'); } b = block(); } if (kw('finally')) f = block(); if (!b && !f) bad('try の後ろに catch が必要です');
        /* 計算の上限に達したときは、catch でも続けない */
        return (x) => { const sc = x.sc, dp = x.dep; let r: any; try { r = a(x); } catch (e) { if (!b || !(e instanceof ExprError) || x.n > LIMIT) throw e; x.dep = dp; x.sc = new Scope(sc, false); if (n) { const o = new Obj(); o.m.set('message', e.message); o.m.set('toString', new Func(() => e.message)); x.sc.v.set(n, o); } r = b(x); } finally { x.sc = sc; } return (f && f(x)) || r; }; }
      const e = expr(); end(); return (x) => { const v = e(x); if (v !== undefined) x.last = v; return undefined; };
    };
    if (one) { const e = expr(); if (L[i].k !== 'e') bad('「${ }」の中の書き方が正しくありません'); return e; }
    return body(false);
  };
  const P = unit(lex(src), false) as St[]; if (!P.length) bad('式が空です');
  const val = (e: ExprEnv): Val => {
    const x: Ctx = { e, T: e.T, sc: new Scope(null, true), rn: 0, sd: 0, still: false, n: 0, dep: 0, last: undefined, self: new Prop('この項目', (t) => e.raw(t), () => e.keys()) };
    for (const s of P) { const r = s(x); if (r instanceof Ret) { x.last = r.v; break; } if (r) bad('break・continue は、くり返しの中に書きます'); }
    const v = un(x.last, x); if (v === undefined) bad('最後に、値になる式が必要です'); return Array.isArray(v) ? v.map((q) => un(q, x)) : v;
  };
  return { ...info, val, run(e) { const v = val(e), q = Array.isArray(v) ? v[0] : v, n = typeof q === 'boolean' ? +q : typeof q === 'string' && q.trim() !== '' ? Number(q) : q; if (q instanceof Func || q instanceof Host || q instanceof Obj) num(q, { e } as Ctx); return typeof n === 'number' && Number.isFinite(n) ? n : bad('計算の結果が数値になりません（0 での割り算など）'); } };
}
/** 貼り付け・複製したクリップの式：参照しているクリップの id を、新しい id に直す */
export function reref(src: string, re: Record<string, string>): string {
  return src.replace(/(clip\(\s*)(["'])([^"'\n]*)\2/g, (m, a, q, id) => (Object.hasOwn(re, id) ? a + q + re[id] + q : m));
}
