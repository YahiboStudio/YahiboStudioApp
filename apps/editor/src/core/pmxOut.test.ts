import { describe, expect, it } from 'vitest';
import { MMDLoader } from '@moeru/three-mmd';
import { applyToPmx, flipPmx, notInPmx, toonBmp, writePmx } from './pmxOut';

/* three-mmd の読み取りだけを使う（組み立てはしない） */
const g = globalThis as any; if (!g.ProgressEvent) g.ProgressEvent = class { constructor(public type: string) {} };
export async function readBack(b: Uint8Array): Promise<any> { const l: any = new MMDLoader(); l.assembleMMD = (p: any) => ({ p }); const u = URL.createObjectURL(new Blob([b as any])); try { return (await l.loadAsync(u)).p; } finally { URL.revokeObjectURL(u); } }
const F32 = (...a: number[]) => Float32Array.from(a), I32 = (...a: number[]) => Int32Array.from(a);
const bone = (name: string, parentBoneIndex: number, o: any = {}) => ({ name, englishName: '', position: [0, 1, 0], parentBoneIndex, transformOrder: 0, flag: 0x1e, tailPosition: [0, 1, 0], ...o });
const mat = (name: string, textureIndex: number, o: any = {}) => ({ name, englishName: 'm', diffuse: [0.5, 0.5, 0.5, 1], specular: [0, 0, 0], shininess: 5, ambient: [0.25, 0.25, 0.25], flag: 0x1e, edgeColor: [0, 0, 0, 1], edgeSize: 1, textureIndex, sphereTextureIndex: -1, sphereTextureMode: 0, isSharedToonTexture: true, toonTextureIndex: 2, comment: 'メモ', indexCount: 3, ...o });
const body = (name: string, boneIndex: number, physicsMode: number) => ({ name, englishName: '', boneIndex, collisionGroup: 1, collisionMask: 0xfffe, shapeType: 2, shapeSize: [0.5, 1, 0], shapePosition: [0, 1, 0.5], shapeRotation: [0.25, 0.5, 0], mass: 1, linearDamping: 0.5, angularDamping: 0.5, repulsion: 0, friction: 0.5, physicsMode });
const model = (o: any = {}): any => {
  const el = (index: number) => ({ index, type: 0, diffuse: [1, 1, 1, 0.5], specular: [1, 1, 1], shininess: 1, ambient: [1, 1, 1], edgeColor: [1, 1, 1, 1], edgeSize: 1, textureColor: [1, 1, 1, 1], sphereTextureColor: [1, 1, 1, 1], toonTextureColor: [1, 1, 1, 1] });
  const wt = [{ boneIndices: 0, boneWeights: null }, { boneIndices: [0, 1], boneWeights: 0.5 }, { boneIndices: [0, 1, 2, -1], boneWeights: [0.25, 0.25, 0.5, 0] }, { boneIndices: [0, 1], boneWeights: { boneWeight0: 0.5, c: [0, 1, 2], r0: [1, 2, 3], r1: [3, 2, 1] } }, { boneIndices: 1, boneWeights: null }, { boneIndices: 2, boneWeights: null }];
  return { header: { signature: 'PMX', version: 2, encoding: 0, additionalVec4Count: 1, vertexIndexSize: 1, textureIndexSize: 1, materialIndexSize: 1, boneIndexSize: 1, morphIndexSize: 1, rigidBodyIndexSize: 1, modelName: 'モデル', englishModelName: 'model', comment: '説明\r\n2 行目', englishComment: '' },
    vertices: wt.map((boneWeight, i) => ({ position: [i, 1, 0.5], normal: [0, 0, 1], uv: [0.5, 0.25], additionalVec4: [[1, 2, 3, 4]], weightType: [0, 1, 2, 3, 0, 0][i], boneWeight, edgeScale: 1 })), indices: Uint8Array.from([0, 1, 2, 3, 4, 5]), textures: ['tex\\顔.png'], materials: [mat('顔', 0), mat('服', -1)],
    bones: [bone('センター', -1), bone('左腕', 0, { flag: 0x1f, tailPosition: 2 }), bone('髪', 1, { flag: 0x2f3e, appendTransform: { parentIndex: 0, ratio: 0.5 }, axisLimit: [1, 2, 3], localVector: { x: [1, 0, 0], z: [0, 0, 1] }, externalParentTransform: 3, ik: { target: 1, iteration: 4, rotationConstraint: 0.5, links: [{ target: 0, limitation: { minimumAngle: [-1, -2, -3], maximumAngle: [3, 2, 1] } }, { target: 1, limitation: undefined }] } }), bone('髪先', 2)],
    morphs: [{ name: 'あ', englishName: '', category: 3, type: 1, indices: I32(1, 2), positions: F32(1, 2, 3, 4, 5, 6) }, { name: '曲げ', englishName: '', category: 4, type: 2, indices: I32(1), positions: F32(0, 1, 0), rotations: F32(0, 0, Math.sin(0.4), Math.cos(0.4)) }, { name: '笑顔', englishName: '', category: 4, type: 0, indices: I32(0, 1), ratios: F32(1, 0.5) }, { name: '透明', englishName: '', category: 4, type: 8, elements: [el(0), el(1)] }, { name: 'UV', englishName: '', category: 4, type: 3, indices: I32(0), offsets: F32(1, 0, 0, 0) }],
    displayFrames: [{ name: 'Root', englishName: 'Root', isSpecialFrame: true, frames: [{ type: 0, index: 0 }] }, { name: '表情', englishName: 'Exp', isSpecialFrame: true, frames: [{ type: 1, index: 0 }] }], rigidBodies: [body('体', 0, 0), body('髪', 2, 1), body('髪先', 3, 1)],
    joints: [{ name: '髪', englishName: '', type: 0, rigidbodyIndexA: 0, rigidbodyIndexB: 1, position: [1, 2, 3], rotation: [0.5, 0.25, 0], positionMin: [0, 0, 0], positionMax: [0, 0, 0], rotationMin: [-1, -1, -1], rotationMax: [1, 1, 1], springPosition: [0, 0, 0], springRotation: [10, 20, 30] }], softBodies: [], ...o };
};
const opt = { hum: { hips: 0, leftUpperArm: 1 }, now: { hips: 0, leftUpperArm: 1 }, std: { hips: 'センター', leftUpperArm: '左腕' }, ch: { 2: 2 }, pic: () => 'new.png', toon: (k: string) => k + '.bmp' };
const run = async (m: any, o: any = {}, p = model()) => { applyToPmx(p, m, { ...opt, ...o }); return readBack(writePmx(p)); };

