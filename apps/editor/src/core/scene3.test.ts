import { describe, expect, it } from 'vitest';
import { colorOf } from './color';
import { apply, camAt, camAxes, camDist, groups3, is3d, isCam, layerMat, newCam, num3, project } from './scene3';

const A = 16 / 9;
const clip = (o: object): any => ({ id: 'c', type: 'media', start: 2, in: 5, out: 9, d3: 1, ...o });
const near = (a: number[], b: number[], n = 4) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], n));

describe('3D の計算', () => {
  it('標準のカメラでは、Z＝0 の面が画面にぴったり収まる（横長・縦長とも）', () => {
    for (const a of [A, 9 / 16, 1]) {
      const cam = camAt(null, 0, a);
      const w = (1080 * a) / 2;
      near(project(cam, [w, 540, 0])!, [w, 540, camDist(a)]);
      near(project(cam, [-w, -540, 0])!, [-w, -540, camDist(a)]);
    }
    expect(camDist(A)).toBeCloseTo(2666.67, 1);
  });
  it('置き方は、これまでの 2D の位置・大きさ・回転と同じになる', () => {
    const m = layerMat(clip({ x: 10, y: -20, scale: 50, rot: 90 }), 3, A);
    near(apply(m, [100, 0, 0]), [192, -216 + 50, 0]);
  });
  it('回転の向きは「3D 回転」と同じ：Y は右側が奥へ、X は下側が手前へ', () => {
    expect(apply(layerMat(clip({ ry: 30 }), 3, A), [100, 0, 0])[2]).toBeGreaterThan(0);
    expect(apply(layerMat(clip({ rx: 30 }), 3, A), [0, 100, 0])[2]).toBeLessThan(0);
  });
  it('キーフレームは素材の秒で読む', () => {
    const c = clip({ kf: { z: [{ t: 5, v: 0 }, { t: 7, v: 200 }] } });
    expect(num3(c, 'z', 2)).toBe(0);
    expect(num3(c, 'z', 3)).toBeCloseTo(100);
  });
  it('カメラの向きは直交し、真上からでも決まる。傾きで画面が回る', () => {
    for (const o of [{}, { cx: 500, cy: -300, cz: -900 }, { cx: 0, cy: -2000, cz: 0 }, { cr: 30 }]) {
      const [r, d, f] = camAxes(camAt(clip({ type: 'adj', cam: 1, ...o }), 3, A));
      const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      near([dot(r, d), dot(d, f), dot(r, f), dot(r, r), dot(d, d)], [0, 0, 0, 1, 1]);
    }
  });
  it('平行投影でも、目標の面の大きさは変わらない', () => {
    const cam = camAt(clip({ type: 'adj', cam: 1, co: 1 }), 3, A);
    near(project(cam, [960, 540, 0])!.slice(0, 2), [960, 540]);
    near(project(cam, [960, 540, 3000])!.slice(0, 2), [960, 540]);
  });
  it('間に 3D でないものがあれば、まとまりを分ける', () => {
    const L = ['a', 'b', 'x', 'c'].map((id) => ({ id }));
    expect(groups3(L, (c) => c.id !== 'x').map((g) => g.map((c) => c.id))).toEqual([['a', 'b'], ['c']]);
  });
  it('新しいカメラは、古い版で開いても色を変えない調整レイヤーになる', () => {
    const c = newCam({ id: 'k', tr: 'V2', start: 0, out: 5 });
    expect(isCam(c)).toBe(true);
    expect(colorOf(c)).toBeNull();
  });
  it('3D とカメラの見分け', () => {
    expect(is3d(clip({}))).toBe(true);
    expect(is3d({ type: 'media' })).toBe(false);
    expect(isCam({ type: 'adj', cam: 1 })).toBe(true);
  });
});
