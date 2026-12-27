// カメラの仕上げ（被写界深度・手ぶれ・動きの見本）と、文字ごとの 3D の計算。画面・書き出しで共通。
// 保存の形（クリップに項目を足すだけ。項目がなければ、これまでと同じ見え方）
//   被写界深度 … df:1、dfT ピントを合わせる所（なし＝距離で決める・'at'＝目標点・クリップの id）、dfD 距離、dfA 絞り（px）、dfB ぼけの量（%）
//   手ぶれ     … sk:1、skP 位置の揺れ（px）、skR 向きの揺れ（度）、skF 速さ（1 秒あたりの揺れの数）
//   文字ごと   … ch3:1、chX・chY・chZ 位置（px）、chA・chB・chC 回転 X・Y・Z（度）、chO 不透明度（%）、chD 時間差（秒）、chN 順番
import { clearKf, interp, type Kf } from './keyframes';
import { BASE_H, aimOf, apply, camAt, camAxes, camDist, isCam, layerMat, num3, worldCam, worldMat, type Cam, type M34, type V3 } from './scene3';

type Get = (id: string) => any;
const add = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rad = (d: number) => (d * Math.PI) / 180;

export const CAM_FX_DEF: Record<string, number> = { dfD: 2667, dfA: 40, dfB: 100, skP: 12, skR: 0.6, skF: 0.8, chX: 0, chY: 0, chZ: 0, chA: 0, chB: 0, chC: 0, chO: 100, chD: 0.06 };
/** 文字ごとの 3D の、キーフレームを付けられる項目 */
export const CHAR_KEYS = ['chX', 'chY', 'chZ', 'chA', 'chB', 'chC', 'chO'];
/** カメラに足した項目のうち、いま使っていて、キーフレームを付けられるもの */
export const camFxKeys = (c: any): string[] => (isCam(c) ? [...(c.df ? [...(c.dfT ? [] : ['dfD']), 'dfA', 'dfB'] : []), ...(c.sk ? ['skP', 'skR'] : [])] : []);

/* ---------- 手ぶれ ---------- */
// 止まらない、なめらかな揺れ（-1〜1）。時刻だけで決まるので、プレビューと書き出しで同じになる
function sway(s: number, k: number): number {
  const p = k * 1.7 + 0.6;
  return 0.55 * Math.sin(2 * Math.PI * s + p * 2.1) + 0.3 * Math.sin(2 * Math.PI * s * 2.17 + p * 3.7) + 0.15 * Math.sin(2 * Math.PI * s * 4.43 + p * 5.3);
}
export function shaken(c: any, cam: Cam, T: number): Cam {
  if (!c || !c.sk) return cam;
  // 揺れは素材の秒で決める（クリップを分割しても、続きから揺れる）
  const s = (T - c.start + (c.in || 0)) * num3({ ...c, kf: null }, 'skF', T, CAM_FX_DEF.skF), P = num3(c, 'skP', T, CAM_FX_DEF.skP), R = rad(num3(c, 'skR', T, CAM_FX_DEF.skR));
  const [r, d, f] = camAxes(cam), [a, b, g] = [sway(s, 1) * R, sway(s, 2) * R, sway(s, 3) * R * 0.6];
  const nrm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const F = nrm(add(add(f, r, Math.tan(b)), d, Math.tan(a))), r1 = nrm(add(r, F, -dot(r, F)));
  const d1: V3 = [F[1] * r1[2] - F[2] * r1[1], F[2] * r1[0] - F[0] * r1[2], F[0] * r1[1] - F[1] * r1[0]];
  const pos = add(add(cam.pos, r, sway(s, 4) * P), d, sway(s, 5) * P);
  const D = Math.hypot(...([0, 1, 2].map((i) => cam.at[i] - cam.pos[i]) as V3));
  return { ...cam, pos, at: add(pos, F, D), ax: [add([0, 0, 0], add([r1[0] * Math.cos(g), r1[1] * Math.cos(g), r1[2] * Math.cos(g)], d1, Math.sin(g)), 1), add([d1[0] * Math.cos(g), d1[1] * Math.cos(g), d1[2] * Math.cos(g)], r1, -Math.sin(g)), F] };
}
/** 映すときのカメラ（親と手ぶれまで入れる）。つまみや経路の表示・編集には、揺れない worldCam を使う */
export function shotCam(c: any, T: number, aspect: number, get: Get): Cam {
  return shaken(c, worldCam(c, T, aspect, get), T);
}

