// @ts-nocheck
/* ================================================================
   モデルを編集：材質（E1）と、表情・ボーン・揺れ（E2）を変える画面。
   - 変更は素材に差分で持つ（core/modelEdit.ts）。元のファイルは変わらず、同じ素材を使うクリップ全部に効く
   - 数値・色・選ぶ欄は、インスペクタと同じ部品を使う（クリップの代わりに matHost を渡す）
   - 中央の絵は、変わったときだけ描く。クリックで選ぶのと、選んだ所の青い線は、材質の番号を描いた絵から作る
   ================================================================ */
import { M, P } from './project';
import { S } from './state';
import { AFTER } from './engine';
import { A, btn, ibt, fsec, h, kv } from './util';
import { MATHOST } from './deco';
import { colorRow, licRows, numRow, pickBtn } from './pages/edit';
import { ask, infoDlg, toast } from './menus';
import { changed, mark } from './store';
import { draw } from './render';
import { PHONE, touchUi } from './phone';
import { TOUCH } from './wheel';
import { triText } from './glb';
import { three, threeReady } from './three/load';
import { bonesNow, hitsNow, modelBones, modelItems, modelParts } from './three/model';
import { render3 } from './three/render';
import { BASE_H, camDist, layerMat, mul } from '../core/scene3';
import { MT_KEYS, TOONS, boneName, drawOrder, editHost, editOf, editedKeys, exEnc, exNameOf, isMix, matHost, mixOf, mixes, newCols, rolesOf, structSig, under } from '../core/modelEdit';
import { exKey, exLabel } from '../core/vrm3';
import { packZip } from '../core/mmd3';
import { notInPmx } from '../core/pmxOut';
import { editedPmx } from './three/mmd';
import { saveJob } from './exporter';
import { roleErr } from '../core/gltfBones';
import { BONES, boneLabel, parentIn } from '../core/pose3';

var VIEWS = [['front', '正面', 0, 0], ['quarter', '斜め前', -28, -8], ['side', '横', -90, 0], ['back', '後ろ', 180, 0], ['top', '上', 0, -60]], RY0 = 0;
var EYE = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M1.5 10C3.6 6.4 6.6 4.6 10 4.6s6.4 1.8 8.5 5.4c-2.1 3.6-5.1 5.4-8.5 5.4S3.6 13.6 1.5 10z" fill="currentColor"/><circle cx="10" cy="10" r="3.2" fill="var(--bg1)"/><circle cx="10" cy="10" r="1.5" fill="currentColor"/></svg>';
var U = null; /* { ids, w, h } 選ぶための絵 */

var med = function () { return S.mde && M(S.mde.m); };
var parts = function (m) { var L = three(); return L ? modelParts(L, m) : null; };
/* ---------- 値の読み書き（インスペクタの部品が、クリップの代わりに使う） ---------- */
MATHOST.get = function (id) { var a = String(id).split(':'), k = a[a.length - 1], i = +k, m = M(a.slice(1, -1).join(':')); if (isNaN(i)) return m ? other(m, k) : null; var ps = m && parts(m); return ps && ps.list[i] ? matHost(m, i, ps.list[i].base) : null; };

/* 位置・親・部位を初めて変えるときに、モデルの置き場所の中心を記録する（変えたあとも、同じ場所に表示するため） */
function pin(m, b) { if (!m.mct && structSig(m) === '[]') m.mct = b.ct.map(function (v) { return +v.toFixed(5); }); }
/* 表情・ボーン・揺れの窓口。k は素材に置く鍵（mx_〜 など）。'mn_〜|表情' は、組み合わせの中の 1 つの強さ */
function other(m, k) {
  var id = 'mt:' + m.id + ':' + k, q = k.split('|'); if (q[1]) { var n = decodeURIComponent(q[1]); return new Proxy({}, { get: function (_, p) { return p === 'id' ? id : p === 'mnV' ? +((m[q[0]] || {}).mnW || {})[n] || 0 : undefined; }, set: function (_, p, v) { if (p === 'mnV' && m[q[0]]) { var w = Object.assign({}, m[q[0]].mnW); w[n] = +v; m[q[0]] = Object.assign({}, m[q[0]], { mnW: w }); } return true; } }); }
  var t = k.slice(0, 2), base = {};
  if (t === 'mx') { var nm = decodeURIComponent(k.slice(3)); base = { mxN: exLabel(nm), mxS: 100 }; }
  else if (t === 'mn') base = { mnN: '新しい表情' };
  else if (t === 'mb') { var L = three(), b = L && modelBones(L, m), i = +k.slice(3); if (!b || !b.list[i]) return null; base = { mbN: b.list[i].n || 'ボーン ' + (i + 1), mbP: b.list[i].p, mbX: 0, mbY: 0, mbZ: 0, mbL: 0, mbA0: -180, mbA1: 180, mbB0: -180, mbB1: 180, mbC0: -180, mbC1: 180 }; var hb = editHost(m, k, id, base); return new Proxy(hb, { set: function (o, p, v) { pin(m, b); o[p] = v; return true; } }); }
  else if (t === 'ms') base = { msO: 0, msK: 100, msG: 0, msD: 100, msR: 100 }; else if (/^mc_n/.test(k)) { if (!m[k]) return null; base = { mcV: 4, mcL: 0, mcX: 0, mcY: 0, mcZ: 0 }; } else if (t === 'mc') base = { mcO: 0, mcR: 100, mcH: 100, mcX: 0, mcY: 0, mcZ: 0 }; else return null;
  return editHost(m, k, id, base);
}

/* ---------- 開く・閉じる ---------- */
export function openModelEdit(id) {
  var m = M(id); if (!m || !m.glb) return;
  S.mde = { m: id, tab: 'mat', sel: 0, xs: '', bs: -1, ws: -1, cs: '', q: '', ry: VIEWS[1][2], rx: VIEWS[1][3], v: 'quarter', z: 1, px: 0, py: 0, solo: false, ex: '' }; TH.key = ''; U = null; draw();
  threeReady().then(function () { if (S.mde) full(); }, function () { toast('この環境では 3D を表示できません（WebGL が使えません）'); });
}
export function closeModelEdit() { if (!S.mde) return; stop(); S.mde = null; U = null; draw(); }

