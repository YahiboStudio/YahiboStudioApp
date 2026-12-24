import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { blinkOf, decodeJa, finder, isMmdPart, isReadme, limitsOf, morphList, normPath, packZip, zipFiles } from './mmd3';
const u8 = (s: string) => new TextEncoder().encode(s);
const cat = (l: Uint8Array[]) => { const o = new Uint8Array(l.reduce((a, x) => a + x.length, 0)); let p = 0; l.forEach((x) => { o.set(x, p); p += x.length; }); return o; };

describe('MMD の ZIP', () => {
  it('まとめた ZIP を、ほかの道具でも読める', async () => {
    const z = cat(packZip([{ p: 'モデル/体.pmx', b: u8('PMX ') }, { p: 'モデル/tex/顔.png', b: new Uint8Array(3000).fill(7) }, { p: '空.txt', b: new Uint8Array(0) }]));
    const j = await JSZip.loadAsync(z, { checkCRC32: true });
    expect(await j.file('モデル/体.pmx')!.async('string')).toBe('PMX ');
    expect((await j.file('モデル/tex/顔.png')!.async('uint8array')).length).toBe(3000);
    expect(zipFiles(z).map((x) => x.p)).toEqual(['モデル/体.pmx', 'モデル/tex/顔.png', '空.txt']);
  });
  it('Shift_JIS の名前を読み、Mac の付属ファイルを除く', async () => {
    const sj: Record<string, number[]> = { '顔.bmp': [0x8a, 0xe7, 0x2e, 0x62, 0x6d, 0x70] };
    const j = new JSZip(); j.file('顔.bmp', 'a'); j.file('__MACOSX/._x', 'b'); j.file('a/.DS_Store', 'c');
    const b = await j.generateAsync({ type: 'uint8array', encodeFileName: ((n: string) => (sj[n] ? String.fromCharCode(...sj[n]) : n)) as any });
    expect(decodeJa(new Uint8Array(sj['顔.bmp']))).toBe('顔.bmp');
    expect(zipFiles(b).some((x) => /MACOSX|DS_Store/.test(x.p))).toBe(false);
  });
  it('画像を、大文字・小文字と区切りの違いがあっても見つける', () => {
    const f = finder(['x/m.pmx', 'x/Tex/Face.PNG', 'y/face.png', 'x/が.png'.normalize('NFD'), 'toon01.bmp'].map((p) => ({ p })), 'x/m.pmx');
    expect(f('tex\\face.png')!.p).toBe('x/Tex/Face.PNG');
    expect(f('face.png')!.p).toBe('x/Tex/Face.PNG');
    expect(f('.\\が.png')).not.toBeNull();
    expect(f('../toon01.bmp')!.p).toBe('toon01.bmp');
    expect(f('none.png')).toBeNull(); expect(f('')).toBeNull();
    expect(normPath('A\\.\\b\\..\\C.png')).toBe('a/c.png');
  });
});
describe('MMD の説明とモーフ', () => {
  it('制限の記載を探す', () => {
    expect(limitsOf('・このモデルの再配布は禁止します。\n・改造は自由です。')).toEqual(['再配布']);
    expect(limitsOf('商用目的での使用はご遠慮\nください。改変したものの配布は不可')).toEqual(['改造', '商用利用']);
    expect(limitsOf('自由に使ってください')).toEqual([]);
    expect(isReadme('x/readme_miku_v2.txt') && isReadme('お読みください.txt') && isReadme('利用規約')).toBe(true);
    expect(isReadme('利用.png')).toBe(false); expect(isMmdPart('a.vmd')).toBe(false);
  });
  it('モーフを目・口・眉の順に並べ、同じ名前は 1 つにする', () => {
    const m = [['真面目', 1], ['あ', 3], ['まばたき', 2], ['照れ', 4], ['base', 0], ['あ', 3], ['UV', 4]].map((x) => ({ name: x[0] as string, category: x[1] as number }));
    const r = morphList(m, (i) => i !== 6);
    expect(r.ex).toEqual(['まばたき', 'あ', '真面目', '照れ', 'base']);
    expect(r.eg).toEqual([['目', 1], ['口', 1], ['眉', 1], ['そのほか', 2]]);
    expect(blinkOf(r.ex)).toBe('まばたき'); expect(blinkOf([])).toBe('');
  });
});
