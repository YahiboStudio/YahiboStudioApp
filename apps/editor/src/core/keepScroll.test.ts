import { describe, expect, it } from 'vitest';
import web from '../portal/web.ts?raw';
import desk from '../portal/main.ts?raw';
import media from '../media/web.ts?raw';
import editor from '../ui/render.ts?raw';
// @ts-expect-error Node の型は入れていない（テストのときだけ使う）
import { readFileSync } from 'node:fs';

const sw: string = readFileSync('../../src/yahibo-scenario-writer.html', 'utf8');

/* 描き直してもスクロールの位置を保つ部品（keepScroll.ts）が、どのアプリの画面にも入っているか */
describe('スクロールの位置を保つ部品', () => {
  for (const [n, s] of [['ホーム（ブラウザ版）', web], ['ホーム（デスクトップ版）', desk], ['Media Browser', media], ['Matsuko Editor', editor]]) {
    it(n, () => { expect(s).toMatch(/^keepScroll\(\{/m); expect(s).toMatch(/flushScroll\(\);/); });
  }
  it('Scenario Writer', () => {
    expect(sw).toMatch(/\/\*keepScroll\*\/[\s\S]+MutationObserver[\s\S]+\/\*\/keepScroll\*\//);
    expect(sw).toMatch(/^keepScroll\(\{/m);
  });
});
