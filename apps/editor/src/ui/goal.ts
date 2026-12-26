// @ts-nocheck
/* 目標の尺（P.settings.goal 秒・goalSw 前にそろえた企画書の「尺」・goalT その台本・goalV 読んだ版）。
   - 設定：プロジェクト設定 → シーケンス。タイムラインの印・書き出し前のチェックに使う
   - チームのプロジェクトと紐づけていれば、Scenario Writer の企画書の「尺」と双方向でそろえる（swInfo.ts の同時編集の部屋で読み書き）
   - ファイル（.swdx・連携ファイル）のときは、取り込んだときに企画書の尺に合わせる
   - サーバーに聞くのは、開いたとき・設定と書き出しの画面を出したときだけ（同じ台本は 5 分あける） */
import { P } from './project';
import { S } from './state';
import { btn, h } from './util';
import { saveP } from './store';
import { draw } from './render';
import { toast } from './menus';
import { prefRow } from './prefs';
import { scriptSettings } from './scriptLink';
import { teamOk } from './teamScript';
import { teamApi } from './onedrive';
import { swSetLen } from './swInfo';
import { lenClock, lenText, mergeLen, parseLen } from '../core/goal';

/** 目標の尺（秒）。決めていなければ null */
export function goalSec() { var g = P.settings && P.settings.goal; return g > 0 ? +g : P.sample && !(P.settings && 'goal' in P.settings) ? 480 : null; }
function put(o) {
  var s = Object.assign({}, P.settings || {}, o); if (s.goal == null) delete s.goal; if (s.goalSw === undefined) delete s.goalSw;
  if (JSON.stringify(s) === JSON.stringify(P.settings || {})) return;
  P.settings = s; saveP();
  var a = document.activeElement; draw();
  var e = document.querySelector('[data-goal]'); if (e && e !== a) e.value = s.goal ? lenClock(s.goal) : ''; note();
}
/* 読み取り専用で開いているときは、プロジェクトを変えない */
function ro() { return !!(S.od && S.od.p === P && S.od.ro); }
var AT = {}, NO = {};
/** 企画書の尺が分かったとき。id はチームのプロジェクト（ファイルなら ''） */
export function goalFrom(id, text) {
  if ((scriptSettings().team || '') !== id) return;
  if (id) AT[id] = { t: Date.now(), v: text };
  if (ro()) return;
  var s = P.settings || {}, m = mergeLen(s.goal > 0 ? s.goal : null, (s.goalT || '') === id ? s.goalSw : undefined, text);
  put({ goal: m.goal, goalSw: m.seen, goalT: id || undefined });
  if (m.push && id && !NO[id]) push(id, true);
}
function push(id, quiet) {
  var g = P.settings && P.settings.goal, v = g > 0 ? lenText(g) : '';
  swSetLen(id, v, function (err, cur) {
    if (scriptSettings().team !== id) return;
    if (!err) { NO[id] = 0; AT[id] = { t: Date.now(), v: v }; put({ goalSw: v }); return; }
    if (err !== 'denied') { if (!quiet) toast('Scenario Writer に接続できませんでした。次に接続したときに反映します'); return; }
    /* 企画書を編集できないメンバー：企画書の尺に戻す */
    NO[id] = 1;
    if (!quiet) toast('企画書を編集する権限がないため、台本の尺は変更できません');
    if (cur) put({ goal: parseLen(cur) || (P.settings || {}).goal, goalSw: cur });
  });
}
/** 設定の画面で変えたとき */
export function setGoal(text) {
  var g = parseLen(text), id = scriptSettings().team;
  if (String(text).trim() && !g) { toast('「8:00」や「8分30秒」のように入力してください'); return; }
  if (ro()) { toast('読み取り専用で開いているため、変更できません'); return; }
  put({ goal: g });
  if (id && teamOk()) push(id);
}
/** 紐づけた台本の尺を確かめる */
export function goalCheck() {
  var id = scriptSettings().team; if (!id || !teamOk() || ro()) return;
  var a = AT[id];
  if (a && Date.now() - a.t < 300000) { if (a.v != null && a.v !== (P.settings || {}).goalSw) goalFrom(id, a.v); return; }
  AT[id] = { t: Date.now(), v: null };
  var old = P.settings && P.settings.goalT === id ? P.settings : {};
  teamApi('p/' + encodeURIComponent(id) + '/sync?since=' + (+old.goalV || 0)).then(function (j) {
    var d = j.member && (j.docs || []).filter(function (x) { return x.path === 'sections/plan' && x.data; })[0], v;
    if (d) try { v = JSON.parse(d.data.j).len; } catch (e) { return; }
    else v = old.goalSw;
    if (scriptSettings().team !== id || !j.member || !d && v === undefined) return;
    goalFrom(id, String(v || ''));
    if (d) put({ goalV: j.ver || 0 });
  }).catch(function () { });
}
var LP = null, LT = '';
/** 開いているプロジェクト・紐づけが変わったら確かめる（描き直すたびに呼ばれる） */
export function goalWatch() { var t = scriptSettings().team || ''; if (LP === P && LT === t) return; LP = P; LT = t; if (t) setTimeout(goalCheck, 1500); }

/* ---------- 画面 ---------- */
function noteText() {
  var s = P.settings || {}, sc = scriptSettings();
  if (s.goalSw && !parseLen(s.goalSw)) return '台本の尺「' + s.goalSw + '」は、時間として読み取れません';
  if (sc.team) return teamOk() ? 'Scenario Writer の企画書の「尺」と同期します' : 'Yahibo Studio にログインすると、Scenario Writer の尺と同期します';
  return sc.name || sc.path ? '台本を取り込むと、企画書の「尺」に合わせます' : '';
}
function note() { var e = document.getElementById('goalNote'); if (e) e.textContent = noteText(); }
export function goalRow() {
  var g = goalSec();
  return prefRow('目標の尺', '<span style="display:flex;flex-direction:column;gap:5px"><span class="row" style="gap:8px"><input class="inp" data-goal aria-label="目標の尺" placeholder="例：8:00" value="' + (g ? lenClock(g) : '') + '" style="width:110px">' + btn('消去', 'goalClear', '', 's') + '</span><small class="mu" id="goalNote">' + h(noteText()) + '</small></span>');
}
/** 編集・エフェクトのタイムライン：目盛りの旗と、縦の線 */
export function goalFlag(pps) { var g = goalSec(); return g ? '<div class="goalf" style="left:' + (g * pps).toFixed(1) + 'px" title="目標の尺　' + lenClock(g) + '"><span>目標 ' + lenClock(g) + '</span></div>' : ''; }
export function goalLine(pps) { var g = goalSec(); return g ? '<div class="goall" style="left:' + (g * pps).toFixed(1) + 'px"></div>' : ''; }
/** 印が右の外にあるとき、目盛りの右端に出す */
export function goalEdge() { var g = goalSec(); return g ? '<div class="goale" data-goale hidden>目標 ' + lenClock(g) + ' →</div>' : ''; }
export function goalEdgeSync(end) { var e = document.querySelector('[data-goale]'), g = goalSec(); if (e) e.hidden = !g || g <= end; }
document.addEventListener('change', function (e) { var t = e.target; if (t && t.dataset && t.dataset.goal !== undefined) setGoal(t.value); });