/* ---------- 画面 ---------- */
function swOf(p, e) { if (e && e.mtI === '-') return e.mtC || p.base.mtC; if (!e || !e.mtC) return p.sw; var c = function (x) { return [1, 3, 5].map(function (i) { return parseInt(x.slice(i, i + 2), 16); }); }, s = c(p.sw), a = c(p.base.mtC), b = c(e.mtC); return p.pic ? '#' + s.map(function (x, i) { return ('0' + Math.min(255, Math.round(x * b[i] / Math.max(1, a[i]))).toString(16)).slice(-2); }).join('') : e.mtC; }
/* 名前のない材質は「材質 3」と表示するので、訳せるようにする */
function noT(p, e) { return p.auto && !(e && e.mtN) ? '' : ' data-noi18n'; }
function rowsHtml(m, ps) {
  var q = S.mde.q.trim().toLowerCase(), L = ps.list.filter(function (p) { var e = editOf(m, p.i); return !q || (String(e && e.mtN || '') + '\n' + p.n).toLowerCase().indexOf(q) >= 0; });
  return L.map(function (p) { var e = editOf(m, p.i), n = e && e.mtN || p.n, off = e && e.mtH;
    return '<div class="mdr li' + (p.i === S.mde.sel ? ' selr' : '') + (off ? ' off' : '') + '" role="button" tabindex="0" aria-pressed="' + (p.i === S.mde.sel) + '"' + A('mdeSel', p.i) + '><button class="mdeye" aria-label="' + (off ? '表示する' : '非表示にする') + '" title="' + (off ? '表示する' : '非表示にする') + '"' + A('mdeEye', p.i) + '>' + EYE + '</button><i class="mdsw" style="background:' + swOf(p, e) + '"></i><span class="x"' + noT(p, e) + '>' + h(n) + '</span><span class="mdst">' + (off ? '非表示' : e ? '変更あり' : '') + '</span></div>'; }).join('') || '<div class="mu" style="padding:16px">該当する材質はありません</div>';
}
function chkRow(c, label, key, inv) { return '<label class="mdck"><input type="checkbox" data-in="mdeChk" data-cid="' + c.id + '" data-k="' + key + '"' + (inv ? ' data-inv' : '') + ((inv ? !+c[key] : +c[key]) ? ' checked' : '') + '><span>' + label + '</span></label>'; }
function selRow(c, label, key, list, cur) { return '<div class="fg"><span>' + label + '</span><select class="inp" data-in="fxSel" data-cid="' + c.id + '" data-k="' + key + '" aria-label="' + label + '">' + list.map(function (x) { return '<option value="' + h(x[0]) + '"' + (String(x[0]) === String(cur) ? ' selected' : '') + '>' + h(x[1]) + '</option>'; }).join('') + '</select></div>'; }
function valTxt(k, v, c) {
  if (k === 'mtH') return +v ? '非表示' : '表示'; if (k === 'mtD' || k === 'mtL') return +v ? 'オン' : 'オフ'; if (k === 'mtP') return v + ' 番目'; if (k === 'mtO' || k === 'mtG' || k === 'mtLW') return v + '%';
  if (k === 'mtT') return (TOONS.find(function (x) { return x[0] === v; }) || TOONS[0])[1]; if (k === 'mtI') return v === '-' ? 'なし' : v ? (M(v) || { n: '見つかりません' }).n : 'もとのまま'; return String(v);
}
function formHtml(m, ps) {
  var p = ps.list[S.mde.sel]; if (!p) return ''; var c = matHost(m, p.i, p.base), e = editOf(m, p.i) || {}, n = ps.list.length, ord = drawOrder(m, n), at = ord ? ord.indexOf(p.i) : p.i, nos = [], pics = P.media.filter(function (x) { return x.k === '画像' && x.url && !x.glb && !x.psd; });
  for (var i = 1; i <= n; i++) nos.push([i, i + ' 番目']);
  var r = fsec('mdeA', '基本', null, '<div class="fg"><span>名前</span><input class="inp" data-in="mdeName" data-cid="' + c.id + '" value="' + h(c.mtN) + '" aria-label="名前" maxlength="60" data-noi18n></div>' + chkRow(c, '表示する', 'mtH', 1) + chkRow(c, '裏側も表示する', 'mtD') + numRow('不透明度', c, 'mtO') + (n > 1 ? selRow(c, '重ねる順番', 'mtP', nos, at + 1) : ''));
  if (p.k !== 'other') r += fsec('mdeB', '色と画像', null, colorRow('色', c, 'mtC') + (p.k === 'mt' ? colorRow('影の色', c, 'mtS') : '') +
    selRow(c, '画像', 'mtI', [['', 'もとのまま'], ['-', 'なし']].concat(pics.map(function (x) { return [x.id, x.n]; })), c.mtI) + pickBtn(c, 'mtI') +
    (p.k === 'mt' || p.k === 'mmd' ? selRow(c, 'トゥーン', 'mtT', TOONS, c.mtT) : '') + (p.k === 'mt' ? '' : numRow('つや', c, 'mtG')));
  if (p.line) r += fsec('mdeC', '輪郭線', null, chkRow(c, '輪郭線を表示する', 'mtL') + (+c.mtL ? colorRow('色', c, 'mtLC') + numRow('太さ', c, 'mtLW') : ''));
  var ks = MT_KEYS.filter(function (x) { return e[x[0]] != null; });
  return r + fsec('mdeD', '変更の記録', null, ks.length ? ks.map(function (x) { var k = x[0], nt = k === 'mtN' || k === 'mtI' && e[k] !== '-', t = function (v) { return '<span' + (nt && v ? ' data-noi18n' : '') + '>' + h(valTxt(k, v, c)) + '</span>'; }; return kv(x[1], t(p.base[k]) + ' → ' + t(e[k])); }).join('') + '<div class="row" style="justify-content:flex-end;padding:8px 12px">' + ibt('この材質を元に戻す', 'mdeReset', p.i, 's') + '</div>' : '<p class="mu" style="margin:0 12px">変更はありません</p>');
}
function noMod(m) { var x = m.glb.vrm, L = x && x.lic || []; return L.some(function (q) { return (q[0] === '改変' || q[0] === '改造') && /禁止/.test(q[1]) || q[0] === 'ライセンス' && /ND/.test(q[1]); }); }
function exs(m) { var x = m.glb.vrm; if (!x || !x.ex) return []; var mx = mixes(m); var hit = ['happy', '笑い', 'にこり', 'blink', 'まばたき', 'angry', '怒り', 'sad', '困る', 'surprised', 'びっくり', 'relaxed', 'ウィンク', 'blinkLeft', 'あ', 'aa'].filter(function (n) { return x.ex.indexOf(n) >= 0; }); return mx.concat(hit, x.ex.filter(function (n) { return hit.indexOf(n) < 0; })).slice(0, 7 + mx.length); }
function exN(m, n) { return exNameOf(m, n) || exLabel(n); }

