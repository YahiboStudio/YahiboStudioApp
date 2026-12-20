// テロップのスタイル（文字の色・ふち・グラデーション・光・影）。テロップタブの「スタイル」に一覧で出す。
// 選んだスタイルはテロップのクリップに look として持たせ、プレビュー・書き出しの両方で同じ描き方をする（engine.ts の drawTitle）。

/** ふち：[色, 太さ（文字の大きさに対する割合）] */
export type Stroke = [string, number];

export interface TitleLook {
  /** 文字の色（fill2 があれば、上から下へのグラデーション） */
  fill: string;
  fill2?: string;
  /** ふち（太いものから順に、外側に描く） */
  strokes?: Stroke[];
  /** 影：[色, ぼかし, 横のずれ, 縦のずれ]（大きさは文字の大きさに対する割合） */
  shadow?: [string, number, number, number];
  /** 光：[色, ぼかし] */
  glow?: [string, number];
  /** 上から下へのグラデーション（いくつもの色）：[位置 0〜1, 色]。あれば fill・fill2 より優先 */
  stops?: [number, string][];
  /** メタリック：fill の色から、金属のように見えるグラデーションを作る（色を変えても同じ感じになる） */
  metal?: boolean;
  /** 斜め（横へのずらし。-0.2 なら右へ傾く斜体） */
  slant?: number;
  /** ニュース風の帯（文字の後ろに敷く）。k：形、c・c2：色、label：帯の横に出す札の文字 */
  news?: { k: string; c: string; c2?: string; label?: string };
}

export interface TitlePreset {
  id: string;
  name: string;
  look: TitleLook;
  /** このスタイルで使うフォント（あれば、付けたときにテロップのフォントも変える） */
  font?: string;
  /** テロップのタブの分類（なければ「標準テキストスタイル」） */
  cat?: string;
  /** 付けたときの置き場所（テロップの st。name＝左下、tl＝左上） */
  st?: string;
}

const COLORS: [string, string][] = [
  ['白', '#ffffff'], ['黄', '#ffe14d'], ['ピンク', '#ff6fb5'], ['赤', '#ff4040'], ['オレンジ', '#ff9a3c'],
  ['緑', '#4fdc78'], ['水色', '#4dd8ff'], ['青', '#4a7dff'], ['紫', '#b06bff'],
];

/** 白と混ぜて明るくした色（グラデーションの上側） */
function lighten(hex: string, k = 0.6): string {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const m = (v: number) => Math.round(v + (255 - v) * k).toString(16).padStart(2, '0');
  return '#' + m(r) + m(g) + m(b);
}
/** 黒と混ぜて暗くした色 */
function darken(hex: string, k = 0.55): string {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const m = (v: number) => Math.round(v * (1 - k)).toString(16).padStart(2, '0');
  return '#' + m(r) + m(g) + m(b);
}

/* メタリックの色（金・銀・赤・紫・青・緑・黄） */
const METAL: [string, string][] = [
  ['金', '#c9922b'], ['銀', '#9a9ea4'], ['赤', '#d81e1e'], ['紫', '#b52fd6'], ['青', '#2b5fd9'], ['緑', '#27c23a'], ['黄', '#d9cf1f'],
];
/** 金属のように見えるグラデーション：上は明るく、真ん中で一度暗くなり、下でまた少し明るくなる */
function metalStops(c: string): [number, string][] {
  return [[0, lighten(c, 0.75)], [0.44, lighten(c, 0.25)], [0.5, darken(c, 0.45)], [0.7, darken(c, 0.1)], [1, lighten(c, 0.5)]];
}
/* 明朝・白ふち（オレンジ・ピンク・紫・青・緑・黄・白）と、そのグラデーション */
const SERIF: [string, string][] = [
  ['オレンジ', '#ff7a1a'], ['ピンク', '#ff2d8a'], ['紫', '#8a35e8'], ['青', '#1f6bff'], ['緑', '#22b52a'], ['黄', '#ffd600'], ['白', '#ffffff'],
];
const serifLook = (c: string, grad: boolean): TitleLook => {
  const white = c === '#ffffff';
  return {
    fill: grad ? lighten(c, white ? 0 : 0.6) : c,
    fill2: grad ? (white ? '#b9bec6' : darken(c, 0.12)) : undefined,
    strokes: [[white ? '#7d8087' : '#ffffff', white ? 0.22 : 0.11]] as Stroke[],
    shadow: ['rgba(0,0,0,.65)', 0.1, 0.05, 0.07],
  };
};
const pick = (names: string[]) => COLORS.filter((c) => names.includes(c[0]));
const ROW = ['白', '黄', 'ピンク', '赤', '緑', '水色', '青'];
const ROW2 = ['黄', 'ピンク', 'オレンジ', '赤', '緑', '水色', '紫'];

