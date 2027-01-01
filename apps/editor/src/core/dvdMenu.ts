/** DVD のメニューの並べ方（画面には触らない）。1 ページ目は題名と「本編を再生」「チャプター」、2 ページ目からチャプターの一覧 */
export interface Box { x: number; y: number; w: number; h: number }
export interface Item { box: Box; label: string; /** 本編の 1 コマを入れる時刻（秒）と場所 */ pic?: { t: number; box: Box }; /** 再生する時刻（秒） */ play?: number; /** 開くページ（0 から） */ page?: number }
export interface MenuPage { title: string; main: boolean; items: Item[] }
export const PER = 6;
/** 描くときの大きさ（正方形の画素で考えたもの）。DVD の画素は 720×480（PAL は 720×576） */
export const menuSize = (wide: boolean): [number, number] => [wide ? 1280 : 960, 720];

export function menuPages(title: string, chaps: { t: number; name: string }[], wide: boolean, words: { play: string; chapters: string; prev: string; next: string; top: string }): MenuPage[] {
  const [W] = menuSize(wide), L = chaps.length > 1 ? chaps : [], n = Math.ceil(L.length / PER), mx = wide ? 112 : 84;
  const main: Item[] = [{ box: { x: mx, y: 460, w: 300, h: 64 }, label: words.play, play: 0 }];
  if (n) main.push({ box: { x: mx, y: 548, w: 300, h: 64 }, label: words.chapters, page: 1 });
  const out: MenuPage[] = [{ title, main: true, items: main }];
  const gap = wide ? 32 : 24, ar = wide ? 9 / 16 : 3 / 4, y0 = 132;
  const cw = Math.floor(Math.min((W - mx * 2 - gap * 2) / 3, 178 / ar)), ph = Math.round(cw * ar), ch = ph + 46, x0 = Math.round((W - cw * 3 - gap * 2) / 2);
  for (let p = 0; p < n; p++) {
    const items: Item[] = L.slice(p * PER, p * PER + PER).map((c, i) => {
      const x = x0 + (i % 3) * (cw + gap), y = y0 + Math.floor(i / 3) * (ch + 16);
      return { box: { x, y, w: cw, h: ch }, label: p * PER + i + 1 + '　' + c.name, pic: { t: c.t, box: { x: x + 6, y: y + 6, w: cw - 12, h: ph - 6 } }, play: c.t };
    });
    const y = 620, w = 150;
    if (p > 0) items.push({ box: { x: x0, y, w, h: 48 }, label: words.prev, page: p });
    items.push({ box: { x: Math.round((W - w) / 2), y, w, h: 48 }, label: words.top, page: 0 });
    if (p < n - 1) items.push({ box: { x: W - x0 - w, y, w, h: 48 }, label: words.next, page: p + 2 });
    out.push({ title: words.chapters + (n > 1 ? '　' + (p + 1) + ' / ' + n : ''), main: false, items });
  }
  return out;
}
/** 描いた場所を DVD の画素にする（縦は 2 の倍数） */
export function dvdRect(b: Box, wide: boolean, pal: boolean): [number, number, number, number] {
  const [W, H] = menuSize(wide), h = pal ? 576 : 480, x = Math.round(b.x * 720 / W), y = Math.round(b.y * h / H / 2) * 2;
  const x1 = Math.min(720, Math.round((b.x + b.w) * 720 / W)), y1 = Math.min(h, Math.round((b.y + b.h) * h / H / 2) * 2);
  return [x, y, x1 - x, y1 - y];
}
