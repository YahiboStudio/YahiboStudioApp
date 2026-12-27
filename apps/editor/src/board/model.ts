// ボードの部品：置くもののデータと計算（画面には触らない）
import { bounds, pencilWidth, penWidth, smooth } from '../draw/stroke';

/** 置いたもの 1 つ。変えるときは書き換えず、新しいものに入れ替える。k が知らない種類のもの（新しい版のデータ）は、描かずに残す
 *  - note：付箋（t 文、c 色の名前） / text：文字（t 文、c 色、s 大きさ）
 *  - ink：手描きの線（t pen か pencil、p は左上からの点、w0・h0 は描いたときの大きさ、g は鉛筆のざらつきのずれ）
 *  - shape：図形（t line・arrow・rect・oval、f は線の始まりの角：1 右、2 下） */
export interface Item { k: string; x: number; y: number; w: number; h: number; z: number; t: string; c?: string; s?: number; o?: number; p?: number[]; w0?: number; h0?: number; g?: number[]; f?: number }
export type Items = Record<string, Item>;
export interface Board { v: 1; items: Items }
export type Box = [number, number, number, number];
export const MAXN = 3000, MAXB = 30;
export const NOTE: Record<string, [string, string]> = { y: ['黄', '#f7e9a8'], b: ['青', '#cfe0f0'], g: ['緑', '#d3e6d2'], w: ['白', '#ffffff'] };

