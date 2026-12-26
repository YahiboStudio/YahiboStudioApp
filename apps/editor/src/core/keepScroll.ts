/* ================================================================
   画面を描き直しても、スクロールの位置を保つ（Yahibo Studio のどのアプリでも使う）

   どのアプリも、操作のたびに画面の HTML を作り直す。作り直すとスクロールの位置が先頭に戻るので、ここでまとめて戻す。
   新しい画面・一覧・ダイアログを足すときに、個別の処理は要らない（描き直しを見張って、自動で戻す）。
   - スクロールした要素の位置を覚えておき、その要素が作り直されたら、同じ場所にある新しい要素に位置を移す
   - 「読み込んでいます」のように一度短くなってから中身が出るときは、中身が出たところで戻す（操作したらやめる）
   - 別の画面・別のダイアログに変わったときは戻さない（screen が返す文字と、ダイアログの見出しで見分ける）
   - 自分で位置を管理している要素（タイムラインなど）は skip に書く
   描いた直後に位置が要る所（フォーカス・scrollIntoView の前）では flushScroll() を呼ぶ。呼ばなくても、画面に出る前に戻る

   Scenario Writer（1 枚の HTML）には、npm run build:web がこの内容を書き込む（scripts/build-team.mjs）
   ================================================================ */
interface Rec { y: number; x: number; k: string; till: number }
interface Opt { screen?: (el: Element) => string; skip?: string }

const HOLD = 5000;
let flush = () => { /* 始める前 */ };
export const flushScroll = (): void => flush();

/** 数だけが変わる見出し（「3 件」など）は、同じものとして扱う */
const plain = (s: string) => s.replace(/[\d０-９]+/g, '#').trim();
const sig = (e: Element) => e.tagName + '.' + (e.classList[0] || '') + '#' + (e.id || '');

export function keepScroll(opt: Opt = {}): void {
  const recs = new Map<Element, Rec>();
  const doc = document.scrollingElement || document.documentElement;
  const keyOf = (el: Element) => {
    const d = el.closest('[role=dialog],[role=alertdialog]');
    return (opt.screen ? opt.screen(el) : '') + (d ? '|' + plain(d.getAttribute('aria-label') || d.querySelector('h1,h2,h3')?.textContent || '') : '');
  };
  const put = (el: Element, r: Rec) => {
    const y = Math.min(r.y, el.scrollHeight - el.clientHeight), x = Math.min(r.x, el.scrollWidth - el.clientWidth);
    if (y > el.scrollTop) el.scrollTop = y;
    if (x > el.scrollLeft) el.scrollLeft = x;
    return y >= r.y - 1 && x >= r.x - 1;
  };

  document.addEventListener('scroll', (e) => {
    const el = e.target === document ? doc : e.target as Element;
    if (!(el instanceof Element) || (opt.skip && el.matches(opt.skip))) return;
    const y = el.scrollTop, x = el.scrollLeft, o = recs.get(el), k = keyOf(el);
    /* 中身が短くなって押し戻された（一番下より下にいた）：元の位置を覚えておき、中身が戻ったら戻す */
    if (o && o.k === k && y < o.y - 1 && el.scrollHeight - el.clientHeight <= y + 1) { if (!o.till) o.till = Date.now() + HOLD; return; }
    /* 戻している途中に、位置を戻したこと自体で起きたスクロール */
    if (o && o.till && y <= o.y && put(el, o) && Math.abs(el.scrollTop - o.y) <= 1) { o.till = 0; return; }
    if (y || x) recs.set(el, { y, x, k, till: 0 }); else recs.delete(el);
  }, true);

  /* 自分で操作したら、待っていた分は戻さない */
  const stop = () => recs.forEach((r, el) => { if (r.till) { r.till = 0; r.y = el.scrollTop; r.x = el.scrollLeft; } });
  ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((n) => document.addEventListener(n, stop, { capture: true, passive: true }));

  /** なくなった要素が、作り直した部分のどこにあったかをたどり、同じ場所の新しい要素を返す */
  const twin = (el: Element, ms: MutationRecord[]): Element | null => {
    const path: [string, number][] = [];
    let n: Element = el;
    for (let i = 0; i < 60; i++) {
      const s = sig(n), p = n.parentElement;
      if (p) { path.unshift([s, [...p.children].filter((c) => sig(c) === s).indexOf(n)]); n = p; }
      else {
        const m = ms.find((q) => [...q.removedNodes].includes(n)); if (!m) return null;
        path.unshift([s, ([...m.removedNodes].filter((c) => c instanceof Element && sig(c) === s) as Element[]).indexOf(n)]);
        n = m.target as Element;
      }
      if (n.isConnected) break;
    }
    if (!n.isConnected) return null;
    let at: Element | undefined = n;
    for (const [s, i] of path) { at = [...(at as Element).children].filter((c) => sig(c) === s)[i]; if (!at) break; }
    if (at) return at;
    /* 前後の並びが変わっていたら、同じ種類の要素が 1 つだけのときに限って移す */
    const c = sig(el), same = [...n.querySelectorAll(el.tagName)].filter((q) => sig(q) === c && q.className === el.className);
    return same.length === 1 ? same[0] : null;
  };

  const run = (ms: MutationRecord[]) => {
    if (!recs.size || !ms.length) return;
    const now = Date.now();
    [...recs].forEach(([el, r]) => {
      if (el.isConnected) {
        if (r.till && (now > r.till || keyOf(el) !== r.k)) { r.till = 0; r.y = el.scrollTop; r.x = el.scrollLeft; }
        else if (r.till) { if (put(el, r)) r.till = 0; }
        /* いったん外して付け直した要素（位置だけが 0 に戻る） */
        else if (!el.scrollTop && !el.scrollLeft && ms.some((m) => [...m.removedNodes].some((q) => q.contains(el)))) put(el, r);
        return;
      }
      const to = twin(el, ms);
      recs.delete(el);
      if (!to || to.scrollTop || to.scrollLeft || keyOf(to) !== r.k || (opt.skip && to.matches(opt.skip))) return;
      const left = r.till ? r.till : now + HOLD;
      if (now > left) return;
      recs.set(to, { ...r, till: put(to, r) ? 0 : left });
    });
  };
  const mo = new MutationObserver(run);
  mo.observe(document, { childList: true, subtree: true });
  flush = () => run(mo.takeRecords());
}