/** スタイルの一覧（7色 × 6種類） */
export const TITLE_PRESETS: TitlePreset[] = [
  /* テキスト＋：ふちも影もない白い文字（エフェクトページで縁取り・シャドー・グラデーションなどを付ける） */
  { id: 'plus', name: 'テキスト＋', look: { fill: '#ffffff' } },
  ...pick(ROW).map(([n, c]) => ({ id: 'edge-' + n, name: n + '・黒ふち', look: { fill: c, strokes: [['#111111', 0.24]] as Stroke[] } })),
  ...pick(ROW2).map(([n, c]) => ({ id: 'double-' + n, name: n + '・二重ふち', look: { fill: c, strokes: [['#ffffff', 0.1], ['#151515', 0.28]] as Stroke[] } })),
  ...pick(ROW2).map(([n, c]) => ({ id: 'white-' + n, name: '白・' + n + 'ふち', look: { fill: '#ffffff', strokes: [[c, 0.24], [darken(c), 0.38]] as Stroke[] } })),
  ...pick(ROW2).map(([n, c]) => ({ id: 'grad-' + n, name: n + '・グラデーション', look: { fill: lighten(c), fill2: c, strokes: [['#ffffff', 0.08], ['#202020', 0.24]] as Stroke[] } })),
  ...pick(ROW2).map(([n, c]) => ({ id: 'glow-' + n, name: n + '・光る', look: { fill: '#ffffff', strokes: [[c, 0.1]] as Stroke[], glow: [c, 0.55] as [string, number] } })),
  ...SERIF.map(([n, c]) => ({ id: 'serif-' + n, name: n + '・明朝白ふち', font: 'mincho', look: serifLook(c, false) })),
  ...SERIF.map(([n, c]) => ({ id: 'serifg-' + n, name: n + '・明朝グラデーション', font: 'mincho', look: serifLook(c, true) })),
  /* メタリック：光って見える何色ものグラデーション、黒い細ふちと白い太ふち、斜体 */
  ...METAL.map(([n, c]) => ({ id: 'metal-' + n, name: n + '・メタリック', look: { fill: c, metal: true, slant: -0.18, strokes: [['#ffffff', 0.24], ['#1a1a1a', 0.12]] as Stroke[], shadow: ['rgba(0,0,0,.45)', 0.06, 0.03, 0.05] as [string, number, number, number] } })),
  ...pick(ROW).map(([n, c]) => ({ id: 'shadow-' + n, name: n + '・影', look: { fill: c, strokes: [['#000000', 0.12]] as Stroke[], shadow: ['rgba(0,0,0,.85)', 0.18, 0.07, 0.09] as [string, number, number, number] } })),
  /* ニュース風：文字の後ろに帯を敷く（drawNews） */
  ...([
    ['news-red', 'ニュース・赤帯', { k: 'red', c: '#c8102e', c2: '#ffffff' }, '#ffffff'],
    ['news-navy', 'ニュース・紺帯', { k: 'navy', c: '#0d2147', c2: '#d4a72c' }, '#ffffff'],
    ['news-flash', 'ニュース・速報', { k: 'flash', c: '#101c33', c2: '#e0201b', label: '速報' }, '#ffffff'],
    ['news-white', 'ニュース・白帯', { k: 'white', c: '#ffffff', c2: '#d81e2c' }, '#10203a'],
    ['news-grad', 'ニュース・グラデーション帯', { k: 'grad', c: '#1554c0' }, '#ffffff'],
    ['news-two', 'ニュース・見出し付き', { k: 'two', c: '#202833', c2: '#e23b3b' }, '#ffffff'],
    ['news-slant', 'ニュース・斜め帯', { k: 'slant', c: '#ff7a00', c2: '#141414' }, '#ffffff'],
    ['news-live', 'ニュース・中継', { k: 'live', c: '#111111', c2: '#e0201b', label: 'LIVE' }, '#ffffff'],
    ['news-yellow', 'ニュース・黄色帯', { k: 'yellow', c: '#ffd400', c2: '#111111' }, '#111111'],
    ['news-wide', 'ニュース・横いっぱい', { k: 'wide', c: '#080e1c', c2: '#2f8cff' }, '#ffffff'],
  ] as [string, string, TitleLook['news'], string][]).map(([id, name, n, fill]) => ({ id, name, cat: 'ニュース風', font: 'gothic', st: 'name', look: { fill, news: n } as TitleLook })),
];

