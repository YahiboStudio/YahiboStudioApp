/* 選択範囲の追跡の結果から、キーフレームを置く点を選ぶ（段階 4）。
   追ったフレームすべてではなく、動きが変わるところだけに置く（直線で表せる点を省く。Ramer–Douglas–Peucker） */

/** 点を減らす：[時刻, 値] の列から、直線からのずれが tol を超える点だけを残す（最初と最後は残す） */
export function simplify(L: number[][], tol: number): number[][] {
  if (L.length <= 2) return L.slice();
  const keep = new Array(L.length).fill(false);
  keep[0] = keep[L.length - 1] = true;
  const rec = (a: number, b: number) => {
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const k = (L[i][0] - L[a][0]) / Math.max(1e-9, L[b][0] - L[a][0]);
      const v = L[a][1] + (L[b][1] - L[a][1]) * k, d = Math.abs(L[i][1] - v);
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = true; rec(a, bi); rec(bi, b); }
  };
  rec(0, L.length - 1);
  return L.filter((_, i) => keep[i]);
}

export const SEL_TRACK_KEYS = ['slX', 'slY', 'slW', 'slH', 'slR'];

/** 追った点 [時刻, 位置 X, 位置 Y, 幅, 高さ, 回転] から、値ごとのキーフレーム（動かない値は still に値だけ）を作る。
    tolPos：位置・大きさの許容のずれ（%）、tolRot：回転の許容のずれ（度） */
export function thinTrack(pts: number[][], tolPos: number, tolRot: number) {
  const kf: Record<string, { t: number; v: number }[]> = {}, still: Record<string, number> = {};
  SEL_TRACK_KEYS.forEach((k, i) => {
    const col = pts.map((a) => [a[0], a[i + 1]]);
    if (!col.length) return;
    if (col.every((a) => Math.abs(a[1] - col[0][1]) < 1e-3)) { still[k] = col[0][1]; return; }
    kf[k] = simplify(col, i === 4 ? tolRot : tolPos).map((a) => ({ t: +a[0].toFixed(4), v: +a[1].toFixed(3) }));
  });
  return { kf, still };
}
