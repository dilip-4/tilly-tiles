/**
 * Shadow Shapes: a lamp lies on the table, tiles stand up in front of it, and
 * their shadows make a picture on the wall. The nearer the lamp, the bigger
 * the shadow. Pure maths (no Three.js), unit-tested.
 *
 * The lamp is at table height, so every shadow stands on the bottom of the
 * wall and simply grows by a factor. Wall coordinates: x right, y up.
 */
import { SHAPES, type ShapeId } from '../tiles/shapes';
import type { ColorId } from '../tiles/palette';
import type { V3 } from './models';

export type P2 = [number, number];

export const LAMP_Z = 3.2;
export const WALL_Z = -2;
const DEPTH = LAMP_Z - WALL_Z;
/** Half the width and the height of the wall that pictures are made on. */
export const WALL = { half: 2.5, height: 3.5 } as const;
/** Where tiles may stand: not through the wall, and not on top of the lamp. */
const NEAR_WALL = -1.6;
const NEAR_LAMP = 1.6;
/** Tiles side by side must not stand inside each other. */
const GAP = 0.1;

/** One tile standing up: which way round it is, and how big and where its shadow is. */
export interface Caster {
  shape: ShapeId;
  color: ColorId;
  /** Which of its ways up (see `TURNS`). */
  turn: number;
  /** How many times bigger than the tile the shadow is. */
  size: number;
  /** The middle of the shadow on the wall. */
  x: number;
}

/** The ways up a tap goes through, as angles (radians, anticlockwise from its usual way up). */
const Q = Math.PI / 2;
export const TURNS: Record<ShapeId, number[]> = {
  square: [0, Q / 2],
  triangle: [0, Q, 2 * Q, 3 * Q],
  rightTriangle: [0, Q, 2 * Q, 3 * Q],
  rectangle: [0, Q],
  wheels: [0, Q],
};

/** The tile's corners seen from the front, turned, standing on y = 0 with x = 0 in the middle. */
function outline(shape: ShapeId, turn: number): { pts: P2[]; cx: number; lift: number; width: number } {
  const a = TURNS[shape][turn] ?? 0;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const raw = SHAPES[shape].polygon.map((p): P2 => [p.x * c - p.y * s, p.x * s + p.y * c]);
  const xs = raw.map((p) => p[0]);
  const lift = -Math.min(...raw.map((p) => p[1]));
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const cx = (lo + hi) / 2;
  return { pts: raw.map(([x, y]): P2 => [x - cx, y + lift]), cx, lift, width: hi - lo };
}

export const sizeAt = (z: number): number => DEPTH / Math.max(0.05, LAMP_Z - z);
const depthFor = (size: number): number => LAMP_Z - DEPTH / size;

/** Where the tile stands for this shadow: its centre, and its turn as an angle. */
export function standFor(c: Caster): { pos: V3; angle: number } {
  const o = outline(c.shape, c.turn);
  return { pos: [c.x / c.size - o.cx, o.lift, depthFor(c.size)], angle: TURNS[c.shape][c.turn] ?? 0 };
}

/** The shadow a standing tile makes. */
export function shadowOf(c: Caster): P2[] {
  return outline(c.shape, c.turn).pts.map(([x, y]): P2 => [x * c.size + c.x, y * c.size]);
}

/** Where light from the lamp through a point lands on the wall; null at the lamp itself or behind it. */
export function cast(p: V3): P2 | null {
  const d = LAMP_Z - p[2];
  if (d < 0.2) return null;
  return [(p[0] * DEPTH) / d, (p[1] * DEPTH) / d];
}

