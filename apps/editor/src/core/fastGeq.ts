// 画素ごとのエフェクト（fxPix.ts）の書き出しを速くする形。
// FFmpeg の geq は 1 画素ずつ式を計算するので、映像の全部の色に掛けると 1 フレームに 2〜5 秒かかる。
// ここでは、計算するのを「ずらす位置」か「1 枚の明るさの絵」だけにし（小さな絵で計算して広げる）、
// 色を動かす・混ぜるのは remap・blend・maskedmerge・lut に任せる。見た目は toGeq と同じ。
import { CO, type Co, type PixSpec, toExpr } from './pix';

type V = (name: string) => number | { raw: string } | null;
const n4 = (v: number) => String(+v.toFixed(4));
/** 絵全体（まわりの余白も）を、大きさの違う絵で計算するときの座標。m は外側に足して計算する幅（px） */
function low(w: number, h: number, m = 0): Co {
  const fw = `(${w}+2*{pad})`,
    fh = `(${h}+2*{pad})`,
    o = m ? '-' + m : '',
    e = 2 * m;
  return {
    x: `((X+0.5)*(${fw}+${e})/W${o}-{pad})`,
    y: `((Y+0.5)*(${fh}+${e})/H${o}-{pad})`,
    w: String(w),
    h: String(h),
    smp: (i, x, y) => `(${['r', 'g', 'b', 'alpha'][i]}((${x}+{pad})*W/${fw}-0.5,(${y}+{pad})*H/${fh}-0.5)/255)`,
  };
}
const down = (d: number, fl = 'neighbor') => (d > 1 ? `scale=w='max(2,round(iw/${n4(d)}))':h='max(2,round(ih/${n4(d)}))':flags=${fl},` : '');
const isRaw = (v: V, names: string[]) => names.some((q) => typeof v(q) === 'object' && v(q) != null);
/** 明るさ（LUM と同じ重み）の 1 枚の絵 */
const GRAY = 'colorchannelmixer=gr=0.299:gg=0.587:gb=0.114,format=gbrap,extractplanes=g';
const lut = (r: string, g: string, b: string) => `lutrgb=r='${r}':g='${g}':b='${b}'`;

/** 位置をずらすもの：位置の表を 1/4 の大きさで計算して広げ、2 倍の絵の上で動かしてから戻す */
function warp(sp: PixSpec, v: V, w: number, h: number): string {
  const M = 16,
    co = low(w, h, M),
    B = 64,
    lim = (s: string, L: number) => (sp.warp === 'full' ? `clip(${s},0,${L}-0.26)` : `clip(${s},-30,${L}+30)`),
    /* 8 倍した整数で持ち、広げたあとで 8 で割る */
    ax = `8*(${B}+2*` + '%)',
    ex = (n: string, L: number) => {
      const e = toExpr(sp, n, v, co),
        i = e.lastIndexOf(';');
      return e.slice(0, i + 1) + ax.replace('%', lim(e.slice(i + 1), L));
    };
  return (
    ',format=gbrap,premultiply=inplace=1,split=3[{t}a][{t}b][{t}c];' +
    `[{t}a]crop=iw-2*{pad}:ih-2*{pad}:{pad}:{pad},scale=iw*2:ih*2:flags=bilinear,pad=iw+${2 * B}:ih+${2 * B}:${B}:${B}:color=black@0[{t}s];` +
    `[{t}b]extractplanes=g,scale=w='max(8,round((iw+${2 * M})/4))':h='max(8,round((ih+${2 * M})/4))':flags=neighbor,format=gray16,split[{t}d][{t}e];` +
    `[{t}d]geq=lum='${ex('sx', w)}'[{t}f];[{t}e]geq=lum='${ex('sy', h)}'[{t}g];` +
    `[{t}c]extractplanes=g,scale=iw*2:ih*2:flags=neighbor[{t}r];` +
    `[{t}f][{t}r]scale2ref=w=iw+${4 * M}:h=ih+${4 * M}:flags=bilinear[{t}h][{t}i];[{t}g][{t}i]scale2ref=w=iw+${4 * M}:h=ih+${4 * M}:flags=bilinear[{t}j][{t}k];[{t}k]nullsink;` +
    `[{t}h]crop=iw-${4 * M}:ih-${4 * M},lut=c0=val/8[{t}x];[{t}j]crop=iw-${4 * M}:ih-${4 * M},lut=c0=val/8[{t}y];` +
    `[{t}s][{t}x][{t}y]remap=fill=black@0,scale=iw/2:ih/2:flags=area,unpremultiply=inplace=1`
  );
}
/** 1 枚の明るさの絵 [o] を、もとの絵 [i] の大きさに広げて [o]・[i2] にする */
const up = (o: string, i: string, i2: string, fl: string) => `[{t}${o}0][{t}${i}]scale2ref=flags=${fl}[{t}${o}][{t}${i2}];`;

