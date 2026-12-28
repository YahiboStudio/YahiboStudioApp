// JPEG を並べた PDF を作る（部品は使わない）。1 枚が 1 ページ。用紙は A4 で、絵の形に合わせて縦か横にする
export interface Page { jpg: Uint8Array; w: number; h: number }
export function pdf(P: Page[], margin = 24): Uint8Array {
  const out: Uint8Array[] = [], at: number[] = [], enc = new TextEncoder(); let n = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; out.push(b); n += b.length; }, obj = (i: number, f: () => void) => { at[i] = n; put(`${i} 0 obj\n`); f(); put('\nendobj\n'); }, r = (v: number) => String(Math.round(v * 100) / 100);
  put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>')); obj(2, () => put(`<</Type/Pages/Count ${P.length}/Kids[${P.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
  P.forEach((p, i) => {
    const wide = p.w >= p.h, W = wide ? 841.89 : 595.28, H = wide ? 595.28 : 841.89, s = Math.min((W - margin * 2) / p.w, (H - margin * 2) / p.h), w = p.w * s, h = p.h * s, c = `q ${r(w)} 0 0 ${r(h)} ${r((W - w) / 2)} ${r((H - h) / 2)} cm /I Do Q`, k = 3 + i * 3;
    obj(k, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<</I ${k + 2} 0 R>>>>/Contents ${k + 1} 0 R>>`));
    obj(k + 1, () => put(`<</Length ${c.length}>>stream\n${c}\nendstream`));
    obj(k + 2, () => { put(`<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpg.length}>>stream\n`); put(p.jpg); put('\nendstream'); });
  });
  const x = n; put(`xref\n0 ${at.length}\n0000000000 65535 f \n${at.slice(1).map((v) => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${at.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`);
  const b = new Uint8Array(n); let o = 0; for (const v of out) { b.set(v, o); o += v.length; } return b;
}
