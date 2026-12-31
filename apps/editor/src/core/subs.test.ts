import { describe, expect, it } from 'vitest';
import { decodeSub, parseSubs, subTime, writeSubs } from './subs';
describe('字幕ファイル', () => {
  it('SRT を読む（番号・改行の種類・タグ・位置の指定）', () => {
    const r = parseSubs('\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>こんにちは</i>\r\n{\\an8}2 行目\r\n\r\n2\r\n00:01:02,5 --> 00:01:04,000 X1:10\r\n3 < 5 です\r\n');
    expect(r.cues).toEqual([{ a: 1, b: 3.5, text: 'こんにちは\n2 行目' }, { a: 62.5, b: 64, text: '3 < 5 です' }]); expect(r.bad).toBe(0);
  });
  it('空行のない SRT、数字だけの字幕', () => {
    expect(parseSubs('1\n00:00:00,000 --> 00:00:01,000\n10\n2\n00:00:01,000 --> 00:00:02,000\nB').cues.map((c) => c.text)).toEqual(['10', 'B']);
  });
  it('VTT を読む（見出し・NOTE・STYLE・時なし・設定・記号）', () => {
    const r = parseSubs('WEBVTT - x\n\nNOTE a --> b\nmemo\n\nSTYLE\n::cue { color: red }\n\nid1\n00:01.000 --> 00:02.250 align:start line:0\n<v 太郎>A &amp; B</v> <c.x>c</c><00:01.500>\n\n1:00:00.000 --> 1:00:01.000\n<ruby>漢<rt>かん</rt></ruby>');
    expect(r.cues).toEqual([{ a: 1, b: 2.25, text: 'A & B c' }, { a: 3600, b: 3601, text: '漢（かん）' }]); expect(r.bad).toBe(0);
  });
  it('順番の入れ替わり、終わりが先のものは数える、何もなければエラー', () => {
    const r = parseSubs('00:00:05,000 --> 00:00:06,000\nb\n\n00:00:01,000 --> 00:00:02,000\na\n\n00:00:09,000 --> 00:00:08,000\nc');
    expect(r.cues.map((c) => c.text)).toEqual(['a', 'b']); expect(r.bad).toBe(1); expect(() => parseSubs('ただの文')).toThrow();
  });
  it('文字コード', () => {
    expect(decodeSub(new Uint8Array([0x82, 0xa0]).buffer)).toBe('あ'); expect(decodeSub(new Uint8Array([0xff, 0xfe, 0x42, 0x30]).buffer)).toBe('あ');
  });
  it('書いて読み戻す', () => {
    const c = [{ a: 1.0004, b: 2.9996, text: 'a\n\nb' }, { a: 3661.25, b: 3662, text: 'x --> <b> & y' }];
    expect(writeSubs(c, 'srt')).toBe('1\n00:00:01,000 --> 00:00:03,000\na\nb\n\n2\n01:01:01,250 --> 01:01:02,000\nx → <b> & y\n');
    expect(parseSubs(writeSubs(c, 'vtt')).cues[1]).toEqual({ a: 3661.25, b: 3662, text: 'x --> <b> & y' }); expect(subTime(59.9999, ',')).toBe('00:01:00,000');
  });
});
