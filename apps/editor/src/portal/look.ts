/* Yahibo Studio（ホーム）の見た目を、Matsuko Editor の環境設定（テーマ・カラーモード・アクセントカラー）に合わせる。
   Matsuko Editor と同じ保存先（localStorage の mtheme・maccent・mskin）を読み、ほかのウィンドウで変えたときもすぐに合わせる。 */
import '../ui/skin98.css';
import '../ui/skinSpectrum.css';
import './skinVars.css';
import './skins.css';
import './skinFlat.css';

import { applyLook } from '../ui/lookCore';
export { applyLook, watchLook } from '../ui/lookCore';

/* 画面を描き直す前後に呼ぶ。描き直すたびには動かさず、ページが変わったとき・窓を開いたときだけ動かす */
let lastPage = '', navTop: number | null = null, openOv = '';
export function beforeRender(app: HTMLElement): void {
  const on = app.querySelector('.nav .ni.on') as HTMLElement | null;
  navTop = on ? on.offsetTop : null;
}
export function afterRender(app: HTMLElement, page: string): void {
  if (page !== lastPage) {
    const first = lastPage === '';
    lastPage = page;
    app.querySelector('.cont')?.classList.add('enter');
    const on = app.querySelector('.nav .ni.on') as HTMLElement | null;
    if (!first && on && navTop !== null && navTop !== on.offsetTop) {
      /* 文字は動かさず、選んだ色の帯だけを前の位置から滑らせる（文字が重ならないように） */
      const nav = on.parentElement as HTMLElement;
      const ind = document.createElement('div');
      ind.className = 'ni-ind';
      ind.style.cssText = 'top:' + on.offsetTop + 'px;left:' + on.offsetLeft + 'px;width:' + on.offsetWidth + 'px;height:' + on.offsetHeight + 'px';
      const cs = getComputedStyle(on);
      ind.style.background = cs.backgroundColor; ind.style.borderRadius = cs.borderRadius; ind.style.boxShadow = cs.boxShadow;
      ind.style.setProperty('--from', (navTop - on.offsetTop) + 'px');
      nav.insertBefore(ind, nav.firstChild);
      on.classList.add('slide');
      const done = () => { ind.remove(); on.classList.remove('slide'); };
      ind.addEventListener('animationend', done); setTimeout(done, 700);
    }
  }
  const ovs = Array.from(app.querySelectorAll('.ov')) as HTMLElement[];
  const now = ovs.map((o) => o.className).join('|');
  ovs.forEach((o) => { if (openOv.indexOf(o.className) < 0) o.classList.add('pop'); });
  openOv = now;
}
/* カスタムカラー：色を選ぶ欄を動かしている間も、すぐに反映する */
document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (!t || !t.classList || !t.classList.contains('acc-pick')) return;
  try { localStorage.setItem('maccentc', t.value); localStorage.setItem('maccent', 'custom'); } catch { /* 保存できなくても反映する */ }
  applyLook();
  const sw = t.closest('.sw') as HTMLElement | null; if (sw) { sw.style.background = t.value; sw.querySelector('.acc-plus')?.remove(); }
});
