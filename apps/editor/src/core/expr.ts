// 式（エクスプレッション）：数値の項目を、計算で決める。
// JavaScript は実行しない。ここで読み取れる計算だけができる（くり返しの命令・外への通信・画面の操作は書けない）ので、
// ほかの人が作ったプロジェクトを開いても、式が勝手に何かをすることはない。
export interface ExprEnv {
  /** タイムラインの秒 */
  T: number;
  /** 式を掛ける前の値（キーフレームの動きを含む） */
  raw(t: number): number;
  /** その項目のキーフレームの時刻（タイムラインの秒、昇順） */
  keys(): number[];
  in: number;
  out: number;
  fps: number;
  width: number;
  height: number;
  /** 乱数の種（クリップと項目で変わる） */
  seed: number;
  /** ほかの値。clip が null なら自分のクリップ。見つからないときは例外 */
  ref(clip: string | null, key: string, t: number): number;
  /** 音の大きさ 0〜1 */
  audio(t: number, smooth: number): number;
}
export class ExprError extends Error {}
const bad = (m: string): never => { throw new ExprError(m); };

/* ---------- 字句 ---------- */
type Tok = { k: 'n' | 's' | 'i' | 'o' | 'e'; v: string; p: number };
const OPS = ['===', '!==', '**', '==', '!=', '<=', '>=', '&&', '||', '+', '-', '*', '/', '%', '<', '>', '!', '?', ':', '(', ')', '[', ']', '{', '}', ',', ';', '.', '='];
function lex(s: string): Tok[] {
  const o: Tok[] = []; let i = 0;
  while (i < s.length) {
    const c = s[i], p = i, r = s.slice(i);
    let m = /^(\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(r); if (m) { i += m[0].length; continue; }
    if ((m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(r))) { o.push({ k: 'n', v: m[0], p }); i += m[0].length; continue; }
    if ((m = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(r))) { o.push({ k: 'i', v: m[0], p }); i += m[0].length; continue; }
    if ((m = /^"([^"\n]*)"|^'([^'\n]*)'/.exec(r))) { o.push({ k: 's', v: m[1] ?? m[2], p }); i += m[0].length; continue; }
    if (c === '"' || c === "'") bad('文字列が閉じられていません');
    const q = OPS.find((x) => r.startsWith(x)); if (!q) bad('使用できない文字「' + c + '」があります');
    o.push({ k: 'o', v: q as string, p }); i += (q as string).length;
  }
  o.push({ k: 'e', v: '', p: s.length }); return o;
}

/* ---------- 評価 ---------- */
class Ref { constructor(public clip: string | null, public key: string) {} }
class Obj { constructor(public clip: string | null) {} }
type Val = number | string | boolean | Ref | Obj;
interface Ctx { e: ExprEnv; T: number; v: Map<string, Val>; rn: number; sd: number; still: boolean }
type Fn = (x: Ctx) => Val;
function num(x: Ctx, v: Val | undefined): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Ref) return x.e.ref(v.clip, v.key, x.T);
  return bad(v instanceof Obj ? 'クリップの後ろに項目名がありません（例：clip("…").x）' : '数値が必要な所に、別のものがあります');
}
const truthy = (x: Ctx, v: Val) => (typeof v === 'string' ? v !== '' : num(x, v) !== 0);

