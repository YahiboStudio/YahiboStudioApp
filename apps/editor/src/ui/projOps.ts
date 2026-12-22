// @ts-nocheck
/* Yahibo Media Browser の「プロジェクト」（core/projMedia.ts）との受け渡し。
   開いているプロジェクトの素材は、Media Browser が直接書き換えず、ここに頼む（編集中の内容を上書きしないため）。
   - デスクトップ版：Rust（projmedia.rs）が知らせる
   - ブラウザ版：開いている間は navigator.locks で印を持ち、頼みごとは BroadcastChannel で受ける。
     素材のファイルは、Media Browser が先にそのプロジェクトの IndexedDB の files に入れておく */
import { applyOps } from '../core/projMedia';
import { typed } from '../core/mime';
import { historyTick } from './history';
import { M, P } from './project';
import { S } from './state';
import { IDB, changed, flushWeb, mark, setHIST, setREDO } from './store';
import { HOST, JOBS, mediaUrl, queueJobs, saveNow } from './desktop';
import { E, dropEl, clearFxCache } from './engine';
import { toast } from './menus';
import { draw } from './render';
import { lockUses } from './seqLock';

export var PM_CH = 'matsuko.projmedia';
export function pmLock(id) { return 'matsuko.proj.' + id; }
var release = null, webId = '';

/** ブラウザ版：これから開くプロジェクトの印を持つ（Media Browser が書いている間は待つ。長くても 3 秒） */
export function holdWeb(id) {
  if (release) { release(); release = null; }
  webId = id;
  if (typeof navigator === 'undefined' || !navigator.locks) return Promise.resolve();
  return new Promise(function (ok) {
    var t = setTimeout(ok, 3000);
    navigator.locks.request(pmLock(id), { mode: 'shared' }, function () {
      clearTimeout(t); ok();
      if (webId !== id) return;
      return new Promise(function (r) { release = r; });
    }).catch(function () { clearTimeout(t); ok(); });
  });
}

function webUrl(m) {
  return IDB.get('files', m.id).then(function (b) {
    if (!b) throw new Error('素材のファイルがありません');
    if (m.url) URL.revokeObjectURL(m.url);
    m.url = URL.createObjectURL(typed(b, m.f || ''));
  });
}

/** 頼まれた操作を、開いているプロジェクトに当てて保存する */
export function runOps(ops) {
  var adds = [], hit = []; ops.forEach(function (o) { if (o.t === 'add') adds = adds.concat(o.media); else if (o.t === 'rm') hit = hit.concat(o.ids); else if (o.t === 'swap') hit.push(o.from); });
  if (hit.length && lockUses(hit)) return Promise.reject(new Error('ほかのメンバーがロックしているシーケンスで使用中の素材は、変更できません'));
  /* 追加する素材のファイルを先に読めるようにする（読めなければ、何も変えない） */
  return (HOST ? Promise.resolve() : Promise.all(adds.map(webUrl))).then(function () { return historyTick('media'); }).then(function () {
    mark();
    var old = {}; P.media.forEach(function (m) { old[m.id] = m; });
    var r = applyOps(P, ops);
    r.removed.forEach(function (id) {
      var m = old[id];
      if (HOST) { HOST.media.cancel([id]); delete JOBS[id]; } else { if (m && m.url) URL.revokeObjectURL(m.url); IDB.del('files', id); }
      dropEl(id); delete E.imgs[id];
      if (S.media === id) S.media = P.media[0] ? P.media[0].id : null;
      if (S.src === id) S.src = null;
    });
    /* 削除した素材を使うクリップが戻ると中身がなくなるので、取り消しの記録は消す */
    if (r.removed.length) { setHIST([]); setREDO([]); }
    S.sel = S.sel.filter(function (id) { return P.clips.some(function (c) { return c.id === id; }); });
    var fresh = r.added.concat(r.linked).map(M).filter(Boolean);
    return Promise.all(fresh.map(function (m) {
      dropEl(m.id); delete E.imgs[m.id];
      if (HOST) { delete m.proxyPath; m.px = m.np ? 0 : -1; m.url = mediaUrl(m); return null; }
      return r.linked.indexOf(m.id) >= 0 ? webUrl(m) : null;
    })).then(function () {
      clearFxCache(); changed(); draw();
      if (HOST) fresh.forEach(function (m) { queueJobs(m, r.linked.indexOf(m.id) >= 0); });
      toast('Media Browser で素材を変更しました');
      return HOST ? saveNow().then(function (ok) { if (!ok) throw new Error('保存できませんでした'); }) : flushWeb();
    });
  });
}

var busy = false, again = false;
function takeDesk() {
  if (busy) { again = true; return; }
  busy = true;
  HOST.pmTake().then(function (L) {
    return (L || []).reduce(function (p, x) {
      return p.then(function () { return runOps(x.ops); }).then(function () { return null; }, function (e) { return String(e && e.message || e); }).then(function (err) { return HOST.pmDone(x.id, err); });
    }, Promise.resolve());
  }).catch(function () { }).then(function () { busy = false; if (again) { again = false; takeDesk(); } });
}

export function initProjOps() {
  if (HOST) { if (HOST.onProjectOps) HOST.onProjectOps(takeDesk); return; }
  if (typeof BroadcastChannel === 'undefined') return;
  var ch = new BroadcastChannel(PM_CH), q = Promise.resolve();
  ch.onmessage = function (e) {
    var d = e.data;
    /* 止まっていたタブがあとから受けたときは、期限（exp）が過ぎているので当てない */
    if (!d || !d.ops || d.proj !== webId || Date.now() > d.exp) return;
    ch.postMessage({ got: d.id });
    q = q.then(function () { return runOps(d.ops); }).then(function () { ch.postMessage({ re: d.id }); }, function (x) { ch.postMessage({ re: d.id, err: String(x && x.message || x) }); });
  };
}
