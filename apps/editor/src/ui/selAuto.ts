// @ts-nocheck
/* ================================================================
   選択範囲の自動選択（段階 3）：slS 'auto'
   - slA 'color'：色の範囲。slC の色に近い所（許容量 slT）。書き出しの colorkey と同じ式
     （差 = √((Δr²＋Δg²＋Δb²)／(3×255²))、差 < 許容量 なら範囲の中、そこから 0.05 の幅でなめらかに外へ）
   - slA 'person'：人物の切り抜きのマスク（c.sg）。slA 'face'：顔を隠すのマスク（c.fc）。どちらもクリップに 1 つで、エフェクトと共用
   - そのあと、広げる・狭める（slE）→ 境界のぼかし（slF）→ 反転（slInv）。書き出しの export.rs の sel_auto と同じ順
   - 重くならないよう、マスクは横 480px までの小さな絵で作り、最後に大きくする
   ================================================================ */
import { dv } from './deco';
import { segMask } from './segment';
import { E } from './engine';
import { mediaAt } from '../core/speed';
import { S } from './state';

var BLEND = 0.05;
var T1, T2;
function cvs(o, w, h) { if (!o) o = document.createElement('canvas'); if (o.width !== w || o.height !== h) { o.width = w; o.height = h; } return o; }

/** 素材のその時刻（マスクのフレームを選ぶのに使う。描いている映像のフレームの時刻に合わせる） */
function localTime(c) {
  var ve = E.els[c.id];
  return ve && ve.readyState >= 2 && ve.currentTime != null ? ve.currentTime : mediaAt(c, c.in + (S.t.edit - c.start));
}

export function hexRgb(s) { var m = /^#?([0-9a-f]{6})$/i.exec(String(s || '')); var x = m ? parseInt(m[1], 16) : 0x3c8c3c; return [(x >> 16) & 255, (x >> 8) & 255, x & 255]; }

/** 自動選択の範囲（白で、透明度が範囲らしさ）。大きさ w×h。まだマスクがなければ null
 *  q：選択範囲の値、c：クリップ、base：掛ける前の絵（m の余白付き）、k：1080p に対する倍率 */
export function selAutoMask(q, c, base, m, w, h, k) {
  var a = dv(q, 'slA') || 'color', mw = Math.max(1, Math.min(w, 480)), mh = Math.max(1, Math.round(h * mw / w)), r = mw / w;
  T1 = cvs(T1, mw, mh); var x = T1.getContext('2d', { willReadFrequently: true }); x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none'; x.globalCompositeOperation = 'copy';
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'medium';
  if (a === 'color') {
    x.drawImage(base, m, m, w, h, 0, 0, mw, mh);
    var im = x.getImageData(0, 0, mw, mh), d = im.data, rgb = hexRgb(dv(q, 'slC')), sim = Math.max(0.001, (+dv(q, 'slT') || 0) / 100), s3 = 1 / (255 * 255 * 3);
    for (var p = 0; p < d.length; p += 4) {
      var dr = d[p] - rgb[0], dg = d[p + 1] - rgb[1], db = d[p + 2] - rgb[2], diff = Math.sqrt((dr * dr + dg * dg + db * db) * s3);
      var v = diff < sim ? 1 : Math.max(0, 1 - (diff - sim) / BLEND);
      /* 元の絵の透明な所は範囲にしない */
      d[p] = d[p + 1] = d[p + 2] = 255; d[p + 3] = Math.round(v * d[p + 3]);
    }
    x.putImageData(im, 0, 0);
  } else {
    var sg = a === 'face' ? c.fc : c.sg, mk = sg ? segMask(sg, localTime(c), false) : null;
    if (!mk) return null;
    x.drawImage(mk, 0, 0, mw, mh);
  }
  /* 広げる・狭める：ぼかしてから、透明度を濃く（広げる）・薄く（狭める）する */
  var e = (+dv(q, 'slE') || 0) * k * r;
  if (Math.abs(e) >= 0.3) {
    T2 = cvs(T2, mw, mh); var y = T2.getContext('2d', { willReadFrequently: true }); y.globalCompositeOperation = 'copy'; y.filter = 'blur(' + (Math.abs(e) / 2).toFixed(2) + 'px)'; y.drawImage(T1, 0, 0); y.filter = 'none';
    var im2 = y.getImageData(0, 0, mw, mh), d2 = im2.data, grow = e > 0;
    for (var i = 3; i < d2.length; i += 4) d2[i] = grow ? Math.min(255, d2[i] * 2) : Math.max(0, d2[i] * 2 - 255);
    x.putImageData(im2, 0, 0);
  }
  /* 境界のぼかし・反転をして、元の大きさにする */
  var out = document.createElement('canvas'); out.width = w; out.height = h; var o = out.getContext('2d'), f = Math.max(0, (+dv(q, 'slF') || 0) * k / 3);
  o.imageSmoothingEnabled = true; o.imageSmoothingQuality = 'high';
  if (f >= 0.3) o.filter = 'blur(' + f.toFixed(2) + 'px)';
  o.drawImage(T1, 0, 0, w, h); o.filter = 'none';
  if (+dv(q, 'slInv')) { o.globalCompositeOperation = 'xor'; o.fillStyle = '#fff'; o.fillRect(0, 0, w, h); o.globalCompositeOperation = 'source-over'; }
  return out;
}
