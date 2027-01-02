// キーフレーム（エフェクトページ）。モーション（位置 X・Y、拡大率、回転、不透明度）を、時間に沿って変える。
// Rust 側の crates/matsuko-core/src/keyframes.rs と同じ計算（書き出しでも同じ動きになる）。
//
// キーフレームの時刻 t は「素材の中の秒」（クリップの in と同じ基準）。クリップを分割したり、頭を詰めたりしても、
// 素材のその場面に付いたまま動かない。タイムラインの時刻 T のときの素材の秒は、c.in + (T - c.start)。
// e は、そのキーフレームから次のキーフレームまでの変わり方。

export const KF_PROPS = ['x', 'y', 'scale', 'rot', 'op'] as const;
export type KfProp = (typeof KF_PROPS)[number];
/** 変わり方：linear 一定、ease 始めと終わりをゆっくり（ベジェ）、in だんだん速く、out だんだん遅く、hold 次まで止める。
 *  n1〜n41 番号のイージング（easeNum）、bz:x1,y1,x2,y2 ベジェ曲線（easeBz）。
 *  知らない値は linear として扱う（前のバージョンで開いても、動きが一定になるだけで壊れない） */
export type Ease = 'linear' | 'ease' | 'in' | 'out' | 'hold' | `n${number}` | `bz:${string}`;

export interface Kf {
  t: number;
  v: number;
  e?: Ease;
  /** 動きの通り道を曲線にする手：次へ出る側（o）・前から入る側（i）。値との差。なければ直線 */
  o?: number;
  i?: number;
  /** ボーンの回転 [x, y, z, w]・腰の移動 [x, y, z]（鍵が bq_〜・bp_hips のとき。v は 0 にしておく）。値の意味は core/pose3.ts */
  q?: number[];
}
export type KfMap = Partial<Record<KfProp, Kf[]>>;

/** キーフレームを持てるクリップ（core/model.ts の Clip のうち、使うところ） */
export interface KfClip {
  start: number;
  in: number;
  out: number;
  x?: number;
  y?: number;
  scale?: number;
  rot?: number;
  op?: number;
  kf?: KfMap | null;
  /** 繰り返し：最初のキーフレームから、この秒数の周期で同じ動きを繰り返す（0・なしで繰り返さない） */
  kfRep?: number;
}

/** 値がないときの値 */
export const KF_DEF: Record<KfProp, number> = {
  x: 0,
  y: 0,
  scale: 100,
  rot: 0,
  op: 100,
};

/** 同じキーフレームとみなす時刻の差（秒）：1 フレームの半分より小さい */
export const KF_EPS = 0.004;

/* 番号のイージング（1〜41）。1 はリニア。2 からは種類 10 個 × 形 4 つ（イン・アウト・イン・アウト・アウト・イン）。
   種類：2 次・3 次・4 次・5 次・サイン・指数・円・弾性・戻り・跳ね返り。Rust の keyframes.rs と同じ計算 */