const hash = (n: number): number => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** なめらかな乱数 −1〜1（整数の時刻の間をなめらかにつなぐ） */
export function smooth(t: number, seed: number): number {
  const i = Math.floor(t), f = t - i, u = f * f * f * (f * (f * 6 - 15) + 10), a = hash(i + seed * 57.31), b = hash(i + 1 + seed * 57.31);
  return (a + (b - a) * u) * 2 - 1;
}
/* キーフレームの範囲の外を、くり返しや延長でつなぐ */
function loop(x: Ctx, out: boolean, type: string, n: number): number {
  const e = x.e, K = e.keys(), T = x.T; if (K.length < 2) return e.raw(T);
  const m = n > 0 ? Math.min(Math.round(n), K.length - 1) : K.length - 1, a = out ? K[K.length - 1 - m] : K[0], b = out ? K[K.length - 1] : K[m], d = b - a;
  if (out ? T <= b : T >= a) return e.raw(T); if (!(d > 1e-6)) return e.raw(T);
  if (type === 'continue') { const h = Math.min(0.001, d / 4), p = out ? b : a, v = out ? (e.raw(b) - e.raw(b - h)) / h : (e.raw(a + h) - e.raw(a)) / h; return e.raw(p) + v * (T - p); }
  const s = out ? T - b : a - T, k = Math.floor(s / d + 1e-9), r = Math.max(0, s - k * d);
  if (type === 'pingpong') return e.raw(out ? (k % 2 ? a + r : b - r) : k % 2 ? b - r : a + r);
  const v = e.raw(out ? a + r : b - r);
  if (type === 'offset') return v + (out ? 1 : -1) * (k + 1) * (e.raw(b) - e.raw(a));
  if (type !== 'cycle') bad('くり返し方は "cycle"・"pingpong"・"offset"・"continue" から選びます');
  return v;
}
function remap(f: (u: number) => number) {
  return (a: number[]) => {
    const [t, t0, t1, v0, v1] = a.length >= 5 ? a : [a[0], 0, 1, a[1], a[2]];
    if (t0 === t1) return t < t0 ? v0 : v1;
    return v0 + (v1 - v0) * f(Math.max(0, Math.min(1, (t - t0) / (t1 - t0))));
  };
}
/* 数だけを受け取る関数：[引数の最少, 最多, 計算] */
const F: Record<string, [number, number, (a: number[]) => number]> = {
  abs: [1, 1, (a) => Math.abs(a[0])], floor: [1, 1, (a) => Math.floor(a[0])], ceil: [1, 1, (a) => Math.ceil(a[0])], sign: [1, 1, (a) => Math.sign(a[0])], trunc: [1, 1, (a) => Math.trunc(a[0])],
  round: [1, 2, (a) => { const p = 10 ** Math.round(a[1] || 0); return Math.round(a[0] * p) / p; }], sqrt: [1, 1, (a) => Math.sqrt(a[0])], pow: [2, 2, (a) => a[0] ** a[1]], exp: [1, 1, (a) => Math.exp(a[0])], log: [1, 1, (a) => Math.log(a[0])],
  sin: [1, 1, (a) => Math.sin(a[0])], cos: [1, 1, (a) => Math.cos(a[0])], tan: [1, 1, (a) => Math.tan(a[0])], asin: [1, 1, (a) => Math.asin(a[0])], acos: [1, 1, (a) => Math.acos(a[0])], atan: [1, 1, (a) => Math.atan(a[0])], atan2: [2, 2, (a) => Math.atan2(a[0], a[1])],
  min: [1, 20, (a) => Math.min(...a)], max: [1, 20, (a) => Math.max(...a)], hypot: [1, 20, (a) => Math.hypot(...a)],
  clamp: [3, 3, (a) => Math.max(Math.min(a[1], a[2]), Math.min(Math.max(a[1], a[2]), a[0]))], mod: [2, 2, (a) => a[0] - Math.floor(a[0] / a[1]) * a[1]],
  linear: [3, 5, remap((u) => u)], ease: [3, 5, remap((u) => u * u * (3 - 2 * u))], easeIn: [3, 5, remap((u) => u * u)], easeOut: [3, 5, remap((u) => 1 - (1 - u) * (1 - u))],
  degreesToRadians: [1, 1, (a) => (a[0] * Math.PI) / 180], radiansToDegrees: [1, 1, (a) => (a[0] * 180) / Math.PI],
};
const rnd = (x: Ctx) => hash(x.e.seed * 3.7 + x.sd * 91.7 + ++x.rn * 13.3 + (x.still ? 0 : Math.round(x.T * 1000) * 0.617));
/* 時刻や項目を使う関数 */
const G: Record<string, [number, number, (x: Ctx, a: Val[]) => number]> = {
  wiggle: [2, 5, (x, a) => {
    const [f, amp] = [num(x, a[0]), num(x, a[1])], oc = Math.max(1, Math.min(8, Math.round(a[2] == null ? 1 : num(x, a[2])))), mu = a[3] == null ? 0.5 : num(x, a[3]), t = a[4] == null ? x.T : num(x, a[4]);
    let s = 0, k = 1, q = f; for (let i = 0; i < oc; i++) { s += smooth(t * q, x.e.seed + x.sd * 7.1 + i * 3.3) * k; k *= mu; q *= 2; } return x.e.raw(x.T) + s * amp; }],
  noise: [1, 1, (x, a) => smooth(num(x, a[0]), x.e.seed + x.sd * 7.1)],
  random: [0, 2, (x, a) => { const r = rnd(x); return a.length > 1 ? num(x, a[0]) + (num(x, a[1]) - num(x, a[0])) * r : a.length ? num(x, a[0]) * r : r; }],
  seedRandom: [1, 2, (x, a) => { x.sd = num(x, a[0]); x.still = a[1] == null ? false : truthy(x, a[1]); x.rn = 0; return 0; }],
  loopOut: [0, 2, (x, a) => loop(x, true, a[0] == null ? 'cycle' : String(a[0]), a[1] == null ? 0 : num(x, a[1]))],
  loopIn: [0, 2, (x, a) => loop(x, false, a[0] == null ? 'cycle' : String(a[0]), a[1] == null ? 0 : num(x, a[1]))],
  valueAtTime: [1, 1, (x, a) => x.e.raw(num(x, a[0]))],
  velocityAtTime: [1, 1, (x, a) => { const t = num(x, a[0]); return (x.e.raw(t + 0.005) - x.e.raw(t - 0.005)) / 0.01; }],
  posterizeTime: [1, 1, (x, a) => { const f = num(x, a[0]); if (f > 0) x.T = Math.floor(x.T * f + 1e-6) / f; return 0; }],
  timeToFrames: [0, 1, (x, a) => Math.round((a[0] == null ? x.T : num(x, a[0])) * x.e.fps)],
  framesToTime: [1, 1, (x, a) => num(x, a[0]) / x.e.fps],
  key: [1, 1, (x, a) => { const K = x.e.keys(), i = Math.round(num(x, a[0])) - 1; if (!(i >= 0 && i < K.length)) bad((i + 1) + ' 番目のキーフレームがありません'); return K[i]; }],
  audio: [0, 1, (x, a) => x.e.audio(x.T, a[0] == null ? 0.15 : Math.max(0.01, num(x, a[0])))],
};
const V: Record<string, (x: Ctx) => number> = {
  time: (x) => x.T, value: (x) => x.e.raw(x.T), inPoint: (x) => x.e.in, outPoint: (x) => x.e.out, duration: (x) => x.e.out - x.e.in, frame: (x) => Math.round(x.T * x.e.fps), fps: (x) => x.e.fps,
  width: (x) => x.e.width, height: (x) => x.e.height, numKeys: (x) => x.e.keys().length, velocity: (x) => G.velocityAtTime[2](x, [x.T]), PI: () => Math.PI, E: () => Math.E,
};
/** 使える名前（入力の助け・説明に使う） */
export const EXPR_NAMES = Object.keys(V).concat(Object.keys(F), Object.keys(G), ['clip', 'thisLayer', 'true', 'false']);

