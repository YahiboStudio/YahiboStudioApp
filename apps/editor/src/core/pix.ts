// 画素ごとのエフェクトの式。1 つの式から、プレビュー用（WebGL2 の GLSL）・書き出し用（FFmpeg の geq）・
// WebGL2 が使えないとき用（JavaScript）の 3 つを作る。同じ式から作るので、プレビューと書き出しの見た目がそろう。
//
// 式で使える名前：x・y（絵の左上からの px。画素の真ん中）、w・h（絵の大きさ）、k（1080p に対する倍率）、t（クリップの頭からの秒）、
//   PI、エフェクトの値（vals の名前）、v で決めた変数。
// 絵の色は R(x,y)・G(x,y)・B(x,y)・A(x,y)（0〜1）。結果は r・g・b・a（0〜1）。
// pre が true なら、色に不透明度を掛けた絵で計算する（絵をずらす・混ぜるときに、透明なところの黒がにじまない）。

export interface PixSpec {
  /** 位置をずらすだけのもの：絵の外を透明にするか（書き出しは fastGeq.ts の remap を使う） */
  warp?: 'cut' | 'full';
  /** 書き出しで使う途中の値（1 枚の明るさの絵にするもの。fastGeq.ts） */
  ex?: Record<string, string>;
  pre?: boolean;
  /** 変数（書いた順に計算する） */
  v?: [string, string][];
  r: string;
  g: string;
  b: string;
  a: string;
}

type Node =
  | { k: 'n'; v: number }
  | { k: 'id'; s: string }
  | { k: 'raw'; s: string }
  | { k: 'op'; o: string; a: Node; b: Node }
  | { k: 'fn'; f: string; a: Node[] };

const num = (v: number): Node => ({ k: 'n', v });

/** 式を読む */
export function parse(src: string): Node {
  const tk = src.match(/\d+\.?\d*(?:e-?\d+)?|\.\d+|[A-Za-z_]\w*|[-+*/(),<>]/g) || [];
  let i = 0;
  const eat = (c: string) => {
    if (tk[i] !== c) throw new Error(`式の誤り：${src}（${i} 番目に ${c} がない）`);
    i++;
  };
  function cmp(): Node {
    const a = add();
    if (tk[i] === '<' || tk[i] === '>') {
      const o = tk[i++];
      return { k: 'fn', f: o === '<' ? 'lt' : 'gt', a: [a, add()] };
    }
    return a;
  }
  function add(): Node {
    let a = mul();
    while (tk[i] === '+' || tk[i] === '-') a = { k: 'op', o: tk[i++], a, b: mul() };
    return a;
  }
  function mul(): Node {
    let a = un();
    while (tk[i] === '*' || tk[i] === '/') a = { k: 'op', o: tk[i++], a, b: un() };
    return a;
  }
  function un(): Node {
    if (tk[i] === '-') {
      i++;
      return { k: 'op', o: '-', a: num(0), b: un() };
    }
    const c = tk[i++];
    if (c === '(') {
      const e = cmp();
      eat(')');
      return e;
    }
    if (c == null) throw new Error('式の誤り：' + src);
    if (/^[\d.]/.test(c)) return num(+c);
    if (tk[i] === '(') {
      i++;
      const a: Node[] = [];
      while (tk[i] !== ')') {
        a.push(cmp());
        if (tk[i] === ',') i++;
        else if (tk[i] !== ')') throw new Error('式の誤り：' + src);
      }
      eat(')');
      return { k: 'fn', f: c, a };
    }
    return { k: 'id', s: c };
  }
  const e = cmp();
  if (i < tk.length) throw new Error('式の誤り：' + src);
  return e;
}

