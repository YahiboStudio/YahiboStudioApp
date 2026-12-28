import { expect, it } from 'vitest';
import { pdf } from './pdf';
it('PDF：位置の表が合っていて、絵の形に合わせて用紙の向きが変わる', () => {
  const jpg = new Uint8Array([255, 216, 1, 2, 255, 217]), b = pdf([{ jpg, w: 200, h: 100 }, { jpg, w: 100, h: 200 }]), s = Array.from(b, (c) => String.fromCharCode(c)).join('');
  const at = +/startxref\n(\d+)/.exec(s)![1]; expect(s.slice(at, at + 4)).toBe('xref');
  const L = [...s.slice(at).matchAll(/(\d{10}) 00000 n/g)].map((m) => +m[1]); expect(L.length).toBe(8); L.forEach((o, i) => expect(s.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
  expect(s).toContain('MediaBox[0 0 841.89 595.28]'); expect(s).toContain('MediaBox[0 0 595.28 841.89]');
});
