/* Yahibo Studio（ホーム）の設定：テーマ・カラーモード・アクセントカラー。
   Matsuko Editor の環境設定と同じ保存先（mskin・mtheme・maccent）に書くので、どちらで変えても両方に合わせる。 */
import { applyLook } from './look';

import { themeCards, get, MODES, ACCENTS } from './themeCards';

export function settingsPage(): string {
  const mode = get('mtheme', 'system'), acc = get('maccent', 'blue');
  return '<h1>設定</h1>' +
    '<div class="sec"><h2>テーマ</h2></div>' + themeCards() +
    '<div class="sec"><h2>カラーモード</h2></div><div class="seg yseg">' + MODES.map(([id, nm]) =>
      '<button aria-pressed="' + (mode === id) + '" data-a="ys-mode" data-v="' + id + '">' + nm + '</button>').join('') + '</div>' +
    '<div class="sec"><h2>アクセントカラー</h2></div><div class="yssw">' + ACCENTS.map(([id, nm, col]) =>
      '<button class="sw' + (acc === id ? ' on' : '') + '" aria-label="' + nm + '" title="' + nm + '" aria-pressed="' + (acc === id) + '" data-a="ys-acc" data-v="' + id + '" style="background:' + col + '"></button>').join('') + accCustomP(acc === 'custom') + '</div>' +
    '<p class="mu ysnote">テーマは Yahibo Studio 全体で適用されます。</p>';
}

/** 設定のボタンを押したとき。扱ったら true */
export function settingsAction(a: string | undefined, v: string): boolean {
  const k = a === 'ys-skin' ? 'mskin' : a === 'ys-mode' ? 'mtheme' : a === 'ys-acc' ? 'maccent' : '';
  if (!k) return false;
  try { localStorage.setItem(k, v); } catch { /* 保存できなくても、この画面には反映する */ }
  applyLook();
  return true;
}

/** カスタムカラーの丸（押すと色を選ぶ欄が開く） */
function accCustomP(on: boolean): string {
  let c = get('maccentc', ''); if (!/^#[0-9a-f]{6}$/i.test(c)) c = '#7bb1ba';
  return '<label class="sw acc-c' + (on ? ' on' : '') + '" title="カスタムカラー" aria-label="カスタムカラー" style="background:' + (on ? c : 'radial-gradient(circle at 15% 25%,#ee6a4f,transparent 55%),radial-gradient(circle at 85% 20%,#f0d21a,transparent 55%),radial-gradient(circle at 85% 70%,#6fe0a0,transparent 55%),radial-gradient(circle at 20% 80%,#6a5cff,transparent 55%),linear-gradient(160deg,#f3b84a,#8fd8f0)') + '"><input type="color" class="acc-pick" value="' + c + '"></label>';
}
