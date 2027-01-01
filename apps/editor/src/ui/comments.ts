// @ts-nocheck
/* ================================================================
   コメント（docs/next-features-plan.md の「共同作業」C4）
   - チームに共有したファイル・チームの保存先のファイルに、時刻を付けて書く。閲覧者も書ける
   - サーバー（/api/p/<id>/edcm）に保存する。プロジェクトのファイルには入れないので、ロックや保存と関係なく書ける
   - サーバーの使用量を抑えるため、定期的には聞きに行かない
     ・開いたとき・つなぎ直したとき：同時編集のチケットの返事に入っている（collab.ts の link）
     ・ほかの人が書いたとき：同時編集の部屋を通して届く（cmGot）
     ・部屋につながっていないときだけ、コメントのタブを開いたときに読み直す（1 分に 1 回まで）
   ================================================================ */
import { S } from './state';
import { h, A, btn, ibt, tc } from './util';
import { setProg } from './engine';
import { draw } from './render';
import { toast } from './menus';
import { ACT } from './actions';
import { drawWhenIdle } from './desktop';
import { teamApi, teamWho } from './onedrive';
import { coComment, coLinked } from './collab';
import { close, dlg } from './mediaLink';
import { MAIN, seqId, seqList } from '../core/seqs';
import { goSeq } from './seqs';
import { P } from './project';

var COLORS = ['#c4373b', '#2f7a3d', '#0068bd', '#b3480a', '#7a3aae', '#0b7469', '#b02e80', '#7d5a3a'];
var MAX = 1000;
var CM = null; /* { key, w, list, names, at } いま開いているファイルのコメント */
var F = 'open', ON = '', MODE = null, TEXT = '', BUSY = false; /* 絞り込み・選んでいるコメント・返信や編集の相手・書きかけの文 */

/* ---------- 読む ---------- */
export function cmLoad(key, w, j) {
  if (!Array.isArray(j.cm)) return; /* 前の版のサーバー */
  var first = !CM || CM.key !== key;
  CM = { key: key, w: w, list: j.cm, names: j.names || [], at: Date.now() };
  if (first) { ON = ''; MODE = null; TEXT = ''; }
  drawWhenIdle();
}
/** ファイルを閉じた・切り替えた */
export function cmDrop(key) { if (CM && CM.key !== key) { CM = null; MODE = null; TEXT = ''; drawWhenIdle(); } }
function put(c) {
  if (!CM || !c || typeof c.id !== 'string') return;
  if (c.del) { CM.list = CM.list.filter(function (x) { return x.id !== c.id && x.root !== c.id; }); if (MODE && !one(MODE.id)) { MODE = null; } return; }
  if (typeof c.body !== 'string') return;
  var i = CM.list.findIndex(function (x) { return x.id === c.id; });
  if (i < 0) CM.list.push(c); else if ((c.up || 0) >= (CM.list[i].up || 0)) CM.list[i] = c;
}
/** あとから届いた一覧を足す（知らせは出さない） */
export function cmMerge(L) { if (!CM || !Array.isArray(L)) return; L.forEach(put); drawWhenIdle(); }
/** ほかの人が書いた・直した・削除した（collab.ts から） */
export function cmGot(c) {
  if (!CM || !c) return;
  var isNew = !c.del && typeof c.body === 'string' && !one(c.id);
  put(c);
  if (isNew) toast((c.name || 'メンバー') + 'さんが' + (toMe(c) ? 'あなた宛てに' : '') + (c.root ? '返信しました' : 'コメントしました'));
  drawWhenIdle();
}
/** いま開いているファイルの、コメントの場所（{ pj, prov, fid }） */
export function cmWhere() { return CM && CM.w; }
function refresh() {
  /* 部屋につながっていても、確認用のページで書かれたコメントは届かないので、5 分に 1 回までは読み直す */
  if (!CM || Date.now() - CM.at < (coLinked() ? 300000 : 60000)) return;
  var k = CM; k.at = Date.now();
  teamApi('p/' + encodeURIComponent(k.w.pj) + '/edcm?prov=' + k.w.prov + '&fid=' + encodeURIComponent(k.w.fid)).then(function (j) { if (CM === k) cmLoad(k.key, k.w, j); }).catch(function () { });
}