export const EASE_KINDS = ['2 次', '3 次', '4 次', '5 次', 'サイン', '指数', '円', '弾性', '戻り', '跳ね返り'];
export const EASE_SHAPES = ['イン', 'アウト', 'イン・アウト', 'アウト・イン'];
export const EASE_MAX = 41;
function bounceOut(u: number): number {
  const n = 7.5625,
    d = 2.75;
  if (u < 1 / d) return n * u * u;
  if (u < 2 / d) return n * (u - 1.5 / d) ** 2 + 0.75;
  if (u < 2.5 / d) return n * (u - 2.25 / d) ** 2 + 0.9375;
  return n * (u - 2.625 / d) ** 2 + 0.984375;
}
function easeBase(k: number, u: number): number {
  switch (k) {
    case 0:
      return u ** 2;
    case 1:
      return u ** 3;
    case 2:
      return u ** 4;
    case 3:
      return u ** 5;
    case 4:
      return 1 - Math.cos((u * Math.PI) / 2);
    case 5:
      return u <= 0 ? 0 : 2 ** (10 * u - 10);
    case 6:
      return 1 - Math.sqrt(Math.max(0, 1 - u * u));
    case 7:
      return u <= 0 ? 0 : u >= 1 ? 1 : -(2 ** (10 * u - 10)) * Math.sin((u * 10 - 10.75) * ((2 * Math.PI) / 3));
    case 8:
      return 2.70158 * u ** 3 - 1.70158 * u ** 2;
    default:
      return 1 - bounceOut(1 - u);
  }
}
/** 番号のイージング（n は 1〜41。範囲の外はリニア） */
export function easeNum(n: number, u: number): number {
  if (!(n >= 2 && n <= EASE_MAX) || n !== Math.floor(n)) return u;
  const k = Math.floor((n - 2) / 4),
    m = (n - 2) % 4,
    f = (x: number) => easeBase(k, x);
  if (m === 0) return f(u);
  if (m === 1) return 1 - f(1 - u);
  if (m === 2) return u < 0.5 ? f(2 * u) / 2 : 1 - f(2 - 2 * u) / 2;
  return u < 0.5 ? (1 - f(1 - 2 * u)) / 2 : 0.5 + f(2 * u - 1) / 2;
}
/** 番号の名前（例：31 → 弾性・アウト） */
export function easeNumName(n: number): string {
  if (n === 1) return 'リニア';
  if (!(n >= 2 && n <= EASE_MAX)) return '';
  return EASE_KINDS[Math.floor((n - 2) / 4)] + '・' + EASE_SHAPES[(n - 2) % 4];
}
/** ベジェの 4 つの数（x は 0〜1、y は -2〜3 に収める）。読めなければ null */
export function parseBz(e: string): [number, number, number, number] | null {
  const a = e.slice(3).split(',').map(Number);
  if (a.length !== 4 || a.some((v) => !isFinite(v))) return null;
  const cx = (v: number) => Math.max(0, Math.min(1, v)),
    cy = (v: number) => Math.max(-2, Math.min(3, v));
  return [cx(a[0]), cy(a[1]), cx(a[2]), cy(a[3])];
}
function bez(a: number, b: number, t: number): number {
  return 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
}
/** ベジェ曲線（CSS の cubic-bezier と同じ形）。x から t を挟み撃ちで探す（Rust と同じ 40 回） */
export function easeBz(p: [number, number, number, number], u: number): number {
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (bez(p[0], p[2], m) < u) lo = m;
    else hi = m;
  }
  return bez(p[1], p[3], (lo + hi) / 2);
}
/** ベジェを作る（4 つの数を、小数 3 桁までの文字にする） */
export function bzEase(x1: number, y1: number, x2: number, y2: number): Ease {
  const f = (v: number) => String(+v.toFixed(3));
  const p = parseBz('bz:' + [x1, y1, x2, y2].join(','))!;
  return ('bz:' + p.map(f).join(',')) as Ease;
}

/** 変わり方の曲線（0〜1 → 0〜1） */
export function ease(e: Ease | string | undefined, u: number): number {
  if (e && e.charCodeAt(0) === 110 /* n */ && /^n\d+$/.test(e)) return easeNum(+e.slice(1), u);
  if (e && e.startsWith('bz:')) {
    const p = parseBz(e);
    return p ? easeBz(p, u) : u;
  }
  switch (e) {
    case 'hold':
      return 0;
    case 'ease':
      return u * u * (3 - 2 * u);
    case 'in':
      return u * u;
    case 'out':
      return 1 - (1 - u) * (1 - u);
    default:
      return u;
  }
}

/** キーフレームの列から、素材の秒 s のときの値 */
export function interp(list: Kf[], s: number): number {
  if (s <= list[0].t) return list[0].v;
  const last = list[list.length - 1];
  if (s >= last.t) return last.v;
  let i = 0;
  while (i < list.length - 2 && s >= list[i + 1].t) i++;
  const a = list[i],
    b = list[i + 1],
    span = b.t - a.t;
  const u = span > 0 ? (s - a.t) / span : 1;
  const w = ease(a.e, u);
  if (a.o == null && b.i == null) return a.v + (b.v - a.v) * w;
  // 手があるとき：値のベジェ。手のない側は、まっすぐ相手へ向ける
  const d = b.v - a.v,
    p = a.v + (a.o ?? d / 3),
    q = b.v + (b.i ?? -d / 3),
    r = 1 - w;
  return r * r * r * a.v + 3 * r * r * w * p + 3 * r * w * w * q + w * w * w * b.v;
}

