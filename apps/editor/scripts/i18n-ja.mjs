// アプリの画面に出る日本語を 1 つのファイル（ja.json）にまとめる・直したものを画面のソースに書き戻す。
//   node scripts/i18n-ja.mjs export <書き出す ja.json>        … アプリごとに「今の文字 → 今の文字」を書き出す
//   node scripts/i18n-ja.mjs apply <直した ja.json> [--dry]   … 値を直した項目だけ、ソースの文字を書きかえる（--dry は書かずに件数だけ）
// 対象：Matsuko Editor（src/ui・src/core・index.html・web.html）、Yahibo Studio（src/portal）、Yahibo Media Browser（src/media）、
//       Scenario Writer（リポジトリ直下の src/yahibo-scenario-writer.html・src/scenario）、デスクトップ版（src-tauri/src の Rust）
// 切り分けは i18n-extract.mjs と同じ（文字列の中の HTML のタグで切り、title・aria-label・placeholder などの値は別の項目にする）。
// いくつかのアプリで同じ文字を使っているときは「共通」に入れる（直すと、どのアプリでも変わる）。
// 辞書（src/locales/*.json）のキーも、新しい文字に変える。
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '..', '..');
const JA = /[\u3040-\u30ff\u3400-\u9fff]/;
const SHARED = '共通';

function files(d, re, withTests) {
  if (!existsSync(d)) return [];
  return readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? files(p, re, withTests) : re.test(f) && (withTests || !/\.test\.(ts|js)$/.test(f)) ? [p] : [];
  });
}
const TS = /\.(ts|js)$/;
export const GROUPS = [
  ['Matsuko Editor', [...files(join(root, 'src/ui'), TS), ...files(join(root, 'src/core'), TS), join(root, 'index.html'), join(root, 'web.html')]],
  ['Yahibo Studio', [...files(join(root, 'src/portal'), TS), join(root, 'portal.html'), join(root, 'portal-web.html')]],
  ['Yahibo Media Browser', [...files(join(root, 'src/media'), TS), join(root, 'media.html'), join(root, 'media-web.html')]],
  ['Scenario Writer', [join(repo, 'src/yahibo-scenario-writer.html'), ...files(join(root, 'src/scenario'), TS)]],
  ['デスクトップ版（メニュー・エラーなど）', files(join(root, 'src-tauri/src'), /\.rs$/)],
  ['アプリ共通の部品（メニューバー・チーム・絵コンテとボードの描く画面）', ['shell', 'team', 'draw', 'board'].flatMap((d) => files(join(root, 'src', d), TS))],
  // 隣に置いた別のリポジトリ（あるときだけ）
  ['Shigoro', files(join(repo, '..', 'yahibostudio_shigoro', 'src'), TS).concat(join(repo, '..', 'yahibostudio_shigoro', 'index.html'))],
  ['サーバーからのメッセージ', [...['functions', 'collab/client', 'collab/shared', 'collab/worker/src'].flatMap((d) => files(join(repo, '..', 'YahiboStudio', d), TS)), ...['team', 'sw-cloud', 'play-sw'].map((n) => join(repo, '..', 'YahiboStudio', 'public', n + '.js'))]],
].map(([n, l]) => [n, l.filter(existsSync)]);

/* データとして保存したり、サーバー（YahiboStudio の functions）と比べたりしている文字。画面の文字として直すと、
   前のプロジェクト・メンバーの役割・設定が読めなくなるので、書き出しにも書き戻しにも入れない（表示だけ変えるには、コードで別に表示用の文字を持つ） */
