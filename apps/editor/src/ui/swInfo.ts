// @ts-nocheck
/* ================================================================
   台本ページの、Scenario Writer の情報（内部の docs/team-script-plan.md の TS2）
   - 紐づけたチームのプロジェクトの、企画書・構成・キャスト・絵コンテ・台本・メモを表示・編集する
   - 画面の配置・見出し・操作は Scenario Writer に合わせる（左のメニュー・中央・右の制作メモ）
   - Scenario Writer の同時編集の部屋に入り、変えた欄だけを送る（core/swDoc.ts）。形は Scenario Writer と同じ
   - 書ける部分は、サーバーが返すチケットの write に従う
   - サーバーの使用量を抑える：写し（D1 の sections）は 30 秒ごとに、自分が変えた部分だけ。カーソルは swCursor.ts（1 人のあいだは送らない）
   ================================================================ */
import { S } from './state';
import { P } from './project';
import { A, btn, h } from './util';
import { ACT } from './actions';
import { openCx, toast } from './menus';
import { draw } from './render';
import { SITE } from '../core/site';
import { HOST } from './desktop';
import { clock, secOf } from '../draw/flow';
import { SECS, SwDoc, blankSecs, nid, shiftPos } from '../core/swDoc';
import { scriptSettings, setScriptSetting } from './scriptLink';
import { teamApi, teamBase, teamWho } from './onedrive';
import { teamOk } from './teamScript';
import { dlg } from './mediaLink';
import { curDraw, curUse } from './swCursor';
import { cardImg, dropImg, needImgs, putImg } from './swImg';
import { sync as syncSel } from './spectrum';
import { goalFrom } from './goal';
import { openBoard } from './boardTl';
import { openTelop } from './telopTl';
import { openRough } from './roughTl';

var TABS = [['link', 'クリップとの紐づけ'], ['plan', 'プロジェクト'], ['scenes', '構成'], ['cast', 'キャスト'], ['cards', '絵コンテ'], ['rows', '台本']];
var NAME = { plan: '企画書', scenes: '構成・進捗', cards: '絵コンテ', rows: '台本', memos: 'メモ', cast: 'キャスト' }; /* 変更履歴の書き方（Scenario Writer と同じ） */
var NEED = { plan: ['企画担当'], rows: ['台本担当'], scenes: ['企画担当', '台本担当', '講師・ディレクター', '確認担当'], cards: ['台本担当'], cast: ['企画担当', '台本担当'] };
var STS = ['未着手', '作業中', '確認待ち', '完了'], TYPES = ['セリフ', 'ナレーション', '映像指示', 'BGM', '効果音', 'テロップ', 'インタビュー', '場面転換', '権利情報'];
var KINDS = ['メイン', 'サブ', 'ゲスト', 'ナレーション', 'インタビュー', 'エキストラ', 'その他'];
var FLUSH = 30000, KEEP = 180000;
var W = null; /* 開いているプロジェクト { id, d, ws, mem, me, st, err, dirty, timer, wait, away } */

