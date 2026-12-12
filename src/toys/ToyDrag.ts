import * as THREE from 'three';
import { WORLD } from '../config';
import type { PointerClaimant } from '../interaction/InputRouter';
import type { ScreenProjector } from '../snap/Snapper';
import { pointInConvex } from '../snap/plates';
import { SHAPES, TILE_THICKNESS } from '../tiles/shapes';
import type { TileManager } from '../tiles/TileManager';
import type { Join, MarbleRuns, Run, TrackPart } from './MarbleRuns';
import type { Toy, Toys } from './Toys';
import { MARBLE_RADIUS, TRACK, compose, middleOf, startFor, trackDrop } from './track';

const DRAG_PX = 6;
const LONG_PRESS_MS = 450;
const SLOP = { touch: 22, mouse: 6 };
/** A marble held this close to a slide goes into it (tile units, on screen). */
const GROOVE_RADIUS = 0.45;
/** A carried piece joins a run from this far away (tile units, on screen). */
const JOIN_RADIUS = 1;

export interface ToyDragHooks {
  binRect(): DOMRect;
  trayRect(): DOMRect;
  onDragState(active: boolean, overBin: boolean): void;
  beginChange(): void;
  endChange(): void;
  /** Something was touched: no tile is selected any more. */
  onTouch(): void;
  onTapToy(t: Toy): void;
  onTapTrack(p: TrackPart): void;
  /** Tapped in the tray: put it somewhere good. */
  onTrayTapToy(t: Toy): void;
  onTrayTapTrack(p: TrackPart): void;
  onPickup(at: THREE.Vector3): void;
  onDrop(at: THREE.Vector3): void;
  onJoin(at: THREE.Vector3): void;
  onTrash(at: THREE.Vector3): void;
  /** A clear spot to stand, near here. */
  standAt(t: Toy, feet: THREE.Vector3): THREE.Vector3;
}

type Item = { toy: Toy } | { part: TrackPart };

interface Active {
  item: Item;
  id: number;
  startX: number;
  startY: number;
  moving: boolean;
  fromTray: boolean;
  leftTray: boolean;
  overBin: boolean;
  timer: number;
  /** Where the finger holds a piece, on the table, from the piece's middle. */
  grab: THREE.Vector2;
  yaw: number;
  join: Join | null;
  /** Long press: the whole run moves. */
  run: { run: Run; dx: number; dz: number } | null;
  feet: THREE.Vector3;
}

const inRect = (r: DOMRect, x: number, y: number): boolean => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

/** Dragging characters, marbles and marble run pieces. */
export class ToyDrag implements PointerClaimant {
  private readonly ray = new THREE.Raycaster();
  private active: Active | null = null;

  constructor(
    private readonly camera: THREE.Camera,
    private readonly canvas: HTMLElement,
    private readonly toys: Toys,
    private readonly runs: MarbleRuns,
    private readonly tiles: TileManager,
    private readonly view: ScreenProjector,
    private readonly hooks: ToyDragHooks,
  ) {}

  get dragging(): boolean {
    return !!this.active?.moving;
  }

  // ---------- Picking ----------

  private aim(ndc: { x: number; y: number }): void {
    this.ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
  }

  /** A character or marble always wins (you can see it through a wall); a track only when nothing is in front. */
  private pick(ndc: { x: number; y: number }): Item | null {
    this.aim(ndc);
    const toy = this.ray.intersectObjects(this.toys.root.children, false)[0];
    if (toy) {
      const t = this.toys.all().find((o) => o.mesh === toy.object);
      if (t) return { toy: t };
    }
    const track = this.ray.intersectObjects(this.runs.root.children, true)[0];
    const part = track?.object.userData.part as TrackPart | undefined;
    if (!track || !part) return null;
    const tile = this.tiles.pick(this.ray);
    return tile && tile.point.distanceTo(this.ray.ray.origin) < track.distance ? null : { part };
  }

  tryBegin(e: PointerEvent, ndc: { x: number; y: number }): boolean {
    let item = this.pick(ndc);
    if (!item) {
      this.aim(ndc);
      if (this.tiles.pick(this.ray)) return false;
      // Near misses count, as they do for tiles.
      const slop = e.pointerType === 'mouse' ? SLOP.mouse : SLOP.touch;
      for (let k = 0; k < 8 && !item; k++) {
        const a = (k / 8) * Math.PI * 2;
        item = this.pick({ x: ndc.x + ((Math.cos(a) * slop) / this.canvas.clientWidth) * 2, y: ndc.y + ((Math.sin(a) * slop) / this.canvas.clientHeight) * 2 });
      }
      if (!item) return false;
    }
    this.hooks.onTouch();
    const a = this.start(item, e, false);
    if ('part' in item) {
      const part = item.part;
      a.timer = window.setTimeout(() => this.liftRun(a, part), LONG_PRESS_MS);
    }
    return true;
  }

