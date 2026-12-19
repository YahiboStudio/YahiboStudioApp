// @ts-nocheck
/* エフェクトページの一覧のアイコン（モノクロのピクトグラム）。色は文字の色（currentColor）を使う。
   濃さ・量は「線の太さ」で表す（グラデーション・フェードなど）。 */

var F = '<rect x="3" y="3" width="18" height="18" rx="3"/>';
var f = function (d) { return '<path d="' + d + '" fill="currentColor" stroke="none"/>'; };
/* 太さの違う縦の線（濃い→薄い）。rev で向きを逆にする。x0〜x1 の範囲に並べる */
function bars(rev, y0, y1, x0, x1) {
  var w = [2.4, 1.8, 1.2, 0.8, 0.45], n = w.length, sp = ((x1 || 18.5) - (x0 || 5.5)) / n, s = '';
  for (var i = 0; i < n; i++) { var k = rev ? w[n - 1 - i] : w[i], x = (x0 || 5.5) + sp * i + (sp - k) / 2; s += '<rect x="' + x.toFixed(2) + '" y="' + (y0 || 5.5) + '" width="' + k + '" height="' + ((y1 || 18.5) - (y0 || 5.5)) + '" fill="currentColor" stroke="none"/>'; }
  return s;
}
var T = '<path d="M7 6.5h10M12 6.5v11"/>';
var tsm = '<path d="M4 6h8M8 6v9"/>';
var sun = '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>';
var brk = '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/>';
var pic = '<rect x="7" y="8" width="10" height="8" rx="1.5"/>';

