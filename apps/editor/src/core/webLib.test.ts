import { describe, it, expect } from 'vitest';
import { parseLib, current, addEntry, select, removeEntry, touch, sorted, LEGACY_DB, FIRST_ID } from './webLib';

describe('webLib', () => {
  it('一覧がないときは、前からのデータベースだけ', () => {
    const L = parseLib(null);
    expect(L.cur).toBe(FIRST_ID);
    expect(L.list).toEqual([{ id: FIRST_ID, db: LEGACY_DB, name: '', at: 0 }]);
    expect(parseLib('{壊れた').list.length).toBe(1);
  });
  it('足すと、それが開いているものになる。データベースは別', () => {
    const L = addEntry(parseLib(null), 'abc', '新しい', 5);
    expect(L.cur).toBe('abc');
    expect(current(L).db).toBe(LEGACY_DB + '-abc');
    expect(L.list.length).toBe(2);
  });
  it('開いているものは削除しない', () => {
    let L = addEntry(parseLib(null), 'abc', 'A', 5);
    expect(removeEntry(L, 'abc').list.length).toBe(2);
    L = removeEntry(L, FIRST_ID);
    expect(L.list.map((e) => e.id)).toEqual(['abc']);
  });
  it('ないものは選べない', () => {
    const L = parseLib(null);
    expect(select(L, 'zzz')).toBe(L);
  });
  it('保存した時と名前とサムネイル', () => {
    let L = addEntry(parseLib(null), 'abc', 'A', 5);
    L = touch(L, 'B', 9, 'data:image/jpeg;base64,AA');
    expect(current(L)).toMatchObject({ name: 'B', at: 9, thumb: 'data:image/jpeg;base64,AA' });
    L = touch(L, 'C', 10);
    expect(current(L).thumb).toBe('data:image/jpeg;base64,AA');
    expect(sorted(L)[0].id).toBe('abc');
  });
  it('保存したものを読み直せる。開いているものが一覧にないときは先頭', () => {
    const L = addEntry(parseLib(null), 'abc', 'A', 5);
    expect(parseLib(JSON.stringify(L))).toEqual(L);
    expect(parseLib(JSON.stringify({ cur: 'nope', list: L.list })).cur).toBe('abc');
  });
});

import { markSrc } from './webLib';
describe('クラウドの写し', () => {
  it('開いたプロジェクトに元を記し、同じ元の古い写しを返す', () => {
    const L = { cur: 'b', list: [{ id: 'a', db: 'x-a', name: 'A', at: 1, src: 'gd:F' }, { id: 'b', db: 'x-b', name: 'A', at: 2 }, { id: 'c', db: 'x-c', name: 'C', at: 3, src: 'od:F' }] };
    const r = markSrc(L, 'gd:F');
    expect(r.old.map((e) => e.id)).toEqual(['a']);
    expect(r.lib.list.find((e) => e.id === 'b')?.src).toBe('gd:F');
    expect(r.lib.list.find((e) => e.id === 'c')?.src).toBe('od:F');
  });
});

import { setUnsaved, unmarkSrc } from './webLib';
describe('クラウドの写し', () => {
  const base = () => markSrc(addEntry(parseLib(null), 'a', 'A', 1), 'tm:t1/f1', '5').lib;
  it('版と未保存の印は、保存して読み直しても残る。元のないプロジェクトには付かない', () => {
    const L = setUnsaved(base(), true); expect(current(parseLib(JSON.stringify(L)))).toMatchObject({ src: 'tm:t1/f1', sv: '5', sd: true });
    expect(current(setUnsaved(L, false, '6'))).toMatchObject({ sv: '6', sd: false }); expect(current(setUnsaved(parseLib(null), true)).sd).toBeUndefined();
    expect(current(unmarkSrc(L))).toEqual({ id: 'a', db: LEGACY_DB + '-a', name: 'A', at: 1 });
  });
  it('同じ元の前の写し：変更がなければ消す・保存していない変更があれば残す', () => {
    const r = markSrc(addEntry(base(), 'b', 'A', 2), 'tm:t1/f1', '6'); expect(r.old.map((e) => e.id)).toEqual(['a']); expect(r.kept).toEqual([]);
    const q = markSrc(addEntry(setUnsaved(base(), true), 'b', 'A', 2), 'tm:t1/f1', '6'); expect(q.old).toEqual([]); expect(q.kept[0].name).toBe('A（未保存の変更）');
    expect(q.lib.list.filter((e) => e.src).map((e) => e.id)).toEqual(['b']); expect(q.lib.list.length).toBe(3);
  });
});
