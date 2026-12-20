// @ts-nocheck
/* フォントの好み（F4）：お気に入り・選ぶ欄から隠す・新しいテロップのフォント。この PC（ブラウザ）の localStorage だけに保存する */
import { ADD_PREFIX, SYS_PREFIX, TITLE_FONTS, fontById, getAddedFonts, systemFonts, titleFont } from './titleStyles';

var KEY = 'matsuko.fontPrefs';
var FP = load();
function load() {
  try { var v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && typeof v === 'object') return { fav: Array.isArray(v.fav) ? v.fav : [], hide: Array.isArray(v.hide) ? v.hide : [], def: typeof v.def === 'string' ? v.def : '' }; } catch (e) {}
  return { fav: [], hide: [], def: '' };
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(FP)); } catch (e) {} }
export function isFav(id) { return FP.fav.indexOf(id) >= 0; }
export function isHidden(id) { return FP.hide.indexOf(id) >= 0; }
export function toggleFav(id) { var i = FP.fav.indexOf(id); if (i >= 0) FP.fav.splice(i, 1); else FP.fav.push(id); save(); }
export function toggleHide(id) { var i = FP.hide.indexOf(id); if (i >= 0) FP.hide.splice(i, 1); else FP.hide.push(id); save(); }
export function defFont() { return FP.def; }
export function setDefFont(id) { FP.def = id || ''; save(); }
/** すべてのフォント：{ id, name, css（見本の font の値）, group：'app'|'sys' } */
export function allFonts() {
  return TITLE_FONTS.map(function (f) { return { id: f.id, name: f.name, css: titleFont(f.id, f.weight, 22), group: 'app', cat: f.cat || 'ゴシック' }; })
    .concat(getAddedFonts().map(function (f) { var id = ADD_PREFIX + f.id; return { id: id, name: f.name, css: titleFont(id, f.weight, 22), group: 'add' }; }), systemFonts().map(function (f) { var id = SYS_PREFIX + f.family; return { id: id, name: f.name, css: titleFont(id, 400, 22), group: 'sys' }; }));
}
export function fontName(id) { return fontById(id).name; }
