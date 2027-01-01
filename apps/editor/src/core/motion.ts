// 動きのファイル（VRMA・VMD・BVH・VPD）を、どのキャラクターにも使える形で読む（docs/character-3d-plan.md の C5）。計算だけ。
//   姿勢の値の意味は core/pose3.ts と同じ：T ポーズを 0 とした、人型の部位ごとの回転。向きは、キャラクターの左・上・前が＋
//   腰の移動は、腰の高さを 1 とした量。VMD は、標準の骨組みに当てて足の IK まで解いてから渡す（MMD のモデルには、もとの値のまま渡す：raw）
//   時刻だけで決まるので、シークしても書き出しでも同じ姿勢になる
import { I, add, axisQ, between, parentIn, qi, qm, qn, rot, sub, type Q, type V } from './pose3';

export interface MPose { q: Record<string, Q>; p: V | null; w: Record<string, number> }
/** p 場所、a 見ている先、x 画面の右の向き、f 縦の画角（度） */
export interface CamKey { p: V; a: V; x: V; f: number }
interface CamRaw { p: V; a: V; r: number; f: number }
export interface Motion {
  /** vrma・vmd・bvh・vpd */
  k: string; d: number; n: number; ex: string[];
  at(t: number): MPose;
  /** MMD のボーンの名前ごとの、もとの値（three.js の向き）。ik：足の IK を使うか */
  raw?(t: number): { b: Record<string, { q: Q; p: V }>; ik: (n: string) => boolean };
  /** カメラ（MMD の単位、three.js の向き）。cut：場面が切り替わる時刻 */
  cam?: { at(t: number): CamKey; cut: number[]; d: number };
}
const RE = /\.(vrma|vmd|bvh|vpd)$/i;
export const isMotionFile = (n: string): boolean => RE.test(n);
const lerpV = (a: V, b: V, k: number): V => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export function slerp(a: Q, b: Q, k: number): Q {
  let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (c < 0) { c = -c; s = -1; }
  let x = 1 - k, y = k * s; if (c < 0.9999) { const w = Math.acos(c), n = Math.sin(w); x = Math.sin((1 - k) * w) / n; y = (Math.sin(k * w) / n) * s; }
  return qn([a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y, a[3] * x + b[3] * y]);
}
/** 並んだ時刻 T の中で、t 以下の最後の番号（なければ -1） */
function find(T: ArrayLike<number>, t: number): number { let a = 0, b = T.length; while (a < b) { const m = (a + b) >> 1; if (T[m] <= t) a = m + 1; else b = m; } return a - 1; }
/** MMD の補間（0〜1 の曲線） */
export function ease(x1: number, y1: number, x2: number, y2: number, x: number): number {
  if (x <= 0) return 0; if (x >= 1) return 1; if (x1 === y1 && x2 === y2) return x; let a = 0, b = 1, s = x;
  for (let i = 0; i < 24; i++) { const u = 1 - s, v = 3 * u * u * s * x1 + 3 * u * s * s * x2 + s * s * s; if (Math.abs(v - x) < 1e-6) break; if (v < x) a = s; else b = s; s = (a + b) / 2; }
  const u = 1 - s; return 3 * u * u * s * y1 + 3 * u * s * s * y2 + s * s * s;
}

