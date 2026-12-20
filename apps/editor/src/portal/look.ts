/* Yahibo Studio（ホーム）の見た目を、Matsuko Editor の環境設定（テーマ・カラーモード・アクセントカラー）に合わせる。
   Matsuko Editor と同じ保存先（localStorage の mtheme・maccent・mskin）を読み、ほかのウィンドウで変えたときもすぐに合わせる。 */
import '../ui/skin98.css';
import '../ui/skinSpectrum.css';
import './skinVars.css';
import './skins.css';
import './skinFlat.css';

const SKINS = ['default', 'adobe', 'win95', 'mac', 'hc'];
const mq = window.matchMedia('(prefers-color-scheme: light)');
function get(k: string, d: string): string { try { return localStorage.getItem(k) || d; } catch { return d; } }

export function applyLook(): void {
  const th = get('mtheme', 'system'), skin = get('mskin', 'default');
  const r = document.documentElement;
  r.dataset.theme = th === 'light' || th === 'dark' ? th : mq.matches ? 'light' : 'dark';
  r.dataset.accent = get('maccent', 'blue');
  r.dataset.skin = SKINS.indexOf(skin) < 0 ? 'default' : skin;
  /* カスタムカラー（Matsuko Editor の menus.ts の applyCustomAccent と同じ） */
  const c = get('maccentc', '');
  if (r.dataset.accent === 'custom' && /^#[0-9a-f]{6}$/i.test(c)) { r.style.setProperty('--ac', c); r.style.setProperty('--ach', 'color-mix(in srgb,' + c + ' 82%,' + (r.dataset.theme === 'light' ? '#000' : '#fff') + ')'); }
  else { r.style.removeProperty('--ac'); r.style.removeProperty('--ach'); }
}

export function watchLook(): void {
  applyLook();
  mq.addEventListener('change', applyLook);
  window.addEventListener('storage', (e) => { if (!e.key || /^m(theme|accent|accentc|skin)$/.test(e.key)) applyLook(); });
  window.addEventListener('focus', applyLook);
}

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
      on.style.setProperty('--from', (navTop - on.offsetTop) + 'px');
      on.classList.add('slide');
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
