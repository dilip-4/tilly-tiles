import { LIMITS, WORLD } from '../config';
import type { Connection } from '../snap/ConnectionGraph';
import { PALETTE, type ColorId } from '../tiles/palette';
import { SHAPES, type ShapeId } from '../tiles/shapes';
import type { BuildSnapshot, TileRecord } from '../tiles/TileManager';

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
  const raw = v as { tiles?: unknown; connections?: unknown };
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
  return { tiles, connections };
}
