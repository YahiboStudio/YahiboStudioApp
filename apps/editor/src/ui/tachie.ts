// @ts-nocheck
// 立ち絵（PSD）：クリップごとに、表示するレイヤーを選んで合成する（docs：psd-tachie-plan.md の T1）。
// 素材のファイルは PSD のまま（ブラウザ版は IndexedDB、デスクトップ版は元のパス）。開いたあとに 1 回だけ読み、
// レイヤーの絵をメモリーにとっておく。合成した絵は、表示するレイヤーの組ごとにとっておく。
// 素材：m.psd = { w, h, L: [{ n: 名前, p: 親の番号（なければ -1）, g: グループなら 1, v: PSD で表示なら 1 }] }
// クリップ：c.psdVis = { 番号: true|false }（PSD の状態から変えたものだけ）
// 名前の決まり：先頭が「*」は、同じグループの中で 1 つだけ表示（ラジオボタン）。先頭が「!」はいつも表示（一覧に出さない）
import { ACT } from './actions';
import { M, P, C, T as TR, cEnd } from './project';
import { waveBytes, dq8 } from '../core/waveform';
import { audible } from './engine';
import { S } from './state';
import { h, tc } from './util';
import { changed, mark, IDB } from './store';
import { toast } from './menus';
import { HOST } from './desktop';
import { clearFxCache, redrawProg } from './engine';
import { draw } from './render';

var MEM = {}; // 素材の id → { st: 'load'|'ok'|'err', ly: [{cv, x, y, op}], cache: {key: canvas}, keys: [] }
var LIB = null;
function lib() { return LIB || (LIB = import('ag-psd')); }

export function isRadio(l) { return /^\*/.test(l.n); }
export function isForce(l) { return /^!/.test(l.n); }
export function label(l) { return l.n.replace(/^[*!]/, '') || 'レイヤー'; }

/* ag-psd の children を、下から上の順の 1 列にする（グループも 1 行。描くのはグループでないものだけ） */
function flatten(list, p, L, ly) {
  (list || []).forEach(function (x) {
    var i = L.length;
    L.push({ n: x.name || '', p: p, g: x.children ? 1 : 0, v: x.hidden ? 0 : 1 });
    ly.push(x.children ? null : { cv: x.canvas || null, x: x.left || 0, y: x.top || 0, op: x.opacity == null ? 1 : x.opacity });
    if (x.children) flatten(x.children, i, L, ly);
  });
}
/** PSD のデータから、素材に入れる情報（m.psd）とレイヤーの絵を作る */
export function parse(buf) {
  return lib().then(function (A) {
    var psd = A.readPsd(buf, { skipThumbnail: true, skipLinkedFilesData: true });
    var L = [], ly = [];
    flatten(psd.children, -1, L, ly);
    return { meta: { w: psd.width, h: psd.height, L: L }, ly: ly, full: psd.canvas || null };
  });
}

function blobOf(m) {
  if (HOST) return fetch(HOST.media.url(m.path)).then(function (r) { if (!r.ok) throw new Error('ファイルを読めませんでした'); return r.arrayBuffer(); });
  return IDB.get('files', m.id).then(function (b) { if (!b) throw new Error('ファイルがありません'); return b.arrayBuffer(); });
}
/* 素材のレイヤーの絵を用意する（読み終わったらプレビューを描き直す） */
function mem(m) {
  var x = MEM[m.id];
  if (x) return x;
  x = MEM[m.id] = { st: 'load', ly: [], cache: {}, keys: [] };
  blobOf(m).then(parse).then(function (r) { x.ly = r.ly; x.st = 'ok'; clearFxCache(); redrawProg(); }, function (e) { x.st = 'err'; toast('立ち絵「' + m.n + '」を読み込めませんでした：' + (e && e.message || e)); });
  return x;
}
/** レイヤーの絵を読み終えるのを待つ */
export function ready(m) {
  var x = mem(m);
  return new Promise(function (res, rej) {
    var tick = function () { if (x.st === 'ok') res(x); else if (x.st === 'err') rej(new Error('立ち絵「' + m.n + '」を読み込めませんでした')); else setTimeout(tick, 50); };
    tick();
  });
}
/* ---------- デスクトップ版の書き出し（T2） ----------
   書き出すプロジェクトの写し（proj）の中で、立ち絵のクリップを、その状態で合成した PNG の素材に差し替える。
   PNG はプロジェクトの「PSD」フォルダーに書き、同じ状態は 1 回だけ書く（PATHS にとっておく） */