/* ---------- 被写界深度 ---------- */
export interface Lens {
  /** レンズの半径（px）。ぼけの輪の大きさは、これとピントの面からのずれで決まる */
  r: number;
  /** ピントの面までの、カメラの前向きの距離 */
  d: number;
}
/** ピントの面までの距離（cam はそのときのカメラ） */
export function focusDist(c: any, cam: Cam, T: number, aspect: number, get: Get): number {
  const f = camAxes(cam)[2], to = (p: V3) => dot(add(p, cam.pos, -1), f);
  let d = 0;
  if (c.dfT === 'at') d = to(cam.at);
  else {
    const x = c.dfT ? get(c.dfT) : null;
    // 選んだクリップがなくなっていたら、距離の値を使う
    d = x ? to(apply(worldMat(x, T, aspect, get), [num3(x, 'apx', T), num3(x, 'apy', T), num3(x, 'apz', T)])) : num3(c, 'dfD', T, camDist(aspect));
  }
  return Math.max(10, d);
}
/** レンズ。ぼけないとき（オフ・平行投影・絞りが 0）は null */
export function lensOf(c: any, cam: Cam, T: number, aspect: number, get: Get): Lens | null {
  if (!c || !c.df || cam.ortho) return null;
  const r = (Math.max(0, num3(c, 'dfA', T, CAM_FX_DEF.dfA)) * Math.max(0, num3(c, 'dfB', T, CAM_FX_DEF.dfB))) / 100;
  return r > 0.01 ? { r, d: focusDist(c, cam, T, aspect, get) } : null;
}
/** カメラから前向きに z の所の、ぼけの輪の半径（1080p の px） */
export function blurAt(cam: Cam, l: Lens, z: number): number {
  return z <= 0 ? 0 : (BASE_H / 2 / Math.tan(rad(cam.fov) / 2)) * l.r * Math.abs(1 / l.d - 1 / z);
}
/** 円の中に、むらなく並べた点（ひまわりの並び）。i は 0〜n-1 */
export function diskAt(i: number, n: number): [number, number] {
  const q = Math.sqrt((i + 0.5) / n), a = i * 2.399963229728653;
  return [q * Math.cos(a), q * Math.sin(a)];
}

/* ---------- 動きのプリセット ---------- */
export const CAM_MOVES: [string, string][] = [['in', '寄る'], ['out', '引く'], ['orbR', '右へ回り込む'], ['orbL', '左へ回り込む'], ['panR', '右へなめる'], ['panL', '左へなめる'], ['panU', '上へなめる'], ['panD', '下へなめる'], ['dz', 'ドリーズーム']];
const MOVE_KEYS = ['cx', 'cy', 'cz', 'tx', 'ty', 'tz', 'ca', 'cb', 'fl'];
/** クリップの長さいっぱいの、カメラの動きを付ける。前のカメラの動きは置き換える（始まりの見え方は変えない） */
export function camMove(c: any, id: string, aspect: number): boolean {
  if (!CAM_MOVES.some((m) => m[0] === id)) return false;
  const q = camAt(c, c.start, aspect), fl = num3(c, 'fl', c.start), [r, d] = camAxes(q), off = add(q.pos, q.at, -1), D = Math.hypot(...off);
  type St = { pos: V3; at: V3; fl?: number; h?: V3; e?: Kf['e'] };
  let L: St[] = [];
  const s0: St = { pos: q.pos, at: q.at, e: 'ease' };
  if (id === 'in' || id === 'out') L = [s0, { pos: add(q.at, off, id === 'in' ? 0.6 : 1.5), at: q.at }];
  if (id === 'dz') L = [{ ...s0, fl }, { pos: add(q.at, off, 0.45), at: q.at, fl: fl * 0.45 }];
  if (id.startsWith('pan')) {
    const w = 2 * D * Math.tan(rad(q.fov) / 2) * 0.35, v = id === 'panR' ? r : id === 'panL' ? add([0, 0, 0], r, -1) : id === 'panU' ? add([0, 0, 0], d, -1) : d;
    L = [s0, { pos: add(q.pos, v, w), at: add(q.at, v, w) }];
  }
  if (id.startsWith('orb')) {
    // 60° の弧。30° ずつに分けて、曲線の手を弧に沿わせる。速さは、前半でだんだん速く、後半でだんだん遅く
    const sg = id === 'orbR' ? 1 : -1, k = (4 / 3) * Math.tan(rad(30) / 4);
    L = [0, 30, 60].map((a, i) => {
      const g = rad(a) * sg, [co, si] = [Math.cos(g), Math.sin(g)], x = off[0] * co - off[2] * si, z = off[0] * si + off[2] * co;
      return { pos: [q.at[0] + x, q.pos[1], q.at[2] + z] as V3, at: q.at, h: [-z * k * sg, 0, x * k * sg] as V3, e: i ? 'out' : 'in' } as St;
    });
  }
  const ts = L.map((_, i) => c.in + ((c.out - c.in) * i) / (L.length - 1)), fix = (v: number, n = 3) => +v.toFixed(n);
  MOVE_KEYS.forEach((k) => { if (c.kf && c.kf[k]) clearKf(c, k as any, c.start); });
  if (id !== 'dz') c.fl = fix(fl);
  let was = 0;
  const lane = (k: string, f: (s: St) => number, hd?: (s: St) => number) => {
    const v = L.map(f);
    c[k] = fix(v[0]);
    if (v.every((x) => Math.abs(x - v[0]) < 1e-6) && !(hd && L.some((s) => s.h && Math.abs(hd(s)) > 1e-6))) return;
    if (!c.kf) c.kf = {};
    c.kf[k] = v.map((x, i) => {
      const o: Kf = { t: fix(ts[i], 4), v: fix(x) }, h = hd && L[i].h ? hd(L[i]) : null;
      if (i < L.length - 1 && L[i].e) o.e = L[i].e;
      if (h != null) { if (i < L.length - 1) o.o = fix(h); if (i) o.i = fix(-h); }
      return o;
    });
  };
  ['cx', 'cy', 'cz'].forEach((k, i) => lane(k, (s) => s.pos[i], (s) => (s.h ? s.h[i] : 0)));
  if (c.c1) {
    lane('ca', (s) => aimOf(s.pos, s.at)[0]);
    lane('cb', (s) => { let b = aimOf(s.pos, s.at)[1]; while (b - was > 180) b -= 360; while (b - was < -180) b += 360; return (was = b); });
  } else ['tx', 'ty', 'tz'].forEach((k, i) => lane(k, (s) => s.at[i]));
  if (id === 'dz') lane('fl', (s) => s.fl as number);
  return true;
}

