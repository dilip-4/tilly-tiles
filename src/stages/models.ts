/**
 * 3D models to build (Animal Builders, Vehicle Builders): every piece is one tile at an exact
 * pose, shown as a see-through ghost. Pure maths (no Three.js), unit-tested.
 *
 * World frame: x right, y up, z towards the player. A piece maps the tile's
 * own frame onto the world: tile x → `u`, tile y → `v` (its face normal is
 * u × v). Pieces are listed in build order, bottom first, so a tapped tray
 * tile always lands somewhere it can be held.
 */
import { SHAPES, TILE_THICKNESS, WHEEL_RIDE, type ShapeId } from '../tiles/shapes';
import type { ColorId } from '../tiles/palette';
import { segmentsOf } from '../snap/edges';

export type V3 = [number, number, number];

export interface ModelPiece {
  shape: ShapeId;
  color: ColorId;
  /** Centre of the tile (its shape's centroid). */
  pos: V3;
  u: V3;
  v: V3;
}

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => mul(a, 1 / len(a));
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dist = (a: V3, b: V3): number => len(sub(a, b));

/** Height of a lying tile's middle: models sit on the table. */
export const Y0 = TILE_THICKNESS / 2;
const H = Math.sqrt(3) / 2;
const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];

/** The tile's corners in the world. */
export function pieceCorners(p: ModelPiece): V3[] {
  return SHAPES[p.shape].polygon.map((q) => add(p.pos, add(mul(p.u, q.x), mul(p.v, q.y))));
}

export function pieceNormal(p: ModelPiece): V3 {
  return norm(cross(p.u, p.v));
}

/** How many magnetic edge segments two pieces share (a long edge has two). */
export function joints(a: ModelPiece, b: ModelPiece): number {
  const world = (p: ModelPiece): [V3, V3][] =>
    segmentsOf(p.shape).map((s) => [add(p.pos, add(mul(p.u, s.a.x), mul(p.v, s.a.y))), add(p.pos, add(mul(p.u, s.b.x), mul(p.v, s.b.y)))]);
  const near = (p: V3, q: V3): boolean => dist(p, q) < 0.05;
  const sb = world(b);
  return world(a).filter(([p, q]) => sb.some(([r, s]) => (near(p, r) && near(q, s)) || (near(p, s) && near(q, r)))).length;
}

/** Lying flat (on the table, or as a roof). */
export function isFlatPiece(p: ModelPiece): boolean {
  return Math.abs(pieceNormal(p)[1]) > 0.85;
}

/** Lying flat on the table itself: nothing has to hold it up. */
export function onTable(p: ModelPiece): boolean {
  if (p.shape === 'wheels') return true;
  return isFlatPiece(p) && p.pos[1] < 0.1;
}

/** Reaching down to the table: lying on it, or standing or leaning with an edge on it. */
export function touchesTable(p: ModelPiece): boolean {
  return onTable(p) || pieceCorners(p).some((c) => c[1] < 0.1);
}

// ---------- Building blocks ----------

/** A tile lying flat, its own "up" turned `yaw` radians (0 = pointing away from the player). */
export function flat(shape: ShapeId, color: ColorId, x: number, z: number, yaw = 0): ModelPiece {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { shape, color, pos: [x, Y0, z], u: [c, 0, -s], v: [-s, 0, -c] };
}

/** A lying triangle with one corner at `tip` and the opposite edge facing away from it, `dir` = tip → edge. */
function flatTriangleFrom(color: ColorId, tip: [number, number], dir: [number, number]): ModelPiece {
  const d = norm([dir[0], 0, dir[1]]);
  // The tip is the shape's apex: tile y points from the base edge towards the apex.
  const v = mul(d, -1);
  const u = cross(v, Y);
  const pos = add([tip[0], Y0, tip[1]], mul(d, (2 * H) / 3));
  return { shape: 'triangle', color, pos, u: norm(u), v };
}

/** A lying right triangle with its square corner at `c` and legs along `a` and `b` (unit, on the table). */
function flatRight(color: ColorId, c: [number, number], a: [number, number], b: [number, number]): ModelPiece {
  // Tile corners: (0,0) square corner, (1,0) along x, (0,1) along y, centred on the centroid (1/3, 1/3).
  const u: V3 = [a[0], 0, a[1]];
  const v: V3 = [b[0], 0, b[1]];
  const pos: V3 = [c[0] + (a[0] + b[0]) / 3, Y0, c[1] + (a[1] + b[1]) / 3];
  return { shape: 'rightTriangle', color, pos, u, v };
}

/** An upright or leaning equilateral triangle on the edge p→q, its apex at `apex`. */
function triOnEdge(color: ColorId, p: V3, q: V3, apex: V3): ModelPiece {
  const m = mul(add(p, q), 0.5);
  const v = norm(sub(apex, m));
  return { shape: 'triangle', color, pos: add(m, mul(v, H / 3)), u: norm(sub(q, p)), v };
}

