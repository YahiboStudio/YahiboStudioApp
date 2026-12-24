// @ts-nocheck
/* ================================================================
   メンバーとロール（docs/next-features-plan.md の「共同作業」C5-1）
   - チームに共有したファイル・チームの保存先のファイルごとに、「編集」か「閲覧とコメント」を決める
   - 決めるのは管理者。決めていない人は、チームのロールに従う（閲覧者だけの人は閲覧、それ以外は編集）
   - 確かめるのはサーバー（/api/p/<id>/edperm・edticket・gdr・edshare）。ここは表示と変更だけ
   ================================================================ */
import { P } from './project';
import { S } from './state';
import { btn, h } from './util';
import { ACT } from './actions';
import { toast } from './menus';
import { teamApi, teamWho } from './onedrive';
import { dlg } from './mediaLink';
import { SITE } from '../core/site';
import { copyText, inviteText } from '../team/panel';

var COLORS = ['#e5484d', '#3e9b4f', '#0090ff', '#f76b15', '#8e4ec6', '#12a594', '#d6409f', '#ad7f58'];
var M = null; /* { c, L, admin } */

function cur() { var c = S.od; return c && c.p === P && c.id && (c.sh || c.pv === 'tm') ? c : null; }
function where(c) { return c.pv === 'tm' ? { pj: c.tm, prov: 'tm', fid: c.id } : { pj: c.sh.pj, prov: c.sh.pv, fid: c.sh.fid }; }
function can(w) { return w ? '編集' : '閲覧とコメント'; }
function rows() {
  var me = (teamWho() || {}).pid;
  return '<div class="hlist">' + M.L.map(function (m, i) {
    var n = m.name || '名前なし', ed;
    if (m.fixed || !M.admin) ed = '<span class="mu">' + can(m.write) + (m.fixed === 'admin' ? '（管理者）' : m.fixed === 'owner' ? '（持ち主）' : '') + '</span>';
    else ed = '<select class="sel" data-mperm="' + h(m.pid) + '" aria-label="' + h(n) + 'さんのロール">' + [['', 'チームのロールに従う（' + can(m.base) + '）'], ['edit', '編集'], ['view', '閲覧とコメント']].map(function (o) { return '<option value="' + o[0] + '"' + (m.lv === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>';
    return '<div class="hsnap mrow"><span class="hwho"><span class="cmav" style="background:' + COLORS[i % COLORS.length] + '" aria-hidden="true">' + h(Array.from(n)[0]) + '</span><span title="' + h(n) + '">' + h(n) + (m.pid === me ? '（自分）' : '') + '</span></span><span class="mu">' + h(m.roles.join('・')) + '</span>' + ed + '</div>';
  }).join('') + '</div>';
}
function show(body) {
  dlg('メンバーとロール', body, btn('チームの管理…', 'teamMng', cur() ? where(cur()).pj : '', 'sec') + btn('閉じる', 'dlgNo', '', 'pri'), 640);
}
function draw() {
  var c = M.c;
  show('<p class="mu">「' + h(c.name.replace(/\.matsuko$/i, '')) + '」を編集できるメンバーを' + (M.admin ? '設定します。変更はすぐに反映されます。' : '表示しています。変更できるのは管理者です。') + '</p>' + rows() +
    (M.code ? '<div class="tmi" style="margin-top:14px"><div><span class="mu">招待コード</span><b>' + h(M.code) + '</b></div>' + btn('コードをコピー', 'mbCode', 'code', 's') + btn('招待文をコピー', 'mbCode', 'text', 's') + '</div>' : '') +
    (c.pv === 'tm' ? '' : '<p class="mu" style="margin-top:10px">' + (c.pv === 'gd' ? 'Google ドライブ' : 'OneDrive ') + 'の共有設定は変わりません。</p>') + '<div style="height:14px"></div>');
}
export function openMembers() {
  var c = cur();
  if (!c || !teamWho()) return show('<p>チームに共有したプロジェクトで使えます。クラウドに保存して「チームに共有」をすると、編集できるメンバーを設定できます。</p>');
  show('<p class="mu">読み込んでいます…</p>');
  var w = where(c);
  teamApi('p/' + encodeURIComponent(w.pj) + '/edperm?prov=' + w.prov + '&fid=' + encodeURIComponent(w.fid)).then(function (j) {
    if (S.od !== c || document.getElementById('dlg').hidden) return;
    var m = M = { c: c, L: j.members, admin: j.admin, code: '' }; draw();
    /* 招待コード（前のサーバーでは出さない） */
    teamApi('teams/' + encodeURIComponent(w.pj)).then(function (t) { m.code = t.code || ''; m.team = t.name || ''; if (M === m && !document.getElementById('dlg').hidden && document.querySelector('#dlg .mrow')) draw(); }).catch(function () { });
  }).catch(function (e) { if (S.od === c) show('<p class="t-wn">メンバーを読み込めませんでした：' + h(String(e && e.message || e)) + '</p>'); });
}
export function init() {
  ACT.members = openMembers;
  ACT.mbCode = function (v) { if (!M || !M.code) return; copyText(v === 'code' ? M.code : inviteText(M.team || 'チーム', M.code, SITE)).then(function () { toast(v === 'code' ? '招待コードをコピーしました' : '招待文をコピーしました'); }, function () { toast('コピーできませんでした'); }); };
  document.addEventListener('change', function (e) {
    var t = e.target, pid = t && t.dataset && t.dataset.mperm; if (!pid || !M) return;
    var m = M, w = where(m.c), who = m.L.filter(function (x) { return x.pid === pid; })[0]; t.disabled = true;
    teamApi('p/' + encodeURIComponent(w.pj) + '/edperm', Object.assign({ pid: pid, lv: t.value }, { prov: w.prov, fid: w.fid })).then(function (j) {
      m.L = j.members; m.admin = j.admin;
      var x = j.members.filter(function (y) { return y.pid === pid; })[0];
      toast((who.name || '名前なし') + 'さんのロールを「' + can(x && x.write) + '」にしました');
      if (M === m && document.querySelector('[data-mperm]')) draw();
    }).catch(function (er) { toast('ロールを変更できませんでした：' + (er && er.message || er)); if (M === m && document.querySelector('[data-mperm]')) draw(); });
  });
}
