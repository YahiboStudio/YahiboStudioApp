// 共通の部品（メニューバー・新規作成・開く／保存）が、Scenario Writer に入っているか
// @ts-expect-error Node の型は入れていない（テストのときだけ使う）
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanName, joinPath } from './shell';

const sw = readFileSync(new URL('../../../../src/yahibo-scenario-writer.html', import.meta.url), 'utf8');
describe('共通の部品', () => {
  it('Scenario Writer に入っていて、使われている', () => {
    for (const x of ['/*shellCss*/', '/*shellJs*/', 'YSH.menuBar(', 'YSH.fileDialog(', 'YSH.newDialog(']) expect(sw).toContain(x);
  });
  it('場所と名前をつなぐ', () => {
    expect(joinPath('/a/b', 'c')).toBe('/a/b/c');
    expect(joinPath('C:\\a', 'c')).toBe('C:\\a\\c');
    expect(cleanName('a/b')).not.toContain('/');
  });
});
