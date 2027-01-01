// @ts-nocheck
import { lightOf } from '../core/cloudLight';
import { webCur, webKeepCopy, webUnsaved } from './webProjects';
/* ================================================================
   同時編集（docs/next-features-plan.md の「共同作業」C2）
   - チームに共有したファイル・チームの保存先のファイルを開いているときに、同じファイルを開いている人とつながる
   - 1 人のあいだは、プロジェクトの中身をサーバーに送らない（2 人目が来たら送る）。全員が抜けると、サーバーの中身は消える
   - 保存するのは今までどおりクラウドのファイル。だれが保存しても、ほかの人に新しい版を知らせる
   - やり取りの決まりは core/coRoom.ts、プロジェクトと文書の行き来は core/coDoc.ts
   ================================================================ */
import { S } from './state';
import { P, C } from './project';
import { h } from './util';
import { E, clampProg, clearFxCache, sync } from './engine';
import { X } from './exporter';
import { toast } from './menus';
import { draw, head } from './render';
import { progressOn } from './progressDlg';
import { DRAG } from './pointer';
import { FAN } from './fanout';
import { ROWS } from './pages/edit';
import { IDB, saveP, setHIST, setREDO } from './store';
import { HOST, drawWhenIdle, mediaUrl, queueJobs } from './desktop';
import { peaksOf } from './importWeb';
import { CoMedia } from '../core/coMedia';
import { typed as asMedia } from '../core/mime';
import { teamApi, teamBase, teamWho, coLock, coPerm, coSavedBy } from './onedrive';
import { LISTS, LOCAL, LOCAL_TOP, differs, readProject, writeProject } from '../core/coDoc';
import { CoRoom, MINE } from '../core/coRoom';
import { cmDrop, cmGot, cmLoad } from './comments';
import { MAIN, eachSeq, openSeq, seqId } from '../core/seqs';
import { goSeq, seqMoved } from './seqs';
import { lockBase, lockGuard, lockOf } from './seqLock';
import { overlapMap, partClips } from '../core/timeline';

var COLORS = ['#e5484d', '#3e9b4f', '#0090ff', '#f76b15', '#8e4ec6', '#12a594', '#d6409f', '#ad7f58'];
var TICK = 500, HELD = 8000, LOCKT = 55000;
var K = null; /* いまの部屋：{ key, c, room, ws, stop, wait, timer, bad } */
var BAD = {}; /* 使えなかった部屋（大きすぎるなど）。開き直すまで、つなぎ直さない */
var STASH = {}; /* 素材の、PC ごとの項目（id ごと）。素材の追加を元に戻して、やり直したときのため */
var down = false, composing = false, typed = 0, applying = false, was = {}, lockAt = 0, leadWas = false;

/** 同時に編集しているか */
export function coLive() { return !!(K && K.room.phase === 'live' && K.c.p === P); }
/** 部屋に入る途中か（中身を待っている・写しを残している） */
export function coJoining() { return !!(K && (K.room.phase === 'wait' || K.keep)); }
/** ファイルのロックを持つ人か（いちばん先に入った、編集できる人） */
export function coLead() { return coLive() && K.room.lead(); }
function canSend() { return !!(K && !K.keep && K.room.doc && K.room.write && (K.room.phase === 'live' || (K.room.phase === 'off' && K.room.undo)) && K.c.p === P); }
/** 編集できるほかのメンバーが、今も同じ内容を持っているか（自分の変更は、そのメンバーの画面にもある） */
/* 通信が切れた直後は、部屋にいるように見えても届いていない。送りきれていない分があるときも、届いたとはみなさない */
function sent() { return navigator.onLine !== false && !(K.ws && K.ws.bufferedAmount); }
export function coKept() { return coLive() && sent() && people().some(function (p) { return p.w; }); }
function people() { return K ? [].slice.call(Array.from(K.room.peers.values())).sort(function (a, b) { return a.id - b.id; }) : []; }
function color(id) { return COLORS[id % COLORS.length]; }
/** シーケンスを知らない前の版の画面が、同時編集に入っているか（保存でほかのシーケンスが消えるので、増やさない） */
export function coOld(v) { return people().some(function (p) { return p.s && !(p.s.v >= (v || 2)); }); }
/** チームに共有したファイルを開いているか */
export function coTeam() { return !!want(); }
/** チームの管理者か（部屋に入るときにサーバーが答えたもの） */
export function coAdmin() { return !!(K && K.adm && K.c.p === P); }
export function coApplying() { return applying; }
/** f の変更を、元に戻す記録に入れずに送る（ロックの設定・ロックされた中身を戻したとき） */
export function coPut(f) { flush(); f(); if (canSend()) writeProject(K.room.doc, P, 'lock'); }
/* 同じシーケンスを開いている人か */
function here(p) { return (p.s.q || MAIN) === seqId(P); }
function nameOf(p) { return (p.s && p.s.n) || 'メンバー'; }