const KEEP = new Set([
  // 素材の種類・テイクの状態・クリップの種類（プロジェクトファイルに入る）
  '映像', '音声', '画像', 'その他', '採用', '保留', '不採用', 'テイク', '台本',
  // テロップの文字の大きさ（c.sz）
  '小', '中', '大',
  // メンバーの役割（サーバーの functions/api と、保存したメンバーの記録で使う）
  '管理者', '講師・ディレクター', '企画担当', '台本担当', '素材担当', '編集担当', '音声担当', '確認担当', '閲覧者', 'ゲスト',
  // 比べるのに使っている文字（キーの割り当て・書き出しの範囲・日付のまとめ・言語の名前）
  'オーディオ', 'イン点〜アウト点', '今日', '昨日', '日本語',
  // 正規表現で読み取っている文字（時間の「秒」・マーカーの名前・ナレーションのトラック・見本のプロジェクト）
  '秒', 'マーカー', 'ナレーション', '地元商店街',
]);
const unesc = (s) => s.replace(/\\n/g, '\n').replace(/\\(['"\\`])/g, '$1').replace(/&amp;/g, '&');
const esc = (s, q) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').split(q).join('\\' + q);
const AN = '(?:title|aria-label|placeholder|label|alt)';
const ATTR = new RegExp('(\\b' + AN + '=\\\\?")([^"\\\\]*)(\\\\?"|$)', 'g');
/* 文字列の中を、タグ（端で切れたものも）・title などの値・それ以外の文字に分ける */
const TOK = new RegExp('(<[^>]*>|<[^>]*$|^[^<]*>)|(\\b' + AN + '=\\\\?")([^"\\\\]*)(\\\\?"|$)|([\\s\\S]+?)(?=\\b' + AN + '=\\\\?"|<|$)', 'g');

/* 文字列の中身 body（引用符 q）を切れ端に分けて、切れ端ごとに vis(文字) → 新しい文字 を呼ぶ */
function part(p, q, vis) {
  const mm = /^(\s*)([\s\S]*?)(\s*)$/.exec(p);
  const key = unesc(mm[2]);
  if (!key || !JA.test(key) || KEEP.has(key) || /\d\.\d+,\d+\.\d|=\"|\)\{|\);|^bgm se me /.test(key)) return p;
  const nk = vis(key);
  return nk === key ? p : mm[1] + esc(nk, q) + mm[3];
}
function body(b, q, vis) {
  // 前の文字列から続く title などの値の終わり（'から" style="…' の「から」）
  const lead = /^([^"\\<>=]+)(\\?"(?:\s+[\w-]+=|\s*\/?>|\s*$)[\s\S]*)$/.exec(b);
  if (lead && JA.test(lead[1])) return part(lead[1], q, vis) + body(lead[2], q, vis);
  return b.replace(TOK, (m, tag, a1, v, a3, text) => {
    if (tag != null) return tag.replace(ATTR, (mm, x1, x, x3) => x1 + part(x, q, vis) + x3);
    if (a1 != null) return a1 + part(v, q, vis) + a3;
    return text != null ? part(text, q, vis) : m;
  });
}
/* JavaScript・TypeScript：構文を読み、文字列だけを取り出す（コメント・正規表現・プログラムは触らない）。
   `…${式}…` は、タグがなく、式の中にも日本語がなければ 1 つの文としてそのまま扱う。それ以外は、文字の切れ端ごとに分けて、式の中も見る */
function js(s, vis) {
  const src = ts.createSourceFile('x.ts', s, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS), out = [];
  const put = (a, b, q) => { const o = s.slice(a, b), n = JA.test(o) ? body(o, q, vis) : o; if (n !== o) out.push([a, b, n]); };
  const walk = (n) => {
    if (ts.isStringLiteral(n)) { const a = n.getStart(src); return put(a + 1, n.end - 1, s[a]); }
    if (ts.isNoSubstitutionTemplateLiteral(n)) return put(n.getStart(src) + 1, n.end - 1, '`');
    if (ts.isTemplateExpression(n)) {
      const a = n.getStart(src) + 1, b = n.end - 1, x = s.slice(a, b);
      if (!/[<>]/.test(x) && !/['"`]/.test(x.replace(/\('[\w.-]*'\)/g, '')) && !n.templateSpans.some((t) => JA.test(t.expression.getText(src)))) return put(a, b, '`');
      put(a, n.head.end - 2, '`');
      for (const t of n.templateSpans) { walk(t.expression); put(t.literal.getStart(src) + 1, t.literal.end - (t.literal.kind === ts.SyntaxKind.TemplateTail ? 1 : 2), '`'); }
      return;
    }
    ts.forEachChild(n, walk);
  };
  walk(src);
  let r = '', at = 0;
  for (const [a, b, n] of out.sort((x, y) => x[0] - y[0])) { r += s.slice(at, a) + n; at = b; }
  return r + s.slice(at);
}
// ビルドで入れた部分（「drawJs」などの印で囲んだところ）は触らない。元のファイルを直して、ビルドし直す
const GEN = /\/\*(\w+(?:Css|Js))\*\/[\s\S]*?\/\*\/\1\*\//g;
function noGen(s, fn) { const keep = []; return fn(s.replace(GEN, (m) => `/*gen${keep.push(m) - 1}gen*/`)).replace(/\/\*gen(\d+)gen\*\//g, (_, i) => keep[i]); }
/* .join("…") は、保存するフォルダー・ファイルの名前なので触らない（変えると、前に保存したものが見つからなくなる） */
/* Rust：コメントは飛ばし、"…" の文字列だけ（'a' の文字やライフタイムは文字列として扱わない） */
function rs(s, vis) {
  return s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|r#*"[\s\S]*?"#*|\.join\("[^"]*"\)|'(?:[^'\\\n]|\\.)'|"((?:[^"\\]|\\[\s\S])*)"/g, (m, b) => {
    if (b == null) return m;
    // 画面に入れる JavaScript を書いた文字列は、その中の '…' だけを項目にする
    if (/function|\{\{|;\\?\n/.test(b)) return '"' + b.replace(/'([^'\\\n]*)'/g, (mm, v) => "'" + part(v, "'", vis) + "'") + '"';
    return '"' + part(b, '"', vis) + '"';
  });
}
/* HTML：<script> の中は JavaScript として、<style> とコメントはそのまま、それ以外はタグの外の文字と title などの値 */
function html(s, vis) {
  return s.replace(/<!--[\s\S]*?-->|<style\b[\s\S]*?<\/style>|(<script\b(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)|(<[^>]*>)|([^<]+)/g, (m, so, code, sc, tag, text) => {
    if (code != null) return so + js(code, vis) + sc;
    if (tag != null) return tag.replace(/(\b(?:title|aria-label|placeholder|label|alt|content)=")([^"]*)(")/g, (mm, a1, v, a3) => a1 + part(v, '"', vis) + a3);
    if (text != null) return part(text, '"', vis);
    return m;
  });
}
function visit(f, s, vis) { return f.endsWith('.html') ? noGen(s, (x) => html(x, vis)) : f.endsWith('.rs') ? rs(s, vis) : js(s, vis); }

const [cmd, path, ...rest] = process.argv.slice(2);
if (!/^(export|apply)$/.test(cmd || '') || !path) {
  console.error('使い方：node scripts/i18n-ja.mjs export <ja.json>  ／  node scripts/i18n-ja.mjs apply <ja.json> [--dry]');
  process.exit(1);
}
if (cmd === 'export') {
  const where = new Map();
  for (const [g, list] of GROUPS) for (const f of list) visit(f, readFileSync(f, 'utf8'), (k) => {
    if (!where.has(k)) where.set(k, new Set());
    where.get(k).add(g);
    return k;
  });
  const out = {
    _readme: [
      'Yahibo Studio のアプリの画面に出る文の一覧です。',
      '直すのは「:」の右の文だけです。左の文（今の文）は変えないでください。直さない項目は、そのままで構いません。',
      '「共通」は、いくつかのアプリで同じ文を使っているものです。直すと、どのアプリでも変わります。',
      '{0}・{1}・{}・{e}・{name} のような { } の部分には、名前や数字が入ります。そのまま残してください。',
      '文の端が切れているもの（「 を開きました」など）は、前後に名前などが入る文の一部です。',
      '${…} の部分にも、名前や数字が入ります。{ } の中も含めて、そのまま残してください。',
      '\\n は改行です。',
      '「_変えられない文」は、データとして保存している文です。ここを直しても変わりません（変えたいときは、別に相談してください）。',
    ],
    _変えられない文: [...KEEP],
  };
  const groups = [SHARED, ...GROUPS.map((x) => x[0])];
  for (const g of groups) out[g] = {};
  const keys = [...where.keys()].sort((a, b) => a.localeCompare(b, 'ja'));
  for (const k of keys) { const s = where.get(k); out[s.size > 1 ? SHARED : [...s][0]][k] = k; }
  writeFileSync(path, JSON.stringify(out, null, 2) + '\n');
  console.log(groups.map((g) => `${g} ${Object.keys(out[g]).length}`).join('、') + `（合計 ${keys.length}）`);
} else {
  const dry = rest.includes('--dry');
  const J = JSON.parse(readFileSync(path, 'utf8'));
  const fix = {};
  for (const [g, d] of Object.entries(J)) {
    if (g.startsWith('_') || !d || typeof d !== 'object' || Array.isArray(d)) continue;
    for (const [k, v] of Object.entries(d)) if (typeof v === 'string' && v && v !== k) {
      if (KEEP.has(k)) { console.log('データとして使っている文字なので、直さない：' + k); continue; }
      fix[k] = v;
    }
  }
  const hits = Object.fromEntries(Object.keys(fix).map((k) => [k, 0]));
  let changed = 0;
  // テスト（*.test.ts）の中の文字も同じように直す（画面の文字を確かめているテストが、直したあとも合うように）
  const tests = files(join(root, 'src'), /\.test\.ts$/, true);
  for (const f of [...GROUPS.flatMap((x) => x[1]), ...tests]) {
    const s0 = readFileSync(f, 'utf8');
    const s = visit(f, s0, (k) => (k in fix ? (hits[k]++, fix[k]) : k));
    if (s !== s0) { changed++; if (!dry) writeFileSync(f, s); console.log('書きかえ：' + relative(repo, f)); }
  }
  for (const f of readdirSync(join(root, 'src/locales'))) {
    const p = join(root, 'src/locales', f), d = JSON.parse(readFileSync(p, 'utf8')), o = {};
    for (const [k, v] of Object.entries(d)) { const nk = fix[k] ?? k; o[nk] = o[nk] || v; }
    if (!dry) writeFileSync(p, JSON.stringify(o, null, 1) + '\n');
  }
  const miss = Object.keys(hits).filter((k) => !hits[k]);
  console.log(`直す項目 ${Object.keys(fix).length}、書きかえたファイル ${changed}` + (dry ? '（--dry：書いていない）' : ''));
  if (miss.length) console.log('見つからなかった項目：\n' + miss.map((k) => '  ' + k).join('\n'));
}
