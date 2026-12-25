// キャラクターのポーズ（docs/character-3d-plan.md の C3）。計算だけ。画面は ui/poseUi.ts、モデルへ入れるのは ui/three/{vrm,mmd}.ts
//   クリップの bq_〜 = [x, y, z, w]：ボーンの回転（親に対する回転。T ポーズを 0 とする）。ない骨は、もとの姿勢（自然に立つ・モデルのまま）
//   クリップの bp_hips = [x, y, z]：腰の移動（腰の高さを 1 とする）
//   座標は three.js と同じ：X はキャラクターの左手側、Y は上、Z は前。どのモデルでも同じ意味なので、別のキャラクターへ貼り付けられる
export type Q = [number, number, number, number];
export type V = [number, number, number];
/** rig：モデルごとの骨組み。off は親の骨からの位置（T ポーズ。腰だけは、モデルの原点から）、z は T ポーズにそろえるための回転（MMD の腕） */
export interface Joint { par: string; off: V; }
export interface Rig { H: number; j: Record<string, Joint>; z: Record<string, Q>; std: Record<string, Q>; raw: Record<string, Q>;
  /** 人型でないモデル（GLB）の骨：[名前, 表示名, 親]。親が先 */
  list?: [string, string, string][]; }
/** 人型以外の、揺れるボーン（髪・スカートなど）。名前は 'x' ＋ もとのファイルの並び順 */
export const isExtra = (n: string): boolean => /^x\d+$/.test(n);
export const listOf = (r: Rig): [string, string, string][] => r.list || BONES;

const FG: [string, string][] = [['Thumb', '親指'], ['Index', '人差し指'], ['Middle', '中指'], ['Ring', '薬指'], ['Little', '小指']];
const seg = (f: string) => (f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']);
/** [名前, 表示名, 親] */
export const BONES: [string, string, string][] = [
  ['hips', '腰', ''], ['lowerBody', '下半身', 'hips'], ['spine', '上半身', 'hips'], ['chest', '胸', 'spine'], ['upperChest', '胸（上）', 'chest'], ['neck', '首', 'upperChest'], ['head', '頭', 'neck'],
];
for (const [s, n] of [['left', '左'], ['right', '右']]) {
  BONES.push([s + 'Shoulder', n + '肩', 'upperChest'], [s + 'UpperArm', n + '腕', s + 'Shoulder'], [s + 'LowerArm', n + 'ひじ', s + 'UpperArm'], [s + 'Hand', n + '手首', s + 'LowerArm'],
    [s + 'UpperLeg', n + '足', 'lowerBody'], [s + 'LowerLeg', n + 'ひざ', s + 'UpperLeg'], [s + 'Foot', n + '足首', s + 'LowerLeg'], [s + 'Toes', n + 'つま先', s + 'Foot']);
}
for (const [s, n] of [['left', '左'], ['right', '右']]) for (const [f, l] of FG) seg(f).forEach((p, i) => BONES.push([s + f + p, n + l + ' ' + (i + 1), i ? s + f + seg(f)[i - 1] : s + 'Hand']));
const PAR: Record<string, string> = {}, LBL: Record<string, string> = {};
BONES.forEach((b) => { PAR[b[0]] = b[2]; LBL[b[0]] = b[1]; });
export const boneLabel = (n: string): string => LBL[n] || n;
export const isFinger = (n: string): boolean => /(Thumb|Index|Middle|Ring|Little)/.test(n);
/** モデルにある骨だけでたどった親 */
export function parentIn(has: (n: string) => boolean, n: string): string { let p = PAR[n]; while (p && !has(p)) p = PAR[p]; return p || ''; }

/* ---------- 計算 ---------- */
export const I: Q = [0, 0, 0, 1];
export const qm = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qi = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
export const qn = (q: Q): Q => { const l = Math.hypot(...q); return l > 1e-9 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1]; };
export const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V, b: V): V => add(a, b, -1);
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V) => Math.hypot(...a);
const unit = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export function rot(q: Q, v: V): V { const u: V = [q[0], q[1], q[2]], t = cross(u, v), w = add(t, t); return add(add(v, w, q[3]), cross(u, w)); }
export function axisQ(a: V, rad: number): Q { const s = Math.sin(rad / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(rad / 2)]; }
/** a の向きを b の向きへ、いちばん短く回す */
export function between(a: V, b: V): Q {
  const u = unit(a), v = unit(b), d = dot(u, v);
  if (d < -0.999999) { const x = Math.abs(u[0]) < 0.9 ? cross(u, [1, 0, 0]) : cross(u, [0, 1, 0]); return axisQ(unit(x), Math.PI); }
  const c = cross(u, v); return qn([c[0], c[1], c[2], 1 + d]);
}