/* ---------- 表情・ボーン・揺れのタブ ---------- */
var TABS = [['mat', '材質'], ['ex', '表情'], ['bone', 'ボーン'], ['sway', '揺れ']], PLAY = 3.4, PL = 0, VM = null;
function stop() { PL = 0; }
function bones(m) { var L = three(); return L ? modelBones(L, m) : null; }
function none(t) { return '<p class="mu" style="margin:0;padding:12px">' + t + '</p>'; }
function row2(a, v, on, name, nt, note, pad) { return '<div class="mdr li' + (on ? ' selr' : '') + '" role="button" tabindex="0" aria-pressed="' + on + '"' + A(a, v) + ' style="padding-left:' + (12 + (pad || 0)) + 'px"><span class="x"' + (nt ? ' data-noi18n' : '') + '>' + h(name) + '</span>' + (note ? '<span class="mdst">' + note + '</span>' : '') + '</div>'; }
/* 親が先になる順と、深さ */
function tree(b) { var kid = {}, o = []; b.par.forEach(function (p, i) { (kid[p] = kid[p] || []).push(i); }); (function go(p, d) { (kid[p] || []).forEach(function (i) { o.push([i, d]); go(i, d + 1); }); })(-1, 0); return o; }
function rows2(m) {
  var v = S.mde, x = m.glb.vrm, q = v.q.trim().toLowerCase(), ok = function (s) { return !q || s.toLowerCase().indexOf(q) >= 0; }, b = bones(m);
  if (v.tab === 'ex') { var X = mixes(m).concat(x && x.ex || []); return X.length ? X.filter(function (n) { return ok(exN(m, n) + '\n' + n); }).map(function (n) { return row2('mdeX', n, v.xs === n, exN(m, n), exNameOf(m, n) || exLabel(n) === n, isMix(n) ? '追加した表情' : m['mx_' + exEnc(n)] ? '変更あり' : ''); }).join('') : none('このモデルには、表情が入っていません。'); }
  if (!b) return none(parts(m) ? 'このモデルには、ボーンが入っていません。' : '読み込み中…');
  if (v.tab === 'bone') return tree(b).filter(function (t) { return ok(boneName(m, b.list, t[0]) + '\n' + b.list[t[0]].n); }).map(function (t) { return row2('mdeB', t[0], v.bs === t[0], boneName(m, b.list, t[0]), 1, m['mb_' + t[0]] || roleCh(m, b, t[0]) ? '変更あり' : '', q ? 0 : Math.min(t[1], 12) * 10); }).join('');
  var H = hitRows(m, b).filter(function (y) { return ok(y.n); }); return (H.length ? '<h4 class="mdh">揺れる部分</h4>' : '') + (b.sway && b.sway.length ? b.sway.filter(function (s) { return ok(boneName(m, b.list, s[0])); }).map(function (s) { var e = m['ms_' + s[0]]; return row2('mdeW', s[0], !v.cs && v.ws === s[0], boneName(m, b.list, s[0]), 1, e ? (+e.msO ? '揺れない' : '変更あり') : ''); }).join('') : none('このモデルには、揺れる部分がありません。')) + (H.length ? '<h4 class="mdh">体の当たり</h4>' + H.map(function (y) { return row2('mdeC', y.k, v.cs === y.k, y.n, 1, y.s); }).join('') : '');
}
/* 体の当たりの一覧：もとからあるものと、追加したもの */
function hitRows(m, b) {
  if (!b.sway || !b.sway.length) return []; var n = {}, nm = function (i) { var s = b.list[i] ? boneName(m, b.list, i) : ''; n[i] = (n[i] || 0) + 1; return s + (n[i] > 1 ? ' ' + n[i] : ''); };
  return (b.col || []).map(function (y) { var e = m[y.k]; return { k: y.k, b: y.b, cap: y.cap, n: nm(y.b), s: e ? (+e.mcO ? '当たらない' : '変更あり') : '' }; }).concat(newCols(m).map(function (k) { return { k: k, b: +m[k].mcB, nw: 1, n: nm(+m[k].mcB), s: '追加' }; }));
}
function hitForm(m, b) {
  var y = hitRows(m, b).filter(function (q) { return q.k === S.mde.cs; })[0], c = y && other(m, y.k); if (!c) return none('モデルか、左の一覧から当たりを選んでください。'); var pos = numRow('左右', c, 'mcX') + numRow('上下', c, 'mcY') + numRow('前後', c, 'mcZ');
  if (y.nw) return fsec('mdeCA', '体の当たり', null, '<div class="fg"><span>ボーン</span><select class="inp" data-in="mdeCb" data-k="mcB" data-cid="' + h(c.id) + '" aria-label="ボーン">' + tree(b).filter(function (t) { return b.ch[t[0]] == null; }).map(function (t) { return '<option data-noi18n value="' + t[0] + '"' + (t[0] === y.b ? ' selected' : '') + '>' + h(boneName(m, b.list, t[0])) + '</option>'; }).join('') + '</select></div>' + numRow('半径', c, 'mcV') + numRow('長さ', c, 'mcL')) + fsec('mdeCB', '位置', null, pos + note('モデルの高さを 100% とした、ボーンからの位置です。')) + foot([ibt('この当たりを削除', 'mdeRst', y.k, 's')]);
  return fsec('mdeCA', '体の当たり', null, chkRow(c, '髪や服が当たる', 'mcO', 1) + (+c.mcO ? '' : numRow('大きさ', c, 'mcR') + (y.cap ? numRow('長さ', c, 'mcH') : ''))) + (+c.mcO ? '' : fsec('mdeCB', '位置', null, pos + note('モデルの高さを 100% とした、もとの位置からの差です。'))) + (m[y.k] ? foot([ibt('この当たりを元に戻す', 'mdeRst', y.k, 's')]) : '');
}
function roleCh(m, b, i) { return !!b.hum && Object.keys(m).some(function (k) { return /^mh_/.test(k) && m[k] && (m[k].i === i || b.hum[k.slice(3)] === i); }); }
function nameRow(c, k) { return '<div class="fg"><span>名前</span><input class="inp" data-in="mdeName" data-k="' + k + '" data-cid="' + h(c.id) + '" value="' + h(c[k]) + '" aria-label="名前" maxlength="60" data-noi18n></div>'; }
function foot(L) { return '<div class="row" style="justify-content:flex-end;gap:6px;flex-wrap:wrap;padding:8px 12px">' + L.join('') + '</div>'; }
function note(t) { return '<p class="mu" style="margin:0">' + t + '</p>'; }
function form2(m) {
  var v = S.mde, b = bones(m), x = m.glb.vrm, c, r;
  if (v.tab === 'ex') {
    var n = v.xs, X = x && x.ex || []; if (!n || (isMix(n) ? !m['mn_' + n.slice(1)] : X.indexOf(n) < 0)) return X.length ? none('左の一覧から表情を選んでください。') : '';
    if (isMix(n)) { var k = 'mn_' + n.slice(1), w = mixOf(m, n).mnW || {}, W = Object.keys(w), rest = X.filter(function (y) { return W.indexOf(y) < 0; }); c = other(m, k);
      return fsec('mdeXA', '基本', null, nameRow(c, 'mnN')) + fsec('mdeXB', '組み合わせ', null, W.map(function (y) { return '<div class="mdmx">' + numRow(h(exN(m, y)), other(m, k + '|' + encodeURIComponent(y)), 'mnV') + '<button class="b s" aria-label="組み合わせから削除" title="組み合わせから削除"' + A('mdeCut', y) + '>×</button></div>'; }).join('') +
        (rest.length ? '<div class="fg"><span>表情を追加</span><select class="inp" data-in="mdeAdd" aria-label="表情を追加"><option value="">選んでください</option>' + rest.map(function (y) { return '<option value="' + h(y) + '">' + h(exN(m, y)) + '</option>'; }).join('') + '</select></div>' : '')) + foot([ibt('この表情を削除', 'mdeDel', '', 's')]); }
    c = other(m, 'mx_' + exEnc(n)); return fsec('mdeXA', '基本', null, nameRow(c, 'mxN') + numRow('強さ', c, 'mxS')) + foot([btn('この表情から新しい表情を作成', 'mdeNew', n, 's')].concat(m['mx_' + exEnc(n)] ? [btn('この表情を元に戻す', 'mdeRst', 'mx_' + exEnc(n), 's')] : []));
  }
  if (!b) return '';
  if (v.tab === 'bone') {
    var i = v.bs, B = b.list[i]; if (!B) return none('モデルか、左の一覧からボーンを選んでください。'); c = other(m, 'mb_' + i); var R = b.hum ? rolesOf(m, b.hum, b.list.length) : null, role = R && Object.keys(R).filter(function (y) { return R[y] === i; })[0] || '';
    r = nameRow(c, 'mbN') + '<div class="fg"><span>親</span><select class="inp" data-in="mdePar" data-k="mbP" data-cid="' + h(c.id) + '" aria-label="親"' + (B.an ? ' disabled' : '') + '><option value="-1">なし</option>' + tree(b).filter(function (t) { return !under(b.par, t[0], i); }).map(function (t) { return '<option data-noi18n value="' + t[0] + '"' + (t[0] === b.par[i] ? ' selected' : '') + '>' + h(boneName(m, b.list, t[0])) + '</option>'; }).join('') + '</select></div>' + (B.an ? note('モデルのモーションで使われているため、親は変更できません。') : '');
    if (R) r += '<div class="fg"><span>人型の部位</span><select class="inp" data-in="mdeRole" data-k="role" data-i="' + i + '" aria-label="人型の部位"><option value="">なし</option>' + BONES.filter(function (y) { return x && x.v.indexOf('pm') === 0 || y[0] !== 'lowerBody'; }).map(function (y) { return '<option value="' + y[0] + '"' + (y[0] === role ? ' selected' : '') + '>' + y[1] + '</option>'; }).join('') + '</select></div>';
    r = fsec('mdeBA', '基本', null, r) + fsec('mdeBB', '位置', null, numRow('左右', c, 'mbX') + numRow('上下', c, 'mbY') + numRow('前後', c, 'mbZ') + note('モデルの高さを 100% とした、もとの位置からの差です。'));
    if (!R || role) r += fsec('mdeBC', '動かせる範囲', null, chkRow(c, '範囲を決める', 'mbL') + (+c.mbL ? [['曲げ', 'mbA'], ['ひねり', 'mbB'], [/^(left|right)/.test(role) ? '開き' : '傾き', 'mbC']].map(function (y) { return numRow(y[0] + '（最小）', c, y[1] + '0') + numRow(y[0] + '（最大）', c, y[1] + '1'); }).join('') : '') + note('ポーズを付けるときの範囲です。'));
    return r + (m['mb_' + i] || roleCh(m, b, i) ? foot([ibt('このボーンを元に戻す', 'mdeRst', 'mb_' + i, 's')]) : '');
  }
  if (v.cs) return hitForm(m, b); var s = (b.sway || []).filter(function (y) { return y[0] === v.ws; })[0]; if (!s) return b.sway && b.sway.length ? none('モデルか、左の一覧から揺れる部分を選んでください。') : ''; c = other(m, 'ms_' + s[0]);
  return fsec('mdeWA', '揺れ', null, chkRow(c, '揺れる', 'msO', 1) + (+c.msO ? '' : numRow('硬さ', c, 'msK') + numRow('重さ', c, 'msG') + numRow('抵抗', c, 'msD') + numRow('当たりの大きさ', c, 'msR')) + kv('ボーンの数', String(s[1]))) + (m['ms_' + s[0]] ? foot([ibt('この揺れを元に戻す', 'mdeRst', 'ms_' + s[0], 's')]) : '');
}
/* モデルに重ねる骨の線 */
var DOTS = [];
function drawBones(x, L, m, k) {
  var b = bones(m); DOTS = []; if (!b || !VM) return; var P = bonesNow(L, m), v = S.mde, q = VM, M4 = q.m, at = {}, w = v.tab === 'sway', sel = w ? v.ws : v.bs;
  Object.keys(P).forEach(function (i) { if (w && b.ch[i] == null) return; var p = [P[i][0] * q.k, -P[i][1] * q.k, -P[i][2] * q.k], r = function (n) { return M4[n] * p[0] + M4[n + 1] * p[1] + M4[n + 2] * p[2] + M4[n + 3]; }, z = r(8) + q.z; if (z > 1) at[i] = [q.W / 2 + r(0) * q.f / z, q.H / 2 + r(4) * q.f / z]; });
  var on = function (i) { return w ? b.ch[i] === sel : +i === sel; }, line = function (i, pass) { var a = at[i], p = at[b.par[i]]; if (!a || on(i) !== pass) return; if (p) { x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(a[0], a[1]); x.stroke(); } };
  x.save(); x.lineCap = 'round'; [0, 1].forEach(function (s) { x.strokeStyle = s ? '#ff9d2e' : 'rgba(160,210,255,.8)'; x.lineWidth = (s ? 2.5 : 1.25) * k; Object.keys(at).forEach(function (i) { line(i, !!s); }); });
  Object.keys(at).sort(function (a, c) { return on(a) - on(c); }).forEach(function (i) { var s = on(i); x.beginPath(); x.arc(at[i][0], at[i][1], (s ? 4.5 : 2.6) * k, 0, 7); x.fillStyle = s ? '#ff9d2e' : '#fff'; x.fill(); x.lineWidth = k; x.strokeStyle = '#1c2733'; x.stroke(); DOTS.push([at[i][0] / q.W, at[i][1] / q.H, w ? b.ch[i] : +i]); });
  /* 体の当たり：球は円、カプセルは両端の円と、その間の線 */
  if (w) hitsNow(L, m).forEach(function (c) {
    var pr = function (P0) { var p = [P0[0] * q.k, -P0[1] * q.k, -P0[2] * q.k], r = function (n) { return M4[n] * p[0] + M4[n + 1] * p[1] + M4[n + 2] * p[2] + M4[n + 3]; }, z = r(8) + q.z; return z > 1 ? [q.W / 2 + r(0) * q.f / z, q.H / 2 + r(4) * q.f / z, c.r * q.k * q.f / z] : null; }, a = pr(c.a), e = c.c && pr(c.c), s = v.cs === c.k; if (!a || c.c && !e) return;
    x.globalAlpha = c.on ? 1 : 0.35; x.strokeStyle = s ? '#ff9d2e' : 'rgba(120,230,160,.75)'; x.lineWidth = (s ? 2.5 : 1.25) * k; [a, e].forEach(function (y) { if (y) { x.beginPath(); x.arc(y[0], y[1], Math.max(1, y[2]), 0, 7); x.stroke(); } });
    if (e) { var dx = e[0] - a[0], dy = e[1] - a[1], l = Math.hypot(dx, dy) || 1; [1, -1].forEach(function (g) { x.beginPath(); x.moveTo(a[0] - dy / l * a[2] * g, a[1] + dx / l * a[2] * g); x.lineTo(e[0] - dy / l * e[2] * g, e[1] + dx / l * e[2] * g); x.stroke(); }); }
    var mx = e ? (a[0] + e[0]) / 2 : a[0], my = e ? (a[1] + e[1]) / 2 : a[1]; if (s) { x.beginPath(); x.arc(mx, my, 3 * k, 0, 7); x.fillStyle = '#ff9d2e'; x.fill(); } DOTS.push([mx / q.W, my / q.H, c.k]);
  }); x.restore();
}
function nearBone(e, cv) { var r = cv.getBoundingClientRect(), best = -1, d = touchUi() ? 26 : 14; DOTS.forEach(function (p) { var l = Math.hypot(r.left + p[0] * r.width - e.clientX, r.top + p[1] * r.height - e.clientY); if (l <= d) { d = l; best = p[2]; } }); return best; }
function html(m, ps) {
  var g = m.glb, x = g.vrm, p = ps && ps.list[S.mde.sel], e = p && editOf(m, p.i), v = S.mde, ex = exs(m), mt = v.tab === 'mat', tn = TABS.find(function (t) { return t[0] === v.tab; })[1], bl = bones(m), sn = v.tab === 'ex' ? v.xs && exN(m, v.xs) : v.tab === 'bone' ? bl && bl.list[v.bs] && boneName(m, bl.list, v.bs) : v.tab === 'sway' ? bl && (v.cs ? (hitRows(m, bl).filter(function (y) { return y.k === v.cs; })[0] || {}).n : v.ws >= 0 && boneName(m, bl.list, v.ws)) : '';
  return '<div class="mdbar"><span class="mdbx"><b>モデルを編集</b><span class="x" data-noi18n>' + h(m.n) + '</span><span class="mu">もとのファイルは変更されません</span>' + (noMod(m) ? '<span class="t-wn">改変が禁止されているモデルです。利用条件を確認してください</span>' : '') + '<span class="grow"></span>' + (x ? btn('利用条件', 'mdeLic', '', 's') : '') + (x && /^pm/.test(x.v) ? btn('PMX を書き出し', 'mdeOut', '', 's' + (ps && !OUT ? '' : ' dis')) : '') + ibt('すべて元に戻す', 'mdeAll', '', 's' + (editedKeys(m).length ? '' : ' dis')) + '</span>' + btn('完了', 'mdeDone', '', 's pri') + '</div>' +
    '<div class="mdbody' + (v.pane ? ' mdset' : '') + '"><div class="pn l mdl"><div class="mdtabs" role="tablist">' + TABS.map(function (t) { return '<button role="tab" aria-selected="' + (t[0] === v.tab) + '"' + A('mdeTab', t[0]) + '>' + t[1] + '</button>'; }).join('') + '</div><div style="padding:8px"><input class="inp" type="search" placeholder="' + tn + 'を検索" aria-label="' + tn + 'を検索" data-in="mdeQ" value="' + h(v.q) + '" style="width:100%"></div><div class="scroll" data-mdrows>' + (!mt ? rows2(m) : ps ? rowsHtml(m, ps) : '') + '</div>' + (v.tab === 'ex' && x && x.ex && x.ex.length ? '<div style="padding:8px">' + btn('新しい表情を作成', 'mdeNew', '', 's') + '</div>' : v.tab === 'sway' && bl && bl.sway && bl.sway.length ? '<div style="padding:8px">' + btn('体の当たりを追加', 'mdeHit', '', 's') + '</div>' : '') + '<div class="mdft mu">' + (ps ? '材質 ' + ps.list.length : '') + (bl ? '　ボーン ' + bl.list.length : '') + (x && x.ex && x.ex.length ? '　表情 ' + x.ex.length : '') + '　ポリゴン ' + triText(g.tri) + '</div></div>' +
    '<div class="pc mdc"><div class="mdtb"><select class="inp" data-in="mdeView" aria-label="向き">' + (v.v ? '' : '<option value="" selected>自由な向き</option>') + VIEWS.map(function (q) { return '<option value="' + q[0] + '"' + (q[0] === v.v ? ' selected' : '') + '>' + q[1] + '</option>'; }).join('') + '</select>' + btn('全体を表示', 'mdeFit', '', 's') + (mt ? '<button class="b s' + (v.solo ? ' on' : '') + '" aria-pressed="' + v.solo + '"' + A('mdeSolo') + '>選んだ材質だけ表示</button>' : v.tab === 'sway' && bl && bl.sway && bl.sway.length ? btn(PL ? '停止' : '揺れを確認', 'mdePlay', '', 's') : '') + '<span class="grow"></span><span class="mu mdhint">' + (touchUi() ? 'モデルをタップして選択／ドラッグで回転／2 本指で拡大・移動' : 'モデルをクリックして選択／ドラッグで回転／ホイールで拡大') + '</span></div>' +
    '<div class="mdv" data-mdv><canvas data-mdcv tabindex="0" aria-label="モデル"></canvas>' + (ps ? p ? (mt || sn ? '<span class="mdbg">選択中：<span' + (mt ? noT(p, e) : ' data-noi18n') + '>' + h(mt ? e && e.mtN || p.n : sn) + '</span></span>' : '') : '' : '<span class="mdbg">' + (m.missing ? 'ファイルが見つかりません' : '読み込み中…') + '</span>') + '</div>' +
    (ex.length ? '<div class="mdex"><span class="mu">表情の確認</span>' + [''].concat(ex).map(function (n) { return '<button class="mdth' + (v.ex === n ? ' on' : '') + '" aria-pressed="' + (v.ex === n) + '"' + A('mdeEx', n) + '><canvas width="240" height="150" data-mdth="' + h(n) + '"></canvas><span' + (n && (exNameOf(m, n) || exLabel(n) === n) ? ' data-noi18n' : '') + '>' + (n ? h(exN(m, n)) : 'ふつう') + '</span></button>'; }).join('') + '</div>' : '') + '</div>' +
    '<div class="pn r mdr2"><div class="ph">' + (PHONE ? '<button class="b s mdbk" data-a="mdePane">‹ 一覧</button>' : '') + tn + (mt ? p ? '：<span class="x"' + noT(p, e) + '>' + h(e && e.mtN || p.n) + '</span>' : '' : sn ? '：<span class="x" data-noi18n>' + h(sn) + '</span>' : '') + '</div><div class="scroll">' + (ps ? mt ? formHtml(m, ps) : form2(m) : '') + '</div></div></div>';
}