/* ---------- 文字ごとの 3D ---------- */
export const CHAR_ORD: [string, string][] = [['', '前から'], ['r', '後ろから'], ['c', '中央から'], ['x', 'ばらばら']];
export const isChar3 = (c: any): boolean => !!c && !!c.ch3 && c.type === 'title' && c.st !== 'credit' && c.st !== 'shape';
/** i 番目の文字（全部で n 文字）が、何番目に動くか */
export function charRank(i: number, n: number, ord?: string): number {
  if (ord === 'r') return n - 1 - i;
  if (ord === 'c') return Math.abs(i - (n - 1) / 2);
  if (ord === 'x') {
    const h = (k: number) => { const s = Math.sin((k + 1) * 78.233 + n) * 43758.5453; return s - Math.floor(s); };
    let r = 0;
    for (let j = 0; j < n; j++) if (h(j) < h(i) || (h(j) === h(i) && j < i)) r++;
    return r;
  }
  return i;
}
/** 時刻 T の、i 番目の文字の値。文字ごとに、時間差の分だけ遅れて同じ動きをする */
export function charAt(c: any, i: number, n: number, T: number): { p: V3; r: V3; op: number } {
  const t = T - charRank(i, n, c.chN) * Math.max(0, num3({ ...c, kf: null }, 'chD', T, CAM_FX_DEF.chD)), g = (k: string) => num3(c, k, t, CAM_FX_DEF[k]);
  return { p: [g('chX'), g('chY'), g('chZ')], r: [g('chA'), g('chB'), g('chC')], op: Math.max(0, Math.min(1, g('chO') / 100)) };
}
/** 文字の中心 o（画面の中央が 0、px）を軸にした、文字の置き方（クリップの中での行列） */
export function charMat(v: { p: V3; r: V3 }, o: [number, number], aspect: number): M34 {
  return layerMat({ start: 0, in: 0, out: 1, x: (v.p[0] / (BASE_H * aspect)) * 100, y: (v.p[1] / BASE_H) * 100, z: v.p[2], rx: v.r[0], ry: v.r[1], rot: v.r[2], apx: o[0], apy: o[1] } as any, 0, aspect);
}
export const CHAR_MOVES: [string, string][] = [['rise', '起き上がる'], ['turn', '回りながら現れる'], ['far', '奥から現れる'], ['near', '手前から現れる'], ['spin', '1 回転する'],
  ['drop', '上から落ちて弾む'], ['jump', '下から飛び出す'], ['slide', '横から滑り込む'], ['flip', 'めくれて現れる'], ['roll', '転がりながら現れる'],
  ['vortex', '渦を巻いて集まる'], ['flick', '点滅しながら現れる'], ['wave', '波打つ'], ['beat', 'ビートで弾む'], ['inout', '現れて奥へ消える']];