/** A tile as it is now, read as a standing one: nearest way up, kept inside the stage. */
export function casterAt(shape: ShapeId, color: ColorId, pos: V3, angle: number): Caster {
  const ways = TURNS[shape];
  // A square looks the same every quarter turn, a rectangle every half turn.
  const same = shape === 'square' ? Q : shape === 'rectangle' || shape === 'wheels' ? 2 * Q : 4 * Q;
  let turn = 0;
  let best = Infinity;
  ways.forEach((w, i) => {
    const d = Math.abs(((((angle - w) % same) + same * 1.5) % same) - same / 2);
    if (d < best - 1e-6) {
      best = d;
      turn = i;
    }
  });
  const size = sizeAt(Math.min(NEAR_LAMP, Math.max(NEAR_WALL, pos[2])));
  const x = (pos[0] + outline(shape, turn).cx) * size;
  const edge = WALL.half - 0.3;
  return { shape, color, turn, size, x: Math.min(edge, Math.max(-edge, x)) };
}

/** The picture's piece this tile is nearly making, if any. */
export function nearest(c: Caster, picture: Caster[], taken: (i: number) => boolean): number {
  let best = -1;
  let bestD = 1;
  picture.forEach((p, i) => {
    if (p.shape !== c.shape || p.turn !== c.turn || taken(i)) return;
    const d = Math.hypot((p.x - c.x) / 0.9, Math.log(p.size / c.size) / 0.3);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** Is this tile making that piece of the picture? */
export function makes(c: Caster, p: Caster): boolean {
  return c.shape === p.shape && c.turn === p.turn && Math.abs(c.x - p.x) < 0.12 && Math.abs(c.size - p.size) < 0.1;
}

/** Do these two stand inside each other? */
export function bump(a: Caster, b: Caster): boolean {
  const wide = (c: Caster): number => outline(c.shape, c.turn).width / 2;
  return Math.abs(depthFor(a.size) - depthFor(b.size)) < GAP && Math.abs(a.x / a.size - b.x / b.size) < wide(a) + wide(b) - 0.02;
}

/** The same shadow, or a tiny bit bigger or smaller, so the tile isn't inside another. */
export function clear(c: Caster, others: Caster[]): Caster {
  const z0 = depthFor(c.size);
  for (let i = 0; i < 40; i++) {
    const z = z0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * GAP;
    if (z < NEAR_WALL - 1e-6 || z > NEAR_LAMP + 1e-6) continue;
    const size = sizeAt(z);
    // Stay on the same spot of the table, only a step nearer or further.
    const m = { ...c, size, x: (c.x / c.size) * size };
    if (!others.some((o) => bump(m, o))) return m;
  }
  return c;
}

/** Where a tile tapped in the tray goes: well back, with a small shadow, beside the others. */
export function waitingSpot(shape: ShapeId, color: ColorId, others: Caster[]): Caster {
  for (const z of [-0.7, -0.2, -1.2]) {
    for (const x of [0, -1.1, 1.1]) {
      const size = sizeAt(z);
      const c: Caster = { shape, color, turn: 0, size, x: x * size };
      if (!others.some((o) => bump(c, o))) return c;
    }
  }
  return clear({ shape, color, turn: 0, size: sizeAt(-0.7), x: 0 }, others);
}

/**
 * How far back to stand, and how far along the table to look, so that the whole wall and the lamp are
 * seen between the bars at the top and bottom of the screen (`top`, `bottom`: how much of it they cover).
 */
export function seeAll(aspect: number, fov: number, phi: number, lookY: number, top: number, bottom: number): { radius: number; z: number } {
  const t = Math.tan(fov / 2);
  const hi = 1 - 2 * top;
  const lo = -1 + 2 * bottom;
  // Where a point in the middle of the stage is on the screen, from -1 (bottom) to 1 (top).
  const at = (y: number, z: number, r: number, lookZ: number): number => {
    const dy = y - lookY;
    const dz = z - lookZ;
    return (dy * Math.sin(phi) - dz * Math.cos(phi)) / ((r - dy * Math.cos(phi) - dz * Math.sin(phi)) * t);
  };
  const wide = (WALL.half * 2 + 0.6) / (0.83 * aspect) - 1;
  for (let radius = Math.min(22, Math.max(9.5, wide)); radius < 30; radius += 0.25) {
    let best: number | null = null;
    let off = Infinity;
    for (let z = -3; z <= 3; z += 0.1) {
      const over = hi - at(WALL.height + 0.1, WALL_Z, radius, z);
      const under = at(0, LAMP_Z + 0.4, radius, z) - lo;
      if (over < 0 || under < 0 || Math.abs(over - under) >= off) continue;
      off = Math.abs(over - under);
      best = z;
    }
    if (best !== null) return { radius, z: best };
  }
  return { radius: 22, z: 0.3 };
}

const STEP = 0.07;
const COLS = Math.ceil((WALL.half * 2) / STEP);
const ROWS = Math.ceil(WALL.height / STEP);

function inside(poly: P2[], x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i] as P2;
    const [bx, by] = poly[(i + 1) % poly.length] as P2;
    const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(c) < 1e-9) continue;
    if (sign && Math.sign(c) !== sign) return false;
    sign = Math.sign(c);
  }
  return true;
}

