// @ts-nocheck
/* ================================================================
   台本（Scenario Writer）との連携：使用した著作物・コンテスト・完成した時間
   - 書き出しのページのチェック：コンテストの時間と形式、前後のテストパターンなど、許諾が未確認の著作物
   - 「台本に反映」：素材を「使用した著作物」に対応させ、使った時間・完成した時間・各シーンの長さを書く
     書くときだけつなぐ（core/swRoom.ts）。読むのは、書き出しのページを出したとき（同じ台本は 5 分あける）
   - 素材の対応は m.cw { pj, k }（なくても動く項目。k が '' なら、記録しない）
   - 提出用のシーケンス：前後に付けるもの（印 lead）と、今のシーケンスを 1 つに並べた、新しいシーケンス
   ================================================================ */
import { M, P, uid } from './project';
import { S } from './state';
import { btn, h } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { changed, mark, saveP } from './store';
import { draw } from './render';
import { close, dlg } from './mediaLink';
import { scriptSettings, links } from './scriptLink';
import { teamOk } from './teamScript';
import { teamApi, teamBase, teamWho } from './onedrive';
import { HOST } from './desktop';
import { importPaths } from './desktop';
import { importFiles } from './importWeb';
import { seqEdit, seqName, seqOld } from './seqs';
import { lockHere } from './seqLock';
import { goalFrom } from './goal';
import { xFmt, xTile, num } from './exporter';
import { addSeq, seqId } from '../core/seqs';
import { seqMedia } from '../core/nest';
import { MAT, matOf } from '../core/contestMat';
import { CONTESTS, LEADS, fmtProblems, hms, lenProblem, limText } from '../core/contest';
import { content, findWork, leaves, newWork, sceneLens, total, usage, workKey, workKeys, workNos } from '../core/works';
import { editOnce, readSnap } from '../core/swRoom';
import { dvdMenuOn, dvdMenuSet } from './dvdMenu';

var SN = null, AT = {}, BUSY = false; /* 読んだ台本の写し・読んだ時刻 */
var ST = ['未確認', '許諾済み', 'フリー', '不要'];
function net() { return { api: function (p, b) { return teamApi(p, b); }, base: teamBase(), pid: (teamWho() || {}).pid || '' }; }
function team() { return teamOk() ? scriptSettings().team || '' : ''; }
function snap() { var id = team(); return id && SN && SN.id === id ? SN : null; }
function load(force) {
  var id = team(); if (!id || BUSY) return Promise.resolve(null);
  if (!force && AT[id] && Date.now() - AT[id] < 300000) return Promise.resolve(snap());
  BUSY = true; AT[id] = Date.now();
  return readSnap(net(), id).then(function (s) { BUSY = false; if (team() === id) { SN = s; goalFrom(id, String(s.plan.len || '')); if (S.page === 'export') draw(); } return s; }, function (e) { BUSY = false; if (force) throw e; return null; });
}
/** 作品の長さ（秒）。提出用に前後へ付けたものは入れない */
export function workLen() { var c = content(P.clips); return c[1] - c[0]; }