const FN: Record<string, (...a: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  sqrt: (v) => Math.sqrt(Math.max(0, v)),
  exp: Math.exp,
  abs: Math.abs,
  floor: Math.floor,
  fract: (v) => v - Math.floor(v),
  pow: (a, b) => Math.pow(a, b),
  atan2: Math.atan2,
  hypot: (a, b) => Math.sqrt(a * a + b * b),
  mod: (a, b) => a - Math.floor(a / b) * b,
  min: Math.min,
  max: Math.max,
  clamp: (v, a, b) => Math.min(Math.max(v, a), b),
  lt: (a, b) => (a < b ? 1 : 0),
  gt: (a, b) => (a > b ? 1 : 0),
  if: (c, a, b) => (c > 0.5 ? a : b),
};
/** ほかの関数で表すもの：ss 0〜1 をなめらかに、hash 番号 → 決まった乱数（0〜1）、mix、ins 絵の中なら 1（縁は 1px でなめらか） */
const MAC: Record<string, [string[], string]> = {
  ss: [['e'], '0.5-0.5*cos(PI*clamp(e,0,1))'],
  hash: [['e'], 'fract(43.7585*sin(6.2831853*fract((e)*0.618034+0.137)))'],
  mix: [['p', 'q', 'e'], '(p)*(1-(e))+(q)*(e)'],
  ins: [['p', 'q'], 'clamp((p)+0.5,0,1)*clamp(w-(p)+0.5,0,1)*clamp((q)+0.5,0,1)*clamp(h-(q)+0.5,0,1)'],
};
const SAMP = ['R', 'G', 'B', 'A'];

function sub(n: Node, m: (s: string) => Node | null): Node {
  if (n.k === 'id') return m(n.s) || n;
  if (n.k === 'op') return { ...n, a: sub(n.a, m), b: sub(n.b, m) };
  if (n.k === 'fn') return { ...n, a: n.a.map((q) => sub(q, m)) };
  return n;
}
/** 置き換え（マクロ）をほどき、値の決まっているところは先に計算しておく */
function simp(n: Node, env: (s: string) => Node | null): Node {
  if (n.k === 'id') {
    if (n.s === 'PI') return num(Math.PI);
    return env(n.s) || n;
  }
  if (n.k === 'op') {
    const a = simp(n.a, env),
      b = simp(n.b, env);
    if (a.k === 'n' && b.k === 'n') return num(n.o === '+' ? a.v + b.v : n.o === '-' ? a.v - b.v : n.o === '*' ? a.v * b.v : a.v / b.v);
    if (n.o === '*' && ((a.k === 'n' && a.v === 0) || (b.k === 'n' && b.v === 0))) return num(0);
    if (n.o === '*' && a.k === 'n' && a.v === 1) return b;
    if ((n.o === '*' || n.o === '/') && b.k === 'n' && b.v === 1) return a;
    if (n.o === '+' && a.k === 'n' && a.v === 0) return b;
    if ((n.o === '+' || n.o === '-') && b.k === 'n' && b.v === 0) return a;
    return { k: 'op', o: n.o, a, b };
  }
  if (n.k === 'fn') {
    const mc = MAC[n.f];
    if (mc) {
      const at = n.a;
      return simp(
        sub(parse(mc[1]), (s) => {
          const i = mc[0].indexOf(s);
          return i < 0 ? null : at[i];
        }),
        env,
      );
    }
    const a = n.a.map((q) => simp(q, env));
    if (n.f === 'if' && a[0].k === 'n') return a[0].v > 0.5 ? a[1] : a[2];
    if (FN[n.f] && a.every((q) => q.k === 'n')) return num(FN[n.f](...a.map((q) => (q as { v: number }).v)));
    if (!FN[n.f] && SAMP.indexOf(n.f) < 0) throw new Error('知らない関数：' + n.f);
    return { k: 'fn', f: n.f, a };
  }
  return n;
}
function count(n: Node, m: Record<string, number>): void {
  if (n.k === 'id') m[n.s] = (m[n.s] || 0) + 1;
  else if (n.k === 'op') count(n.a, m), count(n.b, m);
  else if (n.k === 'fn') n.a.forEach((q) => count(q, m));
}

export type Prog = { pre: boolean; v: [string, Node][]; out: Node[] };
/** 値（数、または時刻の式 raw）を入れて、計算の順に並べる */
export function build(sp: PixSpec, vals: (name: string) => number | { raw: string } | null): Prog {
  const known: Record<string, Node> = {};
  const env = (s: string): Node | null => {
    if (known[s]) return known[s];
    const v = vals(s);
    return v == null ? null : typeof v === 'number' ? num(v) : { k: 'raw', s: v.raw };
  };
  const v: [string, Node][] = [];
  (sp.v || []).forEach(([n, e]) => {
    const q = simp(parse(e), env);
    if (q.k === 'n' || q.k === 'id') known[n] = q;
    else v.push([n, q]);
  });
  return { pre: !!sp.pre, v, out: [sp.r, sp.g, sp.b, sp.a].map((e) => simp(parse(e), env)) };
}

