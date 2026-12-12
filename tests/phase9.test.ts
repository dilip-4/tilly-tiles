import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, LOOP } from '../src/config';
import { Loop } from '../src/core/loop';
import { cleanBuild, isEmptyBuild } from '../src/storage/buildData';

const tile = (id: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  shape: 'square',
  color: 'blue',
  p: [id, 0.04, 0],
  q: [0, 0, 0, 1],
  ...extra,
});

describe('loading saved builds safely', () => {
  it('keeps a good build as it is', () => {
    const b = { tiles: [tile(1), tile(2)], connections: [{ a: 1, segA: 'e1', b: 2, segB: 'e3' }] };
    expect(cleanBuild(JSON.parse(JSON.stringify(b)))).toEqual(b);
  });

  it('drops broken tiles and the joins that pointed at them', () => {
    const b = cleanBuild({
      tiles: [
        tile(1),
        tile(1), // duplicate id
        tile(2, { shape: 'dodecahedron' }),
        tile(3, { color: 'gold' }),
        tile(4, { p: [0, Number.NaN, 0] }),
        tile(5, { p: [9999, 0, 0] }),
        tile(6, { q: [0, 0, 0, 0] }),
        tile(7, { q: [0, 0, 0] }),
        'nonsense',
        tile(8),
      ],
      connections: [
        { a: 1, segA: 'e0', b: 8, segB: 'e2' },
        { a: 1, segA: 'e0', b: 8, segB: 'e1' }, // edge already used
        { a: 1, segA: 'e1', b: 2, segB: 'e0' }, // tile 2 was dropped
        { a: 8, segA: 'e3', b: 8, segB: 'e0' }, // a tile with itself
        { a: 1, segA: 4, b: 8, segB: 'e3' },
      ],
    });
    expect(b?.tiles.map((t) => t.id)).toEqual([1, 8]);
    expect(b?.connections).toEqual([{ a: 1, segA: 'e0', b: 8, segB: 'e2' }]);
  });

  it('fixes rotations to unit length and caps the tile count', () => {
    const b = cleanBuild({ tiles: [tile(1, { q: [0, 0, 0, 2] })], connections: [] });
    expect(b?.tiles[0]?.q).toEqual([0, 0, 0, 1]);
    const many = cleanBuild({ tiles: Array.from({ length: LIMITS.maxTiles + 20 }, (_, i) => tile(i, { p: [0, 0.04, 0] })) });
    expect(many?.tiles.length).toBe(LIMITS.maxTiles);
  });

  it('rejects things that are not builds', () => {
    expect(cleanBuild(null)).toBeNull();
    expect(cleanBuild('hi')).toBeNull();
    expect(cleanBuild({ tiles: 'x' })).toBeNull();
    expect(cleanBuild({ tiles: [] })).toEqual({ tiles: [], connections: [] });
  });

  it('keeps characters and marble runs, and drops broken ones', () => {
    const toys = [{ id: 1, k: 'dog', p: [1, 0, 2], yaw: 0.5 }];
    const runs = [{ x: 0, z: 0, yaw: 0, pieces: [{ k: 'straight', c: 'red', f: false }, { k: 'loop', c: 'blue', f: true }] }];
    const good = { tiles: [], connections: [], toys, runs };
    expect(cleanBuild(JSON.parse(JSON.stringify(good)))).toEqual(good);
    expect(isEmptyBuild(good as never)).toBe(false);
    const bad = cleanBuild({
      tiles: [],
      toys: [null, 3, { id: 2, k: 'dragon', p: [0, 0, 0], yaw: 0 }, { id: 3, k: 'cat', p: [99, 0, 0], yaw: 0 }, { id: 4, k: 'cat', p: [0, 0, 0] }],
      runs: [null, { x: 0, z: 0, yaw: 0, pieces: [{ k: 'straight', c: 'mud' }, null] }, { x: 500, z: 0, yaw: 0, pieces: [{ k: 'straight', c: 'red' }] }, { x: 0, z: 'a', yaw: 0, pieces: [] }],
    });
    expect(bad).toEqual({ tiles: [], connections: [] });
    expect(isEmptyBuild(bad as never)).toBe(true);
  });
});

describe('game loop', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Run the loop by hand: each frame advances the clock; `stepCost` ms per physics step. */
  function drive(frameMs: number, frames: number, stepCost: number): { steps: number; renders: number } {
    let now = 0;
    const raf: { next: FrameRequestCallback | null } = { next: null };
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => ((raf.next = cb), 1));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const loop = new Loop();
    let steps = 0;
    let renders = 0;
    loop.onFixed(() => {
      steps++;
      now += stepCost;
    });
    loop.onFrame(() => renders++);
    loop.start();
    for (let i = 0; i < frames; i++) {
      now += frameMs;
      const cb = raf.next;
      raf.next = null;
      cb?.(now);
    }
    vi.restoreAllMocks();
    return { steps, renders };
  }

  it('keeps physics at 60 steps a second on a smooth 60 fps screen', () => {
    const r = drive(1000 / 60, 120, 0.5);
    expect(r.renders).toBe(120);
    // Within a few steps (frame times never line up exactly with the step size).
    expect(Math.abs(r.steps - 120)).toBeLessThanOrEqual(3);
  });

  it('catches up after a slow frame, a few steps at most', () => {
    const r = drive(50, 10, 0.5);
    expect(r.steps).toBeGreaterThanOrEqual(25);
    expect(r.steps).toBeLessThanOrEqual(10 * LOOP.maxSubSteps);
  });

  it('on a slow device, slows the world down instead of freezing the screen', () => {
    // Each step costs more than the whole budget: one step per frame, never more.
    const r = drive(50, 20, LOOP.physicsBudgetMs + 1);
    expect(r.steps).toBe(20);
    expect(r.renders).toBe(20);
  });
});