/** draw() の最後に呼ぶ：開いていれば描き直し、閉じていれば片付ける */
export function modelEditDraw() {
  var el = document.getElementById('mded'), m = med(); if (S.mde && !m) S.mde = null; document.body.classList.toggle('mdeon', !!S.mde);
  if (!S.mde) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('main'); el.id = 'mded'; document.getElementById('page').after(el); wire(el); }
  full();
}
function full() {
  var el = document.getElementById('mded'), m = med(); if (!el || !m) return; var L = three(), ps = parts(m);
  if (ps && !ps.list[S.mde.sel]) S.mde.sel = 0; if (ps) ps.list.forEach(function (p) { p.auto = p.n === '材質 ' + (p.i + 1); });
  var f = document.activeElement, d = el.contains(f) && f.dataset, key = d && ('[data-in="' + (d.in || '') + '"][data-k="' + (d.k || '') + '"]'), qk = d && d.in === 'mdeQ', cv = el.querySelector('[data-mdcv]'), fc = f === cv, sc = [].map.call(el.querySelectorAll('.scroll'), function (x) { return x.scrollTop; }), pos = qk && f.selectionStart, ac = d && d.a && [d.a, d.v];
  var th = {}; el.querySelectorAll('[data-mdth]').forEach(function (x) { th[x.dataset.mdth] = x; });
  el.innerHTML = html(m, ps);
  /* 絵は作り直さず、前のものを使う（ちらつかない・ドラッグが途切れない） */
  if (cv) el.querySelector('[data-mdcv]').replaceWith(cv); el.querySelectorAll('[data-mdth]').forEach(function (x) { if (th[x.dataset.mdth]) x.replaceWith(th[x.dataset.mdth]); });
  el.querySelectorAll('.scroll').forEach(function (x, i) { x.scrollTop = sc[i] || 0; });
  var n = fc ? cv : qk ? el.querySelector('[data-in="mdeQ"]') : d && d.in && d.k ? el.querySelector(key) : ac ? [].find.call(el.querySelectorAll('[data-a="' + ac[0] + '"]'), function (x) { return x.dataset.v === ac[1]; }) : null; if (n) { S.rgMark = Date.now(); /* 描き直しただけなので、元に戻すの記録を増やさない */ n.focus({ preventScroll: true }); if (qk) n.setSelectionRange(pos, pos); }
  paint(); thumbs();
}
/* 数値や色を動かしている間は、絵だけを描く。止まったら、一覧と記録も新しくする */
var SOFT = 0, DOWN = false;
function soft() { clearTimeout(SOFT); SOFT = setTimeout(function () { if (!S.mde) return; if (DOWN || document.querySelector('.cpkpop,.spkpop,#mded .hotin')) return soft(); var f = document.activeElement; if (f && f.dataset && f.dataset.in === 'mdeName') return; full(); }, 220); }
AFTER.push(function () { if (S.mde && document.getElementById('mded')) { paint(); soft(); } });

