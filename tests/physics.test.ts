import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Emitter, type AppEvents } from '../src/core/events';
import { PhysicsWorld, initRapier } from '../src/physics/PhysicsWorld';
import { ConnectionGraph } from '../src/snap/ConnectionGraph';
import { Snapper } from '../src/snap/Snapper';
import { pieceCorners, pieceNormal, type ModelPiece } from '../src/stages/models';
import { boatFits, findCrossing } from '../src/stages/crossing';
import { arch, brokenBridge } from '../src/stages/bridges';
import { face, flat, type V3 } from '../src/stages/models';
import { ALL_STAGES } from '../src/stages/stages';
import type { Tile } from '../src/tiles/Tile';
import type { TileManager } from '../src/tiles/TileManager';
import { SHAPES, type ShapeId } from '../src/tiles/shapes';

/** Just enough of a tile (no meshes) for the physics. */
class FakeTile {
  targetPos = new THREE.Vector3();
  targetQuat = new THREE.Quaternion();
  constructor(
    readonly id: number,
    readonly shape: ShapeId,
  ) {}
  setPhysicsPose(x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number): void {
    this.targetPos.set(x, y, z);
    this.targetQuat.set(qx, qy, qz, qw);
  }
  corners(): THREE.Vector3[] {
    return SHAPES[this.shape].polygon.map((p) => new THREE.Vector3(p.x, p.y, 0).applyQuaternion(this.targetQuat).add(this.targetPos));
  }
}

function build(pieces: ModelPiece[]): { physics: PhysicsWorld; tiles: FakeTile[]; run(seconds: number): void } {
  const tiles: FakeTile[] = pieces.map((p, i) => {
    const t = new FakeTile(i + 1, p.shape);
    t.targetPos.set(...p.pos);
    t.targetQuat.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...p.u), new THREE.Vector3(...p.v), new THREE.Vector3(...pieceNormal(p))));
    return t;
  });
  const graph = new ConnectionGraph();
  const manager = {
    graph,
    all: () => tiles,
    get: (id: number) => tiles.find((t) => t.id === id),
    remove: () => undefined,
  } as unknown as TileManager;
  const snapper = new Snapper(() => tiles as unknown as Tile[], graph);
  for (const t of tiles) {
    for (const m of snapper.coincident(t, { pos: t.targetPos, quat: t.targetQuat })) graph.connect({ a: t.id, segA: m.segSelf, b: m.other, segB: m.segOther });
  }
  const physics = new PhysicsWorld(manager, snapper, new Emitter<AppEvents>());
  return {
    physics,
    tiles,
    run: (s) => {
      for (let i = 0; i < s * 60; i++) physics.step();
    },
  };
}

/** Furthest any corner of a piece is from its tile's nearest corner. */
const worst = (pieces: ModelPiece[], tiles: FakeTile[], dx = 0): number =>
  Math.max(...pieces.map((p, i) => Math.max(...pieceCorners(p).map((c) => Math.min(...(tiles[i] as FakeTile).corners().map((k) => Math.hypot(k.x - dx - c[0], k.y - c[1], k.z - c[2])))))));

const models = ALL_STAGES.flatMap((s) => (s.goal.kind === 'model' ? [{ id: s.id, pieces: s.goal.pieces }] : []));

