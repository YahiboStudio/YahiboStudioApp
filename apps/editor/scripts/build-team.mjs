// 「チームの管理」の画面（src/team/）を、Scenario Writer で使う 1 つの JavaScript（リポジトリ直下の src/team-ui.js）にする。
// このファイルは生成物。サイトの同期が /team-ui.js に置く（YahiboStudio の sync.yml・wrap-scenario.mjs）
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const r = await build({ root, configFile: false, logLevel: 'error', publicDir: false, build: { write: false, minify: true, target: 'es2020', lib: { entry: join(root, 'src/team/sw.ts'), formats: ['iife'], name: 'YswTeamUi' } } });
const code = (Array.isArray(r) ? r[0] : r).output.find((x) => x.type === 'chunk').code;
writeFileSync(join(root, '..', '..', 'src', 'team-ui.js'), '/* 生成物：YahiboStudioApp の apps/editor/src/team/ から npm run build:web で作る */\n' + code);
console.log(`build-team: src/team-ui.js（${Math.round(code.length / 1024)} KB）`);
