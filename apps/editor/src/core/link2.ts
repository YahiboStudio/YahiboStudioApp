import { reref } from './expr';
// 2D の親子：親の位置・拡大率・回転に付いていく。
//   c.pa  … 親のクリップの id
//   c.pam … 親に付けたときの位置の差 [x, y, 大きさの倍率, 回転（度）]。付けた瞬間の見た目を変えないためのもの
// 座標は画面の高さを 100 とした単位（横は x% × 縦横比）。位置・大きさ・回転だけなので、合成してもゆがまない
export type Sim = [number, number, number, number];
export const ID: Sim = [0, 0, 1, 0];
/** a のあとに b を掛けた形（点 p は a(b(p))） */
export function mulS(a: Sim, b: Sim): Sim { const p = applyS(a, b[0], b[1]); return [p[0], p[1], a[2] * b[2], a[3] + b[3]]; }
export function applyS(a: Sim, x: number, y: number): [number, number] { const r = (a[3] * Math.PI) / 180, c = Math.cos(r) * a[2], s = Math.sin(r) * a[2]; return [a[0] + x * c - y * s, a[1] + x * s + y * c]; }
/** 逆。大きさが 0 のときは null */
export function invS(a: Sim): Sim | null { if (!(Math.abs(a[2]) > 1e-6)) return null; const p = applyS([0, 0, 1 / a[2], -a[3]], -a[0], -a[1]); return [p[0], p[1], 1 / a[2], -a[3]]; }
/** 画面での動き（dx, dy：高さ 100 の単位）を、親に付いた中での動きに直す */
export function vecS(a: Sim, dx: number, dy: number): [number, number] { const q = invS([0, 0, a[2], a[3]]); return q ? applyS(q, dx, dy) : [dx, dy]; }
export const isSim = (v: unknown): v is Sim => Array.isArray(v) && v.length === 4 && v.every((q) => typeof q === 'number' && isFinite(q));
/** id が、自分自身か自分の子・孫か（親にできない） */
export function loops2(id: string, self: string, get: (id: string) => any): boolean { for (let c = get(id), n = 0; c; c = c.pa ? get(c.pa) : null) if (c.id === self || ++n > 32) return true; return false; }
/** 貼り付け・複製したクリップ：いっしょに写した親・参照先を、写したほうに付け替える。re：前の id → 新しい id */
export function relink(list: any[], re: Record<string, string>): void {
  list.forEach((c) => {
    ['pa', 'par'].forEach((k) => { if (typeof c[k] === 'string' && re[c[k]]) c[k] = re[c[k]]; });
    if (c.xpr) { c.xpr = { ...c.xpr }; Object.keys(c.xpr).forEach((k) => { c.xpr[k] = reref(c.xpr[k], re); }); c.xsd = seedOf(c.id); }
  });
}
/** 文字から決まる乱数の種（0〜999） */
export function seedOf(s: string): number { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 999983; return h % 1000; }
