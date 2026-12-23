// @ts-nocheck
/* ================================================================
   台本ページの、Scenario Writer の情報（内部の docs/team-script-plan.md の TS2）
   - 紐づけたチームのプロジェクトの、企画書・構成・キャスト・絵コンテ・台本・メモを表示・編集する
   - Scenario Writer の同時編集の部屋に入り、変えた欄だけを送る（core/swDoc.ts）。形は Scenario Writer と同じ
   - 書ける部分は、サーバーが返すチケットの write に従う
   - サーバーの使用量を抑える：カーソルなどは送らない。写し（D1 の sections）は 30 秒ごとに、自分が変えた部分だけ
   ================================================================ */
import { S } from './state';
import { P } from './project';
import { A, btn, h, tabs } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { draw } from './render';
import { SITE } from '../core/site';
import { HOST } from './desktop';
import { SECS, SwDoc, blankSecs, nid, shiftPos } from '../core/swDoc';
import { scriptSettings, setScriptSetting } from './scriptLink';
import { teamApi, teamBase, teamWho } from './onedrive';
import { teamOk } from './teamScript';
import { dlg } from './mediaLink';
import { sync as syncSel } from './spectrum';

var TABS = [['link', 'クリップとの紐づけ'], ['plan', '企画書'], ['scenes', '構成'], ['cast', 'キャスト'], ['cards', '絵コンテ'], ['rows', '台本'], ['memos', 'メモ']];
var NAME = { plan: '企画書', scenes: '構成・進捗', cards: '絵コンテ', rows: '台本', memos: 'メモ', cast: 'キャスト' }; /* 変更履歴の書き方（Scenario Writer と同じ） */
var NEED = { plan: ['企画担当'], rows: ['台本担当'], scenes: ['企画担当', '台本担当', '講師・ディレクター', '確認担当'], cards: ['台本担当'], cast: ['企画担当', '台本担当'] };
var STS = ['未着手', '作業中', '確認待ち', '完了'], TYPES = ['セリフ', 'ナレーション', '映像指示', 'BGM', '効果音', 'テロップ', 'インタビュー', '場面転換', '権利情報'];
var KINDS = ['メイン', 'サブ', 'ゲスト', 'ナレーション', 'インタビュー', 'エキストラ', 'その他'];
var FLUSH = 30000, KEEP = 180000;
var W = null; /* 開いているプロジェクト { id, d, ws, mem, me, st, err, dirty, timer, wait, away } */

function tab() { return S.swTab || 'link'; }
function path(x) { return 'p/' + encodeURIComponent(W.id) + '/' + x; }

