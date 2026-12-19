// テーマ「レトロ」：98.css（https://jdan.github.io/98.css/ 、MIT）を、data-skin="win95" のときだけ効くように書き換えて
// src/ui/skin98.css に書き出す。98.css を更新したら `node scripts/skin98.mjs` で作り直す。
// ・セレクタの頭に :root[data-skin="win95"] を付ける
// ・98.css の button の見た目は、このアプリのボタン（.b・.ib など）に当てる。大きさ（最小の幅・高さ・余白）は、アプリの並びを崩さないよう使わない
// ・アプリの部品と形が合わないもの（見出し・表・ツリー・チェックボックスのラベル式の描き方など）は使わず、styles.css で同じ線と色を使って描く
// ・フォントはファイルの中に埋め込む（1 つの HTML で動かすため）
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '..', 'node_modules', '98.css');
const ver = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version;
const css = readFileSync(join(pkg, 'dist', '98.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const license = readFileSync(join(pkg, 'LICENSE'), 'utf8').trim();
const P = ':root[data-skin="win95"]';
const BTN = ['.b', '.ib', '.stp button', '.ms button'];

/* 上の階層の規則を 1 つずつ取り出す（@font-face・@media も） */
function rules(s) {
  const out = []; let i = 0;
  while (i < s.length) {
    const o = s.indexOf('{', i); if (o < 0) break;
    const head = s.slice(i, o).trim();
    let d = 1, j = o + 1;
    while (j < s.length && d) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; }
    out.push([head, s.slice(o + 1, j - 1)]); i = j;
  }
  return out;
}
const DROP = /^(h[1-4]|u|pre|code|code \*|a|a:focus|label|summary:focus|fieldset|legend|table|\.(window|title-bar|status-bar|sunken-panel|progress-indicator|field-row|field-border|status-field-border|vertical-bar|is-vertical)|ul\.tree-view|menu\[role=tablist\]|\[class\^=field-row\]|input\[type=(checkbox|radio)\]|select:focus option)/;
function mapSel(x) {
  x = x.trim();
  if (DROP.test(x)) return [];
  if (/^body\b/.test(x)) return [];
  let m = x.match(/^button(\.default)?(.*)$/);
  if (m) return m[1] ? [P + ' .b.pri' + m[2]] : BTN.map(function (b) { return P + ' ' + b + m[2]; });
  if (/^input\[type=(reset|submit)\]/.test(x)) return [];
  return [P + ' ' + x];
}
function decls(body, sels) {
  let d = body.split(';').map(function (x) { return x.trim(); }).filter(Boolean);
  const isBtn = sels.some(function (s) { return /^button/.test(s.trim()); });
  const isField = sels.some(function (s) { return /^(input\[type=(email|number|password|search|tel|text|url)\]|select|textarea)/.test(s.trim()); });
  if (isBtn) d = d.filter(function (x) { return !/^(min-height|min-width|padding|color|text-shadow)\s*:/.test(x); });
  const isRange = sels.some(function (s) { return /^input\[type=range\]$/.test(s.trim()); });
  if (isRange) d = d.filter(function (x) { return !/^width\s*:/.test(x); });
  if (isField) d = d.filter(function (x) { return !/^(height|padding|font-size|line-height|width)\s*:/.test(x); });
  d = d.map(function (x) {
    if (/^font-family\s*:/.test(x)) return 'font-family:"Pixelated MS Sans Serif","MS UI Gothic","Meiryo UI",Tahoma,sans-serif';
    return x;
  }).filter(function (x) { return !/^font-size\s*:/.test(x); });
  return d.join(';');
}
function font(body) {
  const f = body.match(/url\(([^)]+\.woff2)\)/)[1].replace(/["']/g, '');
  const b64 = readFileSync(join(pkg, 'dist', f)).toString('base64');
  return body.replace(/src:url\([^)]*\.woff\) format\("woff"\);?/, '').replace(/url\([^)]+\.woff2\)/, 'url(data:font/woff2;base64,' + b64 + ')');
}
function emit(list) {
  let out = '';
  for (const [head, body] of list) {
    if (head === '@font-face') { out += '@font-face{' + font(body) + '}\n'; continue; }
    if (head.startsWith('@media')) { const inner = emit(rules(body)); if (inner) out += head + '{' + inner + '}\n'; continue; }
    const sels = head.split(','); const mapped = sels.flatMap(mapSel);
    if (!mapped.length) continue;
    const d = decls(body, sels); if (!d) continue;
    out += mapped.join(',') + '{' + d + '}\n';
  }
  return out;
}
const out = '/*! 98.css ' + ver + ' を、テーマ「レトロ」（data-skin="win95"）のときだけ効くように書き換えたもの。scripts/skin98.mjs で作る。直接は直さない\nModifications by Yahibo Studio: selectors are scoped to :root[data-skin="win95"], button styles are applied to the app own button classes without their minimum sizes, some rules (headings, tables, tree view, label-based checkboxes, windows, title bars, tabs) are omitted, fonts are embedded as data URLs.\n\n' + license + '\n*/\n' + emit(rules(css));
writeFileSync(join(here, '..', 'src', 'ui', 'skin98.css'), out);
console.log('skin98.css', out.length, 'bytes');
