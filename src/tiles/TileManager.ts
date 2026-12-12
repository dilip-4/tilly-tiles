import * as THREE from 'three';
import { LIMITS } from '../config';
import { Tile } from './Tile';
import { TileMaterialLibrary } from './materials';
import type { ToyRecord } from '../toys/Toys';
import type { RunRecord } from '../toys/track';
import type { ShapeId } from './shapes';
import type { ColorId } from './palette';
import { ConnectionGraph, type Connection } from '../snap/ConnectionGraph';

export interface TileRecord {
  id: number;
  shape: ShapeId;
  color: ColorId;
  p: [number, number, number];
  q: [number, number, number, number];
}

export interface BuildSnapshot {
  tiles: TileRecord[];
  connections: Connection[];
  /** Little characters and marble runs (left out when there are none). */
  toys?: ToyRecord[];
  runs?: RunRecord[];
}

const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;

const AX_X = new THREE.Vector3(1, 0, 0);
const AX_Y = new THREE.Vector3(0, 1, 0);
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const boxA = new THREE.Box3();
const boxB = new THREE.Box3();

/** Orientation of a tile lying flat on the table, face up. */
export const FLAT = new THREE.Quaternion().setFromAxisAngle(AX_X, -Math.PI / 2);

export class TileManager {
  readonly root = new THREE.Group();
  readonly lib: TileMaterialLibrary;
  private tiles = new Map<number, Tile>();
  readonly graph = new ConnectionGraph();
  private nextId = 1;
  onCountChange: ((n: number) => void) | null = null;
  /** Physics listens to these. `moved` = pose was set directly (teleport). */
  onAdded: ((t: Tile) => void) | null = null;
  onRemoved: ((t: Tile) => void) | null = null;
  onMoved: ((t: Tile) => void) | null = null;

  constructor(scene: THREE.Scene, envMap: THREE.Texture | null) {
    this.root.name = 'tiles';
    scene.add(this.root);
    this.lib = new TileMaterialLibrary(envMap);
  }

  get count(): number {
    let n = 0;
    for (const t of this.tiles.values()) if (!t.removing) n++;
    return n;
  }

  get canAdd(): boolean {
    return this.count < LIMITS.maxTiles;
  }

  all(): Tile[] {
    return [...this.tiles.values()].filter((t) => !t.removing);
  }

  get(id: number): Tile | undefined {
    const t = this.tiles.get(id);
    return t && !t.removing ? t : undefined;
  }

  add(shape: ShapeId, color: ColorId, pos: THREE.Vector3, quat: THREE.Quaternion = FLAT, id?: number): Tile | null {
    if (!this.canAdd) return null;
    const tid = id ?? this.nextId++;
    this.nextId = Math.max(this.nextId, tid + 1);
    const t = new Tile(tid, shape, color, this.lib);
    t.place(pos, quat);
    this.tiles.set(t.id, t);
    this.root.add(t.object);
    this.onAdded?.(t);
    this.onCountChange?.(this.count);
    return t;
  }

  remove(t: Tile): void {
    if (t.removing) return;
    t.removing = true;
    t.setSelected(false);
    this.graph.disconnectTile(t.id);
    this.onRemoved?.(t);
    this.onCountChange?.(this.count);
  }

