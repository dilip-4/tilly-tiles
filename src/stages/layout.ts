/**
 * Pure geometry for stages (no Three.js): outlines ("slots") of flat tiles on
 * the table, written in picture coordinates, plus fitting a tile pose onto an
 * outline and checking whether a tile fills it.
 *
 * Picture coordinates: x to the right, y up the screen, 1 = a square's edge.
 * On the table that is world x = x, world z = -y (the stage camera looks
 * from +z), so a picture reads the right way up.
 */
import { SHAPES, type ShapeId } from '../tiles/shapes';
import type { ColorId } from '../tiles/palette';

/** A point on the table: [world x, world z]. */
export type XZ = [number, number];

export interface Slot {
  shape: ShapeId;
  color: ColorId;
  /** Outline corners on the table (world x, z). */
  pts: XZ[];
}

/** Picture point → table point. */
const P = (x: number, y: number): XZ => [x, -y];

const H = Math.sqrt(3) / 2;

/** Square with its bottom-left corner at (x, y). */
export function sq(color: ColorId, x: number, y: number): Slot {
  return { shape: 'square', color, pts: [P(x, y), P(x + 1, y), P(x + 1, y + 1), P(x, y + 1)] };
}

/** 1×2 rectangle with its bottom-left corner at (x, y), standing tall or lying wide. */
export function rect(color: ColorId, x: number, y: number, tall = true): Slot {
  const w = tall ? 1 : 2;
  const h = tall ? 2 : 1;
  return { shape: 'rectangle', color, pts: [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)] };
}

/** Equilateral triangle on the edge a→b, pointing to the left of that direction. */
export function tri(color: ColorId, ax: number, ay: number, bx: number, by: number): Slot {
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  // Left-hand normal of a→b, scaled to the triangle's height.
  const cx = mx - (by - ay) * H;
  const cy = my + (bx - ax) * H;
  return { shape: 'triangle', color, pts: [P(ax, ay), P(bx, by), P(cx, cy)] };
}

/** Right triangle with the square corner at (x, y) and legs of 1 along (ux, uy) and (vx, vy). */
export function rt(color: ColorId, x: number, y: number, ux: number, uy: number, vx: number, vy: number): Slot {
  return { shape: 'rightTriangle', color, pts: [P(x, y), P(x + ux, y + uy), P(x + vx, y + vy)] };
}

/** Corners of a regular hexagon of side 1 around (cx, cy), counter-clockwise from the right. */
export function hexCorners(cx = 0, cy = 0): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < 6; k++) out.push([cx + Math.cos((k * Math.PI) / 3), cy + Math.sin((k * Math.PI) / 3)]);
  return out;
}

export function slotCenter(s: Slot): XZ {
  let x = 0;
  let z = 0;
  for (const p of s.pts) {
    x += p[0];
    z += p[1];
  }
  return [x / s.pts.length, z / s.pts.length];
}

/** Move a group of slots so their bounding box is centred on (0, 0). */
export function centered(slots: Slot[], dx = 0, dz = 0): Slot[] {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of slots) {
    for (const [x, z] of s.pts) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  const ox = (minX + maxX) / 2 - dx;
  const oz = (minZ + maxZ) / 2 - dz;
  return slots.map((s) => ({ ...s, pts: s.pts.map(([x, z]) => [x - ox, z - oz] as XZ) }));
}

/**
 * A picture that is the same on both sides of a line: `given` is already on the
 * table, and its reflection is what the child adds. `middle` pieces sit on the
 * line and are given too. 'side' mirrors left to right (line at x = 0),
 * 'water' mirrors top to bottom (line at y = 0). Given pieces come first.
 */
export function mirrored(across: 'side' | 'water', given: Slot[], middle: Slot[] = []): { slots: Slot[]; given: number } {
  const flip = ([x, z]: XZ): XZ => (across === 'side' ? [0 - x, z] : [x, 0 - z]);
  const half = given.map((s) => ({ ...s, pts: s.pts.map(flip) }));
  return { slots: [...given, ...middle, ...half], given: given.length + middle.length };
}

/** Size of a group of slots (width along x, depth along z). */
export function extent(slots: Slot[]): { w: number; d: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of slots) {
    for (const [x, z] of s.pts) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  return { w: maxX - minX, d: maxZ - minZ };
}

/**
 * Where a flat tile of `slot.shape` must sit to cover the outline: centre,
 * turn about the vertical (yaw, radians) and whether it is face down.
 * Tile corners on the table are R_y(yaw)·(x, -y) face up and R_y(yaw)·(x, y)
 * face down, for local corners (x, y); R_y maps (x, z) to
 * (x·cos + z·sin, −x·sin + z·cos), matching Three.js.
 */
export function fitPose(slot: Slot, eps = 1e-3): { x: number; z: number; yaw: number; flip: boolean } | null {
  const local = SHAPES[slot.shape].polygon;
  if (local.length !== slot.pts.length) return null;
  const [cx, cz] = slotCenter(slot);
  const target = slot.pts.map(([x, z]) => [x - cx, z - cz] as XZ);
  for (const flip of [false, true]) {
    const m = local.map((p) => [p.x, flip ? p.y : -p.y] as XZ);
    const m0 = m[0] as XZ;
    for (const t of target) {
      const yaw = Math.atan2(m0[1], m0[0]) - Math.atan2(t[1], t[0]);
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const ok = m.every(([x, z]) => {
        const rx = x * c + z * s;
        const rz = -x * s + z * c;
        return target.some(([tx, tz]) => Math.hypot(tx - rx, tz - rz) < eps);
      });
      if (ok) return { x: cx, z: cz, yaw, flip };
    }
  }
  return null;
}

/** True when a tile's corners (on the table) cover the outline's corners. */
export function coversSlot(slot: Slot, tileShape: ShapeId, corners: XZ[], tolerance: number): boolean {
  if (tileShape !== slot.shape || corners.length !== slot.pts.length) return false;
  return slot.pts.every(([x, z]) => corners.some(([cx, cz]) => Math.hypot(cx - x, cz - z) < tolerance));
}
