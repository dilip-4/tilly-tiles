import * as THREE from 'three';
import { STAGE_PLAY } from '../config';
import { closedShapeName } from '../snap/closedShape';
import { segmentsOf } from '../snap/edges';
import { COLOR_BY_ID, type ColorId } from '../tiles/palette';
import { SHAPES, offsetPolygon, type Vec2 } from '../tiles/shapes';
import { FLAT, type TileManager } from '../tiles/TileManager';
import type { Tile } from '../tiles/Tile';
import { coversSlot, extent, fitPose, type Slot, type XZ } from './layout';
import type { StageDef } from './stages';

const AX_X = new THREE.Vector3(1, 0, 0);
const AX_Y = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3();

/** Orientation of a flat tile that covers `slot` (Three.js quaternion), and its centre. */
export function slotPose(slot: Slot): { pos: THREE.Vector3; quat: THREE.Quaternion } | null {
  const f = fitPose(slot);
  if (!f) return null;
  const quat = new THREE.Quaternion().setFromAxisAngle(AX_Y, f.yaw).multiply(FLAT);
  if (f.flip) quat.multiply(new THREE.Quaternion().setFromAxisAngle(AX_X, Math.PI));
  return { pos: new THREE.Vector3(f.x, 0, f.z), quat };
}

/** A tile's corners in the world, at its current (physics) pose. */
function corners3(t: Tile): THREE.Vector3[] {
  return SHAPES[t.shape].polygon.map((p) => new THREE.Vector3(p.x, p.y, 0).applyQuaternion(t.targetQuat).add(t.targetPos));
}

function lyingFlat(t: Tile): boolean {
  return Math.abs(t.normalAt(t.targetQuat, tmpV).y) > 0.85 && t.targetPos.y < 0.5;
}

export interface StageStatus {
  /** 0..1 how far along. */
  progress: number;
  /** Label for the goal pill, e.g. "3 / 5". */
  label: string;
  complete: boolean;
  bonus: boolean;
  /** Quake stages: the build meets the goal and is ready for the quake. */
  ready: boolean;
}

/** Ghost outline of one slot: soft fill + border, lying on the table. */
class SlotGhost {
  readonly group = new THREE.Group();
  private readonly fill: THREE.MeshBasicMaterial;
  private readonly border: THREE.MeshBasicMaterial;
  private filled = 0;
  private pulse = 0;

  constructor(
    readonly slot: Slot,
    style: 'goal' | 'hint',
  ) {
    const color = new THREE.Color(COLOR_BY_ID[slot.color].hex);
    // Picture (x, -z) in the XY plane, then laid onto the table (y up).
    let pts: Vec2[] = slot.pts.map(([x, z]) => ({ x, y: -z }));
    let area = 0;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length] as Vec2;
      area += p.x * q.y - q.x * p.y;
    });
    if (area < 0) pts = [...pts].reverse();
    const shape = (poly: Vec2[]): THREE.Shape => new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, p.y)));
    const inner = offsetPolygon(pts, -0.05);
    this.fill = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: style === 'goal' ? 0.3 : 0.16,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.border = new THREE.MeshBasicMaterial({
      color: style === 'goal' ? color.clone().multiplyScalar(0.75) : new THREE.Color('#8a94a6'),
      transparent: true,
      opacity: style === 'goal' ? 0.95 : 0.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const ring = shape(offsetPolygon(pts, 0.02));
    ring.holes.push(new THREE.Path(inner.map((p) => new THREE.Vector2(p.x, p.y)).reverse()));
    const fillMesh = new THREE.Mesh(new THREE.ShapeGeometry(shape(inner)), this.fill);
    const borderMesh = new THREE.Mesh(new THREE.ShapeGeometry(ring), this.border);
    for (const m of [fillMesh, borderMesh]) {
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 1;
      m.raycast = () => {};
      this.group.add(m);
    }
    this.group.position.y = 0.004;
  }

  setFilled(on: boolean): void {
    this.filled = on ? 1 : 0;
  }

  flash(): void {
    this.pulse = STAGE_PLAY.hintPulseSec;
  }

  update(dt: number, time: number, goal: boolean): void {
    this.pulse = Math.max(0, this.pulse - dt);
    const glow = this.pulse > 0 ? 0.5 + 0.5 * Math.sin(time * 9) : 0;
    const baseFill = goal ? 0.3 : 0.16;
    const wantFill = this.filled ? 0 : baseFill + glow * 0.45;
    const wantBorder = this.filled ? 0.1 : (goal ? 0.95 : 0.6);
    const k = Math.min(1, dt * 8);
    this.fill.opacity += (wantFill - this.fill.opacity) * k;
    this.border.opacity += (wantBorder - this.border.opacity) * k;
    const s = 1 + glow * 0.06;
    this.group.scale.set(s, 1, s);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.fill.dispose();
    this.border.dispose();
  }
}