describe('models in the real physics', () => {
  beforeAll(() => initRapier());

  it.each(models)('$id stands still once built', ({ pieces }) => {
    const b = build(pieces);
    b.run(3);
    // StageRunner accepts 0.3: keep well inside it.
    expect(worst(pieces, b.tiles)).toBeLessThan(0.15);
  });

  it.each(models.filter((m) => m.pieces.some((p) => p.shape === 'wheels')))('$id drives off in one piece and stops', ({ pieces }) => {
    const b = build(pieces);
    b.run(0.5);
    const joins = b.physics.hingeCount;
    // One Go is enough for a train and its wagon.
    const base = b.tiles.find((t) => t.shape === 'wheels') as FakeTile;
    expect(b.physics.drive(base.id)).toBe(true);
    b.run(5);
    const went = (b.tiles[0] as FakeTile).targetPos.x - (pieces[0] as ModelPiece).pos[0];
    expect(went).toBeGreaterThan(3);
    // The train's wagon is not joined on, so it may end up a little behind.
    expect(worst(pieces, b.tiles, went)).toBeLessThan(pieces.filter((p) => p.shape === 'wheels').length > 1 ? 0.6 : 0.3);
    expect(b.physics.hingeCount).toBeGreaterThanOrEqual(joins);
    const x = (b.tiles[0] as FakeTile).targetPos.x;
    b.run(1);
    expect((b.tiles[0] as FakeTile).targetPos.x).toBeCloseTo(x, 1);
  });

  const polys = (tiles: FakeTile[]): V3[][] => tiles.map((t) => t.corners().map((c): V3 => [c.x, c.y, c.z]));
  const square = (x: number, y: number): ModelPiece => face('square', 'red', [x, y, 0], [1, 0, 0], [0, 0, -1]);

  it.each(ALL_STAGES.flatMap((s) => (s.goal.kind === 'model' && s.goal.crossing?.way === 'over' ? [{ id: s.id, g: s.goal }] : [])))('$id can be crossed after it has settled', ({ g }) => {
    const b = build(g.pieces);
    b.run(3);
    expect(findCrossing(polys(b.tiles), 4.5).path).not.toBeNull();
    if (g.crossing?.boat) expect(boatFits(polys(b.tiles))).toBe(true);
  });

  it.each([
    ['one long tile', [face('rectangle', 'red', [0, 1, 0], [0, 0, 1], [1, 0, 0])], true],
    ['two squares', [square(-0.5, 1), square(0.5, 1)], true],
    ['planks on the water', [flat('square', 'red', -0.5, 0), flat('square', 'red', 0.5, 0)], false],
  ] as [string, ModelPiece[], boolean][])('the broken bridge can be mended with %s', (_, fix, boat) => {
    const b = build([...brokenBridge(), ...fix]);
    b.physics.pin(brokenBridge().map((_p, i) => i + 1));
    b.run(4);
    expect(findCrossing(polys(b.tiles), 4.5).path).not.toBeNull();
    expect(boatFits(polys(b.tiles))).toBe(boat);
  });

  it.each([
    ['a long tile', [face('rectangle', 'red', [0, 1, 0], [0, 0, 1], [1, 0, 0])]],
    ['two squares', [square(-0.5, 1), square(0.5, 1)]],
  ] as [string, ModelPiece[]][])('two standing walls carry %s over the river', (_, road) => {
    const wall = (x: number): ModelPiece => face('square', 'blue', [x, 0.5, 0], [0, 0, 1], [0, 1, 0]);
    const b = build([wall(-1), wall(1), ...road]);
    b.run(4);
    expect(findCrossing(polys(b.tiles)).path).not.toBeNull();
    expect(boatFits(polys(b.tiles))).toBe(true);
  });

  it('half an arch is held up until it is let go', () => {
    const half = arch().slice(0, 1);
    const b = build(half);
    b.physics.pin([1]);
    b.run(2);
    expect(worst(half, b.tiles)).toBeLessThan(0.001);
    b.physics.pin([]);
    b.run(2);
    expect(worst(half, b.tiles)).toBeGreaterThan(0.5);
    // A Crash lets go too, and it isn't caught again in mid-air.
    const c = build(arch());
    c.physics.pin([1, 2, 3]);
    c.run(0.2);
    c.physics.crash();
    c.physics.pin([1, 2, 3]);
    c.run(1);
    expect(worst(arch(), c.tiles)).toBeGreaterThan(0.3);
  });

  it('a car near the edge turns back instead of driving off the table', () => {
    const car = (models.find((m) => m.id === 'vehicle-1') as { pieces: ModelPiece[] }).pieces.map((p) => ({ ...p, pos: [p.pos[0] + 23, p.pos[1], p.pos[2]] as [number, number, number] }));
    const b = build(car);
    b.run(0.3);
    for (let i = 0; i < 4; i++) {
      b.physics.drive(1);
      b.run(4);
    }
    const p = (b.tiles[0] as FakeTile).targetPos;
    expect(p.y).toBeGreaterThan(0.2);
    expect(Math.hypot(p.x, p.z)).toBeLessThan(27);
  });
});