var PATHS = {};
export function deskPrep(proj, fps) {
  /* 時間で表情を変えるクリップは、切り替えの位置で分ける（キーフレームは素材の秒なので、分けても同じ動きになる） */
  var out = [];
  (proj.clips || []).forEach(function (c) {
    var m = c.type === 'media' && M(c.m), K = c.psdKf;
    if (!m || !m.psd || !((K && K.length > 1) || c.lip || c.blink)) { out.push(c); return; }
    /* 1 フレームごとに表示を調べ、同じ表示が続く区間を 1 つのクリップにする */
    var len = cEnd(c) - c.start, rate = c.ms || 1, f = fps || 30, n = Math.max(1, Math.ceil(len * f - 1e-6)), segs = [], key = function (V) { return Object.keys(V).sort().map(function (k) { return k + (V[k] ? '+' : '-'); }).join(''); };
    for (var i = 0; i < n; i++) { var V = effVis(m, c, c.start + (i + 0.5) / f), k = key(V), s = segs[segs.length - 1]; if (s && s.k === k) s.b = i + 1; else segs.push({ k: k, a: i, b: i + 1, V: V }); }
    segs.forEach(function (s, j) {
      var a = s.a / f, b = Math.min(len, s.b / f), o = JSON.parse(JSON.stringify(c));
      o.id = c.id + '~e' + j; o.start = c.start + a; o.in = c.in + a * rate; o.out = c.in + b * rate; o.psdVis = s.V; delete o.psdKf; delete o.lip; delete o.blink;
      if (j) { delete o.fin; delete o.xin; delete o.xa; }
      if (j < segs.length - 1) delete o.fout;
      out.push(o);
    });
  });
  proj.clips = out;
  var L = proj.clips.filter(function (c) { var m = c.type === 'media' && M(c.m); return m && m.psd; });
  if (!L.length || !HOST) return Promise.resolve();
  var made = {};
  return L.reduce(function (pr, c) {
    var m = M(c.m);
    return pr.then(function () { return ready(m); }).then(function () {
      var cv = tachieFor(m, c), key = m.id + '|' + Object.keys(c.psdVis || {}).sort().map(function (k) { return k + (c.psdVis[k] ? '+' : '-'); }).join('');
      var id = made[key];
      if (id) { c.m = id; return; }
      var have = PATHS[key];
      return (have ? Promise.resolve(have) : new Promise(function (res, rej) { cv.toBlob(function (b) { b ? res(b) : rej(new Error('PNG にできませんでした')); }, 'image/png'); })
        .then(function (b) { return HOST.media.psdPut(m.n + '_立ち絵', b); }).then(function (p) { PATHS[key] = p; return p; }))
        .then(function (path) {
          var o = JSON.parse(JSON.stringify(proj.media.filter(function (x) { return x.id === m.id; })[0] || {}));
          o.id = m.id + '~' + Object.keys(made).length; o.path = path; o.pl = 1; o.np = 0; delete o.proxyPath; delete o.psd;
          proj.media.push(o); made[key] = o.id; c.m = o.id;
        });
    });
  }, Promise.resolve());
}
/** 読み込みで作った絵を、そのまま使う（読み直さない） */
export function remember(m, ly) { MEM[m.id] = { st: 'ok', ly: ly, cache: {}, keys: [] }; }

/** 時刻 T（タイムラインの秒）の表示の変更。c.psdKf（{t: クリップの頭からの秒, vis}）があれば、その時刻までで最後のもの（T3） */
export function visAt(c, T) {
  var K = c && c.psdKf;
  if (K && K.length) {
    var r = (T == null ? S.t.edit : T) - c.start, v = K[0].vis;
    for (var i = 0; i < K.length; i++) if (K[i].t <= r + 1e-6) v = K[i].vis;
    return v || {};
  }
  return (c && c.psdVis) || {};
}
/* ---------- 口パク・目パチ（T4） ----------
   c.lip = { g: 口のグループ, ls: [閉じ, 半開き, 開き]（レイヤーの番号。なければ -1）, tr: 音声トラック（'' は同じ時間の音声すべて）, th: しきい値（0〜1） }
   c.blink = { g: 目のグループ, ls: [開き, 半目, 閉じ], iv: 間隔（秒） } */