const num = (v: any) => Number.isFinite(v) && Math.abs(v) < 1e7;
/** ファイルから来たデータを確かめる。使えないものだけを取り除く。ボードでなければ null */
export function okBoard(d: any): Board | null {
  if (!d || d.v !== 1 || !d.items || typeof d.items !== 'object' || Array.isArray(d.items)) return null;
  const items: Items = {};
  for (const [id, i] of Object.entries<any>(d.items).slice(0, MAXN * 2)) {
    if (!/^[a-z0-9]{4,40}$/.test(id) || !i || typeof i.k !== 'string' || ![i.x, i.y, i.w, i.h, i.z].every(num) || i.w < 0 || i.h < 0) continue;
    if ((i.k === 'note' || i.k === 'text') && typeof i.t !== 'string') continue;
    if (i.k === 'ink' && !(Array.isArray(i.p) && i.p.length && i.p.length % 4 === 0 && i.p.every(num) && i.w0 > 0 && i.h0 > 0 && /^(pen|pencil)$/.test(i.t))) continue;
    if (i.k === 'shape' && !/^(line|arrow|rect|oval)$/.test(i.t)) continue;
    if (/^(text|ink|shape)$/.test(i.k) && !(i.s > 0 && i.s < 5000 && typeof i.c === 'string' && i.o >= 0 && i.o <= 1)) continue;
    items[id] = i;
  }
  return { v: 1, items };
}
export const isLine = (i: Item) => i.k === 'shape' && (i.t === 'line' || i.t === 'arrow');
/** 線・矢印の両端 */
export const ends = (i: Item): [number, number, number, number] => { const r = (i.f || 0) & 1, d = (i.f || 0) & 2; return [r ? i.x + i.w : i.x, d ? i.y + i.h : i.y, r ? i.x : i.x + i.w, d ? i.y : i.y + i.h]; };
/** 2 点から図形を作る */
export const shape = (t: string, a: number, b: number, c: number, d: number, st: { c: string; s: number; o: number }): Omit<Item, 'z'> => ({ k: 'shape', t, x: Math.min(a, c), y: Math.min(b, d), w: Math.abs(c - a), h: Math.abs(d - b), c: st.c, s: st.s, o: st.o, ...((t === 'line' || t === 'arrow') && (a > c || b > d) ? { f: (a > c ? 1 : 0) | (b > d ? 2 : 0) } : {}) });
/** 図形を描く部品（ink.ts の paint）に渡す形。位置は左上から */
export function shapeP(i: Item): number[] {
  const q = (x: number, y: number) => [x * 10, y * 10, 0, 0];
  if (isLine(i)) { const [a, b, c, d] = ends(i); return [...q(a - i.x, b - i.y), ...q(c - i.x, d - i.y)]; }
  return [...q(0, 0), ...q(i.w, 0), ...q(i.w, i.h), ...q(0, i.h)];
}
/** 描いた線（ボード全体の位置の点）を、置くものにする */
export function ink(k: { t: string; p: number[]; c: string; s: number; o: number }): Omit<Item, 'z'> | null {
  const w = k.t === 'pencil' ? (z: number[]) => pencilWidth(k.s, z[2], z[3]) : (z: number[]) => penWidth(k.s, z[2]), q = smooth(k.p); if (!q.length) return null;
  const B = bounds(q, w), x = Math.floor(B[0]), y = Math.floor(B[1]), W = Math.ceil(B[2]) - x, H = Math.ceil(B[3]) - y;
  return { k: 'ink', t: k.t, x, y, w: W, h: H, w0: W, h0: H, c: k.c, s: k.s, o: k.o, p: k.p.map((v, i) => (i % 4 === 0 ? v - x * 10 : i % 4 === 1 ? v - y * 10 : v)), ...(k.t === 'pencil' ? { g: [((x % 96) + 96) % 96, ((y % 96) + 96) % 96] } : {}) };
}
/** 描くときにはみ出す分も入れた範囲 */
export const area = (i: Item): Box => { const m = i.k === 'shape' ? (i.t === 'arrow' ? Math.max(14, i.s! * 3.6) : 0) + i.s! / 2 + 1 : 1; return [i.x - m, i.y - m, i.x + i.w + m, i.y + i.h + m]; };
export const meet = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
export const join = (L: Box[]): Box => L.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity] as Box);
export const boxOf = (L: Item[]): Box => join(L.map((i) => [i.x, i.y, i.x + i.w, i.y + i.h]));
const seg = (x: number, y: number, a: number, b: number, c: number, d: number) => { const u = c - a, v = d - b, l = u * u + v * v, t = l ? Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / l)) : 0; return Math.hypot(x - a - u * t, y - b - v * t); };
/** (x, y) から r 以内に、見えている部分があるか */
export function hit(i: Item, x: number, y: number, r: number): boolean {
  if (x < i.x - r - (i.s || 0) || y < i.y - r - (i.s || 0) || x > i.x + i.w + r + (i.s || 0) || y > i.y + i.h + r + (i.s || 0)) return false;
  if (i.k === 'note' || i.k === 'text') return x >= i.x && y >= i.y && x <= i.x + i.w && y <= i.y + i.h;
  if (i.k === 'ink') {
    const a = i.w / i.w0!, b = i.h / i.h0!, p = i.p!, n = p.length, m = r + i.s! * Math.min(a, b) / 2; let u = i.x + p[0] / 10 * a, v = i.y + p[1] / 10 * b; if (n === 4) return Math.hypot(x - u, y - v) <= m;
    for (let j = 4; j < n; j += 4) { const c = i.x + p[j] / 10 * a, d = i.y + p[j + 1] / 10 * b; if (seg(x, y, u, v, c, d) <= m) return true; u = c; v = d; } return false;
  }
  if (i.k !== 'shape') return false;
  const m = r + i.s! / 2; if (isLine(i)) return seg(x, y, ...ends(i)) <= m;
  if (i.t === 'rect') { const [a, b, c, d] = [i.x, i.y, i.x + i.w, i.y + i.h]; return Math.min(seg(x, y, a, b, c, b), seg(x, y, c, b, c, d), seg(x, y, c, d, a, d), seg(x, y, a, d, a, b)) <= m; }
  const rx = i.w / 2, ry = i.h / 2, cx = i.x + rx, cy = i.y + ry; let u = cx + rx, v = cy; for (let j = 1; j <= 32; j++) { const t = j / 32 * 6.2832, c = cx + Math.cos(t) * rx, d = cy + Math.sin(t) * ry; if (seg(x, y, u, v, c, d) <= m) return true; u = c; v = d; } return false;
}
/** 囲んだ線の中に、真ん中が入っているもの */
export const inside = (P: number[][], x: number, y: number) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > y !== P[j][1] > y && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
/** 範囲 A を B に合わせて、位置と大きさを変える。線と文字は、縦横の比を保つ（sx と sy が同じ）ときだけ使う */
export function fitTo(i: Item, A: Box, B: Box): Item {
  const sx = (B[2] - B[0]) / Math.max(0.01, A[2] - A[0]), sy = (B[3] - B[1]) / Math.max(0.01, A[3] - A[1]), r = (v: number) => Math.round(v * 100) / 100;
  return { ...i, x: r(B[0] + (i.x - A[0]) * sx), y: r(B[1] + (i.y - A[1]) * sy), w: r(i.w * sx), h: r(i.h * sy), ...(i.k === 'text' ? { s: r(i.s! * sx) } : {}) };
}
/** 文を幅に合わせて折り返す。width は文の幅を測る関数（2 つ目は、1 行目＝題かどうか） */
export function wrap(t: string, w: number, width: (s: string, head: boolean) => number): { t: string; b: boolean }[] {
  const out: { t: string; b: boolean }[] = [];
  t.split('\n').forEach((line, n) => {
    const b = n === 0, W = (line.match(/[!-~]+|\s|[^!-~\s]/gu) || []); let cur = '';
    for (const x of W) {
      if (width(cur + x, b) <= w || !cur) { if (width(cur + x, b) <= w || x.length === 1) { cur += x; continue; } }
      else if (/^[、。，．）」』】！？ー]$/.test(x)) { cur += x; continue; } // 行の頭に来ない文字は、少しはみ出しても前の行に入れる
      if (cur && !/^\s$/.test(x)) { out.push({ t: cur, b }); cur = ''; }
      if (/^\s$/.test(x)) { out.push({ t: cur, b }); cur = ''; continue; }
      if (width(x, b) <= w) { cur = x; continue; }
      for (const c of x) { if (cur && width(cur + c, b) > w) { out.push({ t: cur, b }); cur = ''; } cur += c; } // 幅より長い英単語・URL
    }
    out.push({ t: cur, b });
  });
  return out;
}
/** 変更の記録：[ID, 前, 後]。ないものは null。前後を入れ替えると元に戻る */
export type Patch = [string, Item | null, Item | null][];
export const apply = (items: Items, P: Patch, back = false) => { for (const [id, a, b] of P) { const v = back ? a : b; if (v) items[id] = v; else delete items[id]; } };
