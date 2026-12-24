import { describe, expect, it } from 'vitest';
import { boneKeys, commitPose, evalPose, graphOf, groupOf, groupTimes, keysAt, restore, snap } from './boneKf';
import { clearKf, delKf, mixQ, setEase, setKf, valueAt } from './keyframes';
import { I, axisQ, setBone, type Q } from './pose3';

import * as Y from 'yjs';
import { readProject, writeProject } from './coDoc';

const clip = (): any => ({ id: 'c', type: 'media', start: 10, in: 2, out: 7 });
const X = (d: number): Q => axisQ([1, 0, 0], (d * Math.PI) / 180);
const deg = (q: number[]) => (2 * Math.atan2(q[0], q[3]) * 180) / Math.PI;
const base = () => I as number[];
const edit = (c: any, T: number, f: (w: any) => void) => { const was = evalPose(c, T), w = { ...was }; f(w); commitPose(c, was, w, T, base); };

describe('ボーンのキーフレーム', () => {
  it('回転は、まん中で半分だけ回る。イージングと、行き過ぎる動きも使える', () => {
    const c = clip(); setKf(c, 'bq_head' as any, 10, X(0)); setKf(c, 'bq_head' as any, 12, X(80));
    expect(deg(valueAt(c, 'bq_head' as any, 11) as any)).toBeCloseTo(40, 1);
    setEase(c, 'bq_head' as any, 10, 'in'); expect(deg(valueAt(c, 'bq_head' as any, 11) as any)).toBeCloseTo(20, 1);
    expect(deg(mixQ(X(0), X(80), 1.25))).toBeCloseTo(100, 3); expect(deg(mixQ(X(0), X(80).map((v) => -v), 0.5))).toBeCloseTo(40, 3);
    expect(valueAt(c, 'bq_head' as any, 99)).toEqual(c.kf.bq_head[1].q); expect(c.kf.bq_head.every((k: any) => k.v === 0)).toBe(true);
  });
  it('キーフレームがなければクリップの値、あればその時刻に置く', () => {
    const c = clip(); edit(c, 10, (w) => setBone(w, 'head', X(30))); expect(c.kf).toBeUndefined(); expect(deg(c.bq_head)).toBeCloseTo(30, 2);
    setKf(c, 'bq_head' as any, 10, c.bq_head); edit(c, 12, (w) => setBone(w, 'head', X(-30)));
    expect(c.kf.bq_head.map((k: any) => k.t)).toEqual([2, 4]); expect(deg(valueAt(c, 'bq_head' as any, 11) as any)).toBeCloseTo(0, 1);
  });
  it('ほかのボーンを動かしても、前後のポーズは変わらない', () => {
    const c = clip(); c.bq_leftHand = X(10).map((v) => +v.toFixed(5)); [10, 12, 14].forEach((T, i) => setKf(c, 'bq_head' as any, T, X(i * 20)));
    const at = [10, 12, 14].map((T) => JSON.stringify(evalPose(c, T).bq_leftHand)); edit(c, 13, (w) => setBone(w, 'leftHand', X(70)));
    expect([10, 12, 14].map((T) => JSON.stringify(evalPose(c, T).bq_leftHand))).toEqual(at); expect(deg(evalPose(c, 13).bq_leftHand)).toBeCloseTo(70, 2); expect(c.bq_leftHand).toBeUndefined();
  });
  it('控えに戻すと、もとと同じになる', () => {
    const c = clip(); setKf(c, 'bq_head' as any, 10, X(0)); c.bq_spine = [0, 0, 0, 1]; const j = JSON.stringify(c), s = snap(c);
    edit(c, 12, (w) => { setBone(w, 'head', X(50)); setBone(w, 'neck', X(5)); w.bp_hips = [0, 0.1, 0]; }); expect(boneKeys(c)).toEqual(['bp_hips', 'bq_head', 'bq_neck']);
    restore(c, s); expect(JSON.parse(JSON.stringify(c))).toEqual(JSON.parse(j));
  });
  it('最後の 1 つを消すと、その値がクリップの値になる', () => {
    const c = clip(); setKf(c, 'bq_head' as any, 10, X(25)); delKf(c, 'bq_head' as any, 10); expect(c.kf).toBeUndefined(); expect(deg(c.bq_head)).toBeCloseTo(25, 2);
    setKf(c, 'bp_hips' as any, 10, [0, 0, 0]); setKf(c, 'bp_hips' as any, 12, [0, 1, 0]); clearKf(c, 'bp_hips' as any, 11); expect(c.bp_hips).toEqual([0, 0.5, 0]);
  });
  it('体の部分ごとにまとめる', () => {
    expect(['bq_head', 'bp_hips', 'bq_leftLowerArm', 'bq_rightIndexDistal', 'bq_leftFoot', 'bq_g12'].map(groupOf)).toEqual(['@body', '@body', '@la', '@rf', '@ll', '@bone']);
    const c = clip(); setKf(c, 'bq_head' as any, 10, X(0)); setKf(c, 'bq_leftHand' as any, 11, X(0)); setKf(c, 'bq_leftHand' as any, 10, X(0));
    expect(groupTimes(c, '@pose')).toEqual([2, 3]); expect(keysAt(c, '@pose', 2).length).toBe(2); expect(keysAt(c, '@la', 3)).toEqual([['bq_leftHand', 3]]);
  });
  it('グラフの高さは、回った角度', () => {
    const l = [0, 60, -30].map((d, i) => ({ t: i, v: 0, q: X(d) as number[] })), g = graphOf(l); expect(l.map((k) => Math.round(g(k.q)))).toEqual([0, 60, -30]);
  });
  it('同時編集：順に付けたキーフレームは、両方残る。同時なら、どちらかの内容にそろう', () => {
    const a = new Y.Doc(), b = new Y.Doc(), sync = () => { Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); };
    const pa: any = { name: 'x', media: [], tracks: [{ id: 'V1', kind: 'v' }], clips: [{ ...clip(), tr: 'V1' }] }; writeProject(a, pa); sync();
    setKf(pa.clips[0], 'bq_head' as any, 10, X(10)); writeProject(a, pa); sync();
    const pb: any = readProject(b); setKf(pb.clips[0], 'bq_leftHand' as any, 11, X(20)); writeProject(b, pb); sync();
    expect(boneKeys((readProject(a) as any).clips[0])).toEqual(['bq_head', 'bq_leftHand']); expect((readProject(a) as any).clips[0].kf.bq_leftHand[0].q).toEqual(pb.clips[0].kf.bq_leftHand[0].q);
    const qa: any = readProject(a), qb: any = readProject(b); setKf(qa.clips[0], 'bq_neck' as any, 10, X(5)); setKf(qb.clips[0], 'bq_spine' as any, 10, X(5)); writeProject(a, qa); writeProject(b, qb); sync();
    expect(readProject(a)).toEqual(readProject(b)); expect(boneKeys((readProject(a) as any).clips[0])).toHaveLength(3);
  });
});