/* ---------- 角度（曲げ・ひねり・開き） ---------- */
/* 骨の種類ごとの軸と符号。腕は X、体と足は Y が骨の向き。右側は、左右が対称になるように符号を変える */
type Ax = { b: [number, number]; t: [number, number]; o: [number, number] };
export function axesFor(n: string): Ax {
  const r = n.slice(0, 5) === 'right' ? -1 : 1;
  if (/Index|Middle|Ring|Little|Hand/.test(n)) return { b: [2, -r], t: [0, 1], o: [1, -r] };
  if (/Shoulder|Arm|Thumb/.test(n)) return { b: [1, -r], t: [0, 1], o: [2, r] };
  if (/UpperLeg/.test(n)) return { b: [0, -1], t: [1, r], o: [2, r] };
  if (/Leg|Foot|Toes/.test(n)) return { b: [0, 1], t: [1, r], o: [2, r] };
  return { b: [0, 1], t: [1, 1], o: [2, -1] };
}
const D = Math.PI / 180, AX: V[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** [曲げ, ひねり, 開き]（度）から回転へ。開き → 曲げ → ひねりの順に重ねる */
export function fromAngles(n: string, a: number[]): Q { const x = axesFor(n), q = (p: [number, number], v: number) => axisQ(AX[p[0]], (v || 0) * p[1] * D); return qm(qm(q(x.o, a[2]), q(x.b, a[0])), q(x.t, a[1])); }
/** 回転から [曲げ, ひねり, 開き]（度） */
export function toAngles(n: string, q: Q): V {
  const x = axesFor(n), i = x.o[0], j = x.b[0], k = x.t[0], e = (j - i + 3) % 3 === 1 ? 1 : -1;
  /* R = Ri·Rj·Rk の角度を、軸を回した結果から求める */
  const K = rot(q, AX[k]), I0 = rot(q, AX[i]), J0 = rot(q, AX[j]), sj = Math.max(-1, Math.min(1, e * K[i]));
  let a: number, c: number; const b = Math.asin(sj);
  if (Math.abs(sj) < 0.99999) { a = Math.atan2(-e * K[j], K[k]); c = Math.atan2(-e * J0[i], I0[i]); } else { a = Math.atan2(e * J0[k], J0[j]); c = 0; }
  return [(b / D) * x.b[1], (c / D) * x.t[1], (a / D) * x.o[1]].map((v) => (Math.abs(v) < 1e-6 ? 0 : v)) as V;
}

/* ---------- もとの姿勢 ---------- */
/** 自然に立つ（VRM）：腕を体の横に下ろし、指を軽く曲げる */
export const STAND: Record<string, Q> = {};
for (const s of ['left', 'right']) {
  STAND[s + 'UpperArm'] = fromAngles(s + 'UpperArm', [0, 0, -71]); STAND[s + 'LowerArm'] = fromAngles(s + 'LowerArm', [9, 0, -3.4]);
  ['Index', 'Middle', 'Ring', 'Little'].forEach((f, i) => seg(f).forEach((p) => { STAND[s + f + p] = fromAngles(s + f + p, [9 + i * 2.3, 0, 0]); }));
}

/* ---------- クリップの値 ---------- */
export const poseKey = (n: string): string => 'bq_' + n;
export const isPk = (k: string): boolean => k.slice(0, 3) === 'bq_' || k === 'bp_hips';
const okQ = (v: any): v is Q => Array.isArray(v) && v.length === 4 && v.every((x) => Number.isFinite(x)) && Math.hypot(...v) > 1e-6;
export const poseKeys = (c: any): string[] => Object.keys(c || {}).filter(isPk).sort();
export const hasPose = (c: any): boolean => !!c && poseKeys(c).length > 0;
/** 揺れの計算などの控えに使う、ポーズの印 */
export const poseSig = (c: any): string => { const k = poseKeys(c); return k.length ? JSON.stringify(k.map((x) => [x, c[x]])) : ''; };
export function setBone(c: any, n: string, q: Q): void { c[poseKey(n)] = qn(q).map((v) => +v.toFixed(5)); }
export function boneOf(c: any, r: Rig, n: string): Q { const v = c[poseKey(n)]; return okQ(v) ? qn(v) : ((c.vrP === 't' ? r.raw : r.std)[n] || I); }
export function hipsOf(c: any): V { const v = c.bp_hips; return Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x)) ? (v as V) : [0, 0, 0]; }
export function setHips(c: any, v: V): void { const w = v.map((x) => +Math.max(-5, Math.min(5, x)).toFixed(5)); if (w.some(Boolean)) c.bp_hips = w; else delete c.bp_hips; }
/** 足の IK（MMD）を使うか：腰と足を動かしていないときだけ */
export const legsFree = (c: any): boolean => poseKeys(c).some((k) => k === 'bp_hips' || /hips|lowerBody|Leg|Foot/.test(k));

