// イージング（エフェクトページ）：キーフレームの変わり方を、番号 1〜41（番号タブ）かベジェ曲線（ベジェタブ）で決めるウィンドウ。
// キーフレーム欄の左の列の「イージング」ボタンで開く。選んだキーフレーム（なければ再生ヘッドの位置のキーフレーム）に適用する。
// 計算は core/keyframes.ts（easeNum・easeBz）。書き出しも同じ動きになる。
import { ACT } from './actions';
import { S } from './state';
import { h } from './util';
import { changed, mark } from './store';
import { toast } from './menus';
import { speedKfPrep } from './speedOps';
import { curProp, fxClip, KF_LABEL } from './pages/fx';
import { isGroup, keysAt } from '../core/boneKf';
import { EASE_KINDS, EASE_MAX, EASE_SHAPES, bzEase, ease, easeBz, easeNum, easeNumName, kfIndex, kfList, parseBz, setEase, srcTime, type Ease } from '../core/keyframes';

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
  if (m) return +m[1];
  /* 前からある変わり方：イン・アウトは番号 2・3 と同じ形。停止は -1 */
  return e == null || e === 'linear' ? 1 : e === 'in' ? 2 : e === 'out' ? 3 : e === 'hold' ? -1 : 0;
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
  const k: string = e || 'n31';
  return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 18 18" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" points="' + curvePts((u) => ease(k, u), 18, 18, 2) + '"/></svg>';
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
  const p = curProp(c);
  if (isGroup(p)) {
    const l = keysAt(c, p, srcTime(c, S.t.edit));
    return l.length ? { c, list: l } : null;
  }
  const i = kfIndex(c, p, srcTime(c, S.t.edit));
  return i >= 0 ? { c, list: [[p, kfList(c, p)![i].t]] } : null;
}
function curEase(g: Target | null): string | undefined {
  if (!g || !g.list.length) return undefined;
  const [p, t] = g.list[0],
    k = (kfList(g.c, p as never) || []).find((x) => Math.abs(x.t - t) < 1e-4);
  return k ? k.e || 'linear' : undefined;
}
/* よく使う番号：最近適用した番号（新しい順に 5 個。まだなければ、よく使われる番号） */
const RECENT_KEY = 'me.ezRecent';
export function easeRecent(): number[] {
  try {
    const a = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    if (Array.isArray(a) && a.length) return a.filter((n) => n >= 2 && n <= EASE_MAX).slice(0, 5);
  } catch (_) {
    /* 読めなければ既定の番号 */
  }
  return [7, 8, 31, 35, 39];
}
function remember(e: string): void {
  if (!/^n\d+$/.test(e)) return;
  const n = +e.slice(1),
    a = [n].concat(easeRecent().filter((x) => x !== n)).slice(0, 5);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(a));
  } catch (_) {
    /* 保存できなくても適用はする */
  }
}
/** 今の対象のキーフレームの変わり方（右クリックのメニューの ✓ に使う） */
export function easeNow(): string | undefined {
  return curEase(targets());
}
/** 番号から変わり方の値（1 はリニア、-1 は停止） */
function easeOfNum(n: number): Ease {
  return n === 1 ? 'linear' : n === -1 ? 'hold' : (('n' + n) as Ease);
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
  if (ok) {
    remember(e);
    changed();
  }
}

/* ---------- ウィンドウ ---------- */
let el: HTMLDivElement | null = null;
let hover = 0;
let raf = 0;
let tab: 'num' | 'bez' = 'num';
/** ベジェタブで編集中の 4 つの数（キーフレームを選び直すと、そのキーフレームの値に戻す） */
let bz: [number, number, number, number] = [0.42, 0, 0.58, 1];
let bzFor = '';
let drag = 0;

