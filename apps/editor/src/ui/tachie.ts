// @ts-nocheck
// 立ち絵（PSD）：クリップごとに、表示するレイヤーを選んで合成する（docs：psd-tachie-plan.md の T1）。
// 素材のファイルは PSD のまま（ブラウザ版は IndexedDB、デスクトップ版は元のパス）。開いたあとに 1 回だけ読み、
// レイヤーの絵をメモリーにとっておく。合成した絵は、表示するレイヤーの組ごとにとっておく。
// 素材：m.psd = { w, h, L: [{ n: 名前, p: 親の番号（なければ -1）, g: グループなら 1, v: PSD で表示なら 1 }] }
// クリップ：c.psdVis = { 番号: true|false }（PSD の状態から変えたものだけ）
// 名前の決まり：先頭が「*」は、同じグループの中で 1 つだけ表示（ラジオボタン）。先頭が「!」はいつも表示（一覧に出さない）
import { ACT } from './actions';
import { M, P, C, cEnd } from './project';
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
export function deskPrep(proj) {
  /* 時間で表情を変えるクリップは、切り替えの位置で分ける（キーフレームは素材の秒なので、分けても同じ動きになる） */
  var out = [];
  (proj.clips || []).forEach(function (c) {
    var m = c.type === 'media' && M(c.m), K = c.psdKf;
    if (!m || !m.psd || !K || K.length < 2) { out.push(c); return; }
    var len = cEnd(c) - c.start, rate = c.ms || 1;
    K.forEach(function (k, j) {
      var a = Math.max(0, k.t), b = j < K.length - 1 ? Math.min(len, K[j + 1].t) : len;
      if (b - a < 1e-4) return;
      var o = JSON.parse(JSON.stringify(c));
      o.id = c.id + '~e' + j; o.start = c.start + a; o.in = c.in + a * rate; o.out = c.in + b * rate; o.psdVis = k.vis || {}; delete o.psdKf;
      if (j) { delete o.fin; delete o.xin; delete o.xa; }
      if (j < K.length - 1) delete o.fout;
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
/** レイヤー i を表示するか（親が非表示なら非表示） */
export function shown(m, c, i, T) {
  var L = m.psd.L, l = L[i];
  if (!l) return false;
  var V = visAt(c, T);
  var v = isForce(l) ? true : V[i] != null ? !!V[i] : !!l.v;
  return v && (l.p < 0 || shown(m, c, l.p, T));
}
/** 今の状態で合成した絵（まだ読み込み中なら null） */
export function tachieFor(m, c, T) {
  var x = mem(m);
  if (x.st !== 'ok') return null;
  var on = [];
  m.psd.L.forEach(function (l, i) { if (!l.g && x.ly[i] && x.ly[i].cv && shown(m, c, i, T)) on.push(i); });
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

export function init() {
  Object.assign(ACT, {
    tcVis: setVis,
    tcOpen: function (k) { var o = S.psdOpen || (S.psdOpen = {}); o[k] = o[k] === 0 ? 1 : 0; draw(); },
    tcReset: function (id) { var c = C(id); if (!c) return; mark(); delete c.psdVis; if (c.psdKf) c.psdKf = [{ t: 0, vis: {} }]; clearFxCache(); changed(); redrawProg(); },
    tcAnim: anim,
    tcGo: function (v) { var q = v.split('|'), c = C(q[0]), k = c && c.psdKf && c.psdKf[+q[1]]; if (!k) return; S.t.edit = c.start + k.t; draw(); redrawProg(); },
    tcDel: function (v) { var q = v.split('|'), c = C(q[0]), j = +q[1]; if (!c || !c.psdKf || !j || !c.psdKf[j]) return; mark(); c.psdKf.splice(j, 1); clearFxCache(); changed(); redrawProg(); },
  });
}
