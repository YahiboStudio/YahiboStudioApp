import { describe, expect, it } from 'vitest';
import { animAt, animOf, isModel, isModelFile, modelMoves, modelSize, mv } from './model3';
import { is3d } from './scene3';

const g = { x: 1, y: 2, z: 0.5, tri: 12, an: [{ n: '歩く', d: 2 }] };
const m = (o = {}) => ({ id: 'a', type: 'media', md: 'glb', start: 10, in: 0, out: 5, ...o }) as any;
const p = (o = {}) => ({ id: 'b', type: 'title', st: 'shape', md: 'box', start: 0, in: 0, out: 4, ...o }) as any;
describe('3D オブジェクト', () => {
  it('md が付いたクリップは、いつも 3D として扱う', () => {
    expect(is3d(m())).toBe(true); expect(is3d(p({ d3: 0 }))).toBe(true); expect(isModel({ type: 'adj', md: 'box' })).toBe(false); expect(is3d({ type: 'title' })).toBe(false);
  });
  it('大きさ：モデルはいちばん長い辺を合わせ、比は変えない', () => {
    expect(modelSize(m({ mdS: 400 }), 10, g)).toEqual([200, 400, 100]); expect(modelSize(p({ mdW: 10 }), 0)).toEqual([10, 400, 400]); expect(modelSize(p({ md: 'pln' }), 0)[2]).toBe(0);
  });
  it('大きさのキーフレーム', () => {
    const c = p({ kf: { mdW: [{ t: 0, v: 100, e: 'linear' }, { t: 2, v: 300, e: 'linear' }] } });
    expect(modelSize(c, 1)[0]).toBeCloseTo(200); expect(modelMoves(c, null)).toBe(true); expect(modelMoves(p(), null)).toBe(false);
  });
  it('動きの時刻：繰り返し・1 回だけ・速さ・分割した後ろ', () => {
    expect(animAt(m(), 13, 2)).toBeCloseTo(1); expect(animAt(m({ mdL: 'once' }), 13, 2)).toBe(2); expect(animAt(m({ mdV: 50 }), 13, 2)).toBeCloseTo(1.5);
    expect(animAt(m({ start: 12, in: 2 }), 13, 2)).toBeCloseTo(animAt(m(), 13, 2)); expect(animAt(m({ mdV: -100 }), 10.5, 2)).toBeCloseTo(1.5); expect(animAt(m(), 13, 0)).toBe(0);
  });
  it('動きの選び方と既定の質感', () => {
    expect(animOf(m(), g)).toEqual({ i: 0, d: 2 }); expect(animOf(m({ mdA: -1 }), g)).toBe(null); expect(animOf(m(), { an: [] })).toBe(null);
    expect(mv(m(), 'mdM')).toBe('own'); expect(mv(p(), 'mdM')).toBe('col');
  });
  it('ファイルの形式', () => { expect(['a.GLB', 'b.gltf', 'c.obj', 'd.stl'].every(isModelFile)).toBe(true); expect(isModelFile('a.fbx')).toBe(true); });
});