/* ================= MMD の標準の骨組み ================= */
/* 大きさは MMD の単位。足の付け根のまん中を腰とする（ui/three/mmd.ts と同じ） */
const M0: Record<string, V> = { センター: [0, 8, 0], 下半身: [0, 12, 0], 足: [1, 11, 0], ひざ: [1, 6, 0.1], 足首: [1, 1.4, -0.3], 足ＩＫ: [1, 1.4, -0.3], つま先ＩＫ: [1, 0, 1.4] };
const HIP: V = [0, 11, 0], ARM = axisQ([0, 0, 1], (37 * Math.PI) / 180), ARMR = qi(ARM);
/** もとの腰と下半身の回る中心の差（腰の高さを 1 とした量） */
const LOW: V = [0, (HIP[1] - M0.下半身[1]) / HIP[1], 0];
const BODY: [string, string][] = [['spine', '上半身'], ['chest', '上半身2'], ['upperChest', '上半身3'], ['neck', '首'], ['head', '頭']];
const FNG: [string, string][] = [['Index', '人指'], ['Middle', '中指'], ['Ring', '薬指'], ['Little', '小指']];
type Loc = (n: string) => { q: Q; p: V } | null;
/** MMD のボーンの値から、人型の姿勢を作る */
export function fromMmd(g: Loc, ik: (n: string) => boolean): { q: Record<string, Q>; p: V } {
  const o: Record<string, Q> = {}, q = (n: string): Q => (g(n) || { q: I }).q, any = (...n: string[]) => n.some((x) => !!g(x));
  /* 腰：全ての親 → センター → グルーブ → 腰。それぞれの位置を中心に回る */
  let R: Q = I, X: V = [0, 0, 0]; const org: Record<string, V> = { 全ての親: [0, 0, 0], センター: M0.センター, グルーブ: [0, 8.2, 0], 腰: [0, 11.5, 0] }; let was: V = [0, 0, 0];
  for (const n of ['全ての親', 'センター', 'グルーブ', '腰']) { const b = g(n); X = add(X, rot(R, add(sub(org[n], was), b ? b.p : [0, 0, 0]))); if (b) R = qm(R, b.q); was = org[n]; }
  const hip = add(X, rot(R, sub(HIP, was))), low = q('下半身'); o.hips = R; o.lowerBody = low;
  BODY.forEach(([r, n]) => { if (any(n)) o[r] = q(n); });
  /* 腕：斜めに下がった形から、T ポーズにそろえる。捩りのボーンは、すぐ上の骨に合わせる */
  for (const [s, j, z] of [['left', '左', ARM], ['right', '右', ARMR]] as [string, string, Q][]) {
    const zi = qi(z), same = (x: Q): Q => qm(qm(z, x), zi);
    if (any(j + '肩', j + '肩P')) o[s + 'Shoulder'] = qm(q(j + '肩P'), q(j + '肩'));
    if (any(j + '腕', j + '肩C', j + '腕捩')) o[s + 'UpperArm'] = qm(qm(q(j + '肩C'), qm(q(j + '腕'), q(j + '腕捩'))), zi);
    if (any(j + 'ひじ', j + '手捩')) o[s + 'LowerArm'] = same(qm(q(j + 'ひじ'), q(j + '手捩')));
    if (any(j + '手首')) o[s + 'Hand'] = same(q(j + '手首'));
    ['Metacarpal', 'Proximal', 'Distal'].forEach((p, i) => { if (any(j + '親指' + i)) o[s + 'Thumb' + p] = same(q(j + '親指' + i)); });
    FNG.forEach(([f, n]) => ['Proximal', 'Intermediate', 'Distal'].forEach((p, i) => { if (any(j + n + (i + 1))) o[s + f + p] = same(q(j + n + (i + 1))); }));
    /* 足 */
    const k = s === 'left' ? 1 : -1, side = (v: V): V => [v[0] * k, v[1], v[2]], A0 = side(M0.足), K0 = side(M0.ひざ), F0 = side(M0.足首), T0 = side(M0.つま先ＩＫ);
    const wl = qm(R, low), lowAt = add(X, rot(R, sub(M0.下半身, was))), A = add(lowAt, rot(wl, sub(A0, M0.下半身))), up = sub(K0, A0), dn = sub(F0, K0);
    let q1 = q(j + '足'), q2 = q(j + 'ひざ'), q3 = q(j + '足首');
    if (ik(j + '足ＩＫ')) {
      const par = g('全ての親') || { q: I, p: [0, 0, 0] as V }, pp = g(j + '足IK親'), P = pp ? pp.p : ([0, 0, 0] as V), b = g(j + '足ＩＫ') || { q: I, p: [0, 0, 0] as V };
      const E = add(par.p, rot(par.q, add(add(F0, P), b.p))), re = qm(par.q, b.q), to = rot(qi(wl), sub(E, A)), a = Math.hypot(...up), c = Math.hypot(...dn);
      /* ひざは左右の軸だけで曲がる。付け根から足首までの長さが合う角度を探す */
      const len = (w: number) => Math.hypot(...add(up, rot(axisQ([1, 0, 0], w), dn))), D = Math.max(Math.abs(a - c) + 0.01, Math.min(len(0), Math.hypot(...to))); let lo = 0, hi = Math.PI * 0.97;
      for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (len(m) > D) lo = m; else hi = m; }
      q2 = axisQ([1, 0, 0], (lo + hi) / 2); const v = rot(q1, add(up, rot(q2, dn))); if (Math.hypot(...to) > 1e-6) q1 = qm(between(v, to), q1);
      if (ik(j + 'つま先ＩＫ')) { const w = qm(qm(wl, q1), q2), tp = g(j + 'つま先ＩＫ'), t = rot(qi(w), rot(re, add(sub(T0, F0), tp ? tp.p : [0, 0, 0]))); q3 = qm(between(rot(q3, sub(T0, F0)), t), q3); }
    }
    o[s + 'UpperLeg'] = q1; o[s + 'LowerLeg'] = q2; o[s + 'Foot'] = q3; if (any(j + 'つま先')) o[s + 'Toes'] = q(j + 'つま先');
  }
  return { q: o, p: sub(hip, HIP).map((x) => x / HIP[1]) as V };
}
/* 表情の名前：MMD ↔ VRM */
const FACE: [string, string][] = [['あ', 'aa'], ['い', 'ih'], ['う', 'ou'], ['え', 'ee'], ['お', 'oh'], ['まばたき', 'blink'], ['ウィンク', 'blinkLeft'], ['ウィンク右', 'blinkRight'], ['にこり', 'happy'], ['怒り', 'angry'], ['困る', 'sad'], ['なごみ', 'relaxed'], ['びっくり', 'surprised']];
/** 動きの表情の強さを、モデルにある表情の名前に合わせる */
export function faceFor(w: Record<string, number>, has: (n: string) => boolean): Record<string, number> {
  const o: Record<string, number> = {}, put = (n: string, v: number) => { o[n] = Math.min(1, Math.max(o[n] || 0, v)); };
  Object.keys(w).forEach((n) => { if (has(n)) return put(n, w[n]); const a = n === '笑い' ? 'blink' : n === 'ウィンク２' ? 'blinkLeft' : n === 'ｳｨﾝｸ２右' ? 'blinkRight' : (FACE.find((x) => x[0] === n) || FACE.find((x) => x[1] === n && has(x[0]))?.slice().reverse() || [])[1]; if (a && has(a)) put(a, w[n]); }); return o;
}

