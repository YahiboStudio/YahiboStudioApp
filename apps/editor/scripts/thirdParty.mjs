// 使っているライブラリのライセンスの一覧（licenses/libraries.md）と、フォントのライセンスの全文（licenses/fonts/）を作る。
//   node scripts/thirdParty.mjs
// - Rust：cargo metadata から、アプリ・書き出し・音声などのクレートが（開発用を除いて）使うクレートをたどる
// - npm：アプリに入るパッケージ（package.json の dependencies と、画面の見た目に使う 98.css・@adobe/spectrum-tokens）
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..');
const root = join(app, '..', '..');
const out = join(app, 'licenses');

/* ---------- Rust ---------- */
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked'], { cwd: root, maxBuffer: 1 << 28 }).toString());
const pk = new Map(meta.packages.map((p) => [p.id, p]));
const node = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
const ws = new Set(meta.workspace_members);
// テスト用のプラグイン（matsuko-testplug）はアプリに入らない
const start = meta.workspace_members.filter((id) => pk.get(id).name !== 'matsuko-testplug');
const seen = new Set();
const todo = [...start];
while (todo.length) {
  const id = todo.pop();
  if (seen.has(id)) continue;
  seen.add(id);
  for (const d of node.get(id)?.deps || []) {
    // 開発用（dev）の依存だけのものはたどらない。ビルド用（build）は、生成物に入ることがあるので含める
    if (d.dep_kinds.every((k) => k.kind === 'dev')) continue;
    todo.push(d.pkg);
  }
}
const crates = [...seen].filter((id) => !ws.has(id)).map((id) => pk.get(id))
  .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version, undefined, { numeric: true }));

/* ---------- npm ---------- */
const pj = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
const names = [...Object.keys(pj.dependencies || {}), '98.css', '@adobe/spectrum-tokens'];
const npm = names.map((n) => {
  const p = JSON.parse(readFileSync(join(app, 'node_modules', n, 'package.json'), 'utf8'));
  const repo = typeof p.repository === 'string' ? p.repository : p.repository?.url || '';
  return { name: n, version: p.version, license: p.license || (p.licenses || []).map((x) => x.type || x).join(' OR '), repo: repo.replace(/^git\+/, '').replace(/\.git$/, '') };
}).sort((a, b) => a.name.localeCompare(b.name));

/* ---------- フォントのライセンスの全文 ---------- */
mkdirSync(join(out, 'fonts'), { recursive: true });
for (const n of names.filter((n) => n.startsWith('@fontsource'))) {
  const f = join(app, 'node_modules', n, 'LICENSE');
  if (existsSync(f)) writeFileSync(join(out, 'fonts', n.split('/')[1] + '-OFL.txt'), readFileSync(f));
}

/* ---------- 書き出し ---------- */
const cell = (s) => String(s || '').replace(/\|/g, '\\|');
let md = `# 使っているライブラリのライセンスの一覧

このファイルは \`apps/editor/scripts/thirdParty.mjs\` で自動で作っています。手で書き換えないでください。
それぞれのライセンスの全文は、各パッケージのリポジトリ、または crates.io・npm の配布物に含まれています。
「A OR B」は、どちらかを選べるライセンスです。

## npm のパッケージ（アプリに入るもの）

| パッケージ | バージョン | ライセンス | リポジトリ |
|---|---|---|---|
`;
for (const p of npm) md += `| ${cell(p.name)} | ${p.version} | ${cell(p.license)} | ${cell(p.repo)} |\n`;
md += `
## Rust のクレート（${crates.length} 個）

| クレート | バージョン | ライセンス | リポジトリ |
|---|---|---|---|
`;
for (const p of crates) md += `| ${cell(p.name)} | ${p.version} | ${cell(p.license || (p.license_file ? 'ファイル：' + p.license_file.split('/').pop() : ''))} | ${cell(p.repository)} |\n`;
writeFileSync(join(out, 'libraries.md'), md);
console.log(`libraries.md：npm ${npm.length} 個、Rust ${crates.length} 個`);
