// 取材の記録（Scenario Writer の「素材の内容」）から粗編集を作る計算（画面には触らない）
//   企画書 plan の ft_…：素材 { n 名前, sc シーン, o 順 }、fi_…：記録 { f 素材, a 開始, b 終了, w 話している人, t 内容, u 使うか（0 未定・1 使う・2 使わない） }
import { rowSec } from './telopTl';
export interface Tape { k: string; n: string; sc: string }
export interface Pick { k: string; tape: string; a: number; /** 終わり。未入力は null */ b: number | null; w: string; t: string; u: number }
type Plan = Record<string, any>;
const keys = (p: Plan, h: string) => Object.keys(p || {}).filter((k) => k.startsWith(h) && p[k] && typeof p[k] === 'object').sort((a, b) => (p[a].o || 0) - (p[b].o || 0) || (a < b ? -1 : 1));
/** 素材と記録。素材はシーンの順（シーンのないものは後ろ）、記録は時間の順。開始の読めない記録は bad に数える */
export function roughPicks(plan: Plan, scenes: { id: string }[]): { tapes: Tape[]; picks: Pick[]; bad: number } {
  const at = new Map(scenes.map((s, i) => [s.id, i])), ord = (t: Tape) => at.get(t.sc) ?? 1e6; let bad = 0;
  const all = keys(plan, 'ft_').map((k) => ({ k, n: String(plan[k].n || ''), sc: String(plan[k].sc || '') })).map((t, i) => [t, i] as const).sort((a, b) => ord(a[0]) - ord(b[0]) || a[1] - b[1]).map((x) => x[0]);
  const fi = keys(plan, 'fi_'), picks: Pick[] = [];
  for (const t of all) {
    const L: Pick[] = [];
    for (const k of fi) {
      const x = plan[k]; if (x.f !== t.k || +x.u === 2) continue;
      const a = rowSec(x.a), b = rowSec(x.b); if (a === null) { if (+x.u === 1) bad++; continue; }
      L.push({ k, tape: t.k, a, b: b !== null && b > a ? b : null, w: String(x.w || '').trim(), t: String(x.t || '').trim(), u: +x.u || 0 });
    }
    picks.push(...L.sort((x, y) => x.a - y.a));
  }
  return { tapes: all.filter((t) => picks.some((p) => p.tape === t.k)), picks, bad };
}
const norm = (s: string) => String(s || '').normalize('NFKC').toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').replace(/[\s_\-・]/g, '');
/** 素材の名前から、プロジェクトの素材を探す。同じ名前がなければ、一方がもう一方を含むもの（1 つに決まるときだけ） */
export function matchMedia(name: string, media: { id: string; names: string[] }[]): string {
  const n = norm(name); if (!n) return '';
  const eq = media.find((m) => m.names.some((x) => norm(x) === n)); if (eq) return eq.id;
  if (n.length < 3) return '';
  const L = media.filter((m) => m.names.some((x) => { const y = norm(x); return y.length >= 3 && (y.includes(n) || n.includes(y)); }));
  return L.length === 1 ? L[0].id : '';
}
/** 切り出す範囲。終わりが未入力なら、次の記録の始まりまで（長くて 10 秒）。pad は前後の余白 */
export function cutRange(p: Pick, picks: Pick[], dur: number, pad: number): [number, number] | null {
  const nx = picks.filter((x) => x.tape === p.tape && x.a > p.a).map((x) => x.a).sort((x, y) => x - y)[0];
  const b = p.b ?? Math.min(p.a + 10, nx ?? Infinity), s = Math.max(0, p.a - pad), e = Math.min(dur, b + pad);
  return p.a < dur && e - s >= 0.1 ? [s, e] : null;
}