function starSprite(emoji: string, size: number): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.font = '96px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(emoji, 64, 70);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(size, size, size);
  return s;
}

/** Height marker: a slowly turning ring with a star on it. */
class HeightRing {
  readonly group = new THREE.Group();
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly baseColor: THREE.Color;
  private reached = 0;

  constructor(height: number, radius: number, color: string, emoji: string) {
    this.baseColor = new THREE.Color(color);
    this.mat = new THREE.MeshBasicMaterial({ color: this.baseColor.clone(), transparent: true, opacity: 0.85, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.035, 8, 96), this.mat);
    ring.rotation.x = Math.PI / 2;
    ring.raycast = () => {};
    const star = starSprite(emoji, 0.75);
    star.position.set(radius, 0, 0);
    star.raycast = () => {};
    this.group.add(ring, star);
    this.group.position.y = height;
  }

  setReached(on: boolean): void {
    this.reached = on ? 1 : 0;
  }

  update(dt: number): void {
    this.group.rotation.y += dt * 0.5;
    const want = this.reached ? new THREE.Color('#2fd35a') : this.baseColor;
    this.mat.color.lerp(want, Math.min(1, dt * 6));
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.Sprite) {
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    this.mat.dispose();
  }
}

/**
 * Runs one stage in the 3D world: puts out its tiles and outlines, checks the
 * goal, and works out the stars.
 */
export class StageRunner {
  readonly group = new THREE.Group();
  private ghosts: SlotGhost[] = [];
  private hintGhosts: SlotGhost[] = [];
  private rings: HeightRing[] = [];
  private time = 0;
  /** A tile came apart during the stage (fold bonus is for careful folding). */
  unsnapped = false;
  hintUsed = false;
  private goodFor = 0;
  private lastStatus: StageStatus = { progress: 0, label: '', complete: false, bonus: false, ready: false };

  constructor(
    scene: THREE.Scene,
    readonly stage: StageDef,
    private readonly tiles: TileManager,
  ) {
    this.group.name = 'stage';
    scene.add(this.group);
    const g = stage.goal;
    if (g.kind === 'pattern') {
      this.ghosts = g.slots.map((s) => new SlotGhost(s, 'goal'));
      for (const gh of this.ghosts) this.group.add(gh.group);
    } else if (g.kind === 'tower') {
      this.rings = [new HeightRing(g.height, 1.7, '#ffb21c', '⭐'), new HeightRing(g.bonus, 1.35, '#9fb3c8', '🌟')];
      for (const r of this.rings) this.group.add(r.group);
    } else if (g.kind === 'quake' && g.height) {
      this.rings = [new HeightRing(g.height, 1.7, '#ff6a3d', '⭐')];
      for (const r of this.rings) this.group.add(r.group);
    }
  }

  /** Where the camera should look for this stage. */
  framing(): { radius: number; target: THREE.Vector3; phi: number } {
    const g = this.stage.goal;
    if (g.kind === 'tower') return { radius: 8 + g.bonus * 1.1, target: new THREE.Vector3(0, g.bonus * 0.45, 0), phi: Math.PI * 0.4 };
    if (g.kind === 'quake') {
      const h = g.height ?? 1;
      return { radius: 9 + h * 1.2, target: new THREE.Vector3(0, h * 0.4, 0), phi: Math.PI * 0.38 };
    }
    const slots = g.kind === 'pattern' ? g.slots : g.kind === 'fold' ? g.start : g.net;
    const e = extent(slots);
    const size = Math.max(e.w, e.d * 1.3);
    return { radius: Math.min(15, Math.max(6.5, 4.5 + size * 1.5)), target: new THREE.Vector3(0, 0.3, 0), phi: g.kind === 'pattern' ? Math.PI * 0.2 : Math.PI * 0.3 };
  }

