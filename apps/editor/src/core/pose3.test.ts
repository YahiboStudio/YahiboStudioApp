import { describe, expect, it } from 'vitest';
import { BONES, I, POSES, aimBone, boneOf, flipPose, fromAngles, hasPose, moveHips, parentIn, pull, putPose, qm, rot, setBone, solve, takePose, toAngles, type Rig, type V } from './pose3';

const rig = (): Rig => {
  const p: Record<string, V> = { hips: [0, 1, 0], spine: [0, 1.1, 0], chest: [0, 1.2, 0], neck: [0, 1.45, 0], head: [0, 1.55, 0] };
  for (const [s, k] of [['left', 1], ['right', -1]] as [string, number][]) Object.assign(p, { [s + 'Shoulder']: [0.04 * k, 1.4, 0], [s + 'UpperArm']: [0.15 * k, 1.4, 0], [s + 'LowerArm']: [0.4 * k, 1.4, 0], [s + 'Hand']: [0.65 * k, 1.4, 0], [s + 'UpperLeg']: [0.1 * k, 0.95, 0], [s + 'LowerLeg']: [0.1 * k, 0.5, 0], [s + 'Foot']: [0.1 * k, 0.1, 0] });
  const j: Rig['j'] = {}; Object.keys(p).forEach((n) => { const q = parentIn((x) => !!p[x], n); j[n] = { par: q, off: q ? [p[n][0] - p[q][0], p[n][1] - p[q][1], p[n][2] - p[q][2]] : p[n] }; });
  return { H: 1, j, z: {}, std: {}, raw: {} };
};
const near = (a: number[], b: number[], d = 4) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], d));

describe('ポーズ', () => {
  it('曲げ・ひねり・開きと回転を、行き来できる', () => {
    for (const [n] of BONES) for (const a of [[0, 0, 0], [30, -40, 20], [-70, 100, -120], [85, 10, 60]]) near(toAngles(n, fromAngles(n, a)), a, 3);
    /* 真横まで曲げたときも、同じ形になる */
    const q = fromAngles('leftLowerArm', [90, 30, 20]), w = fromAngles('leftLowerArm', toAngles('leftLowerArm', q)); near(rot(w, [1, 2, 3]), rot(q, [1, 2, 3]), 3);
  });
  it('正の値の向き：腕の開きは上、ひじの曲げは前、ひざの曲げは後ろ', () => {
    for (const [s, k] of [['left', 1], ['right', -1]] as [string, number][]) {
      expect(rot(fromAngles(s + 'UpperArm', [0, 0, 40]), [k, 0, 0])[1]).toBeGreaterThan(0.5);
      expect(rot(fromAngles(s + 'LowerArm', [40, 0, 0]), [k, 0, 0])[2]).toBeGreaterThan(0.5);
      expect(rot(fromAngles(s + 'LowerLeg', [40, 0, 0]), [0, -1, 0])[2]).toBeLessThan(-0.5);
      expect(rot(fromAngles(s + 'UpperLeg', [40, 0, 0]), [0, -1, 0])[2]).toBeGreaterThan(0.5);
      expect(rot(fromAngles(s + 'UpperLeg', [0, 0, 40]), [0, -1, 0])[0] * k).toBeGreaterThan(0.5);
      expect(rot(fromAngles(s + 'IndexProximal', [40, 0, 0]), [k, 0, 0])[1]).toBeLessThan(-0.5);
    }
  });
  it('手足を引っぱると、届く所ではその位置へ、届かない所ではその向きへ伸びる', () => {
    const r = rig();
    for (const [n, t] of [['leftHand', [0.3, 1.2, 0.3]], ['rightHand', [-0.2, 1.6, 0.2]], ['leftFoot', [0.15, 0.3, 0.2]]] as [string, V][]) { const c: any = {}; pull(c, r, n, t); near(solve(c, r)[n].p, t, 3); }
    /* 範囲があっても、届く範囲で近づく */
    { const lim = (n: string, q: any) => { if (n !== 'leftLowerArm') return null; const v = toAngles(n, q), w = [Math.max(0, Math.min(60, v[0])), Math.max(-5, Math.min(5, v[1])), Math.max(-5, Math.min(5, v[2]))]; return w.some((x, i) => Math.abs(x - v[i]) > 0.01) ? fromAngles(n, w) : null; }; const e: any = {}, t: V = [0.35, 1.25, 0.3]; pull(e, r, 'leftHand', t, null, lim); expect(lim('leftLowerArm', boneOf(e, r, 'leftLowerArm'))).toBe(null); const p = solve(e, r).leftHand.p; expect(Math.hypot(p[0] - t[0], p[1] - t[1], p[2] - t[2])).toBeLessThan(0.06); }
    const c: any = {}; pull(c, r, 'leftHand', [5, 1.4, 0]); near(solve(c, r).leftHand.p, [0.65, 1.4, 0], 2);
    const k: any = {}; pull(k, r, 'leftFoot', [0.1, 0.4, 0]); expect(solve(k, r).leftLowerLeg.p[2]).toBeGreaterThan(0.1);
    const e: any = {}; pull(e, r, 'leftHand', [0.45, 1.4, 0]); expect(solve(e, r).leftLowerArm.p[2]).toBeLessThan(-0.05);
  });
  it('腰を下げても、足の位置と向きは変わらない', () => {
    const r = rig(), c: any = {}, a = solve(c, r); moveHips(c, r, [0, 0.8, 0], true); const b = solve(c, r);
    near(b.hips.p, [0, 0.8, 0]); near(b.leftFoot.p, a.leftFoot.p, 3); near(b.rightFoot.p, a.rightFoot.p, 3); near(rot(b.leftFoot.q, [0, 0, 1]), [0, 0, 1], 3);
  });
  it('関節を引っぱると、親の骨が回る', () => { const r = rig(), c: any = {}; expect(aimBone(c, r, 'leftLowerArm', [0.15, 0.5, 0])).toBe('leftUpperArm'); near(solve(c, r).leftLowerArm.p, [0.15, 1.15, 0], 3); });
  it('左右を反転すると、骨の位置が鏡のようになる。2 回で元に戻る', () => {
    const r = rig(), c: any = {}; setBone(c, 'leftUpperArm', fromAngles('leftUpperArm', [30, 20, 50])); setBone(c, 'spine', fromAngles('spine', [10, 20, 5])); c.bp_hips = [0.1, 0, 0];
    const a = solve(c, r), w = takePose(c); flipPose(c); const b = solve(c, r); near(b.rightHand.p, [-a.leftHand.p[0], a.leftHand.p[1], a.leftHand.p[2]]); flipPose(c); expect(takePose(c)).toEqual(w);
  });
  it('コピーと貼り付け、見本', () => {
    const c: any = { x: 1, bq_neck: [0, 0, 0, 1] }; putPose(c, POSES[1].d); expect(c.x).toBe(1); expect(c.bq_neck).toBeUndefined(); expect(hasPose(c)).toBe(true); putPose(c, POSES[0].d); expect(c).toEqual({ x: 1 });
    POSES.forEach((p) => Object.values(p.d.b).forEach((v: any) => expect(v.every(Number.isFinite)).toBe(true)));
    expect(boneOf({ bq_head: ['a'] }, rig(), 'head')).toEqual(I); expect(qm(I, I)).toEqual(I);
  });
});