/* ---------- 手元の変更を送る ---------- */
function stash() { P.media.forEach(function (m) { var o = {}; LOCAL.forEach(function (k) { if (m[k] !== undefined) o[k] = m[k]; }); STASH[m.id] = o; }); }
function flush() { if (canSend() && !applying) writeProject(K.room.doc, P, MINE); }
/** 編集のたびに（store.ts の saveP から） */
export function coTouch() { if (!applying) flush(); }
/** 元に戻すの区切り（store.ts の mark から。変える前に呼ばれる） */
export function coMark() { if (!canSend() || !K.room.undo) return; flush(); K.room.undo.stopCapturing(); }
function texts() { if (!P.seqs) return null; var o = {}; eachSeq(P).forEach(function (s) { o[s.id] = JSON.stringify([s.clips, s.tracks]); }); return o; }
/** 元に戻す・やり直し：自分の変更だけ。同時に編集していなければ false（今までの方法を使う） */
export function coUndo(re) {
  if (!coLive() || !K.room.write) return false;
  flush(); stash();
  var u = K.room.undo, a = texts(); u.stopCapturing();
  if (!(re ? u.redoStack : u.undoStack).length) { toast(re ? 'やり直せる操作はありません' : '元に戻せる操作はありません'); return true; }
  if (re) u.redo(); else u.undo();
  /* ロックされたシーケンスが変わったら、その分だけを戻す */
  if (applyLocal()) { draw(); return true; }
  /* 戻したのがほかのシーケンスなら、それを開く */
  var b = a && texts(); if (b) { var c = seqId(P), to = Object.keys(b).filter(function (k) { return a[k] !== b[k]; }); if (to.length && to.indexOf(c) < 0) goSeq(to[0]); }
  toast(re ? 'やり直しました' : '元に戻しました');
  return true;
}

/* ---------- ほかの人の変更を受け取る ---------- */
function hold() { return !!(K && K.keep) || down || !!DRAG || composing || Date.now() - typed < 1200 || !!(X && X.run) || progressOn(); }
function applyLocal() {
  apply(false, true); var bad = false;
  coPutQuiet(function () { bad = lockGuard(); }); return bad;
}
function coPutQuiet(f) { f(); if (canSend()) writeProject(K.room.doc, P, 'lock'); }
/* 部屋に入ると、画面の中身は部屋のものに置き換わる。手元にクラウドへ保存していない変更があり、部屋の中身と違うときは、先に写しを残す。
   残せなければ入らない（変更を失わないため） */