  /** Tiles the stage starts with (fold nets), placed flat. */
  startTiles(): { slot: Slot; pos: THREE.Vector3; quat: THREE.Quaternion }[] {
    const g = this.stage.goal;
    if (g.kind !== 'fold') return [];
    const out: { slot: Slot; pos: THREE.Vector3; quat: THREE.Quaternion }[] = [];
    for (const s of g.start) {
      const p = slotPose(s);
      if (p) out.push({ slot: s, ...p });
    }
    return out;
  }

  get firstColor(): ColorId | null {
    const g = this.stage.goal;
    return g.kind === 'pattern' ? (g.slots[0]?.color ?? null) : null;
  }

  /** Which outlines are covered, by which tile. */
  private fills(): (Tile | null)[] {
    const g = this.stage.goal;
    if (g.kind !== 'pattern') return [];
    const used = new Set<number>();
    const flat = this.tiles.all().filter(lyingFlat);
    const cornersOf = new Map<number, XZ[]>(flat.map((t) => [t.id, corners3(t).map((v) => [v.x, v.z] as XZ)]));
    return g.slots.map((s) => {
      const t = flat.find((c) => !used.has(c.id) && coversSlot(s, c.shape, cornersOf.get(c.id) ?? [], STAGE_PLAY.slotTolerance));
      if (!t) return null;
      used.add(t.id);
      return t;
    });
  }