/** 文字ごとの動きのプリセット。クリップの頭から、1 文字 0.7 秒で動く（波打つ・ビートは、終わりまで続く） */
export function charMove(c: any, id: string): boolean {
  if (!CHAR_MOVES.some((m) => m[0] === id)) return false;
  const a = c.in, d = Math.min(0.7, Math.max(0.1, c.out - c.in)), at = (x: number) => +(a + x).toFixed(4);
  CHAR_KEYS.forEach((k) => { if (c.kf && c.kf[k]) clearKf(c, k as any); delete c[k]; });
  const kf: Record<string, Kf[]> = {}, go = (k: string, v0: number, v1 = 0, e: Kf['e'] = 'out') => { kf[k] = [{ t: at(0), v: v0, e }, { t: at(d), v: v1 }]; };
  const fade = () => { kf.chO = [{ t: at(0), v: 0 }, { t: at(d * 0.4), v: 100 }]; };
  if (id === 'rise') { go('chA', -90, 0, 'n31'); fade(); }
  if (id === 'turn') { go('chB', -180); fade(); }
  if (id === 'far') { go('chZ', 3000); fade(); }
  if (id === 'near') { go('chZ', -1500); fade(); }
  if (id === 'spin') go('chB', 0, 360, 'ease');
  if (id === 'drop') { go('chY', -700, 0, 'n39'); kf.chO = [{ t: at(0), v: 0 }, { t: at(d * 0.1), v: 100 }]; }
  if (id === 'jump') { go('chY', 500, 0, 'n35'); go('chA', 60, 0, 'n35'); fade(); }
  if (id === 'slide') { go('chX', 1400, 0, 'n23'); go('chB', 60, 0, 'n23'); fade(); }
  if (id === 'flip') { go('chB', 90, 0, 'n35'); go('chZ', -200); kf.chO = [{ t: at(0), v: 0 }, { t: at(d * 0.1), v: 100 }]; }
  if (id === 'roll') { go('chX', -450); go('chC', -360); fade(); }
  if (id === 'vortex') {
    /* 1 周半しながら、半径を縮めて集まる */
    const N = 12, L = [...Array(N + 1).keys()], r = (i: number) => 800 * (1 - i / N) ** 2, w = (i: number) => (1 - i / N) * Math.PI * 3;
    kf.chX = L.map((i) => ({ t: at((d * i) / N), v: Math.round(r(i) * Math.cos(w(i))) }));
    kf.chY = L.map((i) => ({ t: at((d * i) / N), v: Math.round(r(i) * Math.sin(w(i))) }));
    go('chZ', 1500); go('chC', 540); fade();
  }
  if (id === 'flick') kf.chO = [0, 100, 0, 80, 10, 100].map((v, i) => ({ t: at((d * i) / 5), v, e: 'hold' as const }));
  /* 続く動き：クリップの終わりまで、同じ動きのキーフレームを並べる（長いクリップは 100 回まで） */
  const len = Math.max(0.1, c.out - c.in), times = (p: number) => [...Array(Math.min(100, Math.ceil(len / p))).keys()].map((i) => i * p);
  if (id === 'wave') {
    kf.chY = [{ t: at(0), v: 0, e: 'n20' }, ...times(1.2).flatMap((b): Kf[] => [{ t: at(b + 0.3), v: -45, e: 'n20' }, { t: at(b + 0.9), v: 45, e: 'n20' }])];
    kf.chC = [{ t: at(0), v: 0, e: 'n20' }, ...times(1.2).flatMap((b): Kf[] => [{ t: at(b + 0.6), v: 8, e: 'n20' }, { t: at(b + 1.2), v: -8, e: 'n20' }])];
  }
  /* 0.5 秒ごと（120 BPM） */
  if (id === 'beat') kf.chZ = times(0.5).flatMap((b): Kf[] => [{ t: at(b), v: 0 }, { t: at(b + 0.06), v: -260, e: 'n11' }, { t: at(b + 0.4), v: 0 }]);
  /* 最後の文字も、クリップの終わりまでに消える */
  if (id === 'inout') {
    const n = String(c.label || '').replace(/\s/g, '').length, D = Math.max(0, +(c.chD ?? CAM_FX_DEF.chD)), e = Math.max(d, len - d - D * Math.max(0, n - 1));
    kf.chZ = [{ t: at(0), v: -1500, e: 'out' }, { t: at(d), v: 0 }, { t: at(e), v: 0, e: 'in' }, { t: at(e + d), v: 3000 }];
    kf.chO = [{ t: at(0), v: 0 }, { t: at(d * 0.4), v: 100 }, { t: at(e + d * 0.5), v: 100 }, { t: at(e + d), v: 0 }];
    if (e === d) { kf.chZ.splice(2, 1); kf.chZ[1].e = 'in'; }
  }
  c.kf = { ...(c.kf || {}), ...kf };
  return true;
}
/** 文字ごとの動きをなくす */
export function charClear(c: any): void {
  CHAR_KEYS.forEach((k) => { if (c.kf && c.kf[k]) clearKf(c, k as any); delete c[k]; });
  delete c.ch3;
}
/* 動きの見分け：項目ごとの、はじめの 2 つのキーフレームと数（3 つまで）。長さを変えても同じものとして扱う */
const moveSig = (c: any): string => JSON.stringify(CHAR_KEYS.map((k) => {
  const L: Kf[] = (c.kf && c.kf[k]) || [];
  return L.length ? [Math.min(3, L.length), ...L.slice(0, 2).flatMap((q) => [Math.round((q.t - L[0].t) * 1000), q.v, q.e || ''])] : c[k] || 0;
}));
/** いまの文字ごとの動き：プリセットの id。3D でない・付けていなければ ''、手で変えたものは 'x' */
export function charMoveOf(c: any): string {
  if (!isChar3(c) || !c.d3) return '';
  const now = moveSig(c), base = { in: c.in, out: c.out, label: c.label, chD: c.chD };
  const m = CHAR_MOVES.find(([id]) => { const o: any = { ...base }; charMove(o, id); return moveSig(o) === now; });
  return m ? m[0] : 'x';
}
/** 文字ごとの動きがあるか（モーションブラー） */
export const charMoves = (c: any): boolean => isChar3(c) && CHAR_KEYS.some((k) => c.kf && c.kf[k] && c.kf[k].length > 1);

