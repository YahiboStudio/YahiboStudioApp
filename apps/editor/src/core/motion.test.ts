import { describe, expect, it } from 'vitest';
import { ease, faceFor, fit, fromMmd, isMotionFile, layers, mmdName, motPose, parseBvh, parseVmd, parseVpd, parseVrma, rawPose, rolesByName, slerp, useTime, camKeys, type Motion } from './motion';
import { axisQ, qm, qi, rot, toAngles, type Q, type V } from './pose3';

const near = (a: number[], b: number[], d = 3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], d));
const same = (a: Q, b: Q) => expect(Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])).toBeCloseTo(1, 5);
const D = Math.PI / 180;
/* 見本の VMD を作る。名前は半角の英数字だけ使えるので、日本語は Shift_JIS の並びで渡す */
const SJ: Record<string, number[]> = { センター: [0x83, 0x5a, 0x83, 0x93, 0x83, 0x5e, 0x81, 0x5b], 左腕: [0x8d, 0xb6, 0x98, 0x72], あ: [0x82, 0xa0] };
function vmd(bones: [string, number, V, Q][], faces: [string, number, number][] = [], cams: [number, number, V, V, number][] = [], ik: [number, boolean][] = []): ArrayBuffer {
  const b: number[] = [], u32 = (v: number) => b.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255), f = (v: number) => b.push(...new Uint8Array(new Float32Array([v]).buffer)), s = (a: number[], n: number) => { for (let i = 0; i < n; i++) b.push(a[i] || 0); }, t = (x: string) => [...x].map((c) => c.charCodeAt(0));
  s(t('Vocaloid Motion Data 0002'), 30); s(t('m'), 20); u32(bones.length); bones.forEach(([n, fr, p, q]) => { s(SJ[n], 15); u32(fr); p.forEach(f); q.forEach(f); const i = new Array(64).fill(0); for (let c = 0; c < 4; c++) { i[c] = 20; i[4 + c] = 20; i[8 + c] = 107; i[12 + c] = 107; } b.push(...i); });
  u32(faces.length); faces.forEach(([n, fr, v]) => { s(SJ[n], 15); u32(fr); f(v); }); u32(cams.length); cams.forEach(([fr, d, p, r, a]) => { u32(fr); f(d); p.forEach(f); r.forEach(f); for (let i = 0; i < 6; i++) b.push(20, 107, 20, 107); u32(a); b.push(0); });
  u32(0); u32(0); u32(ik.length); ik.forEach(([fr, on]) => { u32(fr); b.push(1); u32(1); s([0x8d, 0xb6, 0x91, 0xab, 0x82, 0x68, 0x82, 0x6a], 20); b.push(on ? 1 : 0); }); return Uint8Array.from(b).buffer;
}
describe('VMD', () => {
  it('ボーン・表情・時刻', () => {
    const m = parseVmd(vmd([['センター', 0, [0, 0, 0], [0, 0, 0, 1]], ['センター', 30, [0, 0, 1.1], [0, 0, 0, 1]]], [['あ', 0, 0], ['あ', 30, 1]]));
    expect(m.d).toBeCloseTo(1); expect(m.at(0.5).w['あ']).toBeCloseTo(0.5); near(m.at(1).p!, [0, 0, -0.1]); near(m.at(0.5).p!, [0, 0, -0.05]); near(m.raw!(1).b['センター'].p, [0, 0, -1.1]);
  });
  it('腕は T ポーズにそろえる', () => { const w = -37 * D, a = parseVmd(vmd([['左腕', 0, [0, 0, 0], [0, 0, Math.sin(w / 2), Math.cos(w / 2)]]])).at(0).q.leftUpperArm; near(rot(a, [1, 0, 0]), [Math.cos(74 * D), -Math.sin(74 * D), 0]); });
  it('足の IK：センターを下げるとひざが前へ曲がり、足首の高さは変わらない', () => {
    const { q, p } = fromMmd((n) => (n === 'センター' ? { q: [0, 0, 0, 1], p: [0, -2, 0] } : null), () => true); expect(p[1]).toBeCloseTo(-2 / 11); expect(toAngles('leftLowerLeg', q.leftLowerLeg)[0]).toBeGreaterThan(20);
    const k = rot(q.leftUpperLeg, [0, -5, 0.1]), a = rot(qm(q.leftUpperLeg, q.leftLowerLeg), [0, -4.6, -0.4]); expect(k[2]).toBeGreaterThan(0.5); expect(11 - 2 + k[1] + a[1]).toBeCloseTo(1.4, 1); expect(k[2] + a[2]).toBeCloseTo(-0.3, 1);
  });
  it('IK を切ると、足はそのまま', () => { const m = parseVmd(vmd([['センター', 0, [0, -2, 0], [0, 0, 0, 1]]], [], [], [[0, false]])); same(m.at(0).q.leftLowerLeg, [0, 0, 0, 1]); expect(m.at(0).q.rightLowerLeg[3]).toBeLessThan(0.99); expect(m.raw!(0).ik('左足ＩＫ')).toBe(false); expect(m.raw!(0).ik('右足ＩＫ')).toBe(true); });
  it('壊れたファイル', () => { expect(() => parseVmd(new ArrayBuffer(60))).toThrow(); expect(() => parseVmd(vmd([['センター', 0, [0, 0, 0], [0, 0, 0, 1]]]).slice(0, 90))).toThrow(/途中/); expect(() => parseVmd(vmd([]))).toThrow(/入っていません/); });
  it('カメラ：場所と、キーフレームへの変換', () => {
    const m = parseVmd(vmd([], [], [[0, -35, [0, 10, 0], [0, 0, 0], 30], [30, -35, [10, 10, 0], [0, 0, 0], 30], [31, -20, [0, 10, 0], [0, 90 * D, 0], 40], [60, -20, [0, 10, 0], [0, 90 * D, 0], 40]])), c = m.cam!;
    near(c.at(0).p, [0, 10, 35]); near(c.at(0).a, [0, 10, 0]); near(c.at(0).x, [1, 0, 0]); near(c.at(31 / 30 + 1e-6).p, [20, 10, 0]); expect(c.cut.length).toBe(1);
    const K = camKeys(c, 99, (v) => [v[0] * 30, 300 - v[1] * 30, -v[2] * 30], () => 0, (f) => f); expect(K.cx.length).toBeLessThan(12); expect(K.cx[0].v).toBeCloseTo(0); expect(K.cz[0].v).toBeCloseTo(-1050); const h = K.cx.filter((k) => k.e === 'hold'); expect(h.length).toBe(1); expect(h[0].t).toBeCloseTo(1); expect(K.fl[K.fl.length - 1].v).toBe(40);
  });
});
it('VPD', () => {
  const s = 'Vocaloid Pose Data file\r\n\r\nm.osm;\t\t// 親\r\n1;\t\t// 数\r\n\r\nBone0{x\r\n  0.0,0.0,0.0;\t\t// t\r\n  0.0,0.0,0.0,1.0;\r\n}\r\n', b = new TextEncoder().encode(s), i = s.indexOf('{x') + 1; /* x を「左腕」に */
  const raw = Uint8Array.from([...b.slice(0, new TextEncoder().encode(s.slice(0, i)).length), ...SJ['左腕'], ...b.slice(new TextEncoder().encode(s.slice(0, i)).length + 1)]);
  const m = parseVpd(raw.buffer); expect(m.n).toBe(1); near(rot(m.at(0).q.leftUpperArm, [1, 0, 0]), [Math.cos(37 * D), -Math.sin(37 * D), 0]); same(m.at(0).q.leftUpperLeg, [0, 0, 0, 1]); expect(() => parseVpd(new ArrayBuffer(4))).toThrow();
});
const BVH = `HIERARCHY
ROOT Hips { OFFSET 0 0 0 CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
 JOINT Spine { OFFSET 0 10 0 CHANNELS 3 Zrotation Xrotation Yrotation JOINT Head { OFFSET 0 30 0 CHANNELS 3 Zrotation Xrotation Yrotation End Site { OFFSET 0 5 0 } }
  JOINT LeftArm { OFFSET 15 20 0 CHANNELS 3 Zrotation Xrotation Yrotation JOINT LeftForeArm { OFFSET 0 -25 0 CHANNELS 3 Zrotation Xrotation Yrotation End Site { OFFSET 0 -20 0 } } }
  JOINT RightArm { OFFSET -15 20 0 CHANNELS 3 Zrotation Xrotation Yrotation End Site { OFFSET 0 -25 0 } } }
 JOINT LeftUpLeg { OFFSET 8 0 0 CHANNELS 3 Zrotation Xrotation Yrotation JOINT LeftLeg { OFFSET 0 -40 0 CHANNELS 3 Zrotation Xrotation Yrotation End Site { OFFSET 0 -40 0 } } }
 JOINT RightUpLeg { OFFSET -8 0 0 CHANNELS 3 Zrotation Xrotation Yrotation End Site { OFFSET 0 -40 0 } } }
MOTION
Frames: 2
Frame Time: 0.5
`;
const row = (o: Record<number, number>) => Array.from({ length: 30 }, (_, i) => o[i] || 0).join(' ');
describe('BVH', () => {
  it('腕を下ろした骨組みでも、腕の向きがそろう', () => { const m = parseBvh(BVH + row({ 1: 80 }) + '\n' + row({ 1: 80, 2: 40, 12: 90 }) + '\n'); expect(m.d).toBeCloseTo(0.5); near(rot(m.at(0).q.leftUpperArm, [1, 0, 0]), [0, -1, 0]); near(rot(m.at(0.5).q.leftUpperArm, [1, 0, 0]), [1, 0, 0]); near(m.at(0).p!, [0, 0, 0]); expect(m.at(0.5).p![2]).toBeGreaterThan(0.4); });
  it('壊れたファイル', () => { expect(() => parseBvh('x')).toThrow(); expect(() => parseBvh(BVH + '1 2 3')).toThrow(/途中/); expect(() => parseBvh('HIERARCHY ROOT a { OFFSET 0 0 0 CHANNELS 1 Xrotation } MOTION Frames: 1 Frame Time: 1 0')).toThrow(/名前/); });
  it('骨の名前', () => { const r = rolesByName(['mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:LeftShoulder', 'mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:RightHandIndex1']); expect([r.hips, r.spine, r.leftShoulder, r.leftUpperArm, r.leftLowerArm, r.rightIndexProximal]).toEqual([0, 1, 2, 3, 4, 5]); const v = rolesByName(['J_Bip_C_Hips', 'J_Bip_L_UpperArm', 'J_Bip_R_LowerLeg']); expect([v.hips, v.leftUpperArm, v.rightLowerLeg]).toEqual([0, 1, 2]); const s = rolesByName(['pelvis', 'thigh_l', 'calf_l', 'upperarm_r', 'lCollar', 'lShldr']); expect([s.hips, s.leftUpperLeg, s.leftLowerLeg, s.rightUpperArm, s.leftShoulder, s.leftUpperArm]).toEqual([0, 1, 2, 3, 4, 5]); });
});
it('VRMA', () => {
  const T = new Float32Array([0, 1]), q = axisQ([0, 0, 1], 90 * D), R = new Float32Array([0, 0, 0, 1, ...q]), bin = new Uint8Array([...new Uint8Array(T.buffer), ...new Uint8Array(R.buffer)]);
  const js = JSON.stringify({ nodes: [{ translation: [0, 1, 0], children: [1] }, { rotation: [0, 0, 0, 1] }], accessors: [{ bufferView: 0, componentType: 5126, count: 2, type: 'SCALAR' }, { bufferView: 1, componentType: 5126, count: 2, type: 'VEC4' }], bufferViews: [{ byteLength: 8 }, { byteOffset: 8, byteLength: 32 }], animations: [{ channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }], samplers: [{ input: 0, output: 1 }] }], extensions: { VRMC_vrm_animation: { humanoid: { humanBones: { hips: { node: 0 }, spine: { node: 1 } } } } } }).padEnd(1200, ' ');
  const b = new ArrayBuffer(20 + js.length + 8 + bin.length), v = new DataView(b); v.setUint32(0, 0x46546c67, true); v.setUint32(12, js.length, true); new Uint8Array(b).set(new TextEncoder().encode(js), 20); new Uint8Array(b).set(bin, 28 + js.length);
  const m = parseVrma(b); expect(m.d).toBe(1); same(m.at(1).q.spine, q); same(m.at(0.5).q.spine, axisQ([0, 0, 1], 45 * D)); expect(m.at(0).p).toBe(null); expect(() => parseVrma(new ArrayBuffer(30))).toThrow();
});
describe('クリップ', () => {
  const mk = (a: number, raw = false): Motion => ({ k: 'x', d: 2, n: 1, ex: [], at: (t) => ({ q: { spine: axisQ([1, 0, 0], (a + t) * D) }, p: [1, 1, 1], w: { あ: 1 } }), ...(raw ? { raw: () => ({ b: { 首: { q: axisQ([1, 0, 0], a * D), p: [0, 0, 0] as V } }, ik: () => true }) } : {}) });
  const M: Record<string, Motion> = { a: mk(0), b: mk(60), r: mk(0, true), s: mk(40, true) }, get = (m: string) => M[m] || null, P = (c: any, s: number) => motPose(c, s, get, () => true, () => [0, 0, 0, 1])!;
  it('時刻', () => { expect(useTime({ id: '', m: '', t: 1 }, 4, 2)).toBeCloseTo(1); expect(useTime({ id: '', m: '', t: 1, l: 'once' }, 9, 2)).toBe(2); expect(useTime({ id: '', m: '', t: 0, v: 50, f: 0.5 }, 1, 2)).toBeCloseTo(1); });
  it('つなぎ・強さ・その場', () => {
    const c = { mos: [{ id: '2', m: 'b', t: 4, x: 1 }, { id: '1', m: 'a', t: 0 }] }; expect(layers(c, 3, get).length).toBe(1); expect(layers(c, 4.5, get).length).toBe(2); expect(layers(c, 5.5, get).length).toBe(1);
    expect(toAngles('spine', P(c, 4.5).q.spine)[0]).toBeCloseTo(30.5, 1); expect(P({ mos: [] }, 0)).toBe(null); expect(P({ mos: [{ id: '1', m: 'zz', t: 0 }] }, 0)).toBe(null);
    expect(toAngles('spine', P({ mos: [{ id: '1', m: 'b', t: 0, w: 50 }] }, 0).q.spine)[0]).toBeCloseTo(30, 1); expect(P({ mos: [{ id: '1', m: 'b', t: 0, p: 1 }] }, 0).p).toEqual([0, 1, 0]); expect(P({ mos: [{ id: '1', m: 'b', t: 0, x: 1 }] }, 0.5).p![0]).toBeCloseTo(0.5);
  });
  it('MMD どうしは、もとの値のまま混ぜる', () => { expect(rawPose({ mos: [{ id: '1', m: 'a', t: 0 }] }, 0, get)).toBe(null); expect(rawPose({ mos: [{ id: '1', m: 'r', t: 0, p: 1 }] }, 0, get)).toBe(null); same(rawPose({ mos: [{ id: '1', m: 'r', t: 0 }, { id: '2', m: 's', t: 1, x: 1 }] }, 1.5, get)!.b['首'].q, axisQ([1, 0, 0], 20 * D)); });
});
it('モデルにない部位', () => {
  const a = axisQ([0, 1, 0], 0.4), l = axisQ([0, 1, 0], -0.3), h = axisQ([1, 0, 0], 0.2), f = fit({ hips: h, lowerBody: l, spine: a, neck: a }, [0, 0, 0], (n) => !['lowerBody', 'neck'].includes(n));
  same(f.q.hips, qm(h, l)); same(qm(f.q.hips, f.q.spine), qm(h, a)); same(f.q.head, a); expect(f.q.neck).toBeUndefined();
});
it('名前と表情', () => {
  expect(mmdName('左足IK')).toBe('左足ＩＫ'); expect(mmdName('左親指１')).toBe('左親指1'); expect(isMotionFile('A.VMD')).toBe(true); expect(isMotionFile('a.vrm')).toBe(false); expect(faceFor({ あ: 0.5, まばたき: 1 }, (n) => ['aa', 'blink'].includes(n))).toEqual({ aa: 0.5, blink: 1 }); expect(faceFor({ aa: 1, happy: 0.2 }, (n) => ['あ', 'にこり'].includes(n))).toEqual({ あ: 1, にこり: 0.2 });
  expect(ease(0.2, 0.2, 0.8, 0.8, 0.3)).toBeCloseTo(0.3); expect(ease(1, 0, 0, 1, 0.5)).toBeCloseTo(0.5); same(slerp([0, 0, 0, 1], [0, 0, 0, -1], 0.5), [0, 0, 0, 1]); same(qm(qi(axisQ([1, 0, 0], 1)), axisQ([1, 0, 0], 1)), [0, 0, 0, 1]);
});
