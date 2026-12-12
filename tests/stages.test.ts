import { describe, expect, it } from 'vitest';
import { coversSlot, fitPose, sq, tri, rt, type Slot, type XZ } from '../src/stages/layout';
import { ALL_STAGES, WORLDS, nextStage } from '../src/stages/stages';
import { recordStars, stageUnlocked, starsFor, totalStars, worldUnlocked, type Progress } from '../src/stages/progress';
import { SHAPES } from '../src/tiles/shapes';
import type { ColorId } from '../src/tiles/palette';
import { exact, stillNeeded, tally, tooMany } from '../src/stages/recipe';
import { dailyStage, dayKey, parseDaily } from '../src/stages/daily';

/** A year of Daily Puzzles, starting on a fixed day. */
const YEAR = Array.from({ length: 366 }, (_, i) => dailyStage(new Date(2026, 0, 1 + i)));

/** Tile corners on the table for a pose, the same maths as the app (Three.js R_y). */
function cornersAt(slot: Slot): XZ[] {
  const pose = fitPose(slot);
  if (!pose) throw new Error('no pose');
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  return SHAPES[slot.shape].polygon.map((p) => {
    const x = p.x;
    const z = pose.flip ? p.y : -p.y;
    return [pose.x + x * c + z * s, pose.z - x * s + z * c] as XZ;
  });
}

/** Separating-axis overlap test for convex outlines, shrunk a little so touching edges don't count. */
function overlaps(a: XZ[], b: XZ[]): boolean {
  const shrink = (pts: XZ[]): XZ[] => {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    return pts.map(([x, z]) => [cx + (x - cx) * 0.97, cz + (z - cz) * 0.97] as XZ);
  };
  const A = shrink(a);
  const B = shrink(b);
  for (const poly of [A, B]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i] as XZ;
      const q = poly[(i + 1) % poly.length] as XZ;
      const nx = q[1] - p[1];
      const nz = p[0] - q[0];
      const proj = (pts: XZ[]): [number, number] => {
        const d = pts.map(([x, z]) => x * nx + z * nz);
        return [Math.min(...d), Math.max(...d)];
      };
      const [a0, a1] = proj(A);
      const [b0, b1] = proj(B);
      if (a1 <= b0 || b1 <= a0) return false;
    }
  }
  return true;
}

const r3 = (v: number): number => Math.round(v * 1000) + 0;
const key = ([x, z]: XZ): string => `${r3(x)},${r3(z)}`;
/** Edges split into unit segments (a rectangle's long side has two magnets). */
function edges(s: Slot): string[] {
  const out: string[] = [];
  s.pts.forEach((p, i) => {
    const q = s.pts[(i + 1) % s.pts.length] as XZ;
    const n = Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]));
    for (let k = 0; k < n; k++) {
      const a: XZ = [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n];
      const b: XZ = [p[0] + ((q[0] - p[0]) * (k + 1)) / n, p[1] + ((q[1] - p[1]) * (k + 1)) / n];
      out.push([key(a), key(b)].sort().join('|'));
    }
  });
  return out;
}

/** Each outline shares a whole edge with another, and they all hang together. */
function edgeConnected(slots: Slot[]): boolean {
  if (slots.length < 2) return true;
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) {
    const i = stack.pop() as number;
    const ei = new Set(edges(slots[i] as Slot));
    slots.forEach((s, j) => {
      if (!seen.has(j) && edges(s).some((e) => ei.has(e))) {
        seen.add(j);
        stack.push(j);
      }
    });
  }
  return seen.size === slots.length;
}

function layouts(): { id: string; slots: Slot[] }[] {
  const out: { id: string; slots: Slot[] }[] = [];
  for (const s of [...ALL_STAGES, ...YEAR]) {
    const g = s.goal;
    if (g.kind === 'pattern') out.push({ id: s.id, slots: g.slots });
    if (g.kind === 'fold') out.push({ id: s.id, slots: g.start });
    if (g.kind === 'shape') out.push({ id: s.id, slots: g.net });
    if (g.kind === 'quake' && g.net) out.push({ id: s.id, slots: g.net });
  }
  return out;
}

