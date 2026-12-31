// 規約の写しの、重要な言葉の印・確認メモ・追加のページ（docs/terms-copy-plan.md の T4）
// アプリは規約の意味を判断しない。言葉を目立たせ、本人が判断した結果を記録するだけ。
export const KW: { label: string; re: string }[] = [
  { label: '商用', re: '商用|営利|commercial' },
  { label: 'クレジット', re: 'クレジット|著作権表[示記]|表記|credit|attribution' },
  { label: '加工', re: '加工|改変|編集|modif(?:y|ied|ication)|derivative' },
  { label: '再配布', re: '再配布|二次配布|二次利用|転載|転売|redistribut\\w*|resale' },
  { label: '学校', re: '学校|教育|授業|学生|生徒|educational?|school' },
  { label: '放送・コンテスト', re: '放送|コンテスト|コンクール|上映|配信|broadcast\\w*|contest' },
  { label: '申請', re: '申請|許可|許諾|問い?合わ?せ|permission' },
  { label: '禁止', re: '禁止|できません|いけません|ご遠慮|不可|prohibited|not allowed|not permitted|must not|may not' },
];
const ALL = new RegExp(KW.map((k) => '(' + k.re + ')').join('|'), 'gi');
/** 文を、言葉の所で分ける。k は KW の番号（言葉でない所は -1） */
export function splitKw(t: string): { t: string; k: number }[] {
  const o: { t: string; k: number }[] = [];
  let p = 0;
  for (const m of String(t).matchAll(ALL)) {
    const i = m.index as number;
    if (i > p) o.push({ t: t.slice(p, i), k: -1 });
    o.push({ t: m[0], k: m.slice(1).findIndex((x) => x !== undefined) });
    p = i + m[0].length;
  }
  if (p < t.length) o.push({ t: t.slice(p), k: -1 });
  return o;
}
export function countKw(t: string): number[] {
  const n = KW.map(() => 0);
  splitKw(t).forEach((x) => { if (x.k >= 0) n[x.k]++; });
  return n;
}

/** 確認メモの項目と答え */
export const ASK: [string, string][] = [['biz', '商用での利用'], ['credit', 'クレジット表記なし'], ['edit', '加工・編集'], ['contest', 'コンテスト・放送']];
export const ANS: [string, string][] = [['', '未確認'], ['y', '可'], ['c', '条件あり'], ['n', '不可'], ['u', '不明']];
export const ansLabel = (v: string) => (ANS.find((a) => a[0] === v) || ANS[0])[1];

/** 追加のページの ID。同じ URL はいつも同じ ID なので、一覧から削除して登録し直しても、前の写しにつながる */
export function pageId(url: string): string {
  let u = String(url).trim();
  try { const x = new URL(u); x.hash = ''; u = x.href; } catch (e) { /* そのまま */ }
  let a = 0x811c9dc5, b = 0x1b873593;
  for (let i = 0; i < u.length; i++) { const c = u.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x85ebca6b) >>> 0; b = (b ^ (b >>> 13)) >>> 0; }
  return (a.toString(36).padStart(7, '0').slice(-6) + b.toString(36).padStart(7, '0').slice(-6));
}
/** 追加のページの写しは「<サイト>__<ページ>」をサイトの ID として保存する */
export const pageKey = (site: string, pid: string) => site + '__' + pid;
export function splitKey(id: string): { site: string; pid: string } {
  const i = String(id || '').lastIndexOf('__');
  return i > 0 && /^[a-z0-9]{1,12}$/.test(id.slice(i + 2)) ? { site: id.slice(0, i), pid: id.slice(i + 2) } : { site: id, pid: '' };
}
