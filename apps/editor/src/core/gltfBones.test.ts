import { describe, expect, it } from 'vitest';
import { bonesOf, editGltf, inv4, mul4, roleErr, setTrs, trs, withJson } from './gltfBones';
import { editsOf, exWeights, exNameOf, mixes, parentsOf, setEdits, structSig } from './modelEdit';

const js = () => ({ scene: 0, scenes: [{ nodes: [0] }], nodes: [
  { name: 'Arm', rotation: [0, 0.6, 0, 0.8], scale: [2, 2, 2], translation: [1, 0, 0], children: [1, 4] },
  { name: 'A', translation: [0, 1, 0], children: [2] }, { name: 'B', translation: [0, 1, 0], rotation: [0.6, 0, 0, 0.8], children: [3] }, { name: 'C', translation: [0, 0.5, 0] }, { name: 'mesh', mesh: 0, skin: 0 }],
skins: [{ joints: [1, 2, 3] }], animations: [] as any[] });
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe('モデルのボーンの変更', () => {
  it('行列の計算', () => { const n: any = { translation: [1, 2, 3], rotation: [0.1, 0.7, -0.1, 0.7], scale: [1, 2, 0.5] }, l = Math.hypot(...n.rotation); n.rotation = n.rotation.map((v: number) => v / l); const m = trs(n); near(mul4(m, inv4(m)), trs({})); const o: any = {}; setTrs(o, m); near(trs(o), m); });
  it('位置を変えても、子の場所ともとの見た目は変わらない', () => {
    const a = js(), b = js(), A = bonesOf(a), r = editGltf(b, { mb_1: { mbX: 10, mbY: -5 } }, 2), C = bonesOf(b);
    near(C.list[1].at, [A.list[1].at[0] + 0.2, A.list[1].at[1] - 0.1, A.list[1].at[2]]); near(C.W[3], A.W[3]); near(C.W[1], A.W[1]); near(mul4(C.W[2], r.fix[2]), A.W[2]); expect(Object.keys(r.fix)).toEqual(['2']); expect(Object.keys(r.mv)).toEqual(['2', '3']);
  });
  it('親を変えても、場所と向きは変わらない。輪になる変更と、動きが回しているボーンの変更は使わない', () => {
    const a = js(), b = js(), A = bonesOf(a); editGltf(b, { mb_2: { mbP: 0 } }, 1); const C = bonesOf(b); near(C.W[3], A.W[3]); expect(C.list.map((x) => x.p)).toEqual([-1, 0, 0]);
    expect(parentsOf({ mb_0: { mbP: 2 } }, A.list)).toEqual([-1, 0, 1]); expect(parentsOf({ mb_2: { mbP: 0 }, mb_1: { mbP: 2 } }, A.list)).toEqual([-1, 2, 0]); expect(parentsOf({ mb_2: { mbP: 0 } }, A.list.map((x) => ({ ...x, an: 1 })))).toEqual([-1, 0, 1]);
  });
  it('人型の対応', () => {
    const v: any = js(); v.extensions = { VRM: { humanoid: { humanBones: [{ bone: 'hips', node: 1 }, { bone: 'leftThumbProximal', node: 2 }] } } }; const A = bonesOf(v); expect(A.hum).toEqual({ hips: 0, leftThumbMetacarpal: 1 }); expect(A.flip).toBe(true);
    editGltf(v, { mh_leftThumbMetacarpal: { i: 2 }, mh_spine: { i: 1 } }, 1); expect(bonesOf(v).hum).toEqual({ hips: 0, leftThumbMetacarpal: 2, spine: 1 }); editGltf(v, { mh_spine: { i: -1 } }, 1); expect(bonesOf(v).hum.spine).toBeUndefined();
    const par = (r: string) => (r === 'hips' ? null : 'hips'); expect(roleErr({ hips: 1, spine: 0 }, [-1, 0, 1], par).filter((x) => x[0] !== 'none')).toEqual([['order', 'spine', 'hips']]); expect(roleErr({ hips: 1, spine: 1 }, [-1, 0, 1], par).some((x) => x[0] === 'twice')).toBe(true);
  });
  it('GLB の JSON だけを差し替える', () => { const b = withJson(withJson(new Uint8Array(20).buffer, { a: 1 }), { b: 'あ' }); expect(JSON.parse(new TextDecoder().decode(new Uint8Array(b, 20)))).toEqual({ b: 'あ' }); expect(b.byteLength % 4).toBe(0); });
  it('表情：強さと、組み合わせた表情', () => {
    const m: any = { mx_a: { mxS: 50, mxN: 'にっこり' }, mn_q1: { mnN: '照れ', mnW: { a: 60, b: 40, zz: 90 } } }, c: any = { a: 100, '*q1': 50 };
    expect(mixes(m)).toEqual(['*q1']); expect(exNameOf(m, 'a')).toBe('にっこり'); expect(exNameOf(m, '*q1')).toBe('照れ'); const w = exWeights(m, ['a', 'b'], (n) => c[n] || 0); expect(w.a).toBeCloseTo(0.5, 6); expect(w.b).toBeCloseTo(0.2, 6); expect(w.zz).toBeUndefined();
  });
  it('元に戻すと、読み込み直しの印', () => {
    const m: any = { id: 'x', mb_3: { mbN: '前髪' } }, s = structSig(m); expect(s).toBe(structSig({})); m.mb_3 = { mbX: 1 }; expect(structSig(m)).not.toBe(s); const e = editsOf(m); m.mh_hips = { i: 0 }; m.ms_4 = { msK: 50 }; setEdits(m, e); expect(m).toEqual({ id: 'x', mb_3: { mbX: 1 } });
  });
});
