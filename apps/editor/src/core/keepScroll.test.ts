import { describe, expect, it } from 'vitest';
import web from '../portal/web.ts?raw';
import desk from '../portal/main.ts?raw';
import media from '../media/web.ts?raw';
import editor from '../ui/render.ts?raw';
import sw from '../../../../src/yahibo-scenario-writer.html?raw';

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