/* ================= VMD ================= */
const sjis = (b: Uint8Array): string => { const e = b.indexOf(0); return new TextDecoder('shift_jis').decode(e < 0 ? b : b.subarray(0, e)).replace(/\ufffd+$/, ''); };
/* 名前の書き方の違いをそろえる（足IK・足ＩＫ、１・1） */
export const mmdName = (n: string): string => n.normalize('NFKC').replace(/(足|つま先)IK$/, '$1ＩＫ');
export function parseVmd(buf: ArrayBuffer): Motion {
  const v = new DataView(buf), u = new Uint8Array(buf), old = sjis(u.subarray(0, 30)) === 'Vocaloid Motion Data file'; if (!/^Vocaloid Motion Data/.test(sjis(u.subarray(0, 30)))) throw new Error('VMD の形式が正しくありません');
  let p = old ? 40 : 50; const f = (o: number) => v.getFloat32(o, true), n32 = (size: number) => { if (p + 4 > buf.byteLength) return 0; const n = v.getUint32(p, true); p += 4; if (p + n * size > buf.byteLength) throw new Error('VMD のデータが途中で切れています'); return n; };
  type K = { t: number; q: Q; p: V; b: Uint8Array }; const B: Record<string, K[]> = {}, E: Record<string, { t: number; v: number }[]> = {}; let last = 0, nb = 0;
  for (let n = n32(111); n > 0; n--, p += 111) {
    const nm = mmdName(sjis(u.subarray(p, p + 15))), t = v.getUint32(p + 15, true) / 30, q: Q = [-f(p + 31), -f(p + 35), f(p + 39), f(p + 43)], i = u.subarray(p + 47, p + 63);
    (B[nm] = B[nm] || []).push({ t, q: Math.hypot(...q) > 1e-6 ? qn(q) : I, p: [f(p + 19), f(p + 23), -f(p + 27)], b: i }); last = Math.max(last, t);
  }
  for (let n = n32(23); n > 0; n--, p += 23) { const nm = sjis(u.subarray(p, p + 15)), t = v.getUint32(p + 15, true) / 30; (E[nm] = E[nm] || []).push({ t, v: f(p + 19) }); last = Math.max(last, t); }
  const C: { t: number; k: CamRaw; b: Uint8Array }[] = [];
  for (let n = n32(61); n > 0; n--, p += 61) { const t = v.getUint32(p, true) / 30, d = f(p + 4), a: V = [f(p + 8), f(p + 12), -f(p + 16)]; C.push({ t, k: { a, p: [f(p + 20), f(p + 24), f(p + 28)], r: d, f: v.getUint32(p + 56, true) }, b: u.subarray(p + 32, p + 56) }); }
  n32(28); p += (p >= 4 && p <= buf.byteLength ? v.getUint32(p - 4, true) : 0) * 28; { const n = n32(9); p += n * 9; }
  const KI: { t: number; on: Record<string, boolean> }[] = [];
  if (p + 4 <= buf.byteLength) { let n = v.getUint32(p, true); p += 4; for (; n > 0 && p + 9 <= buf.byteLength; n--) { const t = v.getUint32(p, true) / 30, m = v.getUint32(p + 5, true), on: Record<string, boolean> = {}; p += 9; for (let i = 0; i < m && p + 21 <= buf.byteLength; i++, p += 21) on[mmdName(sjis(u.subarray(p, p + 20)))] = !!u[p + 20]; KI.push({ t, on }); } }
  const by = (a: { t: number }, b: { t: number }) => a.t - b.t, T: Record<string, Float64Array> = {}; [B, E].forEach((x: any) => Object.keys(x).forEach((n) => { x[n].sort(by); T[(x === B ? 'b' : 'e') + n] = Float64Array.from(x[n], (k: any) => k.t); })); KI.sort(by); C.sort(by);
  /* 1 つしかキーのない・動かないボーンも、姿勢として使う */
  Object.keys(B).forEach((n) => { if (B[n].some((k) => k.q[3] < 1 - 1e-9 || k.p.some((x) => Math.abs(x) > 1e-6))) nb++; });
  const loc = (n: string, t: number): { q: Q; p: V } | null => {
    const L = B[n]; if (!L) return null; const i = find(T['b' + n], t), a = L[Math.max(0, i)], b = L[i + 1]; if (i < 0 || !b) return a;
    const x = (t - a.t) / (b.t - a.t), e = (c: number) => ease(b.b[c] / 127, b.b[c + 4] / 127, b.b[c + 8] / 127, b.b[c + 12] / 127, x);
    return { q: slerp(a.q, b.q, e(3)), p: [0, 1, 2].map((c) => (a.p[c] === b.p[c] ? a.p[c] : a.p[c] + (b.p[c] - a.p[c]) * e(c))) as V };
  };
  const ikAt = (t: number) => { const i = find(KI.map((k) => k.t), t); return (n: string) => { const k = KI[Math.max(0, i)]; return !k || k.on[n] !== false; }; };
  const face = (t: number) => { const w: Record<string, number> = {}; Object.keys(E).forEach((n) => { const L = E[n], i = find(T['e' + n], t), a = L[Math.max(0, i)], b = L[i + 1]; w[n] = i < 0 || !b ? a.v : a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t); }); return w; };
  const has = Object.keys(B).length > 0, m: Motion = { k: 'vmd', d: last, n: nb, ex: Object.keys(E).filter((n) => E[n].some((k) => k.v > 0)), at: (t) => { const w = face(t); if (!has) return { q: {}, p: null, w }; return { ...fromMmd((n) => loc(n, t), ikAt(t)), w }; } };
  if (has) m.raw = (t) => { const b: Record<string, { q: Q; p: V }> = {}; Object.keys(B).forEach((n) => { b[n] = loc(n, t)!; }); return { b, ik: ikAt(t) }; };
  if (C.length) {
    const ct = C.map((k) => k.t), cut: number[] = []; C.forEach((k, i) => { if (i && k.t - C[i - 1].t < 1.5 / 30) cut.push(k.t); });
    /* 目標点・距離・向きから、カメラの場所を出す（MMD のカメラの向きは、左手系で Y → X → Z） */
    const at = (t: number): CamKey => {
      const i = find(ct, t), a = C[Math.max(0, i)], b = C[i + 1]; let k = a.k;
      if (i >= 0 && b && b.t - a.t >= 1.5 / 30) { const x = (t - a.t) / (b.t - a.t), e = (c: number) => ease(b.b[c * 4] / 127, b.b[c * 4 + 2] / 127, b.b[c * 4 + 1] / 127, b.b[c * 4 + 3] / 127, x), mix = (y: number, z: number, c: number) => y + (z - y) * e(c);
        k = { a: [mix(a.k.a[0], b.k.a[0], 0), mix(a.k.a[1], b.k.a[1], 1), mix(a.k.a[2], b.k.a[2], 2)], p: lerpV(a.k.p, b.k.p, e(3)), r: mix(a.k.r, b.k.r, 4), f: mix(a.k.f, b.k.f, 5) }; }
      const [rx, ry, rz] = k.p, q = qm(axisQ([0, 1, 0], ry), axisQ([1, 0, 0], rx)), P = add(k.a, rot(q, [0, 0, -k.r])); return { p: P, a: add(P, rot(q, [0, 0, -Math.max(1, Math.abs(k.r))])), x: rot(qm(q, axisQ([0, 0, 1], -rz)), [1, 0, 0]), f: k.f };
    };
    m.cam = { at, cut, d: C[C.length - 1].t }; m.d = Math.max(m.d, m.cam.d);
  }
  if (!has && !Object.keys(E).length && !C.length) throw new Error('モーションが入っていません'); return m;
}

