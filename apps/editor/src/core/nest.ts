// シーケンスのネスト（docs は yahibostudio-internal の nest-plan.md）
//
// - 配置したシーケンスは、ふつうの素材のクリップ（type:'media'）で、m が「seq:シーケンスの id」。保存の形に新しい項目はない
// - 素材の一覧（media）には入れない。mediaOf が、その場で映像の素材と同じ形のものを作って返す
// - 中のシーケンスは、その中身を上に置いたプロジェクト（subOf）として、ふつうの描画・音・書き出しに渡す
import type { Clip, Media, Project, Seq } from './model';
import { MAIN, SEQ_KEYS, eachSeq, seqId, seqList } from './seqs';

export const PRE = 'seq:';
/** 重ねられる段の数（いちばん外を除く） */
export const NEST_MAX = 5;
type Obj = Record<string, unknown>;
export type SeqMedia = Media & { seq: string; url: string; gone?: number; peaks?: number[]; path?: string };

/** 素材の id が指すシーケンスの id（ふつうの素材なら ''） */
export const seqOf = (m: string | null | undefined): string => (typeof m === 'string' && m.startsWith(PRE) ? m.slice(PRE.length) : '');
export const isNest = (c: Clip | null | undefined): boolean => !!c && c.type === 'media' && !!seqOf(c.m);

const end = (c: Clip): number => c.start + Math.max(0, c.out - c.in);
const KEEP = new Map<string, SeqMedia>(), SEEN = new WeakMap<object, { d: number; a: boolean }>();
function measure(clips: Clip[], tracks: { id: string; kind: string }[]): { d: number; a: boolean } {
  const au = new Set(tracks.filter((t) => t.kind === 'a').map((t) => t.id));
  let d = 0, a = false;
  for (const c of clips) { d = Math.max(d, end(c)); if (au.has(c.tr)) a = true; }
  return { d, a };
}
/** シーケンスを、映像の素材と同じ形にしたもの。シーケンスごとに 1 つの入れ物を使い回す（波形・音の置き場所を覚えておくため） */
export function seqMedia(p: Project, id: string): SeqMedia {
  const s = seqList(p).find((x) => x.id === id), k = id;
  let m = KEEP.get(k);
  if (!m) { m = { id: PRE + id, k: '映像', c: '', r: 'own', f: '', url: PRE + id, seq: id, col: ['#5b5470', '#3d3850'] } as unknown as SeqMedia; KEEP.set(k, m); }
  let q: { d: number; a: boolean };
  if (!s) q = { d: 0, a: false };
  else if (seqId(p) === id) q = measure(p.clips, p.tracks);
  else { const o = SEEN.get(s); q = o || measure(s.clips || [], s.tracks || []); if (!o) SEEN.set(s, q); }
  m.n = s ? s.name : '（削除したシーケンス）'; m.d = q.d;
  if (q.a) delete (m as unknown as Obj).noAudio; else (m as unknown as Obj).noAudio = 1;
  if (s) delete m.gone; else m.gone = 1;
  return m;
}
/** 一覧に出すシーケンス（増やしていなければ空） */
export const seqMedias = (p: Project): SeqMedia[] => (p.seqs && p.seqs.length > 1 ? seqList(p).map((s) => seqMedia(p, s.id)) : []);

const uses = (clips: Clip[]): string[] => [...new Set(clips.filter(isNest).map((c) => seqOf(c.m)))];
/** シーケンスごとの、中に置いたシーケンス */
function graph(p: Project): Map<string, string[]> {
  return new Map(eachSeq(p).map((s) => [s.id, uses(s.clips)]));
}
/** id から下の段の数（中に何も置いていなければ 0。輪になっていれば Infinity） */
function depth(g: Map<string, string[]>, id: string, on: string[] = []): number {
  if (on.includes(id)) return Infinity;
  let n = 0;
  for (const k of g.get(id) || []) n = Math.max(n, 1 + depth(g, k, [...on, id]));
  return n;
}
/** into のシーケンスから上の段の数（どこにも置いていなければ 0） */
function above(g: Map<string, string[]>, id: string, on: string[] = []): number {
  if (on.includes(id)) return Infinity;
  let n = 0;
  for (const [k, l] of g) if (l.includes(id)) n = Math.max(n, 1 + above(g, k, [...on, id]));
  return n;
}
/** シーケンス id を、into（なければ開いているシーケンス）に置けない理由。置けるなら '' */
export function nestError(p: Project, id: string, into: string = seqId(p)): string {
  if (!seqList(p).some((s) => s.id === id)) return 'シーケンスが見つかりません';
  if (id === into) return '開いているシーケンスを、その中に配置することはできません';
  const g = graph(p), reach = (a: string, seen: Set<string>): boolean => a === into || (!seen.has(a) && (seen.add(a), (g.get(a) || []).some((k) => reach(k, seen))));
  if (reach(id, new Set())) return 'このシーケンスの中で、開いているシーケンスを使用しているため配置できません';
  if (above(g, into) + 1 + depth(g, id) > NEST_MAX) return 'シーケンスを重ねられるのは ' + NEST_MAX + ' 段までです';
  return '';
}
/** 輪になっているシーケンス（同時編集で同時に置いたときなど）の id */
export function loops(p: Project): string[] {
  const g = graph(p);
  return [...g.keys()].filter((id) => { const seen = new Set<string>(), go = (a: string): boolean => (g.get(a) || []).some((k) => k === id || (!seen.has(k) && (seen.add(k), go(k)))); return go(id); });
}
/** id のシーケンスを置いてあるシーケンスの名前 */
export function usedIn(p: Project, id: string): string[] {
  const n = new Map(seqList(p).map((s) => [s.id, s.name]));
  return eachSeq(p).filter((s) => s.id !== id && uses(s.clips).includes(id)).map((s) => n.get(s.id) || '');
}