/** Which squares of the wall are in shadow. */
function dark(polys: P2[][]): Uint8Array {
  const out = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = -WALL.half + (c + 0.5) * STEP;
      const y = (r + 0.5) * STEP;
      if (polys.some((p) => inside(p, x, y))) out[r * COLS + c] = 1;
    }
  }
  return out;
}

/** How alike two pictures of shadow are, 0..1 (what they share, over everything either covers). */
export function alike(a: P2[][], b: P2[][]): number {
  const x = dark(a);
  const y = dark(b);
  let both = 0;
  let any = 0;
  for (let i = 0; i < x.length; i++) {
    if (x[i] && y[i]) both++;
    if (x[i] || y[i]) any++;
  }
  return any ? both / any : 0;
}

/** This alike counts as the same picture. */
export const SAME = 0.965;

const MIXES: [ColorId, ColorId, ColorId][] = [
  ['blue', 'yellow', 'green'],
  ['red', 'blue', 'purple'],
];

/** Two colours whose shadows overlap to make a third, if that can be seen on the wall. */
export function mixed(tiles: { color: ColorId; poly: P2[] }[]): [ColorId, ColorId, ColorId] | null {
  for (const m of MIXES) {
    for (const a of tiles.filter((t) => t.color === m[0])) {
      for (const b of tiles.filter((t) => t.color === m[1])) {
        const x = dark([a.poly]);
        const y = dark([b.poly]);
        let n = 0;
        for (let i = 0; i < x.length; i++) if (x[i] && y[i]) n++;
        if (n * STEP * STEP > 0.15) return m;
      }
    }
  }
  return null;
}

// ---------- Pictures ----------

const c = (shape: ShapeId, color: ColorId, turn: number, size: number, x: number): Caster => ({ shape, color, turn, size, x });

export const bigSquare = (): Caster[] => [c('square', 'blue', 0, 2, 0)];
/** They overlap, and yellow over blue is green. */
export const mountains = (): Caster[] => [c('triangle', 'blue', 0, 3, -0.5), c('triangle', 'yellow', 0, 2.2, 0.8)];
export const kite = (): Caster[] => [c('square', 'red', 1, 2.1, 0), c('triangle', 'yellow', 0, 1.5, 0)];
/** A square on its tip behind a lying rectangle: only its top shows, and that's the roof. */
export const house = (): Caster[] => [c('rectangle', 'yellow', 1, 1.5, 0), c('square', 'red', 1, 2.12, 0)];
export const fish = (): Caster[] => [c('square', 'orange', 1, 1.9, -0.75), c('triangle', 'orange', 1, 2.3, 1.2)];
export const crown = (): Caster[] => [c('triangle', 'orange', 0, 2.75, 0), c('rightTriangle', 'yellow', 0, 2.4, -0.4), c('rightTriangle', 'yellow', 1, 2.2, 0.5)];
/** Two right triangles make the ears, and the square fills in the face between them. */
export const catFace = (): Caster[] => [c('square', 'orange', 0, 2, 0), c('rightTriangle', 'orange', 0, 2.8, 0), c('rightTriangle', 'orange', 1, 2.6, 0.1)];