/* ---------- 中央の絵 ---------- */
var RAF = 0;
function paint() { if (RAF) return; RAF = requestAnimationFrame(function () { RAF = 0; render(); }); }
var fov0 = 2 * Math.atan(BASE_H / 2 / camDist(16 / 9)) * 180 / Math.PI;
/* モデルを、いまの向き・拡大で描く。o：{ ids 番号の絵にするときの選んだ材質, solo, ex 表情, ry, rx, z, px, py } */
function shot(L, m, W, H, o) {
  var c = { id: 'mde', type: 'media', md: 'glb', m: m.id, mdS: 900, mdA: -1, vrB: 'off', vrW: 0, start: 0, in: 0, out: 9e5 }; if (o.ex) c[exKey(o.ex)] = 100; if (o.raw) { c.vrP = 't'; c.vrS = 'off'; } if (o.play) c.kf = { ry: [0, 40, -40, 25, 0, 0].map(function (v, i) { return { t: [0, 0.35, 0.95, 1.4, 1.7, PLAY][i], v: v, e: 'io' }; }) };
  var cam = { pos: [0, 0, -camDist(16 / 9)], at: [0, 0, 0], roll: 0, fov: 2 * Math.atan(Math.tan(fov0 / 2 * Math.PI / 180) / o.z) * 180 / Math.PI };
  var its = modelItems(L, c, o.t || 0, W, H, { c: c, t: o.t || 0, cam: cam, lit: null, key: 'mde', exact: 1, ids: o.ids, solo: o.solo, redraw: function () { if (S.mde) { if (DOWN) paint(); else full(); } }, fail: function (x, e) { toast(String(e && e.message || e)); } }); if (!its.length) return null;
  var R = mul(layerMat({ x: 0, y: 0, scale: 100, rot: 0, rx: o.rx, ry: 0 }, 0, W / H), layerMat({ x: 0, y: 0, scale: 100, rot: 0, rx: 0, ry: o.ry }, 0, W / H)); R = R.slice(); R[3] += o.px; R[7] += o.py;
  its.forEach(function (it) { it.mat = mul(R, it.mat); }); if (o.keep) VM = { m: its[0].mat, f: H / 2 / Math.tan(cam.fov / 2 * Math.PI / 180), z: camDist(16 / 9), W: W, H: H, k: 900 / Math.max(m.glb.x, m.glb.y, m.glb.z) }; return render3(L, its, cam, W, H, null);
}
function render() {
  var m = med(), L = three(), v = S.mde, cv = document.querySelector('#mded [data-mdcv]'); if (!m || !L || !cv) return; var b = cv.parentElement.getBoundingClientRect(), k = Math.min(window.devicePixelRatio || 1, 2, 1600 / Math.max(b.width, b.height, 1)), W = Math.max(2, Math.round(b.width * k)), H = Math.max(2, Math.round(b.height * k));
  var o = { rx: v.rx, ry: v.ry, z: v.z, px: v.px, py: v.py, ex: v.tab === 'ex' && v.xs ? v.xs : v.ex, solo: v.tab === 'mat' && v.solo ? v.sel : null, raw: v.tab === 'bone', keep: 1, play: !!PL, t: PL ? Math.min(PLAY, (performance.now() - PL) / 1000) : 0 }, ready = !!parts(m), im = shot(L, m, W, H, o); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  var x = cv.getContext('2d'); x.clearRect(0, 0, W, H); if (!im) return; x.drawImage(im, 0, 0); if (!ready) { setTimeout(full, 0); return; }
  if (v.tab !== 'mat') { if (v.tab !== 'ex' && !PL) drawBones(x, L, m, k); if (PL) { if (performance.now() - PL > PLAY * 1000) { stop(); full(); } else paint(); } return; }
  /* 番号の絵：選ぶため・選んだ所の縁取り */
  var im2 = shot(L, m, W, H, Object.assign({ ids: v.sel }, o)); if (!im2) return; var t = document.createElement('canvas'); t.width = W; t.height = H; var y = t.getContext('2d', { willReadFrequently: true }); y.drawImage(im2, 0, 0); var D = y.getImageData(0, 0, W, H); U = { d: D.data, w: W, h: H };
  if (v.solo) return; var w = Math.max(1, Math.round(k * 1.6)), E = edge(D.data, W, H, w), q = new ImageData(E, W, H); y.putImageData(q, 0, 0); x.drawImage(t, 0, 0);
}
/* 選んだ材質（B が濃い所）の内側の縁を、青で描く */
function edge(d, W, H, w) {
  var n = W * H, a = new Uint8Array(n), r = new Uint8ClampedArray(n * 4), i, x, y; for (i = 0; i < n; i++) a[i] = d[i * 4 + 2] > 127 ? 1 : 0;
  for (y = 0; y < H; y++) for (x = 0; x < W; x++) { i = y * W + x; if (!a[i]) continue; var out = 0; for (var j = 1; j <= w && !out; j++) out = x < j || x >= W - j || y < j || y >= H - j || !a[i - j] || !a[i + j] || !a[i - j * W] || !a[i + j * W]; if (out) { i *= 4; r[i] = 30; r[i + 1] = 110; r[i + 2] = 255; r[i + 3] = 255; } }
  return r;
}
function hit(e, cv) {
  if (!U) return -1; var b = cv.getBoundingClientRect(), x = Math.round((e.clientX - b.left) / b.width * U.w), y = Math.round((e.clientY - b.top) / b.height * U.h), n = {}, best = -1;
  for (var j = -2; j <= 2; j++) for (var i = -2; i <= 2; i++) { var u = x + i, w = y + j; if (u < 0 || w < 0 || u >= U.w || w >= U.h) continue; var p = (w * U.w + u) * 4; if (U.d[p + 3] < 255) continue; var id = U.d[p] + (U.d[p + 1] << 8) - 1; n[id] = (n[id] || 0) + (i || j ? 1 : 3); if (best < 0 || n[id] > n[best]) best = id; }
  return best;
}
/* ---------- 表情の確認 ---------- */
var TH = { key: '', t: 0 };
function thumbs() {
  var m = med(), L = three(), el = document.getElementById('mded'); if (!m || !L || !el || !parts(m)) return; var key = m.id + JSON.stringify(editedKeys(m).map(function (k) { return [k, m[k]]; })) + P.media.length; if (TH.key === key) return; TH.key = key; clearTimeout(TH.t);
  var L0 = [].slice.call(el.querySelectorAll('[data-mdth]')), g = m.glb, s = 900 / Math.max(g.x, g.y, g.z), hh = g.y * s, z = BASE_H / (hh * 0.24), py = hh / 2 - hh * 0.105;
  (function step() { var c = L0.shift(); if (!c || !S.mde || !med() || TH.key !== key) return; var im = shot(L, med(), 240, 150, { rx: 0, ry: RY0 - 12, z: z, px: 0, py: py, ex: c.dataset.mdth, solo: null }); if (im) { var x = c.getContext('2d'); x.clearRect(0, 0, 240, 150); x.drawImage(im, 0, 0); } TH.t = setTimeout(step, 0); })();
}

