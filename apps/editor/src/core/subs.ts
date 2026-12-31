// 字幕ファイル（SubRip の .srt と WebVTT の .vtt）の読み書き。画面には触らない
export interface Cue { a: number; b: number; text: string }
export const isSub = (n: string): boolean => /\.(srt|vtt)$/i.test(n || '');
/** 文字コード：BOM → UTF-8 → Shift_JIS の順に試す */
export function decodeSub(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('shift_jis').decode(b); }
}
const T = '(?:(\\d{1,3}):)?(\\d{1,2}):(\\d{1,2})(?:[,.](\\d{1,3}))?';
const LINE = new RegExp('^\\s*' + T + '\\s*-->\\s*' + T + '(?:\\s.*)?$');
const sec = (h?: string, m?: string, s?: string, f?: string) => (+(h || 0)) * 3600 + +m! * 60 + +s! + (f ? +f / 10 ** f.length : 0);
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', lrm: '', rlm: '' };
/** タグ（<i>・<v 名前>・{\an8} など）を取って、文字だけにする。ルビの読みは（）に入れる */
export function plainSub(s: string): string {
  return s.replace(/<rt[^>]*>([\s\S]*?)<\/rt>/gi, '（$1）').replace(/\{\\[^}]*\}/g, '').replace(/<\/?(?:[a-z][^<>]*|\d[\d:.]*)>/gi, '')
    .replace(/&(amp|lt|gt|quot|nbsp|lrm|rlm);/g, (_, k) => ENT[k]).split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
}
/** 読む。時間の順に並べる。1 つも読めなければ Error */
export function parseSubs(src: string): { cues: Cue[]; bad: number } {
  const L = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n'), cues: Cue[] = []; let bad = 0, i = 0;
  while (i < L.length) {
    const m = LINE.exec(L[i]);
    if (!m) { if (L[i].includes('-->') && !/^NOTE\b/.test(L[i])) bad++; i++; continue; }
    const a = sec(m[1], m[2], m[3], m[4]), b = sec(m[5], m[6], m[7], m[8]), t: string[] = [];
    for (i++; i < L.length && !LINE.test(L[i]); i++) {
      if (!L[i].trim()) { /* 空行で終わり。ただし、続きがまだ文字のときの空行（書式の崩れ）は番号か時間が来るまで読まない */ i++; break; }
      /* 空行なしで次の番号が続くファイル */
      if (/^\s*\d+\s*$/.test(L[i]) && LINE.test(L[i + 1] || '')) break;
      t.push(L[i]);
    }
    const text = plainSub(t.join('\n'));
    if (!text) continue;
    if (!(b > a)) { bad++; continue; }
    cues.push({ a, b, text });
  }
  if (!cues.length) throw new Error('字幕が見つかりませんでした');
  return { cues: cues.sort((x, y) => x.a - y.a || x.b - y.b), bad };
}
/** 00:00:00,000 */
export function subTime(s: number, dot: string): string {
  const ms = Math.max(0, Math.round(s * 1000)), p = (n: number, w = 2) => String(n).padStart(w, '0');
  return p(Math.floor(ms / 3600000)) + ':' + p(Math.floor(ms / 60000) % 60) + ':' + p(Math.floor(ms / 1000) % 60) + dot + p(ms % 1000, 3);
}
/** 書く。空行は字幕の終わりの印なので、文の中の空行は詰める */
export function writeSubs(cues: Cue[], kind: 'srt' | 'vtt'): string {
  const v = kind === 'vtt', esc = (s: string) => (v ? s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : s.replace(/-->/g, '→'));
  const L = cues.map((c) => ({ ...c, text: c.text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()).join('\n') }))
    .filter((c) => c.text && Math.round(c.b * 1000) > Math.round(c.a * 1000)).sort((x, y) => x.a - y.a || x.b - y.b);
  return (v ? 'WEBVTT\n\n' : '') + L.map((c, i) => (v ? '' : i + 1 + '\n') + subTime(c.a, v ? '.' : ',') + ' --> ' + subTime(c.b, v ? '.' : ',') + '\n' + esc(c.text) + '\n').join('\n');
}