/* ---------- GLSL ---------- */
const gn = (v: number) => {
  const s = String(+v.toPrecision(9));
  return /[.e]/.test(s) ? s : s + '.';
};
function gl(n: Node): string {
  switch (n.k) {
    case 'n':
      return n.v < 0 ? '(' + gn(n.v) + ')' : gn(n.v);
    case 'id':
      return n.s === 'x' || n.s === 'y' ? 'c_' + n.s : 'u_' + n.s;
    case 'raw':
      throw new Error('raw');
    case 'op':
      return '(' + gl(n.a) + n.o + gl(n.b) + ')';
    default: {
      const a = n.a.map(gl);
      const i = SAMP.indexOf(n.f);
      if (i >= 0) return 'smp(vec2(' + a.join(',') + ')).' + 'rgba'[i];
      if (n.f === 'if') return '(' + a[0] + '>.5?' + a[1] + ':' + a[2] + ')';
      if (n.f === 'lt') return 'float(' + a[0] + '<' + a[1] + ')';
      if (n.f === 'gt') return 'float(' + a[0] + '>' + a[1] + ')';
      if (n.f === 'atan2') return 'atan(' + a.join(',') + ')';
      if (n.f === 'hypot') return 'length(vec2(' + a.join(',') + '))';
      if (n.f === 'sqrt') return 'sqrt(max(0.,' + a[0] + '))';
      return n.f + '(' + a.join(',') + ')';
    }
  }
}
/** フラグメントシェーダー。ids は、値をあとから入れる名前（uniform float u_…） */
export function toGlsl(sp: PixSpec): { src: string; ids: string[] } {
  const p = build(sp, () => null),
    own: Record<string, 1> = { x: 1, y: 1 },
    use: Record<string, number> = {};
  p.v.forEach(([n, e]) => (count(e, use), (own[n] = 1)));
  p.out.forEach((e) => count(e, use));
  const ids = Object.keys(use).filter((s) => !own[s] && s !== 'w' && s !== 'h');
  return {
    ids,
    src:
      '#version 300 es\nprecision highp float;uniform sampler2D img;uniform vec2 size;uniform vec4 rect;in vec2 uv;out vec4 o;' +
      ids.map((s) => 'uniform float u_' + s + ';').join('') +
      'vec4 smp(vec2 p){vec4 c=texture(img,(p+rect.xy)/size);' +
      (sp.pre ? '' : 'if(c.a>0.)c.rgb/=c.a;') +
      'return c;}' +
      'void main(){float u_w=rect.z,u_h=rect.w,c_x=uv.x*size.x-rect.x,c_y=uv.y*size.y-rect.y;' +
      p.v.map(([n, e]) => 'float u_' + n + '=' + gl(e) + ';').join('') +
      'vec4 q=clamp(vec4(' +
      p.out.map(gl).join(',') +
      '),0.,1.);' +
      (sp.pre ? 'q.rgb=min(q.rgb,vec3(q.a));' : 'q.rgb*=q.a;') +
      'o=q;}',
  };
}

/* ---------- FFmpeg の geq ----------
   変数は st()・ld() の 10 個だけなので、1 回しか使わないものは式に埋め込み、使い終わった番号は使い回す */