/* ---------- つなぐ ---------- */
function open(id) {
  shut();
  var w = W = { id: id, st: 'load', mem: {}, me: null, dirty: {}, timer: 0, wait: 1000, away: 0, logAt: {}, denied: 0 };
  teamApi(path('sync?since=0')).then(function (j) {
    if (W !== w) return;
    if (!j.member) throw new Error('このプロジェクトのメンバーではありません');
    w.sec = {};
    (j.docs || []).forEach(function (x) {
      var m = /^(members|sections)\/(.+)$/.exec(x.path || ''); if (!m || !x.data) return;
      if (m[1] === 'members') w.mem[m[2]] = x.data;
      else try { w.sec[m[2]] = JSON.parse(x.data.j); } catch (e) { }
    });
    w.me = w.mem[teamWho().pid] || null;
    /* まだ中身のない新しいプロジェクト：先に空の形を作る（管理者だけ） */
    if (!Object.keys(w.sec).length && w.me && (w.me.roles || []).indexOf('管理者') >= 0) return initTeam(id, '', w.me.uid);
  }).then(function () { if (W === w) connect(w); }).catch(function (e) {
    if (W !== w) return; w.st = 'err'; w.err = String(e && e.message || e); paint();
  });
}
/** 新しいチームの最初の中身を書く。書いておかないと、Scenario Writer を開いたときに、その端末に残っている別の台本が入ることがある */
export function initTeam(id, title, uid) {
  var o = blankSecs(title || scriptSettings().teamName || '新しい番組');
  return Promise.all(SECS.map(function (k) {
    return teamApi('p/' + encodeURIComponent(id) + '/write', { op: 'set', path: 'sections/' + k, data: { j: JSON.stringify(o[k]), by: uid || '', ts: Date.now() } });
  }));
}
function mkDoc(w) {
  var d = w.d = new SwDoc({
    changed: function (s) { if (W === w && w.d === d) remote(s); },
    dirty: function (s) { s.forEach(function (k) { w.dirty[k] = 1; }); if (!w.timer) w.timer = setTimeout(function () { flush(w); }, FLUSH); status(); },
    denied: function (why) {
      if (W !== w || w.d !== d) return;
      toast(why === 'big' ? '大きすぎて共有できません' : 'この部分を編集する権限がありません');
      d.stop(); w.dirty = {}; clearTimeout(w.timer); w.timer = 0; mkDoc(w);
      if (++w.denied > 4) { w.st = 'err'; w.err = '変更を保存できませんでした'; return paint(); }
      w.st = 'load'; paint(); connect(w);
    },
    phase: function (on) { if (W !== w || w.d !== d) return; if (on) { w.wait = 1000; var first = w.st !== 'on'; w.st = 'on'; w.off = false; first ? paint() : status(); } else { w.off = true; status(); } },
  });
}
function connect(w) {
  if (!w.d) mkDoc(w);
  var d = w.d;
  var again = function () { if (W !== w || w.d !== d) return; w.off = true; status(); w.re = setTimeout(function () { if (W === w && w.d === d) connect(w); }, w.wait); w.wait = Math.min(w.wait * 2, 30000); };
  teamApi('p/' + encodeURIComponent(w.id) + '/ticket', {}).then(function (j) {
    if (W !== w || w.d !== d) return;
    if (!j.ws) { if (!d.ready) d.load(w.sec || {}); d.write = []; w.ro = true; w.st = 'on'; return paint(); }
    d.write = j.write || [];
    var ws = new WebSocket(teamBase().replace(/^http/, 'ws') + '/api/p/' + encodeURIComponent(w.id) + '/ws?t=' + encodeURIComponent(j.t));
    ws.binaryType = 'arraybuffer';
    ws.onopen = function () { if (w.d === d && W === w) d.opened({ send: function (b) { ws.send(b); }, close: function () { ws.close(); } }); else ws.close(); };
    ws.onmessage = function (e) { if (w.d === d && W === w && typeof e.data !== 'string') d.receive(new Uint8Array(e.data)); };
    ws.onclose = function () { if (W !== w || w.d !== d) return; d.closed(); again(); };
  }).catch(function (e) {
    if (W !== w || w.d !== d) return;
    if (!d.ready && e && e.status) { w.st = 'err'; w.err = String(e.message || e); return paint(); }
    again();
  });
}
function shut() { var w = W; if (!w) return; flush(w); W = null; clearTimeout(w.re); if (w.d) w.d.stop(); }

/** 変えた部分を、サーバーの写し（Portal・取り込み・変更履歴が読むもの）に保存する */
function flush(w, bye) {
  clearTimeout(w.timer); w.timer = 0;
  var ks = Object.keys(w.dirty), uid = w.me && w.me.uid || '', now = Date.now();
  if (!ks.length || !w.d || !w.d.ready) return Promise.resolve();
  w.dirty = {};
  var put = function (body) { var s = JSON.stringify(body).length; return teamApi('p/' + encodeURIComponent(w.id) + '/write', body, !!bye && s < 60000); };
  return Promise.all(ks.map(function (k) {
    return put({ op: 'set', path: 'sections/' + k, data: { j: JSON.stringify(w.d.read(k)), by: uid, ts: now } }).then(function () {
      if (!w.logAt[k] || now - w.logAt[k] > 300000) { w.logAt[k] = now; put({ op: 'add', path: 'log', data: { uid: uid, name: w.me && w.me.name || '', sec: NAME[k], ts: now, msg: NAME[k] + 'を編集' } }).catch(function () { }); }
    });
  })).then(function () {
    if (P.script && ks.some(function (k) { return k === 'rows' || k === 'scenes'; })) S.scrNotice = true;
    /* 企画書の番組名は、チームのプロジェクトの名前にもなる（サーバーが合わせる） */
    var t = ks.indexOf('plan') >= 0 && w.d.get('plan', '', 'title'), st = scriptSettings();
    if (t && st.team === w.id && st.teamName !== t) setScriptSetting('teamName', t);
    if (W === w) status();
  }).catch(function () {
    ks.forEach(function (k) { w.dirty[k] = 1; });
    if (W === w && !w.timer) w.timer = setTimeout(function () { flush(w); }, FLUSH);
  });
}
/** 取り込む前に、手元の変更を保存する */
export function swFlush() { return W ? flush(W) : Promise.resolve(); }