/* ---------- 構文 ---------- */
export interface Expr { run(e: ExprEnv): number; refs: string[]; value: boolean; audio: boolean }
const MAX = 4000, CACHE = new Map<string, Expr | ExprError>();
/** 式を読み取る。書き方の誤りは ExprError */
export function compile(src: string): Expr {
  let r = CACHE.get(src);
  if (!r) { try { r = parse(src); } catch (e) { r = e instanceof ExprError ? e : new ExprError('式を読み取れません'); } if (CACHE.size > 500) CACHE.clear(); CACHE.set(src, r); }
  if (r instanceof ExprError) throw r; return r;
}
function parse(src: string): Expr {
  if (src.length > MAX) bad('式が長すぎます（' + MAX + ' 文字まで）');
  const L = lex(src), refs: string[] = [], names = new Set<string>(); let i = 0, dep = 0, usesV = false, usesA = false;
  const is = (v: string) => L[i].k === 'o' && L[i].v === v, eat = (v: string) => (is(v) ? (i++, true) : false), word = (v: string) => L[i].k === 'i' && L[i].v === v;
  const need = (v: string) => { if (!eat(v)) bad(L[i].k === 'e' ? '「' + v + '」が足りません' : '「' + L[i].v + '」の前に「' + v + '」が必要です'); };
  const deep = <A,>(f: () => A): A => { if (++dep > 60) bad('かっこの入れ子が深すぎます'); const r = f(); dep--; return r; };
  const bin = (ops: string[], next: () => Fn, mk: (o: string, a: Fn, b: Fn) => Fn) => (): Fn => { let a = next(); while (L[i].k === 'o' && ops.includes(L[i].v)) { const o = L[i++].v; a = mk(o, a, next()); } return a; };
  const args = (): Fn[] => { const o: Fn[] = []; if (eat(')')) return o; do o.push(expr()); while (eat(',')); need(')'); return o; };
  const call = (n: string, a: Fn[]): Fn => {
    const f = Object.hasOwn(F, n) ? F[n] : null, g = Object.hasOwn(G, n) ? G[n] : null, d = f || g; if (!d) return bad('「' + n + '」という関数はありません');
    if (a.length < d[0] || a.length > d[1]) bad(n + ' に渡す値の数が違います');
    if (/^(wiggle|loop|valueAt|velocity)/.test(n)) usesV = true; if (n === 'audio') usesA = true;
    return f ? (x) => f[2](a.map((q) => num(x, q(x)))) : (x) => g![2](x, a.map((q) => q(x)));
  };
  const prim = (): Fn => {
    const t = L[i++];
    if (t.k === 'n') { const v = +t.v; return () => v; }
    if (t.k === 's') return () => t.v;
    if (t.k === 'o' && t.v === '(') { const e = deep(expr); need(')'); return e; }
    if (t.k === 'i') {
      let n = t.v; if (n === 'true' || n === 'false') return () => n === 'true';
      if (n === 'Math') { need('.'); n = L[i++].v; if (n === 'random') n = 'random'; if (is('(')) { i++; return call(n, args()); } if (n !== 'PI' && n !== 'E') bad('「Math.' + n + '」は使用できません'); return V[n]; }
      if (n === 'clip' && is('(')) { i++; const s = L[i++]; if (s.k !== 's') bad('clip には、クリップを " で囲んで書きます'); need(')'); if (!refs.includes(s.v)) refs.push(s.v); return () => new Obj(s.v); }
      if (n === 'thisLayer') return () => new Obj(null);
      if (is('(')) { i++; return call(n, deep(args)); }
      if (names.has(n)) return (x) => x.v.get(n) ?? bad('「' + n + '」に値が入っていません');
      if (Object.hasOwn(V, n)) { if (n === 'value' || n === 'velocity') usesV = true; return V[n]; }
      return bad('「' + n + '」という名前はありません');
    }
    return bad(t.k === 'e' ? '式が途中で終わっています' : '「' + t.v + '」の位置が正しくありません');
  };
  const post = (): Fn => {
    let a = prim();
    for (;;) {
      if (eat('.')) {
        const n = L[i++]; if (n.k !== 'i') bad('「.」の後ろに名前が必要です');
        if (is('(')) {
          i++; const g = args();
          if (n.v !== 'at' && n.v !== 'valueAtTime' || g.length !== 1) bad('「.' + n.v + '( )」は使用できません');
          const b = a; a = (x) => { const r = b(x); return r instanceof Ref ? x.e.ref(r.clip, r.key, num(x, g[0](x))) : bad('「.at( )」は、ほかの値の後ろに書きます'); }; continue;
        }
        const b = a; a = (x) => { const o = b(x); return o instanceof Obj ? new Ref(o.clip, n.v) : bad('「.' + n.v + '」は使用できません'); }; continue;
      }
      if (eat('[')) { const s = L[i++]; if (s.k !== 's') bad('[ ] の中は、項目名を " で囲んで書きます'); need(']'); const b = a; a = (x) => { const o = b(x); return o instanceof Obj ? new Ref(o.clip, s.v) : bad('[ ] は、クリップの後ろに書きます'); }; continue; }
      return a;
    }
  };
  const un = (): Fn => deep(() => { if (eat('-')) { const a = un(); return (x: Ctx) => -num(x, a(x)); } if (eat('+')) { const a = un(); return (x: Ctx) => num(x, a(x)); } if (eat('!')) { const a = un(); return (x: Ctx) => !truthy(x, a(x)); }
    const a = post(); if (eat('**')) { const b = un(); return (x: Ctx) => num(x, a(x)) ** num(x, b(x)); } return a; });
  const ar = (o: string, a: Fn, b: Fn): Fn => o === '+' ? (x) => num(x, a(x)) + num(x, b(x)) : o === '-' ? (x) => num(x, a(x)) - num(x, b(x)) : o === '*' ? (x) => num(x, a(x)) * num(x, b(x)) : o === '/' ? (x) => num(x, a(x)) / num(x, b(x)) : (x) => num(x, a(x)) % num(x, b(x));
  const mul = bin(['*', '/', '%'], un, ar), add = bin(['+', '-'], mul, ar);
  const cmp = bin(['<', '>', '<=', '>='], add, (o, a, b) => (x) => { const p = num(x, a(x)), q = num(x, b(x)); return o === '<' ? p < q : o === '>' ? p > q : o === '<=' ? p <= q : p >= q; });
  const eq = bin(['==', '!=', '===', '!=='], cmp, (o, a, b) => (x) => (num(x, a(x)) === num(x, b(x))) === (o[0] === '='));
  const and = bin(['&&'], eq, (_o, a, b) => (x) => { const v = a(x); return truthy(x, v) ? b(x) : v; }), or = bin(['||'], and, (_o, a, b) => (x) => { const v = a(x); return truthy(x, v) ? v : b(x); });
  const expr = (): Fn => deep(() => { const c = or(); if (!eat('?')) return c; const a = expr(); need(':'); const b = expr(); return (x: Ctx) => (truthy(x, c(x)) ? a(x) : b(x)); });
  const sub = (v: Val, x: Ctx): Val => (v instanceof Ref ? num(x, v) : v);
  /* 文。最後に計算した値が、項目の値になる */
  type St = (x: Ctx) => Val | undefined;
  const block = (): St => { if (!eat('{')) return stat(); const o: St[] = []; while (!eat('}')) { if (L[i].k === 'e') bad('「}」が足りません'); o.push(stat()); } return (x) => { let r: Val | undefined; o.forEach((s) => { const v = s(x); if (v !== undefined) r = v; }); return r; }; };
  const stat = (): St => deep(() => {
    if (eat(';')) return () => undefined;
    if (word('if')) { i++; need('('); const c = expr(); need(')'); const a = block(); let b: St | null = null; if (word('else')) { i++; b = block(); } return (x: Ctx) => (truthy(x, c(x)) ? a(x) : b ? b(x) : undefined); }
    const dec = word('var') || word('let') || word('const'); if (dec) i++;
    if (L[i].k === 'i' && L[i + 1].k === 'o' && L[i + 1].v === '=') {
      const n = L[i].v; if (EXPR_NAMES.includes(n) || n === 'Math') bad('「' + n + '」は、名前に使用できません'); if (!dec && !names.has(n)) bad('「' + n + '」の前に let が必要です');
      i += 2; const e = expr(); end(); names.add(n); return (x: Ctx) => { const v = sub(e(x), x); x.v.set(n, v); return dec ? undefined : v; };
    }
    if (dec) bad('let の書き方が正しくありません（例：let a = 10;）');
    const e = expr(); end(); return (x: Ctx) => e(x);
  });
  const end = () => { if (eat(';') || L[i].k === 'e' || is('}')) return; if (!/\n/.test(src.slice(L[i - 1].p, L[i].p))) bad('「' + L[i].v + '」の前に、計算の記号か「;」が必要です'); };
  const P: St[] = []; while (L[i].k !== 'e') P.push(stat());
  if (!P.length) bad('式が空です');
  return { refs, value: usesV, audio: usesA, run(e) {
    const x: Ctx = { e, T: e.T, v: new Map(), rn: 0, sd: 0, still: false }; let r: Val | undefined; P.forEach((s) => { const v = s(x); if (v !== undefined) r = v; });
    if (r === undefined) bad('最後に、値になる式が必要です'); const v = num(x, r); return Number.isFinite(v) ? v : bad('計算の結果が数値になりません（0 での割り算など）');
  } };
}
/** 貼り付け・複製したクリップの式：参照しているクリップの id を、新しい id に直す */
export function reref(src: string, re: Record<string, string>): string {
  return src.replace(/(clip\(\s*)(["'])([^"'\n]*)\2/g, (m, a, q, id) => (re[id] ? a + q + re[id] + q : m));
}
