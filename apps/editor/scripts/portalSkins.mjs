// Matsuko Editor のテーマ（ui/styles.css）から、色・角の丸みなどの変数だけを取り出して、
// Yahibo Studio（ホーム）用の src/portal/skinVars.css を作る。
// 使い方：node scripts/portalSkins.mjs（ui/styles.css のテーマの色を変えたら、作り直す）
import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const out = [];
for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const sel = m[1].trim().replace(/\s+/g, ' ');
  if (!/^:root(\[data-(theme|accent|skin)="[a-z0-9]+"\])+$/.test(sel)) continue;
  const decls = m[2].split(';').map((d) => d.trim()).filter(Boolean);
  if (!decls.length || !decls.every((d) => d.startsWith('--') || d.startsWith('color-scheme'))) continue;
  out.push(sel + '{' + decls.join(';') + '}');
}
writeFileSync(new URL('../src/portal/skinVars.css', import.meta.url),
  '/* node scripts/portalSkins.mjs が ui/styles.css から作るファイル。手で書き換えない */\n' + out.join('\n') + '\n');
console.log(out.length + ' rules');
