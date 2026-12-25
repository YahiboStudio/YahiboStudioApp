// Shigoro（音楽制作アプリ。YahiboStudio_Shigoro）との連携の計算。画面と受け渡しは ui/shigoroLink.ts
// - Shigoro が送る WAV には、曲のデータ（JSON）が「shgr」というチャンクで入っている（Shigoro の src/core/wav.ts）
// - 送った曲の印（曲の link）を、素材の shg に残す。同じ印の曲が届いたら、素材を入れ替える
// - 映像を渡す形（pic）は、Shigoro の src/core/pic.ts と同じ。形を変えるときは両方をそろえる
import type { Clip, Media, Project, Track } from './model';
import { meterOf } from './midi';
import { hasSpeed, mediaAtT } from './speed';

/** WAV に入っている曲のデータ。なければ null。音は読まずに飛ばす */
export async function songInWav(f: Blob): Promise<string | null> {
  const at = async (o: number, n: number) => new DataView(await f.slice(o, o + n).arrayBuffer());
  const id = (d: DataView, o: number) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
  if (f.size < 12) return null;
  const h = await at(0, 12);
  if (id(h, 0) !== 'RIFF' || id(h, 8) !== 'WAVE') return null;
  for (let o = 12, i = 0; o + 8 <= f.size && i < 200; i++) {
    const c = await at(o, 8), n = c.getUint32(4, true);
    if (id(c, 0) === 'shgr') return o + 8 + n <= f.size ? f.slice(o + 8, o + 8 + n).text() : null;
    o += 8 + n + (n & 1);
  }
  return null;
}
/** 曲のデータから、素材に残す印 */
export function linkOf(text: string | null): string {
  try { const o = JSON.parse(text || ''); return o && o.app === 'shigoro' && typeof o.link === 'string' ? o.link : ''; } catch { return ''; }
}

const r5 = (x: number) => Math.round(x * 1e5) / 1e5;
/** 入れ替えた曲に、クリップを付け替える。位置とカットは保つ。
 *  - 元の曲の終わりまで使っていて、曲が長くなったとき：次のクリップの手前まで伸ばす
 *  - 曲が短くなって足りないとき：曲の終わりまでに縮める
 *  返すのは、付け替えた数と、長さが変わった数 */
export function swapSong(clips: Clip[], from: Pick<Media, 'id' | 'd'>, to: Pick<Media, 'id' | 'd'>): { n: number; len: number } {
  let n = 0, len = 0;
  for (const c of clips) {
    if (c.m !== from.id) continue;
    n++; c.m = to.id;
    if (hasSpeed(c)) continue;
    const was = c.out, L = c.out - c.in;
    if (to.d > from.d + 0.01 && c.out >= from.d - 0.02) {
      const next = clips.reduce((m, x) => (x !== c && x.tr === c.tr && x.start >= c.start + L - 1e-3 ? Math.min(m, x.start) : m), Infinity);
      c.out = r5(Math.max(c.out, Math.min(to.d, c.in + next - c.start)));
    } else if (c.out > to.d) {
      if (c.in > to.d - 0.05) c.in = r5(Math.max(0, to.d - L));
      c.out = r5(to.d);
    }
    if (Math.abs(c.out - was) > 1e-4) len++;
  }
  return { n, len };
}