/** 保存・コピーする形 */
export interface PoseData { p?: string; b: Record<string, any>; }
export function takePose(c: any): PoseData { const b: Record<string, any> = {}; poseKeys(c).forEach((k) => { b[k] = c[k].slice(); }); return c.vrP ? { p: c.vrP, b } : { b }; }
export function putPose(c: any, d: PoseData): void { poseKeys(c).forEach((k) => { delete c[k]; }); if (d.p) c.vrP = d.p; else delete c.vrP; Object.keys(d.b || {}).forEach((k) => { const v = d.b[k]; if (isPk(k) && Array.isArray(v)) c[k] = v.slice(); }); }
const swap = (n: string) => (n.slice(0, 4) === 'left' ? 'right' + n.slice(4) : n.slice(0, 5) === 'right' ? 'left' + n.slice(5) : n);
/** 左右を反転する */
export function flipPose(c: any): void {
  const d = takePose(c), b: Record<string, any> = {};
  Object.keys(d.b).forEach((k) => { const v = d.b[k]; if (k === 'bp_hips') b[k] = [-v[0], v[1], v[2]]; else b[poseKey(swap(k.slice(3)))] = [v[0], -v[1], -v[2], v[3]]; }); putPose(c, { p: d.p, b });
}

/* ---------- 骨の位置 ---------- */
export type Body = Record<string, { p: V; q: Q }>;
/** すべての骨の、モデルの中での位置と向き */
export function solve(c: any, r: Rig): Body {
  const o: Body = {};
  listOf(r).forEach(([n]) => { const j = r.j[n]; if (!j) return; const q = boneOf(c, r, n), P = j.par && o[j.par]; if (!P) o[n] = { p: add(j.off, hipsOf(c), n === 'hips' ? r.H : 0), q }; else o[n] = { p: add(P.p, rot(P.q, j.off)), q: qm(P.q, q) }; if (c._hp && c._hp.n === n) o[n].p = add(o[n].p, c._hp.v); });
  return o;
}
/** モデルの中での向き g に合わせて、骨の回転を決める */
export function setWorld(c: any, r: Rig, n: string, g: Q): void { const j = r.j[n], P = j && j.par ? solve(c, r)[j.par] : null; setBone(c, n, P ? qm(qi(P.q), g) : g); }
/** 骨 n の位置を to へ近づけるように、親の骨を回す */
export function aimBone(c: any, r: Rig, n: string, to: V): string {
  const p = r.j[n] && r.j[n].par; if (!p) return ''; const B = solve(c, r), a = sub(B[n].p, B[p].p), b = sub(to, B[p].p); if (len(a) < 1e-6 || len(b) < 1e-6) return '';
  setWorld(c, r, p, qm(between(a, b), B[p].q)); return p;
}
/** ボーン n の向き q を、動かせる範囲に収めたもの。範囲がないか、もう収まっているときは null */
export type Lim = (n: string, q: Q) => Q | null;
export const LIMB: Record<string, [string, string]> = { leftHand: ['leftUpperArm', 'leftLowerArm'], rightHand: ['rightUpperArm', 'rightLowerArm'], leftFoot: ['leftUpperLeg', 'leftLowerLeg'], rightFoot: ['rightUpperLeg', 'rightLowerLeg'] };
export const isLimb = (r: Rig, n: string): boolean => !!LIMB[n] && !!r.j[n] && LIMB[n].every((x) => !!r.j[x]);
/** 手・足首を to へ引っぱる（付け根と、ひじ・ひざの 2 つを回す）。keep：手・足首の向きを、モデルの中で保つ */
export function pull(c: any, r: Rig, n: string, to: V, keep?: Q | null, lim?: Lim): void {
  const [u, l] = LIMB[n], B = solve(c, r), A = B[u].p, M = B[l].p, E = B[n].p, a = len(sub(M, A)), b = len(sub(E, M)), d0 = sub(to, A); if (a < 1e-6 || b < 1e-6 || len(d0) < 1e-6) return;
  const L = Math.max(Math.abs(a - b) * 1.001 + 1e-4 * (a + b), Math.min((a + b) * 0.9999, len(d0))), dir = unit(d0), e0 = unit(sub(E, A)), m = sub(M, A), arm = /Hand/.test(n);
  /* ひじ・ひざの出ている向き。伸びているほど、ひじは後ろ、ひざは前へ曲がるように寄せる（MMD のひざは、もとの形で少し横や後ろへずれていることがある） */
  const off = (v: V): V => sub(v, [e0[0] * dot(v, e0), e0[1] * dot(v, e0), e0[2] * dot(v, e0)]), f = off(rot(arm ? B[u].q : (B.lowerBody || B.hips).q, arm ? [0, 0, -1] : [0, 0, 1]));
  let w = off(m); w = add(w, f, 0.3 * a * Math.max(0, 1 - len(w) / (0.3 * a))); if (len(w) < 1e-4 * a) w = cross(e0, [1, 0, 0]);
  let p = rot(between(e0, dir), w); p = unit(sub(p, [dir[0] * dot(p, dir), dir[1] * dot(p, dir), dir[2] * dot(p, dir)]));
  const cs = Math.max(-1, Math.min(1, (a * a + L * L - b * b) / (2 * a * L))), M2 = add(add(A, dir, a * cs), p, a * Math.sqrt(1 - cs * cs)), E2 = add(A, dir, L);
  setWorld(c, r, u, qm(between(m, sub(M2, A)), B[u].q));
  const C = solve(c, r); setWorld(c, r, l, qm(between(sub(C[n].p, C[l].p), sub(E2, C[l].p)), C[l].q));
  /* 動かせる範囲があるとき：範囲に収めたうえで、届く所まで近づける */
  if (lim) {
    const cut = (x: string) => { const q = lim(x, boneOf(c, r, x)); if (q) setBone(c, x, q); return !!q; }, gap = () => len(sub(to, solve(c, r)[n].p));
    if ([u, l].map(cut).some(Boolean)) { let best = gap(), s = [boneOf(c, r, u), boneOf(c, r, l)]; for (let i = 0; i < 24 && best > 1e-4 * (a + b); i++) { [l, u].forEach((x) => { const S = solve(c, r); setWorld(c, r, x, qm(between(sub(S[n].p, S[x].p), sub(to, S[x].p)), S[x].q)); cut(x); }); const g = gap(); if (g < best - 1e-7) { best = g; s = [boneOf(c, r, u), boneOf(c, r, l)]; } } setBone(c, u, s[0]); setBone(c, l, s[1]); }
  }
  if (keep) setWorld(c, r, n, keep);
}
/** 腰を to へ動かす。feet：足の位置と向きを保つ */
export function moveHips(c: any, r: Rig, to: V, feet: boolean, lim?: Lim): void {
  const B = solve(c, r), b = r.j.hips; setHips(c, sub(to, b.off).map((v) => v / (r.H || 1)) as V);
  if (feet) ['leftFoot', 'rightFoot'].forEach((n) => { if (isLimb(r, n)) pull(c, r, n, B[n].p, B[n].q, lim); });
}

