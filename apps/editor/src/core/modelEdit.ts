// モデルの簡易編集（段階 E1・E2）：材質・表情・ボーン・揺れの変更を、素材に差分として持つ。元のファイルは変えない。
//   m['mt' + 材質の番号] = 変えた項目だけの { mtN 名前, mtH 非表示, mtD 裏側も表示, mtO 不透明度, mtP 重ねる順番（1 から）,
//     mtC 色, mtS 影の色, mtI 画像の素材（'-' は画像なし）, mtT 影の付き方, mtG つや, mtL 輪郭線, mtLC 線の色, mtLW 線の太さ % }
//   もとと同じ値は持たない。全部もとに戻すと、項目ごと消える。
//   m['mx_' + 表情（exEnc）] = { mxN 名前, mxS 強さ % }、m['mn_' + 番号] = { mnN 名前, mnW: { 表情の名前: % } } 組み合わせて作った表情
//   m['mb_' + ボーンの番号] = { mbN 名前, mbX・mbY・mbZ 位置のずれ（モデルの高さの %。キャラクターの左・上・前が＋）, mbP 親の番号（-1 はなし）,
//     mbL 動かせる範囲を決める, mbA0・mbA1 曲げ, mbB0・mbB1 ひねり, mbC0・mbC1 開き（度） }
//   m.mct：ボーンを変える前の、モデルの置き場所の中心（変えたあとも同じ場所に表示するため）
//   m['mh_' + 人型のボーンの名前] = { i ボーンの番号（-1 はなし） }
//   m['ms_' + 揺れの束の始まりのボーンの番号] = { msO 揺らさない, msK 硬さ %, msG 重さ %, msD 抵抗 %, msR 当たりの大きさ % }
//   m['mc_' + 体の当たりの番号] = { mcO 使わない, mcR 大きさ %, mcH 長さ %, mcX・mcY・mcZ 位置のずれ（モデルの高さの %） }
//   m['mc_n' + 番号] = 追加した当たり { mcB ボーンの番号, mcV 半径, mcL 長さ（0 は球）, mcX・mcY・mcZ ボーンからの位置（どれもモデルの高さの %） }
//   ボーンの番号は、もとのファイルの並び（編集しても変わらない）
//   材質ごとに別の項目なので、同時編集では、別の材質の変更どうしが合わさる
export type MatEdit = Record<string, any>;
export const MT_KEYS: [string, string][] = [['mtN', '名前'], ['mtH', '表示'], ['mtD', '裏側も表示'], ['mtO', '不透明度'], ['mtP', '重ねる順番'], ['mtC', '色'], ['mtS', '影の色'], ['mtI', '画像'], ['mtT', 'トゥーン'], ['mtG', 'つや'], ['mtL', '輪郭線'], ['mtLC', '輪郭線の色'], ['mtLW', '輪郭線の太さ']];
export const TOONS: [string, string][] = [['', 'もとのまま'], ['hard', 'くっきり'], ['soft', 'なめらか'], ['none', '影なし']];
export const isMatKey = (k: string): boolean => /^mt\d+$/.test(k);
export const isEditKey = (k: string): boolean => /^(mt\d+|m[bs]_\d+|mc_n?\d+|mh_[A-Za-z]+|m[nx]_[A-Za-z0-9%_-]+)$/.test(k);