function tab() { return S.swTab || 'link'; }
function hidden() { if (S.swMemoHide == null) try { S.swMemoHide = localStorage.getItem('msw-mh') === '1'; } catch (e) { } return !!S.swMemoHide; }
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
    if (W !== w) return; w.st = 'err'; w.err = String(e && e.message || e); lenDone('off'); paint();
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
    changed: function (s) { if (W === w && w.d === d) { if (s.has('plan')) lenSoon(); remote(s); curDraw(); } },
    cursors: function () { if (W === w && w.d === d) curDraw(); },
    dirty: function (s) { s.forEach(function (k) { w.dirty[k] = 1; }); if (!w.timer) w.timer = setTimeout(function () { flush(w); }, FLUSH); status(); },
    denied: function (why) {
      if (W !== w || w.d !== d) return;
      toast(why === 'big' ? '大きすぎて共有できません' : 'この部分を編集する権限がありません');
      d.stop(); w.dirty = {}; clearTimeout(w.timer); w.timer = 0; mkDoc(w);
      if (++w.denied > 4) { w.st = 'err'; w.err = '変更を保存できませんでした'; return paint(); }
      w.st = 'load'; paint(); connect(w);
    },
    phase: function (on) { if (W !== w || w.d !== d) return; if (on) { w.wait = 1000; var first = w.st !== 'on'; w.st = 'on'; w.off = false; first ? paint() : status(); curUse(w.d, w.me); lenDone() || first && lenSoon(); } else { w.off = true; status(); } },
  });
}
function connect(w) {
  if (!w.d) mkDoc(w);
  var d = w.d;
  var again = function () { if (W !== w || w.d !== d) return; w.off = true; status(); w.re = setTimeout(function () { if (W === w && w.d === d) connect(w); }, w.wait); w.wait = Math.min(w.wait * 2, 30000); };
  teamApi('p/' + encodeURIComponent(w.id) + '/ticket', {}).then(function (j) {
    if (W !== w || w.d !== d) return;
    if (!j.ws) { if (!d.ready) d.load(w.sec || {}); d.write = []; w.ro = true; w.st = 'on'; lenDone('off'); return paint(); }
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
/* 企画書の「尺」と、目標の尺（goal.ts）をそろえる。
   LEN：書くのを待っている尺 { id, v, cb }。部屋につながっていなければ、つないでから書く（使わなければ KEEP のあとに閉じる） */
var LEN = null, LENT = 0;
function lenDone(err) {
  var q = LEN; if (!q || !W || W.id !== q.id) return false;
  if (!err && (!W.d || !W.d.ready || W.off || W.st !== 'on')) return false;
  LEN = null; clearTimeout(q.to);
  if (err) { q.cb(err); return true; }
  var cur = String(W.d.get('plan', '', 'len') || '');
  if (!can('plan')) { q.cb('denied', cur); return true; }
  if (cur !== q.v) W.d.set('plan', '', 'len', q.v);
  q.cb(null); remote(new Set(['plan'])); return true;
}
export function swSetLen(id, v, cb) {
  if (LEN) clearTimeout(LEN.to);
  var q = LEN = { id: id, v: v, cb: cb }; q.to = setTimeout(function () { if (LEN === q) { LEN = null; cb('off'); } }, 20000);
  if (!W || W.id !== id || W.st === 'err') open(id); else lenDone(W.ro ? 'off' : '');
}
/** 企画書の尺が変わった（書いている途中は待つ） */
function lenSoon() { var w = W; clearTimeout(LENT); LENT = setTimeout(function () { if (W === w && w && w.d && w.d.ready && !LEN) goalFrom(w.id, String(w.d.get('plan', '', 'len') || '')); }, 1200); }

function shut() { var w = W; if (!w) return; flush(w); W = null; curUse(null); clearTimeout(w.re); if (w.d) w.d.stop(); }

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
function acts(sec, id, i, n, last) {
  if (!can(sec)) return '<div class="swa"></div>';
  return '<div class="swa"><button class="b"' + A('swUp', sec + '|' + id) + ' aria-label="上へ" title="上へ"' + (i ? '' : ' disabled') + '>↑</button><button class="b"' + A('swDown', sec + '|' + id) + ' aria-label="下へ" title="下へ"' + (i < n - 1 ? '' : ' disabled') + '>↓</button>' + (last || '<button class="b"' + A('swDel', sec + '|' + id) + '>削除</button>') + '</div>';
}
function none(t) { return '<div class="mu" style="padding:28px;text-align:center">' + t + '</div>'; }
/* 取材の記録（素材の内容）があるときだけ出す */
function roughBar(p) { var n = 0, u = 0; Object.keys(p || {}).forEach(function (k) { if (k.indexOf('fi_') === 0 && p[k]) { n++; if (+p[k].u === 1) u++; } }); return n ? '<div class="swhb"><span class="mu">取材の記録 ' + n + ' 件（使う ' + u + ' 件）</span>' + btn('タイムラインに並べる…', 'swRough') + '</div>' : ''; }
function sceneOpts(sc) { return sc.map(function (s, i) { return [s.id, 'S' + (i + 1) + '　' + (s.t || '')]; }); }
function live(L) { return L.filter(function (r) { return !r.deleted; }); }

/* 見出し・説明・カードの並びは、Scenario Writer の画面に合わせる */
function head2(t, note, k) {
  return '<h2>' + t + '</h2>' + (note ? '<p class="swd">' + note + '</p>' : '') + (can(k) ? '' : '<p class="swno">' + (W.ro ? '同時編集のサーバーに接続できないため、閲覧のみです。' : 'この項目を編集する権限がありません。' + (NEED[k] ? '必要なロール：管理者、' + NEED[k].join('、') : '')) + '</p>');
}
function card(x, cls) { return '<div class="swc' + (cls ? ' ' + cls : '') + '">' + x + '</div>'; }
function more(k) { return can(k) ? '<p class="swad"><button class="b"' + A('swAdd', k) + '>＋ ' + ADD[k] + '</button></p>' : ''; }
function no3(i) { return 'R-' + ('00' + (i + 1)).slice(-3); }
var V = {
  plan: function (d) {
    var p = d.read('plan'), L = d.read('scenes'), done = L.filter(function (x) { return +x.s === 3; }).length, pc = L.length ? Math.round(done / L.length * 100) : 0;
    var ms = Object.keys(W.mem).map(function (k) { return W.mem[k]; }), who = [['', '（未割り当て）']].concat(ms.map(function (m) { return [m.uid, m.name || '名前なし']; }));
    return head2('企画書', '', 'plan') + card('<div class="swg3">' + fld('番組名', inp('plan', p, 'title', '番組名')) + fld('尺', inp('plan', p, 'len', '尺')) + fld('対象視聴者', inp('plan', p, 'target', '対象視聴者')) + '</div>' +
      fld('テーマ', inp('plan', p, 'theme', 'テーマ')) + fld('番組概要', area('plan', p, 'over', '番組概要', 4)) + fld('企画意図', area('plan', p, 'intent', '企画意図', 4))) +
      '<h2>メンバー</h2>' + card(ms.map(function (m) { return '<div class="swmm"><b>' + h(m.name || '名前なし') + (W.me && m.uid === W.me.uid ? '（自分）' : '') + '</b><span class="mu">' + h((m.roles || []).join('、')) + '</span></div>'; }).join('') + '<p class="swad">' + btn('チームの管理…', 'teamMng', W.id) + '</p>') +
      head2('担当・進捗', '', 'scenes') + card('<b>全体の進捗　' + pc + '%</b><i class="swpb"><b style="width:' + pc + '%"></b></i><span class="mu">完了 ' + done + ' / ' + L.length + ' シーン</span>') +
      '<div class="sww"><table class="swt swtm"><thead><tr><th>シーン</th><th>担当者</th><th>状態</th></tr></thead><tbody>' + L.map(function (x, i) {
        return '<tr data-swid="' + h(x.id) + '"><td>S' + (i + 1) + '　<span data-swv="' + h('scenes|' + x.id + '|t') + '">' + h(x.t || '') + '</span></td><td>' + sel('scenes', x, 'w', '担当者', who) + '</td><td>' + sel('scenes', x, 's', '状態', STS.map(function (t, k) { return [k, t]; })) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  },
  scenes: function (d) {
    var L = d.read('scenes');
    return head2('番組構成', '行をクリックして選択します。選択したシーンは、絵コンテと連動します。', 'scenes') + L.map(function (x, i) {
      return '<div class="swr" data-swid="' + h(x.id) + '" data-swpk="' + h(x.id) + '"' + (S.swSel === x.id ? ' aria-current="true"' : '') + '><b>S' + (i + 1) + '</b>' + inp('scenes', x, 't', 'シーン名') + inp('scenes', x, 'm', '開始時間') + acts('scenes', x.id, i, L.length) + '</div>';
    }).join('') + (L.length ? '' : card('シーンはまだありません', 'mu')) + more('scenes');
  },
  cast: function (d) {
    var L = d.read('cast'), sc = d.read('scenes');
    return head2('キャスト', '', 'cast') + '<div class="swhb"><span class="mu">' + L.length + ' 人</span>' + (can('cast') ? btn('＋ キャストを追加', 'swAdd', 'cast', 'pri') : '') + '</div>' + (L.map(function (x, i) {
      var on = Array.isArray(x.scenes) ? x.scenes : [];
      return '<div class="swc" data-swid="' + h(x.id) + '"><div class="swch"><span class="mu">' + (i + 1) + '</span><b data-swv="' + h('cast|' + x.id + '|role') + '">' + h(x.role || '') + '</b>' + acts('cast', x.id, i, L.length) + '</div><div class="swg3">' +
        fld('役名・人物名', inp('cast', x, 'role', '役名・人物名')) + fld('演者', inp('cast', x, 'actor', '演者')) + fld('区分', sel('cast', x, 'kind', '区分', [['', '（なし）']].concat(same(KINDS)))) + '</div>' +
        fld('人物の設定・説明', area('cast', x, 'desc', '人物の設定・説明')) +
        '<div class="swf"><span>出演シーン</span><div class="swck">' + (sc.length ? sc.map(function (s, k) { return '<label><input type="checkbox" data-swcs="' + h(x.id + '|' + s.id) + '"' + (on.indexOf(s.id) >= 0 ? ' checked' : '') + dis('cast') + '> S' + (k + 1) + '　' + h(s.t || '') + '</label>'; }).join('') : '<span class="mu">シーンがありません</span>') + '</div></div>' +
        fld('メモ', inp('cast', x, 'note', 'メモ')) + '</div>';
    }).join('') || card('キャストはまだいません', 'mu'));
  },
  cards: function (d) {
    var L = d.read('cards'), sc = [['', '（シーン未割り当て）']].concat(sceneOpts(d.read('scenes'))), im = {};
    (P.script && P.script.cards || []).forEach(function (c) { if (c.img) im[c.id] = c.img; });
    L.forEach(function (x) { var u = cardImg(W.id, x.id); if (u) im[x.id] = u; });
    if (!W.ro) needImgs(W.id, L, function () { if (onPage() && tab() === 'cards') paint(); });
    return head2('絵コンテ', '', 'cards') + (L.length ? '<div class="swhb"><span class="mu">全 ' + L.length + ' コマ・合計 ' + clock(L.reduce(function (a, c) { return a + secOf(c.sec); }, 0)) + '</span>' + btn('タイムラインに並べる…', 'swBoard', '', 'pri') + '</div>' : '') + (L.length ? '<div class="swcds">' + L.map(function (x, i) {
      return '<div class="swcd" data-swid="' + h(x.id) + '" data-swpk="' + h(x.sceneId || '') + '"' + (x.sceneId && S.swSel === x.sceneId ? ' aria-current="true"' : '') + '><div class="swim">' + (im[x.id] ? '<img src="' + h(im[x.id]) + '" alt="">' : '') + '</div>' + (im[x.id] ? '' : '<div class="mu">画像は共有されていません</div>') +
        (x.name ? '<div class="mu swnm" title="' + h(x.name) + '">' + h(x.name) + '</div>' : '') + fld('シーン', sel('cards', x, 'sceneId', 'シーン', sc)) + inp('cards', x, 'cap', 'カードのメモ', 'メモ（任意）') + (can('cards') ? '<div>' + btn(im[x.id] ? '画像を変更…' : '画像を選ぶ…', 'swImg', x.id, 's') + '</div>' : '') + acts('cards', x.id, i, L.length) + '</div>';
    }).join('') + '</div>' : card('絵コンテはまだありません', 'mu')) + more('cards');
  },
  rows: function (d) {
    var all = d.read('rows'), L = live(all), sc = sceneOpts(d.read('scenes')), del = all.filter(function (r) { return r.deleted; });
    var td = function (l, x, c) { return '<td data-l="' + l + '"' + (c ? ' class="' + c + '"' : '') + '>' + x + '</td>'; };
    return head2('台本（4列）', '行には、固有の ID が付いています（行番号にカーソルを置くと表示）。並べ替えや削除をしても、ID は変わりません。', 'rows') + (L.some(function (r) { return r.ty === 'テロップ'; }) ? '<div class="swhb"><span class="mu">テロップ ' + L.filter(function (r) { return r.ty === 'テロップ'; }).length + ' 行</span>' + btn('タイムラインに並べる…', 'swTelop', '', 'pri') + '</div>' : '') + roughBar(d.read('plan')) +
      '<div class="sww"><table class="swt swts"><colgroup><col style="width:58px"><col style="width:124px"><col style="width:70px"><col style="width:124px"><col style="width:144px"><col><col style="width:140px"><col style="width:118px"></colgroup><thead><tr><th>行</th><th>シーン</th><th>時間</th><th>図画・音楽</th><th>映像</th><th>内容</th><th>種別</th><th>操作</th></tr></thead><tbody>' +
      L.map(function (x, i) {
        return '<tr data-swid="' + h(x.id) + '"><td class="swno1" title="' + h(x.id) + '">' + no3(i) + '</td>' + td('シーン', sel('rows', x, 'sceneId', 'シーン', sc)) + td('時間', inp('rows', x, 'tm', '時間')) + td('図画・音楽', inp('rows', x, 'mu', '図画・音楽')) + td('映像', inp('rows', x, 'vi', '映像')) +
          td('内容', area('rows', x, 'bd', '内容', 1), 'swbd') + td('種別', sel('rows', x, 'ty', '種別', same(TYPES))) + '<td>' + acts('rows', x.id, i, L.length, '<button class="b"' + A('swMore', x.id) + ' aria-haspopup="menu" aria-label="その他の操作" title="その他の操作">…</button>') + '</td></tr>';
      }).join('') + (L.length ? '' : '<tr><td colspan="8" class="mu">行がありません</td></tr>') + '</tbody></table></div>' + more('rows') +
      (del.length ? card('<b>削除済みの行（' + del.length + '）</b>' + del.map(function (r) { return '<div class="swgo"><span class="mu" title="' + h(r.id) + '">' + h((r.tm || '') + '　' + (r.bd || '') + (r.mergedInto ? '　（結合済み）' : '')) + '</span>' + (can('rows') ? btn('元に戻す', 'swRow', 'restore|' + r.id) : '') + '</div>'; }).join('')) : '');
  },
};
/* 右側の「制作メモ（共有）」。どの画面でも表示する */
function aside() {
  var d = W.d, L = d.read('memos'), sc = d.read('scenes'), rows = live(d.read('rows')), adm = W.me && (W.me.roles || []).indexOf('管理者') >= 0;
  var tg = [['all', '対象：全体']].concat(sc.map(function (s, i) { return ['scene:' + s.id, 'S' + (i + 1) + '　' + (s.t || '')]; }), rows.map(function (r, i) { return ['row:' + r.id, no3(i) + '　' + String(r.bd || '').slice(0, 14)]; }));
  var nm = function (t) { if (!t || t === 'all') return '全体'; var o = tg.filter(function (x) { return x[0] === t; })[0]; return o ? o[1] : t.indexOf('row:') === 0 ? '（削除された行）' : '（削除されたシーン）'; };
  return '<div class="swml">' + (L.map(function (m) {
    return '<div class="swm"><b>' + h(m.w || '') + '</b> <small class="mu">' + (m.ts ? h(new Date(m.ts).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })) : '') + '</small><div><span class="chip c-mu">' + h(nm(m.tgt)) + '</span></div><div class="swmt">' + h(m.t || '') + '</div>' +
      (can('memos') && (adm || W.me && m.uid === W.me.uid) ? '<button class="b s"' + A('swDel', 'memos|' + m.id) + '>削除</button>' : '') + '</div>';
  }).join('') || '<div class="mu">メモはありません</div>') + '</div>' +
    (can('memos') ? '<div class="swmf"><select class="inp" id="swMt" aria-label="メモの対象">' + opts(tg, S.swMt || 'all') + '</select><input class="inp" id="swMi" aria-label="メモ" placeholder="メモを書く">' + btn('追加', 'swMemo', '', 'pri') + '</div>' : '');
}
function asideBox() {
  var hd = hidden(), l = hd ? '制作メモを開く' : '制作メモを格納';
  return '<aside class="swas' + (hd ? ' mh' : '') + '"><h3><span>制作メモ（共有）</span><button class="ib"' + A('swMh') + ' aria-expanded="' + !hd + '" aria-label="' + l + '" title="' + l + '"><svg width="8" height="10" viewBox="0 0 8 10" fill="currentColor" aria-hidden="true"><polygon points="' + (hd ? '7,0 1,5 7,10' : '1,0 7,5 1,10') + '"/></svg></button></h3><div id="swAs">' + aside() + '</div></aside>';
}
var ADD = { scenes: 'シーンを追加', cast: 'キャストを追加', cards: 'カードを追加', rows: '行を追加' };

function stTxt() { return !W || W.st !== 'on' ? '' : W.ro ? '閲覧のみ' : W.off ? '接続し直しています…' : !W.d.write.length ? '' : Object.keys(W.dirty).length ? '保存中…' : '保存しました'; }
function status() { var e = document.getElementById('swSt'); if (e) e.textContent = stTxt(); }
function body(k) {
  if (W.st === 'err') return '<div style="padding:40px;text-align:center"><p class="t-wn">読み込めませんでした：' + h(W.err) + '</p>' + btn('もう一度読み込む', 'swRe') + '</div>';
  if (W.st !== 'on') return none('読み込んでいます…');
  return (V[k] || V.plan)(W.d);
}
/** 台本ページ全体。link は、これまでの「クリップとの紐づけ」の画面 */
export function swPage(link) {
  var st = scriptSettings(), t = tab(); curDraw();
  if (!teamOk() && !st.team) return link();
  var nav = '<nav class="swnv" aria-label="台本">' + TABS.map(function (x) { return '<button' + A('swTab', x[0]) + (t === x[0] ? ' aria-current="true"' : '') + '>' + x[1] + '</button>'; }).join('') + '</nav>';
  var wrap = function (x, r) { return '<div class="pc swpc"><div class="swbd0">' + nav + '<div class="swmn">' + x + '</div>' + (r || '') + '</div></div>'; };
  if (t === 'link') return wrap(link());
  if (!teamOk()) return wrap(none(HOST ? 'Yahibo Studio でログインしてください' : 'Yahibo Studio にログインしてください'));
  if (!st.team) return wrap('<div style="margin:auto;text-align:center;padding:24px"><div style="font-size:16px;font-weight:500;margin-bottom:8px">チームのプロジェクトと紐づけると、Scenario Writer の情報を表示・編集できます</div>' +
    '<div class="row" style="gap:8px;justify-content:center;margin-top:16px;flex-wrap:wrap">' + btn('チームのプロジェクトを選ぶ…', 'teamMng', 'link', 'pri') + btn('チームを作成…', 'tmNew', 'link', 'sec') + '</div></div>');
  if (!W || W.id !== st.team) open(st.team);
  W.away = 0;
  return wrap('<div class="swbar"><b title="' + h(st.teamName || '') + '">' + h(st.teamName || 'チームのプロジェクト') + '</b><span class="mu" id="swSt">' + stTxt() + '</span><span class="grow"></span>' +
    btn('Scenario Writer で開く', 'swOpen', '', 's') + '</div><div class="scroll" id="swBody">' + body(t) + '</div>', W.st === 'on' ? asideBox() : '');
}
function onPage() { return S.page === 'script' && tab() !== 'link' && !!document.getElementById('swBody'); }
/* 中身だけを描き直す。書いている欄とカーソルの位置は保つ */
function paint(focus) {
  if (!onPage()) return;
  var b = document.getElementById('swBody'), a = document.activeElement, k = a && b.contains(a) && a.dataset.sw, p = k && a.selectionStart, q = k && a.selectionEnd, top = b.scrollTop;
  if (W && W.st === 'on' && !document.getElementById('swAs')) { draw(); b = document.getElementById('swBody'); } else { b.innerHTML = body(tab()); memos(); }
  b.scrollTop = top; status();
  var el = focus || k ? b.querySelector('[data-sw="' + CSS.escape(focus || k) + '"]') : null;
  if (el) { el.focus(focus ? undefined : { preventScroll: true }); if (!focus && p != null) try { el.setSelectionRange(p, q); } catch (e) { } }
  curDraw();
}
/* 制作メモだけを描き直す。書きかけの文は保つ */
function memos() {
  var e = document.getElementById('swAs'); if (!e || !W || W.st !== 'on') return;
  var i = document.getElementById('swMi'), v = i && i.value, f = i && document.activeElement === i, l = e.querySelector('.swml'), y = l ? l.scrollTop : 0, m = document.getElementById('swMt'); if (m) S.swMt = m.value;
  e.innerHTML = aside(); l = e.querySelector('.swml'); if (l) l.scrollTop = y;
  i = document.getElementById('swMi'); if (i && v) i.value = v; if (i && f) i.focus();
}
var LATE = false, COMP = false;
/* 変わった欄だけを書き換える。項目が増えた・減った・並びが変わったときは描き直す */
function remote(secs) {
  if (!onPage()) return;
  if (COMP) { LATE = true; return; }
  var t = tab(), b = document.getElementById('swBody'), dep = { scenes: ['scenes'], cast: ['cast', 'scenes'], cards: ['cards', 'scenes'], rows: ['rows', 'scenes'], plan: ['plan', 'scenes'] }[t];
  if (secs.has('memos') || secs.has('scenes') || secs.has('rows')) memos();
  if (!dep.some(function (k) { return secs.has(k); })) return;
  var ids = [].map.call(b.querySelectorAll('[data-swid]'), function (e) { return e.dataset.swid; }).join('|');
  var now = (t === 'plan' ? W.d.read('scenes') : t === 'rows' ? live(W.d.read(t)) : W.d.read(t)).map(function (x) { return x.id; }).join('|');
  var a = document.activeElement, typing = a && b.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.dataset.sw;
  if (typing) sync1(a);
  if (ids !== now || !typing) return paint();
  [].forEach.call(b.querySelectorAll('[data-sw]'), function (e) { if (e !== a) sync1(e); });
}
/* 見出しなどに出している同じ文 */
function echo(k, v) { var e = document.querySelector('#swBody [data-swv="' + CSS.escape(k) + '"]'); if (e && e.textContent !== v) e.textContent = v; }
function sync1(el) {
  var k = el.dataset.sw.split('|'), v = W.d.get(k[0], k[1], k[2]); v = v == null ? '' : String(v); echo(el.dataset.sw, v);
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
/* 台本の行の「…」：Scenario Writer と同じ操作・同じ記録 */
function rowMore(id) {
  var b = document.activeElement && document.activeElement.dataset.a === 'swMore' ? document.activeElement : document.querySelector('[data-a="swMore"][data-v="' + CSS.escape(id) + '"]'), r = b.getBoundingClientRect();
  setTimeout(function () { openCx(r.left, r.bottom + 2, [['下に行を追加', 'swAdd@rows|' + id], ['複製', 'swRow@dup|' + id], ['分割', 'swRow@split|' + id], ['次の行と結合', 'swRow@merge|' + id], '-', ['削除', 'swDel@rows|' + id]]); }, 0);
}
function rowOp(v) {
  var k = split(v), id = k[1], d = W && W.d; if (!d || !can('rows')) return;
  var L = live(d.read('rows')), i = L.findIndex(function (x) { return x.id === id; }), r = L[i];
  if (k[0] === 'split') return r && splitDlg(r);
  if (k[0] === 'merge' && r && !L[i + 1]) return toast('結合する次の行がありません');
  d.undo.stopCapturing();
  d.edit(function () {
    if (k[0] === 'dup' && r) d.add('rows', copyOf(r, { copiedFrom: id }), id);
    else if (k[0] === 'merge' && r) {
      var n = L[i + 1];
      d.set('rows', id, 'bd', (r.bd || '') + (r.bd && n.bd ? ' ' : '') + (n.bd || '')); stamp(id, true);
      d.set('rows', n.id, 'deleted', true); d.set('rows', n.id, 'deletedAt', Date.now()); d.set('rows', n.id, 'mergedInto', id); stamp(n.id);
    } else if (k[0] === 'restore') { d.set('rows', id, 'deleted', false); d.set('rows', id, 'deletedAt', undefined); d.set('rows', id, 'mergedInto', undefined); stamp(id); }
  });
  d.undo.stopCapturing(); paint();
}
function copyOf(r, o) {
  var c = Object.assign({}, r, { id: nid('row'), rev: 1, deleted: false, modifiedAt: Date.now(), modifiedBy: W.me && W.me.uid || 'local' });
  ['deletedAt', 'mergedInto', 'splitFrom', 'copiedFrom', 'legacyNo'].forEach(function (k) { delete c[k]; });
  return Object.assign(c, o);
}
var SPL = null;
function splitDlg(r) {
  SPL = r.id;
  dlg('行を分割', '<p>分割する位置にカーソルを置いて、「分割する」を押してください。カーソルより前が元の行に残り、後ろが新しい行になります。</p><textarea class="inp swta" id="swSp" rows="5" readonly aria-label="内容">' + h(r.bd || '') + '</textarea>', btn('キャンセル', 'dlgNo', '', 'sec') + btn('分割する', 'swSplit', '', 'pri'), 480);
}
function splitGo() {
  var e = document.getElementById('swSp'), d = W && W.d, id = SPL, r = d && live(d.read('rows')).filter(function (x) { return x.id === id; })[0]; if (!e || !r) return;
  var a = e.value.slice(0, e.selectionStart).trim(), b = e.value.slice(e.selectionStart).trim();
  if (!a || !b) return toast('分割する位置にカーソルを置いてください');
  if ((r.bd || '') !== e.value) { document.getElementById('dlg').hidden = true; return toast('ほかのメンバーがこの行を変更しました。もう一度分割してください'); }
  d.undo.stopCapturing();
  d.edit(function () { d.set('rows', id, 'bd', a); stamp(id, true); d.add('rows', copyOf(r, { bd: b, splitFrom: id }), id); });
  d.undo.stopCapturing(); document.getElementById('dlg').hidden = true; paint();
}
/* シーンの選択（構成と絵コンテで共通） */
function pick(id) {
  if (!id || S.swSel === id) return; S.swSel = id;
  [].forEach.call(document.querySelectorAll('#swBody [data-swpk]'), function (e) { if (e.dataset.swpk === id) e.setAttribute('aria-current', 'true'); else e.removeAttribute('aria-current'); });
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
  else { d.remove(k[0], k[1]); if (k[0] === 'cards') { var u = dropImg(W.id, k[1]); if (u) GONE[k[1]] = { pj: W.id, u: u }; } }
  d.undo.stopCapturing(); paint();
}
/* 絵コンテのカードの画像を選ぶ。チームのメンバー全員に表示される */
function img(id) {
  var w = W, i = document.createElement('input'); if (!w || !can('cards')) return; i.type = 'file'; i.accept = 'image/*';
  i.onchange = function () {
    var f = i.files && i.files[0]; if (!f) return;
    putImg(w.id, id, f, f.name).then(function () {
      /* 画像のファイル名は、Scenario Writer と同じくカードの name に入れる（ほかのメンバーの画面も、これで画像を取りに行く） */
      if (W === w && w.d.get('cards', id, 'name') !== f.name) w.d.set('cards', id, 'name', f.name);
      /* 前に Scenario Writer で描いた線は、新しい画像と合わないので使わない */
      if (W === w && w.d.get('cards', id, 'dw')) w.d.set('cards', id, 'dw', '');
      if (onPage() && tab() === 'cards') paint();
    }, function (e) { toast('画像を共有できませんでした：' + String(e && e.message || e)); });
  };
  i.click();
}
var GONE = {}; /* 削除したカードの画像（元に戻したときに入れ直す） */
function back() { Object.keys(GONE).forEach(function (id) { if (!W || GONE[id].pj !== W.id || !W.d.get('cards', id, 'id')) return; var u = GONE[id].u; delete GONE[id]; putImg(W.id, id, u, W.d.get('cards', id, 'name')).then(function () { if (onPage() && tab() === 'cards') paint(); }, function () { }); }); }
function memo() {
  var i = document.getElementById('swMi'), t = i && i.value.trim(); if (!t || !can('memos')) return;
  S.swMt = document.getElementById('swMt').value;
  i.value = ''; W.d.undo.stopCapturing();
  W.d.add('memos', { id: nid('memo'), w: W.me && W.me.name || '', uid: W.me && W.me.uid || '', t: t, ts: Date.now(), tgt: S.swMt });
  W.d.undo.stopCapturing(); memos();
  i = document.getElementById('swMi'); if (i) i.focus();
  var l = document.querySelector('.swml'); if (l) l.scrollTop = l.scrollHeight;
}
/** 台本ページのタブを開いているあいだの「元に戻す・やり直し」。使ったら true */
export function swUndo(redo) {
  if (!onPage()) return false;
  var u = W && W.st === 'on' && W.d.undo, L = u && (redo ? u.redoStack : u.undoStack);
  if (!L || !L.length) { toast(redo ? 'やり直せる操作はありません' : '元に戻せる操作はありません'); return true; }
  redo ? u.redo() : u.undo(); back(); toast(redo ? 'やり直しました' : '元に戻しました');
  return true;
}
/** メンバーやロールが変わったとき・紐づけを変えたとき：次に開くときに読み直す */
export function swReload(id) { if (W && (!id || W.id === id)) { shut(); if (S.page === 'script') draw(); } }

export function init() {
  ACT.swTab = function (v) { S.swTab = v; draw(); };
  ACT.swMore = rowMore; ACT.swRow = rowOp; ACT.swSplit = splitGo;
  ACT.swMh = function () { S.swMemoHide = !hidden(); try { localStorage.setItem('msw-mh', S.swMemoHide ? '1' : '0'); } catch (e) { } draw(); };
  var pk = function (e) { var t = e.target.closest && e.target.closest('#swBody [data-swpk]'); if (t) pick(t.dataset.swpk); };
  document.addEventListener('click', pk); document.addEventListener('focusin', pk);
  document.addEventListener('keydown', function (e) { if (e.target && e.target.id === 'swMi' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); memo(); } });
  ACT.swImg = img; ACT.swTelop = function () { if (W && W.d) openTelop(W.id, live(W.d.read('rows')).map(function (r) { return { id: r.id, sceneId: r.sceneId, time: r.tm, video: r.vi, body: r.bd, type: r.ty }; }), sceneOpts(W.d.read('scenes'))); }; ACT.swRough = function () { if (W && W.d) openRough(W.id, W.d.read('plan'), W.d.read('scenes')); }; ACT.swBoard = function () { if (W && W.d) openBoard(W.id, W.d.read('cards'), sceneOpts(W.d.read('scenes'))); };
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
    sync1(t); if (k[0] === 'plan' && k[2] === 'len') lenSoon();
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