/** 数の並び（ボーンの回転・腰の移動）を混ぜる。w は 0〜1 の外でもよい（行き過ぎるイージング）。回転は、近いほうへ回す */
export function mixQ(a: number[], b: number[], w: number): number[] {
  if (a.length !== 4) return a.map((v, i) => v + ((b[i] || 0) - v) * w);
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d = Math.min(1, Math.abs(d));
  const th = Math.acos(d), sn = Math.sin(th), k = sn > 1e-5 ? Math.sin((1 - w) * th) / sn : 1 - w, m = (sn > 1e-5 ? Math.sin(w * th) / sn : w) * s;
  const q = a.map((v, i) => v * k + b[i] * m), l = Math.hypot(...q) || 1;
  return q.map((v) => v / l);
}
/** ボーンのキーフレームの列から、素材の秒 s のときの値 */
export function interpQ(list: Kf[], s: number): number[] {
  const last = list[list.length - 1], at = (k: Kf) => k.q || [0, 0, 0, 1];
  if (s <= list[0].t) return at(list[0]).slice();
  if (s >= last.t) return at(last).slice();
  let i = 0;
  while (i < list.length - 2 && s >= list[i + 1].t) i++;
  const a = list[i], b = list[i + 1], span = b.t - a.t;
  return mixQ(at(a), at(b), ease(a.e, span > 0 ? (s - a.t) / span : 1));
}
/** キーフレームの値（ボーンは数の並び） */
export const kfVal = (k: Kf): any => (k.q ? k.q.slice() : k.v);

export function kfList(c: KfClip, p: KfProp): Kf[] | null {
  const l = c.kf && c.kf[p];
  return l && l.length ? l : null;
}
/** キーフレームを持っているか */
export function hasKf(c: KfClip, p?: KfProp): boolean {
  return p ? !!kfList(c, p) : KF_PROPS.some((q) => !!kfList(c, q));
}
/** 素材の秒（タイムラインの時刻 T のとき） */
export function srcTime(c: KfClip, T: number): number {
  return c.in + (T - c.start);
}
/** 繰り返し（c.kfRep 秒の周期）：そのプロパティの最初のキーフレームより後は、周期で割った余りの時刻の値にする */
export function repTime(c: KfClip, l: Kf[], s: number): number {
  const P = +(c.kfRep || 0);
  if (!(P > 0) || s <= l[0].t) return s;
  return l[0].t + ((s - l[0].t) % P);
}
/* 式（c.xpr）が付いた項目の値を求めるもの。ui/link.ts が入れる */
let XPR: ((c: any, p: string, T: number, def?: number) => number) | null = null;
export function setExprHook(f: typeof XPR): void { XPR = f; }
/** 式が付いた項目なら、式を掛けた値。付いていなければ null */
export function exprAt(c: any, p: string, T: number, def?: number): number | null {
  const x = c && c.xpr, off = c && c.xpo; if (!XPR || !x) return null; if (x[p] && !(off && off[p])) return XPR(c, p, T, def);
  /* 位置をまとめた式（'@pos'）：軸ごとに取り出す */
  return (p === 'x' || p === 'y' || p === 'z') && x['@pos'] && !(off && off['@pos']) ? XPR(c, '@pos:' + p, T, def) : null;
}
/** タイムラインの時刻 T のときの値（式があれば、式を掛けた値） */
export function valueAt(c: KfClip, p: KfProp, T: number): number {
  const v = exprAt(c, p, T); return v == null ? rawAt(c, p, T) : v;
}
/** 式を掛ける前の値（キーフレームがなければ、クリップの値） */
export function rawAt(c: KfClip, p: KfProp, T: number): number {
  const l = kfList(c, p);
  if (l && l[0].q) return interpQ(l, repTime(c, l, srcTime(c, T))) as any; // ボーン：数の並びを返す
  if (l) return interp(l, repTime(c, l, srcTime(c, T)));
  const v = c[p];
  return v == null ? KF_DEF[p] : v;
}
/** 素材の秒 s にあるキーフレームの番号（なければ -1） */
export function kfIndex(c: KfClip, p: KfProp, s: number): number {
  const l = kfList(c, p);
  return l ? l.findIndex((k) => Math.abs(k.t - s) < KF_EPS) : -1;
}

