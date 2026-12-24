// MMD のモデル（PMX・PMD）：ZIP の中の名前・画像の探し方・Readme の読み取り・モーフの分け方。描くのは ui/three/mmd.ts、読み込みは ui/glb.ts。
//   素材のファイルは、モデル・画像・Readme をまとめた 1 つの ZIP（中身は変えない）。
//   m.glb.vrm = { v:'pmx'|'pmd', f ZIP の中のモデルの名前, ex: [モーフの名前], eg: [[見出し, 数], …], bl まばたきのモーフ, look, sp, lic, tx: [{ n, t }] Readme など, miss: [見つからない画像] }
//   クリップに足す値は VRM と同じ（core/vrm3.ts）
import { readZip, type ZipEntry } from './swdx';

export const isMmdFile = (n: string): boolean => /\.(pmx|pmd)$/i.test(String(n || ''));
export const isZipFile = (n: string): boolean => /\.zip$/i.test(String(n || ''));
/** モデルといっしょにまとめるファイル（画像と説明の文書） */
export const isMmdPart = (n: string): boolean => /\.(pmx|pmd|png|jpe?g|bmp|tga|gif|webp|dds|sph|spa|txt|md|rtf|pdf|html?)$/i.test(n) || isReadme(n);
export const isReadme = (n: string): boolean => /(read ?me|お?読み|はじめに|規約|利用|説明|licen[sc]e|terms|copyright)/i.test(baseOf(n)) && !/\.(png|jpe?g|bmp|tga|pmx|pmd|vmd|exe|zip)$/i.test(n);

export const baseOf = (p: string): string => String(p).split(/[\\/]/).pop() || '';
const dirOf = (p: string): string => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); };

/** UTF-8 として正しければ UTF-8、そうでなければ Shift_JIS（日本の Windows で作った ZIP・Readme） */
export function decodeJa(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('shift_jis').decode(b); }
}
/** 比べるための形にそろえる：区切り・大文字と小文字・濁点の分かれ方・「..」 */
export function normPath(p: string): string {
  const out: string[] = [];
  String(p).normalize('NFC').replace(/\\/g, '/').toLowerCase().split('/').forEach((x) => { if (x === '..') out.pop(); else if (x && x !== '.') out.push(x.trim()); });
  return out.join('/');
}
export interface PackFile { p: string; e: ZipEntry }
/** ZIP の中のファイルの一覧（フォルダーと、Mac の付属ファイルは除く） */
export function zipFiles(b: Uint8Array): PackFile[] {
  return readZip(b).map((e) => ({ p: decodeJa(e.raw).normalize('NFC').replace(/\\/g, '/'), e })).filter((x) => x.p && !/\/$/.test(x.p) && !/(^|\/)(__MACOSX\/|\._|\.DS_Store)/.test(x.p));
}
/** モデルが使う画像を探す。モデルのあるフォルダー → 全体の始まり → 同じ名前のファイルの順 */
export function finder<T extends { p: string }>(files: T[], model: string): (ref: string) => T | null {
  const by: Record<string, T> = {}, base: Record<string, T[]> = {};
  files.forEach((f) => { const n = normPath(f.p); if (!by[n]) by[n] = f; const b = baseOf(n); (base[b] = base[b] || []).push(f); });
  const dir = dirOf(normPath(model));
  return (ref) => {
    const r = normPath(ref); if (!r) return null;
    const b = base[baseOf(r)] || [];
    return by[normPath(dir + String(ref).normalize('NFC').replace(/\\/g, '/'))] || by[r] || b.filter((x) => normPath(x.p).indexOf(dir) === 0)[0] || b[0] || null;
  };
}

const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array): number => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** 圧縮なしの ZIP を作る（日時は決まった値にして、同じ中身なら同じファイルになるように） */
export function packZip(list: { p: string; b: Uint8Array }[]): Uint8Array[] {
  const out: Uint8Array[] = [], cen: Uint8Array[] = []; let at = 0, cl = 0;
  list.forEach((x) => {
    const n = new TextEncoder().encode(x.p), crc = crc32(x.b), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true);
    [[h, 4], [c, 6]].forEach((q) => { const d = q[0] as DataView, o = q[1] as number; d.setUint16(o, 20, true); d.setUint16(o + 2, 0x800, true); d.setUint16(o + 8, 0x21, true); d.setUint32(o + 10, crc, true); d.setUint32(o + 14, x.b.length, true); d.setUint32(o + 18, x.b.length, true); d.setUint16(o + 22, n.length, true); });
    c.setUint32(42, at, true);
    out.push(new Uint8Array(h.buffer), n, x.b); cen.push(new Uint8Array(c.buffer), n); at += 30 + n.length + x.b.length; cl += 46 + n.length;
  });
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, list.length, true); e.setUint16(10, list.length, true); e.setUint32(12, cl, true); e.setUint32(16, at, true);
  return out.concat(cen, [new Uint8Array(e.buffer)]);
}

/** Readme などから、制限のありそうな記載を探す（目安。必ず本文も見せる） */
export function limitsOf(t: string): string[] {
  const s = String(t).replace(/\s+/g, ''), no = '[^。.]{0,24}(禁止|不可|ご遠慮|お控え|おやめ|しないで|できません|認め(ません|ていません)|禁じ)', o: string[] = [];
  ([['再配布', '(再配布|二次配布|転載)'], ['改造', '(改造|改変)'], ['商用利用', '(商用|営利|商業)'], ['性的・暴力的な表現', '(R-?18|性的|成人|アダルト|暴力|グロ)']] as [string, string][]).forEach((x) => { if (new RegExp(x[1] + no, 'i').test(s)) o.push(x[0]); });
  return o;
}

/** モーフの種類（PMX の番号）→ 見出し。一覧はこの順に並べる */
const KINDS: [number, string][] = [[2, '目'], [3, '口'], [1, '眉'], [4, 'そのほか'], [0, 'そのほか']];
/** モーフを並べ、[名前の一覧, [[見出し, 数], …]] にする。use：使える種類のモーフか */
export function morphList(ms: { name: string; category: number }[], use: (i: number) => boolean): { ex: string[]; eg: [string, number][] } {
  const ex: string[] = [], eg: [string, number][] = [];
  KINDS.forEach(([k, label]) => {
    const n = ms.map((m, i) => (m.category === k && m.name.trim() && use(i) ? m.name : '')).filter((x, i, a) => x && a.indexOf(x) === i && ex.indexOf(x) < 0); if (!n.length) return;
    ex.push(...n); const l = eg[eg.length - 1]; if (l && l[0] === label) l[1] += n.length; else eg.push([label, n.length]);
  });
  return { ex, eg };
}
/** 自動のまばたきに使うモーフ */
export const blinkOf = (ex: string[]): string => ['まばたき', '瞬き', 'まばたき両目', 'blink', 'Blink'].filter((x) => ex.indexOf(x) >= 0)[0] || '';
