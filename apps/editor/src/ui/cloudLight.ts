// @ts-nocheck
/* ================================================================
   クラウドの軽い版（core/cloudLight.ts）
   - 作る：デスクトップ版。環境設定でオンにすると、クラウドに保存したあと、大きな動画の軽い版を FFmpeg で作って送る（元の素材はそのまま）
   - 使う：ブラウザ版。クラウドのプロジェクトを開くとき、元の代わりに軽い版を受け取る。書き出すとき・元のファイルが要るときに、元を受け取る
   - 軽い版を、元の素材として保存・送信・共有してはいけない。手元のファイルを元として使う所では、必ず lightOf で確かめる
   ================================================================ */
import { ACT } from './actions';
import { S } from './state';
import { M, P } from './project';
import { btn } from './util';
import { draw } from './render';
import { IDB, saveP } from './store';
import { toast } from './menus';
import { E, activeVideos, dropEl, sync } from './engine';
import { HOST, LTJ } from './desktop';
import { CM } from './projectFile';
import { X } from './exporter';
import { coarse } from './phone';
import { progressHide, progressOn, progressSet, progressShow } from './progressDlg';
import { typed } from '../core/mime';
import { useCounts } from '../core/projMedia';
import { lightable, lightName, lightOf, worth } from '../core/cloudLight';
import { cmSend } from './onedrive';

var KEY = 'matsuko.light', SET = { make: false, use: 'auto' };
try { var o0 = JSON.parse(localStorage.getItem(KEY) || '{}'); SET.make = o0.make === true; if (/^(auto|on|off)$/.test(o0.use)) SET.use = o0.use; } catch (e) { }
function keep() { try { localStorage.setItem(KEY, JSON.stringify(SET)); } catch (e) { } }
/** 軽い版で開くか（自動：スマホ・タブレットだけ） */
export function lightWant() { return !HOST && (SET.use === 'on' || (SET.use === 'auto' && coarse())); }

