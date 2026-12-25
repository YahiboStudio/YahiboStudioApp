import { describe, expect, it } from 'vitest';
import { colorOf } from './color';
import { setBoneMat, snap3, aimOf, apply, bind3, release3, camAt, camAxes, camDist, facing, groups3, inv, is3d, isAux, isCam, layerMat, loops, moves3, mul, newCam, newNull, num3, parentOf, project, worldCam, worldMat } from './scene3';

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

describe('親子付け・中心・カメラの方を向く', () => {
  const all: any = {};
  const get = (id: string) => all[id];
  const put = (o: any) => (all[o.id] = clip(o));
  it('逆をかけると元に戻る', () => {
    const m = layerMat(clip({ x: 10, y: 5, z: 300, rx: 20, ry: 40, rot: 15, scale: 70, sxp: 150, apx: 80 }), 3, A);
    near(mul(m, inv(m)!), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    expect(inv(layerMat(clip({ scale: 0 }), 3, A))).toBeNull();
  });
  it('親を付けても見た目は変わらず、親が動くと同じだけ付いていく', () => {
    const p = put({ id: 'p', type: 'adj', nul: 1, x: 10, ry: 30, kf: { z: [{ t: 5, v: 0 }, { t: 7, v: 200 }] } });
    const c = put({ id: 'c', x: -5, rx: 12, z: 40 });
    const before = worldMat(c, 2, A, get);
    c.par = 'p';
    c.pari = inv(worldMat(p, 2, A, get));
    near(worldMat(c, 2, A, get), before);
    const after = worldMat(c, 4, A, get);
    near([after[3], after[7], after[11] - 200], [before[3], before[7], before[11]]);
  });
  it('輪になった親・親にできないものは、ないものとして扱う', () => {
    const a = put({ id: 'a', par: 'b' }), b = put({ id: 'b', par: 'a' });
    expect(parentOf(a, get)).toBeNull();
    expect(loops(b, 'a', get)).toBe(true);
    const cam = put({ id: 'cam', type: 'adj', cam: 1 });
    expect(parentOf(put({ id: 'd', par: cam.id }), get)).toBeNull();
    expect(parentOf(put({ id: 'e', par: 'なし' }), get)).toBeNull();
  });
  it('中心を変えても、その点は回しても動かない', () => {
    const m = layerMat(clip({ apx: 200, apy: -50, ry: 60, rot: 20, scale: 40 }), 3, A);
    near(apply(m, [200, -50, 0]), [200, -50, 0]);
  });
  it('カメラの方を向く：斜めのカメラでも、面はカメラの向きと同じになる（親があっても）', () => {
    const cam = worldCam(put({ id: 'k', type: 'adj', cam: 1, cx: 1500, cy: -400 }), 3, A, get), ax = camAxes(cam);
    put({ id: 'n', type: 'adj', nul: 1, ry: 50, x: 10 });
    for (const o of [{}, { par: 'n' }]) {
      const m = worldMat(put({ id: 'c', bbd: 1, ry: 70, x: 5, ...o }), 3, A, get, ax);
      near([m[0], m[4], m[8]], ax[0]);
      near([m[1], m[5], m[9]], ax[1]);
    }
    const free = worldMat(put({ id: 'c', x: 5, par: 'n' }), 3, A, get), b = worldMat(put({ id: 'c', x: 5, par: 'n', bbd: 1 }), 3, A, get, ax);
    near([b[3], b[7], b[11]], [free[3], free[7], free[11]]);
  });
  it('目標点と向きの、どちらで決めても同じ見え方になる', () => {
    const t = camAt(clip({ type: 'adj', cam: 1, cx: 900, cy: -300, cz: -1500, tx: 100, ty: 50 }), 3, A);
    const [ca, cb] = aimOf(t.pos, t.at);
    const d = camAt(clip({ type: 'adj', cam: 1, c1: 1, cx: 900, cy: -300, cz: -1500, ca, cb }), 3, A);
    camAxes(d).forEach((v, i) => near(v, camAxes(t)[i]));
  });
  it('カメラの親：親ごと回る', () => {
    put({ id: 'n', type: 'adj', nul: 1, ry: 90 });
    const cam = worldCam(put({ id: 'k', type: 'adj', cam: 1, par: 'n' }), 3, A, get), base = camAt(null, 3, A);
    expect(Math.hypot(...cam.pos)).toBeCloseTo(Math.hypot(...base.pos));
    expect(Math.abs(cam.pos[0])).toBeCloseTo(Math.abs(base.pos[2]));
    near(project(cam, [0, 0, 0])!.slice(0, 2), [0, 0]);
  });
  it('表と裏の見分け', () => {
    const cam = camAt(null, 3, A);
    expect(facing(layerMat(clip({ ry: 80 }), 3, A), cam)).toBe(true);
    expect(facing(layerMat(clip({ ry: 100 }), 3, A), cam)).toBe(false);
  });
  it('ヌルは映らず、古い版でも色を変えない', () => {
    const n = newNull({ id: 'n', tr: 'V1', start: 0, out: 3 });
    expect(isAux(n)).toBe(true);
    expect(colorOf(n)).toBeNull();
    expect(moves3(clip({ par: 'z' }), () => clip({ id: 'z', kf: { ry: [{ t: 0, v: 0 }, { t: 1, v: 9 }] } }))).toBe(true);
    expect(moves3(clip({}), () => null)).toBe(false);
  });
  it('親を付ける・解除する：どちらも見た目は変わらない。値で表せるときは値に直す', () => {
    put({ id: 'p', type: 'adj', nul: 1, x: 10, y: -5, ry: 30, rx: 10, scale: 80 });
    const c = put({ id: 'c', x: 5, rot: 20, rx: 8, scale: 60, apx: 40 }), was = worldMat(c, 3, A, get);
    expect(bind3(c, 'p', 3, A, get)).toBe(true);
    near(worldMat(c, 3, A, get), was);
    all.p.x = 30;
    const moved = worldMat(c, 3, A, get);
    release3(c, 3, A, get);
    expect([c.par, c.pari]).toEqual([undefined, undefined]);
    near(worldMat(c, 3, A, get), moved, 1);
    const k = put({ id: 'k2', par: 'p', kf: { ry: [{ t: 5, v: 0 }, { t: 7, v: 50 }] } }), w2 = worldMat(k, 4, A, get);
    release3(k, 4, A, get);
    expect(k.pari.length).toBe(12);
    near(worldMat(k, 4, A, get), w2);
    expect(bind3(all.p, 'p', 3, A, get)).toBe(false);
  });
});

describe('ボーンに付ける', () => {
  it('付けても見た目は変わらず、骨と一緒に動く。合わせると骨の位置に来る。解除しても見た目は変わらない', () => {
    setBoneMat((_p, b, T) => (b === 'rightHand' ? [0, -1, 0, 100 + T * 10, 1, 0, 0, -50, 0, 0, 1, 20] : null));
    const p = clip({ id: 'p', md: 'glb', x: 10, scale: 50 }), c = clip({ id: 'o', x: 5, y: 3, z: 30, ry: 20, scale: 80 }), get = (id: string) => (id === 'p' ? p : c), was = worldMat(c, 3, A, get);
    expect(bind3(c, 'p', 3, A, get, 'rightHand')).toBe(true); expect(c.parb).toBe('rightHand'); near(worldMat(c, 3, A, get), was, 3); expect(Math.abs(worldMat(c, 4, A, get)[3] - was[3])).toBeCloseTo(5, 3); expect(moves3(c, get)).toBe(true);
    const size = (m: number[]) => Math.hypot(m[0], m[4], m[8]), k = size(worldMat(c, 3, A, get)); expect(snap3(c, 3, A, get, -90)).toBe(true); const m = worldMat(c, 3, A, get), at = apply(worldMat(p, 3, A, get), [130, -50, 20]);
    near([m[3], m[7], m[11]], at, 2); expect(size(m)).toBeCloseTo(k, 2); release3(c, 3, A, get); expect(c.parb).toBeUndefined(); near(worldMat(c, 3, A, get), m, 1);
    const d = clip({ id: 'o', kf: { x: [{ t: 5, v: 0 }, { t: 7, v: 20 }] } }), g2 = (id: string) => (id === 'p' ? p : d); bind3(d, 'p', 3, A, g2, 'rightHand'); expect(snap3(d, 3, A, g2)).toBe(true); expect(d.kf.x.length).toBe(2); const n = worldMat(d, 3, A, g2); near([n[3], n[7], n[11]], at, 2); setBoneMat(null);
  });
});
