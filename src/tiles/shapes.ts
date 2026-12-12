/**
 * Pure tile shape definitions (no Three.js), unit-testable.
 * Tile local frame: shape lies in the XY plane, face normal is +Z, centroid at origin.
 * 1 unit = square edge.
 */

export interface Vec2 {
  x: number;
  y: number;
}

/** `wheels` is a rectangle with four wheels under it: the base of every car. */
export type ShapeId = 'square' | 'triangle' | 'rightTriangle' | 'rectangle' | 'wheels';

export interface PatternSpec {
  /** Raised ridge lines in the window. */
  lines: [Vec2, Vec2][];
  /** Raised rings. */
  rings: { c: Vec2; r: number }[];
  /** Rivet positions (through the tile). */
  rivets: Vec2[];
}

export interface TileShapeDef {
  id: ShapeId;
  /** Counter-clockwise outline, centroid at origin. */
  polygon: Vec2[];
  pattern: PatternSpec;
}

export interface TileEdge {
  a: Vec2;
  b: Vec2;
  mid: Vec2;
  length: number;
}

export const TILE_THICKNESS = 0.07;
/** The wheels under a wheel base: on its back face (local -z), rolling along local y. */
export const WHEEL = { radius: 0.16, width: 0.13, axleZ: -0.17, x: 0.36, y: 0.62 } as const;
/** How high a wheel base's tile sits above the table. */
export const WHEEL_RIDE = WHEEL.radius - WHEEL.axleZ;
export const WHEEL_SPOTS: { x: number; y: number }[] = [
  { x: -WHEEL.x, y: -WHEEL.y },
  { x: WHEEL.x, y: -WHEEL.y },
  { x: -WHEEL.x, y: WHEEL.y },
  { x: WHEEL.x, y: WHEEL.y },
];
export const FRAME_WIDTH = 0.085;
export const CORNER_RADIUS = 0.05;

const v = (x: number, y: number): Vec2 => ({ x, y });
const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);

export function centroid(pts: Vec2[]): Vec2 {
  // Area-weighted polygon centroid.
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i] as Vec2;
    const q = pts[(i + 1) % pts.length] as Vec2;
    const cr = p.x * q.y - q.x * p.y;
    a += cr;
    cx += (p.x + q.x) * cr;
    cy += (p.y + q.y) * cr;
  }
  a *= 0.5;
  return v(cx / (6 * a), cy / (6 * a));
}

/** Offset a convex CCW polygon outward by d (negative = inset). */
export function offsetPolygon(pts: Vec2[], d: number): Vec2[] {
  const n = pts.length;
  const normals: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i] as Vec2;
    const b = pts[(i + 1) % n] as Vec2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    normals.push(v(dy / len, -dx / len));
  }
  return pts.map((p, i) => {
    const n1 = normals[(i - 1 + n) % n] as Vec2;
    const n2 = normals[i] as Vec2;
    const k = d / (1 + n1.x * n2.x + n1.y * n2.y);
    return v(p.x + (n1.x + n2.x) * k, p.y + (n1.y + n2.y) * k);
  });
}

export function polygonEdges(pts: Vec2[]): TileEdge[] {
  return pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length] as Vec2;
    return { a, b, mid: lerp2(a, b, 0.5), length: Math.hypot(b.x - a.x, b.y - a.y) };
  });
}

function recenter(pts: Vec2[]): Vec2[] {
  const c = centroid(pts);
  return pts.map((p) => v(p.x - c.x, p.y - c.y));
}

/** Ridges from window corners and edge midpoints to a hub, plus rings. */
function hubPattern(window: Vec2[], hub: Vec2, hubR: number, withMids: boolean): PatternSpec {
  const lines: [Vec2, Vec2][] = [];
  const rings: { c: Vec2; r: number }[] = [
    { c: hub, r: hubR },
    { c: hub, r: hubR * 0.55 },
  ];
  window.forEach((p, i) => {
    lines.push([p, hub]);
    rings.push({ c: lerp2(hub, p, 0.55), r: hubR * 0.42 });
    if (withMids) {
      const q = window[(i + 1) % window.length] as Vec2;
      lines.push([lerp2(p, q, 0.5), hub]);
    }
  });
  return { lines, rings, rivets: [hub] };
}

function cornerRivets(poly: Vec2[]): Vec2[] {
  return offsetPolygon(poly, -0.13);
}

function makeSquare(): TileShapeDef {
  const polygon = [v(-0.5, -0.5), v(0.5, -0.5), v(0.5, 0.5), v(-0.5, 0.5)];
  const win = offsetPolygon(polygon, -FRAME_WIDTH);
  const pattern = hubPattern(win, v(0, 0), 0.11, true);
  pattern.rivets.push(...cornerRivets(polygon));
  return { id: 'square', polygon, pattern };
}

function makeRectangle(): TileShapeDef {
  const polygon = [v(-0.5, -1), v(0.5, -1), v(0.5, 1), v(-0.5, 1)];
  const w = offsetPolygon(polygon, -FRAME_WIDTH);
  const [w0, w1, w2, w3] = w as [Vec2, Vec2, Vec2, Vec2];
  const midL = v(w0.x, 0);
  const midR = v(w1.x, 0);
  const lower = hubPattern([w0, w1, midR, midL], v(0, -0.5), 0.11, true);
  const upper = hubPattern([midL, midR, w2, w3], v(0, 0.5), 0.11, true);
  return {
    id: 'rectangle',
    polygon,
    pattern: {
      lines: [...lower.lines, ...upper.lines, [midL, midR]],
      rings: [...lower.rings, ...upper.rings],
      rivets: [...lower.rivets, ...upper.rivets, ...cornerRivets(polygon)],
    },
  };
}

function makeTriangle(): TileShapeDef {
  const h = Math.sqrt(3) / 2;
  const polygon = recenter([v(-0.5, 0), v(0.5, 0), v(0, h)]);
  const win = offsetPolygon(polygon, -FRAME_WIDTH);
  const pattern = hubPattern(win, v(0, 0), 0.075, true);
  pattern.rivets.push(...offsetPolygon(polygon, -0.12));
  return { id: 'triangle', polygon, pattern };
}

function makeRightTriangle(): TileShapeDef {
  const polygon = recenter([v(0, 0), v(1, 0), v(0, 1)]);
  const win = offsetPolygon(polygon, -FRAME_WIDTH);
  const pattern = hubPattern(win, v(0, 0), 0.075, true);
  pattern.rivets.push(...offsetPolygon(polygon, -0.12).filter((_, i) => i === 0));
  return { id: 'rightTriangle', polygon, pattern };
}

export const SHAPES: Record<ShapeId, TileShapeDef> = {
  square: makeSquare(),
  triangle: makeTriangle(),
  rightTriangle: makeRightTriangle(),
  rectangle: makeRectangle(),
  wheels: { ...makeRectangle(), id: 'wheels' },
};

export const SHAPE_ORDER: ShapeId[] = ['square', 'triangle', 'rightTriangle', 'rectangle', 'wheels'];
/** The plain tiles: what a stage offers unless it says otherwise. */
export const PLAIN_SHAPES: ShapeId[] = ['square', 'triangle', 'rightTriangle', 'rectangle'];

/** Height of a lying tile's middle when it rests on the table, right side up. */
export function restHeight(shape: ShapeId): number {
  return shape === 'wheels' ? WHEEL_RIDE : TILE_THICKNESS / 2;
}