/** エフェクト u の、速い書き出しのフィルター（先頭に「,」）。なければ null（toGeq を使う）。w・h は絵の大きさ */
export function fastFilter(u: string, sp: PixSpec, p: Record<string, number | string>, v: V, w0: number, h0: number, k: number): string | null {
  const w = Math.round(w0),
    h = Math.round(h0),
    hd = Math.max(1, Math.min(2, h / 540)),
    c = (q: string) => {
      const x = v(q);
      return typeof x === 'number' ? x : 0;
    },
    m255 = (e: string, co: Co) => {
      const s = toExpr(sp, e, v, co),
        i = s.lastIndexOf(';');
      return s.slice(0, i + 1) + '255*clip(' + s.slice(i + 1) + ',0,1)';
    },
    con = (q: string) => lut(n4(255 * c(q + '_r')), n4(255 * c(q + '_g')), n4(255 * c(q + '_b')));
  if (sp.warp) return warp(sp, v, w, h);
  const X = sp.ex;
  if (u === 'zsh' && X)
    /* 光の筋（なめらかなので 1/4 で計算）を、色を付けて足す */
    return (
      `,format=gbrap,split[{t}a][{t}b];[{t}b]extractplanes=g,${down(4)}geq=lum='${m255(X.m, low(w, h))}'[{t}m0];` +
      up('m', 'a', 'c', 'bicubic') +
      `[{t}m]format=gbrap,${lut('val*' + n4(c('zshC_r')), 'val*' + n4(c('zshC_g')), 'val*' + n4(c('zshC_b')))}[{t}l];` +
      `[{t}c][{t}l]blend=c0_mode=addition:c1_mode=addition:c2_mode=addition:c3_mode=normal`
    );
  if (u === 'zsl' && X)
    return (
      `,format=gbrap,split=3[{t}a][{t}b][{t}l0];[{t}b]extractplanes=g,${down(hd)}geq=lum='${m255(X.m, low(w, h))}'[{t}m0];` +
      up('m', 'a', 'c', 'bicubic') +
      `[{t}m]format=gbrap[{t}n];[{t}l0]${con('zslC')}[{t}l];[{t}c][{t}l][{t}n]maskedmerge`
    );
  if (u === 'zht' && X) {
    const gray: Co = { ...CO, smp: (_i, x, y) => `(lum(${x}-0.5+{pad},${y}-0.5+{pad})/255)` },
      one = (s: string) => s.replace(/sqrt\(1-\(.*?cb\*?.*?\)\)|sqrt\(1-\([^)]*\)\)/, 'sqrt(1-R(px,py))'),
      s1: PixSpec = { ...sp, v: (sp.v || []).filter(([n]) => n !== 'cr' && n !== 'cg' && n !== 'cb').map(([n, e]) => [n, n === 'm' ? one(e) : e] as [string, string]) },
      e0 = toExpr(s1, 'm', v, gray),
      i = e0.lastIndexOf(';'),
      m = e0.slice(0, i + 1) + '255*(' + e0.slice(i + 1) + ')';
    const col = p.zhtT === 'c',
      lo = low(w, h),
      q = (n: string) => m255(n, lo);
    return (
      `,format=gbrap,split=3[{t}a][{t}b][{t}l0];[{t}b]${GRAY},geq=lum='${m}',format=gbrap[{t}n];[{t}a]${con('zhtB')}[{t}c];` +
      (col
        ? `[{t}l0]split[{t}l1][{t}l2];[{t}l2]${down(Math.max(1, Math.min(6, (+p.zhtL * k) / 3)), 'area')}format=gbrap,geq=r='${q('cr')}':g='${q('cg')}':b='${q('cb')}':a='alpha(X,Y)'[{t}l3];[{t}l3][{t}l1]scale2ref=flags=neighbor[{t}l4][{t}l5];[{t}l5][{t}l4]blend=all_mode=normal:c0_opacity=0:c1_opacity=0:c2_opacity=0[{t}l];`
        : `[{t}l0]${con('zhtA')}[{t}l];`) +
      `[{t}c][{t}l][{t}n]maskedmerge`
    );
  }
  if (u === 'zlk' && X) {
    const raw = isRaw(v, ['zlkA', 'zlkF']),
      g: Co = { ...CO, smp: () => (raw ? '(lum(X,Y)/255)' : '(val/255)') },
      s1: PixSpec = { ...sp, v: [['l', p.zlkT === 'w' ? '1-R(x,y)' : 'R(x,y)']] };
    return (
      `,format=gbrap,split=3[{t}a][{t}b][{t}c];[{t}b]${GRAY},${raw ? 'geq=lum' : 'lut=c0'}='255*(${toExpr(s1, X.m, v, g)})'[{t}m];` +
      `[{t}c]alphaextract,format=gray[{t}d];[{t}d][{t}m]blend=all_mode=multiply[{t}e];[{t}a][{t}e]alphamerge,format=gbrap`
    );
  }
  if (u === 'zdu') {
    const s = v('zduS'),
      l = (q: string) => `255*${n4(c('zduA_' + q))}+val*${n4(c('zduB_' + q) - c('zduA_' + q))}`,
      tone = `format=gbrap,${lut(l('r'), l('g'), l('b'))}`,
      head = `,format=gbrap,split[{t}a][{t}b];[{t}b]${GRAY},${tone}`;
    if (typeof s === 'number') {
      const o = n4(Math.max(0, Math.min(1, s / 100)));
      return `${head}[{t}l];[{t}l][{t}a]blend=all_mode=normal:c0_opacity=${o}:c1_opacity=${o}:c2_opacity=${o}:c3_opacity=0`;
    }
    /* 強さが動くとき：一色の小さな絵を、混ぜる割合に使う */
    return (
      `,format=gbrap,split=3[{t}a][{t}b][{t}o];[{t}o]extractplanes=g,scale=2:2:flags=neighbor,geq=lum='255*clip(${s ? s.raw : 1}/100,0,1)'[{t}m0];[{t}b]${GRAY},${tone}[{t}l0];` +
      up('m', 'a', 'c', 'neighbor') +
      `[{t}m]format=gbrap[{t}n];[{t}c]split[{t}d][{t}e];[{t}l0][{t}e]blend=all_mode=normal:c3_opacity=0[{t}l];[{t}d][{t}l][{t}n]maskedmerge`
    );
  }
  if (u === 'zgr' && X) {
    /* 粒 1 つを 1 画素で計算し、そのまま広げて、明るさの差として足す */
    const g = Math.max(1, +p.zgrL * k),
      s1: PixSpec = { ...sp, v: (sp.v || []).filter(([n]) => n !== 'gx' && n !== 'gy') },
      sub = (e: string) => e.replace(/gx/g, 'x').replace(/gy/g, 'y'),
      co: Co = { ...CO, x: `(X-floor({pad}/${n4(g)}))`, y: `(Y-floor({pad}/${n4(g)}))` },
      e = (q: string) => {
        const s = toExpr(s1, sub(X[q]), v, co),
          i = s.lastIndexOf(';');
        return s.slice(0, i + 1) + '128+255*(' + s.slice(i + 1) + ')';
      };
    return (
      `,format=gbrap,split[{t}a][{t}b];[{t}b]${p.zgrT === 'c' ? 'format=gbrp,' : 'extractplanes=g,'}${down(g)}geq=${p.zgrT === 'c' ? `r='${e('r')}':g='${e('g')}':b='${e('b')}'` : `lum='${e('r')}'`}[{t}m0];` +
      up('m', 'a', 'c', 'neighbor') +
      `[{t}m]format=gbrap[{t}n];[{t}c][{t}n]blend=c0_mode=grainmerge:c1_mode=grainmerge:c2_mode=grainmerge:c3_mode=normal`
    );
  }
  if (u === 'zgl' && X) {
    /* 1 行ごとに横へずらすだけなので、ずれは縦 1 列だけ計算する。横を 3 倍にした絵で動かして、1/3px まで合わせる */
    const O = 16384,
      co: Co = { ...CO, w: String(w), h: String(h) },
      row = (n: string) => {
        const s = toExpr(sp, X[n], v, co),
          i = s.lastIndexOf(';');
        return s.slice(0, i + 1) + `clip(${O}+3*(${s.slice(i + 1)}),0,32767)`;
      };
    let s = `,format=gbrap,premultiply=inplace=1,split=4[{t}a][{t}b][{t}c][{t}d];[{t}a]scale=iw*3:ih:flags=bilinear,split=3[{t}sr][{t}sg][{t}sb];`;
    s += `[{t}b]extractplanes=g,scale=2:ih:flags=neighbor,format=gray16,split=5[{t}r1][{t}g1][{t}b1][{t}y1][{t}n1];`;
    s += `[{t}c]extractplanes=g,split[{t}q0][{t}q1];[{t}q1]scale=iw:2:flags=neighbor,format=gray16,geq=lum='3*X+1'[{t}x1];`;
    s += `[{t}x1][{t}q0]scale2ref=flags=neighbor[{t}x2][{t}q2];[{t}x2]split=3[{t}xr][{t}xg][{t}xb];`;
    s += `[{t}y1]geq=lum='Y'[{t}y2];[{t}y2][{t}q2]scale2ref=flags=neighbor[{t}y3][{t}q3];[{t}y3]split=3[{t}yr][{t}yg][{t}yb];`;
    let q = 3;
    ['r', 'g', 'b'].forEach((n) => {
      s += `[{t}${n}1]geq=lum='${row(n)}'[{t}${n}2];[{t}${n}2][{t}q${q}]scale2ref=flags=neighbor[{t}${n}3][{t}q${q + 1}];`;
      s += `[{t}${n}3][{t}x${n}]blend=all_mode=addition,lut=c0='clip(val-${O},0,3*(${w}+2*{pad})-1)'[{t}${n}4];[{t}s${n}][{t}${n}4][{t}y${n}]remap[{t}${n}5];`;
      q++;
    });
    const ln = toExpr(sp, X.ln, v, co);
    s += `[{t}q${q}]nullsink;[{t}n1]format=gray,geq=lum='255*(${ln})'[{t}n2];[{t}n2][{t}d]scale2ref=flags=neighbor[{t}n3][{t}d2];[{t}d2]nullsink;[{t}n3]format=gbrap[{t}n4];`;
    s += '[{t}g5][{t}b5]blend=all_mode=normal:c1_opacity=0:c3_mode=lighten[{t}u];[{t}u][{t}r5]blend=all_mode=normal:c2_opacity=0:c3_mode=lighten[{t}v];';
    return s + '[{t}n4][{t}v]blend=c0_mode=multiply:c1_mode=multiply:c2_mode=multiply:c3_mode=normal:c3_opacity=0,unpremultiply=inplace=1';
  }
  return null;
}