export const editOf = (m: any, i: number): MatEdit | null => (m && m['mt' + i]) || null;
export const editedKeys = (m: any): string[] => Object.keys(m || {}).filter((k) => isEditKey(k) && m[k]);
/** モデルの変更だけの写し（変更履歴・元に戻すに使う）。なければ null */
export function editsOf(m: any): Record<string, MatEdit> | null {
  const k = editedKeys(m); if (!k.length) return null;
  const r: Record<string, MatEdit> = {}; k.forEach((x) => { r[x] = m[x]; }); return r;
}
export function setEdits(m: any, e: Record<string, MatEdit> | null | undefined): void {
  editedKeys(m).forEach((k) => { if (!e || !e[k]) delete m[k]; });
  if (e) Object.keys(e).forEach((k) => { if (isEditKey(k)) m[k] = e[k]; });
}
/** 描く順番（材質の番号の列）。順番を決めたものを、その位置へ入れる。変えていなければ null */
export function drawOrder(m: any, n: number): number[] | null {
  const fix: [number, number][] = [], r: number[] = [];
  for (let i = 0; i < n; i++) { const e = editOf(m, i), p = e && +e.mtP; if (p && p > 0) fix.push([Math.min(n, p) - 1, i]); else r.push(i); }
  if (!fix.length) return null;
  fix.sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach((f) => r.splice(f[0], 0, f[1])); return r;
}
const same = (a: any, b: any) => a === b || (typeof a === 'number' || typeof b === 'number' ? +a === +b : String(a).toLowerCase() === String(b).toLowerCase());
/** 変更 m[key] を、クリップと同じ書き方（c.mtC = '#…'）で読み書きするための窓口。base：もとの値。keep：もとと同じ値でも持っておくか */
export function editHost(m: any, key: string, id: string, base: MatEdit, keep?: (k: string) => boolean): any {
  const put = (e: MatEdit) => { if (Object.keys(e).length) m[key] = e; else delete m[key]; };
  return new Proxy({}, {
    get: (_, k) => { if (k === 'id') return id; if (typeof k !== 'string') return undefined; const e = m[key]; return e && e[k] != null ? e[k] : base[k]; },
    set: (_, k, v) => {
      if (typeof k !== 'string') return true;
      const e = Object.assign({}, m[key]); if (v == null || (same(v, base[k]) && !(keep && keep(k))) || (/^m[txbn]N$/.test(k) && !String(v).trim())) delete e[k]; else e[k] = v; put(e); return true;
    },
    deleteProperty: (_, k) => { const e = Object.assign({}, m[key]); delete e[k as string]; put(e); return true; },
  });
}
/** 材質 i の窓口。順番は、ほかの材質も変えているあいだは、もとと同じでも持っておく */
export function matHost(m: any, i: number, base: MatEdit): any {
  const key = 'mt' + i; return editHost(m, key, 'mt:' + m.id + ':' + i, base, (k) => k === 'mtP' && editedKeys(m).some((x) => x !== key && m[x].mtP));
}

