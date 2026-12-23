// 画素ごとに計算するエフェクトの式（変換は pix.ts）。値の意味は ui/fxNew.ts の一覧と同じ。
// spec：選んだ種類などから式を作る。derive：値から、式で使う値を先に計算する（式の中で何度も計算しないため）。
// pad：絵の外へはみ出す分（px。絵を縮めて置いているときだけ付ける）。
import type { PixSpec } from './pix';

export type Vals = Record<string, number | string>;
export interface PixFx {
  spec(p: Vals): PixSpec;
  derive?(p: Vals, w: number, h: number, k: number): Record<string, number>;
  pad?(p: Vals, w: number, h: number, k: number): number;
  /** 何もしなくても時間で動くか */
  moves?(p: Vals): boolean;
}
const LUM = '0.299*cr+0.587*cg+0.114*cb';
/** ずらした場所の色をそのまま使う形（m は濃さ） */
function warp(v: [string, string][], m = 'ins(sx,sy)'): PixSpec {
  const o = (c: string) => `${c}(sx,sy)*q`;
  return { pre: true, warp: m === '1' ? 'full' : 'cut', v: [...v, ['q', m]], r: o('R'), g: o('G'), b: o('B'), a: o('A') };
}
function hex(s: string | number): number[] {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(s)),
    v = m ? parseInt(m[1], 16) : 0xffffff;
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}
/** 色の値（#rrggbb）を、名前_r・_g・_b の 3 つの数にする */
export function colorVals(p: Vals): Record<string, number> {
  const o: Record<string, number> = {};
  Object.keys(p).forEach((n) => {
    if (typeof p[n] === 'string' && (p[n] as string)[0] === '#') {
      const c = hex(p[n]);
      o[n + '_r'] = c[0];
      o[n + '_g'] = c[1];
      o[n + '_b'] = c[2];
    }
  });
  return o;
}
const rad = (v: number | string) => (+v * Math.PI) / 180;

/* 射影変換：置いたあとの場所 → 元の絵の場所 */
const HOMO: PixSpec = warp([
  ['d', 'hg*x+hh*y+hi'],
  ['iz', '1/max(d,0.00001)'],
  ['sx', '(ha*x+hb*y+hc)*iz'],
  ['sy', '(hd*x+he*y+hf)*iz'],
], 'ins(sx,sy)*(d>0.00001)');
type M3 = number[];
function inv(m: M3): M3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
}
/** 逆変換を式の値にする。(rx, ry) は必ず絵の中に写る点（そこの割る数を 1 にそろえ、裏返りを防ぐ） */
function homoVals(m: M3, rx: number, ry: number): Record<string, number> {
  const v = inv(m),
    d = v[6] * rx + v[7] * ry + v[8],
    s = Math.abs(d) < 1e-9 ? 0 : 1 / d,
    n = ['ha', 'hb', 'hc', 'hd', 'he', 'hf', 'hg', 'hh', 'hi'],
    o: Record<string, number> = {};
  n.forEach((q, i) => (o[q] = v[i] * s));
  return o;
}