/* ================= VPD（ポーズ） ================= */
export function parseVpd(buf: ArrayBuffer): Motion {
  let s = new TextDecoder('shift_jis').decode(buf); if (!/^\s*Vocaloid Pose Data/.test(s)) throw new Error('VPD の形式が正しくありません'); s = s.replace(/\/\/[^\n]*/g, '');
  const B: Record<string, { q: Q; p: V }> = {}, w: Record<string, number> = {}, num = (x: string) => x.split(',').map(Number); let m: RegExpExecArray | null;
  const rb = /Bone\d+\s*\{\s*([^\r\n]+)\s+([^;]+);\s*([^;]+);/g, rm = /Morph\d+\s*\{\s*([^\r\n]+)\s+([^;]+);/g;
  while ((m = rb.exec(s))) { const p = num(m[2]), q = num(m[3]); if (p.length === 3 && q.length === 4 && [...p, ...q].every(Number.isFinite) && Math.hypot(...q) > 1e-6) B[mmdName(m[1].trim())] = { p: [p[0], p[1], -p[2]], q: qn([-q[0], -q[1], q[2], q[3]]) }; }
  while ((m = rm.exec(s))) { const v = Number(m[2]); if (Number.isFinite(v)) w[m[1].trim()] = v; }
  if (!Object.keys(B).length) throw new Error('ポーズが入っていません');
  /* 足ＩＫ が入っていないポーズは、足の骨の向きをそのまま使う */
  const ps = { ...fromMmd((n) => B[n] || null, (n) => !!B[n]), w }; return { k: 'vpd', d: 0, n: Object.keys(B).length, ex: Object.keys(w), at: () => ps };
}

/* ================= 骨組みのある動き（VRMA・BVH） ================= */
export interface Node { par: number; q: Q; p: V; rq?: (t: number) => Q; rp?: (t: number) => V }
/** もとの姿勢が T ポーズでなくても、腕と足の向きをそろえて、人型の姿勢にする。tpose：もとの姿勢が T ポーズと決まっている（VRMA） */
function skel(N: Node[], role: Record<string, number>, tpose: boolean): (t: number) => { q: Record<string, Q>; p: V | null } {
  const W: Q[] = [], X: V[] = [], go = (i: number): void => { if (W[i]) return; const n = N[i]; if (n.par < 0) { W[i] = n.q; X[i] = n.p; return; } go(n.par); W[i] = qm(W[n.par], n.q); X[i] = add(X[n.par], rot(W[n.par], n.p)); }; N.forEach((_, i) => go(i));
  const who: Record<number, string> = {}; Object.keys(role).forEach((r) => { who[role[r]] = r; }); const has = (r: string) => role[r] != null, at = (r: string) => X[role[r]];
  /* 向き：左足の付け根が左（+X）、頭が上（+Y）になるように、全体を回す */
  let B: Q = I; const l = has('leftUpperLeg') ? 'UpperLeg' : 'UpperArm', top = ['head', 'neck', 'upperChest', 'chest', 'spine'].find(has);
  if (!tpose && has('left' + l) && has('right' + l) && top) {
    const up = sub(at(top), at('hips')), b1 = between(up, [0, 1, 0]), k = Math.abs(up[1]) > 0.7 * Math.hypot(...up) ? (up[1] > 0 ? I : b1) : Math.abs(up[2]) > Math.abs(up[0]) ? between([0, 0, Math.sign(up[2])], [0, 1, 0]) : between([Math.sign(up[0]), 0, 0], [0, 1, 0]);
    const x = rot(k, sub(at('left' + l), at('right' + l))); B = qm(axisQ([0, 1, 0], Math.atan2(x[2], x[0])), k);
  }
  /* もとの骨の向きを、T ポーズの向きへそろえる回転 */
  const z: Record<string, Q> = {}, dir = (a: string, b: string, to: V) => { const v = rot(B, sub(at(b), at(a))); return Math.hypot(...v) > 1e-6 ? between(v, to) : I; };
  if (!tpose) for (const [s, x] of [['left', 1], ['right', -1]] as [string, number][]) {
    if (has(s + 'UpperArm') && has(s + 'LowerArm')) z[s + 'UpperArm'] = dir(s + 'UpperArm', s + 'LowerArm', [x, 0, 0]);
    if (has(s + 'LowerArm')) z[s + 'LowerArm'] = has(s + 'Hand') ? dir(s + 'LowerArm', s + 'Hand', [x, 0, 0]) : z[s + 'UpperArm'] || I;
    Object.keys(role).forEach((r) => { if (r.indexOf(s) === 0 && /Hand|Thumb|Index|Middle|Ring|Little/.test(r)) z[r] = z[s + 'LowerArm'] || I; });
    if (has(s + 'UpperLeg') && has(s + 'LowerLeg')) z[s + 'UpperLeg'] = dir(s + 'UpperLeg', s + 'LowerLeg', [0, -1, 0]);
    if (has(s + 'LowerLeg')) z[s + 'LowerLeg'] = has(s + 'Foot') ? dir(s + 'LowerLeg', s + 'Foot', [0, -1, 0]) : z[s + 'UpperLeg'] || I;
  }
  const Bi = qi(B), roles = Object.keys(role), foot = Math.min(...X.map((x) => rot(B, x)[1])), H = has('hips') ? Math.max(1e-6, rot(B, at('hips'))[1] - (tpose ? 0 : foot)) : 1;
  const chain = roles.map((r) => { const L: number[] = []; let i = role[r]; do { L.unshift(i); i = N[i].par; } while (i >= 0 && !who[i]); return { r, L, p: i >= 0 ? who[i] : '', on: L.some((j) => !!N[j].rq) }; }).filter((x) => x.on || Object.keys(z).length);
  return (t) => {
    const o: Record<string, Q> = {}; chain.forEach(({ r, L, p }) => { let q: Q = I; L.forEach((i) => { const n = N[i], wp = n.par < 0 ? I : W[n.par]; if (n.rq) q = qm(q, qm(qm(wp, n.rq(t)), qi(W[i]))); }); q = qm(qm(B, q), Bi); o[r] = qn(qm(qm(z[p] || I, q), qi(z[r] || I))); });
    if (!has('hips')) return { q: o, p: null }; let i = role.hips, mv = false, L: number[] = []; for (; i >= 0; i = N[i].par) { L.unshift(i); if (N[i].rp) mv = true; } if (!mv) return { q: o, p: null };
    let w: Q = I, x: V = [0, 0, 0]; L.forEach((j) => { const n = N[j]; x = add(x, rot(w, n.rp ? n.rp(t) : n.p)); w = qm(w, n.rq ? n.rq(t) : n.q); }); return { q: o, p: sub(rot(B, x), rot(B, at('hips'))).map((y) => y / H) as V };
  };
}

/* ---------- VRMA（glTF） ---------- */
export function parseVrma(buf: ArrayBuffer): Motion {
  const v = new DataView(buf); if (buf.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error('VRMA の形式が正しくありません');
  const n = v.getUint32(12, true), js = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), bin = 20 + n + 8, x = (js.extensions || {}).VRMC_vrm_animation; if (!x) throw new Error('VRM 用のモーションが入っていません');
  const acc = (i: number): Float32Array => { const a = js.accessors[i], w = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as any)[a.type], o = new Float32Array(a.count * w), b = js.bufferViews[a.bufferView], sz = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5126: 4 } as any)[a.componentType], st = b.byteStride || sz * w, at = bin + (b.byteOffset || 0) + (a.byteOffset || 0);
    for (let r = 0; r < a.count; r++) for (let c = 0; c < w; c++) { const q = at + r * st + c * sz; o[r * w + c] = a.componentType === 5126 ? v.getFloat32(q, true) : a.componentType === 5122 ? Math.max(-1, v.getInt16(q, true) / 32767) : a.componentType === 5123 ? v.getUint16(q, true) / 65535 : a.componentType === 5120 ? Math.max(-1, v.getInt8(q) / 127) : v.getUint8(q) / 255; } return o; };
  const nodes: any[] = js.nodes || [], N: Node[] = nodes.map((q) => ({ par: -1, q: qn(q.rotation || I), p: q.translation || [0, 0, 0] })); nodes.forEach((q, i) => (q.children || []).forEach((c: number) => { N[c].par = i; }));
  let d = 0; ((js.animations || [])[0]?.channels || []).forEach((c: any) => {
    const s = js.animations[0].samplers[c.sampler], T = acc(s.input), O = acc(s.output), i = c.target.node, w = c.target.path === 'rotation' ? 4 : 3, cub = s.interpolation === 'CUBICSPLINE', step = s.interpolation === 'STEP'; if (i == null || !N[i] || c.target.path === 'scale' || c.target.path === 'weights') return; d = Math.max(d, T[T.length - 1] || 0);
    const val = (k: number): any => { const a = (cub ? k * 3 + 1 : k) * w; return Array.from(O.subarray(a, a + w)); }, f = (t: number): any => { const k = find(T, t); if (k < 0) return val(0); if (k >= T.length - 1 || step) return val(Math.min(k, T.length - 1)); const y = (t - T[k]) / (T[k + 1] - T[k]); return w === 4 ? slerp(val(k), val(k + 1), y) : lerpV(val(k), val(k + 1), y); };
    if (w === 4) N[i].rq = f; else N[i].rp = f;
  });
  const role: Record<string, number> = {}, hb = (x.humanoid || {}).humanBones || {}; Object.keys(hb).forEach((r) => { if (N[hb[r].node]) role[r] = hb[r].node; });
  const ex: [string, number][] = [], es = x.expressions || {}; [es.preset, es.custom].forEach((g) => Object.keys(g || {}).forEach((r) => { if (N[g[r].node] && N[g[r].node].rp) ex.push([r, g[r].node]); }));
  const f = skel(N, role, true); if (!Object.keys(role).length && !ex.length) throw new Error('モーションが入っていません');
  return { k: 'vrma', d, n: Object.keys(role).filter((r) => N[role[r]].rq).length, ex: ex.map((e) => e[0]), at: (t) => { const w: Record<string, number> = {}; ex.forEach(([r, i]) => { w[r] = Math.max(0, Math.min(1, N[i].rp!(t)[0])); }); return { ...f(t), w }; } };
}