function put(c: KfClip, p: KfProp, list: Kf[]) {
  if (!c.kf) c.kf = {};
  list.sort((a, b) => a.t - b.t);
  c.kf[p] = list;
}
/** 曲線の途中にキーフレーム k を足すとき：通り道の形が変わらないように、手を分ける（l の前後の要素は作り直す） */
function splitCurve(l: Kf[], k: Kf): void {
  const j = l.findIndex((q) => q.t > k.t);
  if (j < 1) return;
  const a = l[j - 1],
    b = l[j];
  if (a.o == null && b.i == null) return;
  const d = b.v - a.v,
    w = Math.max(0, Math.min(1, ease(a.e, (k.t - a.t) / (b.t - a.t)))),
    mix = (x: number, y: number) => x + (y - x) * w,
    p = a.v + (a.o ?? d / 3),
    q = b.v + (b.i ?? -d / 3),
    m = mix(p, q),
    a1 = mix(a.v, p),
    b1 = mix(q, b.v),
    k0 = mix(a1, m),
    k1 = mix(m, b1),
    at = mix(k0, k1),
    f = (v: number) => +v.toFixed(4);
  l[j - 1] = { ...a, o: f(a1 - a.v) };
  l[j] = { ...b, i: f(b1 - b.v) };
  k.i = f(k0 - at);
  k.o = f(k1 - at);
}
/** キーフレームを置く（同じ時刻にあれば値を変える）。e を渡さなければ、前の変わり方を引き継ぐ */
export function setKf(c: KfClip, p: KfProp, T: number, val: number | number[], e?: Ease): void {
  const q = Array.isArray(val) ? val.map((x) => +x.toFixed(5)) : null, v = q ? 0 : (val as number);
  const s = +srcTime(c, T).toFixed(4),
    l = (kfList(c, p) || []).slice(),
    i = l.findIndex((k) => Math.abs(k.t - s) < KF_EPS);
  if (i >= 0) l[i] = { ...l[i], v, ...(q ? { q } : {}), ...(e ? { e } : {}) };
  else {
    const prev = l.filter((k) => k.t < s).pop();
    const k: Kf = q ? { t: s, v, q } : { t: s, v };
    const ee = e || prev?.e;
    if (ee && ee !== 'linear') k.e = ee;
    if (!q) splitCurve(l, k);
    l.push(k);
  }
  put(c, p, l);
}
/** キーフレームのない値を入れる。重ねたエフェクトの鍵（'stShadow~2/shX'）なら、そのエフェクトの値に入れる */
export function setBase(c: any, p: string, v: unknown): void {
  const i = p.indexOf('/'),
    o = i > 0 && c.fxx && c.fxx[p.slice(0, i)];
  if (o) c.fxx = { ...c.fxx, [p.slice(0, i)]: { ...o, [p.slice(i + 1)]: v } };
  else c[p] = v;
}
/** キーフレームを消す。最後の 1 つを消したら、その値をクリップの値にする */
export function delKf(c: KfClip, p: KfProp, T: number): void {
  const s = srcTime(c, T),
    l = kfList(c, p);
  if (!l) return;
  const keep = l.filter((k) => Math.abs(k.t - s) >= KF_EPS);
  if (keep.length === l.length) return;
  if (!keep.length) {
    setBase(c, p, kfVal(l[0]));
    clearKf(c, p);
  } else put(c, p, keep);
}
/** キーフレームを置く・消す（◇のボタン） */
export function toggleKf(c: KfClip, p: KfProp, T: number): 'added' | 'removed' {
  if (kfIndex(c, p, srcTime(c, T)) >= 0) {
    delKf(c, p, T);
    return 'removed';
  }
  setKf(c, p, T, valueAt(c, p, T));
  return 'added';
}
/** 値を変える：キーフレームがあれば、その時刻にキーフレームを置く（なければ作る）。なければクリップの値 */
export function setValue(c: KfClip, p: KfProp, T: number, v: number): void {
  if (kfList(c, p)) setKf(c, p, T, v);
  else c[p] = v;
}
/** キーフレームをすべて外す（値はその時刻の値にする） */
export function clearKf(c: KfClip, p: KfProp, T?: number): void {
  if (T != null && kfList(c, p)) setBase(c, p, valueAt(c, p, T));
  if (c.kf) {
    delete c.kf[p];
    if (!Object.keys(c.kf).length) delete c.kf;
  }
}
/** そのキーフレームの変わり方を変える */
export function setEase(c: KfClip, p: KfProp, T: number, e: Ease): boolean {
  const l = kfList(c, p),
    i = l ? kfIndex(c, p, srcTime(c, T)) : -1;
  if (!l || i < 0) return false;
  const n = l.slice();
  n[i] = { ...n[i], e };
  if (e === 'linear') delete n[i].e;
  put(c, p, n);
  return true;
}
/** キーフレームの時刻（タイムラインの秒）の一覧。p がなければ全部（重なりは 1 つ） */
export function kfTimes(c: KfClip, p?: KfProp): number[] {
  const out: number[] = [];
  for (const q of p ? [p] : KF_PROPS)
    for (const k of kfList(c, q) || []) {
      const T = c.start + (k.t - c.in);
      if (!out.some((x) => Math.abs(x - T) < KF_EPS)) out.push(T);
    }
  return out.sort((a, b) => a - b);
}