var WB = new WeakMap();
function bytes(w) { var b = WB.get(w); if (!b) { b = waveBytes(w); WB.set(w, b); } return b; }
/** 時刻 T の音の大きさ（実効値。0〜1）。音声トラックのクリップの波形から求める */
/** 素材の「いつもの大きい声」の大きさ（声のある所の、上から 1〜2 割目あたり）。小さく録った声でも、口が同じように開くようにする */
var REF = new WeakMap();
export function voiceRef(w) {
  var r = REF.get(w); if (r) return r; var by = bytes(w), L = [], st = Math.max(1, Math.round(0.06 * w.r));
  for (var i = 0; i < w.n; i += st) { var sq = 0, k = 0; for (var j = i; j < Math.min(w.n, i + st); j++) for (var ch = 0; ch < w.ch; ch++) { var v = by[(j * w.ch + ch) * 3 + 2] / 255; sq += v * v; k++; } var q = k ? Math.sqrt(sq / k) : 0; if (q > 0.012) L.push(q); }
  L.sort(function (a, b) { return a - b; }); r = Math.max(0.03, L.length ? L[Math.floor(L.length * 0.85)] : 1); REF.set(w, r); return r;
}
export function levelAt(tr, T, norm) {
  var lv = 0;
  P.clips.forEach(function (a) {
    if (a.type !== 'media' || T < a.start || T >= cEnd(a)) return;
    var t = TR(a.tr); if (!t || t.kind !== 'a' || (tr ? a.tr !== tr : !audible(t))) return;
    var m = M(a.m), w = m && m.wf; if (!w || !w.d) return;
    var by = bytes(w), s = a.in + (T - a.start) * (a.ms || 1), i0 = Math.max(0, Math.floor((s - 0.03) * w.r)), i1 = Math.min(w.n, Math.ceil((s + 0.03) * w.r)), sq = 0, k = 0;
    for (var i = i0; i < i1; i++) for (var ch = 0; ch < w.ch; ch++) { var r = by[(i * w.ch + ch) * 3 + 2] / 255; sq += r * r; k++; }
    var v = k ? Math.sqrt(sq / k) : 0; if (norm) v /= voiceRef(w);
    if (v > lv) lv = v;
  });
  return lv;
}
/* 目パチ：クリップの id から決まる乱数で、まばたきの時刻を決める（いつ再生しても同じになる） */
function rnd(seed, k) { var x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); }
function seedOf(id) { var s = 0; for (var i = 0; i < id.length; i++) s = (s * 31 + id.charCodeAt(i)) % 100003; return s + 1; }
function blinkStage(c, r) {
  var b = c.blink, iv = Math.max(0.5, +b.iv || 4), sd = seedOf(String(c.id).split('~')[0]), t = 0;
  for (var k = 0; k < 10000; k++) {
    t += iv * (0.6 + 0.8 * rnd(sd, k));
    if (r < t) return 0;
    var d = r - t;
    if (d < 0.05) return 1;
    if (d < 0.12) return 2;
    if (d < 0.17) return 1;
  }
  return 0;
}
function setRadio(V, m, ls, pick) {
  ls.forEach(function (i, j) { if (i >= 0 && m.psd.L[i]) V[i] = j === pick; });
  if (ls[pick] == null || ls[pick] < 0) { for (var j = pick; j >= 0; j--) if (ls[j] >= 0) { V[ls[j]] = true; break; } }
}
/** 時刻 T の表示（切り替え・口パク・目パチを入れたもの） */
export function effVis(m, c, T) {
  var V = visAt(c, T);
  if (!(c && (c.lip || c.blink))) return V;
  V = Object.assign({}, V);
  var TT = T == null ? S.t.edit : T;
  if (c.lip && c.lip.ls) { var lv = levelAt(c.lip.tr || '', TT), th = c.lip.th != null ? c.lip.th : 0.12; setRadio(V, m, c.lip.ls, lv > th * 2 ? 2 : lv > th ? 1 : 0); }
  if (c.blink && c.blink.ls) setRadio(V, m, c.blink.ls, blinkStage(c, TT - c.start));
  return V;
}
/* 名前から、口・目のグループと、閉じ・半分・開きのレイヤーを選ぶ */
function guess(m, kind) {
  var L = m.psd.L, gi = -1;
  L.forEach(function (l, i) { if (gi < 0 && l.g && (kind === 'lip' ? /口|くち|mouth/i : /目|め|eye/i).test(label(l))) gi = i; });
  if (gi < 0) return null;
  var kids = []; L.forEach(function (l, i) { if (l.p === gi && !l.g) kids.push(i); });
  var find = function (re) { var r = -1; kids.forEach(function (i) { if (r < 0 && re.test(label(L[i]))) r = i; }); return r; };
  var ls = kind === 'lip' ? [find(/ん|閉|close|むっ/i), find(/[いうえお]|半|half/i), find(/あ|開|open/i)] : [find(/開|open|普通|通常/i), find(/半|half/i), find(/閉|close|とじ|つむ|つぶ/i)];
  return { g: gi, ls: ls };
}
function groups(m) { var o = []; m.psd.L.forEach(function (l, i) { if (l.g) o.push(i); }); return o; }