var I = {
  'cc:warm': '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z"/>' + f('M12 15a2 2 0 1 1 0 4 2 2 0 0 1 0-4z') + '<path d="M17 7h2M17 10h2"/>',
  'cc:cool': '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 6.5l2.5-2M9.5 19.5 12 17.5l2.5 2"/>',
  'cc:vivid': '<circle cx="12" cy="8.5" r="4.6"/><circle cx="8.6" cy="14.6" r="4.6"/><circle cx="15.4" cy="14.6" r="4.6"/>',
  'cc:soft': '<path d="M7 18h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6-.6A4.4 4.4 0 0 0 7 18z"/>',
  'cc:bright': sun,
  'cc:night': '<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z"/>' + f('M17 4l.6 1.4L19 6l-1.4.6L17 8l-.6-1.4L15 6l1.4-.6z'),
  'cc:mono': '<circle cx="12" cy="12" r="8"/>' + f('M12 4a8 8 0 0 0 0 16z'),
  rblur: F + f('M12 10.6a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8z') + '<path d="M12 8V6M12 16v2M8 12H6M16 12h2M9.2 9.2 7.8 7.8M14.8 14.8l1.4 1.4M9.2 14.8l-1.4 1.4M14.8 9.2l1.4-1.4"/>',
  lblur: F + '<circle cx="9" cy="10" r="3"/><circle cx="15.5" cy="14.5" r="2"/>' + f('M15.5 7.4a1 1 0 1 1 0 2 1 1 0 0 1 0-2z') + f('M8 15.6a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6z'),
  mb: '<path d="M3 8h7M2 12h8M3 16h7"/>' + f('M16 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10z'),
  rsz: '<rect x="3" y="3" width="18" height="18" rx="3" stroke-dasharray="2.5 2.2"/><rect x="6" y="11" width="7" height="7" rx="1"/><path d="M12 6h6v6M18 6l-5 5"/>',
  flip: '<path d="M12 3v18" stroke-dasharray="2 2"/>' + f('M10 6v12L3.5 18z') + '<path d="M14 6v12h6.5z"/>',
  loop: '<rect x="2.5" y="7" width="6" height="10" rx="1"/><rect x="9" y="7" width="6" height="10" rx="1"/><rect x="15.5" y="7" width="6" height="10" rx="1"/>' + f('M3.5 13.5l2-2.5 2 2.5zM10 13.5l2-2.5 2 2.5zM16.5 13.5l2-2.5 2 2.5z'),
  glow: f('M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z') + '<circle cx="12" cy="12" r="5.6" stroke-width="1.2"/><circle cx="12" cy="12" r="8.4" stroke-width=".6"/>',
  flash: f('M13.5 2 5 13.5h6L9.5 22 19 9.5h-6.2z'),
  mono: '<path d="M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z"/>' + f('M12 3.5S6 9.9 6 14a6 6 0 0 0 6 6z'),
  ripple: '<circle cx="12" cy="12" r="2.5"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9.5" stroke-width=".8"/>',
  rgbs: '<circle cx="10" cy="12" r="5.5" stroke="#f55"/><circle cx="14" cy="12" r="5.5" stroke="#58f"/>',
  sharp: F + '<path d="M5.5 15.5 9 9l3 6 3-6 3.5 6.5"/>',
  chroma: F + '<path d="M3.5 9 9 3.5M3.5 14.5 14.5 3.5M3.5 20 20 3.5M9 20.5 20.5 9M14.5 20.5l6-6" stroke-width=".6"/>' + '<path d="M9.5 11a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0zM7.5 19a4.5 4.5 0 0 1 9 0"/>',
  icomp: '<rect x="3" y="3" width="13" height="11" rx="2"/>' + f('M10 10h9a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z'),
  seg: '<rect x="3" y="3" width="18" height="18" rx="3" stroke-dasharray="2.5 2.2"/>' + f('M12 6.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6.5 21a5.5 5.5 0 0 1 11 0z'),
  fade: F + bars(true),
  'tr:std': '<circle cx="12" cy="12" r="6"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5"/>' + f('M12 10.8a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z'),
  'tr:vit': brk + f('M12 6.5l1.4 4.1 4.1 1.4-4.1 1.4-1.4 4.1-1.4-4.1-4.1-1.4 4.1-1.4z'),
  'tr:det': brk + '<rect x="8" y="8" width="8" height="8" rx="1"/>' + f('M8 6h5v2H8z'),
  blur: F + '<path d="M6 8.5c2-1.5 4 1.5 6 0s4 1.5 6 0M6 12c2-1.5 4 1.5 6 0s4 1.5 6 0M6 15.5c2-1.5 4 1.5 6 0s4 1.5 6 0"/>',
  sel: '<rect x="4" y="5" width="16" height="14" stroke-dasharray="2.6 2"/>' + f('M2.8 3.8h2.4v2.4H2.8zM18.8 3.8h2.4v2.4h-2.4zM2.8 17.8h2.4v2.4H2.8zM18.8 17.8h2.4v2.4h-2.4z'),
  mosaic: F + f('M4 4h5.3v5.3H4zM14.7 4H20v5.3h-5.3zM9.3 9.3h5.4v5.4H9.3zM4 14.7h5.3V20H4zM14.7 14.7H20V20h-5.3z'),
  face: '<circle cx="12" cy="12" r="8.5"/>' + f('M6 9h12v4H6z') + '<path d="M9 16.2a4 4 0 0 0 6 0"/>',
  vig: '<rect x="3" y="3" width="18" height="18" rx="3" stroke-width="3"/><ellipse cx="12" cy="12" rx="5" ry="4" stroke-width=".8"/>',
  'st:border': '<rect x="3" y="3" width="18" height="18" rx="3" stroke-width="2.6"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  'st:shadow': f('M9 9h12v12H9z') + '<rect x="3" y="3" width="12" height="12" rx="1.5" fill="var(--bg1)"/>',
  'st:crop': '<path d="M7 2.5V17h14.5M2.5 7H17v14.5"/>',
  dclip: F + f('M3.5 20.5 20.5 3.5V18a2.5 2.5 0 0 1-2.5 2.5z'),
  'st:mask': F + '<path d="M12 6.5l1.7 3.6 3.8.5-2.8 2.6.7 3.8-3.4-1.9-3.4 1.9.7-3.8-2.8-2.6 3.8-.5z" fill="currentColor" stroke="none"/>',
  'st:maskRect': F + f('M7.5 7.5h9v9h-9z'),
  'st:maskEllipse': F + f('M12 6.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z'),
  'st:grad': F + bars(false),
  'st:bevel': F + '<rect x="8" y="8" width="8" height="8"/><path d="M3.9 3.9 8 8M20.1 3.9 16 8M3.9 20.1 8 16M20.1 20.1 16 16"/>',
  /* テロップの登場・退場：T の字と動き */
  'ti:fade': T + bars(false, 19, 21, 4, 20), 'to:fade': T + bars(true, 19, 21, 4, 20),
  'ti:up': tsm + '<path d="M18 20V8M15 11l3-3 3 3"/>', 'to:down': tsm + '<path d="M18 4v12M15 13l3 3 3-3"/>',
  'ti:left': '<path d="M11 7h9M15.5 7v10"/><path d="M2 12h7M6 9l3 3-3 3"/>', 'to:right': '<path d="M4 7h9M8.5 7v10"/><path d="M15 12h7M19 9l3 3-3 3"/>',
  'ti:zoom': T + '<path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4"/>', 'to:zoom': T + '<path d="M3 7h4V3M17 3v4h4M21 17h-4v4M7 21v-4H3"/>',
  'ti:pop': T + '<path d="M4 4l2 2M20 4l-2 2M4 20l2-2M20 20l-2-2M12 20.5v1"/>',
  'ti:wipe': T + f('M3 3h6v18H3z') + '<path d="M9 2v20" stroke-width="1"/>', 'to:wipe': T + f('M15 3h6v18h-6z') + '<path d="M15 2v20" stroke-width="1"/>',
  'ti:type': '<path d="M3 8h8M7 8v9"/><path d="M14 6v12" stroke-width="2.2"/><path d="M17 17h4"/>',
  'ti:charFade': f('M3 6h6v2H6.9v10H5.1V8H3zM10 6h5v1.4h-1.8V18h-1.4V7.4H10zM16 6h4.5v.8h-1.8V18h-.9V6.8H16z'), 'to:charFade': f('M3.5 6H8v.8H6.2V18h-.9V6.8H3.5zM9 6h5v1.4h-1.8V18h-1.4V7.4H9zM15 6h6v2h-2.1v10h-1.8V8H15z'),
  'ti:charDrop': '<path d="M3 13h5M5.5 13v6M10 10h5M12.5 10v9M17 7h4M19 7v12"/>' + f('M5 4.5h1v2H5zM12 3h1v2h-1z'),
  /* 動き（キーフレーム） */
  'mo:zoomIn': pic + '<path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4M3 3l3 3M21 3l-3 3M21 21l-3-3M3 21l3-3"/>',
  'mo:zoomOut': '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 4v4H4M16 4v4h4M20 16h-4v4M4 16h4v4"/>',
  'mo:slideL': '<rect x="11" y="6" width="10" height="12" rx="1.5"/><path d="M2 12h6M5 9l3 3-3 3"/>',
  'mo:slideR': '<rect x="3" y="6" width="10" height="12" rx="1.5"/><path d="M22 12h-6M19 9l-3 3 3 3"/>',
  'mo:slideUp': '<rect x="5" y="3" width="14" height="10" rx="1.5"/><path d="M12 22v-6M9 19l3-3 3 3"/>',
  'mo:fadeIn': F + bars(true), 'mo:fadeOut': F + bars(false),
  'mo:spin': '<rect x="8.5" y="8.5" width="7" height="7" rx="1" transform="rotate(20 12 12)"/><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4"/>',
};
/** エフェクトのアイコン（なければ空） */
export function fxIcon(id, size) {
  var b = I[id]; if (!b) return '';
  var s = size || 22;
  return '<svg class="fxico" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + b + '</svg>';
}
export var FX_ICON_IDS = Object.keys(I);