/** クリップで変えた帯の色・札の文字（nwC・nwC2・nwL）を重ねた帯 */
export function newsOf(n: NonNullable<TitleLook['news']>, o: { nwC?: string; nwC2?: string; nwL?: string }): NonNullable<TitleLook['news']> {
  const r = Object.assign({}, n);
  if (o.nwC) r.c = o.nwC;
  if (o.nwC2) r.c2 = o.nwC2;
  if (o.nwL != null && n.label != null) r.label = o.nwL;
  return r;
}
/** ニュース風の帯を描く。r：文字の範囲 [x, y, 幅, 高さ]（px）、fs：文字の大きさ、W：画面の幅 */
export function drawNews(cx: CanvasRenderingContext2D, r: number[], fs: number, n: NonNullable<TitleLook['news']>, W: number): void {
  const p = fs * 0.5, x = r[0] - p * 1.5, y = r[1] - p * 0.75, w = r[2] + p * 3, h = r[3] + p * 1.5, c2 = n.c2 || '#ffffff';
  const label = (txt: string, lx: number, ly: number, lh: number, bg: string, right: boolean) => {
    cx.save(); cx.font = '800 ' + Math.round(lh * 0.62) + 'px "Noto Sans JP","Noto Sans JP Variable",sans-serif';
    const lw = cx.measureText(txt).width + lh * 0.7, x0 = right ? lx - lw : lx;
    cx.fillStyle = bg; cx.fillRect(x0, ly, lw, lh); cx.fillStyle = '#ffffff'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(txt, x0 + lw / 2, ly + lh / 2 + lh * 0.03); cx.restore();
  };
  cx.save();
  switch (n.k) {
    case 'red': cx.fillStyle = n.c; cx.fillRect(x, y, w, h); cx.fillStyle = c2; cx.fillRect(x, y - fs * 0.07, w, fs * 0.04); cx.fillRect(x, y + h + fs * 0.03, w, fs * 0.04); break;
    case 'navy': cx.fillStyle = n.c; cx.fillRect(x, y, w, h); cx.fillStyle = c2; cx.fillRect(x, y, fs * 0.22, h); break;
    case 'flash': cx.fillStyle = n.c; cx.fillRect(x, y, w, h); cx.fillStyle = c2; cx.fillRect(x, y + h - fs * 0.06, w, fs * 0.06); label(n.label || '', x, y - h * 0.68, h * 0.68, c2, false); break;
    case 'white': cx.fillStyle = n.c; cx.fillRect(x, y, w, h); cx.fillStyle = c2; cx.fillRect(x - fs * 0.45, y, fs * 0.45, h); break;
    case 'grad': { const g = cx.createLinearGradient(x, 0, x + w * 1.3, 0); g.addColorStop(0, n.c); g.addColorStop(0.7, n.c); g.addColorStop(1, 'rgba(0,0,0,0)'); cx.fillStyle = g; cx.fillRect(x, y, w * 1.3, h); break; }
    case 'two': cx.fillStyle = n.c; cx.fillRect(x, y, w, h); cx.fillStyle = c2; cx.fillRect(x, y - fs * 0.22, Math.max(w * 0.4, fs * 2), fs * 0.22); break;
    case 'slant': { const k = h * 0.35; cx.fillStyle = c2; cx.beginPath(); cx.moveTo(x + k + fs * 0.12, y + fs * 0.12); cx.lineTo(x + w + k + fs * 0.12, y + fs * 0.12); cx.lineTo(x + w + fs * 0.12, y + h + fs * 0.12); cx.lineTo(x + fs * 0.12, y + h + fs * 0.12); cx.closePath(); cx.fill();
      cx.fillStyle = n.c; cx.beginPath(); cx.moveTo(x + k, y); cx.lineTo(x + w + k, y); cx.lineTo(x + w, y + h); cx.lineTo(x, y + h); cx.closePath(); cx.fill(); break; }
    case 'live': cx.save(); cx.globalAlpha *= 0.68; cx.fillStyle = n.c; cx.fillRect(x, y, w, h); cx.restore(); label(n.label || '', x, y - h * 0.5, h * 0.5, c2, false); break;
    case 'yellow': cx.fillStyle = n.c; cx.fillRect(x, y, w, h); cx.fillStyle = c2; cx.fillRect(x, y + h - fs * 0.06, w, fs * 0.06); break;
    case 'wide': cx.save(); cx.globalAlpha *= 0.72; cx.fillStyle = n.c; cx.fillRect(0, y, W, h); cx.restore(); cx.fillStyle = c2; cx.fillRect(0, y, W, fs * 0.05); break;
  }
  cx.restore();
}