  /**
   * An empty outline near this tile that it should click into, if any. A
   * tapped tray piece goes to the first empty outline of its shape, preferring
   * one of its colour.
   */
  fitTarget(t: Tile, anywhere = false): { pos: THREE.Vector3; quat: THREE.Quaternion } | null {
    const g = this.stage.goal;
    if (g.kind !== 'pattern' || !lyingFlat(t)) return null;
    const filled = this.fills();
    if (filled.some((f) => f === t)) return null;
    if (anywhere) {
      const open = g.slots.filter((s, i) => !filled[i] && s.shape === t.shape);
      const pick = open.find((s) => s.color === t.color) ?? open[0];
      return pick ? slotPose(pick) : null;
    }
    let best: Slot | null = null;
    let bestD: number = STAGE_PLAY.autoFitRadius;
    g.slots.forEach((s, i) => {
      if (filled[i] || s.shape !== t.shape) return;
      const c = s.pts.reduce((a, p) => [a[0] + p[0] / s.pts.length, a[1] + p[1] / s.pts.length], [0, 0]);
      const d = Math.hypot(c[0] - t.targetPos.x, c[1] - t.targetPos.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    });
    return best ? slotPose(best) : null;
  }

  /** Check the goal (call a few times a second). `busy` = a tile is held. */
  evaluate(dt: number, busy: boolean): StageStatus {
    const g = this.stage.goal;
    let ok = false;
    let progress = 0;
    let label = '';
    let bonus = false;
    if (g.kind === 'pattern') {
      const f = this.fills();
      f.forEach((t, i) => this.ghosts[i]?.setFilled(!!t));
      const n = f.filter(Boolean).length;
      progress = n / g.slots.length;
      label = `${n} / ${g.slots.length}`;
      ok = n === g.slots.length;
      bonus = ok && f.every((t, i) => t?.color === g.slots[i]?.color);
    } else if (g.kind === 'fold' || g.kind === 'shape') {
      const best = this.bestBuild(g.target);
      progress = best.progress;
      label = '';
      ok = best.closed;
      if (g.kind === 'fold') bonus = ok && !this.unsnapped;
      else bonus = ok && best.colors >= Math.min(best.size, STAGE_PLAY.colorfulMin);
    } else if (g.kind === 'quake') {
      // Ready when tall enough and/or the shape is closed; the quake decides the rest.
      const parts: number[] = [];
      let ready = this.tiles.count > 0;
      if (g.height) {
        const h = this.towerHeight();
        parts.push(Math.min(1, h / g.height));
        ready &&= h >= g.height;
        this.rings[0]?.setReached(h >= g.height);
      }
      if (g.shape) {
        const best = this.bestBuild(g.shape);
        parts.push(best.progress);
        ready &&= best.closed;
      }
      progress = parts.length ? parts.reduce((s, v) => s + v, 0) / parts.length : 0;
      this.lastStatus = { progress, label: '', complete: false, bonus: false, ready: ready && !busy };
      return this.lastStatus;
    } else {
      const h = this.towerHeight();
      progress = Math.min(1, h / g.height);
      label = '';
      ok = h >= g.height;
      bonus = h >= g.bonus;
      this.rings[0]?.setReached(ok);
      this.rings[1]?.setReached(bonus);
    }
    const need = g.kind === 'pattern' ? STAGE_PLAY.settlePattern : STAGE_PLAY.settleBuild;
    this.goodFor = ok && !busy ? this.goodFor + dt : 0;
    this.lastStatus = { progress, label, complete: this.goodFor >= need, bonus, ready: ok };
    return this.lastStatus;
  }

  /** The most finished build: share of its edges joined, whether it is the target shape, colours. */
  private bestBuild(target: string): { progress: number; closed: boolean; colors: number; size: number } {
    const seen = new Set<number>();
    let best = { progress: 0, closed: false, colors: 0, size: 0 };
    for (const t of this.tiles.all()) {
      if (seen.has(t.id)) continue;
      const ids = [...this.tiles.graph.component(t.id)];
      for (const id of ids) seen.add(id);
      let total = 0;
      let joined = 0;
      const colors = new Set<string>();
      for (const id of ids) {
        const m = this.tiles.get(id);
        if (!m) continue;
        colors.add(m.color);
        for (const s of segmentsOf(m.shape)) {
          total++;
          if (!this.tiles.graph.isFree(id, s.key)) joined++;
        }
      }
      const name = closedShapeName(ids, this.tiles.graph, (id) => this.tiles.get(id)?.shape);
      const closed = name === target;
      const progress = closed ? 1 : total ? (joined / total) * 0.95 : 0;
      if (closed || progress > best.progress) best = { progress, closed, colors: colors.size, size: ids.length };
      if (closed) break;
    }
    return best;
  }

  private towerHeight(): number {
    let h = 0;
    for (const t of this.tiles.all()) for (const c of corners3(t)) h = Math.max(h, c.y);
    return h;
  }

  /** The first empty outline (for hints). */
  nextEmptySlot(): { index: number; slot: Slot } | null {
    const g = this.stage.goal;
    if (g.kind !== 'pattern') return null;
    const f = this.fills();
    const i = f.findIndex((t) => !t);
    const slot = g.slots[i];
    return slot ? { index: i, slot } : null;
  }

  flashSlot(index: number): void {
    this.ghosts[index]?.flash();
  }

  /** Show a shape's net as faint outlines (hint for "make a shape"). */
  showNet(): void {
    const g = this.stage.goal;
    const net = g.kind === 'shape' ? g.net : g.kind === 'quake' ? g.net : undefined;
    if (!net || this.hintGhosts.length) return;
    const e = extent(net);
    const dx = -(e.w / 2 + 1.5);
    this.hintGhosts = net.map((s) => new SlotGhost({ ...s, pts: s.pts.map(([x, z]) => [x + dx, z] as XZ) }, 'hint'));
    for (const gh of this.hintGhosts) {
      this.group.add(gh.group);
      gh.flash();
    }
  }

  /** Tiles that still have open edges (for the fold hint). */
  openTiles(): number[] {
    return this.tiles
      .all()
      .filter((t) => segmentsOf(t.shape).some((s) => this.tiles.graph.isFree(t.id, s.key)))
      .map((t) => t.id);
  }

  update(dt: number): void {
    this.time += dt;
    for (const gh of this.ghosts) gh.update(dt, this.time, true);
    for (const gh of this.hintGhosts) gh.update(dt, this.time, false);
    for (const r of this.rings) r.update(dt);
  }

  dispose(): void {
    for (const gh of [...this.ghosts, ...this.hintGhosts]) gh.dispose();
    for (const r of this.rings) r.dispose();
    this.group.removeFromParent();
  }
}