/* ---------- ポーズの見本 ---------- */
/* 値は [曲げ, ひねり, 開き]。L：左、R：右、B：両方 */
type P0 = Record<string, number[]>;
const FIST = 78;
function build(o: P0, hand?: { l?: string; r?: string }, hips?: V): PoseData {
  const b: Record<string, any> = {}, put = (n: string, a: number[]) => { const t: any = {}; setBone(t, n, fromAngles(n, a)); b[poseKey(n)] = t[poseKey(n)]; };
  Object.keys(o).forEach((k) => { const s = k.slice(0, 2); if (s === 'L:' || s === 'B:') put('left' + k.slice(2), o[k]); if (s === 'R:' || s === 'B:') put('right' + k.slice(2), o[k]); if (k[1] !== ':') put(k, o[k]); });
  for (const s of ['l', 'r'] as const) { const h = hand && hand[s]; if (!h) continue; const S = s === 'l' ? 'left' : 'right';
    ['Index', 'Middle', 'Ring', 'Little'].forEach((f, i) => { const on = h === 'open' || (h === 'point' && i === 0) || (h === 'peace' && i < 2); seg(f).forEach((p, q) => put(S + f + p, on ? [2, 0, q ? 0 : h === 'point' ? 0 : [-7, 4, 2, 8][i] * (h === 'peace' ? 1.4 : 1) * (i === 0 ? 1 : i === 1 ? 1 : 1)] : [FIST, 0, 0])); });
    if (h !== 'open') { put(S + 'ThumbMetacarpal', [18, 0, -8]); put(S + 'ThumbProximal', [32, 0, 0]); put(S + 'ThumbDistal', [40, 0, 0]); } }
  if (hips) b.bp_hips = hips; return { b };
}
export const POSES: { k: string; n: string; d: PoseData }[] = [
  { k: 'stand', n: '自然に立つ', d: { b: {} } },
  { k: 'wave', n: '手を振る', d: build({ 'L:UpperArm': [15, 0, 8], 'L:LowerArm': [12, -80, 88], 'L:Hand': [0, 0, 0], head: [0, 4, -7], spine: [0, 0, -2] }, { l: 'open' }) },
  { k: 'hip', n: '腰に手', d: build({ 'B:UpperArm': [-15, -7, -41], 'B:LowerArm': [25, 32, -105], 'B:Hand': [35, 0, 10], head: [0, 0, 4] }) },
  { k: 'point', n: '指さし', d: build({ 'L:UpperArm': [78, 0, 4], 'L:LowerArm': [6, 0, 0], 'L:Hand': [0, 0, 0], 'R:UpperArm': [-15, -7, -41], 'R:LowerArm': [25, 32, -105], 'R:Hand': [35, 0, 10], spine: [2, -8, 0], head: [0, 8, 0] }, { l: 'point' }) },
  { k: 'cheer', n: 'ばんざい', d: build({ 'B:UpperArm': [8, 0, 58], 'B:LowerArm': [8, 0, 12], 'B:Hand': [0, 0, 0], head: [-10, 0, 0], spine: [-3, 0, 0] }, { l: 'open', r: 'open' }) },
  { k: 'peace', n: 'ピース', d: build({ 'R:UpperArm': [38, 0, -48], 'R:LowerArm': [10, -84, 118], 'R:Hand': [0, 0, 0], head: [0, -5, 8], spine: [0, 0, 2] }, { r: 'peace' }) },
  { k: 'think', n: '考える', d: build({ 'R:UpperArm': [23, 23, -75], 'R:LowerArm': [39, 161, -173], 'R:Hand': [0, 0, 0], 'L:UpperArm': [25, 16, -85], 'L:LowerArm': [44, 34, -73], head: [9, -8, 5], spine: [3, 0, 0] }, { r: 'fist' }) },
  { k: 'bow', n: 'おじぎ', d: build({ hips: [22, 0, 0], spine: [16, 0, 0], chest: [6, 0, 0], neck: [6, 0, 0], head: [8, 0, 0], 'B:UpperLeg': [22, 0, 0], 'B:UpperArm': [30, 0, -72], 'B:LowerArm': [22, 0, 0] }, undefined, [0, 0, -0.1]) },
  { k: 'walk', n: '歩く', d: build({ 'L:UpperLeg': [28, 0, 0], 'L:LowerLeg': [8, 0, 0], 'L:Foot': [-12, 0, 0], 'R:UpperLeg': [-20, 0, 0], 'R:LowerLeg': [22, 0, 0], 'R:Foot': [22, 0, 0], 'L:UpperArm': [-28, 0, -70], 'L:LowerArm': [18, 0, 0], 'R:UpperArm': [30, 0, -70], 'R:LowerArm': [28, 0, 0], spine: [2, 5, 0], hips: [0, -5, 0] }, undefined, [0, -0.045, 0]) },
  { k: 'run', n: '走る', d: build({ hips: [10, 0, 0], spine: [6, 8, 0], head: [-10, -6, 0], 'L:UpperLeg': [72, 0, 0], 'L:LowerLeg': [82, 0, 0], 'L:Foot': [-6, 0, 0], 'R:UpperLeg': [-22, 0, 0], 'R:LowerLeg': [48, 0, 0], 'R:Foot': [30, 0, 0], 'L:UpperArm': [-52, 0, -62], 'L:LowerArm': [88, 0, 0], 'R:UpperArm': [48, 0, -66], 'R:LowerArm': [92, 0, 0] }, { l: 'fist', r: 'fist' }, [0, 0.02, 0]) },
  { k: 'sit', n: '座る', d: build({ 'B:UpperLeg': [86, 0, 4], 'B:LowerLeg': [84, 0, 0], 'B:UpperArm': [34, 0, -68], 'B:LowerArm': [34, 0, 0], spine: [2, 0, 0] }, undefined, [0, -0.46, 0]) },
  { k: 't', n: 'T ポーズ', d: { p: 't', b: Object.fromEntries(['left', 'right'].flatMap((s) => ['UpperArm', 'LowerArm', 'Hand'].map((x) => [poseKey(s + x), [0, 0, 0, 1]]))) } },
];
