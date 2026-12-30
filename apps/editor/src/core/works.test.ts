import { describe, expect, it } from 'vitest';
// @ts-expect-error Node の型は入れていない（試験だけで使う）
import { readFileSync } from 'node:fs';
import { CONTESTS, fmtProblems, lenProblem } from './contest';
import { imgPdf } from './imgPdf';
import { content, findWork, leaves, merge, newWork, sceneLens, usage, workNos } from './works';

const T = (id: string, kind: string, o = {}) => ({ id, kind, ...o }), C = (id: string, tr: string, m: string, start: number, len: number, o = {}) => ({ id, tr, type: 'media', m, start, in: 0, out: len, ...o });
const P = (o: any): any => ({ media: [], tracks: [T('V1', 'v'), T('A1', 'a'), T('A2', 'a')], clips: [], ...o });
describe('使用した著作物', () => {
  it('使った時間：つなげる・ミュートは数えない・前後に付けたものは除く', () => {
    expect(merge([[5, 6], [0, 2], [2.3, 3]])).toEqual([[0, 3], [5, 6]]);
    const p = P({ clips: [C('l', 'V1', 'tp', 0, 5, { lead: 1 }), C('a', 'V1', 'v', 5, 60), C('b', 'A1', 'bgm', 15, 10), C('e', 'V1', 'tp', 65, 5, { lead: 1 })] });
    expect(content(p.clips)).toEqual([5, 65]);
    expect(usage(leaves(p)).get('bgm')).toEqual([[10, 20]]); expect(usage(leaves(p)).has('tp')).toBe(false);
    p.tracks[1].mute = true; expect(usage(leaves(p)).has('bgm')).toBe(false);
  });
  it('配置したシーケンスの中（速さ・切り取り・映像と音声の別）', () => {
    const p = P({ seq: 'S2', seqs: [{ id: 'S1', name: '1', tracks: [T('V1', 'v'), T('A1', 'a')], clips: [C('x', 'A1', 'bgm', 10, 20), C('y', 'V1', 'img', 0, 40)] }, { id: 'S2', name: '2' }], clips: [{ ...C('n', 'A1', 'seq:S1', 5, 15), in: 5, out: 20 }] });
    const u = usage(leaves(p)); expect(u.get('bgm')).toEqual([[10, 20]]); expect(u.has('img')).toBe(false);
    p.clips = [{ ...C('n', 'A1', 'seq:S1', 0, 20), spd: 200 }]; expect(usage(leaves(p)).get('bgm')).toEqual([[5, 15]]);
  });
  it('番号・記号・同じものを探す', () => {
    const p: any = { cw_1: { g: 'ア', l: 'A', n: '朝の曲', o: 1 }, cw_2: { g: 'イ', l: 'A', n: '写真', s: 'サイト https://x.jp/a', o: 2 }, cw_3: { g: 'ウ', l: 'A', n: '撮影', o: 3 } };
    expect(workNos(p, [{ mu: 'イ－Ａ' }, { mu: 'ア-A' }])).toEqual([['cw_2', '1'], ['cw_1', '2'], ['cw_3', 'A']]);
    expect(newWork(p, { g: 'ア', n: '次' })).toMatchObject({ l: 'B', o: 4, st: 0 });
    expect(findWork(p, 'なにか', 'https://x.jp/a')).toBe('cw_2'); expect(findWork(p, '朝の 曲.mp3')).toBe('cw_1'); expect(findWork(p, '夜')).toBe('');
  });
  it('シーンの長さ', () => { expect(sceneLens([['b', 30], ['a', 2], ['b', 50], ['', 1]], 90)).toEqual([['a', 30], ['b', 60]]); });
});
describe('コンテスト', () => {
  it('時間と形式', () => {
    const c = CONTESTS.hs73td; expect(lenProblem(c, 480)).toBe(''); expect(lenProblem(c, 483)).toBe('0:03 超過'); expect(lenProblem(c, 440)).toBe('0:10 不足');
    expect(fmtProblems(c, { audio: false, tile: 'mp4', codec: 'MP4（H.264）', w: 1920, h: 1080, fps: 29.97 })).toEqual([]);
    expect(fmtProblems(c, { audio: false, tile: 'mov', codec: 'ProRes', w: 3840, h: 2160, fps: 60 }).length).toBe(3);
  });
  it('Scenario Writer の表と同じ', () => {
    const s = readFileSync('../../src/yahibo-scenario-writer.html', 'utf8');
    for (const [k, c] of Object.entries(CONTESTS)) { const m = new RegExp('\\b' + k + ":\\{g:'([^']*)',n:'([^']*)'.*?min:(\\d+),max:(\\d+)(,tv:1)?").exec(s); expect(m && [m[1], m[2], +m[3], +m[4], !!m[5]], k).toEqual([c.g, c.n, c.min, c.max, !!c.tv]); }
    expect((/^CTS=[\s\S]*?\}\};$/m.exec(s)![0].match(/\b[a-z]{2}\d\d[a-z]{0,2}:\{g:/g) || []).length).toBe(Object.keys(CONTESTS).length);
  });
});
it('PDF の目次の位置', () => {
  const b = imgPdf([{ jpg: new Uint8Array([255, 216, 255, 217]), w: 10, h: 20 }, { jpg: new Uint8Array([1, 2]), w: 10, h: 20 }], '添付'), s = Array.from(b, (x) => String.fromCharCode(x)).join('');
  const x = +/startxref\n(\d+)/.exec(s)![1]; expect(s.slice(x, x + 4)).toBe('xref');
  s.slice(x).match(/\d{10} 00000 n/g)!.forEach((l, i) => expect(s.slice(+l.slice(0, 10)).startsWith(i + 1 + ' 0 obj')).toBe(true));
});
