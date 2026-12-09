import { describe, expect, it } from 'vitest';
import { ConnectionGraph } from '../src/snap/ConnectionGraph';
import { closedShapeName } from '../src/snap/closedShape';
import type { ShapeId } from '../src/tiles/shapes';

/** Join faces pairwise, using each face's next free edge (square: 4 edges, triangle: 3). */
function build(pairs: [number, number][]): ConnectionGraph {
  const g = new ConnectionGraph();
  const next = new Map<number, number>();
  const take = (id: number): string => {
    const e = next.get(id) ?? 0;
    next.set(id, e + 1);
    return `${e}:0`;
  };
  for (const [a, b] of pairs) expect(g.connect({ a, segA: take(a), b, segB: take(b) })).toBe(true);
  return g;
}

describe('closedShapeName', () => {
  // Cube faces: 1 top, 2 bottom, 3..6 sides.
  const cube: [number, number][] = [
    [1, 3], [1, 4], [1, 5], [1, 6],
    [2, 3], [2, 4], [2, 5], [2, 6],
    [3, 4], [4, 5], [5, 6], [6, 3],
  ];
  const squares = (): ShapeId => 'square';

  it('recognises a closed cube', () => {
    const g = build(cube);
    expect(closedShapeName([1, 2, 3, 4, 5, 6], g, squares)).toBe('cube');
  });

  it('an open box (lid missing) is not closed', () => {
    const g = build(cube.filter(([a, b]) => a !== 1 && b !== 1));
    expect(closedShapeName([2, 3, 4, 5, 6], g, squares)).toBeNull();
  });

  it('recognises a triangle pyramid', () => {
    const g = build([[1, 2], [1, 3], [1, 4], [2, 3], [3, 4], [4, 2]]);
    expect(closedShapeName([1, 2, 3, 4], g, () => 'triangle')).toBe('pyramid');
  });
});