export const PIX: Record<string, PixFx> = {
  /* 3D 回転：絵を板と見て、縦の軸（Y）・横の軸（X）で回し、奥行きを付けて写す */
  z3d: {
    spec: () => HOMO,
    derive: (p, w, h) => {
      const ax = rad(p.z3dX),
        ay = rad(p.z3dY),
        f = Math.max(w, h) * Math.max(0.3, +p.z3dD / 100),
        cx = w / 2,
        cy = h / 2;
      /* 板の横・縦の向き */
      const u = [Math.cos(ay), Math.sin(ax) * Math.sin(ay), Math.cos(ax) * Math.sin(ay)],
        v = [0, Math.cos(ax), -Math.sin(ax)];
      const g = u[2],
        q = v[2];
      const m: M3 = [f * u[0] + cx * g, f * v[0] + cx * q, 0, f * u[1] + cy * g, f * v[1] + cy * q, 0, g, q, f];
      m[2] = -m[0] * cx - m[1] * cy + cx * f;
      m[5] = -m[3] * cx - m[4] * cy + cy * f;
      m[8] = f - g * cx - q * cy;
      return homoVals(m, cx, cy);
    },
    pad: (p, w, h) => Math.max(w, h) * 0.2,
  },
  /* 四隅の変形：4 つの角のずれ（%） */
  zcp: {
    spec: () => HOMO,
    derive: (p, w, h) => {
      const at = (i: number, x: number, y: number) => [x * w + (+p['zcp' + i + 'x'] / 100) * w, y * h + (+p['zcp' + i + 'y'] / 100) * h];
      const [x0, y0] = at(1, 0, 0),
        [x1, y1] = at(2, 1, 0),
        [x2, y2] = at(4, 1, 1),
        [x3, y3] = at(3, 0, 1);
      const a1 = x1 - x2,
        a2 = x3 - x2,
        a3 = x0 - x1 + x2 - x3,
        b1 = y1 - y2,
        b2 = y3 - y2,
        b3 = y0 - y1 + y2 - y3,
        dt = a1 * b2 - a2 * b1 || 1e-9,
        g = (a3 * b2 - a2 * b3) / dt,
        q = (a1 * b3 - a3 * b1) / dt;
      const m: M3 = [(x1 - x0 + g * x1) / w, (x3 - x0 + q * x3) / h, x0, (y1 - y0 + g * y1) / w, (y3 - y0 + q * y3) / h, y0, g / w, q / h, 1];
      const e = m[6] * (w / 2) + m[7] * (h / 2) + 1;
      return homoVals(m, (m[0] * (w / 2) + m[1] * (h / 2) + m[2]) / e, (m[3] * (w / 2) + m[4] * (h / 2) + m[5]) / e);
    },
    pad: (p, w, h) => {
      let m = 0;
      for (let i = 1; i <= 4; i++) m = Math.max(m, (Math.abs(+p['zcp' + i + 'x']) / 100) * w, (Math.abs(+p['zcp' + i + 'y']) / 100) * h);
      return Math.min(m, Math.max(w, h) * 0.5);
    },
  },
  /* 波打ち */
  zwv: {
    spec: (p) =>
      warp([
        ['am', 'zwvA*k*mix(1,clamp(x/w,0,1),zwvF/100)'],
        ['sx', p.zwvD === 'v' ? 'x' : 'x-am*sin(2*PI*(y/(zwvL*k)-zwvS*t))'],
        ['sy', p.zwvD === 'h' ? 'y' : 'y-am*sin(2*PI*(x/(zwvL*k)-zwvS*t))'],
      ]),
    pad: (p, w, h, k) => +p.zwvA * k + 2,
    moves: (p) => +p.zwvS !== 0,
  },
  /* 渦巻き */
  zsw: {
    spec: () =>
      warp([
        ['dx', 'x-w*(0.5+zswX/100)'],
        ['dy', 'y-h*(0.5+zswY/100)'],
        ['f', 'clamp(1-hypot(dx,dy)/(max(1,zswR/100*max(w,h)/2)),0,1)'],
        ['an', 'zswA*PI/180*f*f'],
        ['cn', 'cos(an)'],
        ['sn', 'sin(an)'],
        ['sx', 'x-dx+dx*cn+dy*sn'],
        ['sy', 'y-dy-dx*sn+dy*cn'],
      ]),
  },
  /* 魚眼・レンズ：＋でふくらみ、−でへこむ */
  zfe: {
    spec: () =>
      warp([
        ['dx', 'x-w*(0.5+zfeX/100)'],
        ['dy', 'y-h*(0.5+zfeY/100)'],
        ['f', 'pow(clamp(hypot(dx,dy)/(max(1,zfeR/100*max(w,h)/2)),0.001,1),zfeA/100*0.8)'],
        ['sx', 'x-dx+dx*f'],
        ['sy', 'y-dy+dy*f'],
      ]),
  },
  /* ゆらぎ変形：向きと速さの違う波を重ねて、不規則にゆがめる */
  ztb: {
    spec: () =>
      warp([
        ['g', '2*PI/(ztbL*k)'],
        ['u', 'x*g'],
        ['v', 'y*g'],
        ['n', '2*PI*ztbS*t'],
        ['e', 'ztbE*1.7'],
        ['sx', 'x+ztbA*k*0.5*(sin(v+0.6*u+n+e)+0.6*sin(2.3*v-1.1*u-1.4*n+2.1*e)+0.4*sin(3.7*v+2.9*u+0.7*n+3.3*e))'],
        ['sy', 'y+ztbA*k*0.5*(sin(u-0.5*v+0.8*n+1.3*e)+0.6*sin(2.1*u+1.3*v-1.2*n+2.7*e)+0.4*sin(4.1*u-2.7*v+0.9*n+4.1*e))'],
      ]),
    pad: (p, w, h, k) => +p.ztbA * k + 2,
    moves: (p) => +p.ztbS !== 0,
  },
  /* ミラー・万華鏡 */
  zmr: {
    spec: (p) => {
      const m = p.zmrT,
        v: [string, string][] = [
          ['ex', 'w*(0.5+zmrX/100)'],
          ['ey', 'h*(0.5+zmrY/100)'],
        ];
      if (m === 'kal')
        v.push(
          ['dx', 'x-ex'],
          ['dy', 'y-ey'],
          ['rr', 'hypot(dx,dy)'],
          ['sg', '2*PI/max(2,floor(zmrN+0.5))'],
          ['an', 'abs(mod(atan2(dy,dx)-zmrA*PI/180,sg)-sg/2)+zmrA*PI/180'],
          ['px', 'ex+rr*cos(an)'],
          ['py', 'ey+rr*sin(an)'],
        );
      else
        v.push(
          ['px', m === 'l' || m === 'q' ? 'ex-abs(x-ex)' : m === 'r' ? 'ex+abs(x-ex)' : 'x'],
          ['py', m === 'u' || m === 'q' ? 'ey-abs(y-ey)' : m === 'd' ? 'ey+abs(y-ey)' : 'y'],
        );
      /* 絵の外は、折り返した絵で埋める */
      v.push(['sx', 'w-abs(mod(px,2*w)-w)'], ['sy', 'h-abs(mod(py,2*h)-h)']);
      return warp(v, '1');
    },
  },
  /* 光の反射：光の筋が通る。速さがあれば、くり返し通る */
  zsh: {
    spec: () => {
      const o = (c: string, q: string) => `${c}(x,y)+zshC_${q}*g*a0`;
      return {
        pre: true,
        v: [
          ['a0', 'A(x,y)'],
          ['cn', 'cos(zshA*PI/180)'],
          ['sn', 'sin(zshA*PI/180)'],
          ['d', '((x-w/2)*cn+(y-h/2)*sn)/(w*abs(cn)+h*abs(sn))+0.5'],
          ['bw', 'max(0.005,zshW/100)'],
          ['ps', 'if(zshS>0.0001,mod(zshS*t+zshP/100,1),zshP/100)*(1+2*bw)-bw'],
          ['g', 'zshO/100*ss(1-abs(d-ps)/bw)'],
        ],
        r: o('R', 'r'),
        g: o('G', 'g'),
        b: o('B', 'b'),
        a: 'a0',
        ex: { m: 'g' },
      };
    },
    moves: (p) => +p.zshS > 0,
  },
  /* グリッチ・VHS */
  zgl: {
    spec: (p) => {
      const vhs = p.zglT === 'vhs';
      const v: [string, string][] = vhs
        ? [
            ['q', 'mod(floor(t*24),97)'],
            ['bp', 'fract(t*0.13)*1.3*h'],
            /* 下から上へ流れる乱れの帯と、横のふるえ */
            ['bn', 'ss(1-abs(y-h*1.15+bp)/(0.09*h))*zglF/100'],
            ['of', 'zglA*k*(0.1*sin(y/(37*k)+t*9)*sin(y/(171*k)-t*2.3)+bn*(hash(mod(floor(y/(3*k)),499)+q*7)-0.2))'],
          ]
        : [
            ['q', 'mod(floor(t*12),97)'],
            ['i', 'mod(floor(y/(zglB*k)+hash(q*3+1)),499)'],
            ['on', '(hash(q+0.5)<0.35+zglF/150)*(hash(i*3+q*7)<zglF/100)'],
            ['of', 'zglA*k*on*(2*hash(i*5+q*11+2)-1)'],
          ];
      v.push(
        ['sx', 'x-of'],
        ['cs', vhs ? 'zglC*k' : 'zglC*k*(0.25+1.5*on)'],
        ['ln', '1-zglN/100*(0.5+0.5*cos(2*PI*y/(4*k)))'],
      );
      const sc = (c: string, x: string) => `${c}(${x},y)*ln`;
      return { pre: true, v, ex: { r: '0-of-cs', g: '0-of', b: 'cs-of', ln: 'ln' }, r: sc('R', 'sx-cs'), g: sc('G', 'sx'), b: sc('B', 'sx+cs'), a: 'max(A(sx,y),max(A(sx-cs,y),A(sx+cs,y)))' };
    },
    moves: () => true,
  },
  /* 2 色グラデーション */
  zdu: {
    spec: () => {
      const o = (c: string, q: string) => `mix(${c},mix(zduA_${q},zduB_${q},l),zduS/100)`;
      return { v: [['cr', 'R(x,y)'], ['cg', 'G(x,y)'], ['cb', 'B(x,y)'], ['l', LUM]], r: o('cr', 'r'), g: o('cg', 'g'), b: o('cb', 'b'), a: 'A(x,y)' };
    },
  },
  /* フィルムグレイン */
  zgr: {
    spec: (p) => {
      const e = (i: number) => `zgrS/100*0.9*(fract(437.585*sin(6.2831853*fract(gx*0.7548777+gy*0.5698403+fr*0.3819+${p.zgrT === 'c' ? i * 0.271 : 0})))-0.5)`,
        n = (c: string, i: number) => `${c}(x,y)+${e(i)}`;
      return {
        v: [['gx', 'floor(x/max(1,zgrL*k))'], ['gy', 'floor(y/max(1,zgrL*k))'], ['fr', 'mod(floor(t*24),97)']],
        r: n('R', 0),
        g: n('G', 1),
        b: n('B', 2),
        ex: { r: e(0), g: e(1), b: e(2) },
        a: 'A(x,y)',
      };
    },
    moves: () => true,
  },
  /* ハーフトーン */
  zht: {
    spec: (p) => {
      const col = p.zhtT === 'c';
      const o = (c: string, q: string) => `mix(zhtB_${q},${col ? c : 'zhtA_' + q},m)`;
      return {
        v: [
          ['cn', 'cos(zhtA0*PI/180)'],
          ['sn', 'sin(zhtA0*PI/180)'],
          ['s', 'max(2,zhtL*k)'],
          ['u', '(x*cn+y*sn)/s'],
          ['v', '(y*cn-x*sn)/s'],
          ['cu', '(floor(u)+0.5)*s'],
          ['cv', '(floor(v)+0.5)*s'],
          ['px', 'clamp(cu*cn-cv*sn,0.5,w-0.5)'],
          ['py', 'clamp(cu*sn+cv*cn,0.5,h-0.5)'],
          ['cr', 'R(px,py)'],
          ['cg', 'G(px,py)'],
          ['cb', 'B(px,py)'],
          ['m', `clamp((sqrt(1-(${LUM}))*0.72-hypot(fract(u)-0.5,fract(v)-0.5))*s+0.5,0,1)`],
        ],
        r: o('cr', 'r'),
        g: o('cg', 'g'),
        b: o('cb', 'b'),
        a: 'A(x,y)',
        ex: { m: 'm' },
      };
    },
  },
  /* 輝度キー */
  zlk: {
    spec: (p) => ({
      v: [['cr', 'R(x,y)'], ['cg', 'G(x,y)'], ['cb', 'B(x,y)'], ['l', p.zlkT === 'w' ? `1-(${LUM})` : LUM]],
      r: 'cr',
      g: 'cg',
      b: 'cb',
      a: 'A(x,y)*ss((l-zlkA/100)/max(0.004,zlkF/100))',
      ex: { m: 'ss((l-zlkA/100)/max(0.004,zlkF/100))' },
    }),
  },
  /* 集中線・スピード線 */
  zsl: {
    spec: (p) => {
      const v: [string, string][] =
        p.zslT === 'line'
          ? [
              ['cn', 'cos(zslA*PI/180)'],
              ['sn', 'sin(zslA*PI/180)'],
              ['u', '(x-w/2)*cn+(y-h/2)*sn'],
              ['z', '((y-h/2)*cn-(x-w/2)*sn)/hypot(w,h)+0.5'],
              ['j', 'z*floor(zslN)'],
              ['i', 'floor(j)+mod(floor(t*zslS),97)*7'],
              ['ed', 'abs(u)/(hypot(w,h)/2)-(zslW/100+0.5*(hash(i)-0.3))'],
              ['m', 'clamp((clamp(ed*3,0,1)*zslB/100*(0.2+0.8*hash(i*3+1))-abs(fract(j)-0.5)*2)*hypot(w,h)/zslN*0.5+0.5,0,1)*(ed>0)'],
            ]
          : [
              ['dx', 'x-w*(0.5+zslX/100)'],
              ['dy', 'y-h*(0.5+zslY/100)'],
              ['rr', 'hypot(dx/w,dy/h)*1.4142'],
              ['j', '(atan2(dy,dx)/(2*PI)+0.5)*floor(zslN)'],
              ['i', 'floor(j)+mod(floor(t*zslS),97)*7'],
              ['ed', 'rr-(zslW/100+0.35*(hash(i)-0.3))'],
              ['m', 'clamp((clamp(ed*2,0,1)*zslB/100*(0.2+0.8*hash(i*3+1))-abs(fract(j)-0.5)*2)*hypot(dx,dy)*PI/zslN+0.5,0,1)*(ed>0)'],
            ];
      const o = (c: string, q: string) => `mix(${c}(x,y),zslC_${q},m)`;
      return { v, r: o('R', 'r'), g: o('G', 'g'), b: o('B', 'b'), a: 'A(x,y)', ex: { m: 'm' } };
    },
    moves: (p) => +p.zslS > 0,
  },
};
