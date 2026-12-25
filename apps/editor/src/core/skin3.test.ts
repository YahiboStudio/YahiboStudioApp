import { describe, expect, it } from 'vitest';
import { canSkin, hidden3, skinIds } from './skin3';

const box = (o = {}) => ({ id: 'b', type: 'title', md: 'box', d3: 1, mdM: 'clip', mdQ: 'v', ...o });
const media = (id: string) => ({ v: { k: '映像' }, i: { k: '画像' }, a: { k: '音声' }, g: { k: '画像', glb: {} } } as any)[id];
describe('面に貼るクリップ', () => {
  it('使っているクリップ', () => {
    expect(skinIds(box())).toEqual(['v']); expect(skinIds(box({ mdM: 'col' }))).toEqual([]); expect(skinIds(box({ mdQ: 'b' }))).toEqual([]);
    expect(skinIds({ id: 't', type: 'title', d3: 1, ex: 1, exFm: 'clip', exFq: 'v', exSm: 'clip', exSq: 'w' })).toEqual(['v', 'w']);
    expect(skinIds({ id: 't', type: 'title', exFm: 'clip', exFq: 'v' })).toEqual([]);
  });
  it('画面に出さないクリップ', () => { expect(hidden3([box()])).toEqual({ v: 1 }); expect(hidden3([box({ skV: 1 }), box({ id: 'd' })])).toEqual({}); });
  it('貼れるもの', () => {
    const c = (m: string, o = {}) => canSkin({ id: 'x', type: 'media', m, ...o }, media);
    expect([c('v'), c('i'), c('a'), c('g'), c('v', { d3: 1 }), canSkin({ type: 'title' }, media), canSkin({ type: 'adj' }, media)]).toEqual([true, true, false, false, false, true, false]);
  });
});
