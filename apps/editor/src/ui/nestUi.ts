// @ts-nocheck
/* シーケンスのネストの操作：置けるかの確認・シーケンスを開く・シーケンスにまとめる・元のクリップに展開（core/nest.ts・nest.ts） */
import { C, M, P, T, cEnd, setP, uid } from './project';
import { S } from './state';
import { ACT } from './actions';
import { HIST, changed, mark } from './store';
import { toast } from './menus';
import { nameDlg } from './myTemplates';
import { coOld } from './collab';
import { selClips } from './editOps';
import { release2 } from './fxMotion';
import { reref } from '../core/expr';
import { goSeq, seqBusy } from './seqs';
import { lockHere, lockName, lockOf } from './seqLock';
import { newName, eachSeq, seqId } from '../core/seqs';
import { hasExtra, instance, isNest, nestError, seqMedias, seqOf, takePose, wrapClips } from '../core/nest';
import { addTrack } from '../core/timeline';
import { isAux } from '../core/scene3';
import { seqWH } from './projectSettings';

/** 素材 m（シーケンスのもの）を、開いているシーケンスに置けるか。置けなければ理由を出して false */
export function nestOk(m) {
  if (!m || !m.seq) return true;
  var e = m.gone ? 'シーケンスが見つかりません' : nestError(P, m.seq); if (!e && !(m.d > 0)) e = '「' + m.n + '」にはクリップがありません';
  if (!e && coOld(4)) e = '前のバージョンを開いているメンバーがいます。全員がページを再読み込みしてから配置してください';
  if (e) { toast(e); return false; } return true;
}
/* 一覧とクリップに出す絵：中の、最初の映像・画像のサムネイル */
function thumb(m, n) {
  var s = eachSeq(P).filter(function (x) { return x.id === m.seq; })[0], v = {}, r = ''; if (!s || n > 5) return '';
  (s.tracks || []).forEach(function (t) { if (t.kind === 'v' && !t.hide) v[t.id] = 1; });
  s.clips.filter(function (c) { return c.type === 'media' && v[c.tr]; }).sort(function (a, b) { return a.start - b.start; }).some(function (c) { var q = M(c.m); r = q && (q.seq ? thumb(q, (n || 0) + 1) : q.thumb) || ''; return r; });
  return r;
}
export function nestLook(m) { if (m && m.seq) { var t = thumb(m, 0); if (t) m.thumb = t; else delete m.thumb; } return m; }
/** 素材の一覧に出すシーケンス */
export function nestList() { return seqMedias(P).map(nestLook); }
export function openNest(id) { var m = M('seq:' + id); if (!m || m.gone) return toast('シーケンスが見つかりません'); if (goSeq(id)) toast('「' + m.n + '」を開きました'); }

