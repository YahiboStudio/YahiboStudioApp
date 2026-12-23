// @ts-nocheck
/* three.js を、3D を使ったときだけ読み込む。
   デスクトップ版は別のファイル、ブラウザ版は 1 枚の HTML の中の文字列（vite.web.config.ts）で、使うまで動かさない */
var LIB = null, WAIT = null, BAD = false;
/** 読み込み済みなら three.js、まだなら null（読み込みを始め、終わったら done を呼ぶ） */
export function three(done) {
  if (LIB || BAD) return LIB;
  if (!WAIT) WAIT = import('./lib').then(function (m) { LIB = m.get ? m.get() : m; }).catch(function (e) { BAD = true; console.warn('3D', e); });
  if (done) WAIT.then(done); return null;
}
export function threeReady() { three(); return (WAIT || Promise.resolve()).then(function () { if (!LIB) throw new Error('3D の機能を読み込めませんでした'); return LIB; }); }
