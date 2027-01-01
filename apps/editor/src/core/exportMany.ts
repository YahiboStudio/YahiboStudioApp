/** 複数のプリセットの書き出し・試し書き出しの計算 */
const TRY = 10;
/** 試し書き出しの範囲：再生位置から 10 秒。書き出す範囲の外へは出ない（終わりに近ければ前へずらす） */
export function trialRange(from: number, to: number, at: number): [number, number] {
  const len = Math.min(TRY, to - from), a = Math.max(from, Math.min(at, to - len));
  return [a, a + len];
}
/** 試した長さの大きさから、全体の大きさの目安 */
export function wholeSize(size: number, sec: number, all: number): number { return sec > 0 ? (size * all) / sec : 0; }
/** 「もとの名前_プリセット.拡張子」。同じ名前があれば番号を付ける（大文字・小文字は区別しない） */
export function manyName(base: string, file: string, have: string[]): string {
  const m = /^(.*?)(\.[a-z0-9]+)$/i.exec(file) || ['', file, ''], used = new Set(have.map((s) => s.toLowerCase()));
  for (let i = 1; ; i++) { const n = `${base}_${m[1]}${i > 1 ? ' ' + i : ''}${m[2]}`; if (!used.has(n.toLowerCase())) return n; }
}