function stop() { if (!lockHere()) return false; toast(lockName(lockOf(seqId(P))) + 'さんがロックしているシーケンスは変更できません'); return true; }
/* 選んだクリップと、いっしょに動くもの（リンク・親子）。カメラなどは、まとめると働く範囲が変わるので、まとめて移す */
function wrap() {
  var L = selClips(); if (!L.length) return toast('クリップを選択してください');
  if (stop() || seqBusy()) return;
  if (coOld(4)) return toast('前のバージョンを開いているメンバーがいます。全員がページを再読み込みしてからまとめてください');
  if (L.every(function (c) { return isAux(c); })) return toast('カメラ・照明・ヌルだけをまとめることはできません');
  var ids = L.map(function (c) { return c.id; });
  nameDlg('シーケンスにまとめる', newName(P), 'まとめる', function (n) {
    ids = ids.filter(C); if (!ids.length) return;
    mark(); P.clips.forEach(function (c) { if (c.pa && (ids.indexOf(c.id) < 0) !== (ids.indexOf(c.pa) < 0)) release2(c, S.t.edit); }); /* 中と外にまたがる親子は解除する */
    var made = wrapClips(P, ids, uid('S'), n, uid); if (!made.length) { HIST.pop(); return; }
    setP(P); S.sel = made.map(function (c) { return c.id; }); changed(); toast('「' + n + '」にまとめました。ダブルクリックで開けます');
  });
}
/* 展開：中のクリップを、すぐ上の新しいトラックに出す（使っている範囲だけ）。位置・大きさ・回転・不透明度・音量は引き継ぐ。エフェクトなどは引き継がない */
function unwrap(id) {
  var c0 = C(id); if (!c0 || !isNest(c0) || stop()) return;
  if (c0.rev || c0.spd && c0.spd !== 100 || c0.sa || c0.kf && c0.kf.spd) return toast('再生速度を変更したシーケンスは展開できません。再生速度を 100% に戻してください');
  var G = P.clips.filter(function (c) { return c === c0 || c0.link && c.link === c0.link && c.m === c0.m; });
  if (G.some(function (c) { return (T(c.tr) || {}).lock; })) return toast('ロックされているトラックのクリップは展開できません');
  var sub = instance(P, c0); if (!sub) return toast('シーケンスが見つかりません');
  mark(); var wh = seqWH(), lost = G.some(hasExtra), kinds = {}, map = {}, made = [], re = {}, L = [];
  G.forEach(function (c) { kinds[(T(c.tr) || {}).kind] = c; });
  /* 映像だけ・音声だけを展開するときは、その種類のトラックだけを出す */
  sub.tracks.forEach(function (t) {
    var c = kinds[t.kind]; if (!c) return;
    var K = sub.clips.filter(function (x) { return x.tr === t.id && x.start < c.out - 1e-6 && cEnd(x) > c.in + 1e-6; }); if (!K.length) return;
    L.push([t, c, K]);
  });
  /* 映像は下のトラックから順に、展開するクリップのトラックのすぐ上に足す */
  L.filter(function (q) { return q[0].kind === 'v'; }).reverse().concat(L.filter(function (q) { return q[0].kind === 'a'; })).forEach(function (q) {
    var t = q[0], n = addTrack(P, t.kind), i; ['name', 'inst', 'vol', 'pan', 'mute', 'hide', 'fx', 'au'].forEach(function (k) { if (t[k] != null) n[k] = JSON.parse(JSON.stringify(t[k])); }); map[t.id] = n.id;
    i = P.tracks.indexOf(n); P.tracks.splice(i, 1);
    if (t.kind === 'v') i = Math.min.apply(null, [P.tracks.findIndex(function (x) { return x.id === kinds.v.tr; })].concat(Object.keys(map).map(function (k) { var j = P.tracks.findIndex(function (x) { return x.id === map[k]; }); return j < 0 ? 1e9 : j; }))); else { i = P.tracks.findIndex(function (x) { return x.id === kinds.a.tr; }); Object.keys(map).forEach(function (k) { i = Math.max(i, P.tracks.findIndex(function (x) { return x.id === map[k]; })); }); i++; }
    P.tracks.splice(Math.max(0, i), 0, n);
  });
  L.forEach(function (q) { q[2].forEach(function (x) { re[x.id] = uid('c'); if (x.link && !re[x.link]) re[x.link] = uid('L'); }); });
  L.forEach(function (q) {
    var c = q[1]; q[2].forEach(function (x) {
      var o = JSON.parse(JSON.stringify(x)), a = Math.max(0, c.in - x.start), b = Math.max(0, cEnd(x) - c.out);
      o.id = re[x.id]; o.tr = map[x.tr]; o.link = x.link ? re[x.link] : null; o.start = c.start + Math.max(0, x.start - c.in); o.in += a; o.out -= b; if (a) { delete o.fin; delete o.xin; } if (b) delete o.fout;
      if (o.xpr) { o.xpr = Object.assign({}, o.xpr); Object.keys(o.xpr).forEach(function (k) { o.xpr[k] = reref(o.xpr[k], re); }); }
      ['pa', 'par', 'parb', 'mat', 'key'].forEach(function (k) { if (typeof o[k] === 'string' && re[o[k]]) o[k] = re[o[k]]; });
      if (o.out - o.in <= 1e-6) return;
      if (q[0].kind === 'v') { if (!takePose(o, c, wh[0] / wh[1])) lost = true; }
      else if (+c.vol) { o.vol = Math.round(((+o.vol || 0) + +c.vol) * 100) / 100; if (o.kf && o.kf.vol) o.kf.vol = o.kf.vol.map(function (z) { return Object.assign({}, z, { v: z.v + +c.vol }); }); }
      made.push(o);
    });
  });
  if (!made.length) { HIST.pop(); return toast('展開するクリップがありません'); }
  P.clips = P.clips.filter(function (c) { return G.indexOf(c) < 0; }).concat(made); S.sel = made.map(function (c) { return c.id; }); changed();
  toast('「' + M(c0.m).n + '」のクリップを展開しました' + (lost ? '。引き継げない設定（エフェクト・キーフレームなど）があるため、見た目や音が変わることがあります。Ctrl+Z で元に戻せます' : ''));
}
/** クリップの右クリックのメニューに足す項目 */
export function nestCx(c) {
  var o = [], id = seqOf(c.m); if (id) o.push(['シーケンスを開く', 'nestOpen@' + id], ['元のクリップに展開', 'nestOut@' + c.id]);
  if (c.type !== 'trans') o.push(['シーケンスにまとめる…', 'nestIn']); return o.concat(['-']);
}
/* ダブルクリック（続けて 2 回のタップ）で開く */
var LAST = { id: '', t: 0 };
export function nestTap(id) { var c = C(id), n = performance.now(), two = LAST.id === id && n - LAST.t < 450; LAST = { id: two ? '' : id, t: n }; if (two && c && isNest(c)) { openNest(seqOf(c.m)); return true; } return false; }
export function init() {
  Object.assign(ACT, {
    nestOpen: openNest, nestIn: wrap, nestOut: unwrap,
    nestPut: function (id) { ACT.addtl('seq:' + id); }
  });
}
