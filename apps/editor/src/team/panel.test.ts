import { describe, expect, it } from 'vitest';
import { groupTeams, inviteText, pjLabel } from './panel';
describe('チームごとにまとめる', () => {
  it('同じチームのプロジェクトを 1 つにし、新しい順に並べる', () => {
    const t = groupTeams([{ id: 'a', name: '台本 1', created: 1, roles: ['管理者'], members: 3, team: 'a', teamName: '放送部' }, { id: 'b', name: '台本 2', created: 5, team: 'a', teamName: '放送部', store: 'gd' }, { id: 'c', name: '別' }]);
    expect(t.map((x) => [x.name, x.pjs.map((p) => p.id), x.store])).toEqual([['放送部', ['b', 'a'], 'gd'], ['別', ['c'], '']]);
  });
  it('前のサーバーの返事は、プロジェクトがそのままチーム', () => { expect(groupTeams([{ id: 'x', name: '番組' }])[0]).toMatchObject({ id: 'x', name: '番組', members: 1 }); });
  it('名前', () => {
    expect(pjLabel({ name: '番組', teamName: '番組' })).toBe('番組');
    expect(pjLabel({ name: '番組', teamName: '放送部' })).toBe('放送部 › 番組');
    expect(inviteText('放送部', 'ABC234', 'https://yahibostudio.com/')).toContain('招待コード：ABC234');
  });
});