const fn6 = (v: number) => {
  const s = String(+v.toPrecision(9));
  return /e/.test(s) ? v.toFixed(12) : s;
};
/** 座標・大きさ・絵の読み方。小さな絵で計算するときに差し替える */
export interface Co {
  x: string;
  y: string;
  w: string;
  h: string;
  smp(i: number, x: string, y: string): string;
}
export const CO: Co = {
  x: '(X+0.5-{pad})',
  y: '(Y+0.5-{pad})',
  w: '(W-2*{pad})',
  h: '(H-2*{pad})',
  smp: (i, x, y) => '(' + ['r', 'g', 'b', 'alpha'][i] + '(' + x + '-0.5+{pad},' + y + '-0.5+{pad})/255)',
};
function ge(n: Node, id: (s: string) => string, co: Co): string {
  switch (n.k) {
    case 'n':
      return n.v < 0 ? '(' + fn6(n.v) + ')' : fn6(n.v);
    case 'id':
      return id(n.s);
    case 'raw':
      return n.s;
    case 'op':
      return '(' + ge(n.a, id, co) + n.o + ge(n.b, id, co) + ')';
    default: {
      const a = n.a.map((q) => ge(q, id, co));
      const i = SAMP.indexOf(n.f);
      if (i >= 0) return co.smp(i, a[0], a[1]);
      if (n.f === 'fract') return 'mod(' + a[0] + ',1)';
      if (n.f === 'if') return 'if(gt(' + a[0] + ',0.5),' + a[1] + ',' + a[2] + ')';
      if (n.f === 'clamp') return 'clip(' + a.join(',') + ')';
      if (n.f === 'sqrt') return 'sqrt(max(0,' + a[0] + '))';
      return n.f + '(' + a.join(',') + ')';
    }
  }
}
/** 式 e（spec の途中の値 v を使ってよい）を、FFmpeg の 1 つの式にする。値はそのまま（0〜255 にしない） */
export function toExpr(sp: PixSpec, e: string, vals: (name: string) => number | { raw: string } | null, co: Co): string {
  return node({ ...build({ ...sp, r: e, g: '0', b: '0', a: '0' }, vals) }, 0, co);
}
function plane(p: Prog, i: number): string {
  return node(p, i, CO, true);
}
function node(p: Prog, i: number, co: Co, px = false): string {
  /* 使わない変数を除き、1 回だけのものは埋め込む */
  const use: Record<string, number> = {};
  let out = p.out[i];
  count(out, use);
  const keep: [string, Node][] = [];
  for (let j = p.v.length - 1; j >= 0; j--) {
    const [n, e] = p.v[j];
    if (!use[n]) continue;
    if (use[n] === 1) {
      const m = (s: string) => (s === n ? e : null);
      out = sub(out, m);
      keep.forEach((q) => (q[1] = sub(q[1], m)));
    } else keep.unshift([n, e]);
    count(e, use);
  }
  const last: Record<string, number> = {};
  keep.forEach(([, e], j) => {
    const m: Record<string, number> = {};
    count(e, m);
    Object.keys(m).forEach((s) => (last[s] = j));
  });
  const mo: Record<string, number> = {};
  count(out, mo);
  Object.keys(mo).forEach((s) => (last[s] = keep.length));
  const reg: Record<string, number> = {},
    free = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
  const id = (s: string): string => {
    if (reg[s] != null) return 'ld(' + reg[s] + ')';
    if (s === 'x' || s === 'y' || s === 'w' || s === 'h') return co[s];
    throw new Error('値のない名前：' + s);
  };
  let s = '';
  keep.forEach(([n, e], j) => {
    const q = ge(e, id, co);
    Object.keys(reg).forEach((v) => {
      if (last[v] === j) free.push(reg[v]), delete reg[v];
    });
    const r = free.pop();
    if (r == null) throw new Error('変数が多すぎます');
    reg[n] = r;
    s += 'st(' + r + ',' + q + ');';
  });
  return s + (px ? '255*clip(' + ge(out, id, co) + ',0,1)' : ge(out, id, co));
}
/** FFmpeg のフィルター（先頭に「,」）。{pad} は、絵のまわりに付けた余白（px）に、あとで置き換える */
export function toGeq(sp: PixSpec, vals: (name: string) => number | { raw: string } | null): string {
  const p = build(sp, vals);
  return (
    ',format=gbrap' +
    (p.pre ? ',premultiply=inplace=1' : '') +
    `,geq=r='${plane(p, 0)}':g='${plane(p, 1)}':b='${plane(p, 2)}':a='${plane(p, 3)}'` +
    (p.pre ? ',unpremultiply=inplace=1' : '')
  );
}

