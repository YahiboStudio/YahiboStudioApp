// デスクトップ版：クラウドから開いた（に保存した）プロジェクトの、PC の作業用のフォルダーと、元のファイルの対応（localStorage に入れる）。
// ブラウザ版の一覧（webLib.ts）の src・sv・sd と同じ意味。Yahibo Studio のホームも、この表を読む

export const DESK_SRC_KEY = 'matsuko.deskSrc';
/** src：'gd:<ID>'・'od:<ID>'・'tm:<チーム>/<ID>'。sv：写しのもとの版の印。sd：クラウドに保存していない変更があるか */
export interface DeskSrc { src: string; sv?: string; sd?: boolean }
export type DeskMap = Record<string, DeskSrc>;

export function parseDesk(s: string | null): DeskMap {
  let o: unknown = null;
  try { o = s ? JSON.parse(s) : null; } catch { o = null; }
  const out: DeskMap = {};
  if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o as Record<string, DeskSrc>)) if (v && typeof v.src === 'string' && /^(od|gd|tm):./.test(v.src)) out[k] = { src: v.src, ...(typeof v.sv === 'string' ? { sv: v.sv } : {}), ...(typeof v.sd === 'boolean' ? { sd: v.sd } : {}) };
  return out;
}
/** そのフォルダーの元を記す。同じ元のほかのフォルダーの記録は除く（フォルダーは残る） */
export function deskPut(M: DeskMap, dir: string, src: string, sv?: string): DeskMap {
  const o: DeskMap = {};
  for (const k of Object.keys(M)) if (k !== dir && M[k].src !== src) o[k] = M[k];
  o[dir] = { src, ...(sv != null ? { sv } : {}), sd: false };
  return o;
}
export function deskSd(M: DeskMap, dir: string, sd: boolean, sv?: string): DeskMap {
  return M[dir] ? { ...M, [dir]: { ...M[dir], sd, ...(sv != null ? { sv } : {}) } } : M;
}
export function deskDel(M: DeskMap, dir: string): DeskMap { const o = { ...M }; delete o[dir]; return o; }
export function deskDirOf(M: DeskMap, src: string): string { return Object.keys(M).find((k) => M[k].src === src) || ''; }

/** 一覧の 1 件。src：クラウドの元、local：この PC・このブラウザの写し */
export interface PItem { src?: string; at: number; local?: boolean; team?: boolean; cur?: boolean; by?: string; where: string; th?: string }
/** 同じクラウドのファイルを 1 件にまとめる（写しを優先して残し、新しい日時・編集中の人・保存場所はクラウドのものを使う） */
export function mergeSame<T extends PItem>(L: T[]): T[] {
  const by: Record<string, T> = {}, out: T[] = [];
  for (const x of [...L.filter((v) => v.local), ...L.filter((v) => !v.local)]) {
    const p = x.src ? by[x.src] : undefined;
    if (!p) { const c = { ...x }; if (x.src) by[x.src] = c; out.push(c); continue; }
    p.at = Math.max(p.at, x.at); p.cur = p.cur || x.cur; p.by = p.by || x.by; p.th = p.th || x.th;
    if (x.team || !p.team) { p.where = x.where; p.team = p.team || x.team; }
  }
  return out;
}