export interface Cut { m: string; k: 'v' | 'a' | 'i'; s: number; e: number; t: [number, number][]; g: number }
export interface Pic { name: string; d: number; at: number; cuts: Cut[]; marks: { t: number; name: string }[]; files?: Record<string, string> }
const lin = (db: number) => (db <= -60 ? 0 : Math.pow(10, db / 20));
/** 素材の秒の進み方：速さを変えていなければ 1 点、変えていれば 0.5 秒ごとの折れ線 */
function times(c: Clip, e: number): [number, number][] {
  if (!hasSpeed(c)) return [[c.start, r5(c.in)]];
  const n = Math.min(400, Math.max(1, Math.ceil((e - c.start) / 0.5))), o: [number, number][] = [];
  for (let i = 0; i <= n; i++) { const t = c.start + ((e - c.start) * i) / n; o.push([r5(t), r5(mediaAtT(c, t))]); }
  return o;
}
/** タイムラインの映像と音を、Shigoro で見る形にする。skip の印の曲（これから直す曲）は入れない。テロップ・色・動きは渡さない */
export function picOf(p: Project, at: number, skip = '', path?: (m: Media) => string): Pic | null {
  const by = new Map(p.media.map((m) => [m.id, m])), solo = p.tracks.some((t) => t.kind === 'a' && t.solo), cuts: Cut[] = [], files: Record<string, string> = {};
  const add = (t: Track, a: boolean) => p.clips.forEach((c) => {
    if (c.tr !== t.id || c.type !== 'media' || !c.m || c.nt) return;
    const m = by.get(c.m), e = c.start + c.out - c.in;
    if (!m || !m.file || m.missing || !(e > c.start) || (a ? m.k === '画像' || (skip && m.shg === skip) || c.rev : m.k !== '映像' && m.k !== '画像')) return;
    if (m.glb || m.mot) return;
    if (path) { const f = path(m); if (!f) return; files[m.id] = f; }
    cuts.push({ m: m.id, k: a ? 'a' : m.k === '画像' ? 'i' : 'v', s: r5(c.start), e: r5(e), t: times(c, e), g: a ? Math.round(lin((c.vol || 0) + (t.vol || 0)) * 1000) / 1000 : 0 });
  });
  p.tracks.filter((t) => t.kind === 'v' && !t.hide).forEach((t) => add(t, false));
  if (!cuts.length) return null;
  p.tracks.filter((t) => t.kind === 'a' && !t.mute && (!solo || t.solo)).forEach((t) => add(t, true));
  const d = Math.max(...cuts.map((c) => c.e));
  return { name: (p as { name?: string }).name || '無題のプロジェクト', d, at: r5(Math.min(Math.max(0, at), d)), cuts, marks: (p.marks || []).map((m) => ({ t: m.t, name: m.name || '' })), ...(path ? { files } : {}) };
}

/** MIDI トラックの写しを、Shigoro の曲（JSON）にする。MIDI がなければ null。
 *  Shigoro の時間は拍（4 分音符 = 1）。曲の頭は、タイムラインの頭 */
export function songOfMidi(p: Project): string | null {
  const mt = meterOf(p), q = mt.bpm / 60, solo = p.tracks.some((t) => t.kind === 'a' && t.solo);
  const tracks = p.tracks.filter((t) => t.kind === 'a' && p.clips.some((c) => c.tr === t.id && c.nt)).map((t, i) => ({
    id: 't' + i, name: t.name || t.id, color: i % 7, inst: { ...(t.inst || { k: 'piano' }) }, vol: Math.max(-60, Math.min(6, t.vol || 0)), pan: Math.max(-1, Math.min(1, (t.pan || 0) / 100)),
    mute: !!t.mute, solo: solo && !!t.solo, fx: [],
    clips: p.clips.filter((c) => c.tr === t.id && c.nt).sort((a, b) => a.start - b.start).map((c, j) => ({
      id: 'c' + i + '-' + j, at: r5(c.start * q), len: r5((c.out - c.in) * q), off: r5(c.in * q),
      notes: (c.nt || []).map((n) => ({ p: n.p, t: r5(n.t * q), d: r5(Math.max(0.01, n.d * q)), v: n.v })),
    })),
  }));
  return tracks.length ? JSON.stringify({ app: 'shigoro', v: 1, name: (p as { name?: string }).name || '無題の曲', bpm: mt.bpm, sig: [mt.n, mt.d], key: { root: 0, minor: false }, sections: [], tracks, master: { vol: 0, fx: [] }, loop: { on: false, a: 0, b: 16 } }) : null;
}