/* ---------- 見る・書く ---------- */
function can(k) { return !!(W && W.d && W.d.can(k)); }
function dis(k) { return can(k) ? '' : ' disabled'; }
function F(sec, id, f) { return ' data-sw="' + h(sec + '|' + id + '|' + f) + '"'; }
function inp(sec, x, f, label, ph) { return '<input class="inp"' + F(sec, x.id || '', f) + ' value="' + h(x[f] || '') + '" aria-label="' + label + '"' + (ph ? ' placeholder="' + ph + '"' : '') + dis(sec) + '>'; }
function area(sec, x, f, label, n) { return '<textarea class="inp swta" rows="' + (n || 2) + '"' + F(sec, x.id || '', f) + ' aria-label="' + label + '"' + dis(sec) + '>' + h(x[f] || '') + '</textarea>'; }
function opts(L, v) { return L.map(function (o) { return '<option value="' + h(o[0]) + '"' + (String(o[0]) === String(v == null ? '' : v) ? ' selected' : '') + '>' + h(o[1]) + '</option>'; }).join(''); }
function sel(sec, x, f, label, L) { var v = x[f] == null ? '' : x[f]; if (v !== '' && !L.some(function (o) { return String(o[0]) === String(v); })) L = L.concat([[v, v]]); return '<select class="inp"' + F(sec, x.id || '', f) + ' aria-label="' + label + '"' + dis(sec) + '>' + opts(L, v) + '</select>'; }
function same(L) { return L.map(function (t) { return [t, t]; }); }
function fld(l, c, cls) { return '<label class="swf' + (cls ? ' ' + cls : '') + '"><span>' + l + '</span>' + c + '</label>'; }
function acts(sec, id, i, n, more) {
  if (!can(sec)) return '<div class="swa"></div>';
  return '<div class="swa"><button class="b s"' + A('swUp', sec + '|' + id) + ' aria-label="上へ" title="上へ"' + (i ? '' : ' disabled') + '>↑</button><button class="b s"' + A('swDown', sec + '|' + id) + ' aria-label="下へ" title="下へ"' + (i < n - 1 ? '' : ' disabled') + '>↓</button>' + (more || '') + '<button class="b s"' + A('swDel', sec + '|' + id) + '>削除</button></div>';
}
function none(t) { return '<div class="mu" style="padding:28px;text-align:center">' + t + '</div>'; }
function sceneOpts(sc) { return sc.map(function (s, i) { return [s.id, 'S' + (i + 1) + '　' + (s.t || '')]; }); }
function live(L) { return L.filter(function (r) { return !r.deleted; }); }