/** A square or rectangle face given its centre and two in-plane directions (u = short side). */
export function face(shape: ShapeId, color: ColorId, pos: V3, u: V3, v: V3): ModelPiece {
  return { shape, color, pos, u: norm(u), v: norm(v) };
}

/** A cube of side 1 standing on the table, centred at (x, z). Bottom, four walls, top. */
export function cube(x: number, z: number, c: [ColorId, ColorId, ColorId, ColorId, ColorId, ColorId], skip: ('left' | 'right' | 'front' | 'back')[] = []): ModelPiece[] {
  const y = Y0 + 0.5;
  const walls: [string, ModelPiece][] = [
    ['front', face('square', c[1], [x, y, z + 0.5], X, Y)],
    ['right', face('square', c[2], [x + 0.5, y, z], Z, Y)],
    ['back', face('square', c[3], [x, y, z - 0.5], X, Y)],
    ['left', face('square', c[4], [x - 0.5, y, z], Z, Y)],
  ];
  return [
    flat('square', c[0], x, z),
    ...walls.filter(([k]) => !skip.includes(k as never)).map(([, p]) => p),
    face('square', c[5], [x, Y0 + 1, z], X, mul(Z, -1)),
  ];
}

/** A square pyramid (all edges 1) on the table at (x, z): base, then four leaning triangles. */
export function squarePyramid(x: number, z: number, base: ColorId, sides: [ColorId, ColorId, ColorId, ColorId]): ModelPiece[] {
  const apex: V3 = [x, Y0 + Math.SQRT1_2, z];
  const c = (dx: number, dz: number): V3 => [x + dx, Y0, z + dz];
  return [
    flat('square', base, x, z),
    triOnEdge(sides[0], c(-0.5, 0.5), c(0.5, 0.5), apex),
    triOnEdge(sides[1], c(0.5, 0.5), c(0.5, -0.5), apex),
    triOnEdge(sides[2], c(0.5, -0.5), c(-0.5, -0.5), apex),
    triOnEdge(sides[3], c(-0.5, -0.5), c(-0.5, 0.5), apex),
  ];
}

/** A triangular pyramid (all edges 1) on the table centred at (x, z), one edge facing the player. */
export function tetra(x: number, z: number, c: [ColorId, ColorId, ColorId, ColorId]): ModelPiece[] {
  // Base corners: front edge at z + r/2, back tip at z - r.
  const r = 1 / Math.sqrt(3);
  const a: V3 = [x - 0.5, Y0, z + r / 2];
  const b: V3 = [x + 0.5, Y0, z + r / 2];
  const t: V3 = [x, Y0, z - r];
  const apex: V3 = [x, Y0 + Math.sqrt(2 / 3), z];
  return [flatTriangleFrom(c[0], [x, z - r], [0, 1]), triOnEdge(c[1], a, b, apex), triOnEdge(c[2], b, t, apex), triOnEdge(c[3], t, a, apex)];
}

/** A tent (triangular prism, length 1 along x) on the table at (x, z): floor, two ends, two roofs. */
export function prism(x: number, z: number, c: [ColorId, ColorId, ColorId, ColorId, ColorId]): ModelPiece[] {
  const e = (dx: number): ModelPiece => triOnEdge(dx < 0 ? c[1] : c[2], [x + dx, Y0, z + 0.5], [x + dx, Y0, z - 0.5], [x + dx, Y0 + H, z]);
  return [
    flat('square', c[0], x, z),
    e(-0.5),
    e(0.5),
    face('square', c[3], [x, Y0 + H / 2, z + 0.25], X, [0, H, -0.5]),
    face('square', c[4], [x, Y0 + H / 2, z - 0.25], X, [0, H, 0.5]),
  ];
}

/** A long box (2 × 1 × 1) along x on the table at (x, z): rectangle floor, sides and roof, square ends. */
export function longBox(x: number, z: number, c: [ColorId, ColorId, ColorId, ColorId, ColorId, ColorId], skipEnd?: 'left' | 'right'): ModelPiece[] {
  const y = Y0 + 0.5;
  const out: ModelPiece[] = [
    face('rectangle', c[0], [x, Y0, z], Z, X),
    face('rectangle', c[1], [x, y, z + 0.5], Y, X),
    face('rectangle', c[2], [x, y, z - 0.5], Y, X),
  ];
  if (skipEnd !== 'left') out.push(face('square', c[3], [x - 1, y, z], Z, Y));
  if (skipEnd !== 'right') out.push(face('square', c[4], [x + 1, y, z], Z, Y));
  out.push(face('rectangle', c[5], [x, Y0 + 1, z], Z, X));
  return out;
}

