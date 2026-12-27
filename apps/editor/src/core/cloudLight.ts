/** クラウドに置く「軽い版」（低い解像度の動画）。元の素材の隣（「Yahibo Media/.projects」）に、決まった名前で置く。
 *  名前から元の素材が分かるので、プロジェクトのファイルの形は変えない（前の版のアプリでもそのまま開ける） */
export const LIGHT_MIN = 30 * 1048576; // これより小さい動画には作らない
export const lightName = (mid: string, size: number): string => 'lt_' + mid + '_' + size + '.mp4';

export interface CmRef { pv: string; id: string; n?: string; size: number }
/** 手元にあるのが軽い版のときの印（m.clt）。元の素材の場所と大きさ */
export type LightRef = CmRef;
interface LightMedia { id: string; k?: string; size?: number; cm?: CmRef | null; clt?: LightRef | null }

/** 軽い版を使える動画：クラウドに元があり、小さくない */
export const lightable = (m: LightMedia): boolean => m.k === '映像' && !!m.cm && !!m.cm.id && (m.cm.size || 0) >= LIGHT_MIN;
/** 手元のファイル（大きさ size）が軽い版なら、元の素材の場所。元のファイルなら null。
 *  印と実際のファイルがずれること（元に戻す・履歴など）があるので、大きさで確かめる。
 *  印がなくても、クラウドの元と大きさが違い、素材の記録は元の大きさのままなら、軽い版とみなす（元の代わりに送らないため） */
export function lightOf(m: LightMedia, size: number): LightRef | null {
  if (m.clt && m.clt.id) return size === m.clt.size ? null : m.clt;
  const c = m.cm;
  return m.k === '映像' && c && c.id && c.size > 0 && c.size !== size && m.size === c.size ? c : null;
}
/** 作る意味があるか（元の 7 割より小さくなったときだけ送る） */
export const worth = (light: number, orig: number): boolean => light > 0 && light < orig * 0.7;
