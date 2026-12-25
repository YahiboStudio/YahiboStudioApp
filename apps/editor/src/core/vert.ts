/* 縦書き：1 行の文字を、縦に並べる単位に分ける（DOM には触らない）。
   - up：そのまま立てて置く、rot：右へ 90 度回す（かっこ・のばす音・3 文字以上の英数字）、tcy：2 文字までの英数字を横に並べて 1 文字分に収める
   - dx・dy：文字の大きさに対するずれ（句読点は右上、小さいかなは少し右上） */
export interface VUnit { t: string; k: 'up' | 'rot' | 'tcy'; dx: number; dy: number; flip?: boolean }
const ROT = /[「」『』（）〔〕［］｛｝〈〉《》【】〖〗｟｠ー〜～…‥―–—－＝：；｜＜＞]/;
const PUNCT = /[、。，．]/;
const SMALL = /[ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ]/;
const HALF = /[!-~]/;
/** 文字を置くときのずれ（文字の大きさに対する割合） */
export function vertOff(ch: string): [number, number] {
  return PUNCT.test(ch) ? [0.6, -0.6] : SMALL.test(ch) ? [0.1, -0.1] : [0, 0];
}
/** tcy を false にすると、半角の 2 文字も 1 文字ずつ立てる（1 文字ずつ扱うとき） */
export function vertUnits(s: string, tcy = true): VUnit[] {
  const cs = Array.from(s), o: VUnit[] = [];
  for (let i = 0; i < cs.length; i++) {
    const ch = cs[i];
    if (HALF.test(ch)) {
      let j = i; while (j < cs.length && HALF.test(cs[j])) j++;
      const run = cs.slice(i, j), short = run.length <= 2 && run.every((q) => /[0-9A-Za-z!?%]/.test(q));
      if (short && tcy && run.length === 2) o.push({ t: run.join(''), k: 'tcy', dx: 0, dy: 0 });
      else run.forEach((q) => o.push({ t: q, k: short ? 'up' : 'rot', dx: 0, dy: 0 }));
      i = j - 1; continue;
    }
    const [dx, dy] = vertOff(ch), rot = ROT.test(ch);
    o.push({ t: ch, k: rot ? 'rot' : 'up', dx, dy, ...(ch === 'ー' ? { flip: true } : {}) });
  }
  return o;
}