  pick(raycaster: THREE.Raycaster): { tile: Tile; point: THREE.Vector3 } | null {
    const hits = raycaster.intersectObject(this.root, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && o.userData.tileId === undefined) o = o.parent;
      const id = o?.userData.tileId as number | undefined;
      const tile = id !== undefined ? this.tiles.get(id) : undefined;
      if (tile && !tile.removing) return { tile, point: h.point.clone() };
    }
    return null;
  }

  /**
   * Height (tile centre y) at which `tile` rests at (x,z) with orientation `quat`:
   * on the table, or on top of the highest tile under it. (Phase 4 replaces this
   * with real physics.)
   */
  restingY(tile: Tile, pos: THREE.Vector3, quat: THREE.Quaternion): number {
    tmpV.set(pos.x, 0, pos.z);
    tile.boundsAt(tmpV, quat, boxA);
    const offset = -boxA.min.y; // centre height above its own bottom
    const shrink = 0.04;
    let support = 0;
    for (const o of this.tiles.values()) {
      if (o === tile || o.removing) continue;
      o.boundsAt(o.targetPos, o.targetQuat, boxB);
      if (
        boxA.max.x - shrink > boxB.min.x &&
        boxA.min.x + shrink < boxB.max.x &&
        boxA.max.z - shrink > boxB.min.z &&
        boxA.min.z + shrink < boxB.max.z
      ) {
        support = Math.max(support, boxB.max.y);
      }
    }
    return support + offset;
  }

  /** Put a tile down at its target x/z (resting height estimate), then hand it to physics. */
  settle(tile: Tile): void {
    tile.targetPos.y = this.restingY(tile, tile.targetPos, tile.targetQuat) + 0.01;
    this.teleport(tile, tile.targetPos, tile.targetQuat);
  }

  teleport(tile: Tile, pos: THREE.Vector3, quat: THREE.Quaternion): void {
    tile.targetPos.copy(pos);
    tile.targetQuat.copy(quat);
    tile.prevPos.copy(tile.object.position);
    tile.prevQuat.copy(tile.object.quaternion);
    this.onMoved?.(tile);
  }

  // ---- Tile actions ----

  rotate90(tile: Tile): void {
    tile.targetQuat.premultiply(tmpQ.setFromAxisAngle(AX_Y, Math.PI / 2));
    this.settle(tile);
  }

  flip(tile: Tile): void {
    tile.targetQuat.multiply(tmpQ.setFromAxisAngle(AX_X, Math.PI));
    this.settle(tile);
  }

  isStanding(tile: Tile): boolean {
    return Math.abs(tile.normalAt(tile.targetQuat, tmpV).y) < 0.7;
  }

  /** Stand a lying tile up on its bottom edge, or lay a standing tile down. */
  toggleStand(tile: Tile): void {
    const standing = this.isStanding(tile);
    const qa = tile.targetQuat.clone().multiply(tmpQ.setFromAxisAngle(AX_X, Math.PI / 2));
    const qb = tile.targetQuat.clone().multiply(tmpQ.setFromAxisAngle(AX_X, -Math.PI / 2));
    const score = (q: THREE.Quaternion): number =>
      standing ? tmpV.set(0, 0, 1).applyQuaternion(q).y : tmpV.set(0, 1, 0).applyQuaternion(q).y;
    tile.targetQuat.copy(score(qa) >= score(qb) ? qa : qb);
    this.settle(tile);
  }

  duplicate(tile: Tile, offset: THREE.Vector3): Tile | null {
    const pos = tile.targetPos.clone().add(offset);
    const t = this.add(tile.shape, tile.color, tile.object.position.clone(), tile.targetQuat.clone());
    if (!t) return null;
    t.targetPos.copy(pos);
    this.settle(t);
    return t;
  }

  isConnected(t: Tile): boolean {
    return this.graph.connectionsOf(t.id).length > 0;
  }

  snapshot(): BuildSnapshot {
    return {
      tiles: this.all().map((t) => ({
        id: t.id,
        shape: t.shape,
        color: t.color,
        p: t.targetPos.toArray().map(r4) as [number, number, number],
        q: t.targetQuat.toArray().map(r4) as [number, number, number, number],
      })),
      connections: this.graph.all(),
    };
  }

  /** Bring the build to a snapshot, animating tiles that already exist. */
  restore(s: BuildSnapshot): void {
    const keep = new Set(s.tiles.map((r) => r.id));
    for (const t of this.all()) if (!keep.has(t.id)) this.remove(t);
    for (const r of s.tiles) {
      const pos = new THREE.Vector3(...r.p);
      const quat = new THREE.Quaternion(...r.q);
      let t = this.tiles.get(r.id);
      if (t && (t.removing || t.shape !== r.shape || t.color !== r.color)) {
        this.root.remove(t.object);
        this.tiles.delete(t.id);
        t = undefined;
      }
      if (t) {
        this.teleport(t, pos, quat);
        t.targetScale = 1;
      } else {
        this.add(r.shape, r.color, pos, quat, r.id);
      }
    }
    this.graph.load(s.connections);
    this.onCountChange?.(this.count);
  }

  update(dt: number, alpha: number): void {
    for (const t of this.tiles.values()) {
      if (!t.update(dt, alpha)) {
        this.root.remove(t.object);
        this.tiles.delete(t.id);
      }
    }
  }
}