var V = {
  plan: function (d) {
    var p = d.read('plan');
    return '<div class="swform"><div class="swg3">' + fld('番組名', inp('plan', p, 'title', '番組名')) + fld('尺', inp('plan', p, 'len', '尺')) + fld('対象視聴者', inp('plan', p, 'target', '対象視聴者')) + '</div>' +
      fld('テーマ', inp('plan', p, 'theme', 'テーマ')) + fld('番組概要', area('plan', p, 'over', '番組概要', 4)) + fld('企画意図', area('plan', p, 'intent', '企画意図', 4)) + '</div>';
  },
  scenes: function (d) {
    var L = d.read('scenes'), rows = live(d.read('rows')), done = L.filter(function (x) { return +x.s === 3; }).length, pc = L.length ? Math.round(done / L.length * 100) : 0;
    var who = [['', '（未割り当て）']].concat(Object.keys(W.mem).map(function (k) { return [W.mem[k].uid, W.mem[k].name || '名前なし']; }));
    return '<div class="swpg"><span>進捗 ' + pc + '%</span><i><b style="width:' + pc + '%"></b></i><span class="mu">完了 ' + done + ' / ' + L.length + ' シーン</span></div>' +
      '<div class="swr swsc swh"><span>番号</span><span>シーン名</span><span>開始時間</span><span>担当者</span><span>状態</span><span>台本の行</span><span></span></div>' +
      L.map(function (x, i) {
        return '<div class="swr swsc" data-swid="' + h(x.id) + '"><b>S' + (i + 1) + '</b>' + inp('scenes', x, 't', 'シーン名') + inp('scenes', x, 'm', '開始時間') +
          sel('scenes', x, 'w', '担当者', who) + sel('scenes', x, 's', '状態', STS.map(function (t, k) { return [k, t]; })) +
          '<span class="mu">' + rows.filter(function (r) { return r.sceneId === x.id; }).length + ' 行</span>' + acts('scenes', x.id, i, L.length) + '</div>';
      }).join('') + (L.length ? '' : none('シーンはまだありません'));
  },
  cast: function (d) {
    var L = d.read('cast'), sc = d.read('scenes');
    return L.map(function (x, i) {
      var on = Array.isArray(x.scenes) ? x.scenes : [];
      return '<div class="swc" data-swid="' + h(x.id) + '"><div class="swch"><b>' + (i + 1) + '</b><span class="grow"></span>' + acts('cast', x.id, i, L.length) + '</div><div class="swg3">' +
        fld('役名・人物名', inp('cast', x, 'role', '役名・人物名')) + fld('演者', inp('cast', x, 'actor', '演者')) + fld('区分', sel('cast', x, 'kind', '区分', [['', '（なし）']].concat(same(KINDS)))) + '</div>' +
        fld('人物の設定・説明', area('cast', x, 'desc', '人物の設定・説明')) +
        '<div class="swf"><span>出演シーン</span><div class="swck">' + (sc.length ? sc.map(function (s, k) { return '<label><input type="checkbox" data-swcs="' + h(x.id + '|' + s.id) + '"' + (on.indexOf(s.id) >= 0 ? ' checked' : '') + dis('cast') + '> S' + (k + 1) + '　' + h(s.t || '') + '</label>'; }).join('') : '<span class="mu">シーンがありません</span>') + '</div></div>' +
        fld('メモ', inp('cast', x, 'note', 'メモ')) + '</div>';
    }).join('') || none('キャストはまだいません');
  },
  cards: function (d) {
    var L = d.read('cards'), sc = [['', '（シーン未割り当て）']].concat(sceneOpts(d.read('scenes'))), im = {};
    (P.script && P.script.cards || []).forEach(function (c) { if (c.img) im[c.id] = c.img; });
    return L.length ? '<div class="swcds">' + L.map(function (x, i) {
      return '<div class="swc" data-swid="' + h(x.id) + '"><div class="swim">' + (im[x.id] ? '<img src="' + h(im[x.id]) + '" alt="">' : '<span class="mu">画像は共有されていません</span>') + '</div>' +
        (x.name ? '<div class="mu swnm" title="' + h(x.name) + '">' + h(x.name) + '</div>' : '') + fld('シーン', sel('cards', x, 'sceneId', 'シーン', sc)) + fld('説明', area('cards', x, 'cap', '説明')) + acts('cards', x.id, i, L.length) + '</div>';
    }).join('') + '</div>' : none('絵コンテはまだありません');
  },
  rows: function (d) {
    var all = d.read('rows'), L = live(all), sc = sceneOpts(d.read('scenes')), del = all.length - L.length;
    return '<div class="swr swrw swh"><span>番号</span><span>シーン</span><span>時間</span><span>図画・音楽</span><span>映像</span><span>内容</span><span>種別</span><span></span></div>' +
      L.map(function (x, i) {
        return '<div class="swr swrw" data-swid="' + h(x.id) + '"><b title="' + h(x.id) + '">R-' + ('00' + (i + 1)).slice(-3) + '</b>' + sel('rows', x, 'sceneId', 'シーン', sc) + inp('rows', x, 'tm', '時間') + area('rows', x, 'mu', '図画・音楽', 1) + area('rows', x, 'vi', '映像', 1) +
          area('rows', x, 'bd', '内容', 1) + sel('rows', x, 'ty', '種別', same(TYPES)) + acts('rows', x.id, i, L.length, '<button class="b s"' + A('swAdd', 'rows|' + x.id) + ' aria-label="下に行を追加" title="下に行を追加">＋</button>') + '</div>';
      }).join('') + (L.length ? '' : none('台本はまだありません')) + (del ? '<div class="mu" style="padding:12px 16px">削除した行が ' + del + ' 行あります。Scenario Writer で元に戻せます。</div>' : '');
  },
  memos: function (d) {
    var L = d.read('memos'), sc = d.read('scenes'), rows = live(d.read('rows')), adm = W.me && (W.me.roles || []).indexOf('管理者') >= 0;
    var tg = [['all', '対象：全体']].concat(sc.map(function (s, i) { return ['scene:' + s.id, 'S' + (i + 1) + '　' + (s.t || '')]; }), rows.map(function (r, i) { return ['row:' + r.id, 'R-' + ('00' + (i + 1)).slice(-3) + '　' + String(r.bd || '').slice(0, 14)]; }));
    var nm = function (t) { if (!t || t === 'all') return '全体'; var o = tg.filter(function (x) { return x[0] === t; })[0]; return o ? o[1] : t.indexOf('row:') === 0 ? '（削除された行）' : '（削除されたシーン）'; };
    return (can('memos') ? '<div class="swmf"><select class="inp" id="swMt" aria-label="メモの対象">' + opts(tg, S.swMt || 'all') + '</select><textarea class="inp swta" id="swMi" rows="2" aria-label="メモ" placeholder="メモを入力"></textarea>' + btn('追加', 'swMemo', '', 'pri') + '</div>' : '') +
      L.slice().reverse().map(function (m) {
        return '<div class="swc"><div class="swch"><b>' + h(m.w || '') + '</b><span class="mu">' + (m.ts ? h(new Date(m.ts).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })) : '') + '</span><span class="chip c-mu">' + h(nm(m.tgt)) + '</span><span class="grow"></span>' +
          (can('memos') && (adm || W.me && m.uid === W.me.uid) ? btn('削除', 'swDel', 'memos|' + m.id, 's') : '') + '</div><div style="white-space:pre-wrap;line-height:1.6">' + h(m.t || '') + '</div></div>';
      }).join('') + (L.length ? '' : none('メモはありません'));
  },
};
var ADD = { scenes: 'シーンを追加', cast: 'キャストを追加', cards: 'カードを追加', rows: '行を追加' };