// ---------- The animals ----------
// Heads, feet and tails lie a small GAP away from the body: if they touched,
// a body that settles a little could press on them and push them into the table.
const GAP = 0.1;

/** 🐢 Shell pyramid with a head in front and a little tail. */
export function turtle(): ModelPiece[] {
  return [
    ...squarePyramid(0, 0, 'green', ['green', 'yellow', 'green', 'yellow']),
    flat('square', 'yellow', 0, 1 + GAP),
    flatTriangleFrom('green', [0, -0.5 - GAP], [0, -1]),
  ];
}

/** 🐭 Triangle body with a pointy nose and a long tail. */
export function mouse(): ModelPiece[] {
  const r = 1 / Math.sqrt(3);
  return [
    ...tetra(0, 0, ['purple', 'purple', 'clear', 'purple']),
    // Nose: points away from the front edge, towards the player.
    flatTriangleFrom('red', [0, r / 2 + H + GAP], [0, -1]),
    // Tail behind the back corner.
    flatRight('orange', [0, -r - GAP], [0, -1], [1, 0]),
  ];
}

/** 🐸 A cube with four flat feet at its corners. */
export function frog(): ModelPiece[] {
  return [
    ...cube(0, 0, ['green', 'green', 'green', 'green', 'green', 'yellow']),
    flatRight('yellow', [-0.5 - GAP, 0.5 + GAP], [-1, 0], [0, 1]),
    flatRight('yellow', [0.5 + GAP, 0.5 + GAP], [1, 0], [0, 1]),
    flatRight('yellow', [-0.5 - GAP, -0.5 - GAP], [-1, 0], [0, -1]),
    flatRight('yellow', [0.5 + GAP, -0.5 - GAP], [1, 0], [0, -1]),
  ];
}

/** 🐟 A tent-shaped body with a tail fin behind and two side fins. */
export function fish(): ModelPiece[] {
  return [
    ...prism(0, 0, ['blue', 'blue', 'blue', 'orange', 'orange']),
    // Tail: its tip touches the back of the body and it fans out behind.
    flatTriangleFrom('orange', [-0.5 - GAP, 0], [-1, 0]),
    flatRight('yellow', [-0.5, 0.5 + GAP], [1, 0], [0, 1]),
    flatRight('yellow', [-0.5, -0.5 - GAP], [1, 0], [0, -1]),
  ];
}

/** 🐶 A long body, a head with two floppy ears, and a wagging tail. */
export function dog(): ModelPiece[] {
  return [
    ...longBox(0, 0, ['orange', 'orange', 'orange', 'orange', 'orange', 'yellow']),
    flat('square', 'yellow', 1.5 + GAP, 0),
    flatTriangleFrom('red', [1.5 + GAP, 0.5 + GAP], [0, 1]),
    flatTriangleFrom('red', [1.5 + GAP, -0.5 - GAP], [0, -1]),
    flatRight('yellow', [-1 - GAP, -0.5], [-1, 0], [0, 1]),
  ];
}

/** 🐘 Big body, a head right next to it, a long trunk and two big ears. */
export function elephant(): ModelPiece[] {
  // The head is a whole cube of its own (two bodies can't share one wall), with a
  // short neck gap so its back wall never rubs the body's front wall.
  const hx = 1.25;
  return [
    ...longBox(-0.5, 0, ['clear', 'clear', 'clear', 'clear', 'clear', 'clear']),
    ...cube(hx, 0, ['blue', 'blue', 'blue', 'blue', 'blue', 'blue']),
    face('rectangle', 'purple', [hx + 1.5 + GAP, Y0, 0], Z, X),
    flatTriangleFrom('purple', [hx, 0.5 + GAP], [0, 1]),
    flatTriangleFrom('purple', [hx, -0.5 - GAP], [0, -1]),
  ];
}

// ---------- The vehicles ----------
// Cars face right (+x). Everything on a wheel base starts at its height, W.
const W = WHEEL_RIDE;

/** A wheel base lying along x, centred at (x, 0). */
const chassis = (color: ColorId, x: number): ModelPiece => ({ shape: 'wheels', color, pos: [x, W, 0], u: Z, v: X });

/** A cabin (no floor: it stands on a wheel base) of side 1, centred at x: two sides, back, windscreen, roof. */
function cabin(x: number, side: ColorId, glass: ColorId, roof: ColorId): ModelPiece[] {
  const y = W + 0.5;
  return [
    face('square', side, [x, y, 0.5], X, Y),
    face('square', side, [x, y, -0.5], X, Y),
    face('square', side, [x - 0.5, y, 0], Z, Y),
    face('square', glass, [x + 0.5, y, 0], Z, Y),
    face('square', roof, [x, W + 1, 0], X, mul(Z, -1)),
  ];
}

