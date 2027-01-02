// @ts-nocheck
/* 書き出しのプリセット（組み込みの 4 つ＋自分のもの）と、「詳しい設定」の画面（計画：export-preset-plan.md）。
   自分のプリセットは、この PC（ブラウザ）の localStorage だけに保存する。プロジェクトの形は変えない */
import { D } from './data';
import { S } from './state';
import { A, btn, h, ibtn, ph, sel } from './util';
import { HOST } from './desktop';
import { draw } from './render';
import { ask, toast } from './menus';
import { AM, VM, estBits, num, presetX, saveJob, supported, xFmt, xTile, dropModern } from './exporter';
import { ENC_NAMES, encFits, cleanName, cleanSet, freeName, fromFile, levelsFor, sameSet, toFile, tuneKeys, useTune } from '../core/exportTune';

var KEY = 'matsuko.xpresets', MY = load(), ENC = null;
function load() { try { var L = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(L) ? L.filter(function (p) { return p && p.id && cleanName(p.n); }).map(function (p) { return { id: String(p.id), n: cleanName(p.n), x: cleanSet(p.x) }; }) : []; } catch (e) { return []; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(MY)); return true; } catch (e) { toast('プリセットを保存できませんでした。空き容量を確かめてください'); return false; } }
var nb = function () { return D.presets.length; }, mine = function (i) { return MY[i - nb()]; };
export function presetName() { var p = mine(S.preset) || D.presets[S.preset] || D.presets[0]; return p.n; }

