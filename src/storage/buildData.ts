import { LIMITS, WORLD } from '../config';
import type { Connection } from '../snap/ConnectionGraph';
import { PALETTE, type ColorId } from '../tiles/palette';
import { SHAPES, type ShapeId } from '../tiles/shapes';
import type { BuildSnapshot, TileRecord } from '../tiles/TileManager';
import { isFigure } from '../toys/figureKinds';
import type { ToyRecord } from '../toys/Toys';
import { isTrack, runReach, type RunRecord, type TrackPiece } from '../toys/track';

const COLORS = new Set<string>(PALETTE.map((c) => c.id));
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nums = (v: unknown, n: number): number[] | null => (Array.isArray(v) && v.length === n && v.every(isNum) ? (v as number[]) : null);

/**
 * Turn saved data (which may be old, cut short or edited by hand) into a
 * build that is safe to load: known shapes and colours, sensible positions,
 * unit rotations, no more tiles than allowed, and joins only between tiles
 * that exist, each tile edge used once. Returns null if nothing usable is left.
 */
export function cleanBuild(v: unknown): BuildSnapshot | null {
  if (!v || typeof v !== 'object') return null;
  const raw = v as { tiles?: unknown; connections?: unknown; toys?: unknown; runs?: unknown };
  if (!Array.isArray(raw.tiles)) return null;

  const tiles: TileRecord[] = [];
  const ids = new Set<number>();
  const reach = WORLD.tableRadius;
  for (const item of raw.tiles) {
    if (tiles.length >= LIMITS.maxTiles) break;
    const r = item as Partial<Record<keyof TileRecord, unknown>>;
    if (!r || !Number.isInteger(r.id) || ids.has(r.id as number)) continue;
    if (typeof r.shape !== 'string' || !(r.shape in SHAPES)) continue;
    if (typeof r.color !== 'string' || !COLORS.has(r.color)) continue;
    const p = nums(r.p, 3);
    const q = nums(r.q, 4);
    if (!p || !q) continue;
    const [x, y, z] = p as [number, number, number];
    if (Math.abs(x) > reach || Math.abs(z) > reach || y < -1 || y > 60) continue;
    const len = Math.hypot(...q);
    if (len < 1e-6) continue;
    ids.add(r.id as number);
    tiles.push({
      id: r.id as number,
      shape: r.shape as ShapeId,
      color: r.color as ColorId,
      p: [x, y, z],
      q: q.map((c) => c / len) as [number, number, number, number],
    });
  }

  const connections: Connection[] = [];
  const used = new Set<string>();
  if (Array.isArray(raw.connections)) {
    for (const item of raw.connections) {
      const c = item as Partial<Connection>;
      if (!c || typeof c.segA !== 'string' || typeof c.segB !== 'string') continue;
      if (!ids.has(c.a as number) || !ids.has(c.b as number) || c.a === c.b) continue;
      const ka = `${c.a}:${c.segA}`;
      const kb = `${c.b}:${c.segB}`;
      if (used.has(ka) || used.has(kb)) continue;
      used.add(ka);
      used.add(kb);
      connections.push({ a: c.a as number, segA: c.segA, b: c.b as number, segB: c.segB });
    }
  }
  const toys = cleanToys(raw.toys);
  const runs = cleanRuns(raw.runs);
  return { tiles, connections, ...(toys.length ? { toys } : {}), ...(runs.length ? { runs } : {}) };
}

function cleanToys(v: unknown): ToyRecord[] {
  const out: ToyRecord[] = [];
  const ids = new Set<number>();
  for (const item of Array.isArray(v) ? v : []) {
    if (out.length >= LIMITS.maxFigures) break;
    const r = item as Partial<Record<keyof ToyRecord, unknown>> | null;
    const p = nums(r?.p, 3) as [number, number, number] | null;
    if (!r || !p || !isFigure(r.k) || !isNum(r.yaw) || !Number.isInteger(r.id) || ids.has(r.id as number)) continue;
    if (Math.hypot(p[0], p[2]) > WORLD.tableRadius || p[1] < -1 || p[1] > 60) continue;
    ids.add(r.id as number);
    out.push({ id: r.id as number, k: r.k, p, yaw: r.yaw });
  }
  return out;
}

function cleanRuns(v: unknown): RunRecord[] {
  const out: RunRecord[] = [];
  let left: number = LIMITS.maxTrack;
  for (const item of Array.isArray(v) ? v : []) {
    const r = item as Partial<Record<keyof RunRecord, unknown>> | null;
    if (!r || !isNum(r.x) || !isNum(r.z) || !isNum(r.yaw) || !Array.isArray(r.pieces)) continue;
    const pieces = (r.pieces as (Partial<Record<keyof TrackPiece, unknown>> | null)[])
      .filter((p) => !!p && typeof p.k === 'string' && isTrack(p.k) && typeof p.c === 'string' && COLORS.has(p.c))
      .slice(0, left)
      .map((p) => ({ k: p?.k, c: p?.c, f: p?.f === true }) as TrackPiece);
    const run = { x: r.x, z: r.z, yaw: r.yaw, pieces };
    if (!pieces.length || runReach(run) > WORLD.tableRadius) continue;
    left -= pieces.length;
    out.push(run);
  }
  return out;
}

/** Nothing at all on the table. */
export const isEmptyBuild = (b: BuildSnapshot): boolean => !b.tiles.length && !b.toys?.length && !b.runs?.length;
