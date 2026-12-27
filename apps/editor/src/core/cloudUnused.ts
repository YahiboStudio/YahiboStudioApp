/** クラウドの「Yahibo Media/.projects」に置いたプロジェクトの素材のうち、どのプロジェクトからも使っていないものを探す。
 *  名前は「素材の ID_大きさ_名前」（onedrive.ts の cmKey）。軽い版は「lt_素材の ID_大きさ.mp4」（cloudLight.ts）。
 *  迷ったら「使用中」とみなす：クラウドのファイルの ID が一致するものに加えて、同じ素材の ID を持つプロジェクトがあるものも残す */
export interface CloudCopy { id: string; name: string; size: number; mt: number }
interface RefMedia { id?: unknown; cm?: { id?: unknown } | null; tmf?: { id?: unknown } | null }

const DAY = 86400000;
export interface Refs { files: Set<string>; media: Set<string> }
export const newRefs = (): Refs => ({ files: new Set(), media: new Set() });

/** 1 つのプロジェクトが使っている素材を足す */
export function addRefs(r: Refs, project: unknown): void {
  const L = project && typeof project === 'object' ? (project as { media?: unknown }).media : null;
  if (!Array.isArray(L)) throw new Error('プロジェクトを読めません');
  L.forEach((m: RefMedia | null) => {
    if (!m) return;
    if (typeof m.id === 'string') r.media.add(m.id);
    [m.cm, m.tmf].forEach((x) => { if (x && typeof x.id === 'string') r.files.add(x.id); });
  });
}
/** 名前から、素材の ID・元の名前・軽い版か。決まった形でなければ null（このアプリが置いたものか分からないので触らない） */
export function parseCopy(name: string): { mid: string; file: string; light: boolean } | null {
  const l = /^lt_(.+)_(\d+)\.[a-z0-9]+$/i.exec(name);
  if (l) return { mid: l[1], file: '', light: true };
  const m = /^(.+?)_(\d+)_(.+)$/.exec(name);
  return m ? { mid: m[1], file: m[3], light: false } : null;
}
/** 使っていないもの（大きい順）。1 日以内に置いたものは、ほかの端末が保存している途中かもしれないので除く */
export function unusedCopies(files: CloudCopy[], r: Refs, now: number): (CloudCopy & { file: string; light: boolean })[] {
  return files.flatMap((f) => {
    const p = parseCopy(f.name);
    if (!p || !f.id || !f.mt || now - f.mt < DAY || r.files.has(f.id)) return [];
    /* ID に「_」が入っていても取り違えないよう、前からの一致で見る */
    const rest = p.light ? f.name.slice(3) : f.name;
    for (const id of r.media) if (rest.startsWith(id + '_')) return [];
    return [{ ...f, file: p.file, light: p.light }];
  }).sort((a, b) => b.size - a.size);
}
