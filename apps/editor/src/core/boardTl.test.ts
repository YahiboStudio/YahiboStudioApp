import { expect, test } from 'vitest';
import { boardCam, boardTimes, picVer } from './boardTl';
test('時間：切れ目がそろい、端数がたまらない', () => {
  const T = boardTimes([{ id: 'a', sec: 1.3 }, { id: 'b' }, { id: 'c', sec: '0.7' }], 2, 30);
  expect(T[0][0]).toBe(2); expect(T[1][0]).toBe(T[0][1]); expect(T[2][0]).toBe(T[1][1]); expect(T[2][1]).toBeCloseTo(7, 5);
});
test('カメラ：枠が画面いっぱいになる', () => {
  const z = boardCam([0, 0, 1000, 200, 200, 600], 3, 1920, 1080, 1920, 1080);
  expect([z.x, z.y, z.scale]).toEqual([0, 0, 100]); expect(z.kf!.scale[1]).toEqual({ t: 3, v: 166.667 }); expect(z.kf!.x).toBeUndefined();
  const p = boardCam([0, 150, 700, 300, 150, 700], 2, 1920, 1080, 1920, 1080);
  // 絵の左端（-50%×拡大率）＋位置 ＝ 画面の左端
  expect(p.x! - 50 * p.scale! / 100).toBeCloseTo(-50, 1); expect(p.kf!.x[1].v + 50 * p.scale! / 100).toBeCloseTo(50, 1); expect(p.kf!.scale).toBeUndefined();
});
test('カメラ：縦長の絵・固定・なし', () => {
  expect(boardCam([0, 0, 500, 0, 0, 500], 3, 720, 1280, 1920, 1080)).toEqual({ scale: 200, x: 15.82, y: 50 });
  expect(boardCam(null, 3, 16, 9, 16, 9)).toEqual({}); expect(picVer({ id: 'a', name: 'x' })).toBe('n:x'); expect(picVer({ id: 'a', name: 'x', dw: 'd1' })).toBe('d1');
});