describe('stage layouts', () => {
  it('every outline is a real tile pose', () => {
    for (const { id, slots } of layouts()) {
      for (const s of slots) expect(fitPose(s), `${id} ${s.shape}`).not.toBeNull();
    }
  });

  it('a tile placed at the fitted pose covers its outline', () => {
    for (const { slots } of layouts()) {
      for (const s of slots) expect(coversSlot(s, s.shape, cornersAt(s), 0.01)).toBe(true);
    }
  });

  it('outlines never overlap and always join edge to edge', () => {
    for (const { id, slots } of layouts()) {
      for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
          expect(overlaps(slots[i]!.pts, slots[j]!.pts), `${id}: ${i} overlaps ${j}`).toBe(false);
        }
      }
      expect(edgeConnected(slots), `${id} is in one piece`).toBe(true);
    }
  });

  it('fits right triangles pointing either way', () => {
    expect(fitPose(rt('red', 0, 0, -1, 0, 0, 1))).not.toBeNull();
    expect(fitPose(rt('red', 0, 0, 1, 0, 0, 1))).not.toBeNull();
    expect(fitPose(rt('red', 0, 0, 1, 0, 0, -1))).not.toBeNull();
  });

  it('a different shape or a tile off by a lot does not count', () => {
    const s = sq('red', 0, 0);
    const t = tri('red', 0, 0, 1, 0);
    expect(coversSlot(s, 'triangle', t.pts, 0.2)).toBe(false);
    const shifted = s.pts.map(([x, z]) => [x + 0.5, z] as XZ);
    expect(coversSlot(s, 'square', shifted, 0.2)).toBe(false);
    const nudged = s.pts.map(([x, z]) => [x + 0.1, z - 0.05] as XZ);
    expect(coversSlot(s, 'square', nudged, 0.2)).toBe(true);
  });

  it('stage ids are unique and chain to the next stage', () => {
    const ids = ALL_STAGES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(nextStage('flat-1')?.id).toBe('flat-2');
    expect(nextStage('flat-6')?.id).toBe('mirror-1');
    expect(nextStage('mirror-7')?.id).toBe('count-1');
    expect(nextStage('count-7')?.id).toBe('fold-1');
    expect(nextStage(ids[ids.length - 1]!)).toBeNull();
  });
});

describe('mirror pictures', () => {
  const stages = ALL_STAGES.filter((s) => s.goal.kind === 'pattern' && s.goal.mirror);

  it('are the same on both sides, colours included', () => {
    expect(stages.length).toBe(7);
    for (const s of stages) {
      const g = s.goal;
      if (g.kind !== 'pattern') continue;
      const look = (x: Slot, f: (p: XZ) => XZ): string => `${x.shape} ${x.color} ${x.pts.map((p) => key(f(p))).sort().join(' ')}`;
      const flip = ([x, z]: XZ): XZ => (g.mirror === 'side' ? [-x, z] : [x, -z]);
      expect(g.slots.map((x) => look(x, flip)).sort(), s.id).toEqual(g.slots.map((x) => look(x, (p) => p)).sort());
    }
  });

  it('start with one half, and the tray has exactly the missing shapes', () => {
    for (const s of stages) {
      const g = s.goal;
      if (g.kind !== 'pattern') continue;
      const missing = g.slots.slice(g.given);
      expect(missing.length, s.id).toBeGreaterThan(1);
      expect([...new Set(missing.map((x) => x.shape))].sort(), s.id).toEqual([...(s.shapes ?? [])].sort());
      // Nothing to add on the side that is already there.
      for (const x of missing) for (const [px, pz] of x.pts) expect(g.mirror === 'side' ? px : pz, s.id).toBeGreaterThanOrEqual(-1e-9);
    }
  });
});

describe('counting pictures', () => {
  const c = (...ids: ColorId[]): { color: ColorId }[] => ids.map((color) => ({ color }));

  it('compares the table with the recipe', () => {
    const picture = c('red', 'blue', 'red');
    const empty = tally(picture, []);
    expect(empty).toEqual([{ color: 'red', want: 2, have: 0 }, { color: 'blue', want: 1, have: 0 }]);
    expect(exact(empty)).toBe(false);
    expect(stillNeeded(empty)?.color).toBe('red');
    expect(tooMany(empty)).toBeUndefined();
    // Any order will do.
    expect(exact(tally(picture, c('blue', 'red', 'red')))).toBe(true);
    expect(tooMany(tally(picture, c('blue', 'blue', 'red')))?.color).toBe('blue');
    // A colour that isn't asked for is one too many.
    expect(tooMany(tally(picture, c('red', 'red', 'blue', 'green')))).toEqual({ color: 'green', want: 0, have: 1 });
  });

  it('grow from 3 tiles to 10, with the right shapes in the tray', () => {
    const sizes: number[] = [];
    for (const s of ALL_STAGES) {
      const g = s.goal;
      if (g.kind !== 'pattern' || !g.count) continue;
      sizes.push(g.slots.length);
      expect([...new Set(g.slots.map((x) => x.shape))].sort(), s.id).toEqual([...(s.shapes ?? [])].sort());
      expect(tally(g.slots, []).length, s.id).toBeLessThanOrEqual(4);
    }
    expect(sizes).toEqual([3, 4, 5, 6, 6, 9, 10]);
  });
});