/** 中のシーケンス id の中身を上に置いたプロジェクト（元の p は変えない）。なければ null */
export function subOf(p: Project, id: string): Project | null {
  const s = seqList(p).find((x) => x.id === id);
  if (!s || (p.seqs && seqId(p) === id) || !p.seqs || !s.clips) return null;
  const o = { ...p } as unknown as Obj, src = s as unknown as Obj;
  for (const k of SEQ_KEYS) delete o[k];
  for (const k of SEQ_KEYS) if (src[k] != null) o[k] = src[k];
  o.tracks = src.tracks || []; o.clips = src.clips || []; o.seq = id;
  // 外で開いているシーケンスの中身は、上に置いてある（seqs の側にはない）。中からは使えないので、そのままでよい
  return o as unknown as Project;
}
/* クリップの id を指さない項目（文字がたまたま id と同じでも、変えない） */
const TEXT = new Set(['label', 'name', 'type', 'm', 'tr', 'font', 'st', 'tk']);
/** 配置した 1 つ分：クリップの id の頭に外のクリップの id を付ける（同じシーケンスを 2 か所に置いても、再生用の要素が混ざらないように） */
export function instance(p: Project, c: Clip): Project | null {
  const id = seqOf(c.m), s = seqList(p).find((x) => x.id === id) as Seq | undefined;
  const sub = subOf(p, id);
  if (!s || !sub) return null;
  let q = INST.get(s);
  if (!q) INST.set(s, (q = new Map()));
  let clips = q.get(c.id);
  if (!clips) {
    const own = new Set(sub.clips.map((x) => x.id)), to = (v: string) => c.id + '~' + v;
    const walk = (v: unknown, key: string): unknown => {
      if (typeof v === 'string') return !TEXT.has(key) && own.has(v) ? to(v) : v;
      if (Array.isArray(v)) return v.map((x) => walk(x, key));
      if (v && typeof v === 'object') { const o: Obj = {}; for (const k of Object.keys(v)) o[k] = walk((v as Obj)[k], k); return o; }
      return v;
    };
    clips = sub.clips.map((x) => walk(x, '') as Clip);
    q.set(c.id, clips);
  }
  return { ...sub, clips };
}
const INST = new WeakMap<object, Map<string, Clip[]>>();

/** p から使っている、中のシーケンス（深いものから順。書き出しで先に作る順） */
export function nestOrder(p: Project): string[] {
  const g = graph(p), out: string[] = [], on = new Set<string>();
  const go = (id: string) => { for (const k of g.get(id) || []) { if (on.has(k) || out.includes(k)) continue; on.add(k); go(k); on.delete(k); out.push(k); } };
  go(seqId(p));
  return out.filter((k) => k !== seqId(p) && !!subOf(p, k));
}
/** p の開いているシーケンスと、その中で使っているシーケンスの、すべてのクリップ */
export const deepClips = (p: Project): Clip[] => {
  const by = new Map(eachSeq(p).map((s) => [s.id, s.clips]));
  return nestOrder(p).reduce((a, id) => a.concat(by.get(id) || []), p.clips || []);
};

// ---------- まとめる・元に戻す ----------
/** 開いているシーケンスのクリップ ids を、新しいシーケンス id に移し、その場所に 1 組のクリップを置く。
 *  トラックの並び・バス・マスターの設定は、元のシーケンスから写す（マスターとバスは 2 回掛からないように、音量などは入れない） */
