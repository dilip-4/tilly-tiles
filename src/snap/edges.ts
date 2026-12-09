import { SHAPES, centroid, polygonEdges, type ShapeId, type Vec2 } from '../tiles/shapes';

/**
 * A magnetic segment of a tile edge, in tile-local coordinates (z = 0 plane).
 * Edges whose length is an integer multiple of the unit edge are split into
 * unit segments, so a square can attach to either half of a long rectangle edge.
 */
export interface LocalSegment {
  key: string; // `${edge}:${index}`
  edge: number;
  index: number;
  a: Vec2;
  b: Vec2;
  length: number;
  /** Unit vector in the tile plane, perpendicular to the segment, pointing into the tile. */
  inward: Vec2;
}

const LENGTH_EPS = 0.01;

export function lengthsCompatible(a: number, b: number): boolean {
  return Math.abs(a - b) < LENGTH_EPS;
}

export function splitEdges(polygon: Vec2[]): LocalSegment[] {
  const c = centroid(polygon);
  const out: LocalSegment[] = [];
  polygonEdges(polygon).forEach((e, ei) => {
    const near = Math.round(e.length);
    const n = near >= 1 && Math.abs(e.length - near) < 1e-3 ? near : 1;
    const dx = (e.b.x - e.a.x) / e.length;
    const dy = (e.b.y - e.a.y) / e.length;
    // Left normal of a CCW edge points inward; verify against the centroid anyway.
    let ix = -dy;
    let iy = dx;
    if ((c.x - e.mid.x) * ix + (c.y - e.mid.y) * iy < 0) {
      ix = -ix;
      iy = -iy;
    }
    for (let k = 0; k < n; k++) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      out.push({
        key: `${ei}:${k}`,
        edge: ei,
        index: k,
        a: { x: e.a.x + (e.b.x - e.a.x) * t0, y: e.a.y + (e.b.y - e.a.y) * t0 },
        b: { x: e.a.x + (e.b.x - e.a.x) * t1, y: e.a.y + (e.b.y - e.a.y) * t1 },
        length: e.length / n,
        inward: { x: ix, y: iy },
      });
    }
  });
  return out;
}

const cache = new Map<ShapeId, LocalSegment[]>();
export function segmentsOf(shape: ShapeId): LocalSegment[] {
  let s = cache.get(shape);
  if (!s) {
    s = splitEdges(SHAPES[shape].polygon);
    cache.set(shape, s);
  }
  return s;
}
