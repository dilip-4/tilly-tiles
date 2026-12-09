import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ConnectionGraph } from '../src/snap/ConnectionGraph';
import { Snapper, type ScreenProjector } from '../src/snap/Snapper';
import type { Plate } from '../src/snap/plates';
import { TILE_THICKNESS, type ShapeId } from '../src/tiles/shapes';

const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const UP = new THREE.Quaternion(); // standing, facing +Z
const h = TILE_THICKNESS / 2;

/** Top-down orthographic "camera": 100 px per unit. */
const topView: ScreenProjector = {
  project: (p) => ({ x: p.x * 100, y: p.z * 100 }),
  pxPerUnit: () => 100,
};
/** Front orthographic view looking along -Z: sees x and y. */
const frontView: ScreenProjector = {
  project: (p) => ({ x: p.x * 100, y: -p.y * 100 }),
  pxPerUnit: () => 100,
};

function plate(id: number, shape: ShapeId, pos: [number, number, number], quat: THREE.Quaternion): Plate {
  return { id, shape, targetPos: new THREE.Vector3(...pos), targetQuat: quat.clone() };
}

function setup(plates: Plate[]): { snapper: Snapper; graph: ConnectionGraph } {
  const graph = new ConnectionGraph();
  return { snapper: new Snapper(() => plates, graph), graph };
}

describe('Snapper', () => {
  it('snaps a flat square edge-to-edge next to another flat square', () => {
    const base = plate(1, 'square', [0, h, 0], FLAT);
    const held = plate(2, 'square', [1.25, h + 0.35, 0.1], FLAT);
    const { snapper } = setup([base, held]);
    const r = snapper.findBest(held, { pos: held.targetPos, quat: held.targetQuat }, topView);
    expect(r).not.toBeNull();
    expect(r!.pos.x).toBeCloseTo(1, 3);
    expect(r!.pos.y).toBeCloseTo(h, 3);
    expect(r!.pos.z).toBeCloseTo(0, 3);
    expect(r!.matches).toHaveLength(1);
  });

  it('a standing tile held at a base edge becomes a 90° wall', () => {
    const base = plate(1, 'square', [0, h, 0], FLAT);
    const held = plate(2, 'square', [0.05, 0.6, 0.55], UP);
    const { snapper } = setup([base, held]);
    const r = snapper.findBest(held, { pos: held.targetPos, quat: held.targetQuat }, frontView);
    expect(r).not.toBeNull();
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(r!.quat);
    expect(Math.abs(n.y)).toBeLessThan(0.01); // vertical
    expect(r!.pos.y).toBeCloseTo(h + 0.5, 2);
    expect(Math.abs(r!.pos.z)).toBeCloseTo(0.5, 2);
  });

  it('never snaps through the floor', () => {
    const base = plate(1, 'square', [0, h, 0], FLAT);
    const held = plate(2, 'square', [0, -0.5, 0.5], UP);
    const { snapper } = setup([base, held]);
    const r = snapper.findBest(held, { pos: held.targetPos, quat: held.targetQuat }, frontView);
    if (r) expect(r.pos.y).toBeGreaterThan(0);
  });

  it('rejects overlapping poses', () => {
    const a = plate(1, 'square', [0, h, 0], FLAT);
    const b = plate(2, 'square', [0.3, h, 0], FLAT);
    const { snapper } = setup([a, b]);
    expect(snapper.isValid(b, { pos: b.targetPos, quat: b.targetQuat })).toBe(false);
    expect(snapper.isValid(b, { pos: new THREE.Vector3(1, h, 0), quat: FLAT })).toBe(true);
  });

  it('closing a cube lid joins all four walls at once', () => {
    const wall = (id: number, x: number, z: number, yaw: number): Plate =>
      plate(id, 'square', [x, 0.5 + h, z], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    const plates = [
      plate(1, 'square', [0, h, 0], FLAT),
      wall(2, 0, 0.5, 0),
      wall(3, 0, -0.5, 0),
      wall(4, 0.5, 0, Math.PI / 2),
      wall(5, -0.5, 0, Math.PI / 2),
    ];
    const lid = plate(6, 'square', [0.1, 1 + h + 0.3, 0.05], FLAT);
    const { snapper } = setup([...plates, lid]);
    const r = snapper.findBest(lid, { pos: lid.targetPos, quat: lid.targetQuat }, topView);
    expect(r).not.toBeNull();
    expect(r!.pos.x).toBeCloseTo(0, 2);
    expect(r!.pos.z).toBeCloseTo(0, 2);
    expect(r!.pos.y).toBeCloseTo(1 + h, 2);
    expect(r!.matches).toHaveLength(4);
  });

  it('skips occupied segments', () => {
    const base = plate(1, 'square', [0, h, 0], FLAT);
    const held = plate(2, 'square', [1.1, h, 0], FLAT);
    const { snapper, graph } = setup([base, held]);
    // Occupy all four edges of the base.
    for (const k of ['0:0', '1:0', '2:0', '3:0']) graph.connect({ a: 1, segA: k, b: 99, segB: k });
    expect(snapper.findBest(held, { pos: held.targetPos, quat: held.targetQuat }, topView)).toBeNull();
  });
});
