// @ts-nocheck
/* DVD のメニュー（デスクトップ版）：出力ページの「メニュー」の設定と、メニューの絵。並べ方は core/dvdMenu.ts、ディスクに入れるのは Rust 側（dvd/menu.rs）。
   本編の 1 コマを入れる所は透明にしておき、書き出した映像から切り出して入れてもらう */
import { S } from './state';
import { btn, h } from './util';
import { ACT } from './actions';
import { draw } from './render';
import { dlg } from './mediaLink';
import { dvdRect, menuPages, menuSize } from '../core/dvdMenu';
import { t as tr } from './i18n';

var WD = { play: '本編を再生', chapters: 'チャプター', prev: '前へ', next: '次へ', top: 'メニュー' };
export var DM_BG = ['黒', '本編の 1 コマ'];
function conf() { var x = S.x, m = x.dmenu || {}; return { on: !!m.on, title: m.title != null ? m.title : x.disc != null ? x.disc : x.file || '', bg: m.bg === DM_BG[1] ? 1 : 0, at: m.at || 0 }; }
export function dvdMenuOn() { return conf().on; }
export function dvdMenuRow() { return '<span class="row" style="gap:10px"><label class="ck"><input type="checkbox" data-in="xdmenu"' + (conf().on ? ' checked' : '') + '> 付ける</label><span class="grow"></span>' + (conf().on ? btn('編集…', 'dmEdit', '', 's') : '') + '</span>'; }
function fit(g, t, w) { t = String(t); if (g.measureText(t).width <= w) return t; var a = Array.from(t); while (a.length && g.measureText(a.join('') + '…').width > w) a.pop(); return a.join('') + '…'; }
/* 題名は 2 行まで */
function lines(g, t, w) { var a = Array.from(String(t)), o = '', i = 0; while (i < a.length && g.measureText(o + a[i]).width <= w) o += a[i++]; return i < a.length ? [o, fit(g, a.slice(i).join(''), w)] : [o]; }
function paint(p, wide, bg, pv) {
  var z = menuSize(wide), c = document.createElement('canvas'); c.width = z[0]; c.height = z[1]; var g = c.getContext('2d'), F = '"Noto Sans JP","Hiragino Sans","Yu Gothic UI",sans-serif';
  if (bg) { if (pv) { g.fillStyle = '#4a4a4a'; g.fillRect(0, 0, z[0], z[1]); } g.fillStyle = 'rgba(0,0,0,' + (p.main ? 0.45 : 0.7) + ')'; } else g.fillStyle = '#000'; g.fillRect(0, 0, z[0], z[1]);
  g.textBaseline = 'middle'; g.fillStyle = '#fff'; var mx = wide ? 112 : 84;
  if (p.main) { g.font = '600 64px ' + F; var L = lines(g, p.title, z[0] - mx * 2); L.forEach(function (t, i) { g.fillText(t, mx, 250 + (i - (L.length - 1) / 2) * 84); }); }
  else { g.font = '600 32px ' + F; g.fillText(fit(g, p.title, z[0] - mx * 2), p.items[0].box.x, 92); }
  p.items.forEach(function (it) {
    var b = it.box; g.fillStyle = 'rgba(56,56,56,' + (bg ? 0.85 : 1) + ')'; g.fillRect(b.x, b.y, b.w, b.h); g.fillStyle = '#fff'; g.font = (it.pic ? '24px ' : '500 28px ') + F;
    if (it.pic) { var q = it.pic.box; if (pv) { g.fillStyle = '#6a6a6a'; g.fillRect(q.x, q.y, q.w, q.h); g.fillStyle = '#fff'; } else g.clearRect(q.x, q.y, q.w, q.h); g.fillText(fit(g, it.label, b.w - 24), b.x + 12, q.y + q.h + (b.y + b.h - q.y - q.h) / 2); }
    else { g.textAlign = 'center'; g.fillText(fit(g, it.label, b.w - 24), b.x + b.w / 2, b.y + b.h / 2); g.textAlign = 'left'; }
  });
  return c;
}
/** 書き出しに渡すページの一覧（メニューなしなら空）。chaps：チャプター、len：本編の長さ */
export function dvdMenuReq(chaps, len, wide, pal) {
  var f = conf(); if (!f.on) return [];
  var w = {}; for (var k in WD) w[k] = tr(WD[k]);
  return menuPages(f.title, chaps, wide, w).map(function (p) {
    var pics = p.items.filter(function (i) { return i.pic; }).map(function (i) { return [Math.min(i.pic.t + 0.2, Math.max(0, len - 0.2))].concat(dvdRect(i.pic.box, wide, pal)); });
    if (f.bg) pics.unshift([Math.max(0, Math.min(f.at, len - 0.2)), 0, 0, 720, pal ? 576 : 480]);
    /* 背景が本編の 1 コマのとき、チャプターの絵の所は不透明に重ねてもらうので、透明のままでよい */
    return { png: paint(p, wide, f.bg, false).toDataURL('image/png').split(',')[1], pics: pics, buttons: p.items.map(function (i) { var b = { at: dvdRect(i.box, wide, pal) }; if (i.play != null) b.play = i.play; else b.page = i.page; return b; }) };
  });
}
var SRC = null;
/** 編集の画面に使う、今のチャプターなどを返す関数を受け取る（pages/export.ts） */
export function dvdMenuSource(fn) { SRC = fn; }
function show() {
  var d = document.getElementById('dlg'), e = d.querySelector('.dmpv'), s = SRC && SRC(); if (!e || !s) return; var f = conf(); e.innerHTML = '';
  menuPages(f.title, s.chaps, s.wide, WD).forEach(function (p, i) { var c = paint(p, s.wide, f.bg, true); c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'メニューの ' + (i + 1) + ' ページ目'); e.append(c); });
}
export function init() {
  ACT.dmEdit = function () {
    var f = conf(), s = SRC && SRC(); if (!s) return; if (!f.at) set('at', Math.round(Math.min(s.len * 0.1, 30) * 10) / 10);
    dlg('DVD のメニュー', '<div class="dmf"><label><span>題名</span><input class="inp" id="dmT" maxlength="60" value="' + h(f.title) + '"></label><label><span>背景</span><select class="inp" id="dmB">' + DM_BG.map(function (b, i) { return '<option value="' + i + '"' + (f.bg === i ? ' selected' : '') + '>' + b + '</option>'; }).join('') + '</select></label>' +
      '<label id="dmAw"' + (f.bg ? '' : ' hidden') + '><span>時刻（秒）</span><input class="inp" id="dmA" type="number" min="0" step="0.1" max="' + Math.floor(s.len) + '" value="' + conf().at + '"></label></div><div class="dmpv"></div><p class="mu" style="margin:10px 0 16px">灰色の部分には、書き出した映像の 1 コマが入ります。</p>', btn('閉じる', 'dlgNo', '', 'pri'), 760);
    var q = function (x) { return document.getElementById(x); }; show();
    q('dmT').oninput = function (e) { set('title', e.target.value); show(); };
    q('dmB').onchange = function (e) { set('bg', DM_BG[+e.target.value]); q('dmAw').hidden = e.target.value !== '1'; show(); };
    q('dmA').oninput = function (e) { set('at', Math.max(0, +e.target.value || 0)); };
  };
}
function set(k, v) { (S.x.dmenu = S.x.dmenu || {})[k] = v; }
export function dvdMenuSet(on) { set('on', on); draw(); }