function keepMine() {
  var k = K, e = webCur(); if (k.kept || !(S.dirty || (e && e.sd)) || !differs(k.room.doc, P)) return false;
  k.keep = true;
  webKeepCopy().then(function (name) {
    k.kept = true; k.keep = false; if (K !== k) return;
    apply(true); toast('ほかのメンバーの内容を開きました。クラウドに保存していなかった変更は、「' + name + '」として' + (HOST ? 'この PC' : 'このブラウザ') + 'に残しました');
  }, function (er) {
    k.keep = false; if (K !== k) return;
    BAD[k.key] = 1; leave(); var o = S.od; if (o && !o.ro) coLock(o, false);
    toast('未保存の変更を残せなかったため、同時編集に参加しませんでした：' + (er && er.message || er)); draw();
  });
  return true;
}
/* ほぼ同時に、同じトラックの同じ場所へクリップを置いたとき：どちらも残して、片方を空いているトラックへ移す。
   全員が直すとぶつかるので、いちばん先に入った人の画面だけが、少し待ってから（動かしている途中かもしれないので）直して送る。
   もとから重なっていたものは変えない */
var CLASH = new Map(), clashAt = 0;
function clash(n) {
  var a = overlapMap(P), b = overlapMap(n);
  b.pairs.forEach(function (k) { if (a.pairs.has(k)) return; var q = k.split('|'); CLASH.set(k, a.at.get(q[0]) !== b.at.get(q[0]) && a.at.get(q[1]) === b.at.get(q[1]) ? q[0] : q[1]); clashAt = Date.now(); });
}
function part() {
  if (!CLASH.size || Date.now() - clashAt < 1500) return; if (!coLead() || !canSend()) { if (Date.now() - clashAt > 15000) CLASH.clear(); return; } if (hold()) return;
  var n = 0; coPut(function () { n = partClips(P, CLASH, function (id) { return !!lockOf(id); }); }); CLASH.clear();
  if (n) { saveP(); draw(); sync(S.t.edit, !!E.playing); toast('ほかのメンバーと同じ場所に配置されたクリップを、空いているトラックに移動しました'); }
}
function apply(first, own, n1) {
  if (!K || !K.room.doc || K.c.p !== P) return;
  if (first && keepMine()) return;
  applying = true;
  try {
    stash();
    var n = readProject(K.room.doc, null), now = {}, was = seqId(P);
    openSeq(n, was); if (!first && !own) clash(n);
    P.media.forEach(function (m) { now[m.id] = m; });
    /* 素材は、読み込みの途中の処理が同じものを指しているので、入れ物を変えずに中身だけを合わせる */
    n.media = (n.media || []).map(function (m) {
      var o = now[m.id] || {}, l = STASH[m.id];
      Object.keys(o).forEach(function (k) { if (m[k] === undefined && LOCAL.indexOf(k) < 0) delete o[k]; });
      Object.assign(o, m, now[m.id] ? null : l || (m.file ? (HOST ? { missing: 1, coBy: 1 } : { coBy: 1 }) : null));
      return o;
    });
    Object.keys(P).forEach(function (k) { if (n[k] === undefined && LOCAL_TOP.indexOf(k) < 0) delete P[k]; });
    Object.assign(P, n);
    LISTS.forEach(function (k) { if ((k === 'tracks' || k === 'clips') && !P[k]) P[k] = []; });
    S.sel = S.sel.filter(function (id) { return C(id); });
    FAN.snap = null;
    /* 届いたのが保存の知らせだけなら、変更ではない（ほかの変更と一緒なら、保存に入っていないかもしれないので未保存のまま） */
    if (!(K.svd && n1 === 1)) { S.dirty = true; S.edN = (S.edN || 0) + 1; S.edAt = Date.now(); }
    K.svd = 0;
    seqMoved(was);
    if (!own) lockBase();
    clampProg(); saveP(); draw(); sync(S.t.edit, !!E.playing);
  } finally { applying = false; }
  if (first) { setHIST([]); setREDO([]); toast('同時編集に参加しました'); }
}

