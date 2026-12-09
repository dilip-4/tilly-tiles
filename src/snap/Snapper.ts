import * as THREE from 'three';
import { SNAP } from '../config';
import { lengthsCompatible, segmentsOf, type LocalSegment } from './edges';
import type { ConnectionGraph } from './ConnectionGraph';
import { minY, platesIntersect, type Plate, type Pose } from './plates';

export interface SegmentMatch {
  other: number; // tile id
  segSelf: string;
  segOther: string;
  a: THREE.Vector3; // world endpoints of the shared segment
  b: THREE.Vector3;
}

export interface SnapResult extends Pose {
  /** Screen-space distance from where the tile is held, in tile units. */
  distance: number;
  score: number;
  matches: SegmentMatch[];
}

/** Camera adaptor so the snapper stays testable without a renderer. */
export interface ScreenProjector {
  /** World point -> screen pixels. */
  project(p: THREE.Vector3): { x: number; y: number };
  /** Screen pixels per world unit at the depth of p. */
  pxPerUnit(p: THREE.Vector3): number;
}

interface WorldSeg {
  a: THREE.Vector3;
  b: THREE.Vector3;
  inward: THREE.Vector3;
  normal: THREE.Vector3;
  length: number;
  key: string;
}

function worldSeg(s: LocalSegment, pose: Pose): WorldSeg {
  return {
    a: new THREE.Vector3(s.a.x, s.a.y, 0).applyQuaternion(pose.quat).add(pose.pos),
    b: new THREE.Vector3(s.b.x, s.b.y, 0).applyQuaternion(pose.quat).add(pose.pos),
    inward: new THREE.Vector3(s.inward.x, s.inward.y, 0).applyQuaternion(pose.quat),
    normal: new THREE.Vector3(0, 0, 1).applyQuaternion(pose.quat),
    length: s.length,
    key: s.key,
  };
}

const NEAR_RADIUS = 2.6; // tiles further apart than this can't share an edge
const mBasisL = new THREE.Matrix4();
const mBasisW = new THREE.Matrix4();
const e1 = new THREE.Vector3();
const e2 = new THREE.Vector3();
const e3 = new THREE.Vector3();
const f3 = new THREE.Vector3();

/**
 * Pose that puts local segment `s` exactly onto world points X1 (for s.a) and
 * X2 (for s.b), with the tile's inward direction along `wt`.
 */
export function solvePose(s: LocalSegment, x1: THREE.Vector3, x2: THREE.Vector3, wt: THREE.Vector3): Pose {
  e1.set(s.b.x - s.a.x, s.b.y - s.a.y, 0).normalize();
  e2.set(s.inward.x, s.inward.y, 0);
  e3.crossVectors(e1, e2);
  mBasisL.makeBasis(e1, e2, e3);
  const f1 = x2.clone().sub(x1).normalize();
  const f2 = wt.clone().sub(f1.clone().multiplyScalar(wt.dot(f1))).normalize();
  f3.crossVectors(f1, f2);
  mBasisW.makeBasis(f1, f2, f3);
  const rot = mBasisW.clone().multiply(mBasisL.clone().transpose());
  const quat = new THREE.Quaternion().setFromRotationMatrix(rot);
  const pos = x1.clone().sub(new THREE.Vector3(s.a.x, s.a.y, 0).applyQuaternion(quat));
  return { pos, quat };
}

/**
 * Finds where a held tile would magnetically snap: a free edge segment of a
 * nearby tile, joined flat (continuing the plane) or folded 90° either way.
 * Candidates are ranked by how close they look on screen to where the child is
 * holding the tile, so pointing at the top of a wall naturally lifts a tile onto it.
 */
export class Snapper {
  constructor(
    private readonly plates: () => Plate[],
    private readonly graph: ConnectionGraph,
  ) {}

  private neighbours(self: Plate, center: THREE.Vector3, radius = NEAR_RADIUS): Plate[] {
    return this.plates().filter((p) => p.id !== self.id && p.targetPos.distanceTo(center) < radius);
  }

