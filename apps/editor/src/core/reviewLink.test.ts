import { expect, it } from 'vitest';
import { reviewMime, reviewName, reviewUrl } from './reviewLink';
it('確認用リンク', () => {
  const u = new URL(reviewUrl('https://x.test/', { pj: 'a', prov: 'tm', fid: 'f', m: 'v', o: 12.34567, q: '', n: '番組 & 1' }));
  expect(u.pathname + u.search).toBe('/review/');
  const p = new URLSearchParams(u.hash.slice(1));
  expect([p.get('p'), p.get('m'), p.get('o'), p.get('q'), p.get('n')]).toEqual(['a', 'v', '12.346', null, '番組 & 1']);
  expect(reviewMime('a.MP4')).toBe('video/mp4'); expect(reviewMime('a.avi')).toBe('');
  expect(reviewName('a.b.mp4', new Date(2027, 0, 2, 3, 4, 5))).toBe('確認用_a.b_20270102-030405.mp4');
});