describe('PMX の書き込み', () => {
  it('読み直すと同じ。もう一度書いても同じ', async () => { for (const h of [{}, { encoding: 1 }]) { const p = model(); Object.assign(p.header, h); const b = writePmx(p), q = await readBack(b); expect(JSON.parse(JSON.stringify(q))).toEqual(JSON.parse(JSON.stringify({ ...p, header: { ...p.header } }))); expect(writePmx(q)).toEqual(b); } });
  it('裏返しは、2 回でもとに戻る', () => { const p = model(); flipPmx(p); expect(p.vertices[0].position[2]).toBe(-0.5); expect(Array.from(p.indices)).toEqual([0, 2, 1, 3, 5, 4]); flipPmx(p); expect(JSON.stringify(p)).toBe(JSON.stringify(model())); });
  it('数が増えたら、番号の大きさも広げる', async () => { const p = model(); for (let i = 0; i < 200; i++) p.bones.push(bone('b' + i, 0)); const q = await readBack(writePmx(p)); expect(q.header.boneIndexSize).toBe(2); expect(q.bones[203].parentBoneIndex).toBe(0); });
});
describe('編集', () => {
  it('材質', async () => {
    const q = await run({ mt0: { mtN: '肌', mtC: '#804020', mtO: 50, mtD: 1, mtG: 50, mtLC: '#ff0000', mtLW: 200, mtI: 'x', mtT: 'hard' }, mt1: { mtH: 1 } }), a = q.materials[0], w = [0, 1, 2].map((i) => a.diffuse[i] * 0.6 + a.ambient[i]);
    expect(a.name).toBe('肌'); [0x80, 0x40, 0x20].forEach((x, i) => expect(w[i]).toBeCloseTo(x / 255, 3)); expect(a.diffuse[3]).toBeCloseTo(0.5); expect(a.edgeColor).toEqual([1, 0, 0, 0.5]); expect(a.edgeSize).toBe(2); expect(a.flag & 1).toBe(1); expect([a.textureIndex, a.isSharedToonTexture, a.toonTextureIndex, q.textures[1], q.textures[2]]).toEqual([1, false, 2, 'new.png', 'hard.bmp']);
    expect([q.materials[1].diffuse[3], q.materials[1].flag & 16]).toEqual([0, 0]); expect(q.morphs[3].elements.length).toBe(1);
  });
  it('重ねる順番', async () => { const q = await run({ mt1: { mtP: 1 } }); expect(q.materials.map((x: any) => x.name)).toEqual(['服', '顔']); expect(Array.from(q.indices)).toEqual([3, 4, 5, 0, 1, 2]); expect(q.morphs[3].elements.map((e: any) => e.index)).toEqual([1, 0]); });
  it('表情：名前・強さ・組み合わせ。ほかのグループの見た目は変えない', async () => {
    const q = await run({ ['mx_' + encodeURIComponent('あ')]: { mxN: '口', mxS: 50 }, ['mx_' + encodeURIComponent('曲げ')]: { mxS: 0 }, mn_1: { mnN: '組み合わせ', mnW: { 笑顔: 50, 透明: 100 } } }), M = q.morphs;
    expect(M[0].name).toBe('口'); expect(Array.from(M[0].positions)).toEqual([0.5, 1, 1.5, 2, 2.5, 3]); expect(Array.from(M[1].rotations)).toEqual([0, 0, 0, 1]); expect(M[2].ratios[0]).toBeCloseTo(2); const k = M[2].indices[1]; expect([M[k].name, M[k].category]).toEqual(['曲げ_元', 0]); expect(M[k].rotations[2]).toBeCloseTo(Math.sin(0.4));
    const n = M[M.length - 1]; expect([n.name, n.type]).toEqual(['組み合わせ', 0]); expect(Array.from(n.indices)).toEqual([0, 3, k]); expect(Array.from(n.ratios)).toEqual([1, 1, 0.25]); expect(q.displayFrames[1].frames[1]).toEqual({ type: 1, index: M.length - 1 });
  });
  it('ボーン：人型の部位は標準の名前。親を変えたら計算の順番も', async () => {
    const p = model(); p.bones[1].parentBoneIndex = 3; p.bones[2].parentBoneIndex = 0; const q = await run({ mb_1: { mbP: 3, mbN: 'うで' }, mb_3: { mbN: '左腕' }, mh_leftUpperArm: { i: 2 } }, { now: { hips: 0, leftUpperArm: 2 } }, p), B = q.bones;
    expect(B[2].name).toBe('左腕'); expect(B[1].name).toBe('うで'); expect(B[1].transformOrder).toBeGreaterThan(B[3].transformOrder); expect(new Set(B.map((b: any) => b.name)).size).toBeGreaterThan(2);
  });
  it('揺れ', async () => {
    const q = await run({ ms_2: { msK: 50, msR: 200, msD: 50 } }); expect(q.joints[0].springRotation).toEqual([5, 10, 15]); expect(q.rigidBodies[1].shapeSize).toEqual([1, 2, 0]); expect(q.rigidBodies[2].shapeSize).toEqual([1, 2, 0]); expect(q.rigidBodies[0].shapeSize).toEqual([0.5, 1, 0]); expect(1 - Math.pow(1 - q.rigidBodies[1].angularDamping, 1 / 60)).toBeCloseTo((1 - Math.pow(0.5, 1 / 60)) / 2, 6);
    expect((await run({ ms_2: { msO: 1 } })).rigidBodies.map((b: any) => b.physicsMode)).toEqual([0, 0, 0]); expect(notInPmx({ ms_2: { msG: 10 }, mb_1: { mbL: 1 } })).toEqual(['揺れの重さ', 'ボーンの動かせる範囲']); expect(notInPmx({ mt0: { mtN: 'a' } })).toEqual([]);
  });
  it('体の当たり：大きさ・位置・使わない・追加', async () => {
    const q = await run({ mc_0: { mcR: 200, mcH: 50, mcX: 10, mcZ: 10 }, mc_n1: { mcB: 1, mcV: 5, mcY: 10 }, mc_n2: { mcB: 1, mcL: 20 } }, { H: 10 }), R = q.rigidBodies; expect(R.length).toBe(5); expect(R[0].shapeSize).toEqual([1, 0.5, 0]); expect(R[0].shapePosition).toEqual([1, 1, 1.5]);
    expect([R[3].shapeType, R[3].boneIndex, R[3].physicsMode, R[4].shapeType, R[4].shapeSize[1]]).toEqual([0, 1, 0, 2, 2]); expect(R[3].shapeSize[0]).toBeCloseTo(0.5); expect(R[3].shapePosition).toEqual([0, 2, 0]); expect(R[1].collisionMask & (1 << R[3].collisionGroup)).toBeTruthy(); expect((await run({ mc_0: { mcO: 1 } })).rigidBodies[0].collisionMask).toBe(0);
  });
  it('影の絵', () => { const b = toonBmp('hard'); expect(b.length).toBe(54 + 32 * 96); expect(b[54]).toBe(178); expect(b[b.length - 1]).toBe(255); });
});
