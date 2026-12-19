/* Yahibo Studio（ホーム）の設定：テーマ・カラーモード・アクセントカラー。
   Matsuko Editor の環境設定と同じ保存先（mskin・mtheme・maccent）に書くので、どちらで変えても両方に合わせる。 */
import { applyLook } from './look';

/* 見本の色（Matsuko Editor の ui/prefs.ts の見本と同じ並び：bg1・bg2・線・縁・文字・アクセント・角・レトロ・ガラス） */
const SKINS: [string, string, Record<'dark' | 'light', (string | number)[]>][] = [
  ['default', '標準', { dark: ['#1c1c1c', '#232323', '#0d0d0d', '#5a5a5a', '#ebebeb', '#7bb1ba', 0], light: ['#f5f5f5', '#eeeeee', '#9dc5cc', '#9dc5cc', '#2c2c2c', '#7bb1ba', 0] }],
  ['adobe', 'モダン', { dark: ['#222222', '#2c2c2c', '#1b1b1b', '#393939', '#dbdbdb', '#4069fd', 10], light: ['#ffffff', '#e9e9e9', '#f8f8f8', '#dadada', '#292929', '#3b63fb', 10] }],
  ['win95', 'レトロ', { dark: ['#c0c0c0', '#c0c0c0', '#808080', '#808080', '#000000', '#000080', 0, 1], light: ['#c0c0c0', '#c0c0c0', '#808080', '#808080', '#000000', '#000080', 0, 1] }],
  ['mac', 'ガラス', { dark: ['rgba(60,62,72,.7)', 'rgba(80,82,94,.6)', '#222429', 'rgba(255,255,255,.2)', '#ebebeb', '#0a84ff', 10, 0, 1], light: ['rgba(255,255,255,.75)', 'rgba(255,255,255,.6)', '#eceef3', 'rgba(255,255,255,.8)', '#2c2c2c', '#007aff', 10, 0, 1] }],
  ['hc', 'ハイコントラスト', { dark: ['#000000', '#000000', '#ffffff', '#ffffff', '#ffffff', '#ffff00', 0], light: ['#000000', '#000000', '#ffffff', '#ffffff', '#ffffff', '#ffff00', 0] }],
];
const MODES = [['light', 'ライト'], ['dark', 'ダーク'], ['system', 'システムに合わせる']];
const ACCENTS = [['blue', '青', '#378ef0'], ['green', '緑', '#2d9d78'], ['orange', 'オレンジ', '#e68619'], ['purple', '紫', '#9256d9']];

function get(k: string, d: string): string { try { return localStorage.getItem(k) || d; } catch { return d; } }
function mock(c: (string | number)[]): string {
  const [bg1, bg2, ln, bd, tx, ac, rr, w95, gl] = c as [string, string, string, string, string, string, number, number?, number?];
  const r = rr + 'px';
  const top = w95 ? 'background:linear-gradient(90deg,#000080,#1084d0);color:#fff' : 'background:' + bg1 + ';color:' + tx;
  const bt = w95 ? 'background:#c0c0c0;border:1px solid;border-color:#fff #000 #000 #fff' : 'background:' + bg2 + ';border:1px solid ' + bd + ';border-radius:' + r;
  return '<span class="ysm' + (gl ? ' gl' : '') + '" style="background:' + ln + '"><span class="yst" style="' + top + '">Yahibo Studio</span><span class="ysb">' +
    '<span class="yss" style="background:' + bg2 + '"><i style="background:' + tx + '"></i><i style="background:' + tx + '"></i><i style="background:' + tx + '"></i></span>' +
    '<span class="ysr" style="background:' + bg1 + '"><span class="ysbt" style="' + bt + '"></span><span class="ysbt pri" style="background:' + ac + ';border-radius:' + r + '"></span>' +
    '<span class="ysl" style="background:' + bg2 + '"><span style="background:' + ac + ';border-radius:' + r + '"></span></span></span></span></span>';
}

export function settingsPage(): string {
  const skin = get('mskin', 'default'), mode = get('mtheme', 'system'), acc = get('maccent', 'blue');
  const th = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  return '<h1>設定</h1>' +
    '<div class="sec"><h2>テーマ</h2></div><div class="ysg">' + SKINS.map(([id, nm, c]) =>
      '<button class="ysc' + (skin === id ? ' on' : '') + '" aria-pressed="' + (skin === id) + '" data-a="ys-skin" data-v="' + id + '">' + mock(c[th]) + '<span class="ysn">' + nm + '</span></button>').join('') + '</div>' +
    '<div class="sec"><h2>カラーモード</h2></div><div class="seg yseg">' + MODES.map(([id, nm]) =>
      '<button aria-pressed="' + (mode === id) + '" data-a="ys-mode" data-v="' + id + '">' + nm + '</button>').join('') + '</div>' +
    '<div class="sec"><h2>アクセントカラー</h2></div><div class="yssw">' + ACCENTS.map(([id, nm, col]) =>
      '<button class="sw' + (acc === id ? ' on' : '') + '" aria-label="' + nm + '" title="' + nm + '" aria-pressed="' + (acc === id) + '" data-a="ys-acc" data-v="' + id + '" style="background:' + col + '"></button>').join('') + '</div>' +
    '<p class="mu ysnote">Matsuko Editor の環境設定と同じ設定です。どちらで変えても、両方に反映されます。</p>';
}

/** 設定のボタンを押したとき。扱ったら true */
export function settingsAction(a: string | undefined, v: string): boolean {
  const k = a === 'ys-skin' ? 'mskin' : a === 'ys-mode' ? 'mtheme' : a === 'ys-acc' ? 'maccent' : '';
  if (!k) return false;
  try { localStorage.setItem(k, v); } catch { /* 保存できなくても、この画面には反映する */ }
  applyLook();
  return true;
}