  private start(item: Item, e: PointerEvent, fromTray: boolean): Active {
    const a: Active = {
      item,
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moving: false,
      fromTray,
      leftTray: false,
      overBin: false,
      timer: 0,
      grab: new THREE.Vector2(),
      yaw: 0,
      join: null,
      run: null,
      feet: 'toy' in item ? item.toy.pos.clone() : new THREE.Vector3(),
    };
    this.active = a;
    return a;
  }

  /** A fresh piece out of the tray. */
  beginFromTray(item: Item, yaw: number, e: PointerEvent): void {
    const a = this.start(item, e, true);
    a.yaw = yaw;
    this.lift(a);
    this.follow(a, e);
  }

  private lift(a: Active): void {
    a.moving = true;
    window.clearTimeout(a.timer);
    this.hooks.beginChange();
    if ('toy' in a.item) this.toys.hold(a.item.toy);
    else if (!a.fromTray) {
      const pose = this.runs.detach(a.item.part);
      if (pose) a.yaw = pose.yaw;
    }
    this.hooks.onDragState(true, false);
    if (!a.fromTray) this.hooks.onPickup(this.at(a));
  }

  private liftRun(a: Active, part: TrackPart): void {
    if (this.active !== a || a.moving) return;
    const found = this.runs.find(part);
    const p = this.table(a.startX, a.startY);
    if (!found || !p) return;
    a.moving = true;
    a.run = { run: found.run, dx: found.run.x - p.x, dz: found.run.z - p.z };
    this.hooks.beginChange();
    this.hooks.onDragState(true, false);
    this.hooks.onPickup(p);
  }

  private at(a: Active): THREE.Vector3 {
    return 'toy' in a.item ? a.item.toy.pos.clone() : a.item.part.object.position.clone();
  }

  // ---------- Moving ----------

  move(e: PointerEvent): void {
    const a = this.active;
    if (!a || e.pointerId !== a.id) return;
    if (!a.moving) {
      if (Math.hypot(e.clientX - a.startX, e.clientY - a.startY) < DRAG_PX) return;
      this.lift(a);
    }
    this.follow(a, e);
  }

  private follow(a: Active, e: PointerEvent): void {
    const overTray = inRect(this.hooks.trayRect(), e.clientX, e.clientY);
    if (!overTray) a.leftTray = true;
    a.overBin = !a.run && (inRect(this.hooks.binRect(), e.clientX, e.clientY) || (overTray && (a.leftTray || !a.fromTray)));
    this.hooks.onDragState(true, a.overBin);
    const p = this.table(e.clientX, e.clientY);
    if (!p) return;
    if (a.run) {
      this.runs.move(a.run.run, p.x + a.run.dx, p.z + a.run.dz);
      return;
    }
    if ('toy' in a.item) {
      const t = a.item.toy;
      a.feet = (t.kind === 'marble' ? this.nearestGroove(e) : null) ?? this.ground(e.clientX, e.clientY) ?? p;
      t.held = a.feet.clone();
      t.held.y += 0.12 + (t.kind === 'marble' ? MARBLE_RADIUS + 0.1 : 0);
      return;
    }
    this.carryTrack(a, a.item.part, p, e);
  }

  private carryTrack(a: Active, part: TrackPart, p: THREE.Vector3, e: PointerEvent): void {
    a.join = a.overBin || (a.fromTray && !a.leftTray) ? null : this.nearestJoin(part, e);
    const lift = trackDrop(part.k);
    if (a.join) {
      this.runs.flip(part, a.join.flip);
      this.runs.pose(part, a.join.pose, a.join.y);
      this.runs.preview(a.join.at === 'end' ? a.join.run : null, lift);
      a.yaw = a.join.pose.yaw;
      return;
    }
    this.runs.preview(null, 0);
    this.runs.pose(part, this.loosePose(a, part, p), TRACK.base + 0.25);
  }

  private loosePose(a: Active, part: TrackPart, p: THREE.Vector3): { x: number; z: number; yaw: number } {
    const mid = middleOf(part.k, part.f);
    return startFor({ x: p.x, z: p.z, yaw: a.yaw + mid.yaw }, mid);
  }

