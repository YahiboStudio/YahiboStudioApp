// JPEG のページを並べた PDF を作る（A4 縦）。文字は画像になるので、どの PC でも同じ見た目になる
export interface PdfPage { jpg: Uint8Array; w: number; h: number }
export function imgPdf(pages: PdfPage[], title: string): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], off: number[] = [];
  let n = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); n += b.length; };
  const obj = (i: number, s: string) => { off[i] = n; put(i + ' 0 obj\n' + s + '\nendobj\n'); };
  const W = 595.28, H = 841.89, hex = 'FEFF' + Array.from({ length: title.length }, (_, i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase();
  put('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => 4 + i * 3 + ' 0 R').join(' ') + '] >>');
  obj(3, '<< /Title <' + hex + '> >>');
  pages.forEach((p, i) => {
    const k = 4 + i * 3, s = Math.min(W / p.w, H / p.h), w = p.w * s, h = p.h * s, c = 'q ' + w.toFixed(2) + ' 0 0 ' + h.toFixed(2) + ' ' + ((W - w) / 2).toFixed(2) + ' ' + ((H - h) / 2).toFixed(2) + ' cm /I Do Q';
    obj(k, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /I ' + (k + 2) + ' 0 R >> >> /Contents ' + (k + 1) + ' 0 R >>');
    obj(k + 1, '<< /Length ' + c.length + ' >>\nstream\n' + c + '\nendstream');
    off[k + 2] = n;
    put(k + 2 + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpg.length + ' >>\nstream\n');
    put(p.jpg); put('\nendstream\nendobj\n');
  });
  const x = n, N = 4 + pages.length * 3;
  put('xref\n0 ' + N + '\n0000000000 65535 f \n' + Array.from({ length: N - 1 }, (_, i) => String(off[i + 1]).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + N + ' /Root 1 0 R /Info 3 0 R >>\nstartxref\n' + x + '\n%%EOF\n');
  const o = new Uint8Array(n); let q = 0; for (const b of parts) { o.set(b, q); q += b.length; }
  return o;
}
