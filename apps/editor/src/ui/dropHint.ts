// @ts-nocheck
import { dropPv } from './teamMedia';
/** ファイルをドラッグしている間の表示。チームの素材を開いているときは、追加する先を示す */
export function dropShow() {
  var o = document.getElementById('drop'), d = o.querySelector('.dz'); if (!o.hidden) return;
  if (d) d.textContent = dropPv() ? 'ここにドロップしてチームの素材に追加' : 'ここにドロップして素材を読み込む';
  o.hidden = false;
}
