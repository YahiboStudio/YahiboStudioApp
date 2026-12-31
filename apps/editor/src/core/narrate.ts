// ナレーションを台本の行ごとに録るための計算（画面には触らない）
import { rowSec, type TelopRow } from './telopTl';
export interface NarRow { id: string; text: string; type: string; scene: string; /** 台本の時間（秒）。未入力は null */ at: number | null; /** 使える秒数。hard は、次の行の時間から決まったもの */ len: number; hard: boolean }
/** 声に出す文字。Scenario Writer の「読み時間」と同じ数え方（（）と［］のト書き、空白を除く） */
export const spoken = (t: string): string => String(t || '').replace(/（[^）]*）|\([^)]*\)|［[^］]*］|\[[^\]]*\]/g, '').replace(/\s/g, '');
export const readLen = (t: string, cpm = 300): number => Math.max(1, (Array.from(spoken(t)).length / cpm) * 60);
/** 録る行。rows は台本のすべての行（順番どおり） */
export function narRows(rows: TelopRow[], want: (r: TelopRow) => boolean, cpm = 300): NarRow[] {
  const L = rows.filter((r) => !r.deleted), T = L.map((r) => rowSec(r.time)), out: NarRow[] = [];
  L.forEach((r, i) => {
    const text = String(r.body || '').trim(); if (!text || !want(r)) return;
    const at = T[i], nx = at === null ? undefined : T.slice(i + 1).find((x) => x !== null && x > at), est = readLen(text, cpm);
    out.push({ id: r.id, text, type: r.type || '', scene: r.sceneId || '', at, len: nx != null && at !== null ? nx - at : est, hard: nx != null });
  });
  return out;
}
/** 置く位置：台本の時間。なければ、前の行の声の終わりから少しあけて */
export function narAt(L: NarRow[], i: number, endOf: (id: string) => number | null, gap = 0.5): number {
  if (L[i].at !== null) return L[i].at as number;
  for (let k = i - 1; k >= 0; k--) { const e = endOf(L[k].id); if (e !== null) return e + gap; if (L[k].at !== null) return (L[k].at as number) + L[k].len; }
  return 0;
}
