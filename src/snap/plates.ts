import * as THREE from 'three';
import { SHAPES, TILE_THICKNESS, WHEEL, WHEEL_SPOTS, offsetPolygon, type ShapeId, type Vec2 } from '../tiles/shapes';

/** Anything with a shape and a (target) pose — Tile satisfies this. */
export interface Plate {
  id: number;
  shape: ShapeId;
  targetPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
}

export interface Pose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

const insetCache = new Map<string, Vec2[]>();
function inset(shape: ShapeId, m: number): Vec2[] {
  const k = `${shape}:${m}`;
  let p = insetCache.get(k);
  if (!p) {
    p = offsetPolygon(SHAPES[shape].polygon, -m);
    insetCache.set(k, p);
  }
  return p;
}

export function pointInConvex(poly: Vec2[], x: number, y: number): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Vec2;
    const b = poly[(i + 1) % poly.length] as Vec2;
    if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
  }
  return true;
}

const tmpInv = new THREE.Quaternion();
const p1 = new THREE.Vector3();
const p2 = new THREE.Vector3();
const nA = new THREE.Vector3();
const nB = new THREE.Vector3();
const EPS = 0.004;

/** Does an (inset) edge of plate A pierce plate B's (inset) interior? */
function edgesPierce(sa: ShapeId, a: Pose, sb: ShapeId, b: Pose, m: number): boolean {
  const pa = inset(sa, m);
  const pb = inset(sb, m);
  tmpInv.copy(b.quat).invert();
  for (let i = 0; i < pa.length; i++) {
    const u = pa[i] as Vec2;
    const v = pa[(i + 1) % pa.length] as Vec2;
    p1.set(u.x, u.y, 0).applyQuaternion(a.quat).add(a.pos).sub(b.pos).applyQuaternion(tmpInv);
    p2.set(v.x, v.y, 0).applyQuaternion(a.quat).add(a.pos).sub(b.pos).applyQuaternion(tmpInv);
    const z1 = p1.z;
    const z2 = p2.z;
    if ((z1 > EPS && z2 < -EPS) || (z1 < -EPS && z2 > EPS)) {
      const t = z1 / (z1 - z2);
      if (pointInConvex(pb, p1.x + (p2.x - p1.x) * t, p1.y + (p2.y - p1.y) * t)) return true;
    }
  }
  return false;
}

/** Same plane and overlapping faces? */
function coplanarOverlap(sa: ShapeId, a: Pose, sb: ShapeId, b: Pose, m: number): boolean {
  nA.set(0, 0, 1).applyQuaternion(a.quat);
  nB.set(0, 0, 1).applyQuaternion(b.quat);
  if (Math.abs(nA.dot(nB)) < 0.98) return false;
  if (Math.abs(p1.copy(a.pos).sub(b.pos).dot(nB)) > TILE_THICKNESS * 0.8) return false;
  const test = (s1: ShapeId, x: Pose, s2: ShapeId, y: Pose): boolean => {
    const poly2 = inset(s2, m);
    tmpInv.copy(y.quat).invert();
    const pts = [...inset(s1, m), { x: 0, y: 0 }];
    for (const q of pts) {
      p2.set(q.x, q.y, 0).applyQuaternion(x.quat).add(x.pos).sub(y.pos).applyQuaternion(tmpInv);
      if (pointInConvex(poly2, p2.x, p2.y)) return true;
    }
    return false;
  };
  return test(sa, a, sb, b) || test(sb, b, sa, a);
}

/** Thin-plate intersection test, tolerant of edge-to-edge contact. */
export function platesIntersect(sa: ShapeId, a: Pose, sb: ShapeId, b: Pose, margin: number): boolean {
  return edgesPierce(sa, a, sb, b, margin) || edgesPierce(sb, b, sa, a, margin) || coplanarOverlap(sa, a, sb, b, margin);
}

/** Lowest point of the plate (including thickness, and wheels if it has them). */
export function minY(shape: ShapeId, pose: Pose): number {
  let m = Infinity;
  const h = TILE_THICKNESS / 2;
  for (const p of SHAPES[shape].polygon) {
    for (const z of [-h, h]) {
      p1.set(p.x, p.y, z).applyQuaternion(pose.quat).add(pose.pos);
      m = Math.min(m, p1.y);
    }
  }
  if (shape === 'wheels') {
    for (const w of WHEEL_SPOTS) {
      p1.set(w.x, w.y, WHEEL.axleZ).applyQuaternion(pose.quat).add(pose.pos);
      m = Math.min(m, p1.y - WHEEL.radius);
    }
  }
  return m;
}
