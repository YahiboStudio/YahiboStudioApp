// glTF・VRM のボーンを、読み込む前に書き換える（位置・親・人型の対応。変更の持ち方は core/modelEdit.ts）。
//   ボーンの番号は、場面をたどって骨が出てくる順（three.js で isBone の順と同じ。ui/three/bones.ts の g〜 と同じ番号）。
//   動かすのは回転の中心だけで、もとの姿勢の見た目は変えない：子の置き方と、骨と形を結ぶ行列（inverseBind）を合わせて直す
import { offOf, parentsOf, rolesOf, under, type BoneIn } from './modelEdit';

type M4 = number[]; // glTF と同じ、列ごと
export const ID: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function mul4(a: M4, b: M4): M4 { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
export function trs(n: any): M4 {
  if (n.matrix) return n.matrix.slice();
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1];
}
/** 逆行列（回転・拡大・移動だけの行列） */
export function inv4(m: M4): M4 {
  const [a, b, c, , d, e, f, , g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C || 1);
  const r = [A * k, (c * h - b * i) * k, (b * f - c * e) * k, 0, B * k, (a * i - c * g) * k, (c * d - a * f) * k, 0, C * k, (b * g - a * h) * k, (a * e - b * d) * k, 0], t = [m[12], m[13], m[14]];
  return [...r, -(r[0] * t[0] + r[4] * t[1] + r[8] * t[2]), -(r[1] * t[0] + r[5] * t[1] + r[9] * t[2]), -(r[2] * t[0] + r[6] * t[1] + r[10] * t[2]), 1];
}
/** 行列を移動・回転・拡大に分けて、ノードに入れる */
export function setTrs(n: any, m: M4): void {
  const l = (i: number) => Math.hypot(m[i], m[i + 1], m[i + 2]) || 1, s = [l(0), l(4), l(8)];
  if (m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0) s[0] = -s[0];
  const r = [m[0] / s[0], m[1] / s[0], m[2] / s[0], m[4] / s[1], m[5] / s[1], m[6] / s[1], m[8] / s[2], m[9] / s[2], m[10] / s[2]], t = r[0] + r[4] + r[8]; let q: number[];
  if (t > 0) { const k = 0.5 / Math.sqrt(t + 1); q = [(r[5] - r[7]) * k, (r[6] - r[2]) * k, (r[1] - r[3]) * k, 0.25 / k]; }
  else if (r[0] > r[4] && r[0] > r[8]) { const k = 2 * Math.sqrt(1 + r[0] - r[4] - r[8]); q = [0.25 * k, (r[3] + r[1]) / k, (r[6] + r[2]) / k, (r[5] - r[7]) / k]; }
  else if (r[4] > r[8]) { const k = 2 * Math.sqrt(1 + r[4] - r[0] - r[8]); q = [(r[3] + r[1]) / k, 0.25 * k, (r[7] + r[5]) / k, (r[6] - r[2]) / k]; }
  else { const k = 2 * Math.sqrt(1 + r[8] - r[0] - r[4]); q = [(r[6] + r[2]) / k, (r[7] + r[5]) / k, 0.25 * k, (r[1] - r[3]) / k]; }
  delete n.matrix; n.translation = [m[12], m[13], m[14]]; n.rotation = q; n.scale = s;
}
export interface GltfBones { list: BoneIn[]; node: number[]; hum: Record<string, number>; flip: boolean; W: M4[]; up: number[] }
/** ボーンの一覧。node：番号 → glTF のノード、hum：人型の対応、flip：VRM 0.x（後ろ向きに作られている）、W：ノードの置き方、up：ノードの親 */
export function bonesOf(js: any): GltfBones {
  const N: any[] = js.nodes || [], up = N.map(() => -1), W: M4[] = N.map(() => ID), is = new Set<number>(), node: number[] = [], e = js.extensions || {}, flip = !!(e.VRM && !e.VRMC_vrm), an = new Set<number>();
  (js.skins || []).forEach((s: any) => s.joints.forEach((j: number) => is.add(j)));
  (js.animations || []).forEach((a: any) => a.channels.forEach((c: any) => { if (c.target.path !== 'weights') an.add(c.target.node); }));
  const go = (i: number, w: M4) => { W[i] = mul4(w, trs(N[i])); if (is.has(i)) node.push(i); (N[i].children || []).forEach((c: number) => { up[c] = i; go(c, W[i]); }); };
  ((js.scenes || [])[js.scene || 0]?.nodes || []).forEach((i: number) => go(i, ID));
  const at: Record<number, number> = {}; node.forEach((n, i) => { at[n] = i; }); const k = flip ? -1 : 1;
  const list = node.map((n) => { let a = up[n]; while (a >= 0 && at[a] == null) a = up[a]; return { n: N[n].name || '', p: a >= 0 ? at[a] : -1, at: [W[n][12] * k, W[n][13], W[n][14] * k], ...(an.has(n) ? { an: 1 } : {}) } as BoneIn; });
  const hum: Record<string, number> = {}, hb = (e.VRMC_vrm || {}).humanoid?.humanBones, h0 = e.VRM?.humanoid?.humanBones;
  if (hb) Object.keys(hb).forEach((r) => { if (at[hb[r].node] != null) hum[r] = at[hb[r].node]; });
  else if (h0) h0.forEach((b: any) => { if (at[b.node] != null) hum[roleOf0(b.bone)] = at[b.node]; });
  return { list, node, hum, flip, W, up };
}
/* 親指の呼び方は、VRM 0.x と 1.0 で 1 つずつずれている */
const T0: Record<string, string> = { Proximal: 'Metacarpal', Intermediate: 'Proximal' };
const roleOf0 = (r: string): string => r.replace(/Thumb(Proximal|Intermediate)$/, (_, x) => 'Thumb' + T0[x]);
const roleTo0 = (r: string): string => r.replace(/Thumb(Metacarpal|Proximal)$/, (_, x) => 'Thumb' + (x === 'Metacarpal' ? 'Proximal' : 'Intermediate'));