/* ---------- 書く ---------- */
function post(o) {
  if (!CM || BUSY) return Promise.resolve(false);
  var k = CM; BUSY = true;
  return teamApi('p/' + encodeURIComponent(k.w.pj) + '/edcm', Object.assign({ prov: k.w.prov, fid: k.w.fid }, o)).then(function (j) {
    BUSY = false; if (CM !== k) return false;
    if (!j.c) throw new Error(j.error || 'サーバーに接続できません');
    put(j.c); coComment(j.c); return j.c;
  }).catch(function (e) { BUSY = false; toast('コメントを保存できませんでした：' + e.message); return false; });
}
function send() {
  var el = document.querySelector('[data-cmt]'), v = (el ? el.value : TEXT).trim();
  if (!v) return el && el.focus();
  var m = MODE, o = m && m.k === 'ed' ? { op: 'edit', id: m.id, body: v } : m ? { op: 'add', root: m.id, body: v } : { op: 'add', sq: P.seqs ? seqId(P) : '', t: Math.round(S.t.edit * 1000) / 1000, body: v };
  post(o).then(function (c) { if (!c) return; TEXT = ''; MODE = null; ON = c.root || c.id; if (o.op === 'add' && !c.root) F = 'open'; draw(); });
}

/* ---------- 画面 ---------- */
function me() { return teamWho() || {}; }
function one(id) { return CM && CM.list.filter(function (x) { return x.id === id; })[0]; }
/* 書いた順に色を決める（8 人までは重ならない） */
function color(pid) { var L = []; CM.list.slice().sort(function (a, b) { return a.at - b.at; }).forEach(function (x) { if (L.indexOf(x.pid) < 0) L.push(x.pid); }); return COLORS[Math.max(0, L.indexOf(pid)) % COLORS.length]; }
function first(n) { return h(Array.from(n || '？')[0]); }
function names() { return (CM ? CM.names : []).slice().sort(function (a, b) { return b.length - a.length; }); }
/** 文の中の @名前（長い名前から先に合わせる） */
function mentions(body) { var out = [], s = body; names().forEach(function (n) { if (s.indexOf('@' + n) >= 0) { out.push(n); s = s.split('@' + n).join(' '); } }); return out; }
function myName() { var p = me().pid, m = CM && CM.list.filter(function (x) { return x.pid === p && x.name; })[0]; return m ? m.name : me().name || ''; }
function toMe(c) { var n = myName(); return !!n && c.pid !== me().pid && mentions(c.body || '').indexOf(n) >= 0; }
function replies(id) { return CM.list.filter(function (x) { return x.root === id; }).sort(function (a, b) { return a.at - b.at; }); }
function threads() { return CM ? CM.list.filter(function (x) { return !x.root; }).sort(function (a, b) { return a.t - b.t || a.at - b.at; }) : []; }
function mine(x) { return toMe(x) || replies(x.id).some(toMe); }
function pick(f) { return threads().filter(function (x) { return f === 'open' ? !x.done : f === 'done' ? !!x.done : mine(x) && !x.done; }); }
function ago(t) {
  var d = (Date.now() - t) / 60000, D = new Date(t), Y = new Date(); Y.setDate(Y.getDate() - 1);
  if (d < 1) return 'たった今'; if (d < 60) return Math.floor(d) + ' 分前';
  if (D.toDateString() === new Date().toDateString()) return Math.floor(d / 60) + ' 時間前';
  return (D.toDateString() === Y.toDateString() ? '昨日' : (D.getMonth() + 1) + '/' + D.getDate()) + ' ' + D.getHours() + ':' + String(D.getMinutes()).padStart(2, '0');
}
function bodyHtml(b) { var s = h(b); names().forEach(function (n, i) { s = s.split('@' + h(n)).join('\u0001' + i + '\u0002'); }); names().forEach(function (n, i) { s = s.split('\u0001' + i + '\u0002').join('<b class="cmat">@' + h(n) + '</b>'); }); return s; }
function who(c) { return '<span class="cmav" style="background:' + color(c.pid) + '" aria-hidden="true">' + first(c.name) + '</span><b>' + h(c.name || '退会したメンバー') + '</b><span class="mu" title="' + h(new Date(c.at).toLocaleString('ja-JP')) + '">' + ago(c.at) + '</span>'; }
function acts(c) { var own = c.pid === me().pid; return own ? ibt('編集', 'cmEd', c.id, 's') + ibt('削除', 'cmDel', c.id, 's') : ''; }
function row(x) {
  var on = ON === x.id;
  return '<div class="cmr' + (on ? ' on' : '') + '" data-cmrow="' + h(x.id) + '"><div class="cmh">' + who(x) + '<button class="cmtc" title="この位置へ移動"' + A('cmGo', x.id) + '>' + (P.seqs && sqOf(x) !== seqId(P) ? h(sqName(x)) + ' ' : '') + tc(x.t) + '</button></div><div class="cmb">' + bodyHtml(x.body) + '</div>' +
    replies(x.id).map(function (r) { return '<div class="cmrp"><div class="cmh">' + who(r) + '</div><div class="cmb">' + bodyHtml(r.body) + '</div>' + (on && acts(r) ? '<div class="cma">' + acts(r) + '</div>' : '') + '</div>'; }).join('') +
    '<div class="cma">' + ibt('返信', 'cmRe', x.id, 's') + ibt(x.done ? '未解決に戻す' : '解決', 'cmDone', x.id, 's') + (on ? acts(x) : '') + (x.done && x.dname ? '<span class="mu">' + h(x.dname) + 'さんが解決</span>' : '') + '</div></div>';
}
/** タブの名前（未解決の数つき） */
export function cmTab() { var n = CM ? pick('open').length : 0; return 'コメント' + (n ? ' ' + n : ''); }
/** 右のパネルの中身（見出しの下） */
export function cmPanel() {
  if (!CM && S.od && (S.od.sh || S.od.pv === 'tm') && teamWho()) return '<div class="cme mu">コメントを読み込んでいます…</div>';
  if (!CM) return '<div class="cme mu">チームに共有したプロジェクトで使えます。<br>クラウドに保存して「チームに共有」をすると、メンバーとコメントをやり取りできます。</div>';
  refresh();
  var L = pick(F), E0 = { open: '未解決のコメントはありません', done: '解決済みのコメントはありません', me: '自分宛てのコメントはありません' }[F], m = MODE, c = m && one(m.id);
  return '<div class="cmf" role="group" aria-label="コメントの絞り込み">' + [['open', '未解決'], ['done', '解決済み'], ['me', '自分宛て']].map(function (f) { return '<button class="b s' + (F === f[0] ? ' pri' : '') + '" aria-pressed="' + (F === f[0]) + '"' + A('cmF', f[0]) + '>' + f[1] + ' ' + pick(f[0]).length + '</button>'; }).join('') + '</div>' +
    '<div class="scroll cml">' + (L.map(row).join('') || '<div class="cme mu">' + E0 + '</div>') + '</div>' +
    '<div class="cmw">' + (c ? '<div class="cmm mu"><span>' + (m.k === 'ed' ? 'コメントを編集' : h(c.name || '') + 'さんに返信') + '</span>' + btn('キャンセル', 'cmX', '', 's') + '</div>' : '') +
    '<div data-cmsug class="cms"></div><textarea class="inp" data-cmt rows="2" maxlength="' + MAX + '" aria-label="コメント" placeholder="コメントを入力（@ で名前を指定）">' + h(TEXT) + '</textarea>' +
    '<div class="cmm">' + (c ? '<span></span>' : '<span class="mu">再生ヘッドの位置：<span data-time="edit">' + tc(S.t.edit) + '</span></span>') + btn(m && m.k === 'ed' ? '保存' : '送信', 'cmSend', '', 's pri') + '</div></div>';
}
/* コメントのシーケンス（増やす前のものは、はじめのシーケンス） */
function sqOf(x) { return x.sq || MAIN; }
function here(x) { return sqOf(x) === seqId(P); }
function hasSeq(x) { return seqList(P).some(function (s) { return s.id === sqOf(x); }); }
function sqName(x) { var s = seqList(P).filter(function (y) { return y.id === sqOf(x); })[0]; return s ? s.name : '（削除したシーケンス）'; }
/** タイムラインの目盛りに出す印（未解決だけ。pages/edit.ts） */
export function cmFlags(pps) {
  return CM ? pick('open').filter(function (x) { return here(x); }).map(function (x) { var t = (x.name || 'メンバー') + '：' + x.body.slice(0, 80); return '<button class="cmfl' + (ON === x.id ? ' on' : '') + '" data-cmfl' + A('cmGo', x.id) + ' style="left:' + (x.t * pps).toFixed(1) + 'px;background:' + color(x.pid) + '" title="' + h(t) + '" aria-label="' + h('コメント：' + t) + '">' + first(x.name) + '</button>'; }).join('') : '';
}
function suggest(el) {
  var box = document.querySelector('[data-cmsug]'); if (!box) return;
  var m = /@([^@\s]*)$/.exec(el.value.slice(0, el.selectionStart)), my = myName();
  box.innerHTML = m ? names().filter(function (n) { return n !== my && n.indexOf(m[1]) === 0 && n !== m[1]; }).sort().slice(0, 6).map(function (n) { return btn('@' + h(n), 'cmAt', n, 's'); }).join('') : '';
}
function focus() { var el = document.querySelector('[data-cmt]'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }

export function init() {
  Object.assign(ACT, {
    cmF: function (v) { F = v; draw(); },
    cmGo: function (id) {
      var x = one(id); if (!x) return; ON = id; S.insTab = 'cm'; F = x.done ? 'done' : F === 'me' && mine(x) ? 'me' : 'open'; if (hasSeq(x)) goSeq(sqOf(x)); setProg(x.t); draw();
      var r = document.querySelector('[data-cmrow="' + id + '"]'); if (r) r.scrollIntoView({ block: 'nearest' });
    },
    cmRe: function (id) { MODE = { k: 're', id: id }; ON = id; TEXT = ''; draw(); focus(); },
    cmEd: function (id) { var x = one(id); if (!x) return; MODE = { k: 'ed', id: id }; TEXT = x.body; draw(); focus(); },
    cmX: function () { MODE = null; TEXT = ''; draw(); },
    cmSend: send,
    cmDone: function (id) { var x = one(id); if (x) post({ op: 'done', id: id, on: !x.done }).then(function (c) { if (c) draw(); }); },
    cmDel: function (id) {
      var x = one(id); if (!x) return; var n = x.root ? 0 : replies(id).length;
      dlg('コメントを削除', '<p>このコメントを削除します' + (n ? '。返信 ' + n + ' 件も削除されます' : '') + '。元に戻せません。</p>', btn('キャンセル', 'dlgNo', '', 'sec') + btn('削除', 'cmDelOk', id, 'pri'), 420);
    },
    cmDelOk: function (id) { close(); post({ op: 'del', id: id }).then(function (c) { if (c) draw(); }); },
    cmAt: function (n) { var el = document.querySelector('[data-cmt]'); if (!el) return; var i = el.selectionStart, a = el.value.slice(0, i).replace(/@[^@\s]*$/, '@' + n + ' '); el.value = TEXT = a + el.value.slice(i); suggest(el); el.focus(); el.setSelectionRange(a.length, a.length); }
  });
  document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-a="insTab"][data-v="cm"]'), b = t && document.getElementById('tip'); if (b) b.hidden = true; });
  document.addEventListener('input', function (e) { if (e.target.matches && e.target.matches('[data-cmt]')) { TEXT = e.target.value; suggest(e.target); } });
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing && e.target.matches && e.target.matches('[data-cmt]')) { e.preventDefault(); e.stopPropagation(); send(); } }, true);
  document.addEventListener('click', function (e) { var r = e.target.closest && e.target.closest('[data-cmrow]'); if (r && !e.target.closest('button') && ON !== r.dataset.cmrow) { ON = r.dataset.cmrow; draw(); } });
}