function stTxt() { return !W || W.st !== 'on' ? '' : W.ro ? '閲覧のみ' : W.off ? '接続し直しています…' : !W.d.write.length ? '' : Object.keys(W.dirty).length ? '保存中…' : '保存しました'; }
function status() { var e = document.getElementById('swSt'); if (e) e.textContent = stTxt(); }
function body(k) {
  if (W.st === 'err') return '<div style="padding:40px;text-align:center"><p class="t-wn">読み込めませんでした：' + h(W.err) + '</p>' + btn('もう一度読み込む', 'swRe') + '</div>';
  if (W.st !== 'on') return none('読み込んでいます…');
  return (can(k) ? '' : '<div class="swno">' + (W.ro ? '同時編集のサーバーに接続できないため、閲覧のみです。' : 'この項目を編集する権限がありません。' + (NEED[k] ? '必要なロール：管理者、' + NEED[k].join('、') : '')) + '</div>') + V[k](W.d);
}
/** 台本ページ全体。link は、これまでの「クリップとの紐づけ」の画面 */
export function swPage(link) {
  var st = scriptSettings(), t = tab();
  if (!teamOk() && !st.team) return link();
  var top = '<div class="swtabs">' + tabs(TABS, t, 'swTab', '台本') + '</div>', wrap = function (x) { return '<div class="pc swpc">' + top + x + '</div>'; };
  if (t === 'link') return wrap(link());
  if (!teamOk()) return wrap(none(HOST ? 'Yahibo Studio でログインしてください' : 'Yahibo Studio にログインしてください'));
  if (!st.team) return wrap('<div style="margin:auto;text-align:center;padding:24px"><div style="font-size:16px;font-weight:500;margin-bottom:8px">チームのプロジェクトと紐づけると、Scenario Writer の情報を表示・編集できます</div>' +
    '<div class="row" style="gap:8px;justify-content:center;margin-top:16px;flex-wrap:wrap">' + btn('チームのプロジェクトを選ぶ…', 'teamMng', 'link', 'pri') + btn('チームを作成…', 'tmNew', 'link', 'sec') + '</div></div>');
  if (!W || W.id !== st.team) open(st.team);
  W.away = 0;
  return wrap('<div class="swbar"><b title="' + h(st.teamName || '') + '">' + h(st.teamName || 'チームのプロジェクト') + '</b><span class="mu" id="swSt">' + stTxt() + '</span><span class="grow"></span>' +
    (W.st === 'on' && ADD[t] && can(t) ? btn('＋ ' + ADD[t], 'swAdd', t, 's') : '') + btn('チームの管理…', 'teamMng', st.team, 's') + btn('Scenario Writer で開く', 'swOpen', '', 's') + '</div><div class="scroll" id="swBody">' + body(t) + '</div>');
}
function onPage() { return S.page === 'script' && tab() !== 'link' && !!document.getElementById('swBody'); }
/* 中身だけを描き直す。書いている欄とカーソルの位置は保つ */
function paint(focus) {
  if (!onPage()) return;
  var b = document.getElementById('swBody'), a = document.activeElement, k = a && b.contains(a) && a.dataset.sw, p = k && a.selectionStart, q = k && a.selectionEnd, top = b.scrollTop, mi = document.getElementById('swMi'), mv = mi && mi.value, mf = mi && a === mi;
  if (!b.dataset.on && W && W.st === 'on') { draw(); b = document.getElementById('swBody'); b.dataset.on = 1; } else b.innerHTML = body(tab());
  b.scrollTop = top; status();
  if (mv) { mi = document.getElementById('swMi'); if (mi) { mi.value = mv; if (mf) mi.focus(); } }
  var el = focus || k ? b.querySelector('[data-sw="' + CSS.escape(focus || k) + '"]') : null;
  if (el) { el.focus(focus ? undefined : { preventScroll: true }); if (!focus && p != null) try { el.setSelectionRange(p, q); } catch (e) { } }
}
var LATE = false, COMP = false;
/* 変わった欄だけを書き換える。項目が増えた・減った・並びが変わったときは描き直す */
function remote(secs) {
  if (!onPage()) return;
  if (COMP) { LATE = true; return; }
  var t = tab(), b = document.getElementById('swBody'), dep = { scenes: ['scenes', 'rows'], cast: ['cast', 'scenes'], cards: ['cards', 'scenes'], rows: ['rows', 'scenes'], memos: ['memos', 'scenes', 'rows'], plan: ['plan'] }[t];
  if (!dep.some(function (k) { return secs.has(k); })) return;
  var ids = [].map.call(b.querySelectorAll('[data-swid]'), function (e) { return e.dataset.swid; }).join('|');
  var now = t === 'plan' || t === 'memos' ? '' : (t === 'rows' ? live(W.d.read(t)) : W.d.read(t)).map(function (x) { return x.id; }).join('|');
  var a = document.activeElement, typing = a && b.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.dataset.sw;
  if (typing) sync1(a);
  if (ids !== now || !typing || t === 'memos') return paint();
  [].forEach.call(b.querySelectorAll('[data-sw]'), function (e) { if (e !== a) sync1(e); });
}
function sync1(el) {
  var k = el.dataset.sw.split('|'), v = W.d.get(k[0], k[1], k[2]); v = v == null ? '' : String(v);
  if (el.value === v) { el.__b = v; return; }
  var foc = document.activeElement === el && el.selectionStart != null, o = el.value, p = foc && [el.selectionStart, el.selectionEnd];
  el.value = v; el.__b = v;
  if (el.tagName === 'SELECT' && el.dataset.spk !== undefined) syncSel(el);
  if (foc) try { el.setSelectionRange(shiftPos(o, v, p[0]), shiftPos(o, v, p[1])); } catch (e) { }
}

