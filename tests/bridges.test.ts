import { describe, expect, it } from 'vitest';
import { brokenBridge, humpBridge, nextPlank, plankBridge, towerBridge } from '../src/stages/bridges';
import { boatFits, bothBanks, findCrossing, heightAt, missingLeg, withHops } from '../src/stages/crossing';
import { flat, face, pieceCorners, type ModelPiece, type V3 } from '../src/stages/models';
import { ALL_STAGES } from '../src/stages/stages';

const polys = (p: ModelPiece[]): V3[][] => p.map(pieceCorners);
const deck = (x: number, y: number): ModelPiece => face('square', 'red', [x, y, 0], [1, 0, 0], [0, 0, -1]);

describe('getting across the river', () => {
  it('measures the height of the road, and nothing to walk on where there is no tile or only a wall', () => {
    const tile = pieceCorners(flat('square', 'red', 0, 0));
    expect(heightAt(tile, 0.2, 0.3)).toBeCloseTo(0.035, 6);
    expect(heightAt(tile, 0.7, 0)).toBeNull();
    expect(heightAt(pieceCorners(face('square', 'red', [0, 0.5, 0], [1, 0, 0], [0, 1, 0])), 0, 0)).toBeNull();
    // Half way up a ramp.
    const ramp = polys(humpBridge())[0] as V3[];
    expect(heightAt(ramp, -0.86, 0)).toBeCloseTo(0.52, 1);
  });

  it('nobody can walk on water, and a half-built bridge is half the progress', () => {
    expect(findCrossing([])).toEqual({ progress: 0, path: null });
    const half = findCrossing(polys([flat('square', 'red', -0.5, 0)]));
    expect(half.path).toBeNull();
    expect(half.progress).toBeGreaterThan(0.4);
    expect(half.progress).toBeLessThan(0.6);
  });

  it('every way of bridging it counts: planks, a hill, towers, off to one side', () => {
    for (const b of [plankBridge(), humpBridge(), towerBridge(), [flat('square', 'red', -0.5, 2), flat('square', 'red', 0.5, 2)]]) {
      const { path } = findCrossing(polys(b), 3);
      expect(path).not.toBeNull();
      expect((path as V3[])[0]?.[0]).toBeCloseTo(-3, 6);
      expect((path as V3[]).at(-1)?.[0]).toBeCloseTo(3, 6);
    }
    expect(findCrossing(polys(brokenBridge()), 4).path).toBeNull();
  });

  it('hops onto a low bridge but not up a tower', () => {
    const at = (y: number): V3[][] => polys([deck(-0.5, y), deck(0.5, y)]);
    expect(findCrossing(at(1)).path).not.toBeNull();
    expect(findCrossing(at(2)).path).toBeNull();
    const path = findCrossing(at(1)).path as V3[];
    const hop = withHops(path);
    expect(hop).toHaveLength(path.length);
    // No sudden jumps between two footsteps any more.
    for (let i = 1; i < hop.length; i++) expect(Math.abs((hop[i] as V3)[1] - (hop[i - 1] as V3)[1])).toBeLessThan(0.45);
    expect(path.some((p, i) => i > 0 && Math.abs(p[1] - (path[i - 1] as V3)[1]) > 0.9)).toBe(true);
  });

  it('the boat needs room in the middle', () => {
    expect(boatFits([])).toBe(true);
    expect(boatFits(polys(humpBridge()))).toBe(true);
    expect(boatFits(polys(towerBridge()))).toBe(true);
    expect(boatFits(polys(plankBridge()))).toBe(false);
    expect(boatFits(polys([deck(0, 0.5)]))).toBe(false);
    // A tile on the bank is in nobody's way.
    expect(boatFits(polys([flat('square', 'red', 1.5, 0)]))).toBe(true);
  });

  it('tapped tiles go to the next open stretch, on the road or on the water', () => {
    for (const road of [true, false]) {
      const built = road ? brokenBridge() : [];
      const taken = (x: number, y: number, z: number): boolean => polys(built).some((p) => Math.abs((heightAt(p, x, z) ?? 9) - y) < 0.3);
      const long = nextPlank('rectangle', road, taken) as ModelPiece;
      expect(findCrossing(polys([...built, long]), 4.5).path).not.toBeNull();
      expect(nextPlank('triangle', road, taken)).toBeNull();
      for (let i = 0; i < 2; i++) built.push(nextPlank('square', road, taken) as ModelPiece);
      expect(findCrossing(polys(built), 4.5).path).not.toBeNull();
      expect(nextPlank('square', road, taken)).toBeNull();
      expect(nextPlank('rectangle', road, taken)).toBeNull();
    }
  });

  it('a raised road needs a leg on both banks', () => {
    const wall = (x: number): ModelPiece => face('square', 'blue', [x, 0.5, 0], [0, 0, 1], [0, 1, 0]);
    const road = face('rectangle', 'red', [0, 1, 0], [0, 0, 1], [1, 0, 0]);
    expect(bothBanks(polys([wall(-1), road]))).toBe(false);
    expect(bothBanks(polys([wall(-1), road, wall(1)]))).toBe(true);
    for (const b of [plankBridge(), humpBridge(), brokenBridge(), [nextPlank('rectangle', false, () => false) as ModelPiece]]) expect(bothBanks(polys(b))).toBe(true);
  });

  it('knows where the missing leg goes', () => {
    const wall = (x: number): ModelPiece => face('square', 'blue', [x, 0.5, 0], [0, 0, 1], [0, 1, 0]);
    const road = face('rectangle', 'red', [0, 1, 0], [0, 0, 1], [1, 0, 0]);
    expect(missingLeg(polys([wall(-1), road]))?.pos[0]).toBeCloseTo(1, 6);
    expect(missingLeg(polys([road, wall(1)]))?.pos[0]).toBeCloseTo(-1, 6);
    expect(missingLeg(polys([wall(-1), road, wall(1)]))).toBeNull();
    expect(missingLeg([])).toBeNull();
    expect(missingLeg(polys(brokenBridge()))).toBeNull();
  });

  it('stages promise a boat only where it fits', () => {
    const stages = ALL_STAGES.filter((s) => s.id.startsWith('bridge'));
    expect(stages).toHaveLength(7);
    for (const s of stages) {
      const g = s.goal;
      if (g.kind === 'model') {
        expect(g.crossing, s.id).toBeDefined();
        if (g.crossing?.boat) expect(boatFits(polys(g.pieces)), s.id).toBe(true);
        if (g.crossing?.way === 'over') expect(findCrossing(polys(g.pieces), 5).path, s.id).not.toBeNull();
      } else if (g.kind === 'bridge') {
        expect(findCrossing(polys(g.given), 5).path, s.id).toBeNull();
        expect(boatFits(polys(g.given)), s.id).toBe(true);
      }
    }
  });
});