/* ---------- つなぐ・離れる ---------- */
function want() {
  var c = S.od;
  if (!c || c.p !== P || !teamBase() || !teamWho()) return null;
  if (c.pv === 'tm') return { pj: c.tm, prov: 'tm', fid: c.id };
  return c.sh ? { pj: c.sh.pj, prov: c.sh.pv, fid: c.sh.fid } : null;
}
function leave() {
  if (!K) return;
  var k = K; K = null; k.stop = true; clearTimeout(k.timer);
  var live = k.room.phase === 'live' || !!k.room.undo;
  k.room.stop();
  /* 同時に編集していたあいだの「元に戻す」の記録は、ほかの人の変更も戻してしまうので使わない */
  if (live && k.c.p === P) { setHIST([]); setREDO([]); }
  was = {}; leadWas = false; PROG = {};
}
function start(w, key) {
  var k = K = { media: new CoMedia(mediaHooks()), key: key, c: S.od, stop: false, wait: 2000, timer: 0, ws: null, room: null };
  k.room = new CoRoom({
    connect: function (room) { k.room = room; link(k, w); },
    hold: hold, flush: flush, apply: function (first, n) { apply(first, false, n); },
    seed: function (doc) { writeProject(doc, P, 'seed'); },
    phase: function (p) { if (K !== k) return; if (p === 'live') { setHIST([]); setREDO([]); } head(); },
    peers: function () { if (K === k) peersChanged(); },
    note: function (from, m) { if (K === k) k.media.note(from, m); },
    part: function (from, r, b) { if (K === k) k.media.part(from, r, b); },
    comment: function (c) { if (K === k) cmGot(c); },
    denied: function (r) {
      if (K !== k) return;
      BAD[key] = 1; leave();
      var o = S.od; if (o && !o.ro) coLock(o, false);
      toast(r === 'big' ? 'プロジェクトが大きすぎるため、同時編集できません' : '同時編集を続けられませんでした'); draw();
    }
  });
}
function link(k, w) {
  var again = function () { if (k.stop) return; clearTimeout(k.timer); k.timer = setTimeout(function () { link(k, w); }, k.wait); k.wait = Math.min(60000, k.wait * 2); };
  teamApi('p/' + encodeURIComponent(w.pj) + '/edticket', { prov: w.prov, fid: w.fid }).then(function (j) {
    if (k.stop) return;
    if (K === k) { cmLoad(k.key, w, j); if (j.write != null) coPerm(S.od, j.write); k.adm = !!j.adm; }
    if (!j.ws) { k.stop = true; return; }
    var ws = new WebSocket(teamBase().replace(/^http/, 'ws') + '/api/p/' + encodeURIComponent(w.pj) + '/edws?prov=' + w.prov + '&fid=' + encodeURIComponent(w.fid) + '&t=' + encodeURIComponent(j.t));
    ws.binaryType = 'arraybuffer'; k.ws = ws;
    ws.onopen = function () { if (k.stop) { ws.close(); return; } k.wait = 2000; k.room.opened({ send: function (d) { if (ws.readyState === 1) ws.send(d); }, close: function () { ws.close(); } }); tell(); };
    ws.onmessage = function (e) { if (!k.stop) k.room.receive(typeof e.data === 'string' ? e.data : new Uint8Array(e.data)); };
    ws.onclose = function () { if (k.stop) return; k.room.closed(); again(); };
  }, function (e) { if (e && (e.status === 403 || e.status === 404)) k.stop = true; else again(); });
}

