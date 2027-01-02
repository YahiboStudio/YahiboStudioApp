/* ================================================================
   テキストアニメーターの計算（DOM には触らない）。文字・単語・行ごとに、「どれだけ効かせるか」（-1〜1 と、少しの行き過ぎ）を求める。
   範囲は % （開始・終了・オフセット）。形・緩急・順番・ゆらぎを掛けたものが量になり、位置や回転などの値に掛ける
   ================================================================ */
export interface AniVals { [k: string]: string | number }

/** 決まった乱数（0〜1）。種と番号が同じなら、いつも同じ */
export function rnd(seed: number, i: number): number { let h = (Math.imul(seed | 0, 374761393) + Math.imul(i | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** 滑らかな乱数（-1〜1） */
export function wob(seed: number, t: number): number { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return (rnd(seed, i) * (1 - u) + rnd(seed, i + 1) * u) * 2 - 1; }

/** i 番目の単位が、何番目に動くか */
export function ranks(n: number, mode: string, seed: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i), mid = (n - 1) / 2;
  if (mode === 'rev') return a.map((i) => n - 1 - i);
  /* 中央から・両端から：同じ距離のものは同時に動く */
  if (mode === 'center' || mode === 'edge') return a.map((i) => { const d = mid ? Math.abs(i - mid) / mid : 0; return (mode === 'center' ? d : 1 - d) * (n - 1); });
  if (mode === 'random') { const o = a.slice().sort((x, y) => rnd(seed, x) - rnd(seed, y) || x - y), r: number[] = []; o.forEach((i, k) => { r[i] = k; }); return r; }
  return a;
}

/* 緩急（-100〜100）：low は効きはじめ、high は効ききるあたり */
function ease(x: number, low: number, high: number): number {
  if (x <= 0 || x >= 1 || !low && !high) return Math.max(0, Math.min(1, x));
  const l = low / 100, h = high / 100, x1 = Math.max(0, l), y1 = Math.max(0, -l), x2 = 1 - Math.max(0, h), y2 = 1 - Math.max(0, -h), B = (a: number, b: number, s: number) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
  let lo = 0, hi = 1; for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (B(x1, x2, m) < x) lo = m; else hi = m; } return B(y1, y2, (lo + hi) / 2);
}
/* 範囲の形：単位の範囲 u0〜u1 に対する 0〜1 */
function shape(f: string, u0: number, u1: number, s: number, e: number, sm: number): number {
  if (f === 'sq') {
    const c = Math.max(0, Math.min(e, u1) - Math.max(s, u0)) / (u1 - u0), w = Math.max(0.0001, sm / 100);
    return Math.max(0, Math.min(1, (c - 0.5) / w + 0.5));
  }
  const L = e - s, c = (u0 + u1) / 2, x = L > 1e-6 ? (c - s) / L : c < s ? -1 : 2;
  if (f === 'up') return Math.max(0, Math.min(1, x)); if (f === 'dn') return 1 - Math.max(0, Math.min(1, x));
  if (x <= 0 || x >= 1) return 0;
  return f === 'tri' ? 1 - Math.abs(2 * x - 1) : f === 'rnd' ? Math.sqrt(1 - (2 * x - 1) * (2 * x - 1)) : 0.5 - 0.5 * Math.cos(2 * Math.PI * x);
}
/* 動き方：元の位置に着くところの付け方（s は 1 → 0 と進む） */
function style(s: number, k: string): number {
  if (k === 'n' || s <= 0 || s >= 1) return s; const p = 1 - s;
  if (k === 'back') { const c = 1.9; return -((c + 1) * Math.pow(p - 1, 3) + c * (p - 1) * (p - 1)); }
  if (k === 'ela') return Math.pow(2, -9 * p) * Math.cos(p * Math.PI * 5.5);
  const n = 7.5625, d = 2.75; let q = p; return 1 - (q < 1 / d ? n * q * q : q < 2 / d ? n * (q -= 1.5 / d) * q + 0.75 : q < 2.5 / d ? n * (q -= 2.25 / d) * q + 0.9375 : n * (q -= 2.625 / d) * q + 0.984375);
}
/** n 個の単位それぞれの量。t はクリップの始まりからの秒 */
export function amounts(n: number, v: AniVals, t: number): number[] {
  if (n < 1) return []; const R = ranks(n, String(v.ztaR), +v.ztaQ), sp = +v.ztaV, o = +v.ztaO + (sp ? ((sp * t) % 1) * 100 : 0), a = +v.ztaS, b = +v.ztaE, s = Math.min(a, b) + o, e = Math.max(a, b) + o, f = String(v.ztaF), W = +v.ztaW / 100;
  return R.map((r, i) => {
    const u0 = r / n * 100, u1 = (r + 1) / n * 100; let x = 0;
    /* くり返し：端から出た分が反対側から入る */
    (sp ? [-200, -100, 0, 100, 200] : [0]).forEach((k) => { x = Math.max(x, shape(f, u0, u1, s + k, e + k, +v.ztaM)); });
    x = style(ease(x, +v.ztaL, +v.ztaH), String(v.ztaI)) * +v.ztaA / 100;
    if (W) { const c = +v.ztaC / 100, sd = +v.ztaQ * 131, q = wob(sd, t * +v.ztaZ) * c + wob(sd + 17 * (i + 1), t * +v.ztaZ + rnd(sd, i) * 9) * (1 - c); x *= 1 - W + W * q; }
    return x;
  });
}

/** 文字ごとに、何番目の単語か（空白は前の単語に入れる）。日本語は、使えるときは辞書で区切る */
export function wordIndex(line: string): number[] {
  const out: number[] = []; let w = -1, seg: { segment: string }[] | null = null;
  try { const I = (Intl as any).Segmenter; if (I) seg = Array.from(new I('ja', { granularity: 'word' }).segment(line)) as { segment: string }[]; } catch { seg = null; }
  /* 句読点・閉じかっこは前の語に付ける */
  (seg || line.split(/(\s+)/).map((x) => ({ segment: x }))).forEach((g) => { if (!g.segment) return; if (w < 0 || !/^[\s、。，．,.!?！？」』）)】・…ー]+$/.test(g.segment)) w++; for (let i = 0; i < g.segment.length; i++) out.push(w); });
  return out;
}

const SETS = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghkmnopqrstuvxyz', '0123456789', 'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわん', 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン', '亜一右宇永王音化回海学間岩気九玉月見古光校左山子四糸車手春書上森水数星青石赤先早足大竹地鳥天東南日年白風北本名明木野立林'];
/** 同じ種類の文字の中から、時刻ごとに決まった 1 文字を選ぶ。記号・空白は変えない */
export function swapChar(ch: string, seed: number, i: number, step: number): string {
  const k = /^[A-Z]$/.test(ch) ? 0 : /^[a-z]$/.test(ch) ? 1 : /^[0-9]$/.test(ch) ? 2 : /^[ぁ-ん]$/.test(ch) ? 3 : /^[ァ-ヶ]$/.test(ch) ? 4 : /^[\u4e00-\u9fff々]$/.test(ch) ? 5 : -1;
  return k < 0 ? ch : SETS[k][Math.floor(rnd(seed * 7919 + i * 101, step) * SETS[k].length)];
}