/** 自分のプリセットの設定。この環境で使えない形式なら null */
function mineX(p) {
  var x = cleanSet(p.x), L = supported(x.audio ? AM : VM), f = L.filter(function (q) { return q[0] === x.fmt; })[0] || L.filter(function (q) { return q[3] === x.tile; })[0];
  return f && { fileAuto: true, res: x.res, fps: x.fps, br: x.br, au: x.au, audio: x.audio, fmt: f[0], lufs: x.lufs, tune: x.tune };
}
/** 今の設定を、プリセットに入れる形にする */
function nowSet() { var x = S.x; return cleanSet(Object.assign({}, x, { audio: !!x.audio, tile: xTile(), lufs: x.lufs || 'そのまま', tune: x.tune || {} })); }
function setOf(i) { var p = mine(i); if (p) { var m = mineX(p); return m && Object.assign({}, p.x, { fmt: m.fmt, tile: nowSet().tile }); } var b = presetX(i); return Object.assign({}, b, { tile: nowSet().tile }); }
function changed() { var s = setOf(S.preset); return !!s && !sameSet(s, nowSet()); }
export function pickPreset(i) {
  i = +i; var p = mine(i), o = S.x, x = p ? mineX(p) : presetX(i); if (!x) { toast('この環境では使えない形式のプリセットです'); return; }
  if (p) x.file = o && o.file;
  S.preset = i; if (o) { x.range = o.range; x.crTxt = o.crTxt; if (o.fileAuto === false) { x.fileAuto = false; x.file = o.file; } }
  S.x = x; draw();
}
/** まとめてキューに追加する画面で使う：[番号, 名前, 説明, この環境で使えるか] */
export function presetList() { return D.presets.map(function (p, i) { return [i, p.n, p.d, true]; }).concat(MY.map(function (p, i) { return [nb() + i, p.n, desc(p.x), !!mineX(p)]; })); }
/** プリセットの設定（書き出しの画面の S.x と同じ形） */
export function presetSet(i) { var p = mine(i); return p ? mineX(p) : presetX(i); }
/** ファイル名のもとに使う、プリセットの名前（defFile に渡す） */
export function presetFile() { var p = mine(S.preset); return p ? { file: '地元商店街_' + p.n } : D.presets[S.preset] || D.presets[0]; }
function desc(x) { var t = x.fmt.split('（')[0] || x.tile.toUpperCase(); return x.audio ? t + '　' + (/WAV/.test(t) ? '無圧縮' : x.au) : t + '　' + x.res + '　' + x.fps; }
export function presetPanel() {
  var ch = changed(), row = function (i, n, d, me, off) {
    var on = S.preset === i;
    return '<div class="li xpr' + (on ? ' selr' : '') + '" role="button" tabindex="0"' + (off ? ' aria-disabled="true"' : '') + A('preset', i) + '><div class="n">' + h(n) + (on && ch ? '<span class="t2">（変更あり）</span>' : '') + '</div><div class="t2 d">' + h(off ? 'この環境では使えません' : d) + '</div></div>' +
      (on || off ? '<div class="xpb">' + (me ? (on && ch ? ibtn('save', '上書き保存', 'xpSave') : '') + ibtn('pen', '名前を変更', 'xpName') + ibtn('up', '上へ', 'xpUp') + ibtn('down', '下へ', 'xpDown') + ibtn('file', 'ファイルに書き出す', 'xpFile') : '') + (off ? '' : ibtn('dup', '複製', 'xpDup')) + (me ? ibtn('trash', '削除', 'xpDel') : '') + '</div>' : '').replace(/data-a="(xp\w+)"/g, 'data-a="$1" data-v="' + i + '"');
  };
  return '<div class="pn l" style="width:280px">' + ph('書き出しプリセット（用途別）') + '<div class="scroll">' + D.presets.map(function (p, i) { return row(i, p.n, p.d); }).join('') +
    MY.map(function (p, i) { return row(nb() + i, p.n, desc(p.x), true, !mineX(p)); }).join('') +
    '<div style="padding:14px;display:grid;gap:8px">' + btn('＋ プリセットを追加', 'xpAdd') + btn('ファイルから読み込む…', 'xpLoad') + '</div></div></div>';
}
/* 名前を決める小さな画面 */
function nameDlg(title, val, ok, fn) {
  var d = document.getElementById('dlg');
  d.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgT"><h2 id="dlgT">' + h(title) + '</h2><label class="t2" for="xpN">名前</label><input class="inp" id="xpN" maxlength="60" style="width:100%;margin:6px 0 18px" value="' + h(val) + '"><div class="row" style="gap:8px;justify-content:flex-end">' + btn('キャンセル', 'dlgNo', '', 'sec') + btn(ok, 'xpNameOk', '', 'pri') + '</div></div>';
  d.hidden = false; nameDlg.fn = fn; var i = document.getElementById('xpN'); i.focus(); i.select();
  i.onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); XP_ACT.xpNameOk(); } };
}
var names = function (but) { return MY.filter(function (p) { return p !== but; }).concat(D.presets).map(function (p) { return p.n; }); };
function add(n, x, at) { var p = { id: 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), n: freeName(n, names()), x: cleanSet(x) }; MY.splice(at == null ? MY.length : at, 0, p); return save() ? p : (MY.splice(MY.indexOf(p), 1), null); }
function move(v, d) { var i = +v - nb(), j = i + d; if (!MY[i] || !MY[j]) return; var cur = mine(S.preset), t = MY[i]; MY[i] = MY[j]; MY[j] = t; save(); if (cur) S.preset = nb() + MY.indexOf(cur); draw(); }
export var XP_ACT = {
  xpAdd: function () {
    if (xTile() === 'dvd' || xTile() === 'iso') { toast('DVD の設定は、プリセットに保存できません'); return; }
    nameDlg('プリセットを追加', freeName('プリセット', names()), '追加', function (n) { if (add(n, nowSet())) { S.preset = nb() + MY.length - 1; draw(); toast('今の設定を「' + mine(S.preset).n + '」として保存しました'); } });
  },
  xpNameOk: function () { var i = document.getElementById('xpN'), n = cleanName(i && i.value), f = nameDlg.fn; if (!n) { toast('名前を入力してください'); return; } document.getElementById('dlg').hidden = true; nameDlg.fn = null; if (f) f(n); },
  xpSave: function (v) { var p = mine(+v); if (!p) return; var was = p.x; p.x = nowSet(); if (save()) toast('「' + p.n + '」を上書き保存しました'); else p.x = was; draw(); },
  xpName: function (v) { var p = mine(+v); if (p) nameDlg('名前を変更', p.n, '変更', function (n) { p.n = freeName(n, names(p)); save(); draw(); }); },
  xpDup: function (v) { var i = +v, p = mine(i), q = add(p ? p.n : D.presets[i].n, S.preset === i ? nowSet() : p.x, p ? i - nb() + 1 : null); if (q) { S.preset = nb() + MY.indexOf(q); draw(); } },
  xpUp: function (v) { move(v, -1); }, xpDown: function (v) { move(v, 1); },
  xpFile: function (v) { var p = mine(+v); if (!p) return; var b = new Blob([toFile(p)], { type: 'application/json' }), u = URL.createObjectURL(b); saveJob({ n: p.n.replace(/[\\/:*?"<>|]/g, '_') + '.json', blob: b, url: u }); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); },
  xpDel: function (v) { var p = mine(+v); if (p) ask('プリセットを削除しますか', '「' + p.n + '」を削除します。元に戻せません。', '削除', function () { var cur = mine(S.preset); MY = MY.filter(function (q) { return q !== p; }); save(); if (cur === p) { S.preset = 0; pickPreset(0); } else { if (cur) S.preset = nb() + MY.indexOf(cur); draw(); } }); },
  xpLoad: function () {
    var i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.multiple = true;
    i.onchange = function () { Promise.all([].map.call(i.files, function (f) { return f.size > 1e5 ? null : f.text().then(fromFile); })).then(function (L) {
      var ok = L.filter(Boolean), n = ok.filter(function (r) { return add(r.n, r.x); }).length; draw();
      toast(n < L.length ? (n ? n + ' 件を読み込みました。' : '') + 'プリセットのファイルではないものがありました' : n + ' 件のプリセットを読み込みました'); }); };
    i.click();
  },
  xpTune: function () { tuneOpen(); }, xpTab: function (v) { TAB = v; tuneDraw(); },
  xpReset: function () { var i = S.preset; S.x.tune = {}; var s = setOf(i); if (s) { if (!s.audio === !S.x.audio) { S.x.res = s.res; S.x.fps = s.fps; S.x.br = s.br; S.x.au = s.au; } S.x.tune = Object.assign({}, s.tune || {}); } draw(); tuneDraw(); },
};

/* ---------- 詳しい設定 ---------- */
var TAB = 'v', MOD = null;
/** 使えるエンコーダー（先頭が、自動で使うもの） */
function encs(cb) { if (!HOST || ENC) return; ENC = []; HOST.sys.encoders().then(function (L) { ENC = L || []; if (cb) cb(); }).catch(function () {}); }
/** H.265・AV1：この PC で動くエンコーダーを調べる（アプリを開いている間に 1 回だけ）。動かない形式は選べなくする */
function modern() {
  if (!HOST || MOD || !HOST.export.modern) return; MOD = [];
  HOST.export.modern().then(function (L) { MOD = L || []; dropModern(function (c) { return !MOD.some(function (e) { return encFits(c, e); }); }); draw(); }).catch(function () {});
}
function encList() { var c = codec(); return (c === 'hevc' || c === 'av1' ? MOD || [] : ENC || []).filter(function (e) { return encFits(c, e); }); }
function tuneEnc() { var e = (S.x.tune || {}).encoder; return e && encFits(codec(), e) ? e : ''; }
function autoEnc() { var c = codec(); if (c === 'hevc' || c === 'av1') return encList()[0] || ''; return (ENC || []).filter(function (e) { return !/_(nvenc|qsv|amf)$/.test(e); })[0] || ''; }
function codec() { var f = xFmt(); return f ? f[1] : ''; }
function keys() { var f = xFmt(), t = S.x.tune || {}; return HOST && f && f[1] !== 'dvd' ? tuneKeys(f[1], tuneEnc() || autoEnc(), f[2]) : []; }
function levels() { var w = String(S.x.res).split('×'); return levelsFor(+w[0] || 1920, +w[1] || 1080, num(S.x.fps) || 30); }
/** 書き出しに渡す設定（効く項目だけ） */
export function jobTune() { var t = Object.assign({}, S.x.tune); if (!tuneEnc()) delete t.encoder; if (t.rate === 'cbr' && (t.encoder || autoEnc()) === 'libsvtav1') delete t.rate; return useTune(t, keys(), levels()); }
/** 詳しい設定で変えたものがあるか・推定サイズが出せないか */
export function tuneOn() { return Object.keys(jobTune()).length; }
export function noEst() { return jobTune().rate === 'quality'; }
export function tuneBtn() { encs(function () { draw(); }); modern(); var n = tuneOn(); return '<div style="padding:8px 0 2px">' + btn('詳しい設定…' + (n ? '（' + n + ' 項目を変更）' : ''), 'xpTune', '', '', '', 'width:100%') + '</div>'; }
function tuneOpen() { encs(tuneDraw); TAB = S.x.audio ? 'a' : 'v'; tuneDraw(true); }
/* 1 行：名前・入力・説明 */
function row(n, c, d) { return '<div class="xtr"><span>' + n + '</span><div>' + c + '</div><small class="t2">' + (d || '') + '</small></div>'; }
function pick(k, opts, cur) { return '<select class="inp" data-xt="' + k + '">' + opts.map(function (o) { return '<option value="' + h(o[0]) + '"' + (String(o[0]) === String(cur == null ? '' : cur) ? ' selected' : '') + '>' + h(o[1]) + '</option>'; }).join('') + '</select>'; }
function numb(k, v, a, b, st, u) { return '<span class="row" style="gap:6px"><input class="inp" type="number" data-xt="' + k + '" value="' + v + '" min="' + a + '" max="' + b + '" step="' + st + '" style="width:96px"><span class="mu">' + u + '</span></span>'; }
function chk(k, on, l) { return '<label class="ck"><input type="checkbox" data-xt="' + k + '"' + (on ? ' checked' : '') + '> ' + l + '</label>'; }
function tuneDraw(open) {
  var d = document.getElementById('dlg'); if (!open && (d.hidden || !d.querySelector('.xtd'))) return;
  var x = S.x, t = x.tune || {}, K = keys(), on = function (k) { return K.indexOf(k) >= 0; }, c = codec(), wh = String(x.res).split('×'), raw = c === 'prores' || c === 'mjpeg' || c === 'pcm', q = on('rate') && t.rate === 'quality', o = '';
  if (TAB === 'v') {
    o += row('画面サイズ', '<span class="row" style="gap:6px"><input class="inp" type="number" data-xt="w" value="' + wh[0] + '" min="64" max="7680" step="2" style="width:84px" aria-label="幅">×<input class="inp" type="number" data-xt="h" value="' + wh[1] + '" min="64" max="7680" step="2" style="width:84px" aria-label="高さ"></span>', 'px');
    o += row('フレームレート', numb('fps', num(x.fps), 1, 120, 'any', 'fps'));
    if (on('encoder')) o += row('エンコーダー', pick('encoder', [['', '自動' + (autoEnc() ? '（' + (ENC_NAMES[autoEnc()] || autoEnc()) + '）' : '')]].concat(encList().map(function (e) { return [e, ENC_NAMES[e] || e]; }), tuneEnc() && encList().indexOf(t.encoder) < 0 ? [[t.encoder, (ENC_NAMES[t.encoder] || t.encoder) + '（この PC では使えません）']] : []), tuneEnc()), 'グラフィックボードの機能を選ぶと、速く書き出せます');
    if (on('rate')) o += row('品質の決め方', pick('rate', [['', '標準'], ['vbr', 'ビットレート（可変）'], ['cbr', 'ビットレート（固定）'], ['quality', '画質で決める']].filter(function (r) { return r[0] !== 'cbr' || (tuneEnc() || autoEnc()) !== 'libsvtav1'; }), t.rate), t.rate === 'quality' ? 'ファイルの大きさは、映像の内容で変わります' : '');
    if (q) o += row('画質', numb('quality', t.quality || 70, 1, 100, 1, '1〜100'), '大きいほどきれいで、ファイルも大きくなります');
    else if (!raw) o += row('ビットレート', numb('br', num(x.br), 0.5, 400, 0.1, 'Mbps'));
    if (on('maxRate') && t.rate === 'vbr') o += row('最大ビットレート', numb('maxRate', t.maxRate ? t.maxRate / 1e6 : '', 0.5, 400, 0.1, 'Mbps'), '空欄で、エンコーダーに任せます');
    if (on('speed')) o += row('速さと画質', pick('speed', [['fast', '速さを優先'], ['', '標準'], ['good', '画質を優先'], ['best', '最高画質（遅い）']], t.speed));
    if (on('profile')) o += row('プロファイル', pick('profile', [['', '自動'], ['baseline', 'Baseline'], ['main', 'Main'], ['high', 'High']], t.profile), '古い機器で再生できないときは、Main か Baseline にします');
    if (on('level')) { var L = levels(); o += row('レベル', pick('level', [['', '自動']].concat(L.map(function (v) { return [v, v]; })), L.indexOf(t.level) < 0 ? '' : t.level), '今の大きさとフレームレートで使えるものだけ表示します'); }
    if (on('gop')) o += row('キーフレームの間隔', numb('gop', t.gop || 2, 0.1, 20, 0.1, '秒'), '短いほど編集・早送りがしやすく、画質は下がります');
    if (on('bframes') && t.profile !== 'baseline') o += row('B フレーム', pick('bframes', [['', '自動'], [0, '0'], [1, '1'], [2, '2'], [3, '3'], [4, '4']], t.bframes), '0 にすると、対応していない機器でも再生しやすくなります');
    if (on('prores')) o += row('ProRes の種類', pick('prores', [['proxy', '422 Proxy（軽い）'], ['lt', '422 LT'], ['', '422'], ['hq', '422 HQ（高画質）']], t.prores));
    if (on('mjpeg')) o += row('画質', pick('mjpeg', [['low', '軽い'], ['', '標準'], ['high', '高画質']], t.mjpeg));
    if (on('exact')) o += row('描画方法', pick('exact', [['', '自動（速い）'], ['1', 'プレビューと同じ']], t.exact ? '1' : ''), '「プレビューと同じ」は、すべてのコマをプレビューと同じ方法で描きます。見た目が一致しますが、時間がかかります');
    if (on('tag')) o += row('色の情報', chk('tag', t.tag, 'BT.709を書き出し'), '再生ソフトによって色が変わって見えるときに使います');
  } else {
    if (c === 'pcm' || c === 'prores') o += on('bits24') ? row('ビット数', pick('bits24', [['', '16 bit'], ['1', '24 bit']], t.bits24 ? '1' : '')) : '';
    else if (c !== 'mjpeg') o += row('ビットレート', numb('au', num(x.au), 64, 512, 1, 'kbps'));
    if (on('rateHz')) o += row('サンプリング周波数', pick('rateHz', [['', 'プロジェクト設定に合わせる'], [44100, '44.1 kHz'], [48000, '48 kHz']], t.rateHz));
    if (on('mono')) o += row('チャンネル', pick('mono', [['', 'ステレオ'], ['1', 'モノラル']], t.mono ? '1' : ''));
    if (on('noFast')) o += row('Web での再生', chk('fast', !t.noFast, 'すぐに再生が始まる形にする'), '情報をファイルの先頭に置きます');
  }
  if (!HOST) o += '<p class="t2" style="margin:14px 0 0">ブラウザ版では、エンコーダーなどの細かい設定は使えません。デスクトップ版で設定できます。</p>';
  var foc = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.xt : '', sc = d.querySelector('.xtl'), top = sc ? sc.scrollTop : 0;
  d.innerHTML = '<div class="dlg xtd" role="dialog" aria-modal="true" aria-labelledby="dlgT" style="width:680px"><h2 id="dlgT">詳しい設定</h2>' +
    '<div class="seg" role="group" aria-label="設定の種類" style="margin-bottom:10px">' + (x.audio ? [['a', '音声']] : [['v', '映像'], ['a', '音声・ファイル']]).map(function (z) { return btn(z[1], 'xpTab', z[0], 's' + (TAB === z[0] ? ' on' : '')); }).join('') + '</div>' +
    '<div class="xtl">' + o + '</div><div class="row" style="gap:8px;margin-top:16px">' + btn('プリセットの値に戻す', 'xpReset', '', 'sec') + '<span class="grow"></span>' + btn('閉じる', 'dlgNo', '', 'pri') + '</div></div>';
  d.hidden = false; d.querySelector('.xtl').scrollTop = top; var f = foc && d.querySelector('[data-xt="' + foc + '"]'); if (f) f.focus(); else if (open) d.querySelector('.pri').focus();
}
function setTune(k, el) {
  var x = S.x, t = x.tune = Object.assign({}, x.tune), v = el.value, n = parseFloat(v), lim = function (a, b) { return Math.min(b, Math.max(a, n)); }, ok = isFinite(n);
  if (k === 'w' || k === 'h') { if (ok) { var wh = String(x.res).split('×'); wh[k === 'w' ? 0 : 1] = Math.round(lim(64, 7680) / 2) * 2; x.res = wh.join('×'); } }
  else if (k === 'fps') { if (ok) x.fps = +lim(1, 120).toFixed(3) + ' fps'; }
  else if (k === 'br') { if (ok) x.br = +lim(0.5, 400).toFixed(3) + ' Mbps'; }
  else if (k === 'au') { if (ok) x.au = Math.round(lim(64, 512)) + ' kbps'; }
  else if (k === 'fast') { if (el.checked) delete t.noFast; else t.noFast = true; }
  else if (k === 'tag') { if (el.checked) t.tag = true; else delete t.tag; }
  else if (k === 'bits24' || k === 'mono' || k === 'exact') { if (v) t[k] = true; else delete t[k]; }
  else if (v === '') delete t[k];
  else if (k === 'maxRate') t[k] = lim(0.5, 400) * 1e6;
  else if (k === 'gop') { t[k] = lim(0.1, 20); if (t[k] === 2) delete t[k]; }
  else if (k === 'quality') t[k] = Math.round(lim(1, 100));
  else if (k === 'bframes' || k === 'rateHz') t[k] = +v;
  else t[k] = v;
  draw(); tuneDraw();
}
document.addEventListener('change', function (e) { var k = e.target && e.target.dataset && e.target.dataset.xt; if (k) setTune(k, e.target); });
