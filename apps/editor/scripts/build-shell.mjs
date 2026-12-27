// 共通の画面（src/shell/）の CSS を Matsuko Editor の CSS から作り、Scenario Writer の HTML に部品を書き込む。
// Shigoro に写すとき：node scripts/build-shell.mjs --to ../../../yahibostudio_shigoro/src/shell
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';
import postcss from 'postcss';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = join(root, 'src/shell');
const src = postcss.parse(['styles.css', 'skinFlat.css'].map((f) => readFileSync(join(root, 'src/ui', f), 'utf8')).join('\n'));
const own = /\.(fdg|fd-[a-z0-9]|npd|npan|np-|npl|nptab|npg|npc|npr|npf|npnote|npth|npp|npz)/;
src.walkRules((r) => {
  if (r.parent?.type === 'atrule' && /keyframes/.test(r.parent.name)) return;
  const L = r.selectors.filter((s) => own.test(s) && !/phone|dlgNo|impNo/.test(s) && !/\.ov /.test(s)); if (L.length) r.selectors = L; else r.remove();
});
src.walkAtRules((a) => { if (/keyframes/.test(a.name) ? a.params !== 'npCard' : a.nodes && !a.nodes.some((n) => n.type === 'rule')) a.remove(); });
src.walkComments((c) => c.remove());
const css = readFileSync(join(dir, 'base.css'), 'utf8') + '/* ここから下は Matsuko Editor の styles.css・skinFlat.css から取り出したもの */\n' + src.nodes.map(String).join('\n').replace(/\n{2,}/g, '\n').trim() + '\n';
const put = (p, s) => { let o = ''; try { o = readFileSync(p, 'utf8'); } catch { /* はじめて */ } if (o !== s) writeFileSync(p, s); };
put(join(dir, 'shell.gen.css'), css);

const to = process.argv.indexOf('--to');
if (to > 0) {
  const out = resolve(process.argv[to + 1]), at = execSync('git log -1 --format=%h -- apps/editor/src/shell', { cwd: join(root, '../..') }).toString().trim(), note = `/* 写し：YahiboStudioApp の apps/editor/src/shell（${at || '未コミット'}）。ここでは直さず、元を直して build-shell.mjs --to で写す */\n`;
  mkdirSync(out, { recursive: true }); put(join(out, 'shell.css'), note + css); put(join(out, 'shell.ts'), note + readFileSync(join(dir, 'shell.ts'), 'utf8'));
  console.log('build-shell: ' + out);
}
const js = (await transform(readFileSync(join(dir, 'shell.ts'), 'utf8'), { loader: 'ts', format: 'iife', globalName: 'YSH', minify: true, target: 'es2020' })).code.trim();
const min = (await transform(css, { loader: 'css', minify: true })).code.trim();
const p = join(root, '..', '..', 'src', 'yahibo-scenario-writer.html'), s = readFileSync(p, 'utf8'), a = /\/\*shellCss\*\/[\s\S]*?\/\*\/shellCss\*\//, b = /\/\*shellJs\*\/[\s\S]*?\/\*\/shellJs\*\//;
const dc = /\/\*drawCss\*\/[\s\S]*?\/\*\/drawCss\*\//, dj = /\/\*drawJs\*\/[\s\S]*?\/\*\/drawJs\*\//;
if (!a.test(s) || !b.test(s) || !dc.test(s) || !dj.test(s)) throw new Error('Scenario Writer に部品を書き込む場所が見つかりません');
// 絵コンテを描く画面（src/draw/）とボード（src/board/）
const djs = (await build({ entryPoints: [join(root, 'src/draw/draw.ts')], bundle: true, write: false, format: 'iife', globalName: 'YSD', minify: true, target: 'es2020', charset: 'utf8' })).outputFiles[0].text.trim();
const dcss = (await transform(readFileSync(join(root, 'src/draw/draw.css'), 'utf8') + readFileSync(join(root, 'src/board/board.css'), 'utf8'), { loader: 'css', minify: true })).code.trim();
put(p, s.replace(a, () => '/*shellCss*//* 生成物：apps/editor/src/shell/ */' + min + '/*/shellCss*/').replace(b, () => '/*shellJs*//* 生成物：apps/editor/src/shell/shell.ts */' + js.replace(/<\/script/g, '<\\/script') + '/*/shellJs*/')
  .replace(dc, () => '/*drawCss*//* 生成物：apps/editor/src/draw/ */' + dcss + '/*/drawCss*/').replace(dj, () => '/*drawJs*//* 生成物：apps/editor/src/draw/ */' + djs.replace(/<\/script/g, '<\\/script') + '/*/drawJs*/'));
console.log(`build-shell: css ${Math.round(min.length / 1024)} KB・js ${Math.round(js.length / 1024)} KB・絵コンテとボードの画面 ${Math.round((djs.length + dcss.length) / 1024)} KB`);
