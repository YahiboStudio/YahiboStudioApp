import { describe, expect, it } from 'vitest';
import { apply, camAxes, inv, project, worldMat } from './scene3';
import { VIEWS, anglesOf, axesOf, fitTo, hitPlane, moveBy, onAxis, onPlane, orbit, rayAt, segment, turned, unitAt, viewCam, viewDef } from './view3d';

const A = 16 / 9, near = (a: number[], b: number[], n = 3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], n));
const all: any = {}, get = (id: string) => all[id];
const put = (o: any) => (all[o.id] = { id: 'c', type: 'media', start: 0, in: 0, out: 9, d3: 1, ...o });
const cams = VIEWS.filter((v) => v[0] !== 'cam').map((v) => viewCam(v[0], viewDef(v[0])));

describe('3D の操作の計算', () => {
  it('画面の点を通る線は、写すと同じ点に戻る。1 単位の大きさも合う', () => {
    cams.forEach((cam) => {
      const ray = rayAt(cam, 300, -200), p = ray.o.map((v, i) => v + ray.d[i] * 3000) as any;
      near(project(cam, p)!.slice(0, 2), [300, -200]);
      const u = unitAt(cam, p), r = camAxes(cam)[0];
      near(project(cam, p.map((v: number, i: number) => v + r[i] * u * 10) as any)!.slice(0, 2), [310, -200]);
    });
  });
  it('視点の向き：上面は奥が上、左面はカメラのある手前が右、正面は右が X', () => {
    const at = (v: any, p: any) => project(viewCam(v, viewDef(v)), p)!, o = (v: any) => at(v, [0, 0, 0]);
    expect(at('top', [0, 0, 500])[1]).toBeLessThan(o('top')[1]);
    expect(at('left', [0, 0, -500])[0]).toBeGreaterThan(o('left')[0]);
    expect(at('right', [0, 0, -500])[0]).toBeLessThan(o('right')[0]);
    expect(at('front', [500, 0, 0])[0]).toBeGreaterThan(0);
    expect(at('back', [500, 0, 0])[0]).toBeLessThan(0);
    expect(at('free', [0, 500, 0])[1]).toBeGreaterThan(o('free')[1]);
  });
  it('軸の上の位置・面との交わり', () => {
    const cam = viewCam('free', viewDef('free')), q = project(cam, [250, 0, 0])!;
    expect(onAxis(rayAt(cam, q[0], q[1]), [0, 0, 0], [1, 0, 0])).toBeCloseTo(250);
    near(onPlane(rayAt(cam, q[0], q[1]), [0, 0, 0], [0, 0, 1])!, [250, 0, 0]);
    expect(onAxis(rayAt(cams[0], 0, 0), [0, 0, 0], [0, 0, 1])).toBeNull();
  });
  it('親があっても、空間で動かした分だけ動く', () => {
    put({ id: 'p', ry: 40, rot: 20, scale: 50 });
    const c = put({ par: 'p', x: 5 }), a = worldMat(c, 1, A, get), d = moveBy(c, 1, A, get, [100, -50, 30]);
    Object.assign(c, { x: 5 + d[0], y: d[1], z: d[2] });
    const b = worldMat(c, 1, A, get);
    near([b[3] - a[3], b[7] - a[7], b[11] - a[11]], [100, -50, 30]);
  });
  it('回した向きになる値を求める。中心の点は動かない。続けて回しても値が飛ばない', () => {
    put({ id: 'p', ry: 25, rx: 10 });
    const c = put({ par: 'p', rx: 15, ry: 20, rot: 30, apx: 60 }), M = worldMat(c, 1, A, get), O = apply(M, [60, 0, 0]), ax = axesOf('world', M, cams[0])[1];
    let was: any = [15, 20, 30], n = 0;
    for (let g = 5; g <= 720; g += 5) {
      const W = turned(M, O, ax, g), v = anglesOf(c, 1, A, get, W, was);
      n = Math.max(n, ...v.map((q, i) => Math.abs(q - was[i]))); was = v;
      near(worldMat({ ...c, rx: v[0], ry: v[1], rot: v[2] }, 1, A, get), W, 0);
    }
    expect(n).toBeLessThan(60);
  });
  it('クリップの向きの軸は直交する（縦横に伸ばしても）', () => {
    const m = worldMat(put({ rx: 20, ry: 50, rot: 10, sxp: 300 }), 1, A, get), [x, y, z] = axesOf('local', m, cams[0]);
    const d = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    near([d(x, y), d(y, z), d(x, z), d(y, y)], [0, 0, 0, 1]);
    expect(d(z, [m[2], m[6], m[10]])).toBeGreaterThan(0);
  });
  it('回り込みは距離を変えず、真上を越えない', () => {
    const p = orbit([0, 0, -1000], [100, 0, 0], 30, 40);
    expect(Math.hypot(p[0] - 100, p[1], p[2])).toBeCloseTo(Math.hypot(100, 1000));
    expect(orbit([0, 0, -1000], [0, 0, 0], 500, 0)[1]).toBeCloseTo(1000, 0);
  });
  it('面の当たり判定と、カメラの後ろに回る線', () => {
    const cam = viewCam('free', viewDef('free')), W = worldMat(put({ ry: 30, z: 200 }), 1, A, get), q = project(cam, apply(W, [120, -80, 0]))!;
    near(hitPlane(rayAt(cam, q[0], q[1]), W)!.p, [120, -80]);
    const f = camAxes(cam)[2], back = cam.pos.map((v, i) => v - f[i] * 100) as any;
    expect(segment(cam, back, [0, 0, 0])).not.toBeNull();
    expect(segment(cam, back, back)).toBeNull();
    expect(inv(W)).not.toBeNull();
  });
  it('全体表示：どの点も画面に入る', () => {
    const pts: any = [[-3000, 0, 0], [2000, 900, 500], [0, -800, -4000]];
    VIEWS.filter((v) => v[0] !== 'cam').forEach(([v]) => {
      const cam = viewCam(v, fitTo(v, viewDef(v), pts, A));
      pts.forEach((p: any) => { const q = project(cam, p)!; expect(Math.abs(q[0])).toBeLessThan(960); expect(Math.abs(q[1])).toBeLessThan(540); });
    });
  });
});
