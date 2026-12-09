import { describe, expect, it } from 'vitest';
import { ConnectionGraph } from '../src/snap/ConnectionGraph';
import { History } from '../src/core/History';

describe('ConnectionGraph', () => {
  it('occupies segments and refuses double use', () => {
    const g = new ConnectionGraph();
    expect(g.connect({ a: 1, segA: '0:0', b: 2, segB: '2:0' })).toBe(true);
    expect(g.isFree(1, '0:0')).toBe(false);
    expect(g.connect({ a: 3, segA: '1:0', b: 1, segB: '0:0' })).toBe(false);
    expect(g.connect({ a: 1, segA: '1:0', b: 1, segB: '2:0' })).toBe(false);
  });

  it('components and disconnect', () => {
    const g = new ConnectionGraph();
    g.connect({ a: 1, segA: '0:0', b: 2, segB: '0:0' });
    g.connect({ a: 2, segA: '1:0', b: 3, segB: '0:0' });
    g.connect({ a: 4, segA: '0:0', b: 5, segB: '0:0' });
    expect([...g.component(1)].sort()).toEqual([1, 2, 3]);
    expect(g.disconnectTile(2)).toHaveLength(2);
    expect([...g.component(1)]).toEqual([1]);
    expect(g.isFree(3, '0:0')).toBe(true);
    expect(g.size).toBe(1);
  });

  it('load round-trips', () => {
    const g = new ConnectionGraph();
    g.connect({ a: 1, segA: '0:0', b: 2, segB: '0:0' });
    const h = new ConnectionGraph();
    h.load(g.all());
    expect(h.all()).toEqual(g.all());
  });
});

describe('History', () => {
  it('undo/redo with limit', () => {
    const h = new History<number>(3);
    h.push(1);
    h.push(2);
    h.push(3);
    h.push(4); // drops 1
    expect(h.undo(5)).toBe(4);
    expect(h.undo(4)).toBe(3);
    expect(h.redo(3)).toBe(4);
    expect(h.undo(4)).toBe(3);
    expect(h.undo(3)).toBe(2);
    expect(h.undo(2)).toBeNull();
    expect(h.canRedo).toBe(true);
    h.push(9);
    expect(h.canRedo).toBe(false);
  });
});