/** テロップのクリップにスタイルを付ける（見た目と、ニュース風なら置き場所。帯の色は戻す） */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyPreset(c: any, pr: TitlePreset): void {
  c.look = JSON.parse(JSON.stringify(pr.look));
  c.lookId = pr.id;
  delete c.nwC;
  delete c.nwC2;
  if (pr.st) {
    c.st = pr.st;
    if (!(c.kf && c.kf.x && c.kf.x.length)) c.x = 0;
    if (!(c.kf && c.kf.y && c.kf.y.length)) c.y = 0;
  }
}
export function presetById(id: string | undefined): TitlePreset | undefined {
  return TITLE_PRESETS.find((p) => p.id === id);
}

/** 1行の文字をスタイルで描く。x・y は文字の基準点（textAlign・textBaseline は呼ぶ側で決める）、fs は文字の大きさ（px） */
export function drawLookText(cx: CanvasRenderingContext2D, text: string, x: number, y: number, fs: number, look: TitleLook, bold = 0): void {
  cx.save();
  /* 太字（bold：太らせる幅 px）：ふちも同じだけ太くし、塗りの色で文字の輪郭をなぞる */
  const bw = bold > 0 ? bold : 0;
  /* 斜体：文字の基準点を中心に、横へずらす */
  if (look.slant) {
    cx.translate(x, y);
    cx.transform(1, 0, look.slant, 1, 0, 0);
    x = 0;
    y = 0;
  }
  cx.lineJoin = 'round';
  cx.miterLimit = 2;
  const strokes = (look.strokes || []).slice().sort((a, b) => b[1] - a[1]);
  const shadow = () => {
    if (!look.shadow) return;
    const [c, blur, dx, dy] = look.shadow;
    cx.shadowColor = c;
    cx.shadowBlur = blur * fs;
    cx.shadowOffsetX = dx * fs;
    cx.shadowOffsetY = dy * fs;
  };
  const noShadow = () => {
    cx.shadowColor = 'transparent';
    cx.shadowBlur = 0;
    cx.shadowOffsetX = 0;
    cx.shadowOffsetY = 0;
  };
  // 影はいちばん外側のものにだけ付ける
  shadow();
  strokes.forEach((s, i) => {
    cx.lineWidth = s[1] * fs + bw;
    cx.strokeStyle = s[0];
    cx.strokeText(text, x, y);
    if (i === 0) noShadow();
  });
  if (!strokes.length) shadow();
  if (look.glow) {
    cx.shadowColor = look.glow[0];
    cx.shadowBlur = look.glow[1] * fs;
    cx.fillStyle = look.glow[0];
    cx.fillText(text, x, y);
    cx.fillText(text, x, y);
    noShadow();
  }
  let fill: string | CanvasGradient = look.fill;
  const stops = look.metal && /^#[0-9a-f]{6}$/i.test(look.fill) ? metalStops(look.fill) : look.stops;
  if (stops && stops.length) {
    const g = cx.createLinearGradient(0, y - fs * 0.5, 0, y + fs * 0.5);
    stops.forEach((st) => g.addColorStop(Math.max(0, Math.min(1, st[0])), st[1]));
    fill = g;
  } else if (look.fill2) {
    const g = cx.createLinearGradient(0, y - fs * 0.5, 0, y + fs * 0.5);
    g.addColorStop(0, look.fill);
    g.addColorStop(1, look.fill2);
    fill = g;
  }
  cx.fillStyle = fill;
  if (bw) { cx.lineWidth = bw; cx.strokeStyle = fill; cx.strokeText(text, x, y); }
  cx.fillText(text, x, y);
  cx.restore();
}

