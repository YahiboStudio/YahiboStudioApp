// 規約の写しに付けた画像の編集（docs/terms-copy-plan.md の T3）。元の画像は変えず、割合（0〜1）で持つ
export type Box = [number, number, number, number]; // x, y, 幅, 高さ
export interface ShotEd { c?: Box; b?: Box[]; r?: Box[] } // 切り抜き・黒塗り・枠線

const r4 = (n: number) => Math.round(n * 1e4) / 1e4, in1 = (n: number) => Math.max(0, Math.min(1, n));
/** 2 つの点から四角にする。小さすぎるときは null（押しただけ） */
export function toBox(a: [number, number], b: [number, number]): Box | null {
  const x0 = r4(in1(Math.min(a[0], b[0]))), y0 = r4(in1(Math.min(a[1], b[1]))), w = r4(in1(Math.max(a[0], b[0])) - x0), h = r4(in1(Math.max(a[1], b[1])) - y0);
  return w < 0.005 || h < 0.002 ? null : [x0, y0, w, h];
}
export function cleanEd(e: ShotEd | null | undefined): ShotEd | null {
  const o: ShotEd = {}; if (!e) return null;
  if (e.c && !(e.c[0] === 0 && e.c[1] === 0 && e.c[2] === 1 && e.c[3] === 1)) o.c = e.c;
  if (e.b && e.b.length) o.b = e.b;
  if (e.r && e.r.length) o.r = e.r;
  return Object.keys(o).length ? o : null;
}
/** 編集を入れて描く。whole：切り抜かず、外側を暗くする（編集の画面） */
export function paintShot(c: HTMLCanvasElement, img: CanvasImageSource, w: number, h: number, ed: ShotEd | null, maxW: number, whole?: boolean): void {
  const e = ed || {}, k: Box = whole || !e.c ? [0, 0, 1, 1] : e.c, sw = k[2] * w, sh = k[3] * h;
  /* ブラウザの Canvas の大きさの上限に収める */
  const s = Math.min(1, maxW / sw, 16000 / sh, Math.sqrt(6e7 / (sw * sh)));
  c.width = Math.max(1, Math.round(sw * s)); c.height = Math.max(1, Math.round(sh * s));
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.save(); g.translate(-k[0] * w * s, -k[1] * h * s);
  g.drawImage(img, 0, 0, w * s, h * s);
  const at = (b: Box): Box => [b[0] * w * s, b[1] * h * s, b[2] * w * s, b[3] * h * s];
  g.fillStyle = '#000'; (e.b || []).forEach((b) => g.fillRect(...at(b)));
  g.strokeStyle = '#d00000'; g.lineWidth = Math.max(2, (w * s) / 320); (e.r || []).forEach((b) => g.strokeRect(...at(b)));
  if (whole && e.c) { const [x, y, bw, bh] = at(e.c), W = w * s, H = h * s; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 0, W, y); g.fillRect(0, y + bh, W, H - y - bh); g.fillRect(0, y, x, bh); g.fillRect(x + bw, y, W - x - bw, bh); }
  g.restore();
}
/** 縦に長い画像を PDF のページに分ける：[始め, 高さ] の並び（画像の画素）。境目は少し重ねる */
export function slices(w: number, h: number, pw: number, ph: number): [number, number][] {
  const one = Math.floor((w * ph) / pw);
  if (h <= one * 1.35) return [[0, h]]; // 少し長いだけなら、縮めて 1 ページ
  const o: [number, number][] = [], lap = Math.round(one * 0.03);
  for (let y = 0; ; y += one - lap) { const n = Math.min(one, h - y); o.push([y, n]); if (y + n >= h) return o; }
}
/** ページ全体を撮るときのスクロールの位置（最後は下端にそろえる） */
export function scrollYs(h: number, vh: number, max: number): number[] {
  const o = [0], end = Math.max(0, h - vh); for (let y = vh; y < end + vh - 1 && o.length < max; y += vh) o.push(Math.min(y, end));
  return o;
}
