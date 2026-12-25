// @ts-nocheck
/* ================================================================
   ライセンス：「バージョン情報」から開く。使っているソフトウェア・モデル・フォントと、そのライセンスの全文を読む。
   全文は apps/editor/licenses/（と、リポジトリの LICENSE）を、必要になったときに読み込む。
   一覧を変えるときは、THIRD-PARTY-NOTICES.md も合わせて変える
   ================================================================ */
import { getAddedFonts } from './titleStyles';
import { h, btn } from './util';
import { infoDlg } from './menus';

var RAW = import.meta.glob(['../../licenses/**/*.txt', '../../licenses/libraries.md', '../../../../LICENSE'], { query: '?raw', import: 'default' });
function load(name) {
  var k = Object.keys(RAW).filter(function (p) { return name === 'LICENSE' ? /\/LICENSE$/.test(p) : p.slice(-name.length - 1) === '/' + name; })[0];
  return k ? RAW[k]() : Promise.resolve('');
}

/* [名前, ライセンス, 全文のファイル（いくつか）] */
var FONTS = [['Noto Sans JP', 'noto-sans-jp'], ['Noto Serif JP', 'noto-serif-jp'], ['M PLUS Rounded 1c', 'm-plus-rounded-1c'], ['Dela Gothic One', 'dela-gothic-one'], ['Mochiy Pop One', 'mochiy-pop-one'], ['Yusei Magic', 'yusei-magic'], ['DotGothic16', 'dotgothic16'], ['Zen Kaku Gothic New', 'zen-kaku-gothic-new'], ['BIZ UDPGothic', 'biz-udpgothic'], ['Murecho', 'murecho'], ['Shippori Mincho', 'shippori-mincho'], ['Zen Old Mincho', 'zen-old-mincho'], ['Zen Maru Gothic', 'zen-maru-gothic'], ['Kiwi Maru', 'kiwi-maru'], ['Reggae One', 'reggae-one'], ['RocknRoll One', 'rocknroll-one'], ['Rampart One', 'rampart-one'], ['Zen Antique', 'zen-antique'], ['Kaisei Decol', 'kaisei-decol'], ['Klee One', 'klee-one'], ['Yomogi', 'yomogi'], ['Hachi Maru Pop', 'hachi-maru-pop']];
export var LICENSES = [
  ['Yahibo Studio', 'Apache License 2.0', ['LICENSE']],
  ['FFmpeg', 'LGPL 2.1 以降', ['ffmpeg-COPYING.LGPLv2.1.txt']],
  ['whisper.cpp', 'MIT', ['whisper.cpp-LICENSE.txt']],
  ['ONNX Runtime', 'MIT', ['onnxruntime-LICENSE.txt']],
  ['OpenCV（ViTTrack・PP-HumanSeg・トラッキングの計算）', 'Apache License 2.0', ['opencv-COPYRIGHT.txt', 'LICENSE']],
  ['YuNet', 'MIT', ['yunet-LICENSE.txt']],
  ['DeepFilterNet', 'MIT / Apache License 2.0', ['deepfilternet-LICENSE-MIT.txt']],
  ['YOLOX', 'Apache License 2.0', ['LICENSE']],
  ['RNNoise（ブラウザ版のノイズ除去）', 'BSD 3-Clause', ['rnnoise-COPYING.txt']],
  ['@jitsi/rnnoise-wasm', 'Apache License 2.0', ['LICENSE']],
  ['Draco（圧縮された 3D モデル）', 'Apache License 2.0', ['LICENSE']],
  ['Basis Universal（圧縮された画像）', 'Apache License 2.0', ['LICENSE']],
  ['meshoptimizer（圧縮された 3D モデル）', 'MIT', ['meshoptimizer-LICENSE.txt']],
  ['98.css', 'MIT', ['98.css-LICENSE.txt']],
  ['three.js', 'MIT', ['three-LICENSE.txt']],
  ['three-vrm', 'MIT', ['three-vrm-LICENSE.txt']],
  ['three-mmd', 'MIT', ['three-mmd-LICENSE.txt']],
  ['babylon-mmd', 'MIT', ['babylon-mmd-LICENSE.txt']],
  ['Adobe Spectrum のデザイントークン', 'Apache License 2.0', ['spectrum-tokens-LICENSE.txt']]
].concat(FONTS.map(function (f) { return [f[0], 'SIL Open Font License 1.1', ['fonts/' + f[1] + '-OFL.txt']]; }))
  .concat([['ライブラリ（Rust・npm）', '一覧', ['libraries.md']]]);

/** 商標の表記（ライセンスの画面の下に表示する） */
const TRADEMARKS = [
  'Microsoft、OneDrive は、米国 Microsoft Corporation の米国およびその他の国における登録商標または商標です。',
  'Google ドライブ は、Google LLC の商標です。',
  'Apple、iCloud、iCloud Drive、Mac は、米国およびその他の国で登録された Apple Inc. の商標です。',
  'Dropbox は、Dropbox, Inc. の商標または登録商標です。',
  'その他、記載されている会社名・製品名は、各社の商標または登録商標です。',
];

/* 追加したフォント（Media Browser で追加）。全文はリンク先 */
function addedLic() {
  var L = getAddedFonts();
  return L.length ? '<div class="pgrp" style="margin:12px 0 4px">追加したフォント</div>' + L.map(function (f) {
    return '<div class="kv lic" style="padding:0"><span>' + h(f.name) + '</span><span class="licr"><span>' + h(f.license || (f.source === 'file' ? 'ファイルから追加' : '')) + '</span>' + (f.licenseUrl ? '<a class="b sec" href="' + h(f.licenseUrl) + '" target="_blank" rel="noopener">全文</a>' : '') + '</span></div>';
  }).join('') : '';
}
export function openLicenses() {
  infoDlg('ライセンス', '<p class="mu" style="margin:0 0 10px">Matsuko Editor は、次のソフトウェア・モデル・フォントを使用しています。</p>' +
    LICENSES.map(function (x, i) {
      return '<div class="kv lic" style="padding:0"><span>' + h(x[0]) + '</span><span class="licr"><span>' + h(x[1]) + '</span>' + btn('全文', 'licShow', String(i), 'sec') + '</span></div>';
    }).join('') + addedLic() +
    '<p class="mu lictm">' + TRADEMARKS.map(h).join('<br>') + '</p>');
}

export function showLicense(i) {
  var x = LICENSES[+i];
  if (!x) return;
  Promise.all(x[2].map(load)).then(function (L) {
    infoDlg(x[0], '<div class="row" style="margin-bottom:10px">' + btn('一覧に戻る', 'licenses', '', 'sec') + '</div>' +
      '<pre class="lictx">' + h(L.filter(Boolean).join('\n\n----------------------------------------\n\n')) + '</pre>');
  });
}