/** Two long sides and two ends standing on height `y0`, centred at x. */
function longWalls(x: number, y0: number, side: ColorId, end: ColorId): ModelPiece[] {
  const y = y0 + 0.5;
  return [
    face('rectangle', side, [x, y, 0.5], Y, X),
    face('rectangle', side, [x, y, -0.5], Y, X),
    face('square', end, [x - 1, y, 0], Z, Y),
    face('square', end, [x + 1, y, 0], Z, Y),
  ];
}

/** Two squares leaning together over the length x0..x0+1 at height y, closed by two triangles. */
function tentOn(x0: number, y: number, sides: [ColorId, ColorId], ends: [ColorId, ColorId]): ModelPiece[] {
  const end = (x: number, c: ColorId): ModelPiece => triOnEdge(c, [x, y, 0.5], [x, y, -0.5], [x, y + H, 0]);
  return [
    face('square', sides[0], [x0 + 0.5, y + H / 2, 0.25], X, [0, H, -0.5]),
    face('square', sides[1], [x0 + 0.5, y + H / 2, -0.25], X, [0, H, 0.5]),
    end(x0, ends[0]),
    end(x0 + 1, ends[1]),
  ];
}

/** 🚗 A wheel base with a cabin at the back. */
export function car(): ModelPiece[] {
  return [chassis('red', 0), ...cabin(-0.5, 'red', 'clear', 'red')];
}

/** 🚌 A long box on wheels. */
export function bus(): ModelPiece[] {
  return [chassis('orange', 0), ...longWalls(0, W, 'yellow', 'yellow'), face('rectangle', 'orange', [0, W + 1, 0], Z, X)];
}

/** ⛵ A flat hull, pointed at both ends, with a tent-shaped sail. */
export function boat(): ModelPiece[] {
  return [
    face('rectangle', 'blue', [0, Y0, 0], Z, X),
    flatTriangleFrom('blue', [1 + H, 0], [-1, 0]),
    flatTriangleFrom('blue', [-1 - H, 0], [1, 0]),
    ...tentOn(0, Y0, ['yellow', 'yellow'], ['red', 'red']),
  ];
}

/** ✈️ Wings at the front, a tent-shaped tail at the back, and a pointed nose. */
export function plane(): ModelPiece[] {
  return [
    chassis('blue', 0),
    face('square', 'purple', [0.5, W, 1], X, mul(Z, -1)),
    face('square', 'purple', [0.5, W, -1], X, mul(Z, -1)),
    { ...flatTriangleFrom('red', [1 + H, 0], [-1, 0]), pos: [1 + H / 3, W, 0] },
    ...tentOn(-1, W, ['blue', 'blue'], ['red', 'clear']),
  ];
}

/** 🚌 Two long boxes on top of each other: a double-decker. */
export function doubleDecker(): ModelPiece[] {
  return [
    chassis('red', 0),
    ...longWalls(0, W, 'red', 'red'),
    ...longWalls(0, W + 1, 'red', 'clear'),
    face('rectangle', 'red', [0, W + 2, 0], Z, X),
  ];
}

/** 🚀 Four long walls, a pointed top and four fins lying at its feet. */
export function rocket(): ModelPiece[] {
  const y = Y0 + 1;
  const top = Y0 + 2;
  const apex: V3 = [0, top + Math.SQRT1_2, 0];
  const c = (x: number, z: number): V3 => [x, top, z];
  const g = 0.5 + GAP;
  return [
    flat('square', 'blue', 0, 0),
    face('rectangle', 'clear', [0, y, 0.5], X, Y),
    face('rectangle', 'blue', [0.5, y, 0], Z, Y),
    face('rectangle', 'clear', [0, y, -0.5], X, Y),
    face('rectangle', 'blue', [-0.5, y, 0], Z, Y),
    triOnEdge('red', c(-0.5, 0.5), c(0.5, 0.5), apex),
    triOnEdge('red', c(0.5, 0.5), c(0.5, -0.5), apex),
    triOnEdge('red', c(0.5, -0.5), c(-0.5, -0.5), apex),
    triOnEdge('red', c(-0.5, -0.5), c(-0.5, 0.5), apex),
    flatRight('orange', [-g, g], [-1, 0], [0, 1]),
    flatRight('orange', [g, g], [1, 0], [0, 1]),
    flatRight('orange', [-g, -g], [-1, 0], [0, -1]),
    flatRight('orange', [g, -g], [1, 0], [0, -1]),
  ];
}

/** 🚂 An engine with a cabin, pulling an open wagon (room for passengers). */
export function train(): ModelPiece[] {
  const x = 1.1 + GAP / 2;
  return [
    chassis('green', x),
    ...cabin(x - 0.5, 'green', 'clear', 'red'),
    chassis('blue', -x),
    ...longWalls(-x, W, 'yellow', 'blue'),
  ];
}
