import { describe, expect, it } from 'vitest';
import { fastFilter } from './fastGeq';
import { PIX, colorVals } from './fxPix';
import { parse, runJs, timeExpr, toGeq, toGlsl } from './pix';
import { FXN, defaults, fvals } from '../ui/fxNew';

describe('pix', () => {
  it('式の誤りは知らせる', () => {
    expect(() => parse('1+')).toThrow();
    expect(() => parse('(1+2')).toThrow();
  });
  it('どのエフェクトも、すべての種類で GLSL と geq を作れる（変数は 10 個まで）', () => {
    Object.keys(PIX).forEach((id) => {
      const d = FXN.filter((f) => f.id === id)[0],
        sel = (d.rows || []).filter((r) => r[0] === 's')[0],
        kinds: (string | null)[] = sel ? (sel[3] as any).map((q: string[]) => q[0]) : [null];
      kinds.forEach((kd) => {
        const p = defaults(d);
        if (kd != null) (p as any)[sel[1] as string] = kd;
        const sp = PIX[id].spec(p),
          dr = { ...colorVals(p), ...(PIX[id].derive ? PIX[id].derive!(p, 640, 360, 1 / 3) : {}) } as Record<string, number>;
        expect(toGlsl(sp).src).toContain('void main');
        /* 値がすべて時間で変わるときも収まる */
        const g = toGeq(sp, (n) => (n === 'w' || n === 'h' || n === 'x' || n === 'y' ? null : n === 'k' ? 0.5 : n === 't' ? { raw: 'T' } : dr[n] != null ? { raw: '(T+1)' } : p[n] != null ? { raw: '(T+2)' } : null));
        expect(g).toContain('geq=');
      });
    });
  });
  it('3D 回転・四隅の変形は、0 なら絵を変えない', () => {
    const W = 8, H = 6, src = new Uint8ClampedArray(W * H * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 37) % 256));
    ['z3d', 'zcp'].forEach((id) => {
      const p = defaults(FXN.filter((f) => f.id === id)[0]);
      if (id === 'z3d') p.z3dX = p.z3dY = 0;
      else Object.keys(p).forEach((q) => /^zcp\d/.test(q) && (p[q] = 0));
      const dr = PIX[id].derive!(p, W, H, 1) as Record<string, number>, dst = new Uint8ClampedArray(src.length);
      runJs(PIX[id].spec(p), (n) => dr[n] ?? null, src, dst, W, H, { x: 0, y: 0, w: W, h: H });
      /* 縁の 1px はなめらかにするので、内側だけ比べる */
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) for (let c = 0; c < 4; c++) expect(Math.abs(dst[(y * W + x) * 4 + c] - src[(y * W + x) * 4 + c])).toBeLessThanOrEqual(1);
    });
  });
  it('時間で変わる値の折れ線', () => {
    expect(timeExpr([5, 5, 5], 30, 'T', 0.01)).toBe(5);
    const r = timeExpr([0, 1, 2, 3, 2, 1], 30, 'T', 0.01) as { raw: string };
    expect(r.raw.match(/lt\(/g)).toHaveLength(1);
  });
});

describe('速い書き出しの形（fastGeq）', () => {
  it('画素ごとのエフェクトはすべて、速い形がある（変数は 10 個まで・置き換えの印だけが残る）', () => {
    FXN.filter((d: any) => d.kind === 'pix').forEach((d: any) => {
      const sel = d.rows.filter((r: any) => r[0] === 's')[0];
      (sel ? sel[3].map((q: any) => q[0]) : [null]).forEach((kd: any) => {
        const p: any = fvals({}, d.id);
        if (kd) p[sel[1]] = kd;
        const own: any = { ...colorVals(p), ...p, k: 1, t: { raw: '(T+{t0})' }, ...(PIX[d.id].derive ? PIX[d.id].derive!(p, 1920, 1080, 1) : {}) };
        const f = fastFilter(d.id, PIX[d.id].spec(p), p, (q) => (own[q] == null ? null : typeof own[q] === 'object' ? own[q] : +own[q]), 1920, 1080, 1);
        expect(f, d.id).toBeTruthy();
        expect(f!.replace(/\{(t|t0|pad)\}/g, '')).not.toMatch(/[{}]|NaN|undefined|Infinity/);
      });
    });
  });
});