/* ---------- 操作 ---------- */
function setSel(i) { if (S.mde.sel === i) return; S.mde.sel = i; full(); var r = document.querySelector('#mded .mdr.selr'); if (r) r.scrollIntoView({ block: 'nearest' }); }
/** ホイール・2 本指：f 倍に拡大し、dx・dy（画面の px）だけ動かす */
export function mdePinch(f, cx, cy, dx, dy) {
  var cv = document.querySelector('#mded [data-mdcv]'), v = S.mde; if (!cv || !v) return; var z = Math.max(0.4, Math.min(20, v.z * f)), b = cv.getBoundingClientRect(), k = BASE_H / b.height, u = (cx - b.left - b.width / 2) * k, w = (cy - b.top - b.height / 2) * k;
  v.px += u / z - u / v.z + dx * k / z; v.py += w / z - w / v.z + dy * k / z; v.z = z; paint();
}
function wire(el) {
  addEventListener('pointerup', function () { DOWN = false; }, true); el.addEventListener('pointerdown', function (e) {
    DOWN = true; var cv = e.target.closest('[data-mdcv]'); if (!cv || e.button > 2) return; e.preventDefault(); cv.focus(); var x0 = e.clientX, y0 = e.clientY, v = S.mde, a = [v.ry, v.rx, v.px, v.py], mv = false, pan = e.button > 0 || e.shiftKey, id = e.pointerId; try { cv.setPointerCapture(id); } catch (x) {}
    var dead = false, go = function (ev) { if (ev.pointerId !== id || !S.mde) return; if (TOUCH.n >= 2) dead = mv = true; if (dead) return; /* 2 本指にしたあとは、回さない */ var dx = ev.clientX - x0, dy = ev.clientY - y0; if (!mv && Math.hypot(dx, dy) < 4) return; mv = true;
      if (pan) { var k = BASE_H / v.z / cv.clientHeight; v.px = a[2] + dx * k; v.py = a[3] + dy * k; } else { v.ry = a[0] - dx * 0.5; v.rx = Math.max(-89, Math.min(89, a[1] - dy * 0.4)); if (v.v) { v.v = ''; } } paint(); };
    var up = function (ev) { if (ev.pointerId !== id) return; DOWN = false; cv.removeEventListener('pointermove', go); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); if (!S.mde) return; if (!mv && ev.type === 'pointerup' && !pan) { if (S.mde.tab === 'mat') { var i = hit(ev, cv); if (i >= 0) setSel(i); } else { var j = nearBone(ev, cv); if (typeof j === 'string') pickRow('cs', j); else if (j >= 0) { if (S.mde.tab === 'sway') pickW(j); else pickRow('bs', j); } } } else full(); };
    cv.addEventListener('pointermove', go); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  });
  el.addEventListener('contextmenu', function (e) { if (e.target.closest('[data-mdcv]')) e.preventDefault(); });
  el.addEventListener('wheel', function (e) { if (!e.target.closest('[data-mdcv]')) return; e.preventDefault(); mdePinch(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY, 0, 0); }, { passive: false });
  el.addEventListener('input', function (e) { if (e.target.dataset.in !== 'mdeQ') return; S.mde.q = e.target.value; var m = med(), ps = parts(m); if (ps) el.querySelector('[data-mdrows]').innerHTML = S.mde.tab === 'mat' ? rowsHtml(m, ps) : rows2(m); });
  el.addEventListener('change', function (e) {
    var d = e.target.dataset, c = d.cid && MATHOST.get(d.cid);
    if (d.in === 'mdeView') { var q = VIEWS.find(function (x) { return x[0] === e.target.value; }); if (q) { S.mde.v = q[0]; S.mde.ry = q[2]; S.mde.rx = q[3]; full(); } }
    else if (d.in === 'mdeName' && c) { var nk = d.k || 'mtN'; if (e.target.value.trim() !== c[nk]) { mark(); c[nk] = e.target.value.trim(); changed(); } }
    else if (d.in === 'mdeCb' && c) { mark(); c.mcB = +e.target.value; changed(); }
    else if (d.in === 'mdePar' && c) { mark(); c.mbP = +e.target.value; changed(); }
    else if (d.in === 'mdeRole') setRole(+d.i, e.target.value);
    else if (d.in === 'mdeAdd' && e.target.value) { var ah = other(med(), 'mn_' + S.mde.xs.slice(1) + '|' + encodeURIComponent(e.target.value)); mark(); ah.mnV = 50; changed(); }
    else if (d.in === 'mdeChk' && c) { mark(); c[d.k] = (d.inv != null ? !e.target.checked : e.target.checked) ? 1 : 0; changed(); }
  });
  if (window.ResizeObserver) new ResizeObserver(function () { if (S.mde) paint(); }).observe(el);
}
/* 表情・ボーン・揺れ */
function pickRow(k, v) { if (S.mde[k] === v) return; S.mde[k] = v; full(); var r = document.querySelector('#mded .mdr.selr'); if (r) r.scrollIntoView({ block: 'nearest' }); }
function pickW(j) { if (S.mde.cs) { S.mde.cs = ''; S.mde.ws = -1; } pickRow('ws', j); }
function setRole(i, role) {
  var L = three(), m = med(), b = L && m && modelBones(L, m); if (!b || !b.hum) return; var R = rolesOf(m, b.hum, b.list.length), n = Object.assign({}, R), par = function (r) { return parentIn(function () { return true; }, r) || null; };
  Object.keys(n).forEach(function (r) { if (n[r] === i) delete n[r]; }); if (role) n[role] = i;
  var was = roleErr(R, b.par, par).map(String), er = roleErr(n, b.par, par).filter(function (x) { return was.indexOf(String(x)) < 0; });
  if (er.length) { var x = er[0], a = boneLabel(x[1]); toast(x[0] === 'none' ? '「' + a + '」に対応するボーンがなくなるため、変更できません' : '「' + a + '」のボーンは、「' + boneLabel(x[2]) + '」のボーンより先にある必要があります'); full(); return; }
  mark(); pin(m, b); Object.keys(Object.assign({}, b.hum, n)).forEach(function (r) { var o = b.hum[r]; if (n[r] === o) delete m['mh_' + r]; else m['mh_' + r] = { i: n[r] == null ? -1 : n[r] }; }); changed();
}
/* 編集した結果を、新しい PMX にする。画像と説明の文書もいっしょに ZIP に入れる（もとのファイルは変えない） */
var OUT = false;
function picOf(id) {
  var q = M(id), x = q && (q.f || q.n || '').match(/\.(png|jpe?g|bmp)$/i), n = q && String(q.n || 'image').replace(/\.[a-z0-9]+$/i, '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40); if (!q || !q.url) return Promise.reject(new Error('差し替えた画像が見つかりません'));
  if (x) return fetch(q.url).then(function (r) { return r.arrayBuffer(); }).then(function (b) { return { n: n + '.' + x[1].toLowerCase(), b: new Uint8Array(b) }; });
  return new Promise(function (ok, no) { var i = new Image(); i.crossOrigin = 'anonymous'; i.onload = function () { var v = document.createElement('canvas'); v.width = i.naturalWidth; v.height = i.naturalHeight; v.getContext('2d').drawImage(i, 0, 0); v.toBlob(function (b) { b ? b.arrayBuffer().then(function (a) { ok({ n: n + '.png', b: new Uint8Array(a) }); }) : no(new Error('差し替えた画像を読めませんでした')); }, 'image/png'); }; i.onerror = function () { no(new Error('差し替えた画像を読めませんでした')); }; i.src = q.url; });
}
function outPmx() {
  var m = med(), L = three(), b = m && L && modelBones(L, m); if (!b || OUT) return; if (!m.url) return toast('ファイルが見つかりません'); OUT = true; full(); toast('PMX を書き出しています…');
  var ids = {}, pics = {}, seq = Promise.resolve(); editedKeys(m).forEach(function (k) { var i = m[k].mtI; if (i && i !== '-') ids[i] = 1; }); Object.keys(ids).forEach(function (i) { seq = seq.then(function () { return picOf(i); }).then(function (q) { pics[i] = q; }); });
  return seq.then(function () { return fetch(m.url); }).then(function (r) { return r.arrayBuffer(); }).then(function (f) { return editedPmx(L, f, m, b.ch || {}, pics); })
    .then(function (r) { var z = new Blob(packZip(r.list), { type: 'application/zip' }), n = r.name + '.zip', u = URL.createObjectURL(z); saveJob({ n: n, blob: z, url: u }); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); })
    .catch(function (e) { toast('PMX を書き出せませんでした：' + (e && e.message || e)); }).then(function () { OUT = false; if (S.mde) full(); });
}
/* スマホ：一覧で選んだら、設定に切り替える（「‹ 一覧」で戻る） */
function pane() { if (PHONE && !S.mde.pane) { S.mde.pane = 1; full(); } }
export var MDE_ACT = {
  mdeOut: function () {
    var m = med(), no = notInPmx(m), t = ['もとの画像や説明の文書といっしょに、ZIP に保存します。もとのファイルは変わりません。', Object.keys(m).some(function (k) { return /^mb_/.test(k) && m[k] && m[k].mbN || /^mh_/.test(k) && m[k]; }) ? '人型の部位に割り当てたボーンは、MMD の標準の名前になります。' : ''].concat(no.map(function (n) { return '「' + n + '」は PMX に入れられないため、含まれません。'; }), noMod(m) ? '改変が禁止されているモデルです。' : '', '配布や利用の前に、モデルの利用条件を確認してください。').filter(Boolean);
    ask('編集したモデルを PMX で書き出し', t.join(''), '書き出し', outPmx); var q = document.querySelector('#dlg p'); if (q) q.innerHTML = t.map(function (x) { return '<span>' + h(x) + '</span>'; }).join(''); /* 文ごとに分けて、英語にも訳せるようにする */
  },
  mdePane: function () { S.mde.pane = 0; full(); }, mdeTab: function (v) { if (S.mde.tab === v) return; stop(); S.mde.pane = 0; S.mde.tab = v; S.mde.q = ''; full(); }, mdeX: function (v) { pane(); pickRow('xs', v); }, mdeB: function (v) { pane(); pickRow('bs', +v); }, mdeW: function (v) { pane(); pickW(+v); }, mdeC: function (v) { pane(); pickRow('cs', v); },
  mdeHit: function () { var m = med(), L = three(), b = L && modelBones(L, m), n = 1; if (!b) return; while (m['mc_n' + n]) n++; var a = S.mde.cs && hitRows(m, b).filter(function (y) { return y.k === S.mde.cs; })[0], i = a ? a.b : b.hum && b.hum.head != null ? b.hum.head : tree(b)[0][0]; mark(); m['mc_n' + n] = { mcB: i, mcV: 4 }; S.mde.cs = 'mc_n' + n; changed(); },
  mdeNew: function (v) { var m = med(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5), w = {}; if (v) w[v] = 100; mark(); m['mn_' + id] = { mnN: '新しい表情 ' + (mixes(m).length + 1), mnW: w }; S.mde.xs = '*' + id; changed(); },
  mdeCut: function (v) { var m = med(), k = 'mn_' + S.mde.xs.slice(1), w = Object.assign({}, (m[k] || {}).mnW); mark(); delete w[v]; m[k] = Object.assign({}, m[k], { mnW: w }); changed(); },
  mdeDel: function () { var m = med(), n = S.mde.xs; if (!isMix(n)) return; mark(); delete m['mn_' + n.slice(1)]; S.mde.xs = ''; if (S.mde.ex === n) S.mde.ex = ''; changed(); },
  mdeRst: function (k) { var m = med(), i = +k.slice(3); mark(); delete m[k]; if (/^mc_n/.test(k)) S.mde.cs = ''; if (/^mb_/.test(k)) Object.keys(m).forEach(function (x) { var L = three(), b = L && modelBones(L, m); if (/^mh_/.test(x) && b && b.hum && (m[x].i === i || b.hum[x.slice(3)] === i)) delete m[x]; }); changed(); },
  mdePlay: function () { if (PL) stop(); else PL = performance.now(); full(); },
  mdeOpen: openModelEdit, mdeDone: closeModelEdit, mdeSel: function (v) { pane(); setSel(+v); },
  mdeEye: function (v) { var c = MATHOST.get('mt:' + S.mde.m + ':' + v); if (!c) return; mark(); c.mtH = +c.mtH ? 0 : 1; changed(); },
  mdeFit: function () { S.mde.z = 1; S.mde.px = S.mde.py = 0; paint(); }, mdeSolo: function () { S.mde.solo = !S.mde.solo; full(); }, mdeEx: function (v) { S.mde.ex = v; full(); },
  mdeLic: function () { infoDlg('利用条件', licRows(med().glb.vrm)); },
  mdeReset: function (v) { var m = med(); if (!editOf(m, +v)) return; mark(); delete m['mt' + v]; changed(); },
  mdeAll: function () { var m = med(), n = editedKeys(m).length; if (!n) return; ask('すべて元に戻す', '『' + m.n + '』の変更 ' + n + ' 件を元に戻します。', '元に戻す', function () { mark(); editedKeys(m).forEach(function (k) { delete m[k]; }); changed(); }); },
};
