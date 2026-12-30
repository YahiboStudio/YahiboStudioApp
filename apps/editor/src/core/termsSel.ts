// 規約の写しの「必要な部分」（docs/terms-copy-plan.md の T1）。
// 全文は変えずに、残す行の範囲（[[始め, 終わり], …]。0 から、終わりを含む）だけを持つ。null は全文。
export type Sel = [number, number][] | null;

export const toLines = (t: string): string[] => String(t || '').split('\n');
/** 行ごとの印 → 範囲。全部・なしは null */
export function toSel(on: boolean[]): Sel {
  const o: [number, number][] = [];
  on.forEach((v, i) => { if (!v) return; const l = o[o.length - 1]; if (l && l[1] === i - 1) l[1] = i; else o.push([i, i]); });
  return !o.length || (o.length === 1 && o[0][0] === 0 && o[0][1] === on.length - 1) ? null : o;
}
export function toFlags(sel: Sel | undefined, n: number): boolean[] {
  const f = Array<boolean>(n).fill(!sel || !sel.length);
  (sel || []).forEach(([a, b]) => { for (let i = Math.max(0, a); i <= b && i < n; i++) f[i] = true; });
  return f;
}
/** 残す行だけの文 */
export function pickText(t: string, sel: Sel | undefined): string {
  if (!sel || !sel.length) return t;
  const f = toFlags(sel, toLines(t).length);
  return toLines(t).filter((_, i) => f[i]).join('\n');
}

const NUM = /^(第\s*[0-9０-９一二三四五六七八九十百]+\s*[条章項]|[0-9０-９]{1,2}\s*[.．、)）:：]|[（(][0-9０-９]{1,2}[)）]|[①-⑳■●◆▼▶【]|article\s+\d|section\s+\d)/i;
const KEY = /(規約|ライセンス|利用条件|ご利用|著作権|禁止事項|免責|クレジット|license|terms|licen[cs]ing|usage)/i;
const FOOT = /^(©|\(c\)|copyright\b|all rights reserved)/i;
/** 文らしい行か（メニュー・ボタンの名前ではないか） */
const isBody = (l: string) => !FOOT.test(l) && (l.length >= 32 || /[。．！？.!?]$/.test(l) || (l.includes('。')) || (NUM.test(l) && l.length > 4));
/** 見出しらしい行か */
export function isHead(L: string[], i: number): boolean {
  const l = L[i] || '';
  if (/^(第\s*[0-9０-９一二三四五六七八九十百]+\s*[条章]|[■●◆▼【])/.test(l)) return l.length <= 60;
  return l.length <= 40 && !/[。、]/.test(l) && !isBody(l) && isBody(L[i + 1] || '') || (NUM.test(l) && l.length <= 24 && !/。/.test(l));
}
/** 見出し i がまとめる範囲の終わり（次の見出しの前の行） */
export function sectionEnd(L: string[], i: number): number {
  let j = i + 1;
  while (j < L.length && !isHead(L, j)) j++;
  /* 最後の見出しは、フッターの短い行を入れない */
  if (j === L.length) { let k = j - 1; while (k > i && !isBody(L[k])) k--; if (k > i) return k; }
  return j - 1;
}
/** はじめの選び方：メニュー・フッターらしい行を選ばない。見分けられないときは全部 */
export function guess(L: string[]): boolean[] {
  const all = Array<boolean>(L.length).fill(true), body = L.map(isBody);
  let a = body.indexOf(true), b = body.lastIndexOf(true);
  if (a < 0) return all;
  // 本文のすぐ前の見出し（3 行まで）。「規約」などの言葉のある行があれば、そこから
  const from = Math.max(0, a - 3); let k = -1;
  for (let i = from; i < a; i++) if (KEY.test(L[i])) { k = i; break; }
  a = k >= 0 ? k : Math.max(0, a - (a > 0 && isHead(L, a - 1) ? 1 : 0));
  const on = L.map((l, i) => i >= a && i <= b && !FOOT.test(l));
  // 途中のメニュー：短い行が 8 行以上続くところ（直後が本文なら、最後の 1 行は見出しとして残す）
  for (let i = a; i <= b; i++) {
    if (body[i]) continue;
    let j = i; while (j <= b && !body[j]) j++;
    if (j - i >= 8 && L.slice(i, j).every((l) => l.length <= 16)) for (let q = i; q < j - 1; q++) on[q] = false;
    i = j;
  }
  return on;
}
/** 前の写しで選んだ部分を、新しい文に引き継ぐ。前にない行は、すぐ前の行に合わせる */
export function carry(prev: string, sel: Sel | undefined, now: string): boolean[] | null {
  if (!sel || !sel.length) return null;
  const P = toLines(prev), f = toFlags(sel, P.length), m = new Map<string, boolean>();
  P.forEach((l, i) => m.set(l, !!m.get(l) || f[i]));
  const L = toLines(now), known = L.map((l) => m.get(l));
  const first = known.findIndex((v) => v !== undefined);
  if (first < 0 || !known.some((v) => v)) return null;
  let cur = !!known[first];
  return known.map((v) => (v === undefined ? cur : (cur = v)));
}
/** ページで選んだ文字に当たる行 */
export function fromPicked(L: string[], s: string): boolean[] | null {
  const W = toLines(s).map((l) => l.replace(/[\s\u3000]+/g, ' ').trim()).filter(Boolean);
  if (!W.length) return null;
  const set = new Set(W), a = W[0], z = W[W.length - 1];
  const st = L.findIndex((l) => l === a || (a.length > 3 && l.endsWith(a)));
  let en = -1;
  if (st >= 0) for (let i = st; i < L.length && i < st + W.length * 2 + 4; i++) if (L[i] === z || (z.length > 3 && L[i].startsWith(z)) || (W.length === 1 && L[i].includes(z))) { en = i; if (i - st + 1 >= W.length) break; }
  if (st >= 0 && en >= st) return L.map((_, i) => i >= st && i <= en);
  const o = L.map((l) => set.has(l) || (W.length === 1 && l.includes(a)));
  return o.some(Boolean) ? o : null;
}