/* よく使う形（ベジェ） */
const BZ_PRESETS: [string, [number, number, number, number]][] = [
  ['ゆっくり始める', [0.42, 0, 1, 1]],
  ['ゆっくり終える', [0, 0, 0.58, 1]],
  ['両端をゆっくり', [0.42, 0, 0.58, 1]],
  ['行き過ぎて戻る', [0.34, 1.56, 0.64, 1]],
  ['勢いよく', [0.16, 1, 0.3, 1]],
  ['一定', [0, 0, 1, 1]],
];
/** 番号の動きに近いベジェを探す（少しずつ動かして、差が小さくなる方へ）。弾性・跳ね返りのように揺れる動きは、近い形まで */
export function fitBz(n: number): [number, number, number, number] {
  const U = Array.from({ length: 25 }, (_, i) => i / 24),
    W = U.map((u) => easeNum(n, u));
  const err = (q: [number, number, number, number]) => U.reduce((a, u, i) => a + (easeBz(q, u) - W[i]) ** 2, 0);
  let q: [number, number, number, number] = [0.42, 0, 0.58, 1],
    best = err(q);
  for (const [, pq] of BZ_PRESETS) {
    const e = err(pq);
    if (e < best) {
      best = e;
      q = pq.slice() as typeof q;
    }
  }
  for (let st = 0.2; st > 0.002; st /= 2)
    for (let rep = 0; rep < 6; rep++) {
      let moved = false;
      for (let i = 0; i < 4; i++)
        for (const d of [st, -st]) {
          const t = q.slice() as typeof q;
          t[i] = i % 2 ? Math.max(-2, Math.min(3, t[i] + d)) : Math.max(0, Math.min(1, t[i] + d));
          const e = err(t);
          if (e < best) {
            best = e;
            q = t;
            moved = true;
          }
        }
      if (!moved) break;
    }
  return q.map((v) => +v.toFixed(3)) as typeof q;
}

/** 番号の動き（-1 は停止：最後まで変えず、次のキーフレームで変わる） */
function numVal(n: number, u: number): number {
  return n === -1 ? (u < 1 ? 0 : 1) : easeNum(n, u);
}
function numText(n: number): string {
  return n === -1 ? '停止（次のキーフレームまで値を変えない）' : easeNumName(n) + '（' + easeDesc(n) + '）';
}
function cell(n: number, sel: boolean): string {
  if (n === -1)
    return (
      '<button class="ezc' + (sel ? ' on' : '') + '" data-ezn="-1" aria-pressed="' + sel + '" title="' + h(numText(-1)) + '">' +
      '<svg width="50" height="24" viewBox="0 0 50 24" aria-hidden="true"><polyline points="3,21 47,21 47,3"/></svg></button>'
    );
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
  const tb = (v: string, l: string) => '<button class="eztab' + (tab === v ? ' on' : '') + '" role="tab" aria-selected="' + (tab === v) + '" data-eztab="' + v + '">' + l + '</button>';
  const head =
    '<div class="ezhd"><b>イージング</b><span class="mu">' + h(what) + '</span><span class="sp"></span>' + tb('num', '番号') + tb('bez', 'ベジェ') +
    '<button class="ezx" data-ezx aria-label="閉じる" title="閉じる（Esc）">×</button></div>';
  const appl = '<span class="mu">' + (cnt > 1 ? '選んだキーフレーム ' + cnt + ' 個に適用' : cnt ? 'キーフレーム 1 個に適用' : '') + '</span>';
  if (tab === 'bez') return head + bezBody() + '<div class="ezft"><span class="ezd mu">つまみをドラッグして形を変えます（枠の外で行き過ぎる動き）</span><span class="ezpv" aria-hidden="true"><i data-ezdot></i></span>' + appl + '</div>';
  return (
    head +
    '<div class="ezlin"><span class="ezk">リニア</span>' + cell(1, cur === 1) + '<span class="ezk ezk2">停止</span>' + cell(-1, cur === -1) + '<span class="mu">番号は 1〜41。マウスを重ねると、下で動きを確認できます</span></div>' +
    '<div class="ezgs">' + half(0) + half(5) + '</div>' +
    '<div class="ezft"><span>番号</span><input class="inp" data-ezin type="number" min="1" max="41" step="1" value="' + (cur || '') + '" aria-label="イージングの番号（1〜41）">' +
    '<span class="ezd">' + (show ? h(numText(show)) : '<span class="mu">番号のイージングではありません</span>') + '</span>' +
    '<span class="ezpv" aria-hidden="true"><i data-ezdot></i></span>' +
    appl +
    '</div>'
  );
}
/* ベジェのグラフ：x は 0〜1、y は -0.6〜1.6 を表示（枠の外は行き過ぎる動き） */
const GW = 230,
  GP = 30,
  Y0 = -0.6,
  Y1 = 1.6;