/* 一覧に出す「あア」の見本（画像にして使い回す）。
   フォントは、スタイルが持っていればそれ、なければ選んでいるテロップのフォント（font・weight）。
   フォントがまだ読み込まれていなければ、読み込めたら描き直す（それまでは覚えない） */
const thumbs: Record<string, string> = {};
const fontReady: Record<string, boolean> = {};
export function presetThumb(p: TitlePreset, font?: string, weight?: number): string {
  const fid = p.font || font || 'gothic', fw = p.font ? undefined : weight, key = p.id + '|' + fid + '|' + (fw || '');
  if (thumbs[key]) return thumbs[key];
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const cx = c.getContext('2d');
  if (!cx) return '';
  const fs = 70, fk = fid + '/' + (fw || '');
  if (!fontReady[fk]) {
    let p0: Promise<unknown> = Promise.resolve();
    try { if (document.fonts) p0 = document.fonts.load(titleFont(fid, fw, 40), 'あアAa'); } catch (e) { /* 読み込めなくても描く */ }
    p0.then(() => { if (!fontReady[fk]) { fontReady[fk] = true; if (thumbHook) thumbHook(); } }).catch(() => { fontReady[fk] = true; });
  }
  cx.font = titleFont(fid, fw, fs);
  cx.textAlign = 'center';
  cx.textBaseline = 'middle';
  if (p.look.news) {
    /* ニュース風：黒い画面の見本の上に、付けたときと同じ場所（左下）に帯を置く */
    cx.fillStyle = '#000000'; cx.fillRect(0, 0, 256, 160);
    const f2 = 26, tx = 26, ty = p.st === 'tl' ? 46 : 128;
    cx.font = titleFont(fid, fw, f2); cx.textAlign = 'left';
    const m = cx.measureText('あアテロップ').width;
    drawNews(cx, [tx, ty - f2 * 0.5, m, f2], f2, p.look.news, 256);
    drawLookText(cx, 'あアテロップ', tx, ty, f2, p.look);
  } else drawLookText(cx, 'あア', 128, 82, fs, p.look);
  const url = c.toDataURL('image/png');
  if (fontReady[fk]) thumbs[key] = url;
  return url;
}
let thumbHook: (() => void) | null = null;
/** 見本のフォントが読み込めたときに呼ぶもの（画面の描き直し） */
export function setThumbHook(fn: () => void): void { thumbHook = fn; }
/** 日本語のフォントが読み込まれたら、見本を描き直すために捨てる */
export function clearThumbs(): void {
  for (const k of Object.keys(thumbs)) delete thumbs[k];
}

/* ---------- フォント ----------
   デスクトップ版は同梱（src/main.ts で Fontsource を読み込む）、ブラウザ版は Google Fonts（web.html）。
   名前（family）はどちらも同じ。ゴシック（Noto Sans JP）だけは太さを変えられる */
