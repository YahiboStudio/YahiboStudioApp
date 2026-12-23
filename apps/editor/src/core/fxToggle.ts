/* ================================================================
   エフェクトの有効・無効。
   無効にすると、そのエフェクトの値とキーフレームをクリップの fxOff にしまい、クリップからはなくす。
   描画・書き出し（ブラウザ版・デスクトップ版）から見ると「付いていない」のと同じになるので、どの描き方でも必ず効かなくなる。
   有効に戻すと、しまった値をそのまま戻す。掛ける順（fxOrder）は変えない
   ================================================================ */
type Obj = Record<string, any>;
export interface FxStash {
  /** 値の鍵 → 値。重ねた 2 つ目からは、値を持つものをまるごと */
  v: Obj;
  /** 値の鍵 → キーフレーム */
  kf?: Obj;
}
/** 調整レイヤーの色補正は、値がないと既定の補正が掛かるので、何も変えない値を入れておく */
const NEUTRAL: Obj = { ccSat: 0 };
const isInst = (key: string) => key.indexOf('~') >= 0;

export function fxStash(c: Obj | null | undefined, key: string): FxStash | null {
  return (c && c.fxOff && c.fxOff[key]) || null;
}
/** しまってあるエフェクトの鍵 */
export function offKeys(c: Obj | null | undefined): string[] {
  return Object.keys((c && c.fxOff) || {});
}
function put(c: Obj, key: string, s: FxStash | null): void {
  const o = { ...(c.fxOff || {}) };
  if (s) o[key] = s;
  else delete o[key];
  if (Object.keys(o).length) c.fxOff = o;
  else delete c.fxOff;
}
/** 無効にする。keys：そのエフェクトの値の鍵、keep：キーフレームをしまわない鍵（位置など、動きと共用のもの） */
export function fxDisable(c: Obj, key: string, keys: string[], keep: string[] = []): void {
  const s: FxStash = { v: {} };
  const kf: Obj = {};
  const all = { ...(c.kf || {}) };
  if (isInst(key)) {
    if (!c.fxx || !c.fxx[key]) return;
    s.v = c.fxx[key];
    const fxx = { ...c.fxx };
    delete fxx[key];
    if (Object.keys(fxx).length) c.fxx = fxx;
    else delete c.fxx;
    for (const k of Object.keys(all)) if (k.indexOf(key + '/') === 0) kf[k] = all[k];
  } else {
    for (const k of keys) {
      if (c[k] !== undefined) s.v[k] = c[k];
      delete c[k];
      if (all[k] && keep.indexOf(k) < 0) kf[k] = all[k];
    }
    if (key === 'color' && c.type === 'adj') Object.assign(c, NEUTRAL);
  }
  for (const k of Object.keys(kf)) delete all[k];
  if (Object.keys(kf).length) {
    s.kf = kf;
    if (Object.keys(all).length) c.kf = all;
    else delete c.kf;
  }
  put(c, key, s);
}
/** 有効に戻す */
export function fxEnable(c: Obj, key: string): void {
  const s = fxStash(c, key);
  if (!s) return;
  if (isInst(key)) c.fxx = { ...(c.fxx || {}), [key]: s.v };
  else {
    if (key === 'color' && c.type === 'adj') for (const k of Object.keys(NEUTRAL)) delete c[k];
    Object.assign(c, s.v);
  }
  if (s.kf) c.kf = { ...(c.kf || {}), ...s.kf };
  put(c, key, null);
}
/** 無効のまま削除する */
export function fxDrop(c: Obj, key: string): void {
  put(c, key, null);
}
/** 無効のエフェクトの欄に出すための、値を戻した写し（クリップは変えない） */
export function fxShown(c: Obj, key: string): Obj {
  const o = { ...c };
  fxEnable(o, key);
  return o;
}
