// 「チームの管理」の画面（src/team/）を、Scenario Writer で使う 1 つの JavaScript（リポジトリ直下の src/team-ui.js）にする。
// このファイルは生成物。サイトの同期が /team-ui.js に置く（YahiboStudio の sync.yml・wrap-scenario.mjs）
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const r = await build({ root, configFile: false, logLevel: 'error', publicDir: false, build: { write: false, minify: true, target: 'es2020', lib: { entry: join(root, 'src/team/sw.ts'), formats: ['iife'], name: 'YswTeamUi' } } });
const code = (Array.isArray(r) ? r[0] : r).output.find((x) => x.type === 'chunk').code;
writeFileSync(join(root, '..', '..', 'src', 'team-ui.js'), '/* 生成物：YahiboStudioApp の apps/editor/src/team/ から npm run build:web で作る */\n' + code);
console.log(`build-team: src/team-ui.js（${Math.round(code.length / 1024)} KB）`);

// 描き直してもスクロールの位置を保つ部品（src/core/keepScroll.ts）を、Scenario Writer の HTML に書き込む
const { transform } = await import('esbuild');
const ks = (await transform(readFileSync(join(root, 'src/core/keepScroll.ts'), 'utf8'), { loader: 'ts', format: 'iife', globalName: 'YKS', minify: true, target: 'es2020' })).code.trim();
const swp = join(root, '..', '..', 'src', 'yahibo-scenario-writer.html'), sw = readFileSync(swp, 'utf8'), re = /\/\*keepScroll\*\/[\s\S]*?\/\*\/keepScroll\*\//;
if (!re.test(sw)) throw new Error('Scenario Writer に keepScroll を書き込む場所が見つかりません');
const next = sw.replace(re, () => '/*keepScroll*//* 生成物：apps/editor/src/core/keepScroll.ts */' + ks + 'var keepScroll=YKS.keepScroll,flushScroll=YKS.flushScroll;/*/keepScroll*/');
if (next !== sw) writeFileSync(swp, next);
