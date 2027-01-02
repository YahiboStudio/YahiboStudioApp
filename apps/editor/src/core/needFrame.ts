/** 「プレビューと同じ描き方で書き出す」かどうかの決まり（エフェクトページの強化 FX0）。

    デスクトップ版の書き出しは、ふつうのクリップとエフェクトを FFmpeg のフィルターに置き換える（速い）。
    置き換えの作りがない機能（複数のマスク・テキストアニメーターなど）は、ここに登録する。
    登録した機能のクリップが映っている間だけ、画面全体をプレビューと同じ drawFrame で描き、できた映像を書き出しに渡す
    （ui/bakeFrame.ts）。ブラウザ版の書き出しは、もともとプレビューと同じ描き方なので、何もしなくてよい */
export type NeedFn = (c: Record<string, unknown>) => boolean;
const NEED: { id: string; fn: NeedFn }[] = [];
/** 機能を登録する。id が同じものは入れ替える */
export function needFrame(id: string, fn: NeedFn): void {
  const i = NEED.findIndex((q) => q.id === id);
  if (i < 0) NEED.push({ id, fn }); else NEED[i] = { id, fn };
}
export function dropNeed(id: string): void { const i = NEED.findIndex((q) => q.id === id); if (i >= 0) NEED.splice(i, 1); }
/** このクリップが映っている間は、フレームを描いて書き出すか */
export function needsFrame(c: Record<string, unknown> | null | undefined): boolean { return !!c && NEED.some((q) => q.fn(c)); }

/** コマごとの「描くかどうか」を、続いている区間 [a, b) にまとめる。すき間が gap コマ以下なら、つなげて 1 つにする（中間ファイルを増やさない） */
export function spans(from: number, on: boolean[], gap = 0): [number, number][] {
  const out: [number, number][] = [];
  on.forEach((v, i) => {
    if (!v) return;
    const f = from + i, l = out[out.length - 1];
    if (l && f - l[1] <= gap) l[1] = f + 1; else out.push([f, f + 1]);
  });
  return out;
}
/** 素材を取り出す大きさ：画面に出る大きさ（拡大しているときは、その分だけ大きく）と、素材の大きさの小さいほう。偶数にそろえ、長い辺は 3840 まで */
export function feedSize(sw: number, sh: number, W: number, H: number, zoom: number): [number, number] {
  const fit = Math.min(W / sw, H / sh) * Math.max(1, zoom), k = Math.min(1, fit, 3840 / Math.max(sw, sh)), ev = (v: number) => Math.max(16, Math.round(v / 2) * 2);
  return [ev(sw * k), ev(sh * k)];
}