export interface TitleFont {
  id: string;
  name: string;
  family: string;
  /** 太さが決まっているフォントの太さ。ないもの（ゴシック）は選べる */
  weight?: number;
  /** 選ぶ欄の分類 */
  cat?: string;
}
export const TITLE_FONTS: TitleFont[] = [
  { id: 'gothic', name: 'ゴシック（Noto Sans JP）', family: '"Noto Sans JP","Noto Sans JP Variable"', cat: 'ゴシック' },
  { id: 'mincho', name: '明朝（Noto Serif JP）', family: '"Noto Serif JP"', weight: 700, cat: '明朝' },
  { id: 'maru', name: '丸ゴシック（M PLUS Rounded 1c）', family: '"M PLUS Rounded 1c"', weight: 800, cat: '丸ゴシック' },
  { id: 'dela', name: '極太（Dela Gothic One）', family: '"Dela Gothic One"', weight: 400, cat: 'デザイン' },
  { id: 'pop', name: 'ポップ（Mochiy Pop One）', family: '"Mochiy Pop One"', weight: 400, cat: 'デザイン' },
  { id: 'hand', name: '手書き風（Yusei Magic）', family: '"Yusei Magic"', weight: 400, cat: '手書き風' },
  { id: 'dot', name: 'ドット（DotGothic16）', family: '"DotGothic16"', weight: 400, cat: 'デザイン' },
  { id: 'zenkaku', name: 'Zen 角ゴシック（Zen Kaku Gothic New）', family: '"Zen Kaku Gothic New"', weight: 700, cat: 'ゴシック' },
  { id: 'bizud', name: 'BIZ UD ゴシック（BIZ UDPGothic）', family: '"BIZ UDPGothic"', weight: 700, cat: 'ゴシック' },
  { id: 'murecho', name: 'ムレチョ（Murecho）', family: '"Murecho"', weight: 700, cat: 'ゴシック' },
  { id: 'shippori', name: 'しっぽり明朝（Shippori Mincho）', family: '"Shippori Mincho"', weight: 700, cat: '明朝' },
  { id: 'zenold', name: 'Zen オールド明朝（Zen Old Mincho）', family: '"Zen Old Mincho"', weight: 700, cat: '明朝' },
  { id: 'zenmaru', name: 'Zen 丸ゴシック（Zen Maru Gothic）', family: '"Zen Maru Gothic"', weight: 700, cat: '丸ゴシック' },
  { id: 'kiwi', name: 'キウイ丸（Kiwi Maru）', family: '"Kiwi Maru"', weight: 500, cat: '丸ゴシック' },
  { id: 'reggae', name: 'レゲエ（Reggae One）', family: '"Reggae One"', weight: 400, cat: 'デザイン' },
  { id: 'rocknroll', name: 'ロックンロール（RocknRoll One）', family: '"RocknRoll One"', weight: 400, cat: 'デザイン' },
  { id: 'rampart', name: '立体（Rampart One）', family: '"Rampart One"', weight: 400, cat: 'デザイン' },
  { id: 'antique', name: 'アンチック（Zen Antique）', family: '"Zen Antique"', weight: 400, cat: 'デザイン' },
  { id: 'decol', name: 'デコール（Kaisei Decol）', family: '"Kaisei Decol"', weight: 700, cat: 'デザイン' },
  { id: 'klee', name: 'クレー（Klee One）', family: '"Klee One"', weight: 600, cat: '手書き風' },
  { id: 'yomogi', name: 'よもぎ（Yomogi）', family: '"Yomogi"', weight: 400, cat: '手書き風' },
  { id: 'hachimaru', name: 'はちまるポップ（Hachi Maru Pop）', family: '"Hachi Maru Pop"', weight: 400, cat: '手書き風' },
];
/* PC に入っているフォント。id は「sys:」＋ family。
   デスクトップ版は起動時に一覧をもらう（src-tauri の system_fonts）。
   ブラウザ版は Local Font Access（Chrome・Edge）で、使う人が許可したときだけ読める。
   読めないブラウザでも、フォントの名前を打てば使える */
