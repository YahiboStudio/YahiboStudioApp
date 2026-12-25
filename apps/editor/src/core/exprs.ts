// 表情の見本と、保存した表情（計算だけ）。画面は ui/exprUi.ts
//   見本は「役目」と強さ（%）で持ち、モデルにある表情の名前へ当てはめる。保存した表情は、名前と強さをそのまま持つ
import { exWeights, isMix, mixOf } from './modelEdit';
import { exKey } from './vrm3';
import { KF_EPS, kfList, setKf, srcTime, valueAt } from './keyframes';

/** 役目ごとの名前の候補（先にあるものを使う）。VRM の決まった名前と、MMD でよく使われる名前 */
export const ROLES: Record<string, string[]> = {
  happy: ['happy', '笑い', 'にっこり', '笑顔', 'スマイル', 'joy', 'smile'], grin: ['にこり', 'にこり2', '口角上げ', 'にやり', 'にやり２', 'にやり2'], angry: ['angry', '怒り', '怒', '怒り眉', '怒り目'], frown: ['∧', 'むっ', 'への字', '口角下げ', 'ん'],
  sad: ['sad', '困る', '困り', '困った', '悲しい', '悲しむ', '悲しみ', 'sorrow'], surprised: ['surprised', 'びっくり', '驚き', 'びっくり目', 'Surprised'], relaxed: ['relaxed', 'なごみ', '穏やか', 'fun'],
  wink: ['blinkLeft', 'ウィンク', 'ウインク', 'ウィンク２', 'ウィンク2', 'blink_l'], close: ['blink', 'まばたき', '瞬き', 'Blink'], stare: ['じと目', 'ジト目', 'じと'], a: ['aa', 'あ', 'ア', '口あ'], o: ['oh', 'お', 'オ', '口お'],
};
export const EXPRS: { k: string; n: string; r: [string, number][] }[] = [
  { k: 'none', n: '表情なし', r: [] }, { k: 'smile', n: '笑顔', r: [['happy', 100], ['grin', 60]] }, { k: 'laugh', n: '大笑い', r: [['happy', 100], ['a', 70], ['grin', 60]] }, { k: 'soft', n: '穏やか', r: [['relaxed', 100], ['grin', 40]] },
  { k: 'angry', n: '怒り', r: [['angry', 100], ['frown', 60]] }, { k: 'sad', n: '悲しみ', r: [['sad', 100], ['frown', 50]] }, { k: 'surprise', n: '驚き', r: [['surprised', 100], ['o', 50]] }, { k: 'wink', n: 'ウィンク', r: [['wink', 100], ['grin', 60]] },
  { k: 'close', n: '目を閉じる', r: [['close', 100]] }, { k: 'stare', n: 'じと目', r: [['stare', 100], ['frown', 40]] },
];
const norm = (s: string) => s.normalize('NFKC').toLowerCase();
/** 役目に当たる、モデルの表情の名前。なければ '' */
export function roleName(role: string, ex: string[]): string { for (const q of ROLES[role] || []) { const f = ex.find((n) => norm(n) === norm(q)); if (f) return f; } return ''; }
/** 見本を、モデルの表情の値にする。いちばん大事な表情（最初の役目）がないモデルでは null */
export function exprFor(k: string, ex: string[]): Record<string, number> | null {
  const p = EXPRS.find((x) => x.k === k); if (!p) return null; const o: Record<string, number> = {};
  for (let i = 0; i < p.r.length; i++) { const n = roleName(p.r[i][0], ex); if (!n) { if (!i) return null; continue; } o[n] = Math.max(o[n] || 0, p.r[i][1]); } return o;
}
/** 今の表情を、保存する形にする。組み合わせて作った表情は、中身に分ける（別のモデルでも使えるように） */
export function takeExpr(c: any, m: any, ex: string[], mix: string[], T: number): Record<string, number> {
  const o: Record<string, number> = {}, at = (n: string) => +(valueAt(c, exKey(n) as any, T) || 0); ex.forEach((n) => { const v = at(n); if (v > 0) o[n] = +v.toFixed(1); });
  mix.forEach((k) => { const v = at(k), w = mixOf(m, k).mnW || {}; if (v > 0) Object.keys(w).forEach((n) => { if (ex.indexOf(n) >= 0) o[n] = Math.min(100, +((o[n] || 0) + (v * +w[n]) / 100).toFixed(1)); }); }); return o;
}
/** 保存した表情を、別のモデルの名前に合わせる */
export function fitExpr(e: Record<string, number>, ex: string[]): Record<string, number> {
  const o: Record<string, number> = {}; Object.keys(e || {}).forEach((n) => { let t = ex.indexOf(n) >= 0 ? n : ''; if (!t) for (const r of Object.keys(ROLES)) if (ROLES[r].some((x) => norm(x) === norm(n))) { t = roleName(r, ex); break; } if (t) o[t] = Math.max(o[t] || 0, Math.max(0, Math.min(100, +e[n] || 0))); }); return o;
}
/** クリップの時刻 T の表情を v にする（出てこない表情は 0）。names：モデルの表情と、組み合わせて作った表情。
 *  表情のキーフレームがあるクリップでは、変わる表情だけ T にキーフレームを置く（初めて動かす表情は、前後の見た目が変わらないように、前と次の時刻にも今の値を置く） */
export function putExpr(c: any, names: string[], v: Record<string, number>, T: number): void {
  const K = names.map(exKey), s = srcTime(c, T), ts: number[] = []; K.forEach((k) => (kfList(c, k as any) || []).forEach((q) => ts.push(q.t))); ts.sort((a, b) => a - b);
  names.forEach((n, i) => {
    const k = K[i] as any, to = v[n] || 0, now = +(valueAt(c, k, T) || 0); if (kfList(c, k)) return setKf(c, k, T, to); if (Math.abs(to - now) < 1e-6) return;
    if (!ts.length) { if (to) c[k] = to; else delete c[k]; return; }
    const p = ts.filter((t) => t < s - KF_EPS).pop(), x = ts.find((t) => t > s + KF_EPS); [p, x].forEach((t) => { if (t != null) setKf(c, k, c.start + (t - c.in), now); }); setKf(c, k, T, to); delete c[k];
  });
}
export { exWeights, isMix };
