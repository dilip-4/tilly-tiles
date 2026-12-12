/**
 * Bridges and arches to build (pure maths, no Three.js). Same frame as the other
 * models: x right, y up, z towards the player. A river runs away from the player
 * along z, `RIVER` units to each side of x = 0, and bridges cross it along x.
 */
import type { ColorId } from '../tiles/palette';
import type { ShapeId } from '../tiles/shapes';
import { Y0, face, flat, type ModelPiece, type V3 } from './models';

/** Half the width of the river. */
export const RIVER = 1;
/** Height of a road that stands on tiles. */
const ROAD = 1;
/** How far a ramp (a rectangle) reaches along the table while it climbs to the road. */
const RAMP = Math.sqrt(4 - (ROAD - Y0) ** 2);

const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];

/** A rectangle leaning from the table up to the road's end at `x`; `out` is the way down (-1 left, 1 right). */
function ramp(color: ColorId, x: number, out: -1 | 1): ModelPiece {
  return face('rectangle', color, [x + (out * RAMP) / 2, (Y0 + ROAD) / 2, 0], Z, [-out * RAMP, ROAD - Y0, 0]);
}

/** A little table: two walls facing the player and a road on top, from x - 0.5 to x + 0.5. */
function pier(x: number, wall: ColorId, top: ColorId): ModelPiece[] {
  return [
    face('square', wall, [x, ROAD / 2, 0.5], X, Y),
    face('square', wall, [x, ROAD / 2, -0.5], X, Y),
    face('square', top, [x, ROAD, 0], X, [0, 0, -1]),
  ];
}

/**
 * Where a tile tapped in the tray can go to help along: the next open stretch
 * over the river, up on the broken road or flat on the water. `taken` says
 * whether something is already there.
 */
export function nextPlank(shape: ShapeId, onRoad: boolean, taken: (x: number, y: number, z: number) => boolean): ModelPiece | null {
  const y = onRoad ? ROAD : Y0;
  const free = (...xs: number[]): boolean => !xs.some((x) => taken(x, y, 0));
  if (shape === 'square') {
    const x = [-0.5, 0.5].find((at) => free(at - 0.35, at, at + 0.35));
    return x === undefined ? null : face('square', 'red', [x, y, 0], X, [0, 0, -1]);
  }
  if (shape === 'rectangle' && free(-0.85, -0.5, 0, 0.5, 0.85)) return face('rectangle', 'red', [0, y, 0], Z, [-1, 0, 0]);
  return null;
}

/** Three squares laid flat across the water. */
export function plankBridge(): ModelPiece[] {
  return [flat('square', 'orange', -1, 0), flat('square', 'yellow', 0, 0), flat('square', 'orange', 1, 0)];
}

/** Two rectangles leaning against each other. */
export function humpBridge(): ModelPiece[] {
  return [ramp('red', 0, -1), ramp('yellow', 0, 1)];
}

/** Half of a hexagon standing on its ends: two leaning squares and a flat one that locks them. */
function archAt(z: number, side: ColorId, top: ColorId): ModelPiece[] {
  const h = Math.sqrt(3) / 2;
  const lean = (s: -1 | 1): ModelPiece => face('square', side, [s * 0.75, Y0 + h / 2, z], Z, [-s * 0.5, h, 0]);
  return [lean(-1), lean(1), face('square', top, [0, Y0 + h, z], X, [0, 0, -1])];
}

export function arch(): ModelPiece[] {
  return archAt(0, 'purple', 'yellow');
}

/** Three arches in a row. */
export function tunnel(): ModelPiece[] {
  return [...archAt(-1, 'blue', 'green'), ...archAt(0, 'purple', 'yellow'), ...archAt(1, 'blue', 'green')];
}

/** A pier on each bank with its ramp, and a long road between them (last). */
export function towerBridge(): ModelPiece[] {
  return [
    ...pier(-1.5, 'blue', 'clear'),
    ...pier(1.5, 'blue', 'clear'),
    ramp('red', -2, -1),
    ramp('red', 2, 1),
    face('rectangle', 'red', [0, ROAD, 0], Z, X),
  ];
}

/** Everything but the road in the middle: the child mends it with any tiles they like. */
export function brokenBridge(): ModelPiece[] {
  return towerBridge().slice(0, -1);
}
