// 台本の「テロップ」の行を、タイムラインに並べる計算（画面には触らない）
export interface TelopRow { id: string; time?: string; type?: string; body?: string; video?: string; deleted?: boolean; sceneId?: string }
export interface Telop { id: string; text: string; a: number; b: number }

/** 台本の時間（1:23、1:02:03、1’25”、1分5秒、12）を秒にする。読めなければ null */
export function rowSec(v: unknown): number | null {
  const s = String(v ?? '').replace(/[０-９：．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[’'′]/g, ':').replace(/[”"″]/g, '').trim();
  const m = /(\d+):(\d{1,2})(?::(\d{1,2}))?/.exec(s);
  if (m) return m[3] ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  const g = (r: RegExp) => { const q = r.exec(s); return q ? +q[1] : 0; };
  if (/[\d.]\s*(時間|分|秒)/.test(s)) return g(/([\d.]+)\s*時間/) * 3600 + g(/([\d.]+)\s*分/) * 60 + g(/([\d.]+)\s*秒/);
  return /^\d+$/.test(s) ? +s : null;
}
/** 表示する文字。内容がなければ映像の欄。全体を囲むかぎかっこは取る */
export const telopText = (r: TelopRow): string => { const t = String(r.body || r.video || '').trim(); return /^「[^「」]*」$/.test(t) ? t.slice(1, -1) : t; };
/** 読める長さ：1 秒に 4 文字、2 秒以上 8 秒以下 */
export const telopLen = (t: string): number => Math.min(8, Math.max(2, Array.from(t.replace(/\s/g, '')).length / 4));

/** 並べる位置。rows は台本のすべての行（順番どおり）、want は並べる行。
 *  時間のある行はその時間、ない行は前のテロップのすぐあと。次のテロップと重なるときは、次の始まりまで短くする。
 *  from：この時間（台本の中の秒）を 0 とする */
export function telopTimes(rows: TelopRow[], want: (r: TelopRow) => boolean, from: number, fps: number): Telop[] {
  const out: Telop[] = []; let t = from;
  for (const r of rows) {
    if (r.deleted) continue;
    const s = rowSec(r.time); if (s !== null) t = Math.max(from, s);
    if (r.type !== 'テロップ' || !want(r)) continue;
    const x = telopText(r); if (!x) continue;
    out.push({ id: r.id, text: x, a: t - from, b: t - from + telopLen(x) }); t += telopLen(x);
  }
  out.sort((p, q) => p.a - q.a);
  const f = (v: number) => Math.round(v * fps) / fps;
  for (let i = 0; i < out.length; i++) {
    const n = out[i + 1]; if (n && n.a > out[i].a && out[i].b > n.a) out[i].b = n.a;
    out[i].a = f(out[i].a); out[i].b = Math.max(out[i].a + 1 / fps, f(out[i].b));
  }
  return out;
}
/** 同じ時間に重なるテロップを、別のトラックに分ける。トラックごとの配列を返す */
export function telopLanes(L: Telop[]): Telop[][] {
  const o: Telop[][] = [];
  for (const x of L) { const l = o.find((q) => q[q.length - 1].b <= x.a + 1e-6); if (l) l.push(x); else o.push([x]); }
  return o;
}