/* ---------- 使う（ブラウザ版） ---------- */
/** 開くプロジェクトの素材 L のうち、軽い版があるもの：素材の ID → { pv, id, size }。大きな動画があるときだけ、場所ごとに 1 回調べる */
function find(L) {
  var W = lightWant() ? L.filter(lightable) : [], o = {}, pvs = W.map(function (m) { return m.cm.pv; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
  return Promise.all(pvs.map(function (pv) {
    return CM.list(pv).then(function (have) {
      W.forEach(function (m) { var x = m.cm.pv === pv && have[lightName(m.id, m.cm.size)]; if (x && x.size) o[m.id] = { pv: pv, id: x.id, size: x.size }; });
    }, function () { /* 調べられなければ、元を受け取る */ });
  })).then(function () { return o; });
}
/** 元のファイルを受け取って、軽い版と入れ替える。元のファイル（Blob）を返す */
var GET = {};
export function fullFile(m, ref) {
  if (GET[m.id]) return GET[m.id];
  var p = P;
  return GET[m.id] = CM.get(ref.pv, ref.id).then(function (b) {
    if (b.size !== ref.size) throw new Error('「' + (m.n || m.f) + '」の元の動画を受け取れませんでした');
    var f = typed(new File([b], m.f || m.n || 'media', { type: b.type || '' }), m.f || m.n || 'media');
    if (P !== p) return f;
    return IDB.put('files', m.id, f).then(function (ok) {
      if (!ok) throw new Error('元の動画を保存する空き容量がありません');
      var x = M(m.id); if (P !== p || !x) return f;
      /* 動画の要素はクリップごと（ネストの中は「~」つきの ID）なので、前のファイルを読んでいるものをすべて作り直す */
      var was = x.url; x.url = URL.createObjectURL(f); delete x.clt;
      Object.keys(E.els).forEach(function (id) { if (E.els[id]._src === was) dropEl(id); });
      if (was) URL.revokeObjectURL(was); saveP();
      return f;
    });
  }).then(function (f) { delete GET[m.id]; return f; }, function (e) { delete GET[m.id]; throw e; });
}
/** ids の素材に軽い版があれば、元を 1 つずつ受け取る（要らなければ、すぐに終わる） */
export function fullAll(ids) {
  var L = HOST ? [] : P.media.filter(function (m) { return m.clt && (!ids || ids[m.id]); }); if (!L.length) return Promise.resolve(0);
  var own = !progressOn(), n = 0;
  if (own) progressShow('元の動画を受け取っています');
  return L.reduce(function (q, m) {
    return q.then(function () { if (own) progressSet(n / L.length, '動画 ' + (n + 1) + '／' + L.length + '：' + (m.f || m.n)); return IDB.get('files', m.id); })
      .then(function (b) { var r = b && lightOf(m, b.size); if (!r) { delete m.clt; return; } return fullFile(m, r); }).then(function () { n++; });
  }, Promise.resolve()).then(function () { if (own) progressHide(); draw(); return n; }, function (e) { if (own) progressHide(); draw(); throw e; });
}
/** 時刻 t に映る動画を読み終えるまで待つ（長くても 20 秒）。入れ替えた直後に書き出すとき */
export function videosReady(t) {
  var end = Date.now() + 20000; sync(t, false);
  return new Promise(function (ok) { (function look() { var L = activeVideos(t); if (Date.now() > end || L.every(function (e) { return e.error || (e.readyState >= 2 && !e.seeking); })) return ok(); setTimeout(look, 100); })(); });
}
/** 使っている素材（すべてのシーケンス） */
export function fullUsed() { var o = {}; if (!P.media.some(function (m) { return m.clt; })) return Promise.resolve(0); var n = useCounts(P); Object.keys(n).forEach(function (k) { if (n[k]) o[k] = 1; }); return fullAll(o); }
export function hasLight() { return !HOST && P.media.some(function (m) { return m.clt; }); }

/* ---------- 作る（デスクトップ版） ---------- */
var RUN = null, NG = {};
function make(m) {
  if (m.proxyPath && /\.mp4$/i.test(m.proxyPath)) return Promise.resolve(m.proxyPath);
  var id = 'lt-' + m.id;
  return new Promise(function (ok, ng) {
    LTJ[id] = { ok: ok, ng: ng };
    HOST.media.process([{ id: id, path: m.path, kind: m.k, duration: m.d || 0, thumb: false, peaks: false, proxy: true, proxyHeight: 540 }]).catch(function (e) { delete LTJ[id]; ng(e); });
  });
}
/** クラウドに保存したあとに呼ぶ。have：.projects にあるもの、cm：素材の ID → クラウドの場所 */
export function lightAfter(pv, cm, have) {
  if (!HOST || !SET.make || RUN || !cm || !have) return;
  var p = P, L = P.media.filter(function (m) { return cm[m.id] && m.path && !m.missing && !NG[m.id] && lightable({ id: m.id, k: m.k, cm: cm[m.id] }) && !have[lightName(m.id, cm[m.id].size)]; });
  if (!L.length) return;
  var i = 0, n = 0; RUN = 1;
  (function next() {
    if (i >= L.length || P !== p || !SET.make) { RUN = null; if (n) toast(n + ' 件の動画の軽い版をクラウドに保存しました'); return; }
    /* 書き出しの間は待つ */
    if (X && X.run) { setTimeout(next, 10000); return; }
    var m = L[i++], size = cm[m.id].size;
    make(m).then(function (path) {
      if (P !== p) return;
      if (!/\.mp4$/i.test(path)) { NG[m.id] = 1; return; }
      return HOST.media.probe([path]).then(function (r) { if (!r[0] || !worth(r[0].size, size)) { NG[m.id] = 1; return; } if (P !== p) return; return cmSend(pv, lightName(m.id, size), path).then(function () { n++; }); });
    }).catch(function () { NG[m.id] = 1; }).then(next);
  })();
}

/* ---------- 環境設定の「クラウド」 ---------- */
export function lightPrefs(prefRow) {
  if (HOST) return prefRow('軽い版の動画', '<label class="row" style="gap:6px"><input type="checkbox" data-ltmake' + (SET.make ? ' checked' : '') + '>30 MB 以上の動画の軽い版をクラウドに保存する</label><div class="mu" style="margin-top:4px;text-align:right">ブラウザ版やスマホで軽く編集できます。クラウドの容量を使います。</div>');
  return prefRow('軽い版の動画で編集', '<span class="seg">' + [['auto', 'スマホ・タブレットだけ'], ['on', '常に使う'], ['off', '使わない']].map(function (x) { return btn(x[1], 'ltUse', x[0], 's' + (SET.use === x[0] ? ' on' : '')); }).join('') + '</span>');
}
/** 右クリックの項目 */
export function lightCx(m) { return m.clt && !HOST ? [['元の動画を受け取る', 'ltFull@' + m.id]] : []; }
export function init() {
  CM.light = find;
  Object.assign(ACT, {
    ltUse: function (v) { SET.use = v; keep(); import('./prefs').then(function (x) { x.renderPrefs(); }); },
    ltFull: function (id) { var o = {}; o[id] = 1; fullAll(o).then(function (n) { if (n) toast('元の動画に切り替えました'); }, function (e) { toast('受け取れませんでした：' + (e && e.message || e)); }); }
  });
  document.addEventListener('change', function (e) { if (e.target && e.target.dataset && e.target.dataset.ltmake != null) { SET.make = e.target.checked; keep(); if (SET.make) toast('次にクラウドに保存したときから、軽い版も保存します'); } });
}