/** レイヤー i を表示するか（親が非表示なら非表示） */
export function shown(m, c, i, T) {
  var L = m.psd.L, l = L[i];
  if (!l) return false;
  var V = effVis(m, c, T);
  var v = isForce(l) ? true : V[i] != null ? !!V[i] : !!l.v;
  return v && (l.p < 0 || shown(m, c, l.p, T));
}
/** 今の状態で合成した絵（まだ読み込み中なら null） */
export function tachieFor(m, c, T) {
  var x = mem(m);
  if (x.st !== 'ok') return null;
  var on = [], V = effVis(m, c, T), L = m.psd.L;
  var vis = function (i) { var l = L[i]; var v = isForce(l) ? true : V[i] != null ? !!V[i] : !!l.v; return v && (l.p < 0 || vis(l.p)); };
  L.forEach(function (l, i) { if (!l.g && x.ly[i] && x.ly[i].cv && vis(i)) on.push(i); });
  var key = on.join(',');
  var cv = x.cache[key];
  if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = m.psd.w; cv.height = m.psd.h;
  var g = cv.getContext('2d');
  on.forEach(function (i) { var y = x.ly[i]; g.globalAlpha = y.op; g.drawImage(y.cv, y.x, y.y); });
  x.cache[key] = cv; x.keys.push(key);
  if (x.keys.length > 40) delete x.cache[x.keys.shift()];
  return cv;
}

