// イージング（エフェクトページ）：キーフレームの変わり方を、番号 1〜41 から選ぶウィンドウ。
// キーフレーム欄の左の列の「イージング」ボタンで開く。選んだキーフレーム（なければ再生ヘッドの位置のキーフレーム）に適用する。
// 計算は core/keyframes.ts（easeNum）。書き出しも同じ動きになる。
import { ACT } from './actions';
import { S } from './state';
import { h } from './util';
import { changed, mark } from './store';
import { toast } from './menus';
import { speedKfPrep } from './speedOps';
import { curProp, fxClip, KF_LABEL } from './pages/fx';
import { EASE_KINDS, EASE_MAX, EASE_SHAPES, ease, easeNum, easeNumName, kfIndex, kfList, setEase, srcTime, type Ease } from '../core/keyframes';

/* 動きの説明（弾性・戻り・跳ね返りは形ごとに、ほかは形だけで書く） */
const SHAPE_DESC = ['ゆっくり始まり、だんだん速くなる', '速く始まり、だんだんゆっくり止まる', 'ゆっくり始まり、ゆっくり止まる', '速く始まり、途中でゆっくりになって、また速くなる'];
const KIND_DESC: Record<number, string[]> = {
  7: ['揺れながら動き出し、勢いよく進む', '勢いよく進み、揺れながら止まる', '揺れながら動き出し、揺れながら止まる', '勢いよく進み、途中で揺れて、また勢いよく進む'],
  8: ['少し戻ってから進む', '行き過ぎてから戻って止まる', '少し戻ってから進み、行き過ぎて戻る', '行き過ぎて戻り、少し戻ってからまた進む'],
  9: ['跳ねながら動き出す', '跳ねながら止まる', '跳ねながら動き出し、跳ねながら止まる', '跳ねながら途中まで進み、また跳ねながら進む'],
};
export function easeDesc(n: number): string {
  if (n === 1) return '一定の速度で変化する';
  if (!(n >= 2 && n <= EASE_MAX)) return '';
  const k = Math.floor((n - 2) / 4),
    m = (n - 2) % 4;
  return (KIND_DESC[k] || SHAPE_DESC)[m];
}
/** e の番号（n31 → 31。番号でなければ 0） */
export function numOf(e: string | undefined): number {
  const m = /^n(\d+)$/.exec(e || '');
  return m ? +m[1] : e == null || e === 'linear' ? 1 : 0;
}