/* ---------- 操作 ---------- */
function stamp(id, bump) {
  var d = W.d;
  if (bump) d.set('rows', id, 'rev', (+d.get('rows', id, 'rev') || 0) + 1);
  d.set('rows', id, 'modifiedAt', Date.now()); d.set('rows', id, 'modifiedBy', W.me && W.me.uid || 'local');
}
function split(v) { var i = v.indexOf('|'); return i < 0 ? [v, ''] : [v.slice(0, i), v.slice(i + 1)]; }
function add(v) {
  var k = split(v), sec = k[0], d = W && W.d; if (!d || !can(sec)) return;
  var id, f, o;
  if (sec === 'scenes') { id = nid('scn'); f = 't'; o = { id: id, t: '新しいシーン', m: '0:00', n: '', w: '', s: 0 }; }
  else if (sec === 'cast') { id = nid('cst'); f = 'role'; o = { id: id, role: '', actor: '', kind: '', desc: '', scenes: [], note: '' }; }
  else if (sec === 'cards') { id = nid('crd'); f = 'cap'; o = { id: id, sceneId: '', cap: '', name: '' }; }
  else {
    var L = live(d.read('rows')), sc = d.read('scenes'), at = k[1] || (L.length ? L[L.length - 1].id : '');
    id = nid('row'); f = 'bd';
    o = { id: id, sceneId: at ? d.get('rows', at, 'sceneId') || '' : sc[0] ? sc[0].id : '', tm: '', mu: '', vi: '', bd: '', ty: 'ナレーション', rev: 1, deleted: false, modifiedAt: Date.now(), modifiedBy: W.me && W.me.uid || 'local' };
    k[1] = at;
  }
  d.undo.stopCapturing(); d.add(sec, o, k[1] || undefined); d.undo.stopCapturing();
  paint(sec + '|' + id + '|' + f);
}
function mv(v, by) {
  var k = split(v), d = W && W.d; if (!d) return;
  var L = k[0] === 'rows' ? live(d.read('rows')) : d.read(k[0]), i = L.findIndex(function (x) { return x.id === k[1]; }), t = L[i + by];
  if (i < 0 || !t) return;
  d.undo.stopCapturing(); d.move(k[0], k[1], t.id); d.undo.stopCapturing(); paint();
}
var DEL = null;
function del(v) {
  var k = split(v), d = W && W.d; if (!d || !can(k[0])) return;
  DEL = v;
  /* 台本の行は印だけを付ける（Scenario Writer で戻せる）。ほかは確かめてから削除する */
  if (k[0] === 'rows') return delGo();
  var n = k[0] === 'scenes' ? d.get('scenes', k[1], 't') : k[0] === 'cast' ? d.get('cast', k[1], 'role') || '（役名なし）' : k[0] === 'cards' ? d.get('cards', k[1], 'cap') || d.get('cards', k[1], 'name') || '（説明なし）' : 'メモ';
  if (k[0] === 'scenes' && d.read('scenes').length < 2) return toast('シーンは 1 つ以上必要です');
  dlg('削除しますか？', '<p>「' + h(n) + '」を、チームのプロジェクトから削除します。</p>', btn('キャンセル', 'dlgNo', '', 'sec') + btn('削除', 'swDelGo', '', 'pri'), 420);
}
function delGo() {
  var k = split(DEL || ''), d = W && W.d; document.getElementById('dlg').hidden = true; if (!d || !DEL) return; DEL = null;
  d.undo.stopCapturing();
  if (k[0] === 'rows') d.edit(function () { d.set('rows', k[1], 'deleted', true); d.set('rows', k[1], 'deletedAt', Date.now()); stamp(k[1]); });
  else d.remove(k[0], k[1]);
  d.undo.stopCapturing(); paint();
}
function memo() {
  var i = document.getElementById('swMi'), t = i && i.value.trim(); if (!t || !can('memos')) return;
  S.swMt = document.getElementById('swMt').value;
  i.value = ''; W.d.undo.stopCapturing();
  W.d.add('memos', { id: nid('memo'), w: W.me && W.me.name || '', uid: W.me && W.me.uid || '', t: t, ts: Date.now(), tgt: S.swMt });
  W.d.undo.stopCapturing(); paint();
  i = document.getElementById('swMi'); if (i) i.focus();
}
/** 台本ページのタブを開いているあいだの「元に戻す・やり直し」。使ったら true */
export function swUndo(redo) {
  if (!onPage()) return false;
  var u = W && W.st === 'on' && W.d.undo, L = u && (redo ? u.redoStack : u.undoStack);
  if (!L || !L.length) { toast(redo ? 'やり直せる操作はありません' : '元に戻せる操作はありません'); return true; }
  redo ? u.redo() : u.undo(); toast(redo ? 'やり直しました' : '元に戻しました');
  return true;
}
/** メンバーやロールが変わったとき・紐づけを変えたとき：次に開くときに読み直す */
export function swReload(id) { if (W && (!id || W.id === id)) { shut(); if (S.page === 'script') draw(); } }