/* ---------- 表情 ---------- */
/** 表情の名前を、鍵に使える文字にする（クリップの ve〜 と同じ） */
export const exEnc = (n: string): string => encodeURIComponent(n).replace(/[!'()*.~]/g, (c) => '%' + c.charCodeAt(0).toString(16));
/** 組み合わせて作った表情。名前の代わりに '*番号' を使う */
export const isMix = (n: string): boolean => n[0] === '*';
export const mixes = (m: any): string[] => Object.keys(m || {}).filter((k) => /^mn_/.test(k) && m[k]).sort().map((k) => '*' + k.slice(3));
export const mixOf = (m: any, n: string): MatEdit => (m && m['mn_' + n.slice(1)]) || {};
/** 付けた名前。変えていなければ '' */
export const exNameOf = (m: any, n: string): string => (isMix(n) ? mixOf(m, n).mnN || '新しい表情' : (m && m['mx_' + exEnc(n)] && m['mx_' + exEnc(n)].mxN) || '');
/** クリップの表情の値から、モデルの表情ごとの強さ（1 が 100%。強さを上げた表情は 2 まで）を出す。get(n)：クリップの値（%） */
export function exWeights(m: any, ex: string[], get: (n: string) => number): Record<string, number> {
  const w: Record<string, number> = {}, add = (n: string, v: number) => { if (v > 0 && ex.indexOf(n) >= 0) w[n] = (w[n] || 0) + v; };
  ex.forEach((n) => add(n, +get(n) / 100));
  mixes(m).forEach((k) => { const v = Math.min(100, +get(k)) / 100, p = mixOf(m, k).mnW; if (v > 0 && p) Object.keys(p).forEach((n) => add(n, (v * +p[n]) / 100)); });
  Object.keys(w).forEach((n) => { const e = m && m['mx_' + exEnc(n)]; w[n] = Math.min(1, w[n]) * (e && e.mxS != null ? Math.max(0, Math.min(200, +e.mxS)) / 100 : 1); });
  return w;
}

/* ---------- ボーン ---------- */
/** もとのボーン。p：親の番号（なければ -1）、at：キャラクターの向き（左・上・前）でそろえた位置、an：ファイルの動きが回している */
export interface BoneIn { n: string; p: number; at: number[]; an?: number }
export const boneEd = (m: any, i: number): MatEdit => (m && m['mb_' + i]) || {};
export const boneName = (m: any, B: { n: string }[], i: number): string => boneEd(m, i).mbN || (B[i] && B[i].n) || 'ボーン ' + (i + 1);
/** 変更を入れた親の一覧。輪になる変更（2 人が同時に変えたときなど）と、動きが回しているボーンの変更は使わない */
export function parentsOf(m: any, B: BoneIn[]): number[] {
  const p = B.map((b) => b.p), loop = (i: number, e: number) => { for (let a = e, n = 0; a >= 0 && n <= B.length; a = p[a], n++) if (a === i) return true; return false; };
  let left = B.map((_, i) => i).filter((i) => { const e = boneEd(m, i).mbP; return e != null && !B[i].an && (+e === -1 || !!B[+e]); });
  for (let n = -1; left.length && n !== left.length;) { n = left.length; left = left.filter((i) => { const e = +boneEd(m, i).mbP; if (loop(i, e)) return true; p[i] = e; return false; }); }
  return p;
}
export const under = (p: number[], i: number, a: number): boolean => { for (let n = 0; i >= 0 && n <= p.length; i = p[i], n++) if (i === a) return true; return false; };
/** 位置のずれ（モデルの高さ H を 1 とした長さから、モデルの長さへ） */
export const offOf = (m: any, i: number, H: number): number[] | null => { const e = boneEd(m, i), v = ['mbX', 'mbY', 'mbZ'].map((k) => ((+e[k] || 0) / 100) * H); return v.some((x) => x) ? v : null; };
/** 人型の対応（変更を入れたもの）。hum：もとの対応 */
export function rolesOf(m: any, hum: Record<string, number>, n: number): Record<string, number> {
  const r = { ...hum }; Object.keys(m || {}).forEach((k) => { if (/^mh_/.test(k) && m[k]) { const i = +m[k].i; if (i < 0) delete r[k.slice(3)]; else if (i < n) r[k.slice(3)] = i; } }); return r;
}
/** 読み込み直しが要る変更だけの印（位置・親・人型の対応） */
export function structSig(m: any): string {
  return JSON.stringify(editedKeys(m).sort().map((k) => (/^mh_/.test(k) ? [k, m[k].i] : /^mb_/.test(k) ? [k, m[k].mbX || 0, m[k].mbY || 0, m[k].mbZ || 0, m[k].mbP == null ? '' : m[k].mbP] : null)).filter((x) => x && (x[0] as string)[1] + x.slice(1).join() !== 'b0,0,0,'));
}
/** 追加した当たり（番号の順） */
export const newCols = (m: any): string[] => Object.keys(m || {}).filter((k) => /^mc_n\d+$/.test(k) && m[k]).sort((a, b) => +a.slice(4) - +b.slice(4));
/** 当たりの位置のずれ（モデルの長さ） */
export const colOff = (e: any, H: number): number[] => ['mcX', 'mcY', 'mcZ'].map((k) => ((+(e && e[k]) || 0) / 100) * H);
/** 揺れの変更だけの印 */
export const swaySig = (m: any): string => JSON.stringify(editedKeys(m).filter((k) => /^m[sc]_/.test(k)).sort().map((k) => [k, m[k]]));
