// ボードの部品：置くもののデータと計算（画面には触らない）
import { bounds, pencilWidth, penWidth, smooth } from '../draw/stroke';

/** 置いたもの 1 つ。変えるときは書き換えず、新しいものに入れ替える。k が知らない種類のもの（新しい版のデータ）は、描かずに残す
 *  - note：付箋（t 文、c 色の名前） / text：文字（t 文、c 色、s 大きさ）
 *  - ink：手描きの線（t pen か pencil、p は左上からの点、w0・h0 は描いたときの大きさ、g は鉛筆のざらつきのずれ）
 *  - shape：図形（t line・arrow・rect・oval、f は線の始まりの角：1 右、2 下）
 *  - img：画像（f は画像の名前。中身は store.ts の別の場所） / frame：枠（t 名前） / link：つなぐ線（a から b へ。位置は両端から決まる）
 *  - q：カードの順番（小さいものから）。ないものは順番に入っていない */
export interface Item { q?: number; a?: string; b?: string; k: string; x: number; y: number; w: number; h: number; z: number; t?: any; c?: string; s?: number; o?: number; p?: number[]; w0?: number; h0?: number; g?: number[]; f?: any }
export type Items = Record<string, Item>;
export interface Board { v: 1; items: Items; to?: Record<string, Made> }
export type Box = [number, number, number, number];
export const MAXN = 3000, MAXB = 30;
export const NOTE: Record<string, [string, string]> = { y: ['黄', '#f7e9a8'], b: ['青', '#cfe0f0'], g: ['緑', '#d3e6d2'], w: ['白', '#ffffff'] };

