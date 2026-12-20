/* テーマ（mskin・mtheme・maccent・maccentc）を読んで <html> に付ける。Yahibo Studio（ホーム）・Media Browser で共通 */
const SKINS = ['default', 'adobe', 'win95', 'mac', 'hc'];
const mq = window.matchMedia('(prefers-color-scheme: light)');
export function get(k: string, d: string): string { try { return localStorage.getItem(k) || d; } catch { return d; } }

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