/* ---------- コンテスト ---------- */
function ctKey() { var k = (P.settings || {}).contest, p = snap(); return k === 'none' ? '' : k && CONTESTS[k] ? k : p && p.plan.ct && CONTESTS[p.plan.ct.k] ? p.plan.ct.k : ''; }
export function contestRow() {
  load(false);
  var cur = (P.settings || {}).contest || '', p = snap(), sk = p && p.plan.ct && CONTESTS[p.plan.ct.k] ? p.plan.ct.k : '', g = {};
  Object.keys(CONTESTS).forEach(function (k) { (g[CONTESTS[k].g] = g[CONTESTS[k].g] || []).push(k); });
  var o = function (v, t) { return '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + h(t) + '</option>'; };
  return '<select class="inp" style="width:100%" aria-label="コンテスト" data-wkct>' + (sk ? o('', '台本と同じ（' + CONTESTS[sk].n + '）') + o('none', 'なし') : '<option value=""' + (!cur || cur === 'none' ? ' selected' : '') + '>なし</option>') +
    Object.keys(g).map(function (n) { return '<optgroup label="' + h(n) + '">' + g[n].map(function (k) { return o(k, CONTESTS[k].n); }).join('') + '</optgroup>'; }).join('') + '</select>' + (matOf(ctKey()) ? '<div style="margin-top:6px;text-align:right">' + btn('素材の規定…', 'ctMat', '', 's') + '</div>' : '');
}
/* 素材に関する規定の要約（core/contestMat.ts） */
function matDlg() {
  var m = MAT[matOf(ctKey())]; if (!m) return; var ul = function (L) { return '<ul style="margin:4px 0 12px;padding-left:1.4em;display:grid;gap:5px">' + L.map(function (t) { return '<li>' + h(t) + '</li>'; }).join('') + '</ul>'; };
  dlg('素材の規定', '<p class="mu">' + h(m.n + '　' + m.r) + 'の要約です。提出の前に、公式の要項で確認してください</p>' + ul(m.u.map(function (x) { return x.t; })) + '<b>添付・記入するもの</b>' + ul(m.d), btn('閉じる', 'dlgNo', '', 'pri'), 560);
}
function leadsOf() { return P.clips.filter(function (c) { return c.lead; }); }
function creditAt(sch, end) { var t = [], n = function (s) { return String(s || '').normalize('NFKC').replace(/\s/g, ''); }; leaves(P).forEach(function (x) { if (x.c.type === 'title' && x.b >= end - 20) t.push(n(x.c.label)); }); return t.some(function (s) { return s.indexOf(n(sch)) >= 0; }); }
/** 書き出し前のチェックに足す行 */
export function workChecks() {
  var o = [], k = ctKey(), c = k && CONTESTS[k], p = snap(), len = workLen();
  if (c && P.clips.length) {
    var e = lenProblem(c, len); o.push([e ? 'wn' : 'ok', 'コンテストの時間', c.n + '　' + hms(len) + '（規定 ' + limText(c) + '）' + (e ? '　' + e : '')]);
    var f = xFmt(), x = S.x, r = String(x && x.res || '').split('×').map(Number), q = !x || !f ? [] : fmtProblems(c, { audio: !!x.audio, tile: xTile(), codec: cdc(f), w: r[0] || 0, h: r[1] || 0, fps: num(x.fps) || 0 });
    o.push(q.length ? ['wn', 'コンテストの形式', q.join('。'), '形式を合わせる', 'wkFit'] : ['ok', 'コンテストの形式', '規定に合っています']);
    if (c.nomenu && dvdMenuOn() && /^(dvd|iso)$/.test(xTile())) o.push(['wn', 'DVD のメニュー', 'このコンテストでは、DVD にメニューを付けられません', '付けない', 'wkNoMenu']);
    if (c.lead) { var L = LEADS[c.lead], n = leadsOf().length; o.push(n ? ['ok', L.n, '前後に付いています（作品の時間には入れていません）'] : ['wn', L.n, '作品の前後に ' + L.s + ' 秒ずつ必要です', '提出用を作る', 'wkLead']); }
    if (c.cr) { var sch = p && String(p.plan.csch || '').trim(); o.push(!sch ? ['wn', '学校名のクレジット', '作品の最後に、学校名のクレジットが必要です。台本に学校名を入力すると、自動で確認します'] : creditAt(sch, len) ? ['ok', '学校名のクレジット', sch] : ['wn', '学校名のクレジット', '最後の 20 秒のテロップに「' + sch + '」が見つかりません']); }
  }
  if (p && P.clips.length) {
    var W = list(p), un = W.filter(function (w) { return w.k && p.plan[w.k] && !(+p.plan[w.k].st); }), no = W.filter(function (w) { return !w.k && !w.skip; });
    var T = [un.length ? '許諾が未確認：' + un.map(function (w) { return p.plan[w.k].n || w.m.n; }).join('、') : '', no.length ? '台本の一覧にない素材 ' + no.length + '件（' + no.map(function (w) { return w.m.n; }).join('、') + '）' : ''].filter(Boolean);
    o.push([T.length ? 'wn' : 'ok', '使用した著作物', T.join('。') || (W.some(function (w) { return w.k; }) ? '許諾を確認済みです' : '使用していません'), '台本に反映', 'wkOpen']);
  }
  return o;
}
/* ブラウザ版は、形式の名前に H.264 と出ないことがあるので、中身の種類（avc1）でも見る */
function cdc(f) { return f[0] + ' ' + (/avc1|h264/i.test(f[1]) ? 'H.264' : ''); }
function setX(o) { Object.assign(S.x, o); }
function fit() {
  var c = CONTESTS[ctKey()]; if (!c || !S.x) return;
  ACT.xtile(c.tv ? 'mp4' : 'mp3'); if (xTile() !== (c.tv ? 'mp4' : 'mp3')) ACT.xtile(c.tv ? 'webm' : 'm4a');
  if (c.tv && c.mp4) {
    var r = String(S.x.res).split('×').map(Number), n = num(S.x.fps); if (r[0] > 1920 || r[1] > 1080) setX({ res: '1920×1080' }); if (n > 30.01) setX({ fps: '29.97' });
    if (HOST && !/H\.?264/.test(xFmt()[0])) ACT.xtile('mp4');
  }
  draw(); toast(fmtProblems(c, { audio: !!S.x.audio, tile: xTile(), codec: cdc(xFmt()), w: +String(S.x.res).split('×')[0], h: +String(S.x.res).split('×')[1], fps: num(S.x.fps) }).length ? 'この環境では、規定の形式で書き出せません。デスクトップ版で書き出してください' : '規定の形式に合わせました');
}

/* ---------- 提出用のシーケンス ---------- */
var LD = '';
function leadDlg() {
  var c = CONTESTS[ctKey()]; if (!c || !c.lead) return; var L = LEADS[c.lead];
  if (lockHere()) return toast('ロックされたシーケンスは変更できません');
  if (c.lead !== 'tp') return leadMake(null);
  var ms = P.media.filter(function (m) { return (m.k === '画像' || m.k === '映像') && !m.sample; }); if (!M(LD)) LD = (ms.filter(function (m) { return /テスト ?パターン|test ?pattern|カラーバー|colou?r ?bar/i.test(m.n); })[0] || {}).id || '';
  dlg('提出用のシーケンスを作る', '<p>今のシーケンスの前後に、' + L.n + 'を ' + L.s + ' 秒ずつ付けた、新しいシーケンスを作ります。元のシーケンスは変わりません。</p><label class="swf"><span>' + L.n + 'の素材</span><select class="inp" id="wkTp"><option value="">選んでください</option>' + ms.map(function (m) { return '<option value="' + m.id + '"' + (m.id === LD ? ' selected' : '') + '>' + h(m.n) + '</option>'; }).join('') + '</select></label><p class="mu" style="margin:8px 0 16px">コンテストの公式サイトで配布している画像か動画を使ってください。</p>',
    btn('ファイルを選ぶ…', 'wkTpPick', '', 'sec') + '<span class="grow"></span>' + btn('キャンセル', 'dlgNo', '', 'sec') + btn('作る', 'wkTpGo', '', 'pri'), 480);
  var d = document.getElementById('dlg'), s = d.querySelector('#wkTp'), g = d.querySelector('.pri'), f = function () { LD = s.value; g.disabled = !LD; }; s.onchange = f; f();
}
function leadPick() {
  var use = function (a) { var m = a && a[0]; if (!m || (m.k !== '画像' && m.k !== '映像')) return toast('画像か動画のファイルを選んでください'); LD = m.id; leadDlg(); };
  if (HOST) { HOST.media.pick(false).then(function (p) { if (!p || !p.length) return; var x = P.media.filter(function (m) { return m.path === p[0]; }); x.length ? use(x) : importPaths(p, null, use); }).catch(function (e) { toast(String(e)); }); return; }
  var i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*,video/*'; i.onchange = function () { if (i.files.length) importFiles([i.files[0]], null, use); }; i.click();
}
function leadMake(m) {
  var c = CONTESTS[ctKey()], L = LEADS[c.lead], src = seqId(P), sm = seqMedia(P, src), d = sm.d, au = !sm.noAudio, n = seqName() + ' 提出用';
  if (seqOld()) return; if (!(d > 0)) return toast('クリップがありません');
  close();
  seqEdit(function () {
    addSeq(P, uid('S'), n); var ln = uid('L'), s = L.s, put = function (o) { P.clips.push(Object.assign({ id: uid('c'), in: 0 }, o)); };
    var side = function (at) {
      if (m) { var len = m.k === '画像' ? s : Math.min(s, m.d || s); put({ tr: 'V1', type: 'media', m: m.id, start: at, out: len, lead: 1, link: null }); if (len < s) put({ tr: 'V1', type: 'title', st: 'center', label: ' ', start: at + len, out: s - len, lead: 1 }); }
      else put({ tr: 'V1', type: 'title', st: 'center', label: ' ', start: at, out: s, lead: 1 });
    };
    side(0); put({ tr: 'V1', type: 'media', m: 'seq:' + src, start: s, out: d, link: au ? ln : null }); if (au) put({ tr: 'A1', type: 'media', m: 'seq:' + src, start: s, out: d, link: ln }); side(s + d);
  }, '「' + n + '」を作りました。このまま書き出せます');
}

/* ---------- 台本に反映 ---------- */
/** タイムラインで使っている素材と、台本の著作物の対応 */
function list(p) {
  var U = usage(leaves(P)), o = [];
  U.forEach(function (ut, id) {
    var m = M(id); if (!m || m.sample || ['画像', '映像', '音声'].indexOf(m.k) < 0 && !m.cred) return;
    var mine = m.cw && m.cw.pj === p.id ? m.cw : null, k = mine && mine.k && p.plan[mine.k] ? mine.k : mine && !mine.k ? '' : findWork(p.plan, m.n, m.cred && m.cred.page);
    var skip = !k && (mine ? !mine.k : m.r === 'own' || (m.k === '映像' && !m.cred));
    if (skip && !mine && m.k === '映像' && !m.cred) return;
    o.push({ m: m, ut: ut, k: k, skip: skip });
  });
  return o.sort(function (a, b) { return a.ut[0][0] - b.ut[0][0]; });
}
function scenesOf(p) {
  var row = {}, at = [], L = leaves(P), by = {}, sm = P.sceneMedia || {}, ok = {}; (p.scenes || []).forEach(function (s) { ok[s.id] = 1; }); p.rows.concat(P.script && P.script.rows || []).forEach(function (r) { if (r.sceneId) row[r.id] = r.sceneId; });
  L.forEach(function (x) { (by[x.c.id] = by[x.c.id] || []).push(x.a); if (x.c.swr && row[x.c.swr.r]) at.push([row[x.c.swr.r], x.a]); Object.keys(sm).forEach(function (s) { if (x.c.m && sm[s] === x.c.m) at.push([s, x.a]); }); });
  links().forEach(function (l) { (by[l.clipId] || []).forEach(function (t) { if (row[l.rowId]) at.push([row[l.rowId], t]); }); });
  return sceneLens(at.filter(function (x) { return ok[x[0]]; }), workLen());
}
var B = null; /* 開いているダイアログ */
function open() {
  if (!team()) return toast('台本ページで、チームの台本と紐づけてください');
  toast('台本を読み込んでいます…');
  load(true).then(function (p) {
    p = p || snap(); if (!p) return toast('台本を読み込めませんでした'); if (!Object.keys(p.plan).length) return toast('台本がまだありません。Scenario Writer で開いてから、もう一度お試しください');
    B = { p: p, W: list(p), sc: scenesOf(p), t: true, len: true, s: false }; B.W.forEach(function (w) { w.to = w.k || (w.skip ? '-' : '+'); }); show();
  }).catch(function (e) { toast(String(e && e.message || e)); });
}
function uts(v) { return v.slice(0, 3).map(function (x) { return hms(x[0]) + '〜' + hms(x[1]); }).join('、') + (v.length > 3 ? ' ほか ' + (v.length - 3) + ' か所' : ''); }
function show() {
  var p = B.p, no = {}, ks = workKeys(p.plan).filter(function (k) { return p.plan[k].g !== 'ウ'; }); workNos(p.plan, p.rows).forEach(function (x) { no[x[0]] = x[1]; });
  var ck = function (k, t, sub, dis) { return '<label class="row" style="gap:8px;min-height:30px"><input type="checkbox" data-wkc="' + k + '"' + (B[k] && !dis ? ' checked' : '') + (dis ? ' disabled' : '') + '><span>' + t + '<span class="mu">　' + sub + '</span></span></label>'; };
  var idx = {}; p.scenes.forEach(function (s, i) { idx[s.id] = 'S' + (i + 1); });
  dlg('台本に反映', '<div class="wkl">' + (B.W.length ? B.W.map(function (w, i) {
    var x = w.to !== '+' && w.to !== '-' && p.plan[w.to];
    return '<div class="wkr"><div class="wkn"><b>' + h(w.m.n) + '</b><span class="mu">' + h(uts(w.ut)) + '（計 ' + hms(total(w.ut)) + '）</span></div><select class="inp" data-wkw="' + i + '" aria-label="' + h(w.m.n) + ' の対応"><option value="+"' + (w.to === '+' ? ' selected' : '') + '>著作物に追加する</option><option value="-"' + (w.to === '-' ? ' selected' : '') + '>記録しない</option>' +
      (ks.length ? '<optgroup label="台本にある著作物">' + ks.map(function (k) { return '<option value="' + k + '"' + (w.to === k ? ' selected' : '') + '>' + h(no[k] + '　' + (p.plan[k].n || p.plan[k].g + '-' + p.plan[k].l)) + '</option>'; }).join('') + '</optgroup>' : '') + '</select><span class="chip ' + (x ? (+x.st ? 'c-ok' : 'c-wn') : 'c-mu') + '">' + (x ? ST[+x.st || 0] : w.to === '+' ? '新規' : '—') + '</span></div>';
  }).join('') : '<p class="mu" style="margin:10px 0">対象の素材はありません</p>') + '</div><div style="margin:12px 0 16px">' +
    ck('t', '著作物の使用時間', B.W.length ? 'CUE シートや権利一覧に入ります' : 'なし', !B.W.length) + ck('len', '完成した作品の時間', hms(workLen()) + (p.plan.ctm ? '（今は ' + h(p.plan.ctm) + '）' : '')) +
    ck('s', '各シーンの所要時間', B.sc.length ? B.sc.slice(0, 6).map(function (x) { return idx[x[0]] + ' ' + hms(x[1]); }).join('、') + (B.sc.length > 6 ? ' ほか' : '') + (B.sc.length < p.scenes.length ? '（' + (p.scenes.length - B.sc.length) + ' シーンは、クリップとの紐づけがないため変えません）' : '') : 'クリップと台本の行を紐づけると使えます', !B.sc.length) + '</div>',
    btn('キャンセル', 'dlgNo', '', 'sec') + btn('反映', 'wkGo', '', 'pri'), 640);
  var d = document.getElementById('dlg');
  d.querySelectorAll('[data-wkw]').forEach(function (s) { s.onchange = function () { B.W[+s.dataset.wkw].to = s.value; var i = s.dataset.wkw; show(); document.querySelector('[data-wkw="' + i + '"]').focus(); }; });
  d.querySelectorAll('[data-wkc]').forEach(function (s) { s.onchange = function () { B[s.dataset.wkc] = s.checked; }; });
}
function send() {
  var b = B; if (!b || b.busy) return; var ro = S.od && S.od.p === P && S.od.ro, secs = [], tm = hms(workLen()), put = [];
  if (b.t && b.W.length || b.len) secs.push('plan'); if (b.s && b.sc.length) secs.push('scenes');
  if (!secs.length) return toast('反映する項目を選んでください');
  b.busy = true; var g = document.querySelector('#dlg .pri'); if (g) { g.disabled = true; g.textContent = '反映しています…'; }
  editOnce(net(), b.p, secs, function (d) {
    if (b.t) {
      var pl = d.read('plan'), use = {};
      b.W.forEach(function (w) {
        if (w.to === '-') { put.push([w.m, '']); return; }
        var k = w.to; if (k === '+' || !pl[k]) { var c = w.m.cred || {}; k = workKey(); pl[k] = newWork(pl, { g: w.m.k === '音声' || w.m.k === 'テイク' ? 'ア' : 'イ', n: w.m.n, s: [c.name, c.page].filter(Boolean).join(' '), cr: c.credit || undefined, tc: c.tid ? { sc: c.sc || 'me', site: c.site || '', id: c.tid, at: c.tat || 0 } : undefined }); }
        use[k] = (use[k] || []).concat(w.ut); put.push([w.m, k]);
      });
      Object.keys(use).forEach(function (k) { d.set('plan', '', k, JSON.parse(JSON.stringify(Object.assign({}, pl[k], { ut: use[k].sort(function (x, y) { return x[0] - y[0]; }) })))); });
      /* 前に記録したが、今は使っていないもの：時間だけを消す */
      workKeys(pl).forEach(function (k) { if (!use[k] && pl[k].ut) { var o = Object.assign({}, pl[k]); delete o.ut; d.set('plan', '', k, o); } });
    }
    if (b.len) d.set('plan', '', 'ctm', tm);
    if (b.s) b.sc.forEach(function (x) { d.set('scenes', x[0], 'd', x[1]); });
  }).then(function (s) {
    if (team() === s.id) { SN = s; AT[s.id] = Date.now(); }
    if (!ro && put.length) { put.forEach(function (x) { x[0].cw = { pj: s.id, k: x[1] }; }); S.dirty = true; saveP(); }
    B = null; close(); draw(); toast('台本に反映しました');
  }).catch(function (e) { b.busy = false; if (B === b && !document.getElementById('dlg').hidden) show(); toast(String(e && e.message || e)); });
}
document.addEventListener('change', function (e) {
  var t = e.target; if (!t || !t.dataset || t.dataset.wkct === undefined) return;
  mark(); var s = Object.assign({}, P.settings || {}); if (t.value) s.contest = t.value; else delete s.contest; P.settings = s; changed();
});
export function init() { Object.assign(ACT, { ctMat: matDlg, wkOpen: open, wkGo: send, wkFit: fit, wkNoMenu: function () { dvdMenuSet(false); }, wkLead: leadDlg, wkTpPick: leadPick, wkTpGo: function () { var m = M(LD); if (m) leadMake(m); } }); }