/** 画像の名前 */
export const IMG = /^g[a-z0-9]{8,40}\.(jpg|png|webp)$/;
const num = (v: any) => Number.isFinite(v) && Math.abs(v) < 1e7;
/** ファイルから来たデータを確かめる。使えないものだけを取り除く。ボードでなければ null */
/** カードから変換したものの ID：s 構成のシーン / r 台本の行 / c 絵コンテのコマ。元に戻す操作には入れない（台本の側に残るため） */
export interface Made { s?: string; r?: string; c?: string }
export function okBoard(d: any): Board | null {
  if (!d || d.v !== 1 || !d.items || typeof d.items !== 'object' || Array.isArray(d.items)) return null;
  const items: Items = {};
  for (const [id, i] of Object.entries<any>(d.items).slice(0, MAXN * 2)) {
    if (!/^[a-z0-9]{4,40}$/.test(id) || !i || typeof i.k !== 'string' || ![i.x, i.y, i.w, i.h, i.z].every(num) || i.w < 0 || i.h < 0) continue;
    if (i.q !== undefined && !num(i.q)) continue;
    if (i.k === 'img' && !IMG.test(i.f)) continue;
    if (i.k === 'link' && !(typeof i.a === 'string' && typeof i.b === 'string' && i.a !== i.b)) continue;
    if ((i.k === 'note' || i.k === 'text' || i.k === 'frame') && typeof i.t !== 'string') continue;
    if (i.k === 'ink' && !(Array.isArray(i.p) && i.p.length && i.p.length % 4 === 0 && i.p.every(num) && i.w0 > 0 && i.h0 > 0 && /^(pen|pencil)$/.test(i.t))) continue;
    if (i.k === 'shape' && !/^(line|arrow|rect|oval)$/.test(i.t)) continue;
    if (/^(text|ink|shape)$/.test(i.k) && !(i.s > 0 && i.s < 5000 && typeof i.c === 'string' && i.o >= 0 && i.o <= 1)) continue;
    items[id] = i;
  }
  for (const [id, i] of Object.entries(items)) if (i.k === 'link' && !(items[i.a!] && items[i.b!])) delete items[id]; // 相手のない線
  const to: Record<string, Made> = {}; if (d.to && typeof d.to === 'object') for (const id of Object.keys(items)) { const m = d.to[id], o: Made = {}; if (m && typeof m === 'object') for (const k of ['s', 'r', 'c'] as const) if (typeof m[k] === 'string' && m[k].length < 80) o[k] = m[k]; if (Object.keys(o).length) to[id] = o; }
  return Object.keys(to).length ? { v: 1, items, to } : { v: 1, items };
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
/** 枠の名前の高さと、おおよその幅 */
export const LAB = 28;
const labelW = (i: Item) => Math.max(60, [...String(i.t)].length * 16 + 8);
/** 描くときにはみ出す分も入れた範囲 */
export const area = (i: Item): Box => { if (i.k === 'frame') return [i.x - 2, i.y - LAB, Math.max(i.x + i.w + 2, i.x + labelW(i)), i.y + i.h + 2]; const m = i.k === 'shape' ? (i.t === 'arrow' ? Math.max(14, i.s! * 3.6) : 0) + i.s! / 2 + 1 : 1; return [i.x - m, i.y - m, i.x + i.w + m, i.y + i.h + m]; };
export const meet = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
export const join = (L: Box[]): Box => L.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity] as Box);
export const boxOf = (L: Item[]): Box => join(L.map((i) => [i.x, i.y, i.x + i.w, i.y + i.h]));
const seg = (x: number, y: number, a: number, b: number, c: number, d: number) => { const u = c - a, v = d - b, l = u * u + v * v, t = l ? Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / l)) : 0; return Math.hypot(x - a - u * t, y - b - v * t); };
/** (x, y) から r 以内に、見えている部分があるか */
export function hit(i: Item, x: number, y: number, r: number): boolean {
  if (i.k === 'frame') { const [a, b, c, d] = [i.x, i.y, i.x + i.w, i.y + i.h]; return (x >= a && x <= a + labelW(i) && y >= b - LAB && y <= b) || Math.min(seg(x, y, a, b, c, b), seg(x, y, c, b, c, d), seg(x, y, c, d, a, d), seg(x, y, a, d, a, b)) <= r; }
  if (x < i.x - r - (i.s || 0) || y < i.y - r - (i.s || 0) || x > i.x + i.w + r + (i.s || 0) || y > i.y + i.h + r + (i.s || 0)) return false;
  if (i.k === 'note' || i.k === 'text' || i.k === 'img') return x >= i.x && y >= i.y && x <= i.x + i.w && y <= i.y + i.h;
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
/* ---------- つなぐ線・枠・順番 ---------- */
/** 線をつなげるもの */
export const canLink = (i?: Item | null) => !!i && (/^(note|text|img|frame)$/.test(i.k) || (i.k === 'shape' && !isLine(i)));
/** つなぐ線の形：3 次の曲線の 4 点。2 つの間が広い向きの辺どうしを結ぶ */
export function curveOf(a: Item, b: Item): number[] {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2, gx = Math.abs(bx - ax) - (a.w + b.w) / 2, gy = Math.abs(by - ay) - (a.h + b.h) / 2;
  if (gx >= gy) { const d = bx >= ax ? 1 : -1, x = ax + d * a.w / 2, u = bx - d * b.w / 2, m = (x + u) / 2; return [x, ay, m, ay, m, by, u, by]; }
  const d = by >= ay ? 1 : -1, y = ay + d * a.h / 2, v = by - d * b.h / 2, m = (y + v) / 2; return [ax, y, ax, m, bx, m, bx, v];
}
export function hitCurve(c: number[], x: number, y: number, r: number): boolean {
  let u = c[0], v = c[1]; for (let j = 1; j <= 24; j++) { const t = j / 24, k = 1 - t, f = (n: number) => k * k * k * c[n] + 3 * k * k * t * c[n + 2] + 3 * k * t * t * c[n + 4] + t * t * t * c[n + 6], p = f(0), q = f(1); if (seg(x, y, u, v, p, q) <= r) return true; u = p; v = q; } return false;
}
/** 枠の中に全部入っているもの（枠と一緒に動く） */
export const within = (items: Items, f: Item, id: string) => Object.keys(items).filter((k) => { const i = items[k]; return k !== id && i.k !== 'link' && i.x >= f.x && i.y >= f.y && i.x + i.w <= f.x + f.w && i.y + i.h <= f.y + f.h; });
/** カードを見せるときに一緒に出すもの：枠なら中身、ほかは真ん中がカードの上にある線や図形 */
export const group = (items: Items, id: string) => { const c = items[id]; return c.k === 'frame' ? [id, ...within(items, c, id)] : [id, ...Object.keys(items).filter((k) => { const i = items[k], x = i.x + i.w / 2, y = i.y + i.h / 2; return k !== id && i.z > c.z && /^(ink|shape|text)$/.test(i.k) && x >= c.x && y >= c.y && x <= c.x + c.w && y <= c.y + c.h; })]; };
/** 順番に入っているカード */
export const seqOf = (items: Items) => Object.keys(items).filter((k) => items[k].q !== undefined).sort((a, b) => items[a].q! - items[b].q! || (a < b ? -1 : 1));
/** つながりの順。線の始まりのカード（上・左のものから）から先へたどる */
export function chain(items: Items): string[] {
  const next: Record<string, string[]> = {}, into = new Set<string>(), all = new Set<string>(), pos = (a: string, b: string) => items[a].y - items[b].y || items[a].x - items[b].x;
  for (const i of Object.values(items)) if (i.k === 'link' && items[i.a!] && items[i.b!]) { (next[i.a!] ||= []).push(i.b!); into.add(i.b!); all.add(i.a!); all.add(i.b!); }
  const out: string[] = [], done = new Set<string>(), L = [...all].sort(pos);
  const go = (s: string) => { const st = [s]; while (st.length) { const id = st.pop()!; if (done.has(id)) continue; done.add(id); out.push(id); st.push(...(next[id] || []).slice().sort(pos).reverse()); } };
  L.filter((k) => !into.has(k)).forEach(go); L.forEach(go); return out;
}
/** 写しを作る：新しい ID を付け、つなぐ線の両端も付け替える。片方しかない線は入れない */
export function clone(items: Items, ids: string[], id: () => string, dx: number, dy: number, z: number): Items {
  const S = ids.filter((k) => items[k] && items[k].k !== 'link').sort((a, b) => items[a].z - items[b].z), map: Record<string, string> = {}, out: Items = {};
  for (const k of S) { const { q, ...i } = items[k]; out[map[k] = id()] = { ...i, x: i.x + dx, y: i.y + dy, z: z++ }; }
  for (const i of Object.values(items)) if (i.k === 'link' && map[i.a!] && map[i.b!]) out[id()] = { ...i, a: map[i.a!], b: map[i.b!] };
  return out;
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

/** 記録した変更を、今の中身に当てる形にする。あいだに同じものをほかのメンバーが変えていたら、自分が変えた欄だけを戻す（やり直す） */
export function rebased(items: Items, P: Patch, back = false): Patch {
  const out: Patch = [];
  for (const [id, x, y] of P) {
    const a: any = back ? y : x, b: any = back ? x : y, c: any = items[id] || null; let v: any;
    if (c === a) v = b; else if (!b) v = null; else if (!a) v = c || b; else if (!c) continue;
    else { v = { ...c }; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) { if (b[k] === undefined) delete v[k]; else v[k] = b[k]; } }
    if (v !== c) out.push([id, c, v]);
  }
  return out;
}

/* ---------- 変換 ---------- */
/** カードの文を、題（1 行目）と残りに分ける。枠は名前が題。カードの上に置いた文字は、上から順に続ける */
export function words(items: Items, id: string): { t: string; x: string } {
  const L = group(items, id).map((k) => items[k]).filter((i) => i.k === 'note' || i.k === 'text' || i.k === 'frame'), [me, ...re] = items[id].t !== undefined ? L : [null, ...L];
  re.sort((a, b) => a!.y - b!.y || a!.x - b!.x); const all = [me, ...re].filter(Boolean).map((i) => String(i!.t).trim()).filter(Boolean).join('\n').split('\n'); return { t: all[0].trim(), x: all.slice(1).join('\n').trim() };
}
/** 選んだものから、変換するカードを決める。中のカードも選んでいる枠と、ほかのカードの上に置いた文字・図形は除く（二重に変換しない） */
export function units(items: Items, ids: string[]): string[] {
  const L = ids.filter((k) => canLink(items[k])), C = L.filter((k) => items[k].k !== 'frame' || !within(items, items[k], k).some((x) => L.includes(x))), on = new Set(C.filter((k) => /^(note|img|frame)$/.test(items[k].k)).flatMap((k) => group(items, k).slice(1))); return C.filter((k) => !on.has(k));
}
/** 変換する順：順番に入っているカード、残りは上・左から */
export const inOrder = (items: Items, ids: string[]) => ids.slice().sort((a, b) => { const p = items[a], q = items[b]; return (p.q ?? 1e9) - (q.q ?? 1e9) || p.y - q.y || p.x - q.x; });