const gx = (x: number) => GP + x * (GW - 2 * GP),
  gy = (y: number) => GW - GP - ((y - Y0) / (Y1 - Y0)) * (GW - 2 * GP);
function bezBody(): string {
  const [x1, y1, x2, y2] = bz;
  let grid = '';
  for (let i = 0; i <= 4; i++) grid += '<line x1="' + gx(i / 4) + '" y1="' + gy(Y0) + '" x2="' + gx(i / 4) + '" y2="' + gy(Y1) + '"/><line x1="' + gx(0) + '" y1="' + gy(i / 4) + '" x2="' + gx(1) + '" y2="' + gy(i / 4) + '"/>';
  let c = '';
  for (let i = 0; i <= 64; i++) c += gx(i / 64).toFixed(1) + ',' + gy(easeBz(bz, i / 64)).toFixed(1) + ' ';
  const svg =
    '<svg class="ezbg" data-ezsvg width="' + GW + '" height="' + GW + '" viewBox="0 0 ' + GW + ' ' + GW + '">' +
    '<g class="gr">' + grid + '</g><rect class="fr" x="' + gx(0) + '" y="' + gy(1) + '" width="' + (gx(1) - gx(0)) + '" height="' + (gy(0) - gy(1)) + '"/>' +
    '<text x="' + (gx(0) - 4) + '" y="' + (gy(1) + 4) + '" text-anchor="end">100%</text><text x="' + (gx(0) - 4) + '" y="' + (gy(0) + 4) + '" text-anchor="end">0%</text>' +
    '<line class="hl" x1="' + gx(0) + '" y1="' + gy(0) + '" x2="' + gx(x1) + '" y2="' + gy(y1) + '"/><line class="hl" x1="' + gx(1) + '" y1="' + gy(1) + '" x2="' + gx(x2) + '" y2="' + gy(y2) + '"/>' +
    '<polyline class="cv" points="' + c + '"/><circle class="ep" cx="' + gx(0) + '" cy="' + gy(0) + '" r="3"/><circle class="ep" cx="' + gx(1) + '" cy="' + gy(1) + '" r="3"/>' +
    '<circle class="hd" data-ezh="1" cx="' + gx(x1) + '" cy="' + gy(Math.max(Y0, Math.min(Y1, y1))) + '" r="7"><title>つまみ 1</title></circle>' +
    '<circle class="hd" data-ezh="2" cx="' + gx(x2) + '" cy="' + gy(Math.max(Y0, Math.min(Y1, y2))) + '" r="7"><title>つまみ 2</title></circle></svg>';
  const fld = (i: number, l: string) => '<label class="ezf"><span>' + l + '</span><input class="inp" type="number" step="0.01" data-ezbz="' + i + '" value="' + bz[i] + '" aria-label="' + l + '"></label>';
  const same = (q: number[]) => q.every((v, i) => Math.abs(v - bz[i]) < 1e-3);
  const pre = BZ_PRESETS.map(
    ([n, q]) =>
      '<button class="b s ezpre' + (same(q) ? ' on' : '') + '" data-ezpre="' + q.join(',') + '" aria-pressed="' + same(q) + '"><svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><polyline points="' + curvePts((u) => easeBz(q, u), 18, 14, 1) + '"/></svg>' + n + '</button>',
  ).join('');
  let opt = '<option value="">選んでください</option>';
  for (let n = 2; n <= EASE_MAX; n++) opt += '<option value="' + n + '">' + n + ' ' + easeNumName(n) + '</option>';
  return (
    '<div class="ezbz">' + svg + '<div class="ezbr"><div class="ezfs">' + fld(0, 'x1') + fld(1, 'y1') + fld(2, 'x2') + fld(3, 'y2') + '</div>' +
    '<div class="ezst">よく使う形</div><div class="ezps">' + pre + '</div>' +
    '<label class="ezfrom"><span>番号から作る</span><select class="inp" data-ezfrom aria-label="番号の動きに近いベジェを作る">' + opt + '</select></label></div></div>'
  );
}
function render(): void {
  if (!el) return;
  syncBz();
  const f = document.activeElement as HTMLElement | null,
    sel = f && el.contains(f) ? (f.hasAttribute('data-ezin') ? '[data-ezin]' : f.dataset.ezbz ? '[data-ezbz="' + f.dataset.ezbz + '"]' : '') : '';
  el.innerHTML = body();
  if (sel) (el.querySelector(sel) as HTMLInputElement | null)?.focus();
  place();
}
/* 対象のキーフレームが変わったら、編集中のベジェをそのキーフレームの値にする */
function syncBz(): void {
  if (drag) return;
  const e = curEase(targets()) || '',
    key = JSON.stringify(targets()?.list || []) + e;
  if (key === bzFor) return;
  bzFor = key;
  const q = e.startsWith('bz:') ? parseBz(e) : null;
  if (q) bz = q;
  else if (/^n\d+$/.test(e)) bz = fitBz(+e.slice(1));
}
function applyBz(): void {
  apply(bzEase(bz[0], bz[1], bz[2], bz[3]));
  bzFor = '';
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
      u = ph < 0.75 ? ph / 0.75 : 1,
      v = tab === 'bez' ? easeBz(bz, u) : numVal(n, u);
    d.style.left = 'calc(' + (Math.max(-0.3, Math.min(1.3, v)) * 100).toFixed(2) + '% - 4px)';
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
      if (d) d.innerHTML = show ? h(numText(show)) : '<span class="mu">番号のイージングではありません</span>';
    }
  });
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-ezx]')) return easeClose();
    const tb = t.closest('[data-eztab]') as HTMLElement | null;
    if (tb) {
      tab = tb.dataset.eztab as typeof tab;
      return render();
    }
    const pr = t.closest('[data-ezpre]') as HTMLElement | null;
    if (pr) {
      bz = pr.dataset.ezpre!.split(',').map(Number) as typeof bz;
      return applyBz();
    }
    const b = t.closest('[data-ezn]') as HTMLElement | null;
    if (b) apply(easeOfNum(+b.dataset.ezn!));
  });
  el.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.ezbz) {
      const v = +t.value;
      if (!isFinite(v)) return render();
      bz[+t.dataset.ezbz] = v;
      bz = parseBz('bz:' + bz.join(','))!;
      return applyBz();
    }
    if (t.hasAttribute('data-ezfrom') && t.value) {
      bz = fitBz(+t.value);
      applyBz();
    }
  });
  el.addEventListener('pointerdown', (e) => {
    const hd = (e.target as Element).closest('[data-ezh]') as SVGElement | null;
    if (!hd) return;
    e.preventDefault();
    drag = +hd.getAttribute('data-ezh')!;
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
      apply(easeOfNum(n));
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
  Object.assign(ACT, { ezOpen: easeOpen, ezNum: (v: string) => apply(easeOfNum(+v)), ezSet: (v: string) => apply(v as Ease) });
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
  /* ベジェのつまみのドラッグ：動かしている間は絵だけ変え、離したときに 1 回だけ適用（元に戻すが 1 回で済む） */
  document.addEventListener('pointermove', (e) => {
    if (!drag || !el) return;
    const sv = el.querySelector('[data-ezsvg]') as SVGSVGElement | null;
    if (!sv) return;
    const r = sv.getBoundingClientRect(),
      x = Math.max(0, Math.min(1, (e.clientX - r.left - GP) / (GW - 2 * GP))),
      y = Math.max(Y0, Math.min(Y1, Y0 + ((GW - GP - (e.clientY - r.top)) / (GW - 2 * GP)) * (Y1 - Y0)));
    const i = drag === 1 ? 0 : 2;
    bz[i] = +x.toFixed(3);
    bz[i + 1] = +y.toFixed(3);
    el.innerHTML = body();
  });
  document.addEventListener('pointerup', () => {
    if (!drag) return;
    drag = 0;
    applyBz();
  });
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
