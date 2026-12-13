// Yahibo Studio Portal：プロジェクトのカードの「…」ボタン（複製・削除）のメニューと確認の窓（デスクトップ版・Web 版で同じ）
import { h } from './view';

export const DOTS = '<svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4.5" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="15.5" cy="10" r="1.6"/></svg>';

/** カードを「…」ボタンつきで包む。key は data-more に入れる（押したときに渡す） */
export function withMore(card: string, key: string, name: string, extra = ''): string {
  return '<div class="fw">' + card + '<span class="fbs">' + extra + '<button class="fbtn" data-more="' + h(key) + '" title="その他の操作" aria-label="' + h(name + ' のその他の操作') + '" aria-haspopup="menu">' + DOTS + '</button></span></div>';
}

export interface MoreItem { act: string; label: string; danger?: boolean }

function close(): void { document.getElementById('pmore')?.remove(); }

/** ボタンの下にメニューを出す。選んだ act（閉じたら null） */
export function moreMenu(btn: HTMLElement, items: MoreItem[]): Promise<string | null> {
  close();
  return new Promise((res) => {
    const m = document.createElement('div');
    m.id = 'pmore'; m.className = 'pmenu'; m.setAttribute('role', 'menu');
    m.innerHTML = items.map((x) => '<button role="menuitem" data-mact="' + h(x.act) + '"' + (x.danger ? ' class="dg"' : '') + '>' + h(x.label) + '</button>').join('');
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect(), w = m.offsetWidth, hh = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
    m.style.top = (r.bottom + 4 + hh > innerHeight - 8 ? Math.max(8, r.top - hh - 4) : r.bottom + 4) + 'px';
    btn.setAttribute('aria-expanded', 'true');
    let done = false;
    const end = (v: string | null) => { if (done) return; done = true; btn.setAttribute('aria-expanded', 'false'); close(); document.removeEventListener('mousedown', out, true); document.removeEventListener('keydown', key, true); res(v); };
    const out = (e: Event) => { if (!m.contains(e.target as Node)) end(null); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); end(null); } };
    m.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('[data-mact]') as HTMLElement | null; if (b) end(b.dataset.mact || null); });
    setTimeout(() => { document.addEventListener('mousedown', out, true); document.addEventListener('keydown', key, true); }, 0);
    (m.querySelector('button') as HTMLElement | null)?.focus();
  });
}

/** 確認の窓。押したら true */
export function confirmBox(title: string, msg: string, ok: string): Promise<boolean> {
  return new Promise((res) => {
    const o = document.createElement('div');
    o.className = 'ov'; o.id = 'pconf';
    o.innerHTML = '<div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="pcT" aria-describedby="pcM"><b id="pcT">' + h(title) + '</b><p id="pcM" class="pcm">' + h(msg) + '</p>' +
      '<div class="r"><button class="b" data-c="0">キャンセル</button><button class="b pri dgb" data-c="1">' + h(ok) + '</button></div></div>';
    document.body.appendChild(o);
    const end = (v: boolean) => { o.remove(); document.removeEventListener('keydown', key, true); res(v); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); end(false); } };
    o.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('[data-c]') as HTMLElement | null; if (b) end(b.dataset.c === '1'); else if (e.target === o) end(false); });
    document.addEventListener('keydown', key, true);
    (o.querySelector('[data-c="0"]') as HTMLElement).focus();
  });
}

/** 画面の下に短く知らせる */
export function note(s: string): void {
  let t = document.getElementById('pnote');
  if (!t) { t = document.createElement('div'); t.id = 'pnote'; t.className = 'pnote'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = s; t.classList.add('on');
  clearTimeout((t as HTMLElement & { _t?: number })._t);
  (t as HTMLElement & { _t?: number })._t = window.setTimeout(() => t?.classList.remove('on'), 3500);
}
