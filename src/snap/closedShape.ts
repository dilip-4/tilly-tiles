import type { ShapeId } from '../tiles/shapes';
import type { ConnectionGraph } from './ConnectionGraph';
import { segmentsOf } from './edges';

/**
 * A build is a closed 3D shape when every edge of every tile in it is joined
 * to another tile (no open edges left) — a cube, a pyramid, a box…
 * Returns a kid-friendly name, or null if it isn't closed.
 */
export function closedShapeName(
  ids: Iterable<number>,
  graph: ConnectionGraph,
  shapeOf: (id: number) => ShapeId | undefined,
): string | null {
  const counts: Partial<Record<ShapeId, number>> = {};
  let n = 0;
  for (const id of ids) {
    const shape = shapeOf(id);
    if (!shape) return null;
    for (const s of segmentsOf(shape)) if (graph.isFree(id, s.key)) return null;
    counts[shape] = (counts[shape] ?? 0) + 1;
    n++;
  }
  if (n < 4) return null;
  const sq = counts.square ?? 0;
  const tri = counts.triangle ?? 0;
  if (counts.wheels) return 'car';
  const rect = counts.rectangle ?? 0;
  const rt = counts.rightTriangle ?? 0;
  if (n === 6 && sq === 6) return 'cube';
  if (n === 4 && tri === 4) return 'pyramid';
  if (n === 5 && tri === 4 && sq === 1) return 'pyramid';
  if (n === 8 && tri === 8) return 'diamond';
  if (n === 5 && tri === 2 && sq === 3) return 'tent';
  if (n === 6 && rect === 4 && sq === 2) return 'box';
  if (rt > 0 && n === 4 && rt + tri + sq === 4) return 'wedge';
  return '3D shape';
}
