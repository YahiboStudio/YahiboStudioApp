// 立体化の項目（クリップに足す値）と、質感の見本。描くのは ui/three/solid.ts、形を作るのは extrude.ts。
//   ex:1 … 立体化する（d3:1 と一緒に使う）
//   exD 厚さ・exB 基準（f 手前・m 中央・b 奥）・exS 縦横の拡大（厚さは変えない）・exT 輪郭とみなす濃さ・exG 影や光も残す・exOl 縁取りも立体に含める
//   exK 角の形・exW 角の幅・exH 角の深さ・exN なめらかさ・exBk 背面の角も削る
//   面ごとの質感：ex + F（前面）・B（角）・S（側面）・K（背面） + m 種類・c 色・d 2 つ目の色・i 画像・r 粗さ・t 金属感・e 発光・o 不透明度
//   粗さ・金属感・発光・不透明度は、3D モデル（glTF）の材質と同じ意味
export type ExPart = 'F' | 'B' | 'S' | 'K';
export const EX_PARTS: [ExPart, string][] = [['F', '前面'], ['S', '側面'], ['B', '角'], ['K', '背面']];
/** 質感の種類。tex もとの絵のまま（光の影響なし）・lit もとの絵に光を当てる・same 側面と同じ */
export const EX_MODES: Record<ExPart, [string, string][]> = {
  F: [['tex', 'もとの色のまま'], ['lit', 'もとの色＋光'], ['col', '単色'], ['gr', 'グラデーション'], ['img', '画像'], ['clip', 'クリップ']],
  S: [['col', '単色'], ['gr', 'グラデーション'], ['img', '画像'], ['clip', 'クリップ']],
  B: [['same', '側面と同じ'], ['lit', 'もとの色＋光'], ['col', '単色'], ['gr', 'グラデーション'], ['img', '画像'], ['clip', 'クリップ']],
  K: [['same', '側面と同じ'], ['lit', 'もとの色＋光'], ['col', '単色'], ['gr', 'グラデーション'], ['img', '画像'], ['clip', 'クリップ']],
};
export const EX_BEVELS: [string, string][] = [['none', 'なし'], ['cham', '面取り'], ['round', '丸'], ['step', '段'], ['cove', 'くぼみ']];
export const EX_BASES: [string, string][] = [['f', '手前'], ['m', '中央'], ['b', '奥']];

export const EX_DEF: Record<string, any> = { exD: 80, exB: 'm', exS: 100, exT: 50, exG: 1, exOl: 1, exK: 'none', exW: 8, exH: 8, exN: 6, exBk: 0 };
EX_PARTS.forEach(([p]) => Object.assign(EX_DEF, {
  ['ex' + p + 'm']: p === 'F' ? 'tex' : p === 'S' ? 'col' : 'same', ['ex' + p + 'c']: '#8b95a3', ['ex' + p + 'd']: '#2b3038', ['ex' + p + 'i']: '', ['ex' + p + 'q']: '',
  ['ex' + p + 'r']: 55, ['ex' + p + 't']: 0, ['ex' + p + 'e']: 0, ['ex' + p + 'o']: 100,
}));
export function ev(c: any, k: string): any { const v = c && c[k]; return v == null || v === '' ? EX_DEF[k] : v; }
export function isSolid(c: any): boolean { return !!c && c.type === 'title' && !!c.d3 && !!c.ex && c.st !== 'credit'; }

/** 面の質感（same は側面の値に置き換える） */
export function exMat(c: any, p: ExPart) {
  if (ev(c, 'ex' + p + 'm') === 'same') p = 'S';
  const g = (k: string) => ev(c, 'ex' + p + k);
  return { m: g('m') as string, c: g('c') as string, d: g('d') as string, i: g('i') as string, q: g('q') as string, r: +g('r') / 100, t: +g('t') / 100, e: +g('e') / 100, o: +g('o') / 100 };
}

const all = (o: Record<string, any>, ps: ExPart[] = ['F', 'S', 'B', 'K']) => { const r: Record<string, any> = {}; ps.forEach((p) => Object.keys(o).forEach((k) => (r['ex' + p + k] = o[k]))); return r; };
/** 質感の見本。角の形も合わせて決める */
export const EX_PRESETS: { id: string; name: string; v: Record<string, any> }[] = [
  { id: 'base', name: 'もとの色＋灰色の側面', v: { exOl: 1, exK: 'none', ...all({ m: 'same' }), ...all({ m: 'col', c: '#8b95a3', r: 55, t: 0, e: 0, o: 100 }, ['S']), exFm: 'tex' } },
  { id: 'matte', name: 'マット', v: { exOl: 0, exK: 'round', exW: 5, exH: 5, ...all({ m: 'col', c: '#e8e4dc', r: 95, t: 0, e: 0, o: 100 }) } },
  { id: 'plastic', name: 'プラスチック', v: { exOl: 0, exK: 'round', exW: 9, exH: 9, ...all({ m: 'col', c: '#e23b3b', r: 18, t: 0, e: 0, o: 100 }) } },
  { id: 'metal', name: '金属', v: { exOl: 0, exK: 'cham', exW: 8, exH: 8, ...all({ m: 'col', c: '#d5dae0', r: 22, t: 100, e: 0, o: 100 }) } },
  { id: 'gold', name: '金', v: { exOl: 0, exK: 'cham', exW: 9, exH: 9, ...all({ m: 'col', c: '#f2b93b', r: 20, t: 100, e: 0, o: 100 }) } },
  { id: 'glass', name: 'ガラス風', v: { exOl: 0, exK: 'round', exW: 7, exH: 7, ...all({ m: 'col', c: '#bfe6f5', r: 5, t: 0, e: 0, o: 38 }) } },
  { id: 'neon', name: 'ネオン', v: { exOl: 0, exK: 'none', ...all({ m: 'gr', c: '#19e0ff', d: '#3a0f7a', r: 60, t: 0, e: 25, o: 100 }), ...all({ m: 'col', c: '#e9fdff', r: 60, t: 0, e: 100, o: 100 }, ['F']) } },
];
export function applyExPreset(c: any, id: string): void {
  const p = EX_PRESETS.find((x) => x.id === id);
  if (p) Object.assign(c, p.v);
}
/** 立体化を入れる。はじめてのときは、厚みが見えるように少し傾ける */
export function exOn(c: any): void {
  c.d3 = 1; c.ex = 1;
  if (c.exD == null) { c.exD = EX_DEF.exD; if (!c.rx && !c.ry && !(c.kf && (c.kf.rx || c.kf.ry))) { c.rx = -12; c.ry = 24; } }
}
export function exOff(c: any): void { delete c.ex; }