/* ---------- 動きの通り道の曲線 ---------- */
// 曲線は、キーフレームの手（o 出る側・i 入る側。値との差）で持つ。位置の 3 つの項目に、同じ時刻のキーフレームをそろえて付ける
export function curved(c: any, keys: string[]): boolean {
  return keys.some((k) => ((c.kf && c.kf[k]) || []).some((q: Kf) => q.o != null || q.i != null));
}
/** なめらかな曲線にする。ts：キーフレームの時刻（タイムラインの秒） */
export function curvePath(c: any, keys: string[], ts: number[]): void {
  const s = ts.map((T) => +(c.in + (T - c.start)).toFixed(4));
  if (s.length < 2) return;
  if (!c.kf) c.kf = {};
  keys.forEach((k) => {
    const was: Kf[] = c.kf[k] || [], v = ts.map((T) => num3(c, k, T, k === 'cz' ? undefined : 0)), l: Kf[] = s.map((t, i) => {
      const old = was.find((q) => Math.abs(q.t - t) < 0.004), e = old ? old.e : [...was].reverse().find((q) => q.t < t)?.e, o: Kf = { t, v: +v[i].toFixed(4) };
      if (e) o.e = e;
      return o;
    });
    // 前後のキーフレームを結ぶ向きに手を出す（間隔の違いも見る）。端は、となりへ向ける
    l.forEach((q, i) => {
      const a = l[i - 1], b = l[i + 1], g = a && b ? (b.v - a.v) / (b.t - a.t) : 0;
      if (b) q.o = +(a ? (g * (b.t - q.t)) / 3 : (b.v - q.v) / 3).toFixed(4);
      if (a) q.i = +(b ? (-g * (q.t - a.t)) / 3 : (a.v - q.v) / 3).toFixed(4);
    });
    c.kf[k] = l;
  });
}
export function straightPath(c: any, keys: string[]): void {
  keys.forEach((k) => { if (c.kf && c.kf[k]) c.kf[k] = c.kf[k].map((q: Kf) => { const n = { ...q }; delete n.o; delete n.i; return n; }); });
}
export { interp };