describe('progress', () => {
  it('opens stages one by one, and the next world after 3 stages', () => {
    const p: Progress = {};
    expect(stageUnlocked(p, 0, 0)).toBe(true);
    expect(stageUnlocked(p, 0, 1)).toBe(false);
    expect(worldUnlocked(p, 1)).toBe(false);
    recordStars(p, 'flat-1', 1);
    recordStars(p, 'flat-2', 2);
    expect(stageUnlocked(p, 0, 2)).toBe(true);
    expect(worldUnlocked(p, 1)).toBe(false);
    recordStars(p, 'flat-3', 3);
    expect(worldUnlocked(p, 1)).toBe(true);
    expect(stageUnlocked(p, 1, 0)).toBe(true);
    // Every world opens once everything before it is done.
    const all = Object.fromEntries(ALL_STAGES.map((s) => [s.id, 3]));
    WORLDS.forEach((_, i) => expect(worldUnlocked(all, i)).toBe(true));
  });

  it('quake stages ask for something to build and a fair shake', () => {
    const quakes = ALL_STAGES.filter((s) => s.goal.kind === 'quake');
    expect(quakes.length).toBe(5);
    for (const s of quakes) {
      const g = s.goal;
      if (g.kind !== 'quake') continue;
      expect(g.height !== undefined || g.shape !== undefined).toBe(true);
      expect(g.strength).toBeGreaterThan(0);
      expect(g.strength).toBeLessThanOrEqual(1);
      if (g.shape) expect(g.net?.length).toBeGreaterThan(0);
    }
  });

  it('stars only go up, and are counted', () => {
    const p: Progress = {};
    expect(recordStars(p, 'flat-1', 2)).toBe(true);
    expect(recordStars(p, 'flat-1', 1)).toBe(false);
    expect(p['flat-1']).toBe(2);
    expect(totalStars(p).got).toBe(2);
    expect(totalStars(p).max).toBe(ALL_STAGES.length * 3);
    expect(totalStars(p).stages).toBe(ALL_STAGES.length);
    expect(totalStars(p).done).toBe(Object.values(p).filter((n) => n > 0).length);
  });

  it('awards 1 to 3 stars', () => {
    expect(starsFor(true, false)).toBe(1);
    expect(starsFor(false, false)).toBe(2);
    expect(starsFor(false, true)).toBe(3);
    expect(starsFor(true, true)).toBe(2);
  });
});

describe('daily puzzle', () => {
  it('is the same all day and different the next day', () => {
    const morning = dailyStage(new Date(2026, 11, 10, 7, 0));
    const night = dailyStage(new Date(2026, 11, 10, 23, 30));
    expect(night).toEqual(morning);
    expect(morning.id).toBe('daily-2026-12-10');
    const pictures = YEAR.filter((s) => s.goal.kind === 'pattern').map((s) => JSON.stringify(s.goal));
    // Nearly every picture day gets its own picture.
    expect(new Set(pictures).size).toBeGreaterThan(pictures.length * 0.9);
  });

  it('follows the week: towers on Tuesday, quakes on Thursday, light table on Saturday', () => {
    for (let i = 0; i < 14; i++) {
      const d = new Date(2026, 5, 1 + i);
      const s = dailyStage(d);
      const day = d.getDay();
      if (day === 2) expect(s.goal.kind).toBe('tower');
      else if (day === 4) expect(s.goal.kind).toBe('quake');
      else {
        expect(s.goal.kind).toBe('pattern');
        expect(s.light === 'lightTable').toBe(day === 6);
      }
    }
  });

  it('offers exactly the shapes the picture needs, 4 to 8 pieces', () => {
    for (const s of YEAR) {
      const g = s.goal;
      if (g.kind !== 'pattern') continue;
      expect(new Set(s.shapes)).toEqual(new Set(g.slots.map((x) => x.shape)));
      const squares = g.slots.filter((x) => x.shape !== 'triangle').length;
      expect(squares).toBeGreaterThanOrEqual(4);
      expect(g.slots.length).toBeLessThanOrEqual(16);
    }
  });

  it('uses the local day, and reads saved results safely', () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(parseDaily('{"2026-01-05":3,"bad":2,"2026-01-06":7,"2026-01-07":"x"}')).toEqual({ '2026-01-05': 3 });
    expect(parseDaily('nope')).toEqual({});
  });
});
