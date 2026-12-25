// 3D の面に、タイムラインのクリップ（映像・画像・テロップ）の絵を貼る。
//   種類が clip のとき：3D の物は mdQ、立体の文字は面ごとに exFq・exSq・exBq・exKq に、貼るクリップの id を持つ
//   貼ったクリップは、画面には直接出さない（skV:1 なら出す）。面に映るのは、そのクリップがタイムラインにある間だけ。ない間は、面の色だけになる
import { exMat, isSolid, type ExPart } from './solid';
import { isModel, mv } from './model3';
import { is3d, isAux } from './scene3';

/** c が使っているクリップの id */
export function skinIds(c: any): string[] {
  const o: string[] = [], add = (id: any) => { if (id && id !== c.id && o.indexOf(id) < 0) o.push(id); };
  if (!c) return o;
  if (isModel(c)) { if (mv(c, 'mdM') === 'clip') add(mv(c, 'mdQ')); }
  else if (isSolid(c)) (['F', 'S', 'B', 'K'] as ExPart[]).forEach((p) => { const m = exMat(c, p); if (m.m === 'clip') add(m.q); });
  return o;
}
/** 面に貼れるクリップか（3D のもの・カメラ・調整レイヤー・音声などは貼れない） */
export function canSkin(c: any, media: (id: string) => any): boolean {
  if (!c || is3d(c) || isAux(c)) return false;
  if (c.type === 'title') return true;
  const m = c.type === 'media' ? media(c.m) : null;
  return !!m && !m.glb && !m.mot && (m.k === '映像' || m.k === '画像');
}
/** 面に貼ってあるので、画面には直接出さないクリップ（使っているもののどれかが skV:1 なら出す） */
export function hidden3(clips: any[]): Record<string, number> {
  const o: Record<string, number> = {}, show: string[] = [];
  clips.forEach((c) => skinIds(c).forEach((id) => { if (+c.skV) show.push(id); else o[id] = 1; }));
  show.forEach((id) => { delete o[id]; });
  return o;
}
