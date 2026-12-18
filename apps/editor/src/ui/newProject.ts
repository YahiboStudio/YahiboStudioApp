// @ts-nocheck
/* ================================================================
   新規プロジェクトの画面（デスクトップ版・ブラウザ版で共通）
   左：用途の分類（動画・SNS・台本から）と、プリセットのカード。右：選んだプリセットの詳しい設定
   （名前・幅と高さ・向き・フレームレート・台本）。Scenario Writer のプロジェクト（台本）から作ることもできる
   ================================================================ */
import { emptyProject } from './project';
import { HOST, RECENT, loadOpened, openProject, saveNow } from './desktop';
import { webCreate, webList, webOpen } from './webProjects';
import { fileDlg } from './fileDialog';
import { toast } from './menus';
import { go } from './render';
import { A, btn, h } from './util';
import { FPS_OPTS } from './projectSettings';
import { chooseScript, useScript } from './scriptLink';
import { teamList, teamOk, teamUse } from './teamScript';

/* 絵（線で描く。大きさ 48） */
var SV = function (p, w) { return '<svg viewBox="0 0 48 48" width="' + (w || 48) + '" height="' + (w || 48) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
var PIC = {
  tv: '<rect x="5" y="10" width="38" height="24" rx="2"/><path d="M18 40h12M24 34v6"/><path d="M21 18l8 4-8 4z" fill="currentColor"/>',
  k4: '<rect x="4" y="9" width="40" height="26" rx="2"/><path d="M18 41h12M24 35v6"/><text x="24" y="26.5" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" stroke="none">4K</text>',
  hd: '<rect x="8" y="12" width="32" height="20" rx="2"/><path d="M19 38h10M24 32v6"/><text x="24" y="26" text-anchor="middle" font-size="9" font-weight="700" fill="currentColor" stroke="none">HD</text>',
  phone: '<rect x="14" y="4" width="20" height="40" rx="4"/><path d="M21 8h6"/><path d="M21 20l8 4-8 4z" fill="currentColor"/>',
  phone4k: '<rect x="14" y="4" width="20" height="40" rx="4"/><path d="M21 8h6"/><text x="24" y="28" text-anchor="middle" font-size="8" font-weight="700" fill="currentColor" stroke="none">4K</text>',
  phonehd: '<rect x="15" y="6" width="18" height="36" rx="4"/><path d="M21 10h6"/><text x="24" y="28" text-anchor="middle" font-size="7" font-weight="700" fill="currentColor" stroke="none">HD</text>',
  square: '<rect x="8" y="8" width="32" height="32" rx="3"/><circle cx="18" cy="18" r="3"/><path d="M10 36l10-10 6 6 5-5 9 9"/>',
  file: '<path d="M14 5h14l9 9v29H14z"/><path d="M28 5v9h9M19 24h13M19 30h13M19 36h8"/>',
  script: '<rect x="10" y="6" width="28" height="36" rx="2"/><path d="M16 14h16M16 20h16M16 26h10"/><circle cx="33" cy="35" r="6" fill="var(--bg1)"/><path d="M30.5 35h5M33 32.5v5"/>',
  folder: '<path d="M5 13a3 3 0 0 1 3-3h10l4 4h18a3 3 0 0 1 3 3v19a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z"/><path d="M5 20h38"/>',
  proj: '<rect x="5" y="10" width="38" height="28" rx="3"/><path d="M5 31h38M12 35h4M20 35h10"/><path d="M21 17l7 4-7 4z" fill="currentColor"/>',
  team: '<circle cx="18" cy="17" r="5"/><circle cx="32" cy="19" r="4"/><path d="M8 38c1-6 5-9 10-9s9 3 10 9M28 30c4 0 8 3 9 8"/>',
  land: '<rect x="6" y="14" width="36" height="20" rx="2"/>',
  port: '<rect x="14" y="6" width="20" height="36" rx="2"/>',
};
var CATS = [['recent', '最近'], ['video', '動画'], ['sns', 'SNS・スマホ'], ['script', '台本から']];
var PRESETS = {
  video: [
    { id: 'fhd', pic: 'tv', n: 'フル HD', w: 1920, h: 1080, fps: '29.97', d: 'YouTube・テレビなど、ふつうの動画' },
    { id: '4k', pic: 'k4', n: '4K', w: 3840, h: 2160, fps: '29.97', d: 'きれいに残したい動画（重い）' },
    { id: 'hd', pic: 'hd', n: 'HD', w: 1280, h: 720, fps: '29.97', d: '軽く作りたい動画' },
  ],
  sns: [
    { id: 'short', pic: 'phone', n: 'ショート動画', w: 1080, h: 1920, fps: '30', d: 'TikTok・リール・ショート（縦長）' },
    { id: 'short4k', pic: 'phone4k', n: '縦長 4K', w: 2160, h: 3840, fps: '30', d: 'きれいな縦長の動画（重い）' },
    { id: 'shorthd', pic: 'phonehd', n: '縦長 HD', w: 720, h: 1280, fps: '30', d: '軽く作りたい縦長の動画' },
    { id: 'sq', pic: 'square', n: '正方形', w: 1080, h: 1080, fps: '30', d: 'SNS の投稿（1:1）' },
  ],
};
var NP = null;

/** 新規プロジェクトの画面を開く。cat：最初に出すタブ（起動したときは 'recent'：最近使ったプロジェクト） */
export function openNewProject(cat) {
  var p = PRESETS.video[0];
  NP = { cat: cat || 'video', preset: p.id, name: '', named: false, w: p.w, h: p.h, fps: p.fps, src: null, list: null, th: {}, anim: true };
  if (NP.cat === 'recent' && !recents().length) NP.cat = 'video';
  render();
  loadThumbs();
  var i = document.getElementById('npName'); if (i) i.focus();
  loadTeam();
}
/* チームのプロジェクトの一覧を読む（ログインしているとき） */
function loadTeam() {
  if (!teamOk() || NP.list !== null) return;
  teamList().then(function (L) { if (!NP) return; NP.list = L; render(); }, function (e) { if (!NP) return; NP.list = e.message || String(e); render(); });
}
/* 最近使ったプロジェクト：デスクトップ版は最近開いたもの、ブラウザ版はこのブラウザに保存したもの（新しい順） */
function recents() {
  if (HOST) return (RECENT || []).map(function (r, i) { return { k: 'dir:' + r.dir, i: i, name: r.name, cur: !!(HOST.project.current && HOST.project.current.dir === r.dir) }; });
  return webList().map(function (e) { return { k: e.id, id: e.id, name: e.name, at: e.at, thumb: e.thumb, cur: e.cur }; });
}
function when(t) {
  if (!t) return '';
  var d = new Date(t), n = new Date(), p = function (x) { return ('0' + x).slice(-2); };
  return (d.toDateString() === n.toDateString() ? '今日 ' : (d.getMonth() + 1) + '月' + d.getDate() + '日 ') + p(d.getHours()) + ':' + p(d.getMinutes());
}
/* デスクトップ版のサムネイル（thumbs.rs） */
function loadThumbs() {
  if (!HOST || !HOST.sys || !HOST.sys.thumbGet) return;
  var keys = recents().map(function (r) { return r.k; }); if (!keys.length) return;
  HOST.sys.thumbGet(keys).then(function (m) { if (!NP || !m) return; NP.th = m; if (NP.cat === 'recent') render(); }).catch(function () { });
}
function stem(n) { return String(n || '').replace(/\.[^.]+$/, ''); }
function nameFrom(n) { if (!NP.named && n) NP.name = stem(n); }
function card(act, v, on, pic, title, sub, desc) {
  return '<button class="npc' + (on ? ' on' : '') + '"' + A(act, v) + ' aria-pressed="' + on + '"><span class="npp">' + SV(PIC[pic], 56) + '</span><b>' + h(title) + '</b><span class="npz">' + h(sub) + '</span>' + (desc ? '<span class="mu">' + h(desc) + '</span>' : '') + '</button>';
}
function render() {
  var d = document.getElementById('dlg'), grid = '';
  if (NP.cat === 'recent') {
    grid = '<button class="npc"' + A('npOpenFile', '') + '><span class="npp">' + SV(PIC.folder, 56) + '</span><b>開く…</b><span class="npz">ファイル・クラウドから</span></button>' +
      recents().map(function (r) {
        var th = r.thumb || NP.th[r.k];
        return '<button class="npc npr2' + (r.cur ? ' on' : '') + '"' + A('npOpenRecent', String(HOST ? r.i : r.id)) + ' title="' + h(r.name) + '"><span class="npth">' + (th ? '<img src="' + h(th) + '" alt="">' : SV(PIC.proj, 40)) + '</span><b>' + h(r.name || '無題のプロジェクト') + '</b><span class="npz">' + (r.cur ? '開いています' : h(when(r.at))) + '</span></button>';
      }).join('');
  } else if (NP.cat === 'script') {
    grid = card('npFile', '', NP.src && NP.src.file, 'file', NP.src && NP.src.file ? NP.src.file.name : 'ファイルから選ぶ', '.swdx・連携ファイル');
    if (!teamOk()) grid += '<p class="mu npnote">Yahibo Studio にログインすると、チームのプロジェクトからも作れます</p>';
    else if (NP.list === null) grid += '<p class="mu npnote">チームのプロジェクトを読み込んでいます…</p>';
    else if (typeof NP.list === 'string') grid += '<p class="t-er npnote">' + h(NP.list) + '</p>';
    else NP.list.forEach(function (p, i) { grid += card('npTeam', String(i), !!(NP.src && NP.src.team === p), 'team', p.name || '無題のプロジェクト', 'チーム' + ((p.roles || []).length ? '・' + p.roles.join('・') : '')); });
  } else grid = PRESETS[NP.cat].map(function (p) { return card('npPreset', p.id, NP.preset === p.id, p.pic, p.n, p.w + ' × ' + p.h); }).join('');
  var land = NP.w >= NP.h;
  d.innerHTML = '<div class="dlg npd' + (NP.anim ? ' npan' : '') + '" role="dialog" aria-modal="true" aria-labelledby="dlgT">' +
    '<div class="npl"><h2 id="dlgT">新規プロジェクト</h2><nav class="nptab" role="tablist" aria-label="用途">' +
    CATS.map(function (c) { return '<button role="tab" aria-selected="' + (NP.cat === c[0]) + '"' + A('npCat', c[0]) + '>' + c[1] + '</button>'; }).join('') + '</nav>' +
    '<div class="npg">' + grid + '</div></div>' +
    '<div class="npr"><h3>詳しい設定</h3>' +
    '<label class="npf"><span>名前</span><input class="inp" id="npName" value="' + h(NP.name) + '" placeholder="無題のプロジェクト" maxlength="80"></label>' +
    '<div class="npf2"><label class="npf"><span>幅</span><input class="inp" type="number" min="16" max="7680" step="2" data-npn="w" value="' + NP.w + '"></label>' +
    '<label class="npf"><span>高さ</span><input class="inp" type="number" min="16" max="7680" step="2" data-npn="h" value="' + NP.h + '"></label>' +
    '<div class="npf"><span>向き</span><span class="npo">' +
    '<button class="' + (land ? 'on' : '') + '"' + A('npOri', 'land') + ' aria-label="横向き" title="横向き">' + SV(PIC.land, 22) + '</button>' +
    '<button class="' + (!land ? 'on' : '') + '"' + A('npOri', 'port') + ' aria-label="縦向き" title="縦向き">' + SV(PIC.port, 22) + '</button></span></div></div>' +
    '<label class="npf"><span>フレームレート</span><select class="inp" data-np="fps">' + FPS_OPTS.map(function (f) { return '<option value="' + f + '"' + (f === NP.fps ? ' selected' : '') + '>' + f + ' fps</option>'; }).join('') + '</select></label>' +
    '<label class="npf"><span>台本（Scenario Writer）</span><select class="inp" data-npsrc>' +
    '<option value="none"' + (!NP.src ? ' selected' : '') + '>なし</option>' +
    '<option value="file"' + (NP.src && NP.src.file ? ' selected' : '') + '>' + h(NP.src && NP.src.file ? 'ファイル：' + NP.src.file.name : 'ファイルから選ぶ…') + '</option>' +
    (Array.isArray(NP.list) ? NP.list.map(function (p, i) { return '<option value="t' + i + '"' + (NP.src && NP.src.team === p ? ' selected' : '') + '>' + h('チーム：' + (p.name || '無題のプロジェクト')) + '</option>'; }).join('') : '') +
    '</select></label>' +
    '<p class="mu npnote2">設定はあとから「プロジェクト設定」で変えられます。</p>' +
    '<div class="row" style="gap:8px;justify-content:flex-end;margin-top:auto">' + btn('キャンセル', 'dlgNo', '', 'sec') + btn('作成', 'npOk', '', 'pri') + '</div></div></div>';
  d.hidden = false;
  NP.anim = false; /* 開いたとき・タブを変えたときだけ動かす */
  var i = d.querySelector('#npName');
  i.addEventListener('input', function () { NP.name = i.value; NP.named = !!i.value.trim(); });
  i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); npCreate(); } });
  var fps = d.querySelector('[data-np="fps"]'); fps.addEventListener('change', function () { NP.fps = fps.value; });
  var ss = d.querySelector('[data-npsrc]');
  ss.addEventListener('change', function () { var v = ss.value; if (v === 'none') npNoSrc(); else if (v === 'file') { render(); npFile(); } else npTeam(v.slice(1)); });
  [].forEach.call(d.querySelectorAll('[data-npn]'), function (el) { el.addEventListener('change', function () { var v = Math.round((+el.value || 0) / 2) * 2; if (v < 16 || v > 7680) { el.value = NP[el.dataset.npn]; return; } NP[el.dataset.npn] = v; NP.preset = null; render(); }); });
}
export function npOpenFile() { document.getElementById('dlg').hidden = true; NP = null; fileDlg('open'); }
export function npOpenRecent(v) {
  var cur = recents().filter(function (r) { return String(HOST ? r.i : r.id) === v; })[0];
  document.getElementById('dlg').hidden = true; NP = null;
  if (!cur || cur.cur) return;
  if (HOST) { var r = RECENT[+v]; if (r) openProject(function () { return HOST.project.openRecent(r.dir); }); return; }
  webOpen(v);
}
export function npCat(v) { NP.cat = v; NP.anim = true; render(); loadTeam(); }
export function npPreset(id) { var p = null; Object.keys(PRESETS).forEach(function (k) { PRESETS[k].forEach(function (x) { if (x.id === id) p = x; }); }); if (!p) return; NP.preset = id; NP.w = p.w; NP.h = p.h; NP.fps = p.fps; render(); }
export function npOri(v) { var land = NP.w >= NP.h; if ((v === 'land') !== land) { var t = NP.w; NP.w = NP.h; NP.h = t; NP.preset = null; } render(); }
export function npFile() { chooseScript(function (x) { if (!NP) return; NP.src = { file: x }; nameFrom(x.name); render(); }); }
export function npTeam(i) { var p = NP.list && NP.list[+i]; if (!p) return; NP.src = { team: p }; nameFrom(p.name); render(); }
export function npNoSrc() { NP.src = null; render(); }
export function npCreate() {
  if (!NP) return;
  var name = (NP.name || '').trim() || '無題のプロジェクト', np = emptyProject(), x = NP;
  np.settings = { res: x.w + '×' + x.h, fps: x.fps };
  var done = function () {
    document.getElementById('dlg').hidden = true; NP = null;
    toast('プロジェクト「' + name + '」を作成しました');
    if (x.src && x.src.file) useScript(x.src.file);
    else if (x.src && x.src.team) teamUse(x.src.team);
  };
  if (HOST) saveNow().then(function () { return HOST.project.create(name, null, np); }).then(function (o) { loadOpened(o); go('media'); done(); }).catch(function (e) { toast(String(e)); });
  else webCreate(name, np).then(function () { go('media'); done(); });
}