export function wrapClips(p: Project, ids: string[], id: string, name: string, mk: (k: string) => string): Clip[] {
  const pick = new Set(ids), L = p.clips.filter((c) => pick.has(c.id));
  if (!L.length) return [];
  const t0 = Math.min(...L.map((c) => c.start)), t1 = Math.max(...L.map(end)), copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  const kinds = new Map(p.tracks.map((t) => [t.id, t.kind])), used = new Set(L.map((c) => c.tr));
  const tracks = p.tracks.filter((t) => used.has(t.id) || t.id === 'V1' || t.id === 'A1').map((t) => {
    const o = { id: t.id, kind: t.kind } as unknown as Obj, s = t as unknown as Obj;
    for (const k of ['h', 'name', 'inst']) if (s[k] != null) o[k] = copy(s[k]);
    return o;
  });
  const clips = L.map((c) => ({ ...copy(c), start: c.start - t0 }));
  if (!p.seqs) { p.seqs = seqList(p); p.seq = MAIN; }
  const at = p.seqs.findIndex((s) => s.id === p.seq);
  p.seqs = [...p.seqs.slice(0, at + 1), { id, name, tracks, clips } as unknown as Seq, ...p.seqs.slice(at + 1)];
  p.clips = p.clips.filter((c) => !pick.has(c.id));
  const order = p.tracks.map((t) => t.id), top = (k: string) => order.filter((x) => kinds.get(x) === k && used.has(x));
  const v = top('v').pop(), a = top('a')[0], link = v && a ? mk('L') : null, made: Clip[] = [];
  const add = (tr: string) => made.push({ id: mk('c'), tr, type: 'media', m: PRE + id, start: t0, in: 0, out: t1 - t0, link } as unknown as Clip);
  if (v) add(v);
  if (a) add(a);
  p.clips.push(...made);
  return made;
}

/* 展開するときに引き継げる項目（位置・大きさ・回転・不透明度）と、見た目に関わらない項目 */
const POSE = ['x', 'y', 'scale', 'rot', 'op'], PLAIN = new Set(['id', 'tr', 'type', 'm', 'start', 'in', 'out', 'link', 'col', 'name', 'vol', 'sa', 'spd', 'coBy', 'clt', ...POSE]);
const stays = (c: Clip, k: string): boolean => !((c as unknown as { kf?: Record<string, unknown[]> }).kf?.[k] || []).length;
const nv = (c: Clip, k: string): number => { const v = (c as unknown as Obj)[k]; return v == null ? (k === 'scale' || k === 'op' ? 100 : 0) : +(v as number) || 0; };
/** 配置したクリップ c の位置・大きさ・回転・不透明度を、中の映像クリップ o に足す（展開するとき）。asp は画面の横÷縦。引き継げなければ false（o は変えない） */
export function takePose(o: Clip, c: Clip, asp: number): boolean {
  if (!POSE.every((k) => stays(c, k))) return false;
  const [x, y, sc, r, op] = POSE.map((k) => nv(c, k)), k = sc / 100;
  if (!x && !y && sc === 100 && !r && op === 100) return true;
  const q = o as unknown as Obj, kf = q.kf as Record<string, { v: number; o?: number; i?: number }[]> | undefined;
  /* 調整レイヤー・トランジション・3D の奥行きは、平面の移動では同じ見た目にならない */
  if ((o.type !== 'media' && o.type !== 'title') || q.d3 || q.md) return !(x || y || r || sc !== 100) && op === 100;
  if (r && !(stays(o, 'x') && stays(o, 'y'))) return false;
  const put = (key: string, f: (v: number) => number, d: (v: number) => number) => {
    const v = Math.round(f(nv(o, key)) * 1e4) / 1e4; q[key] = v;
    if (kf?.[key]) kf[key] = kf[key].map((z) => ({ ...z, v: f(z.v), ...(z.o != null && { o: d(z.o) }), ...(z.i != null && { i: d(z.i) }) }));
  };
  const a = (r * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a), x0 = nv(o, 'x'), y0 = nv(o, 'y');
  put('x', (v) => x + k * (r ? v * co - (y0 / asp) * si : v), (v) => v * k);
  put('y', (v) => y + k * (r ? v * co + x0 * asp * si : v), (v) => v * k);
  if (sc !== 100) put('scale', (v) => v * k, (v) => v * k);
  if (r) put('rot', (v) => v + r, (v) => v);
  if (op !== 100) put('op', (v) => (v * op) / 100, (v) => (v * op) / 100);
  return true;
}
/** 配置したクリップ c に、展開すると引き継げないもの（エフェクト・色・マスクなど）が付いているか */
export const hasExtra = (c: Clip): boolean => Object.entries(c).some(([k, v]) => {
  if (PLAIN.has(k) || v == null || v === 0 || v === '' || v === false) return false;
  if (k === 'kf') return Object.keys(v as object).some((z) => !POSE.includes(z) && ((v as Record<string, unknown[]>)[z] || []).length);
  return Array.isArray(v) ? v.length > 0 : typeof v === 'object' ? Object.keys(v as object).length > 0 : true;
});
