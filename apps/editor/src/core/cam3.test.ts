import { describe, expect, it } from 'vitest';
import { CAM_MOVES, blurAt, camFxKeys, camMove, charAt, charMat, charMove, CHAR_MOVES, charRank, curvePath, curved, diskAt, focusDist, isChar3, lensOf, shotCam, straightPath } from './cam3';
import { apply, camAt, camAxes, moves3, newCam, num3, project, worldCam } from './scene3';
import { interp } from './keyframes';

const A = 16 / 9, none = () => null, cam = (o = {}) => ({ ...newCam({ id: 'c', tr: 'V3', start: 2, out: 4 }), cz: -2667, ...o }) as any;
describe('カメラの仕上げ', () => {
  it('手ぶれをオンにしなければ、カメラは変わらない', () => {
    expect(shotCam(cam(), 3, A, none)).toEqual(worldCam(cam(), 3, A, none));
    expect(moves3(cam(), none)).toBe(false); expect(moves3(cam({ sk: 1 }), none)).toBe(true);
  });
  it('手ぶれは時刻だけで決まり、値の大きさに収まり、分割しても続く', () => {
    const c = cam({ sk: 1, skP: 20, skR: 1 }), still = worldCam(c, 3, A, none), far = Math.hypot(20, 20);
    for (let i = 0; i < 60; i++) {
      const q = shotCam(c, 2 + i / 15, A, none), [r, d, f] = camAxes(q), dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      expect(Math.hypot(...q.pos.map((v, k) => v - still.pos[k]))).toBeLessThanOrEqual(far + 1e-6);
      expect(Math.acos(Math.min(1, dot(f, camAxes(still)[2]))) * 180 / Math.PI).toBeLessThan(1.5);
      [dot(r, r), dot(d, d), dot(f, f)].forEach((v) => expect(v).toBeCloseTo(1, 6)); [dot(r, d), dot(r, f), dot(d, f)].forEach((v) => expect(v).toBeCloseTo(0, 6));
    }
    expect(shotCam(c, 4, A, none)).toEqual(shotCam({ ...c, start: 3.5, in: 1.5 }, 4, A, none));
  });
  it('ピントの距離：値・目標点・選んだクリップ', () => {
    const x = { id: 'x', type: 'title', d3: 1, start: 0, in: 0, out: 9, z: 500 }, get = (id: string) => (id === 'x' ? x : null), at = (c: any) => focusDist(c, worldCam(c, 3, A, get), 3, A, get);
    expect(at(cam({ dfD: 900 }))).toBe(900); expect(at(cam({ dfT: 'at' }))).toBeCloseTo(2667); expect(at(cam({ dfT: 'x' }))).toBeCloseTo(3167); expect(at(cam({ dfT: 'nai', dfD: 700 }))).toBe(700);
  });
  it('ピントの面ではぼけず、離れるほどぼける。平行投影・絞り 0 ではぼけない', () => {
    const c = cam({ df: 1, dfT: 'at', dfA: 40 }), k = worldCam(c, 3, A, none), l = lensOf(c, k, 3, A, none)!;
    expect(blurAt(k, l, l.d)).toBeCloseTo(0); expect(blurAt(k, l, l.d * 2)).toBeCloseTo(20, 1); expect(blurAt(k, l, l.d * 4)).toBeGreaterThan(blurAt(k, l, l.d * 2));
    expect(lensOf(cam(), k, 3, A, none)).toBe(null); expect(lensOf(cam({ df: 1, dfA: 0 }), k, 3, A, none)).toBe(null); expect(lensOf(c, { ...k, ortho: true }, 3, A, none)).toBe(null);
    let sx = 0; for (let i = 0; i < 96; i++) { const p = diskAt(i, 96); expect(Math.hypot(...p)).toBeLessThan(1); sx += p[0]; } expect(Math.abs(sx / 96)).toBeLessThan(0.03);
  });
  it('使っていない項目は、キーフレームの一覧に出さない', () => {
    expect(camFxKeys(cam())).toEqual([]); expect(camFxKeys(cam({ df: 1, dfT: 'at', sk: 1 }))).toEqual(['dfA', 'dfB', 'skP', 'skR']);
  });
  it('動きの見本：始まりの見え方は変わらない。向きを直接決めるカメラでも同じ動き', () => {
    CAM_MOVES.forEach(([id]) => [cam({ cx: 300, tx: 50 }), cam({ c1: 1, ca: 5, cb: 10 })].forEach((c) => {
      const was = camAt(c, 2, A); camMove(c, id, A); const now = camAt(c, 2, A);
      now.pos.forEach((v, i) => expect(v).toBeCloseTo(was.pos[i], 1)); camAxes(now)[2].forEach((v, i) => expect(v).toBeCloseTo(camAxes(was)[2][i], 4)); expect(now.fov).toBeCloseTo(was.fov, 3);
      expect(moves3(c, none)).toBe(true);
    }));
    expect(camMove(cam(), 'nai', A)).toBe(false);
  });
  it('回り込み：目標点までの距離が変わらず、ずっと目標点を見る', () => {
    ['orbL', 'orbR'].forEach((id) => [0, 1].forEach((c1) => {
      const c = cam({ c1, ca: 0, cb: 0 }); camMove(c, id, A); let last = 0;
      for (let i = 0; i <= 40; i++) { const q = camAt(c, 2 + i / 10, A); expect(Math.abs(Math.hypot(...q.pos) - 2667)).toBeLessThan(3); const s = project(q, [0, 0, 0])!; expect(Math.hypot(s[0], s[1])).toBeLessThan(c1 ? 12 : 0.01); const g = Math.abs(Math.atan2(q.pos[0], -q.pos[2])); expect(g).toBeGreaterThanOrEqual(last - 1e-6); last = g; }
      expect(last * 180 / Math.PI).toBeCloseTo(60, 0);
    }));
  });
  it('ドリーズーム：目標点にあるものの大きさは変わらず、奥のものの大きさが変わる', () => {
    const c = cam(); camMove(c, 'dz', A); const w = (T: number, z: number) => project(camAt(c, T, A), [500, 0, z])![0], a = w(2, 0), b = w(2, 2000);
    for (let i = 0; i <= 20; i++) expect(w(2 + i / 5, 0)).toBeCloseTo(a, 0); expect(w(6, 2000)).toBeLessThan(b * 0.8);
  });
});
describe('文字ごとの 3D', () => {
  const t = (o = {}) => ({ type: 'title', st: 'center', ch3: 1, start: 1, in: 0, out: 5, ...o }) as any;
  it('クレジットと図形では使わない', () => { expect(isChar3(t())).toBe(true); expect(isChar3(t({ st: 'credit' }))).toBe(false); expect(isChar3(t({ st: 'shape' }))).toBe(false); expect(isChar3(t({ ch3: 0 }))).toBe(false); });
  it('順番：重なりも抜けもない', () => {
    expect([0, 1, 2].map((i) => charRank(i, 3, 'r'))).toEqual([2, 1, 0]); expect([0, 1, 2, 3, 4].map((i) => charRank(i, 5, 'c'))).toEqual([2, 1, 0, 1, 2]);
    expect([...Array(12)].map((_, i) => charRank(i, 12, 'x')).sort((a, b) => a - b)).toEqual([...Array(12).keys()]);
  });
  it('時間差の分だけ遅れて、同じ動きをする', () => {
    const c = t({ chD: 0.5 }); charMove(c, 'rise'); expect(charAt(c, 0, 3, 1).op).toBe(0); const a = charAt(c, 0, 3, 1.2), b = charAt(c, 2, 3, 2.2); expect(a.op).toBeCloseTo(b.op, 9); a.r.forEach((v, i) => expect(v).toBeCloseTo(b.r[i], 9)); expect(charAt(c, 2, 3, 1.9).op).toBe(0); expect(charAt(c, 2, 3, 5)).toEqual({ p: [0, 0, 0], r: [0, 0, 0], op: 1 });
  });
  it('プリセット：15 種類。値は数で、時刻は順に並び、始まりの動きは元の並びに落ち着く', () => {
    expect(CHAR_MOVES.length).toBe(15);
    CHAR_MOVES.forEach(([id]) => {
      const c = t({ label: 'あいう えお', in: 1, out: 6 }); expect(charMove(c, id)).toBe(true);
      Object.values(c.kf as Record<string, any[]>).forEach((l) => l.forEach((q, i) => { expect(Number.isFinite(q.v)).toBe(true); if (i) expect(q.t).toBeGreaterThan(l[i - 1].t); }));
      if (['wave', 'beat'].includes(id)) return; const e = charAt(c, 4, 5, 3); e.p.concat(e.r).forEach((v) => expect(Math.abs(v % 360)).toBe(0)); expect(e.op).toBe(1);
    });
  });
  it('現れて奥へ消える：最後の文字も、クリップの終わりまでに消える。短いクリップでも壊れない', () => {
    const c = t({ label: 'あいうえお' }); charMove(c, 'inout'); expect(charAt(c, 4, 5, 6).op).toBeCloseTo(0, 6); expect(charAt(c, 0, 5, 4).op).toBe(1);
    const s = t({ label: 'あいうえお', out: 0.5 }); charMove(s, 'inout'); s.kf.chZ.concat().forEach((q: any, i: number, l: any[]) => { if (i) expect(q.t).toBeGreaterThan(l[i - 1].t); });
  });
  it('文字の中心を軸に回る', () => {
    const m = charMat({ p: [0, 0, 0], r: [40, 70, 20] }, [300, -100], A); apply(m, [300, -100, 0]).forEach((v, i) => expect(v).toBeCloseTo([300, -100, 0][i], 6));
    apply(charMat({ p: [10, 20, 30], r: [0, 0, 0] }, [300, -100], A), [0, 0, 0]).forEach((v, i) => expect(v).toBeCloseTo([10, 20, 30][i], 6));
  });
});
describe('通り道の曲線', () => {
  const path = () => cam({ kf: { cx: [{ t: 0, v: 0 }, { t: 1, v: 100, e: 'ease' }, { t: 2, v: 0 }], cy: [{ t: 0, v: 0 }, { t: 2, v: 200 }] } }), K = ['cx', 'cy', 'cz'], ts = [2, 3, 4];
  it('キーフレームの点は動かず、変わり方も残る。3 つの項目に同じ時刻のキーフレームがそろう', () => {
    const c = path(), was = ts.map((T) => K.map((k) => num3(c, k, T))); curvePath(c, K, ts);
    ts.forEach((T, i) => K.forEach((k, j) => expect(num3(c, k, T)).toBeCloseTo(was[i][j], 3))); K.forEach((k) => expect(c.kf[k].length).toBe(3)); expect(c.kf.cx[1].e).toBe('ease'); expect(curved(c, K)).toBe(true);
  });
  it('まっすぐな並びなら、曲線にしても通り道は変わらず、直線に戻せる', () => {
    const c = cam({ kf: { cx: [{ t: 0, v: 0 }, { t: 2, v: 100 }] } }), a = num3(c, 'cx', 2.7); curvePath(c, K, [2, 4]); expect(num3(c, 'cx', 2.7)).toBeCloseTo(a, 3); straightPath(c, K); expect(curved(c, K)).toBe(false); expect(num3(c, 'cx', 2.7)).toBeCloseTo(a, 6);
  });
  it('書き出しの計算（Rust の keyframes.rs）と同じ値', () => {
    expect(interp([{ t: 0, v: 0, o: 0 }, { t: 1, v: 100, i: 50 }], 0.5)).toBeCloseTo(68.75, 9); expect(interp([{ t: 0, v: 0, o: 0 }, { t: 1, v: 100 }], 0.5)).toBeCloseTo(37.5, 9);
  });
});
