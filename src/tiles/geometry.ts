import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CORNER_RADIUS, TILE_THICKNESS, WHEEL, offsetPolygon, type TileShapeDef, type Vec2 } from './shapes';

/** Common subset of THREE.Path and CanvasRenderingContext2D. */
export interface PathSink {
  moveTo(x: number, y: number): unknown;
  lineTo(x: number, y: number): unknown;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): unknown;
  closePath(): unknown;
}

/** Trace a polygon with rounded corners into any path sink. */
export function traceRoundedPolygon(sink: PathSink, pts: Vec2[], radius: number, map: (p: Vec2) => Vec2 = (p) => p): void {
  const n = pts.length;
  const at = (i: number): Vec2 => pts[((i % n) + n) % n] as Vec2;
  const toward = (a: Vec2, b: Vec2, d: number): Vec2 => {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const t = Math.min(d / len, 0.45);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  for (let i = 0; i < n; i++) {
    const p = at(i);
    const a = map(toward(p, at(i - 1), radius));
    const b = map(toward(p, at(i + 1), radius));
    const c = map(p);
    if (i === 0) sink.moveTo(a.x, a.y);
    else sink.lineTo(a.x, a.y);
    sink.quadraticCurveTo(c.x, c.y, b.x, b.y);
  }
  sink.closePath();
}

export function polygonBounds(pts: Vec2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

const BEVEL = 0.012;

export interface TileGeometries {
  body: THREE.BufferGeometry;
  rivets: THREE.BufferGeometry;
  outline: THREE.BufferGeometry;
}

/** Slab with rounded corners and bevelled edges; UVs span the shape's bounding box. */
function buildBody(def: TileShapeDef): THREE.BufferGeometry {
  const inner = offsetPolygon(def.polygon, -BEVEL);
  const shape = new THREE.Shape();
  traceRoundedPolygon(shape, inner, CORNER_RADIUS - BEVEL * 0.5);
  const depth = TILE_THICKNESS - 2 * BEVEL;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    bevelSegments: 2,
    curveSegments: 5,
  });
  geo.translate(0, 0, -depth / 2);

  const b = polygonBounds(def.polygon);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) - b.minX) / w;
    uv[i * 2 + 1] = (pos.getY(i) - b.minY) / h;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  return geo;
}

function buildRivets(def: TileShapeDef): THREE.BufferGeometry {
  // A small domed silver head on each face (not a pin through the tile).
  const parts = def.pattern.rivets.flatMap((p) =>
    [1, -1].map((side) => {
      const g = new THREE.SphereGeometry(0.022, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2);
      g.scale(1, 0.35, 1);
      g.rotateX(side > 0 ? Math.PI / 2 : -Math.PI / 2);
      g.translate(p.x, p.y, side * (TILE_THICKNESS / 2 - 0.002));
      return g;
    }),
  );
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  if (!merged) throw new Error('rivet merge failed');
  return merged;
}

/** Flat halo ring just outside the tile outline, used for the selection glow. */
function buildOutline(def: TileShapeDef): THREE.BufferGeometry {
  const outer = new THREE.Shape();
  traceRoundedPolygon(outer, offsetPolygon(def.polygon, 0.055), CORNER_RADIUS + 0.04);
  const hole = new THREE.Path();
  traceRoundedPolygon(hole, offsetPolygon(def.polygon, 0.005), CORNER_RADIUS);
  outer.holes.push(hole);
  return new THREE.ShapeGeometry(outer, 6);
}

export function buildTileGeometries(def: TileShapeDef): TileGeometries {
  return { body: buildBody(def), rivets: buildRivets(def), outline: buildOutline(def) };
}

/** One wheel, axle along x: a dark tyre and a light hub with spokes (so you can see it turn). */
export function buildWheel(): THREE.BufferGeometry {
  const paint = (g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry => {
    const flat = g.index ? g.toNonIndexed() : g;
    const c = new THREE.Color(hex);
    const n = flat.getAttribute('position').count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return flat;
  };
  const { radius: r, width: w } = WHEEL;
  const tyre = new THREE.CylinderGeometry(r, r, w, 28).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.012, 20).rotateZ(Math.PI / 2);
  const spokes = [0, Math.PI / 2].map((a) => new THREE.BoxGeometry(w + 0.024, r * 1.05, r * 0.2).rotateX(a));
  const merged = mergeGeometries([paint(tyre, '#33363d'), paint(hub, '#f4f6f8'), ...spokes.map((g) => paint(g, '#ffb21c'))], false);
  if (!merged) throw new Error('wheel merge failed');
  return merged;
}