/* ---------- 人の表示 ---------- */
var PLAY = null; /* 再生を始めた位置と時刻（知らせたもの） */
/** その人の再生ヘッド。再生中なら、知らせが来てからの時間を足す */
function headOf(p) { return (+p.s.t || 0) + (p.s.pl ? (Date.now() - p.at) / 1000 : 0); }
/** 自分の状態。ok：このファイルに保存できる（ロックを持っているか、持っている人と同時に編集している） */
function tell() {
  if (!K) return;
  var t = teamWho() || {}, held = DRAG && (DRAG.k === 'move' || DRAG.k === 'trim' || DRAG.k === 'gain' || DRAG.k === 'fade') && DRAG.moved;
  var o = { v: 4, n: String(t.name || '').slice(0, 40), q: P.seqs ? seqId(P) : undefined, sel: S.sel.slice(0, 12), ed: held ? S.sel.slice(0, 12) : [], ok: !(S.od && S.od.ro), b: held ? Math.floor(Date.now() / 3000) : 0 };
  /* 再生中は、始めた位置だけを送り、進みは受け取る側で計算する（ずれたとき・20 秒ごとに送り直す） */
  var now = Date.now(), at = Math.round(S.t.edit * 20) / 20, key = JSON.stringify(o);
  if (!E.playing) PLAY = null;
  else if (!PLAY || PLAY.key !== key || now - PLAY.at > 20000 || Math.abs(PLAY.t + (now - PLAY.at) / 1000 - S.t.edit) > 0.8) PLAY = { t: at, at: now, key: key };
  o.t = PLAY ? PLAY.t : at; if (PLAY) o.pl = 1;
  K.room.setState(o);
}
function peersChanged() {
  /* 自分だけになったら、まだクラウドに保存していない変更があることを、このブラウザの写しに記す */
  if (S.dirty && S.od && S.od.p === P && !coKept()) webUnsaved(true);
  var now = {}; people().forEach(function (p) { if (p.s) now[p.id] = nameOf(p); });
  var names = K.room.phase !== 'off';
  if (names) {
    Object.keys(now).forEach(function (id) { if (!was[id] && was.ready) toast(now[id] + 'さんが参加しました'); });
    Object.keys(was).forEach(function (id) { if (id !== 'ready' && !now[id]) toast(was[id] + 'さんが退出しました'); });
    var key = JSON.stringify(now); now.ready = 1; was = now;
    if (K.pk !== key) { K.pk = key; head(); }
  } else was = {};
  marks();
}
function marks() { var el = document.querySelector('[data-co]'); if (el) el.innerHTML = coMarks(); }
/** タイムラインに重ねる、ほかの人の再生ヘッドと選んでいるクリップ（pages/edit.ts） */
export function coMarks() {
  if (!coLive()) return '';
  var pps = S.pps || 10;
  return people().map(function (p) {
    if (!p.s || !here(p)) return '';
    var col = color(p.id), nm = h(nameOf(p)), o = '';
    (Array.isArray(p.s.sel) ? p.s.sel : []).forEach(function (id, i) {
      var c = C(id), r = c && ROWS.filter(function (z) { return z.id === c.tr; })[0]; if (!r) return;
      var ed = (p.s.ed || []).indexOf(id) >= 0;
      o += '<div class="coc' + (ed ? ' ed' : '') + '" style="left:' + (c.start * pps).toFixed(1) + 'px;width:' + Math.max(2, (c.out - c.in) * pps).toFixed(1) + 'px;top:' + r.y + 'px;height:' + r.h + 'px;--co:' + col + '">' + (i ? '' : '<span>' + nm + '</span>') + '</div>';
    });
    return o + '<div class="coh" style="left:' + (headOf(p) * pps).toFixed(1) + 'px;--co:' + col + '"><span>' + nm + '</span></div>';
  }).join('');
}
export function coLayer() { return K ? '<div data-co aria-hidden="true">' + coMarks() + '</div>' : ''; }
/** 上の帯：つながっている人（render.ts） */
export function coHead() {
  var L = K ? people().filter(function (p) { return p.s; }) : []; if (!L.length) return '';
  return '<span class="av coav" role="group" aria-label="同じプロジェクトを開いているメンバー">' + L.slice(0, 6).map(function (p) {
    var t = nameOf(p) + (p.w ? '' : '（閲覧者）'); return '<span style="background:' + color(p.id) + ';color:#fff" title="' + h(t) + '" role="img" aria-label="' + h(t) + '">' + h(Array.from(nameOf(p))[0] || '') + '</span>';
  }).join('') + (L.length > 6 ? '<span style="background:var(--bg3);color:var(--tx)">+' + (L.length - 6) + '</span>' : '') + '</span>';
}
/** ほかの人がドラッグしているクリップか（editOps.ts の locked）。知らせが 8 秒とだえたら解除する */
export function coHeld(c) {
  if (!K || !c || !coLive()) return false;
  return people().some(function (p) { return p.s && here(p) && p.s.ed && p.s.ed.indexOf(c.id) >= 0 && Date.now() - p.at < HELD; });
}