/** 動きのプリセット（エフェクトページの「動き」）。クリップの長さに合わせてキーフレームを作る */
export const MOTION_PRESETS: { id: string; name: string }[] = [
  { id: 'zoomIn', name: 'ズームイン' },
  { id: 'zoomOut', name: 'ズームアウト' },
  { id: 'slideL', name: '左から入る' },
  { id: 'slideR', name: '右から入る' },
  { id: 'slideUp', name: '下から入る' },
  { id: 'fadeIn', name: 'フェードイン' },
  { id: 'fadeOut', name: 'フェードアウト' },
  { id: 'spin', name: '回転して入る' },
];
export function applyMotionPreset(c: KfClip, id: string): boolean {
  const a = c.in,
    b = c.out,
    len = Math.max(0.1, b - a),
    d = Math.min(0.6, len / 2);
  const base = (p: KfProp) => (c[p] == null ? KF_DEF[p] : (c[p] as number));
  const set = (p: KfProp, l: Kf[]) => put(c, p, l);
  const sc = base('scale');
  switch (id) {
    case 'zoomIn':
      set('scale', [
        { t: a, v: sc },
        { t: b, v: sc * 1.2 },
      ]);
      break;
    case 'zoomOut':
      set('scale', [
        { t: a, v: sc * 1.2 },
        { t: b, v: sc },
      ]);
      break;
    case 'slideL':
    case 'slideR':
      set('x', [
        { t: a, v: id === 'slideL' ? -100 : 100, e: 'out' },
        { t: a + d, v: base('x') },
      ]);
      break;
    case 'slideUp':
      set('y', [
        { t: a, v: 100, e: 'out' },
        { t: a + d, v: base('y') },
      ]);
      break;
    case 'fadeIn':
      set('op', [
        { t: a, v: 0 },
        { t: a + Math.min(0.5, len / 2), v: base('op') },
      ]);
      break;
    case 'fadeOut':
      set('op', [
        { t: b - Math.min(0.5, len / 2), v: base('op') },
        { t: b, v: 0 },
      ]);
      break;
    case 'spin':
      set('rot', [
        { t: a, v: base('rot') - 180, e: 'out' },
        { t: a + d, v: base('rot') },
      ]);
      set('scale', [
        { t: a, v: 0, e: 'out' },
        { t: a + d, v: sc },
      ]);
      break;
    default:
      return false;
  }
  return true;
}