/* ---------- インスペクタ：レイヤーの木 ---------- */
export function tachieForm(c) {
  var m = M(c.m);
  if (!m || !m.psd) return '';
  var L = m.psd.L, open = S.psdOpen || (S.psdOpen = {}), V = visAt(c);
  var depth = function (i) { var d = 0; while (L[i].p >= 0) { i = L[i].p; d++; } return d; };
  var hidden = function (i) { var p = L[i].p; while (p >= 0) { if (open[m.id + ':' + p] === 0) return true; p = L[p].p; } return false; };
  var rows = '';
  /* PSD と同じく、上のレイヤーを上に表示する（下から上の並びを逆にたどる。グループは中より先に） */
  var order = [];
  var walk = function (p) { var kids = []; L.forEach(function (l, i) { if (l.p === p) kids.push(i); }); kids.reverse().forEach(function (i) { order.push(i); if (L[i].g) walk(i); }); };
  walk(-1);
  order.forEach(function (i) {
    var l = L[i];
    if (isForce(l) || hidden(i)) return;
    var own = V[i] != null ? !!V[i] : !!l.v, changedMark = V[i] != null && !!V[i] !== !!l.v;
    var radio = isRadio(l), k = m.id + ':' + i;
    rows += '<div class="tcr' + (shown(m, c, i) ? '' : ' off') + '" style="padding-left:' + (8 + depth(i) * 16) + 'px">' +
      (l.g ? '<button class="tct" aria-expanded="' + (open[k] !== 0) + '" aria-label="' + h(label(l)) + 'を' + (open[k] !== 0 ? '閉じる' : '開く') + '" data-a="tcOpen" data-v="' + h(k) + '">' + (open[k] !== 0 ? '▾' : '▸') + '</button>' : '<span class="tct"></span>') +
      '<label><input type="' + (radio ? 'radio' : 'checkbox') + '"' + (own ? ' checked' : '') + ' data-a="tcVis" data-v="' + h(c.id + '|' + i) + '"> <span' + (l.g ? ' class="g"' : '') + '>' + h(label(l)) + '</span></label>' +
      (changedMark ? '<span class="tcm" title="PSD の状態から変更しています">●</span>' : '') + '</div>';
  });
  var anim = !!(c.psdKf && c.psdKf.length), keys = '';
  if (anim) {
    var r = S.t.edit - c.start;
    keys = '<div class="tck" role="list" aria-label="表情の切り替え">' + c.psdKf.map(function (k, j) {
      var cur = r >= k.t - 1e-6 && (j === c.psdKf.length - 1 || r < c.psdKf[j + 1].t - 1e-6);
      return '<div class="tckr' + (cur ? ' on' : '') + '" role="listitem"><span>' + h(tc(c.start + k.t)) + '</span>' +
        '<button class="b s" data-a="tcGo" data-v="' + h(c.id + '|' + j) + '">移動</button>' +
        (j ? '<button class="b s" data-a="tcDel" data-v="' + h(c.id + '|' + j) + '">削除</button>' : '<span class="mu" style="font-size:11px">最初</span>') + '</div>';
    }).join('') + '</div><p class="mu" style="font-size:11px;margin:6px 0 0">表示を変えると、再生ヘッドの位置に表情の切り替えを追加します。</p>';
  }
  var any = anim ? c.psdKf.some(function (k) { return Object.keys(k.vis || {}).length; }) : !!(c.psdVis && Object.keys(c.psdVis).length);
  var opt = function (v, t, cur) { return '<option value="' + v + '"' + (+cur === v || cur === v ? ' selected' : '') + '>' + h(t) + '</option>'; };
  var layerSel = function (kind, j, cfg, nm) {
    var kids = []; L.forEach(function (l, i) { if (l.p === cfg.g && !l.g) kids.push(i); });
    return '<div class="fg"><span>' + nm + '</span><select class="inp" data-tcf="' + h(c.id + '|' + kind + '|ls' + j) + '" aria-label="' + nm + '">' + opt(-1, 'なし', cfg.ls[j]) + kids.map(function (i) { return opt(i, label(L[i]), cfg.ls[j]); }).join('') + '</select></div>';
  };
  var grpSel = function (kind, cfg) { return '<div class="fg"><span>グループ</span><select class="inp" data-tcf="' + h(c.id + '|' + kind + '|g') + '" aria-label="グループ">' + groups(m).map(function (i) { return opt(i, label(L[i]), cfg.g); }).join('') + '</select></div>'; };
  var lip = c.lip, bl = c.blink, ext = '';
  ext += '<label class="tca" style="margin-top:10px"><input type="checkbox"' + (lip ? ' checked' : '') + ' data-a="tcLip" data-v="' + h(c.id) + '"> 口パク（音声の大きさで口を動かす）</label>';
  if (lip) ext += grpSel('lip', lip) + layerSel('lip', 0, lip, '閉じ') + layerSel('lip', 1, lip, '半開き') + layerSel('lip', 2, lip, '開き') +
    '<div class="fg"><span>音声</span><select class="inp" data-tcf="' + h(c.id + '|lip|tr') + '" aria-label="音声">' + opt('', '同じ時間の音声すべて', lip.tr || '') + P.tracks.filter(function (t) { return t.kind === 'a'; }).map(function (t) { return opt(t.id, t.id + (t.name ? ' ' + t.name : ''), lip.tr || ''); }).join('') + '</select></div>' +
    '<div class="fg"><span>しきい値（%）</span><input class="inp" type="number" min="1" max="60" step="1" value="' + Math.round((lip.th != null ? lip.th : 0.12) * 100) + '" data-tcf="' + h(c.id + '|lip|th') + '" aria-label="しきい値（%）"></div>';
  ext += '<label class="tca" style="margin-top:10px"><input type="checkbox"' + (bl ? ' checked' : '') + ' data-a="tcBlink" data-v="' + h(c.id) + '"> 目パチ（まばたき）</label>';
  if (bl) ext += grpSel('blink', bl) + layerSel('blink', 0, bl, '開き') + layerSel('blink', 1, bl, '半目') + layerSel('blink', 2, bl, '閉じ') +
    '<div class="fg"><span>間隔（秒）</span><input class="inp" type="number" min="0.5" max="30" step="0.5" value="' + (bl.iv || 4) + '" data-tcf="' + h(c.id + '|blink|iv') + '" aria-label="間隔（秒）"></div>';
  keys += ext;
  /* 表情（T5）：保存した表示の組み合わせ。押すと、今の表示（時間で変えるときは再生ヘッドの位置）にする */
  var pre = presets(m);
  var face = '<div class="tcf"><div class="mu" style="font-size:11px;margin:10px 0 4px">表情</div><div class="tcfl">' +
    (pre.length ? pre.map(function (x) { return '<span class="tcfi"><button class="b s" data-a="tcFace" data-v="' + h(c.id + '|' + x.id) + '">' + h(x.name) + '</button><button class="ib" aria-label="表情「' + h(x.name) + '」を削除" title="削除" data-a="tcFaceDel" data-v="' + h(m.id + '|' + x.id) + '">×</button></span>'; }).join('') : '<span class="mu" style="font-size:11px">まだありません</span>') +
    '</div><div class="row" style="gap:6px;margin-top:6px"><input class="inp" style="flex:1" data-tcname="' + h(c.id) + '" placeholder="表情の名前" aria-label="表情の名前"><button class="b s" data-a="tcFaceSave" data-v="' + h(c.id) + '">表情として保存</button></div>' +
    '<div class="row" style="gap:6px;margin-top:6px;justify-content:flex-end"><button class="b s" data-a="tcCopy" data-v="' + h(c.id) + '">設定をコピー</button><button class="b s" data-a="tcPaste" data-v="' + h(c.id) + '"' + (CLIP ? '' : ' disabled') + '>設定を貼り付け</button></div></div>';
  keys += face;
  return '<label class="tca"><input type="checkbox"' + (anim ? ' checked' : '') + ' data-a="tcAnim" data-v="' + h(c.id) + '"> 時間で表情を変える</label>' +
    '<div class="tcl" role="group" aria-label="表示するレイヤー">' + (rows || '<div class="mu">切り替えられるレイヤーはありません</div>') + '</div>' + keys +
    '<div class="row" style="justify-content:flex-end;padding-top:8px"><button class="b s" data-a="tcReset" data-v="' + h(c.id) + '"' + (any ? '' : ' disabled') + '>PSD の状態に戻す</button></div>';
}

