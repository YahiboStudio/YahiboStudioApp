// モデルの簡易編集（段階 E1）：材質ごとの変更を、素材に差分として持つ。元のファイルは変えない。
//   m['mt' + 材質の番号] = 変えた項目だけの { mtN 名前, mtH 非表示, mtD 裏側も表示, mtO 不透明度, mtP 重ねる順番（1 から）,
//     mtC 色, mtS 影の色, mtI 画像の素材（'-' は画像なし）, mtT 影の付き方, mtG つや, mtL 輪郭線, mtLC 線の色, mtLW 線の太さ % }
//   もとと同じ値は持たない。全部もとに戻すと、項目ごと消える。
//   材質ごとに別の項目なので、同時編集では、別の材質の変更どうしが合わさる
export type MatEdit = Record<string, any>;
export const MT_KEYS: [string, string][] = [['mtN', '名前'], ['mtH', '表示'], ['mtD', '裏側も表示'], ['mtO', '不透明度'], ['mtP', '重ねる順番'], ['mtC', '色'], ['mtS', '影の色'], ['mtI', '画像'], ['mtT', 'トゥーン'], ['mtG', 'つや'], ['mtL', '輪郭線'], ['mtLC', '輪郭線の色'], ['mtLW', '輪郭線の太さ']];
export const TOONS: [string, string][] = [['', 'もとのまま'], ['hard', 'くっきり'], ['soft', 'なめらか'], ['none', '影なし']];
export const isMatKey = (k: string): boolean => /^mt\d+$/.test(k);

export const editOf = (m: any, i: number): MatEdit | null => (m && m['mt' + i]) || null;
export const editedKeys = (m: any): string[] => Object.keys(m || {}).filter((k) => isMatKey(k) && m[k]);
/** 材質の変更だけの写し（変更履歴・元に戻すに使う）。なければ null */
export function editsOf(m: any): Record<string, MatEdit> | null {
  const k = editedKeys(m); if (!k.length) return null;
  const r: Record<string, MatEdit> = {}; k.forEach((x) => { r[x] = m[x]; }); return r;
}
export function setEdits(m: any, e: Record<string, MatEdit> | null | undefined): void {
  editedKeys(m).forEach((k) => { if (!e || !e[k]) delete m[k]; });
  if (e) Object.keys(e).forEach((k) => { if (isMatKey(k)) m[k] = e[k]; });
}
/** 描く順番（材質の番号の列）。順番を決めたものを、その位置へ入れる。変えていなければ null */
export function drawOrder(m: any, n: number): number[] | null {
  const fix: [number, number][] = [], r: number[] = [];
  for (let i = 0; i < n; i++) { const e = editOf(m, i), p = e && +e.mtP; if (p && p > 0) fix.push([Math.min(n, p) - 1, i]); else r.push(i); }
  if (!fix.length) return null;
  fix.sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach((f) => r.splice(f[0], 0, f[1])); return r;
}
const same = (a: any, b: any) => a === b || (typeof a === 'number' || typeof b === 'number' ? +a === +b : String(a).toLowerCase() === String(b).toLowerCase());
/** 材質 i を、クリップと同じ書き方（c.mtC = '#…'）で読み書きするための窓口。base：もとの値 */
export function matHost(m: any, i: number, base: MatEdit): any {
  const key = 'mt' + i, id = 'mt:' + m.id + ':' + i;
  return new Proxy({}, {
    get: (_, k) => { if (k === 'id') return id; if (typeof k !== 'string') return undefined; const e = m[key]; return e && e[k] != null ? e[k] : base[k]; },
    set: (_, k, v) => {
      if (typeof k !== 'string') return true;
      const e = Object.assign({}, m[key]); if (v == null || (same(v, base[k]) && !(k === 'mtP' && editedKeys(m).some((x) => x !== key && m[x].mtP))) || (k === 'mtN' && !String(v).trim())) delete e[k]; else e[k] = v;
      if (Object.keys(e).length) m[key] = e; else delete m[key]; return true;
    },
    deleteProperty: (_, k) => { const e = Object.assign({}, m[key]); delete e[k as string]; if (Object.keys(e).length) m[key] = e; else delete m[key]; return true; },
  });
}
