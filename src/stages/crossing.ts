/**
 * Can somebody walk across what has been built, and can a boat sail under it?
 * Pure maths on the tiles' corners (no Three.js), unit-tested.
 */
import type { FigureKind } from '../toys/figureKinds';
import { RIVER } from './bridges';
import type { ModelPiece, V3 } from './models';

/** Who wants to get to the other side, and what is in the way. */
export interface Crossing {
  who: FigureKind;
  /** 'over' a river on the bridge, or 'under' an arch along a path. */
  way: 'over' | 'under';
  /** A little boat sails by once the bridge is done. */
  boat?: boolean;
}

/** Steepest tile that can be walked on: the upward part of its normal (about 45 degrees). */
const MIN_UP = 0.7;
/** Highest hop up, and deepest hop down. */
const HOP_UP = 1.25;
const HOP_DOWN = 2.3;
/** Distance between two footsteps that are checked. */
const STEP = 0.05;
/** A gap in the road this long is simply stepped over. */
const GAP = 0.25;
/** Room a boat needs: half its width, and its height. */
export const BOAT = { half: 0.3, height: 0.72 } as const;

/** Height of a tile's middle plane at (x, z), or null when it isn't there or is too steep to walk on. */
export function heightAt(poly: V3[], x: number, z: number): number | null {
  const [a, b, c] = poly as [V3, V3, V3];
  const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n);
  if (Math.abs(n[1]) / l < MIN_UP) return null;
  // Same side of every edge, seen from above.
  let side = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as V3;
    const q = poly[(i + 1) % poly.length] as V3;
    const s = (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
    if (Math.abs(s) < 1e-9) continue;
    if (side && Math.sign(s) !== side) return null;
    side = Math.sign(s);
  }
  return a[1] - (n[0] * (x - a[0]) + n[2] * (z - a[2])) / n[1];
}

/** A tile that can be walked on, and the part of the table it is over (most footsteps miss most tiles). */
interface Slab {
  poly: V3[];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

function slab(poly: V3[]): Slab | null {
  const [cx, , cz] = poly.reduce((s, p) => [s[0] + p[0] / poly.length, 0, s[2] + p[2] / poly.length], [0, 0, 0]);
  if (heightAt(poly, cx, cz) === null) return null;
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[2]);
  return { poly, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}

/** One line across the river: how much of the water has something to walk on, and the footsteps if all of it can be crossed. */
function lane(all: Slab[], z: number, reach: number): { covered: number; path: V3[] | null } {
  const polys = all.filter((s) => z >= s.z0 && z <= s.z1);
  const path: V3[] = [];
  let y = 0;
  let gap = 0;
  let ok = true;
  let wet = 0;
  let dry = 0;
  const n = Math.round((2 * reach) / STEP);
  for (let i = 0; i <= n; i++) {
    const x = -reach + i * STEP;
    const water = Math.abs(x) < RIVER - 0.01;
    const hs = polys.flatMap((p) => (x < p.x0 || x > p.x1 ? [] : (heightAt(p.poly, x, z) ?? [])));
    if (water) {
      wet++;
      if (hs.length) dry++;
    } else hs.push(0);
    // The highest thing that can be hopped onto.
    const here = hs.filter((h) => h <= y + HOP_UP && h >= y - HOP_DOWN);
    if (!here.length) {
      gap += STEP;
      if (gap > GAP) ok = false;
      path.push([x, y, z]);
      continue;
    }
    gap = 0;
    y = Math.max(...here);
    path.push([x, y, z]);
  }
  return { covered: dry / wet, path: ok ? path : null };
}

/**
 * The way from the left bank to the right one over the tiles (any line across,
 * the one nearest the middle wins), and how much of the river is bridged so far.
 */
export function findCrossing(all: V3[][], reach = RIVER + 1): { progress: number; path: V3[] | null } {
  const polys = all.map(slab).filter((s) => s !== null);
  let progress = 0;
  if (!polys.length) return { progress, path: null };
  for (let i = 0; i <= 20; i++) {
    const z = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.25;
    const l = lane(polys, z, reach);
    if (l.path) return { progress: 1, path: l.path };
    progress = Math.max(progress, l.covered);
  }
  return { progress: progress * 0.95, path: null };
}

/** Something rests on the table near each bank: without a leg on one side a raised road only tips over. */
export function bothBanks(polys: V3[][]): boolean {
  const near = (side: -1 | 1): boolean => polys.some((poly) => poly.some((p) => p[1] < 0.15 && p[0] * side > RIVER * 0.5));
  return near(-1) && near(1);
}

/** Where a square must stand to hold up the loose end of a raised road, if there is one. */
export function missingLeg(polys: V3[][], reach?: number): ModelPiece | null {
  if (bothBanks(polys) || !findCrossing(polys, reach).path) return null;
  let best: { x: number; z: number } | null = null;
  const side = polys.some((poly) => poly.some((p) => p[1] < 0.15 && p[0] < -RIVER * 0.5)) ? 1 : -1;
  for (const poly of polys) {
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length] as V3;
      // An edge one tile up that runs along the river.
      if (Math.abs(p[1] - 1) > 0.15 || Math.abs(q[1] - 1) > 0.15 || Math.abs(p[0] - q[0]) > 0.15 || Math.abs(Math.abs(p[2] - q[2]) - 1) > 0.1) return;
      const x = (p[0] + q[0]) / 2;
      if (x * side > RIVER * 0.5 && (!best || x * side > best.x * side)) best = { x, z: (p[2] + q[2]) / 2 };
    });
  }
  const at = best as { x: number; z: number } | null;
  return at && { shape: 'square', color: 'red', pos: [at.x, 0.5, at.z], u: [0, 0, 1], v: [0, 1, 0] };
}

/** Nothing hangs (or lies) in the middle of the river below the top of the boat's sail. */
export function boatFits(polys: V3[][]): boolean {
  return polys.every((poly) => {
    let pts = poly;
    for (const s of [-1, 1]) {
      // Keep the part of the tile inside the boat's lane.
      const inside = (p: V3): number => BOAT.half - s * p[0];
      const out: V3[] = [];
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length] as V3;
        const a = inside(p);
        const b = inside(q);
        if (a >= 0) out.push(p);
        if (a * b < 0) {
          const k = a / (a - b);
          out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k]);
        }
      });
      pts = out;
    }
    return pts.every((p) => p[1] > BOAT.height);
  });
}

/** Footsteps with a little jump wherever the road goes up or down a step. */
export function withHops(path: V3[]): V3[] {
  const out = path.map((p) => [...p] as V3);
  const half = 5;
  for (let i = 1; i < path.length; i++) {
    const from = (path[i - 1] as V3)[1];
    const to = (path[i] as V3)[1];
    if (Math.abs(to - from) < 0.15) continue;
    for (let k = -half; k <= half; k++) {
      const p = out[i + k];
      if (!p) continue;
      const t = (k + half) / (2 * half);
      // Up first, then along; down the other way round.
      const s = Math.min(1, Math.max(0, to > from ? t * 2 : t * 2 - 1));
      p[1] = from + (to - from) * s * s * (3 - 2 * s) + Math.sin(Math.PI * t) * 0.22;
    }
  }
  return out;
}
