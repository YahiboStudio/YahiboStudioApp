// 絵コンテのコマをタイムラインに並べる計算（画面には触らない）
import { camOf, secOf } from '../draw/flow';

export interface BoardCard { id: string; sec?: unknown; cam?: unknown; dw?: string; name?: string }
/** 絵の版。描き直す・画像を差し替えると変わる */
export const picVer = (c: BoardCard): string => c.dw || 'n:' + (c.name || '');
/** 始まりと長さ。コマの切れ目を、タイムラインのフレームにそろえる（端数はたまらない） */
export function boardTimes(L: BoardCard[], t0: number, fps: number): [number, number][] {
  const q = (t: number) => Math.round(t * fps) / fps; let t = t0;
  return L.map((c) => { const a = q(t); t += secOf(c.sec); return [a, q(t)] as [number, number]; });
}
/** カメラワークの枠（用紙を 1000 とした割合）を、クリップの位置・拡大率にする。iw・ih は絵、W・H は画面の大きさ。
 *  位置は拡大率の一次式になるので、同じ変わり方のキーフレーム 2 つで、枠のとおりに動く */
export function boardCam(cam: unknown, len: number, iw: number, ih: number, W: number, H: number): { x?: number; y?: number; scale?: number; kf?: Record<string, { t: number; v: number; e?: 'ease' }[]> } {
  const c = camOf(cam); if (!c) return {};
  const s = Math.min(W / iw, H / ih), r = (v: number) => Math.round(v * 1000) / 1000 || 0;
  const at = (x: number, y: number, w: number) => { const k = 1000 / w; return { scale: r(k * 100), x: r((0.5 - (x + w / 2) / 1000) * iw * s * k / W * 100), y: r((0.5 - (y + w / 2) / 1000) * ih * s * k / H * 100) }; };
  const a = at(c[0], c[1], c[2]), b = at(c[3], c[4], c[5]);
  if (a.x === b.x && a.y === b.y && a.scale === b.scale) return a;
  const kf: Record<string, { t: number; v: number; e?: 'ease' }[]> = {};
  for (const k of ['x', 'y', 'scale'] as const) if (a[k] !== b[k]) kf[k] = [{ t: 0, v: a[k], e: 'ease' }, { t: len, v: b[k] }];
  return { ...a, kf };
}
