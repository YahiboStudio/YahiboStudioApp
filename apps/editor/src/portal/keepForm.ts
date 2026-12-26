// 画面を描き直しても、窓（.dlg）に入力中の内容を消さない。
// ホームは、ほかのアプリから戻るたびに一覧を読み直して全体を描き直すため、そのままでは入力した招待コードなどが消える
let composing = false, later: (() => void) | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('compositionstart', (e) => { composing = !!(e.target as HTMLElement).closest?.('.dlg,.ytm-pg'); });
  document.addEventListener('compositionend', () => { composing = false; const f = later; later = null; if (f) setTimeout(f, 0); });
}
/** 変換の途中なら、描き直しを終わるまで待たせる（true なら、今は描き直さない） */
export function waitIme(again: () => void): boolean {
  if (composing && !document.activeElement?.closest('.dlg,.ytm-pg')) composing = false;
  if (composing) later = again;
  return composing;
}
const forms = (root: ParentNode) => [...root.querySelectorAll<HTMLFormElement>('.dlg[data-f]')];
/** 描き直す前に呼ぶ。返した関数を描き直した後に呼ぶと、同じ窓の入力・カーソルを戻す */
export function keepForm(root: ParentNode): () => void {
  const a = document.activeElement as HTMLInputElement | null;
  const old = forms(root).map((f) => ({
    f: f.dataset.f,
    s: [...f.querySelectorAll<HTMLSelectElement>('select[id]')].map((i) => [i.id, i.value] as const),
    v: [...f.querySelectorAll<HTMLInputElement>('input[id]')].filter((i) => i.value !== i.defaultValue).map((i) => [i.id, i.value] as const),
    at: a && f.contains(a) && a.id ? { id: a.id, s: a.selectionStart, e: a.selectionEnd } : null,
  }));
  return () => {
    for (const f of forms(root)) {
      const o = old.find((x) => x.f === f.dataset.f);
      if (!o) continue;
      for (const [id, v] of o.v) { const i = f.querySelector<HTMLInputElement>('#' + id); if (i) i.value = v; }
      for (const [id, v] of o.s) { const i = f.querySelector<HTMLSelectElement>('#' + id); if (i && [...i.options].some((x) => x.value === v)) i.value = v; }
      if (o.at) { const i = f.querySelector<HTMLInputElement>('#' + o.at.id); if (i) { i.focus({ preventScroll: true }); try { i.setSelectionRange(o.at.s, o.at.e); } catch { /* 種類によっては使えない */ } } }
    }
  };
}