function setVis(v) {
  var q = String(v).split('|'), c = C(q[0]), m = c && M(c.m), i = +q[1];
  if (!m || !m.psd || !m.psd.L[i]) return;
  var L = m.psd.L, l = L[i];
  mark();
  var vis;
  if (c.psdKf && c.psdKf.length) {
    /* 再生ヘッドの位置の切り替え（なければ、今の表示を写して足す） */
    var r = Math.max(0, Math.min(cEnd(c) - c.start, S.t.edit - c.start)), K = c.psdKf, k = K.filter(function (x) { return Math.abs(x.t - r) < 1e-3; })[0];
    if (!k) { k = { t: +r.toFixed(3), vis: JSON.parse(JSON.stringify(visAt(c))) }; K.push(k); K.sort(function (a, b) { return a.t - b.t; }); }
    vis = k.vis || (k.vis = {});
  } else vis = c.psdVis || (c.psdVis = {});
  var cur = vis[i] != null ? !!vis[i] : !!l.v;
  if (isRadio(l)) {
    /* 同じグループの「*」は、ほかを非表示にする */
    L.forEach(function (x, j) { if (j !== i && x.p === l.p && isRadio(x)) vis[j] = false; });
    vis[i] = true;
  } else vis[i] = !cur;
  /* PSD と同じになったものは消しておく */
  Object.keys(vis).forEach(function (j) { if (!!vis[j] === !!(L[j] && L[j].v)) delete vis[j]; });
  if (!c.psdKf && !Object.keys(vis).length) delete c.psdVis;
  clearFxCache(); changed(); redrawProg();
}
function anim(id) {
  var c = C(id); if (!c) return; mark();
  if (c.psdKf && c.psdKf.length) { var v = visAt(c); delete c.psdKf; if (Object.keys(v).length) c.psdVis = JSON.parse(JSON.stringify(v)); else delete c.psdVis; }
  else { c.psdKf = [{ t: 0, vis: JSON.parse(JSON.stringify(c.psdVis || {})) }]; delete c.psdVis; }
  clearFxCache(); changed(); redrawProg();
}