/* ---------- BVH ---------- */
/** 骨の名前から、人型の部位を当てる */
export function rolesByName(names: string[]): Record<string, number> {
  const o: Record<string, number> = {}, L = names.map((n) => n.replace(/^.*[:|]/, '').replace(/^(mixamorig\d*|bip0*1|j_bip_[clr]?|def[-_])/i, (m) => (/j_bip_l/i.test(m) ? 'left' : /j_bip_r/i.test(m) ? 'right' : '')).toLowerCase());
  const side = L.map((n) => { const m = /^(left|right|l(?=[^a-z]|collar|shldr|shoulder|forearm|hand|thigh|shin|foot|clav|hip|knee|ankle|elbow|wrist|upperarm|lowerarm)|r(?=[^a-z]|collar|shldr|shoulder|forearm|hand|thigh|shin|foot|clav|hip|knee|ankle|elbow|wrist|upperarm|lowerarm))/.exec(n) || /[^a-z](left|right|l|r)$/.exec(n); return m ? (m[1][0] === 'l' ? 'left' : 'right') : ''; });
  const base = L.map((n, i) => (side[i] ? n.replace(/^(left|right|l|r)/, '').replace(/[^a-z](left|right|l|r)$/, '') : n).replace(/[^a-z0-9]/g, '')), put = (r: string, i: number) => { if (i >= 0 && o[r] == null) o[r] = i; }, mid = (re: RegExp) => base.findIndex((b, i) => !side[i] && re.test(b));
  put('hips', mid(/^(hips?|pelvis|root|reference)$/) >= 0 ? (mid(/^(hips?|pelvis)$/) >= 0 ? mid(/^(hips?|pelvis)$/) : mid(/^(root|reference)$/)) : 0);
  const sp = base.map((b, i) => (!side[i] && /^(spine\d*|chest\d*|upperchest|torso|abdomen|lowerback)$/.test(b) ? i : -1)).filter((i) => i >= 0); put('spine', sp.length ? sp[0] : -1); if (sp.length > 1) put('chest', sp[1]); if (sp.length > 2) put('upperChest', sp[sp.length - 1]);
  put('neck', mid(/^neck1?$/)); put('head', mid(/^head$/));
  for (const s of ['left', 'right']) {
    const g = (re: RegExp) => base.findIndex((b, i) => side[i] === s && re.test(b)), arm = g(/^(upperarm|uparm|arm|shldr)$/);
    put(s + 'UpperArm', arm >= 0 ? arm : g(/^shoulder$/)); put(s + 'Shoulder', arm >= 0 ? g(/^(shoulder|collar|clavicle)$/) : g(/^(collar|clavicle)$/)); put(s + 'LowerArm', g(/^(forearm|lowerarm|lowarm|elbow)$/)); put(s + 'Hand', g(/^(hand|wrist)$/));
    put(s + 'UpperLeg', g(/^(upleg|upperleg|thigh|hip)$/)); put(s + 'LowerLeg', g(/^(leg|lowerleg|lowleg|shin|calf|knee)$/)); put(s + 'Foot', g(/^(foot|ankle)$/)); put(s + 'Toes', g(/^(toebase|toes?|ball)$/));
    ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].forEach((f) => { const k = f === 'Little' ? '(little|pinky)' : f.toLowerCase(); (f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']).forEach((p, i) => put(s + f + p, g(new RegExp('^(hand)?' + k + '(finger)?0?' + (i + 1) + '$')))); });
  }
  return o;
}
export function parseBvh(text: string): Motion {
  const w = text.split(/\s+/).filter(Boolean); let i = 0; const next = () => w[i++], num = () => { const x = Number(next()); if (!Number.isFinite(x)) throw new Error('BVH の形式が正しくありません'); return x; }; if (next() !== 'HIERARCHY') throw new Error('BVH の形式が正しくありません');
  const N: (Node & { ch: string[]; at: number; n: string })[] = []; let cn = 0; const st: number[] = [];
  for (; i < w.length && w[i] !== 'MOTION';) { const k = next();
    if (k === 'ROOT' || k === 'JOINT') { let n = next(); while (w[i] !== '{' && i < w.length) n += ' ' + next(); N.push({ n, par: st.length ? st[st.length - 1] : -1, q: I, p: [0, 0, 0], ch: [], at: 0 }); next(); st.push(N.length - 1); }
    else if (k === 'End') { next(); next(); st.push(-2); } else if (k === '}') st.pop();
    else if (k === 'OFFSET') { const v: V = [num(), num(), num()], s = st[st.length - 1]; if (s >= 0) N[s].p = v; }
    else if (k === 'CHANNELS') { const c = num(), s = N[st[st.length - 1]]; if (!s) throw new Error('BVH の形式が正しくありません'); s.at = cn; for (let j = 0; j < c; j++) s.ch.push(next().toLowerCase()); cn += c; } }
  if (next() !== 'MOTION' || !/^Frames:?$/i.test(next() || '')) throw new Error('BVH のモーションが見つかりません'); if (w[i] === ':') i++; const F = num(); while (i < w.length && !/^Time:?$/i.test(w[i])) i++; i++; const dt = num(), D = new Float32Array(F * cn); if (w.length - i < D.length || !(dt > 0) || !F) throw new Error('BVH のデータが途中で切れています'); for (let j = 0; j < D.length; j++) D[j] = num();
  const AX: Record<string, V> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, d = (F - 1) * dt;
  N.forEach((n) => {
    const qa = (f: number): Q => { let q: Q = I; n.ch.forEach((c, j) => { if (c.slice(1) === 'rotation') q = qm(q, axisQ(AX[c[0]], (D[f * cn + n.at + j] * Math.PI) / 180)); }); return q; }, pa = (f: number): V => { const p = n.p.slice() as V; n.ch.forEach((c, j) => { if (c.slice(1) === 'position') p['xyz'.indexOf(c[0])] = D[f * cn + n.at + j]; }); return p; };
    const mix = <T>(t: number, g: (f: number) => T, m: (a: T, b: T, k: number) => T): T => { const x = Math.max(0, Math.min(F - 1, t / dt)), a = Math.floor(x + 1e-6); return a >= F - 1 || x - a < 1e-6 ? g(a) : m(g(a), g(a + 1), x - a); };
    if (n.ch.some((c) => /rotation$/.test(c))) n.rq = (t) => mix(t, qa, slerp); if (n.par < 0 && n.ch.some((c) => /position$/.test(c))) n.rp = (t) => mix(t, pa, lerpV);
  });
  return fromBones(N, N.map((n) => n.n), d, 'bvh');
}
/** 骨の並びと名前から、人の動きを作る（BVH・FBX） */
export function fromBones(N: Node[], names: string[], d: number, k: string): Motion {
  const role = rolesByName(names); if (role.leftUpperLeg == null && role.leftUpperArm == null) throw new Error('人のモーションとして読み取れるボーンの名前がありません');
  /* 腰の位置は、もとの姿勢ではなく、最初のコマの高さを基準にする（OFFSET の原点は、床のことも腰のこともある） */
  const f = skel(N, role, false), p0 = f(0).p, base = (p: V | null): V | null => (p && p0 ? sub(p, p0) : p); return { k, d, n: Object.keys(role).length, ex: [], at: (t) => { const x = f(t); return { q: x.q, p: base(x.p), w: {} }; } };
}
export function parseMotion(buf: ArrayBuffer, name: string): Motion { const e = (RE.exec(name) || [])[1]?.toLowerCase(); return e === 'vmd' ? parseVmd(buf) : e === 'vpd' ? parseVpd(buf) : e === 'bvh' ? parseBvh(new TextDecoder().decode(buf)) : parseVrma(buf); }

/* ================= クリップの動き ================= */
// c.mos = [{ id, m 素材の番号, t 始める時刻（素材の秒）, v 速さ %, f 動きの始まり（秒）, l 'loop' 繰り返す・'once' 最後の姿勢で止める, x 前の動きとつなぐ秒, w 強さ %, p 1 なら腰の前後左右の移動を使わない }]
export interface MotUse { id: string; m: string; t: number; v?: number; f?: number; l?: string; x?: number; w?: number; p?: number }
export const motsOf = (c: any): MotUse[] => (Array.isArray(c && c.mos) ? c.mos.filter((e: any) => e && e.m && Number.isFinite(+e.t)).slice().sort((a: MotUse, b: MotUse) => a.t - b.t) : []);
/** 動きの中の時刻 */
export function useTime(e: MotUse, s: number, d: number): number { const t = (s - e.t) * ((e.v == null ? 100 : +e.v) / 100) + (+e.f! || 0); if (!(d > 0)) return 0; return e.l === 'once' ? Math.max(0, Math.min(d, t)) : ((t % d) + d) % d; }
/** 素材の秒 s で使う動き：[使い方, 動き, 混ぜる割合] の並び（下から重ねる）。読み込めていない動きは飛ばす */
export function layers(c: any, s: number, get: (m: string) => Motion | null): [MotUse, Motion, number][] {
  const L = motsOf(c), i = L.filter((e) => e.t <= s + 1e-6).length - 1, o: [MotUse, Motion, number][] = [];
  for (let j = i; j >= 0; j--) { const e = L[j], m = get(e.m); if (!m) continue; const x = +e.x! || 0, k = x > 0 && s < e.t + x ? Math.max(0, (s - e.t) / x) : 1; o.unshift([e, m, k * k * (3 - 2 * k)]); if (k >= 1) break; } return o;
}
/** モデルにない部位の回転を、子の部位へ渡す。下半身のないモデル（VRM）では、腰に合わせる */
export function fit(q: Record<string, Q>, p: V | null, has: (r: string) => boolean): { q: Record<string, Q>; p: V | null } {
  const o = { ...q }; let P = p;
  if (o.lowerBody && !has('lowerBody')) { const l = o.lowerBody, h = o.hips || I; if (P) P = add(P, rot(h, sub(rot(l, LOW), LOW))); o.hips = qm(h, l); const c = ['spine', 'chest', 'upperChest', 'neck', 'head'].find((r) => has(r) || o[r]); if (c) o[c] = qm(qi(l), o[c] || I); delete o.lowerBody; }
  ['spine', 'chest', 'upperChest', 'neck', 'leftShoulder', 'rightShoulder'].forEach((r) => { if (!o[r] || has(r)) return; const x = o[r]; delete o[r]; const kid = (n: string) => parentIn((y) => y === r || has(y) || !!o[y], n) === r; Object.keys(PARTS).forEach((n) => { if (n !== r && (has(n) || o[n]) && kid(n)) o[n] = qm(x, o[n] || I); }); });
  return { q: o, p: P };
}
const PARTS: Record<string, 1> = { chest: 1, upperChest: 1, neck: 1, head: 1, leftShoulder: 1, rightShoulder: 1, leftUpperArm: 1, rightUpperArm: 1 };
/** 素材の秒 s の姿勢。動きがなければ null。base：動きのない部位の、もとの向き */
export function motPose(c: any, s: number, get: (m: string) => Motion | null, has: (r: string) => boolean, base: (r: string) => Q): MPose | null {
  const L = layers(c, s, get); if (!L.length) return null; const o: MPose = { q: {}, p: null, w: {} };
  L.forEach(([e, m, k], n) => {
    const g = e.w == null ? 1 : Math.max(0, Math.min(1, +e.w / 100)), a = m.at(useTime(e, s, m.d)), f = fit(a.q, a.p, has);
    if (g < 1) { Object.keys(f.q).forEach((r) => { f.q[r] = slerp(base(r), f.q[r], g); }); if (f.p) f.p = lerpV([0, 0, 0], f.p, g); a.w = { ...a.w }; Object.keys(a.w).forEach((r) => { a.w[r] *= g; }); }
    const p: V = f.p ? (+e.p! ? [0, f.p[1], 0] : f.p) : [0, 0, 0]; if (k >= 1 && !n) { o.q = f.q; o.p = p; o.w = { ...a.w }; return; }
    new Set([...Object.keys(o.q), ...Object.keys(f.q)]).forEach((r) => { o.q[r] = slerp(o.q[r] || base(r), f.q[r] || base(r), k); }); o.p = lerpV(o.p || [0, 0, 0], p, k); new Set([...Object.keys(o.w), ...Object.keys(a.w)]).forEach((x) => { o.w[x] = (o.w[x] || 0) * (1 - k) + (a.w[x] || 0) * k; });
  }); return o;
}

/** MMD のモデルに、もとの値のまま渡せるときの姿勢（足の IK も、もとのまま使う）。ほかの種類の動きが混ざるときは null */
export function rawPose(c: any, s: number, get: (m: string) => Motion | null): { b: Record<string, { q: Q; p: V }>; ik: (n: string) => boolean } | null {
  const L = layers(c, s, get); if (!L.length || L[0][2] < 1 || L.some(([e, m]) => !m.raw || +e.p! || (e.w != null && +e.w !== 100))) return null;
  let o = L[0][1].raw!(useTime(L[0][0], s, L[0][1].d)); L.slice(1).forEach(([e, m, k]) => { const n = m.raw!(useTime(e, s, m.d)), b: typeof o.b = {}, z = { q: I, p: [0, 0, 0] as V }; new Set([...Object.keys(o.b), ...Object.keys(n.b)]).forEach((x) => { const u = o.b[x] || z, v = n.b[x] || z; b[x] = { q: slerp(u.q, v.q, k), p: lerpV(u.p, v.p, k) }; }); o = { b, ik: k > 0.5 ? n.ik : o.ik }; }); return o;
}

/* ================= VMD のカメラ → カメラのキーフレーム ================= */
/** to：MMD の座標を空間（px）へ。roll(p, a, x)：画面の右が x になる傾き（度）。fl(f)：画角から焦点距離。
    30 コマ／秒で読み、まっすぐ結んで十分に合う所のキーフレームは省く。場面の切り替わりは止めて切る */
export function camKeys(m: NonNullable<Motion['cam']>, len: number, to: (v: V) => V, roll: (p: V, a: V, x: V) => number, fl: (f: number) => number): Record<string, { t: number; v: number; e?: string }[]> {
  const K = ['cx', 'cy', 'cz', 'tx', 'ty', 'tz', 'cr', 'fl'], TOL = [2, 2, 2, 2, 2, 2, 0.15, 0.2], end = Math.min(len, m.d), T: number[] = []; for (let i = 0; i / 30 < end + 1e-6; i++) T.push(i / 30); if (!T.length) T.push(0);
  let r0 = 0; const V0 = T.map((t) => { const k = m.at(t + 1e-6), p = to(k.p), a = to(k.a); let r = roll(p, a, sub(to(add(k.p, k.x)), p)); while (r - r0 > 180) r -= 360; while (r - r0 < -180) r += 360; r0 = r; return [...p, ...a, r, fl(k.f)]; });
  const keep = new Set<number>(), hold = new Set<number>(), cut = new Set(m.cut.map((t) => Math.round(t * 30)));
  const go = (a: number, b: number): void => { let w = 0, at = -1; for (let i = a + 1; i < b; i++) for (let c = 0; c < 8; c++) { const d = Math.abs(V0[i][c] - (V0[a][c] + ((V0[b][c] - V0[a][c]) * (i - a)) / (b - a))) / TOL[c]; if (d > w) { w = d; at = i; } } if (w > 1) { keep.add(at); go(a, at); go(at, b); } };
  let a = 0; for (let i = 1; i <= T.length; i++) if (i === T.length || cut.has(i)) { keep.add(a); keep.add(i - 1); if (i < T.length) hold.add(i - 1); go(a, i - 1); a = i; }
  const L = [...keep].sort((x, y) => x - y), o: Record<string, { t: number; v: number; e?: string }[]> = {}; K.forEach((k, c) => { o[k] = L.map((i) => ({ t: +T[i].toFixed(4), v: +V0[i][c].toFixed(c < 6 ? 1 : 2), e: hold.has(i) ? 'hold' : 'linear' })); }); return o;
}