export function init() {
  ACT.swTab = function (v) { S.swTab = v; draw(); };
  ACT.swRe = function () { shut(); draw(); };
  ACT.swAdd = add; ACT.swDel = del; ACT.swDelGo = delGo; ACT.swMemo = memo;
  ACT.swUp = function (v) { mv(v, -1); }; ACT.swDown = function (v) { mv(v, 1); };
  ACT.swOpen = function () {
    var st = scriptSettings(), q = '?p=' + encodeURIComponent(st.team || '');
    swFlush().then(function () {
      if (HOST) return HOST.openScenario(SITE.replace(/\/$/, '') + '/scenario/' + q).catch(function (e) { toast(String(e && e.message || e)); });
    });
    if (!HOST) window.open('/scenario/' + q, '_blank', 'noopener');
  };
  document.addEventListener('compositionstart', function (e) { if (e.target && e.target.dataset && e.target.dataset.sw) COMP = true; }, true);
  var end = function () { if (COMP) { COMP = false; setTimeout(function () { if (LATE && !COMP) { LATE = false; remote(new Set(SECS)); } }, 30); } };
  document.addEventListener('compositionend', end, true); document.addEventListener('focusout', end, true);
  document.addEventListener('focusin', function (e) { var t = e.target; if (t && t.dataset && t.dataset.sw) t.__b = t.value; });
  document.addEventListener('input', function (e) {
    var t = e.target, v = t && t.dataset && t.dataset.sw; if (!v || t.tagName === 'SELECT' || !W || !W.d) return;
    var k = v.split('|'); if (!W.d.set(k[0], k[1], k[2], t.value, t.__b)) return;
    sync1(t);
    if (k[0] === 'rows') { if (!t.__ed) stamp(k[1], true); t.__ed = true; }
  });
  document.addEventListener('change', function (e) {
    var t = e.target, x = t && t.dataset; if (!x || !W || !W.d) return;
    if (x.swcs) {
      var c = split(x.swcs), cur = W.d.get('cast', c[0], 'scenes') || [];
      W.d.set('cast', c[0], 'scenes', t.checked ? (cur.indexOf(c[1]) < 0 ? cur.concat([c[1]]) : cur) : cur.filter(function (y) { return y !== c[1]; })); return;
    }
    if (!x.sw) return;
    var k = x.sw.split('|');
    if (t.tagName === 'SELECT') {
      W.d.undo.stopCapturing();
      W.d.edit(function () { W.d.set(k[0], k[1], k[2], k[0] === 'scenes' && k[2] === 's' ? +t.value : t.value); if (k[0] === 'rows') stamp(k[1], k[2] === 'ty'); });
      W.d.undo.stopCapturing();
      if (k[0] === 'scenes' && k[2] === 's') paint();
    } else if (k[0] === 'rows' && t.__ed) { t.__ed = false; stamp(k[1], true); }
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden && W) flush(W, true); });
  addEventListener('pagehide', function () { if (W) flush(W, true); });
  setInterval(function () {
    if (!W || onPage() && W.id === scriptSettings().team) return;
    if (!W.away) { W.away = Date.now(); flush(W); } else if (Date.now() - W.away > KEEP) shut();
  }, 20000);
}
