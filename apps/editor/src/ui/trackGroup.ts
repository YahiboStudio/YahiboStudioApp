// @ts-nocheck
/* トラックのグループ：続けて並んだトラックをまとめ、畳んで 1 行に格納する（表示だけ。再生・書き出しは変わらない） */
import { ACT } from './actions';
import { C, P, T, uid } from './project';
import { S } from './state';
import { changed, mark } from './store';
import { toast } from './menus';

function gOf(id) { return (P.tgroups || []).filter(function (g) { return g.id === id; })[0]; }

/** トラックの id の並びを 1 つのグループにまとめる（間にあるトラックも入れて、続けて並ぶようにする）。グループを返す */
export function makeGroup(ids, name, fold) {
  var ix = ids.map(function (id) { return P.tracks.indexOf(T(id)); }).filter(function (i) { return i >= 0; });
  if (!ix.length) return null;
  var a = Math.min.apply(null, ix), b = Math.max.apply(null, ix);
  if (!P.tgroups) P.tgroups = [];
  var g = { id: uid('tg'), name: name || 'グループ ' + (P.tgroups.length + 1), fold: !!fold };
  P.tgroups.push(g);
  for (var i = a; i <= b; i++) P.tracks[i].grp = g.id;
  tidy();
  return g;
}
/* メンバーのいないグループを消す */
function tidy() {
  if (!P.tgroups) return;
  P.tgroups = P.tgroups.filter(function (g) { return P.tracks.some(function (t) { return t.grp === g.id; }); });
}

export function init() {
  Object.assign(ACT, {
    tgFold: function (v) { var g = gOf(v); if (!g) return; g.fold = !g.fold; changed(); },
    tgHide: function (v) {
      var mem = P.tracks.filter(function (t) { return t.grp === v && t.kind === 'v'; }); if (!mem.length) return;
      var hide = !mem.every(function (t) { return t.hide; }); mark(); mem.forEach(function (t) { t.hide = hide; }); changed();
    },
    tgMake: function () {
      var ids = [S.cxTrack].concat(S.sel.map(function (id) { var c = C(id); return c && c.tr; })).filter(Boolean);
      mark(); var g = makeGroup(ids); if (!g) return; changed(); toast('トラック ' + P.tracks.filter(function (t) { return t.grp === g.id; }).length + ' 個を「' + g.name + '」にまとめました');
    },
    tgUn: function (v) {
      var id = v || (T(S.cxTrack) && T(S.cxTrack).grp); if (!gOf(id)) return;
      mark(); P.tracks.forEach(function (t) { if (t.grp === id) delete t.grp; }); tidy(); changed(); toast('グループを解除しました');
    },
    tgUnG: function () { ACT.tgUn(S.cxGroup); },
    tgRen: function (v) {
      v = v || S.cxGroup; var g = gOf(v), el = document.querySelector('[data-tgh="' + v + '"] .nm'); if (!g || !el) return;
      var inp = document.createElement('input'); inp.className = 'inp trnm'; inp.value = g.name; inp.maxLength = 40; inp.setAttribute('aria-label', 'グループ名'); el.replaceWith(inp); inp.focus(); inp.select();
      var done = false, fin = function (ok) { if (done) return; done = true; var n = inp.value.trim(); if (ok && n && n !== g.name) { mark(); g.name = n; } changed(); };
      inp.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); fin(true); } else if (e.key === 'Escape') { e.preventDefault(); fin(false); } });
      inp.addEventListener('blur', function () { fin(true); }); inp.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    },
  });
  document.addEventListener('dblclick', function (e) { var g = e.target.closest && e.target.closest('[data-tgh] .nm'); if (g) ACT.tgRen(g.closest('[data-tgh]').dataset.tgh); });
}