  isValid(self: Plate, pose: Pose): boolean {
    if (minY(self.shape, pose) < -0.012) return false;
    for (const o of this.neighbours(self, pose.pos)) {
      if (platesIntersect(self.shape, pose, o.shape, { pos: o.targetPos, quat: o.targetQuat }, SNAP.overlapMargin)) return false;
    }
    return true;
  }

  /** All free segment pairs that coincide when `self` is at `pose`. */
  /**
   * Free segment pairs that coincide when `self` is at `pose`. With `farEps`,
   * a pair also counts when one end is within `eps` and the other within
   * `farEps` (two tiles touching at a corner, about to swing together).
   */
  coincident(self: Plate, pose: Pose, eps: number = SNAP.coincidentEps, farEps: number = eps): SegmentMatch[] {
    const mine = segmentsOf(self.shape).map((s) => worldSeg(s, pose));
    const usedSelf = new Set<string>();
    const out: SegmentMatch[] = [];
    for (const o of this.neighbours(self, pose.pos)) {
      const oPose = { pos: o.targetPos, quat: o.targetQuat };
      for (const os of segmentsOf(o.shape)) {
        if (!this.graph.isFree(o.id, os.key)) continue;
        const w = worldSeg(os, oPose);
        for (const m of mine) {
          if (usedSelf.has(m.key) || !lengthsCompatible(m.length, w.length)) continue;
          const close = (d1: number, d2: number): boolean => Math.min(d1, d2) < eps && Math.max(d1, d2) < farEps;
          const same = close(m.a.distanceTo(w.a), m.b.distanceTo(w.b));
          const rev = close(m.a.distanceTo(w.b), m.b.distanceTo(w.a));
          // Two tiles lying on top of each other share edges too, but they don't hinge.
          if ((same || rev) && m.inward.dot(w.inward) < 0.85) {
            usedSelf.add(m.key);
            out.push({ other: o.id, segSelf: m.key, segOther: os.key, a: w.a, b: w.b });
            break;
          }
        }
      }
    }
    return out;
  }

  /** Best snap for `self` held at `held` (position + current orientation), or null. */
  findBest(self: Plate, held: Pose, view: ScreenProjector): SnapResult | null {
    const target = view.project(held.pos);
    const heldNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(held.quat);
    const mySegs = segmentsOf(self.shape);
    const pool: { pose: Pose; distance: number; score: number }[] = [];

    for (const o of this.plates()) {
      if (o.id === self.id) continue;
      // Cheap screen-space prefilter.
      const sp = view.project(o.targetPos);
      const ppu = view.pxPerUnit(o.targetPos);
      if (Math.hypot(sp.x - target.x, sp.y - target.y) > (2.2 + SNAP.ghostRadius) * ppu) continue;

      const oPose = { pos: o.targetPos, quat: o.targetQuat };
      for (const os of segmentsOf(o.shape)) {
        if (!this.graph.isFree(o.id, os.key)) continue;
        const w = worldSeg(os, oPose);
        const dirs = [w.inward.clone().negate(), w.normal.clone(), w.normal.clone().negate()];
        for (const ms of mySegs) {
          if (!lengthsCompatible(ms.length, w.length)) continue;
          for (const [x1, x2] of [
            [w.b, w.a],
            [w.a, w.b],
          ] as const) {
            for (const wt of dirs) {
              const pose = solvePose(ms, x1, x2, wt);
              const p = view.project(pose.pos);
              const distance = Math.hypot(p.x - target.x, p.y - target.y) / view.pxPerUnit(pose.pos);
              if (distance > SNAP.ghostRadius) continue;
              const n = new THREE.Vector3(0, 0, 1).applyQuaternion(pose.quat);
              const tilt = Math.acos(Math.min(1, Math.abs(n.dot(heldNormal)))) / (Math.PI / 2);
              pool.push({ pose, distance, score: distance + tilt * SNAP.orientPenalty });
            }
          }
        }
      }
    }

    pool.sort((a, b) => a.score - b.score);
    for (const c of pool.slice(0, SNAP.maxValidated)) {
      if (!this.isValid(self, c.pose)) continue;
      const matches = this.coincident(self, c.pose);
      if (matches.length === 0) continue;
      return { ...c.pose, distance: c.distance, score: c.score, matches };
    }
    return null;
  }
}
