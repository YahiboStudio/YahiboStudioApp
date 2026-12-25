// VRM のキャラクター（クリップに足す値と、時刻だけから決まる動き）。描くのは ui/three/vrm.ts。
//   素材の m.glb.vrm = { v 版（'0'・'1'）, ex: [表情の名前], look 視線を動かせる, sp 揺れる骨の数, lic: [[項目, 内容, 注意する]] }
//   vrP 姿勢（なし＝自然に立つ、t＝ファイルのまま）
//   ve〜 表情の強さ（%。〜は表情の名前を encodeURIComponent したもの。キーフレーム可）
//   vrB まばたき（なし＝自動、off）
//   vrL 視線（なし＝正面、cam カメラ、man 向きを決める）・vrX 左右・vrY 上下（度）
//   vrS 揺れ（なし＝あり、off）・vrK 硬さ（%）・vrW 風の強さ（%）・vrD 風の向き（度。0 は画面の左から右、90 は奥から手前）
import { exEnc } from './modelEdit';
import { num3 } from './scene3';

//   vrM 声に合わせた口の動き（なし、on）・vrT 音声トラック（なし＝同じ時間の音声すべて）・vrO 口の大きさ（%）
export const VR_DEF: Record<string, any> = { vrM: '', vrT: '', vrO: 80, vrP: '', vrB: '', vrL: '', vrX: 0, vrY: 0, vrS: '', vrK: 100, vrW: 0, vrD: 0 };
export const VR_KF: Record<string, string> = { vrX: '視線の左右', vrY: '視線の上下', vrK: '揺れの硬さ', vrW: '風の強さ', vrD: '風の向き', vrO: '口の大きさ' };
/** 決まった名前の表情 */
export const EX_NAMES: Record<string, string> = {
  happy: '喜び', angry: '怒り', sad: '悲しみ', relaxed: 'リラックス', surprised: '驚き', aa: '口「あ」', ih: '口「い」', ou: '口「う」', ee: '口「え」', oh: '口「お」',
  blink: 'まばたき', blinkLeft: '左目を閉じる', blinkRight: '右目を閉じる', neutral: 'ふつう',
};
const EX_ORDER = Object.keys(EX_NAMES);
/** 視線の計算に使うもの（一覧には出さない） */
const EX_SKIP = ['lookUp', 'lookDown', 'lookLeft', 'lookRight'];
export const exKey = (n: string): string => 've' + exEnc(n);
export const exLabel = (n: string): string => EX_NAMES[n] || n;
export function exList(names: string[]): string[] {
  const at = (n: string) => { const i = EX_ORDER.indexOf(n); return i < 0 ? 99 : i; };
  return names.filter((n) => EX_SKIP.indexOf(n) < 0).map((n, i) => [n, i] as [string, number]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map((x) => x[0]);
}
export function vr(c: any, k: string): any { const v = c && c[k]; return v == null || v === '' ? VR_DEF[k] : v; }
export const vrNum = (c: any, k: string, T: number): number => num3(c, k, T, +vr(c, k));

/** 口を開く表情。なければ '' */
export const mouthOf = (ex: string[]): string => ['aa', 'あ', 'ア', 'ｱ', 'あ２', 'a', 'A'].find((n) => ex.indexOf(n) >= 0) || ex.find((n) => /^(あ|ア)|(口|mouth|vrc\.v_)[_ 「]?(あ|aa|open|開)/i.test(n)) || '';
/** 声の大きさ（いつもの大きい声を 1 とする）から、口の開き（0〜1）を出す。小さい音では閉じる */
export const mouthOpen = (lv: number): number => { const x = Math.max(0, Math.min(1, (lv - 0.14) / 0.76)); return Math.pow(x, 0.75); };

/** 0〜1 のばらつき（同じ値なら、いつも同じ結果） */
function rnd(seed: number, i: number): number {
  let x = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0; x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
const seedOf = (id: string): number => { let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619); return h >>> 0; };
/** 自動のまばたき（0 開く〜1 閉じる）。s は素材の秒。4 秒ごとの区切りに 1 回、ときどき 2 回続ける */
export function blinkAt(id: string, s: number): number {
  const seed = seedOf(id), n = Math.floor(s / 4), one = (t0: number) => { const u = s - t0; return u <= 0 || u >= 0.24 ? 0 : u < 0.07 ? u / 0.07 : u < 0.11 ? 1 : 1 - (u - 0.11) / 0.13; };
  const t0 = n * 4 + 0.5 + rnd(seed, n * 2) * 2.7;
  return Math.max(one(t0), rnd(seed, n * 2 + 1) > 0.8 ? one(t0 + 0.32) : 0);
}
/** 風（three.js の座標、強さ込み）。強さに、ゆっくりした波を付ける */
export function windAt(c: any, T: number): [number, number, number] | null {
  const w = vrNum(c, 'vrW', T) / 100; if (!(w > 0)) return null;
  const a = (vrNum(c, 'vrD', T) * Math.PI) / 180, s = T - (c.start || 0) + (c.in || 0);
  const p = w * (0.62 + 0.24 * Math.sin(s * 2.1) + 0.14 * Math.sin(s * 5.3 + 1.7));
  return [Math.cos(a) * p, 0.06 * p, Math.sin(a) * p];
}

/** 利用条件の一覧（[項目, 内容, 注意するもの]）。書いていない項目は出さない */
export function licOf(m: any): [string, string, number?][] {
  if (!m) return [];
  const o: [string, string, number?][] = [], add = (k: string, v: any, w?: any) => { if (v != null && v !== '') o.push(w ? [k, String(v).slice(0, 300), 1] : [k, String(v).slice(0, 300)]); };
  const yn = (v: any) => (v == null ? null : v === true || v === 'Allow' ? '許可' : '禁止'), no = (v: any) => v === false || v === 'Disallow';
  if (m.metaVersion === '0') {
    add('モデル名', m.title); add('作者', m.author); add('バージョン', m.version);
    add('使用できる人', ({ OnlyAuthor: '作者だけ', ExplicitlyLicensedPerson: '許可された人だけ', Everyone: 'だれでも' } as any)[m.allowedUserName], m.allowedUserName !== 'Everyone');
    add('商用利用', yn(m.commercialUssageName), no(m.commercialUssageName)); add('暴力表現', yn(m.violentUssageName)); add('性的表現', yn(m.sexualUssageName));
    const l = m.licenseName; add('ライセンス', l === 'Redistribution_Prohibited' ? '再配布禁止' : l === 'Other' ? 'そのほか（下の URL）' : l && String(l).replace(/^CC_/, 'CC ').replace(/_/g, '-'), /Prohibited|NC|ND/.test(l || ''));
    add('ライセンスの URL', m.otherLicenseUrl); add('条件の URL', m.otherPermissionUrl); add('連絡先', m.contactInformation); add('参照', m.reference);
    return o;
  }
  add('モデル名', m.name); add('作者', (m.authors || []).join('、')); add('バージョン', m.version); add('著作権', m.copyrightInformation);
  add('使用できる人', ({ onlyAuthor: '作者だけ', onlySeparatelyLicensedPerson: '許可された人だけ', everyone: 'だれでも' } as any)[m.avatarPermission || 'onlyAuthor'], m.avatarPermission !== 'everyone');
  add('商用利用', ({ personalNonProfit: '個人の非営利だけ', personalProfit: '個人の営利まで', corporation: '法人も可' } as any)[m.commercialUsage || 'personalNonProfit'], (m.commercialUsage || 'personalNonProfit') === 'personalNonProfit');
  add('クレジット表記', m.creditNotation === 'unnecessary' ? '不要' : '必要', m.creditNotation !== 'unnecessary');
  add('再配布', yn(!!m.allowRedistribution), !m.allowRedistribution);
  add('改変', ({ prohibited: '禁止', allowModification: '許可（改変したものの再配布は禁止）', allowModificationRedistribution: '許可（改変したものの再配布も可）' } as any)[m.modification || 'prohibited'], (m.modification || 'prohibited') === 'prohibited');
  add('暴力表現', yn(!!m.allowExcessivelyViolentUsage)); add('性的表現', yn(!!m.allowExcessivelySexualUsage));
  add('政治・宗教での使用', yn(!!m.allowPoliticalOrReligiousUsage)); add('反社会的・憎悪表現', yn(!!m.allowAntisocialOrHateUsage));
  add('ほかの素材のライセンス', m.thirdPartyLicenses); add('ライセンスの URL', m.licenseUrl); add('条件の URL', m.otherLicenseUrl); add('連絡先', m.contactInformation); add('参照', (m.references || []).join('、'));
  return o;
}