/**
 * JSON を書き換える（js を直接変える）。H：モデルの高さ。
 * 返す値：fix[ノード] = 骨と形を結ぶ行列の左から掛ける行列、mv[ノード] = 移動のずれ（動きのファイルの、位置の値に足す）、at0[ノード] = 動かしたボーンの、もとの場所
 */
export function editGltf(js: any, m: any, H: number): { fix: Record<number, M4>; mv: Record<number, number[]>; at0: Record<number, number[]> } {
  const B = bonesOf(js), { list, node, W, up, flip } = B, N = js.nodes, P = parentsOf(m, list), fix: Record<number, M4> = {}, mv: Record<number, number[]> = {}, at0: Record<number, number[]> = {}, W2 = W.slice(), redo = new Set<number>();
  list.forEach((_, i) => { const o = offOf(m, i, H), n = node[i]; if (!o) return; const k = flip ? -1 : 1, w = W[n].slice(); w[12] += o[0] * k; w[13] += o[1]; w[14] += o[2] * k; W2[n] = w; fix[n] = mul4(inv4(w), W[n]); at0[n] = W[n].slice(12, 15); redo.add(n); (N[n].children || []).forEach((c: number) => redo.add(c)); });
  P.forEach((p, i) => {
    if (p === list[i].p) return; const n = node[i], old = up[n], to = p >= 0 ? node[p] : -1;
    if (old >= 0) { N[old].children = N[old].children.filter((c: number) => c !== n); if (!N[old].children.length) delete N[old].children; } else { const s = js.scenes[js.scene || 0]; s.nodes = s.nodes.filter((c: number) => c !== n); }
    if (to >= 0) N[to].children = (N[to].children || []).concat(n); else js.scenes[js.scene || 0].nodes.push(n); up[n] = to; redo.add(n);
  });
  redo.forEach((n) => { const a = N[n].translation || (N[n].matrix ? N[n].matrix.slice(12, 15) : [0, 0, 0]), l = up[n] >= 0 ? mul4(inv4(W2[up[n]]), W2[n]) : W2[n]; setTrs(N[n], l); mv[n] = l.slice(12, 15).map((v, i) => v - a[i]); });
  const e = js.extensions || {}, R = rolesOf(m, B.hum, node.length), hb = (e.VRMC_vrm || {}).humanoid?.humanBones, h0 = e.VRM?.humanoid;
  new Set([...Object.keys(R), ...Object.keys(B.hum)]).forEach((r) => {
    if (R[r] === B.hum[r]) return; const n = R[r] == null ? null : node[R[r]];
    if (hb) { if (n == null) delete hb[r]; else hb[r] = { ...hb[r], node: n }; }
    else if (h0) { const q = roleTo0(r); h0.humanBones = h0.humanBones.filter((b: any) => b.bone !== q); if (n != null) h0.humanBones.push({ bone: q, node: n, useDefaultValues: true }); }
  });
  return { fix, mv, at0 };
}
/** GLB の JSON を差し替える */
export function withJson(buf: ArrayBuffer, js: any): ArrayBuffer {
  const v = new DataView(buf), n = v.getUint32(12, true), rest = new Uint8Array(buf, 20 + n), t = new TextEncoder().encode(JSON.stringify(js)), l = (t.length + 3) & ~3, o = new Uint8Array(20 + l + rest.length), d = new DataView(o.buffer);
  o.fill(0x20, 20, 20 + l); o.set(t, 20); o.set(rest, 20 + l); d.setUint32(0, 0x46546c67, true); d.setUint32(4, 2, true); d.setUint32(8, o.length, true); d.setUint32(12, l, true); d.setUint32(16, 0x4e4f534a, true); return o.buffer;
}
/** 人型の対応の決まり：なくてはならないボーンと、つながりの順（子は、親のボーンの下にある） */
export const MUST = ['hips', 'spine', 'head', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'];
/** 対応の誤り：[種類, 部位, もう 1 つの部位] の並び。par(r)：人型での親 */
export function roleErr(R: Record<string, number>, P: number[], par: (r: string) => string | null): [string, string, string?][] {
  const o: [string, string, string?][] = [], by: Record<number, string> = {};
  MUST.forEach((r) => { if (R[r] == null) o.push(['none', r]); });
  Object.keys(R).forEach((r) => { if (by[R[r]]) o.push(['twice', r, by[R[r]]]); else by[R[r]] = r; let q = par(r); while (q && R[q] == null) q = par(q); if (q && R[q] !== R[r] && !under(P, R[r], R[q])) o.push(['order', r, q]); });
  return o;
}