/* ---------- 保存 ---------- */
/** ほかの人が追加した素材を、まだ受け取り終えていない数（onedrive.ts の odSave）。だれも持っていないものは数えない（保存できなくなるため） */
export function coLack() { return K ? P.media.filter(function (m) { return m.coBy && K.media.hope(m.id); }).length : 0; }

/* ---------- 素材のファイル（core/coMedia.ts） ---------- */
var PROG = {}; /* 受け取っている素材の進み具合 */
/** 受け取っている途中なら 0〜1、待っている間は 0、受け取っていなければ null */
export function coProg(m) { return PROG[m.id] != null ? PROG[m.id] : m.coBy && K && coLive() && K.media.hope(m.id) ? 0 : null; }
/** 素材欄に出す言葉（受け取り中・受け取れなかった）。ふつうの素材は '' */
export function coText(m) { var p = coProg(m); return p != null ? '受け取り中 ' + Math.round(p * 100) + '%' : m.coBy ? '受け取れませんでした' : ''; }
/* だれも持っていないと分かった素材を、一度だけ知らせる */
var LOST = {};
function lost() {
  P.media.forEach(function (m) {
    if (!m.coBy) { delete LOST[m.id]; return; }
    if (LOST[m.id] || !people().length || K.media.hope(m.id)) return;
    LOST[m.id] = 1; delete PROG[m.id]; drawWhenIdle();
    toast('「' + (m.n || m.f) + '」を受け取れませんでした。追加したメンバーに、もう一度読み込んでもらってください');
  });
}
function lacks(m) { return !!m.file && !m.loading && (HOST ? !!(m.missing || !m.path) : !m.url); }
function mediaOf(id) { return P.media.filter(function (m) { return m.id === id; })[0] || null; }
function mediaHooks() {
  return {
    peers: function () { return people().filter(function (p) { return p.w; }).map(function (p) { return p.id; }); },
    note: function (to, n) { if (K) K.room.sendNote(to, n); },
    part: function (to, r, b) { if (K) K.room.sendPart(to, r, b); },
    source: function (id) {
      var m = mediaOf(id); if (!m || !m.file || (HOST && lacks(m))) return Promise.resolve(null);
      var th = m.thumb && m.thumb.length < 40000 ? m.thumb : undefined;
      if (HOST) return Promise.resolve({ size: m.size || 0, th: th, read: function (a, b) {
        return fetch(HOST.media.url(m.path), { headers: { Range: 'bytes=' + a + '-' + (b - 1) } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(function (x) { return new Uint8Array(x); }); } });
      return IDB.get('files', id).then(function (f) { return f && f.arrayBuffer && !lightOf(m, f.size) /* 軽い版は渡さない */ ? { size: f.size, th: th, read: function (a, b) { return f.slice(a, b).arrayBuffer().then(function (x) { return new Uint8Array(x); }); } } : null; });
    },
    sink: function (id, size, th) {
      var m = mediaOf(id) || {}, p = P, name = m.f || m.n || 'media', parts = [], path = '';
      return {
        write: function (b, at) {
          if (P !== p) return Promise.reject(new Error('closed'));
          if (HOST) return HOST.media.coPart(id, name, at, size, b).then(function (x) { path = x; });
          parts.push(new Blob([b])); return Promise.resolve();
        },
        end: function () {
          var x = mediaOf(id); if (P !== p || !x) return Promise.resolve();
          if (HOST) return Promise.resolve(got(x, path, null, th));
          var f = asMedia(new Blob(parts), name);
          return IDB.put('files', id, f).then(function (ok) { if (!ok) throw new Error('store'); got(x, '', f, th); });
        }
      };
    },
    progress: function (id, v) {
      PROG[id] = v; var t = '受け取り中 ' + Math.round(v * 100) + '%';
      document.querySelectorAll('[data-coprog]').forEach(function (e) { if (e.dataset.coprog === id) e.textContent = t; });
      if (!v) drawWhenIdle();
    }
  };
}
/* 受け取り終えた素材を使えるようにする */
function got(m, path, f, th) {
  delete PROG[m.id]; delete m.coBy; delete m.missing;
  if (th && !m.thumb) m.thumb = th;
  if (path) {
    m.path = path; delete m.rel; delete m.proxyPath;
    HOST.media.probe([path]).then(function (l) { var i = l[0] && l[0].info; if (i) { m.size = l[0].size; m.pl = i.playable ? 1 : 0; m.np = i.needsProxy ? 1 : 0; m.px = m.np ? 0 : -1; } }).catch(function () { })
      .then(function () { m.url = mediaUrl(m); queueJobs(m); ready(m); });
    return;
  }
  m.url = URL.createObjectURL(f);
  if (m.k !== '画像' && !m.noAudio && !m.peaks) peaksOf(m, f);
  ready(m);
}
function ready(m) { delete E.imgs[m.id]; clearFxCache(); saveP(); drawWhenIdle(); toast('「' + (m.n || m.f) + '」を受け取りました'); }
/** 保存したことを、ほかの人に知らせる（新しい版の印。次に保存する人が使う） */
export function coSaved(c, auto) {
  if (!coLive() || !K.room.write) return;
  K.room.doc.getMap('co').set('saved', { e: c.eTag, v: c.sh ? c.sh.ver + 1 : 0, by: K.room.id, n: (teamWho() || {}).name || '', a: auto ? 1 : 0 });
}
function watchSaved() {
  var d = K && K.room.doc; if (!d || K.seen === d) return; K.seen = d;
  d.getMap('co').observe(function (e, tr) {
    var v = d.getMap('co').get('saved'); if (!v || !K || v.by === K.room.id || tr.origin !== 'remote') return;
    K.svd = 1; coSavedBy(v);
  });
}

/* ---------- 定期の処理 ---------- */
function tick() {
  var w = want(), key = w ? w.pj + '/' + w.prov + '/' + w.fid : '';
  if (K && (K.key !== key || K.c.p !== P)) { leave(); draw(); }
  cmDrop(key);
  if (!K && key && !BAD[key]) start(w, key);
  if (!K) return;
  K.c = S.od;
  K.room.drain(); watchSaved(); tell(); part();
  if (!coLive()) return;
  if (people().some(function (p) { return p.s && p.s.pl; })) marks();
  K.media.want(P.media.filter(lacks).map(function (m) { return m.id; }));
  lost();
  /* ロックを持っている人と同時に編集していれば、読み取り専用を解除する */
  if (K.c.ro && !K.c.ro.viewer && K.room.write && people().some(function (p) { return p.w && p.s && p.s.ok; })) { K.c.ro = null; tell(); draw(); }
  var lead = K.room.lead() && !K.c.ro;
  if (lead && (!leadWas || Date.now() - lockAt > LOCKT)) { lockAt = Date.now(); coLock(K.c, true); }
  leadWas = lead;
}

/** コメントを、つながっている人に伝える（comments.ts） */
export function coComment(c) { if (K) K.room.sendComment(c); }
/** コメントを受け取れるか（部屋につながっているか） */
export function coLinked() { return !!(K && K.room.phase !== 'off'); }

export function init() {
  document.addEventListener('pointerdown', function () { down = true; }, true);
  ['pointerup', 'pointercancel'].forEach(function (k) { document.addEventListener(k, function () { down = false; setTimeout(function () { if (K) { flush(); K.room.drain(); tell(); } }, 0); }, true); });
  document.addEventListener('compositionstart', function () { composing = true; }, true);
  document.addEventListener('compositionend', function () { composing = false; typed = Date.now(); }, true);
  document.addEventListener('input', function (e) { if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') typed = Date.now(); }, true);
  addEventListener('blur', function () { down = false; });
  setInterval(tick, TICK);
}