/* ---------- 表情・設定のコピー（T5） ---------- */
var CLIP = null; // コピーした立ち絵の設定
function presets(m) { var o = P.psdPresets || {}; return o[m.id] || []; }
function target(c) {
  /* 書き込む先：時間で変えるときは再生ヘッドの位置の切り替え（なければ足す）、そうでなければ c.psdVis */
  if (c.psdKf && c.psdKf.length) {
    var r = Math.max(0, Math.min(cEnd(c) - c.start, S.t.edit - c.start)), K = c.psdKf, k = K.filter(function (x) { return Math.abs(x.t - r) < 1e-3; })[0];
    if (!k) { k = { t: +r.toFixed(3), vis: {} }; K.push(k); K.sort(function (a, b) { return a.t - b.t; }); }
    return { set: function (v) { k.vis = v; } };
  }
  return { set: function (v) { if (Object.keys(v).length) c.psdVis = v; else delete c.psdVis; } };
}
function faceSave(id) {
  var c = C(id), m = c && M(c.m); if (!m || !m.psd) return;
  var el = document.querySelector('[data-tcname="' + id + '"]'), name = String(el && el.value || '').trim();
  var list = presets(m);
  if (!name) { var n = list.length + 1; name = '表情 ' + n; while (list.some(function (x) { return x.name === name; })) name = '表情 ' + (++n); }
  mark();
  var o = P.psdPresets || (P.psdPresets = {}), L = o[m.id] || (o[m.id] = []);
  var same = L.filter(function (x) { return x.name === name; })[0], v = JSON.parse(JSON.stringify(visAt(c)));
  if (same) same.vis = v; else L.push({ id: 'f' + Date.now().toString(36), name: name, vis: v });
  changed(); toast('表情「' + name + '」を保存しました');
}
function faceUse(v) {
  var q = v.split('|'), c = C(q[0]), m = c && M(c.m), x = m && presets(m).filter(function (f) { return f.id === q[1]; })[0];
  if (!x) return;
  mark(); target(c).set(JSON.parse(JSON.stringify(x.vis || {}))); clearFxCache(); changed(); redrawProg();
}
function faceDel(v) {
  var q = v.split('|'), o = P.psdPresets || {}, L = o[q[0]]; if (!L) return;
  mark(); o[q[0]] = L.filter(function (f) { return f.id !== q[1]; }); if (!o[q[0]].length) delete o[q[0]];
  changed();
}
function copyCfg(id) {
  var c = C(id); if (!c) return;
  CLIP = JSON.parse(JSON.stringify({ m: c.m, psdVis: c.psdVis, psdKf: c.psdKf, lip: c.lip, blink: c.blink }));
  draw(); toast('立ち絵の設定をコピーしました');
}
function pasteCfg(id) {
  if (!CLIP) return;
  var src = M(CLIP.m), L = S.sel.map(C).filter(function (c) { var m = c && c.type === 'media' && M(c.m); return m && m.psd; });
  if (!L.length) { var one = C(id); if (one) L = [one]; }
  var ok = L.filter(function (c) { var m = M(c.m); return src && m.psd.L.length === src.psd.L.length; });
  if (!ok.length) return toast('同じ立ち絵（同じレイヤーの PSD）のクリップに貼り付けてください');
  mark();
  ok.forEach(function (c) { ['psdVis', 'psdKf', 'lip', 'blink'].forEach(function (k) { if (CLIP[k] != null) c[k] = JSON.parse(JSON.stringify(CLIP[k])); else delete c[k]; }); });
  clearFxCache(); changed(); redrawProg();
  toast(ok.length + ' 個のクリップに貼り付けました' + (ok.length < L.length ? '（レイヤーが違うクリップは飛ばしました）' : ''));
}
function toggleFx(id, kind) {
  var c = C(id), m = c && M(c.m); if (!m || !m.psd) return;
  if (c[kind]) { mark(); delete c[kind]; }
  else {
    var g = guess(m, kind) || { g: groups(m)[0] != null ? groups(m)[0] : -1, ls: [-1, -1, -1] };
    if (g.g < 0) return toast('グループがない PSD では使えません');
    mark(); c[kind] = kind === 'lip' ? { g: g.g, ls: g.ls, tr: '', th: 0.12 } : { g: g.g, ls: g.ls, iv: 4 };
    if (g.ls.every(function (i) { return i < 0; })) toast('レイヤーを選んでください');
  }
  clearFxCache(); changed(); redrawProg();
}
function onField(e) {
  var el = e.target; if (!el || !el.dataset || !el.dataset.tcf) return;
  var q = el.dataset.tcf.split('|'), c = C(q[0]), o = c && c[q[1]], m = c && M(c.m); if (!o || !m) return;
  mark();
  if (q[2] === 'g') { var gg = guess(m, q[1]); o.g = +el.value; var kids = []; m.psd.L.forEach(function (l, i) { if (l.p === o.g && !l.g) kids.push(i); }); o.ls = [0, 1, 2].map(function (j) { return gg && gg.g === o.g ? gg.ls[j] : kids[j] != null ? kids[j] : -1; }); }
  else if (q[2].indexOf('ls') === 0) o.ls[+q[2].slice(2)] = +el.value;
  else if (q[2] === 'tr') o.tr = el.value;
  else if (q[2] === 'th') o.th = Math.max(0.01, Math.min(0.6, (+el.value || 12) / 100));
  else if (q[2] === 'iv') o.iv = Math.max(0.5, Math.min(30, +el.value || 4));
  clearFxCache(); changed(); redrawProg();
}
/* 一覧のスクロールの位置を、描き直したあとも保つ（操作のたびに一番上に戻らないように） */
var TOP = 0;
function keepTop() { var f = function () { var el = document.querySelector('.tcl'); if (el && el.scrollTop !== TOP) el.scrollTop = TOP; }; f(); requestAnimationFrame(f); setTimeout(f, 60); }
export function init() {
  document.addEventListener('scroll', function (e) { var t = e.target; if (t && t.classList && t.classList.contains('tcl')) TOP = t.scrollTop; }, true);
  document.addEventListener('click', function (e) { if (e.target && e.target.closest && e.target.closest('.tcl,[data-a^="tc"]')) keepTop(); }, true);
  document.addEventListener('change', function () { keepTop(); }, true);
  document.addEventListener('change', onField);
  /* 動作確認用 */
  window.__tachie = { effVis: effVis, levelAt: levelAt };
  Object.assign(ACT, {
    tcVis: setVis,
    tcOpen: function (k) { var o = S.psdOpen || (S.psdOpen = {}); o[k] = o[k] === 0 ? 1 : 0; draw(); },
    tcReset: function (id) { var c = C(id); if (!c) return; mark(); delete c.psdVis; if (c.psdKf) c.psdKf = [{ t: 0, vis: {} }]; clearFxCache(); changed(); redrawProg(); },
    tcAnim: anim,
    tcFace: faceUse, tcFaceSave: faceSave, tcFaceDel: faceDel, tcCopy: copyCfg, tcPaste: pasteCfg,
    tcLip: function (id) { toggleFx(id, 'lip'); },
    tcBlink: function (id) { toggleFx(id, 'blink'); },
    tcGo: function (v) { var q = v.split('|'), c = C(q[0]), k = c && c.psdKf && c.psdKf[+q[1]]; if (!k) return; S.t.edit = c.start + k.t; draw(); redrawProg(); },
    tcDel: function (v) { var q = v.split('|'), c = C(q[0]), j = +q[1]; if (!c || !c.psdKf || !j || !c.psdKf[j]) return; mark(); c.psdKf.splice(j, 1); clearFxCache(); changed(); redrawProg(); },
  });
}
