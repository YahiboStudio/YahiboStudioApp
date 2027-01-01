import { expect, it } from 'vitest';
import { CONTESTS } from './contest';
import { ASK } from './termsNote';
import { MAT, matOf } from './contestMat';
it('素材の規定：コンテストと確認メモの項目につながる', () => {
  expect(matOf('hs73td')).toBe('hs'); expect(matOf('jh43ra')).toBe('jh'); expect(matOf('ck24st')).toBe(''); expect(matOf('')).toBe('');
  const used = new Set(Object.keys(CONTESTS).map(matOf)); Object.keys(MAT).forEach((k) => expect(used.has(k)).toBe(true));
  Object.values(MAT).forEach((m) => m.u.forEach((x) => { if (x.k) expect(ASK.some(([a]) => a === x.k)).toBe(true); }));
});
