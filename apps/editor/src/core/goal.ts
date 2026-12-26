/** 目標の尺：Scenario Writer の企画書の「尺」（自由に書ける文字）と、秒の変換・同期の決まり */

/** 「8分」「8:00」「約8分30秒」「1時間」「480秒」「8」（分）→ 秒。読み取れなければ null */
export function parseLen(text: unknown): number | null {
  const s = String(text ?? '').normalize('NFKC').replace(/\s+/g, '').replace(/^(約|およそ)/, '').replace(/(程度|以内|ほど|前後|くらい|ぐらい)$/, '');
  let m = /^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})$/.exec(s), t = 0;
  if (m) t = +(m[1] || 0) * 3600 + +m[2] * 60 + +m[3];
  else if ((m = /^(?:(\d+(?:\.\d+)?)時間)?(?:(\d+(?:\.\d+)?)分)?(半)?(?:(\d+(?:\.\d+)?)秒)?$/.exec(s)) && s && s !== '半') t = +(m[1] || 0) * 3600 + +(m[2] || 0) * 60 + (m[3] ? (m[2] ? 30 : 1800) : 0) + +(m[4] || 0);
  else if (/^\d+(\.\d+)?$/.test(s)) t = +s * 60;
  t = Math.round(t);
  return t > 0 && t <= 86400 ? t : null;
}
/** 秒 → 企画書に書く文字（8分・8分30秒・1時間5分） */
export function lenText(sec: number): string {
  const t = Math.round(sec), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? h + '時間' : '') + (m ? m + '分' : '') + (s ? s + '秒' : '');
}
/** 秒 → 8:00・1:05:00 */
export function lenClock(sec: number): string {
  const t = Math.round(sec), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), p = (n: number) => String(n).padStart(2, '0');
  return (h ? h + ':' + p(m) : String(m)) + ':' + p(t % 60);
}
/** 企画書の尺（text）と目標（goal）をそろえる。seen は、前にそろえたときの企画書の文字。
    企画書が変わっていれば企画書に合わせ、目標だけが変わっていれば企画書に書く（push） */
export function mergeLen(goal: number | null, seen: string | undefined, text: string): { goal: number | null; seen: string; push: boolean } {
  const g = parseLen(text), blank = !text.trim();
  if (text === seen) return { goal, seen, push: goal !== g && (blank || g !== null) };
  if (blank) return seen === undefined && goal !== null ? { goal, seen: text, push: true } : { goal: null, seen: text, push: false };
  return { goal: g === null ? goal : g, seen: text, push: false };
}
