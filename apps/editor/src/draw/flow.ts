// 絵コンテを描く部品：コマの流れ（秒数・カメラワーク・続けて再生）の計算（画面には触らない）
/** カメラワーク：開始の枠と終了の枠。[x, y, 幅, x, y, 幅] を、用紙を 1000 とした割合で持つ（縦横の比率は用紙と同じ） */
export type Cam = [number, number, number, number, number, number];
export const SEC = 3;
export const RATIO: [string, number, number][] = [['16:9', 1280, 720], ['9:16', 720, 1280], ['4:3', 1280, 960], ['1:1', 1080, 1080]];
export const CAMS: [string, string, Cam][] = [
  ['in', 'ズームイン', [0, 0, 1000, 200, 200, 600]], ['out', 'ズームアウト', [200, 200, 600, 0, 0, 1000]],
  ['left', '左へパン', [300, 150, 700, 0, 150, 700]], ['right', '右へパン', [0, 150, 700, 300, 150, 700]], ['up', '上へパン', [150, 300, 700, 150, 0, 700]], ['down', '下へパン', [150, 0, 700, 150, 300, 700]],
];
/** 秒数。決めていない・おかしい値は 3 秒 */
export const secOf = (v: unknown) => { const n = Number(v); return v !== null && v !== '' && v !== undefined && Number.isFinite(n) && n > 0 ? Math.min(600, Math.max(0.1, Math.round(n * 10) / 10)) : SEC; };
/** 枠を用紙の中に収める */
export function hold(f: number[]): [number, number, number] { const w = Math.min(1000, Math.max(80, Math.round(f[2]))), k = (v: number) => Math.min(1000 - w, Math.max(0, Math.round(v))); return [k(f[0]), k(f[1]), w]; }
export function camOf(v: any): Cam | null { return Array.isArray(v) && v.length === 6 && v.every(Number.isFinite) ? [...hold(v.slice(0, 3)), ...hold(v.slice(3))] as Cam : null; }
/** 名前：見本と同じでなくても、動きの向きから付ける */
export function camName(v: any): string {
  const c = camOf(v); if (!c) return ''; const dw = c[5] - c[2], dx = c[3] + c[5] / 2 - c[0] - c[2] / 2, dy = c[4] + c[5] / 2 - c[1] - c[2] / 2;
  if (Math.abs(dw) < 15 && Math.hypot(dx, dy) < 15) return '固定'; if (Math.abs(dw) >= Math.hypot(dx, dy) * 0.6) return dw < 0 ? 'ズームイン' : 'ズームアウト';
  return Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? '左へパン' : '右へパン') : dy < 0 ? '上へパン' : '下へパン';
}
/** t（0〜1）のときの枠。動き出しと止まりはゆっくり。大きさは割合で変え、ズームの速さをそろえる */
export function camAt(v: any, t: number): [number, number, number] {
  const c = camOf(v); if (!c) return [0, 0, 1000]; t = Math.min(1, Math.max(0, t)); const k = t * t * (3 - 2 * t), w = c[2] * Math.pow(c[5] / c[2], k), same = Math.abs(c[5] - c[2]) < 1, r = same ? k : (w - c[2]) / (c[5] - c[2]);
  return [c[0] + (c[3] - c[0]) * r, c[1] + (c[4] - c[1]) * r, w];
}
/** 時間（秒）→ 何番目のコマの、何秒目か */
export function spot(L: number[], t: number): [number, number] { let i = 0; t = Math.max(0, t); while (i < L.length - 1 && t >= L[i] - 1e-6) t -= L[i++]; return [i, Math.min(t, L[i] ?? 0)]; }
export const sum = (L: number[]) => L.reduce((a, b) => a + b, 0);
export const clock = (s: number) => { const n = Math.round(s * 10), m = Math.floor(n / 600), r = (n % 600) / 10; return m + ':' + (r < 10 ? '0' : '') + (Number.isInteger(r) ? r : r.toFixed(1)); };