/* ---------- JavaScript（WebGL2 が使えないとき） ---------- */
type Smp = (i: number, x: number, y: number) => number;
function js(n: Node, m: Record<string, number>, reg: Float64Array, smp: Smp): () => number {
  if (n.k === 'n') return () => n.v;
  if (n.k === 'id') {
    const i = m[n.s];
    if (i == null) throw new Error('値のない名前：' + n.s);
    return () => reg[i];
  }
  if (n.k === 'raw') throw new Error('raw');
  if (n.k === 'op') {
    const a = js(n.a, m, reg, smp),
      b = js(n.b, m, reg, smp);
    return n.o === '+' ? () => a() + b() : n.o === '-' ? () => a() - b() : n.o === '*' ? () => a() * b() : () => a() / b();
  }
  const a = n.a.map((q) => js(q, m, reg, smp)),
    s = SAMP.indexOf(n.f);
  if (s >= 0) return () => smp(s, a[0](), a[1]());
  if (n.f === 'if') return () => (a[0]() > 0.5 ? a[1]() : a[2]());
  const f = FN[n.f];
  return a.length === 1 ? () => f(a[0]()) : a.length === 2 ? () => f(a[0](), a[1]()) : () => f(a[0](), a[1](), a[2]());
}
/** 1 枚を計算する。src・dst は RGBA（不透明度を掛けていない形）、rect は絵の範囲 */
export function runJs(
  sp: PixSpec,
  vals: (name: string) => number | null,
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  W: number,
  H: number,
  rect: { x: number; y: number; w: number; h: number },
): void {
  const p = build(sp, (s) => (s === 'w' ? rect.w : s === 'h' ? rect.h : vals(s)));
  const m: Record<string, number> = { x: 0, y: 1 };
  p.v.forEach(([n], i) => (m[n] = i + 2));
  const reg = new Float64Array(p.v.length + 2);
  const px = (i: number, X: number, Y: number) => {
    const o = (Math.min(H - 1, Math.max(0, Y)) * W + Math.min(W - 1, Math.max(0, X))) * 4;
    return i === 3 ? src[o + 3] / 255 : p.pre ? (src[o + i] * src[o + 3]) / 65025 : src[o + i] / 255;
  };
  const smp: Smp = (i, x, y) => {
    const X = x - 0.5 + rect.x,
      Y = y - 0.5 + rect.y,
      a = Math.floor(X),
      b = Math.floor(Y),
      u = X - a,
      v = Y - b;
    return (px(i, a, b) * (1 - u) + px(i, a + 1, b) * u) * (1 - v) + (px(i, a, b + 1) * (1 - u) + px(i, a + 1, b + 1) * u) * v;
  };
  const V = p.v.map(([, e]) => js(e, m, reg, smp)),
    O = p.out.map((e) => js(e, m, reg, smp));
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      reg[0] = i + 0.5 - rect.x;
      reg[1] = j + 0.5 - rect.y;
      for (let q = 0; q < V.length; q++) reg[q + 2] = V[q]();
      const o = (j * W + i) * 4,
        a = FN.clamp(O[3](), 0, 1),
        d = p.pre ? (a > 0 ? 255 / a : 0) : 255;
      dst[o] = O[0]() * d;
      dst[o + 1] = O[1]() * d;
      dst[o + 2] = O[2]() * d;
      dst[o + 3] = a * 255;
    }
}

/* ---------- 時間で変わる値 ---------- */
/** 折れ線の点を選ぶ（いちばん離れた点で分けていく）。残す点の番号を返す */
export function simplify(v: number[], tol: number): number[] {
  const pts = [0, v.length - 1],
    st: [number, number][] = [[0, v.length - 1]];
  while (st.length) {
    const [a, b] = st.pop()!;
    let bi = -1,
      bd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(v[a] + ((v[b] - v[a]) * (i - a)) / (b - a) - v[i]);
      if (d > bd) (bd = d), (bi = i);
    }
    if (bi >= 0) pts.push(bi), st.push([a, bi], [bi, b]);
  }
  return pts.sort((a, b) => a - b);
}
/** 1 フレームごとの値 v[i]（時刻 i/fps）を、時刻 T の折れ線の式にする（tol までのずれは直線にまとめる）。T は式の文字 */
export function timeExpr(v: number[], fps: number, T: string, tol: number): number | { raw: string } {
  const lo = Math.min(...v),
    hi = Math.max(...v);
  if (hi - lo <= tol) return (lo + hi) / 2;
  const pts = simplify(v, tol);
  const f = fn6;
  const seg = (i: number): string => {
    const a = pts[i],
      b = pts[i + 1],
      m = ((v[b] - v[a]) / (b - a)) * fps;
    return '(' + f(v[a] - (m * a) / fps) + '+(' + f(m) + ')*' + T + ')';
  };
  const tree = (a: number, b: number): string => {
    if (a === b) return seg(a);
    const m = (a + b + 1) >> 1;
    return 'if(lt(' + T + ',' + f((pts[m] - 1e-3) / fps) + '),' + tree(a, m - 1) + ',' + tree(m, b) + ')';
  };
  /* 初めの前・終わりの後ろは、端の値のまま */
  return { raw: 'clip(' + tree(0, pts.length - 2) + ',' + f(lo) + ',' + f(hi) + ')' };
}
