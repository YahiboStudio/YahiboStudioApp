// Scenario Writer（src/yahibo-scenario-writer.html）にテーマの色を入れる。
// portal/skinVars.css（ui/styles.css から作った色）と skinSpectrum.css を、/*SKINS*/ 〜 /*SKINS-END*/ の間に書き込む。
// 色を変えたら node scripts/portalSkins.mjs のあとにこれを動かす。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const p = join(root, '../../src/yahibo-scenario-writer.html');
let s = readFileSync(p, 'utf8');
const spec = readFileSync(join(root, 'src/ui/skinSpectrum.css'), 'utf8');
const vars = readFileSync(join(root, 'src/portal/skinVars.css'), 'utf8').replace(/^\/\*[^]*?\*\/\n?/, '');
const map = readFileSync(join(root, 'src/scenario/swSkins.css'), 'utf8');
const block = '/*SKINS*/\n' + spec.trim() + '\n' + vars.trim() + '\n' + map.trim() + '\n/*SKINS-END*/';
if (s.includes('/*SKINS*/')) s = s.replace(/\/\*SKINS\*\/[^]*?\/\*SKINS-END\*\//, () => block);
else { const i = s.indexOf('</style>'); if (i < 0) throw new Error('</style> が見つかりません'); s = s.slice(0, i) + block + '\n' + s.slice(i); }
writeFileSync(p, s);
console.log('swSkins: ' + p);