/** 曲線の小さな絵（SVG の polyline の点）。行き過ぎる曲線も枠に収める */
export function curvePts(fn: (u: number) => number, w: number, hh: number, pad: number): string {
  const v: number[] = [];
  let lo = 0,
    hi = 1;
  for (let i = 0; i <= 48; i++) {
    const y = fn(i / 48);
    v.push(y);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return v.map((y, i) => (pad + (i / 48) * (w - 2 * pad)).toFixed(1) + ',' + (hh - pad - ((y - lo) / (hi - lo)) * (hh - 2 * pad)).toFixed(1)).join(' ');
}
/** 今の変わり方のアイコン（キーフレーム欄の左の列のボタン） */
export function easeIcon(e: string | undefined, size = 16): string {
  const n = numOf(e) || 31;
  return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 18 18" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" points="' + curvePts((u) => ease(('n' + n) as Ease, u), 18, 18, 2) + '"/></svg>';
}

/* ---------- 対象のキーフレーム ---------- */
interface Target {
  c: any;
  list: [string, number][]; // [プロパティ, 素材の秒]
}
function targets(): Target | null {
  const c = fxClip();
  if (!c) return null;
  if (S.kfSelC === c.id && (S.kfSel || []).length) return { c, list: S.kfSel.slice() };
  const p = curProp(c),
    i = kfIndex(c, p, srcTime(c, S.t.edit));
  return i >= 0 ? { c, list: [[p, kfList(c, p)![i].t]] } : null;
}
function curEase(g: Target | null): string | undefined {
  if (!g || !g.list.length) return undefined;
  const [p, t] = g.list[0],
    k = (kfList(g.c, p as never) || []).find((x) => Math.abs(x.t - t) < 1e-4);
  return k ? k.e || 'linear' : undefined;
}
function apply(e: Ease): void {
  const g = targets();
  if (!g) return toast('キーフレームを選ぶか、再生ヘッドをキーフレームに合わせてください');
  mark();
  let ok = 0;
  g.list.forEach(([p, t]) => {
    speedKfPrep(g.c, p);
    if (setEase(g.c, p as never, g.c.start + (t - g.c.in), e)) ok++;
  });
  if (ok) changed();
}

/* ---------- ウィンドウ ---------- */
let el: HTMLDivElement | null = null;
let hover = 0;
let raf = 0;

function cell(n: number, sel: boolean): string {
  return (
    '<button class="ezc' + (sel ? ' on' : '') + '" data-ezn="' + n + '" aria-pressed="' + sel + '" title="' + h(n + '　' + easeNumName(n) + '：' + easeDesc(n)) + '"><b>' + n + '</b>' +
    '<svg width="50" height="24" viewBox="0 0 50 24" aria-hidden="true"><polyline points="' + curvePts((u) => easeNum(n, u), 50, 24, 3) + '"/></svg></button>'
  );
}
function body(): string {
  const g = targets(),
    cur = numOf(curEase(g)),
    show = hover || cur || 0;
  const half = (k0: number) => {
    let s = '<span></span>' + EASE_SHAPES.map((x) => '<span class="ezh">' + x + '</span>').join('');
    for (let k = k0; k < k0 + 5; k++) {
      s += '<span class="ezk">' + EASE_KINDS[k] + '</span>';
      for (let m = 0; m < 4; m++) s += cell(2 + k * 4 + m, 2 + k * 4 + m === cur);
    }
    return '<div class="ezg">' + s + '</div>';
  };
  const p = g ? g.list[0][0] : '',
    cnt = g ? g.list.length : 0;
  const what = !g ? 'キーフレームが選ばれていません' : cnt > 1 ? '選んだキーフレーム ' + cnt + ' 個' : (KF_LABEL as any)[p] || p;
  return (
    '<div class="ezhd"><b>イージング</b><span class="mu">' + h(what) + '</span><span class="sp"></span><span class="eztab on">番号</span>' +
    '<button class="ezx" data-ezx aria-label="閉じる" title="閉じる（Esc）">×</button></div>' +
    '<div class="ezlin"><span class="ezk">リニア</span>' + cell(1, cur === 1) + '<span class="mu">番号は 1〜41。マウスを重ねると、下で動きを確認できます</span></div>' +
    '<div class="ezgs">' + half(0) + half(5) + '</div>' +
    '<div class="ezft"><span>番号</span><input class="inp" data-ezin type="number" min="1" max="41" step="1" value="' + (cur || '') + '" aria-label="イージングの番号（1〜41）">' +
    '<span class="ezd">' + (show ? h(easeNumName(show) + '（' + easeDesc(show) + '）') : '<span class="mu">番号のイージングではありません</span>') + '</span>' +
    '<span class="ezpv" aria-hidden="true"><i data-ezdot></i></span>' +
    '<span class="mu">' + (cnt > 1 ? '選んだキーフレーム ' + cnt + ' 個に適用' : cnt ? 'キーフレーム 1 個に適用' : '') + '</span></div>'
  );
}
function render(): void {
  if (!el) return;
  const f = document.activeElement as HTMLElement | null,
    keep = f && el.contains(f) && f.hasAttribute('data-ezin');
  el.innerHTML = body();
  if (keep) (el.querySelector('[data-ezin]') as HTMLInputElement | null)?.focus();
  place();
}
function place(): void {
  if (!el) return;
  const b = document.querySelector('[data-a="ezOpen"]') as HTMLElement | null,
    r = b ? b.getBoundingClientRect() : { right: 360, top: 200 },
    W = el.offsetWidth,
    H = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(innerWidth - W - 8, r.right + 8)) + 'px';
  /* キーフレーム欄を隠さないよう、欄の上（プレビューの上）に出す */
  const rail = document.querySelector('.kfrail') as HTMLElement | null,
    top = rail ? rail.getBoundingClientRect().top - H - 6 : r.top - H / 2;
  el.style.top = Math.max(8, Math.min(innerHeight - H - 8, top)) + 'px';
}
function tick(t: number): void {
  if (!el) return;
  const d = el.querySelector('[data-ezdot]') as HTMLElement | null;
  if (d) {
    const n = hover || numOf(curEase(targets())) || 1,
      ph = (t % 1600) / 1600,
      u = ph < 0.75 ? ph / 0.75 : 1;
    d.style.left = 'calc(' + (easeNum(n, u) * 100).toFixed(2) + '% - 4px)';
  }
  raf = requestAnimationFrame(tick);
}
export function easeOpen(): void {
  if (el) return easeClose();
  if (!fxClip()) return toast('クリップを選んでください');
  el = document.createElement('div');
  el.className = 'ezp';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'イージング');
  document.body.appendChild(el);
  render();
  el.addEventListener('mouseover', (e) => {
    const b = (e.target as HTMLElement).closest('[data-ezn]') as HTMLElement | null,
      n = b ? +b.dataset.ezn! : 0;
    if (n !== hover) {
      hover = n;
      const d = el && el.querySelector('.ezd');
      const show = hover || numOf(curEase(targets()));
      if (d) d.innerHTML = show ? h(easeNumName(show) + '（' + easeDesc(show) + '）') : '<span class="mu">番号のイージングではありません</span>';
    }
  });
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-ezx]')) return easeClose();
    const b = t.closest('[data-ezn]') as HTMLElement | null;
    if (b) apply(('n' + b.dataset.ezn) as Ease);
  });
  el.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return easeClose();
    }
    if (e.key === 'Enter' && t.hasAttribute('data-ezin')) {
      e.preventDefault();
      e.stopPropagation();
      const n = Math.round(+t.value);
      if (!(n >= 1 && n <= EASE_MAX)) return toast('番号は 1〜41 で入力してください');
      apply(n === 1 ? 'linear' : (('n' + n) as Ease));
    }
  });
  raf = requestAnimationFrame(tick);
}
export function easeClose(): void {
  if (!el) return;
  cancelAnimationFrame(raf);
  el.remove();
  el = null;
  hover = 0;
}
/** 画面を描き直したあと：ウィンドウの中身を、今の選択に合わせる（エフェクトページを離れたら閉じる） */
export function easeRefresh(): void {
  if (!el) return;
  if (S.page !== 'fx' || !fxClip() || !document.querySelector('[data-a="ezOpen"]')) return easeClose();
  render();
}

export function init(): void {
  Object.assign(ACT, { ezOpen: easeOpen });
  document.addEventListener(
    'mousedown',
    (e) => {
      if (!el) return;
      const t = e.target as HTMLElement;
      if (el.contains(t) || t.closest('[data-a="ezOpen"],[data-kfd],[data-fxar],.kfrail')) return;
      easeClose();
    },
    true,
  );
  addEventListener('resize', place);
  document.addEventListener(
    'keydown',
    (e) => {
      if (el && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        easeClose();
      }
    },
    true,
  );
}