export interface SysFont {
  family: string;
  name: string;
}
export const SYS_PREFIX = 'sys:';
let sysFonts: SysFont[] = [];
/** 一覧を読んだか（読めなかったときは null のまま） */
let sysState: 'none' | 'loading' | 'ok' | 'error' = 'none';
export function systemFonts(): SysFont[] {
  return sysFonts;
}
export function systemFontsState(): string {
  return sysState;
}
export function setSystemFonts(v: SysFont[]): void {
  const seen: Record<string, SysFont> = {};
  for (const f of v) if (f && f.family && !seen[f.family]) seen[f.family] = { family: f.family, name: f.name || f.family };
  sysFonts = Object.values(seen).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  sysState = 'ok';
}
/** ブラウザで PC のフォント一覧を読めるか */
export function canQueryLocalFonts(): boolean {
  return typeof window !== 'undefined' && 'queryLocalFonts' in window;
}
/** ブラウザ版：PC のフォント一覧を読む（初めては、押したときに呼ぶ。許可を求められる） */
export async function queryLocalFonts(): Promise<boolean> {
  if (!canQueryLocalFonts()) return false;
  sysState = 'loading';
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list: { family: string }[] = await (window as any).queryLocalFonts();
    setSystemFonts(list.map((f) => ({ family: f.family, name: f.family })));
    return true;
  } catch (e) {
    sysState = 'error';
    return false;
  }
}
/** ブラウザ版：前に許可していれば、黙って一覧を読む */
export async function queryLocalFontsIfGranted(): Promise<boolean> {
  if (!canQueryLocalFonts() || !navigator.permissions) return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const st = await navigator.permissions.query({ name: 'local-fonts' as any });
    if (st.state !== 'granted') return false;
  } catch (e) {
    return false;
  }
  return queryLocalFonts();
}
/** CSS の font-family に入れられるように、名前を引用符で囲む */
function quoteFamily(name: string): string {
  return '"' + name.replace(/["\\\n\r]/g, '') + '"';
}
/* 追加したフォント（fontStore.ts）。ID は 'add:<id>' */
export const ADD_PREFIX = 'add:';
let addedFonts: { id: string; name: string; weight?: number }[] = [];
export function setAddedFonts(v: { id: string; name: string; weight?: number }[]): void { addedFonts = v || []; }
export function getAddedFonts(): { id: string; name: string; weight?: number }[] { return addedFonts; }
export function isAddedFont(id: string | undefined): boolean { return !!id && id.startsWith(ADD_PREFIX); }
export function hasAddedFont(id: string): boolean { return addedFonts.some((x) => ADD_PREFIX + x.id === id); }
export function isSystemFont(id: string | undefined): boolean {
  return !!id && id.startsWith(SYS_PREFIX);
}
export function fontById(id: string | undefined): TitleFont {
  if (id && isSystemFont(id)) {
    const family = id.slice(SYS_PREFIX.length);
    const f = sysFonts.find((x) => x.family === family);
    return { id, name: f ? f.name : family, family: quoteFamily(family) };
  }
  if (id && isAddedFont(id)) {
    const rid = id.slice(ADD_PREFIX.length);
    const f = addedFonts.find((x) => x.id === rid);
    return { id, name: f ? f.name : rid.replace(/^fs-/, '').replace(/-\d+$/, ''), family: quoteFamily('YF-' + rid), weight: f ? f.weight : undefined };
  }
  return TITLE_FONTS.find((f) => f.id === id) || TITLE_FONTS[0];
}
/** canvas の font に入れる文字列 */
export function titleFont(font: string | undefined, weight: number | undefined, px: number): string {
  const f = fontById(font);
  // 日本語の文字がないフォント（英字だけのものなど）でも、日本語はゴシックで出す
  return (f.weight || weight || 700) + ' ' + px + 'px ' + f.family + (isSystemFont(f.id) || isAddedFont(f.id) ? ',' + TITLE_FONTS[0].family : '') + ',sans-serif';
}
/* 使うフォントを読み込んでおく（読み込みが終わったら、描き直す関数を呼ぶ） */
const requested: Record<string, Promise<unknown>> = {};
export function loadFont(font: string | undefined, weight: number | undefined, done?: () => void): Promise<unknown> {
  const key = (font || 'gothic') + '/' + (weight || '');
  if (!requested[key]) {
    let p: Promise<unknown> = Promise.resolve();
    try {
      if (document.fonts) p = document.fonts.load(titleFont(font, weight, 40), 'あア');
    } catch (e) {
      /* 読み込めなくても、ほかのフォントで描く */
    }
    requested[key] = p.then(() => done && done()).catch(() => undefined);
  }
  return requested[key];
}