  /** The join whose place on screen is closest to the finger, if it is close enough. */
  private nearestJoin(part: TrackPart, e: PointerEvent): Join | null {
    const r = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector3();
    let best: Join | null = null;
    let bestD = JOIN_RADIUS;
    for (const j of this.runs.joins(part)) {
      const m = compose(j.pose, middleOf(part.k, j.flip));
      v.set(m.x, j.y + trackDrop(part.k) / 2, m.z);
      const s = this.view.project(v);
      const d = Math.hypot(s.x - (e.clientX - r.left), s.y - (e.clientY - r.top)) / this.view.pxPerUnit(v);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    return best;
  }

  end(e: PointerEvent, cancelled: boolean): void {
    const a = this.active;
    if (!a || e.pointerId !== a.id) return;
    this.active = null;
    window.clearTimeout(a.timer);
    this.hooks.onDragState(false, false);
    if (!a.moving) {
      if (cancelled) return;
      if ('toy' in a.item) this.hooks.onTapToy(a.item.toy);
      else this.hooks.onTapTrack(a.item.part);
      return;
    }
    this.runs.preview(null, 0);
    const tapped = a.fromTray && !a.leftTray;
    if (a.run) this.hooks.onDrop(this.at(a));
    else if ('toy' in a.item) {
      const t = a.item.toy;
      this.toys.letGo(t);
      if (a.overBin) {
        this.hooks.onTrash(t.pos.clone());
        this.toys.remove(t);
      } else if (tapped) this.hooks.onTrayTapToy(t);
      else {
        const feet = a.feet.clone();
        if (t.kind === 'marble') feet.y += 0.2;
        this.toys.place(t, t.kind === 'marble' ? feet : this.hooks.standAt(t, feet));
        t.rolling = true;
        this.hooks.onDrop(t.pos.clone());
      }
    } else {
      const part = a.item.part;
      if (a.overBin) {
        this.hooks.onTrash(this.at(a));
        this.runs.discard(part);
      } else if (tapped) this.hooks.onTrayTapTrack(part);
      else if (a.join) {
        this.runs.join(part, a.join);
        this.hooks.onJoin(this.at(a));
      } else {
        const p = this.table(e.clientX, e.clientY) ?? this.at(a);
        this.runs.addRun(part, this.loosePose(a, part, p));
        this.hooks.onDrop(this.at(a));
      }
    }
    this.hooks.endChange();
  }

  // ---------- Where the finger points ----------

  private aimAt(x: number, y: number): THREE.Ray {
    const r = this.canvas.getBoundingClientRect();
    this.aim({ x: ((x - r.left) / r.width) * 2 - 1, y: -((y - r.top) / r.height) * 2 + 1 });
    return this.ray.ray;
  }

  private table(x: number, y: number): THREE.Vector3 | null {
    const p = this.aimAt(x, y).intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!p) return null;
    const max = WORLD.tableRadius - 1.2;
    const d = Math.hypot(p.x, p.z);
    if (d > max) p.multiplyScalar(max / d);
    return p;
  }

  /**
   * The floor under the finger: the first lying tile (a floor, a roof, a car
   * base) or the table. Walls are looked through, so pointing at a house's wall
   * means inside the house.
   */
  private ground(x: number, y: number): THREE.Vector3 | null {
    const ray = this.aimAt(x, y);
    let best: THREE.Vector3 | null = this.table(x, y);
    let bestD = best ? best.distanceTo(ray.origin) : Infinity;
    const plane = new THREE.Plane();
    const hit = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (const t of this.tiles.all()) {
      n.set(0, 0, 1).applyQuaternion(t.targetQuat);
      if (Math.abs(n.y) < 0.9) continue;
      if (n.y < 0) n.negate();
      plane.setFromNormalAndCoplanarPoint(n, hit.copy(t.targetPos).addScaledVector(n, TILE_THICKNESS / 2));
      if (!ray.intersectPlane(plane, hit)) continue;
      const d = hit.distanceTo(ray.origin);
      if (d >= bestD) continue;
      const local = hit.clone().sub(t.targetPos).applyQuaternion(t.targetQuat.clone().invert());
      if (!pointInConvex(SHAPES[t.shape].polygon, local.x, local.y)) continue;
      bestD = d;
      best = hit.clone();
    }
    return best;
  }

  /** The point in a slide closest to the finger on screen (slides are narrow, fingers are not). */
  private nearestGroove(e: PointerEvent): THREE.Vector3 | null {
    const r = this.canvas.getBoundingClientRect();
    let best: THREE.Vector3 | null = null;
    let bestD = GROOVE_RADIUS;
    for (const g of this.runs.groove()) {
      const s = this.view.project(g);
      const d = Math.hypot(s.x - (e.clientX - r.left), s.y - (e.clientY - r.top)) / this.view.pxPerUnit(g);
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    }
    return best?.clone() ?? null;
  }
}
