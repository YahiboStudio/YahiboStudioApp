// 3D の物：基本の形と、読み込んだ 3D モデル（クリップに足す値）。描くのは ui/three/model.ts、読み込みは ui/glb.ts。
//   md … 形の種類。基本の形は図形のテロップ（type:'title', st:'shape'）に、モデルは素材（type:'media'）のクリップに付ける。
//        md を知らない版（0.57.0 まで）では、図形・画像として扱われる
//   モデルの素材は k:'画像' のままで、m.glb = { x, y, z もとの大きさ, tri 三角形の数, an: [{ n 名前, d 秒 }], vrm キャラクターの情報（core/vrm3.ts） } を持つ。ファイルは元のまま
//   mdW・mdH・mdD 幅・高さ・奥行き（基本の形、px）／mdK 太さ（ドーナツ形、px）／mdS いちばん長い辺（モデル、px）
//   質感：mdM 種類（own もとのまま・col 単色・img 画像）・mdC 色・mdI 画像・mdR 粗さ・mdT 金属感・mdE 発光・mdO 不透明度
//   動き：mdA 番号（-1 はなし）・mdL 終わったあと（loop 繰り返す・once 止まる）・mdV 速さ・mdF 始まり（秒）
import { num3 } from './scene3';

export const MODELS: [string, string][] = [['box', '立方体'], ['sph', '球'], ['cyl', '円柱'], ['cone', '円すい'], ['tor', 'ドーナツ形'], ['pln', '平面']];
export const MD_EXT = ['glb', 'gltf', 'vrm', 'pmx', 'pmd', 'zip', 'fbx', 'obj', 'stl'];
export const isModelFile = (n: string): boolean => /\.(glb|gltf|vrm|pmx|pmd|zip|fbx|obj|stl)$/i.test(String(n || ''));
/** これより三角形が多いモデルは、重くなることを知らせる */
export const TRI_WARN = 300000;

export const MD_DEF: Record<string, any> = { mdW: 400, mdH: 400, mdD: 400, mdK: 110, mdS: 600, mdM: '', mdC: '#c9ced6', mdI: '', mdQ: '', mdR: 45, mdT: 0, mdE: 0, mdO: 100, mdA: 0, mdL: 'loop', mdV: 100, mdF: 0 };
export const MD_KF = ['mdW', 'mdH', 'mdD', 'mdK', 'mdS', 'mdR', 'mdT', 'mdE', 'mdO'];

export const isModel = (c: any): boolean => !!c && !!c.md && (c.type === 'title' || c.type === 'media');
export const isPrim = (c: any): boolean => isModel(c) && c.type === 'title';
export function mv(c: any, k: string): any { const v = c && c[k]; return v == null || v === '' ? (k === 'mdM' ? (isPrim(c) ? 'col' : 'own') : MD_DEF[k]) : v; }
/** 時刻 T の値（キーフレームがあれば、その動き） */
export const mdNum = (c: any, k: string, T: number): number => num3(c, k, T, +mv(c, k));

/** 時刻 T の大きさ [幅, 高さ, 奥行き]（px）。g：モデルの素材の m.glb */
export function modelSize(c: any, T: number, g?: any): [number, number, number] {
  const n = (k: string) => Math.max(0.1, mdNum(c, k, T));
  if (!isPrim(c)) {
    if (!g) return [mv(c, 'mdS'), mv(c, 'mdS'), 0];
    const k = n('mdS') / Math.max(1e-9, g.x, g.y, g.z);
    return [g.x * k, g.y * k, g.z * k];
  }
  if (c.md === 'tor') return [n('mdW'), n('mdH'), n('mdK')];
  return [n('mdW'), n('mdH'), c.md === 'pln' ? 0 : n('mdD')];
}
/** モデルの動きの、時刻 T の姿勢（秒）。前のコマに頼らないので、シークと書き出しが一致する */
export function animAt(c: any, T: number, d: number): number {
  if (!(d > 0)) return 0;
  const t = (T - (c.start || 0) + (c.in || 0)) * (+mv(c, 'mdV') / 100) + +mv(c, 'mdF');
  if (mv(c, 'mdL') === 'once') return Math.max(0, Math.min(d, t));
  return ((t % d) + d) % d;
}
/** 今選んでいる動き（なければ null） */
export function animOf(c: any, g: any): { i: number; d: number } | null {
  const i = +mv(c, 'mdA'), a = g && g.an && g.an[i];
  return !isPrim(c) && a ? { i, d: a.d } : null;
}
/** 映っている間に、形や姿勢が変わるか（モーションブラーを掛けるか） */
export function modelMoves(c: any, g: any): boolean {
  if (!isModel(c)) return false;
  return !!(animOf(c, g) && +mv(c, 'mdV')) || (Array.isArray(c.mos) && c.mos.length > 0) || ['mdW', 'mdH', 'mdD', 'mdK', 'mdS'].some((k) => c.kf && c.kf[k] && c.kf[k].length > 1) || !!c.kf && Object.keys(c.kf).some((k) => /^b[qp]_/.test(k) && c.kf[k].length > 1);
}
