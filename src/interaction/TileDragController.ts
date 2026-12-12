import * as THREE from 'three';
import { SNAP, WORLD } from '../config';
import type { AppEvents, Emitter } from '../core/events';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { Snapper, ScreenProjector, SnapResult } from '../snap/Snapper';
import { minY } from '../snap/plates';
import type { Tile } from '../tiles/Tile';
import type { TileManager } from '../tiles/TileManager';
import type { PointerClaimant } from './InputRouter';
import type { SnapGhost } from './SnapGhost';

const DRAG_THRESHOLD_PX = 6;
const LIFT = 0.35;
const DOUBLE_TAP_MS = 260;
const LONG_PRESS_MS = 450;
/** How far (CSS px) from a tile a touch still picks it up. */
const GRAB_SLOP_TOUCH_PX = 22;
const GRAB_SLOP_MOUSE_PX = 6;

export interface DragHooks {
  /** Screen rects where a release deletes the tile (bin, tray). */
  binRect(): DOMRect | null;
  trayRect(): DOMRect | null;
  onSelect(tile: Tile | null): void;
  /** Highlight a whole picked-up structure (or clear with []). */
  onHighlight(ids: number[]): void;
  onDragState(active: boolean, overBin: boolean): void;
  /** Where a tile tapped in the tray (not dragged) should land. */
  dropPointForTap(): THREE.Vector3;
  /** Undo bracketing: called before a change starts and when it is finished. */
  beginChange(): void;
  endChange(): void;
  /** A tile was tapped (rotate) or double-tapped (flip); app applies + records it. */
  onTapAction(tile: Tile, action: 'rotate' | 'flip'): void;
}

/**
 * free   – a loose tile: follows the finger on a plane, magnetic snapping + ghost.
 * point  – a tile that is part of a build: pulled at the grab point, so it folds
 *          on its hinges and the build dangles; yank it hard and it pops off
 *          (then continues as `free`).
 * group  – long-press: the whole connected structure lifted rigidly.
 */
type Mode = 'pending' | 'free' | 'point' | 'group';

interface Active {
  tile: Tile;
  pointerId: number;
  mode: Mode;
  startX: number;
  startY: number;
  fromTray: boolean;
  leftTray: boolean;
  plane: THREE.Plane;
  /** Grab point minus tile centre at grab time (world). */
  grab: THREE.Vector3;
  /** True if the drag plane is horizontal (then the tile is lifted while held). */
  horizontal: boolean;
  freeQuat: THREE.Quaternion;
  freePos: THREE.Vector3;
  hit: THREE.Vector3;
  overBin: boolean;
  snap: SnapResult | null;
  lastX: number;
  lastY: number;
  lastT: number;
  speed: number;
  longPressTimer: number;
  groupIds: number[];
}

const inRect = (r: DOMRect | null, x: number, y: number): boolean =>
  !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

export class TileDragController implements PointerClaimant {
  private active: Active | null = null;
  private readonly raycaster = new THREE.Raycaster();
  /** Shadow stages: tiles glide over the table standing up, and never click together. */
  puppets = false;
  private pendingTap: { tile: Tile; timer: number } | null = null;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly tiles: TileManager,
    private readonly physics: PhysicsWorld,
    private readonly snapper: Snapper,
    private readonly view: ScreenProjector,
    private readonly ghost: SnapGhost,
    private readonly events: Emitter<AppEvents>,
    private readonly hooks: DragHooks,
  ) {}

  get dragging(): boolean {
    const m = this.active?.mode;
    return m === 'free' || m === 'point' || m === 'group';
  }

  tryBegin(e: PointerEvent, ndc: { x: number; y: number }): boolean {
    const hit = this.pickNear(ndc, e.pointerType === 'mouse' ? GRAB_SLOP_MOUSE_PX : GRAB_SLOP_TOUCH_PX);
    if (!hit) return false;
    const a = this.makeActive(hit.tile, e, false, hit.point);
    this.active = a;
    a.longPressTimer = window.setTimeout(() => this.onLongPress(a), LONG_PRESS_MS);
    return true;
  }

  private makeActive(tile: Tile, e: PointerEvent, fromTray: boolean, hitPoint: THREE.Vector3): Active {
    return {
      tile,
      pointerId: e.pointerId,
      mode: 'pending',
      startX: e.clientX,
      startY: e.clientY,
      fromTray,
      leftTray: false,
      plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -hitPoint.y),
      grab: hitPoint.clone().sub(tile.targetPos),
      horizontal: true,
      freeQuat: tile.targetQuat.clone(),
      freePos: tile.targetPos.clone(),
      hit: hitPoint.clone(),
      overBin: false,
      snap: null,
      lastX: e.clientX,
      lastY: e.clientY,
      lastT: performance.now(),
      speed: 0,
      longPressTimer: 0,
      groupIds: [],
    };
  }

  /** Start dragging a freshly spawned tile from the tray. */
  beginFromTray(tile: Tile, e: PointerEvent): void {
    this.cancelPendingTap();
    const a = this.makeActive(tile, e, true, tile.targetPos.clone());
    a.grab.set(0, 0, 0);
    this.active = a;
    this.hooks.onSelect(null);
    this.enterFree(a, true);
    this.move(e, this.toNdc(e));
  }

  /**
   * The tile under the finger, or failing that the nearest tile within `slop`
   * pixels: a fingertip is big and tiles are thin, so a near miss still picks
   * the tile up instead of turning the whole view.
   */
  private pickNear(ndc: { x: number; y: number }, slop: number): { tile: Tile; point: THREE.Vector3 } | null {
    const at = (x: number, y: number): { tile: Tile; point: THREE.Vector3 } | null => {
      this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
      return this.tiles.pick(this.raycaster);
    };
    const direct = at(ndc.x, ndc.y);
    if (direct || slop <= 0) return direct;
    const el = document.getElementById('scene');
    const w = el?.clientWidth || window.innerWidth;
    const h = el?.clientHeight || window.innerHeight;
    for (const r of [slop / 2, slop]) {
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        const hit = at(ndc.x + ((Math.cos(ang) * r) / w) * 2, ndc.y + ((Math.sin(ang) * r) / h) * 2);
        if (hit) return hit;
      }
    }
    return null;
  }

  private toNdc(e: PointerEvent): { x: number; y: number } {
    const el = document.getElementById('scene');
    const r = el?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
  }

  private cameraPlane(through: THREE.Vector3): THREE.Plane {
    const n = new THREE.Vector3();
    this.camera.getWorldDirection(n);
    return new THREE.Plane().setFromNormalAndCoplanarPoint(n.negate(), through);
  }

  // ---------- Mode transitions ----------

  private onLongPress(a: Active): void {
    if (this.active !== a || a.mode !== 'pending') return;
    const ids = [...this.tiles.graph.component(a.tile.id)];
    if (ids.length < 2) return; // a loose tile: long-press is just a normal drag
    this.cancelPendingTap();
    this.hooks.beginChange();
    this.hooks.onSelect(null);
    a.mode = 'group';
    a.groupIds = ids;
    a.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -a.hit.y);
    this.physics.holdGroup(a.tile, ids);
    this.hooks.onHighlight(ids);
    this.hooks.onDragState(true, false);
    this.events.emit('pickup', { tileId: a.tile.id, group: true, position: a.tile.targetPos.clone() });
    // Lift it a little straight away so the child sees it was picked up.
    this.physics.setGroupTarget(a.tile.targetPos.clone().setY(a.tile.targetPos.y + LIFT));
  }

  private enterFree(a: Active, fromTray: boolean): void {
    a.mode = 'free';
    if (!fromTray) this.hooks.beginChange();
    this.hooks.onSelect(null);
    this.hooks.onDragState(true, false);
    a.freeQuat.copy(a.tile.targetQuat);
    this.physics.holdFree(a.tile);
    if (!fromTray) this.events.emit('pickup', { tileId: a.tile.id, group: false, position: a.tile.targetPos.clone() });
  }

  private startMoving(a: Active): void {
    window.clearTimeout(a.longPressTimer);
    this.cancelPendingTap();
    if (this.tiles.isConnected(a.tile)) {
      a.mode = 'point';
      a.horizontal = false;
      a.plane = this.cameraPlane(a.hit);
      this.hooks.beginChange();
      this.hooks.onSelect(null);
      this.hooks.onDragState(true, false);
      this.physics.tornOff = false;
      this.physics.holdPoint(a.tile, a.hit);
      this.events.emit('pickup', { tileId: a.tile.id, group: false, position: a.tile.targetPos.clone() });
    } else {
      this.enterFree(a, false);
    }
  }

  // ---------- Pointer ----------

  move(e: PointerEvent, ndc: { x: number; y: number }): void {
    const a = this.active;
    if (!a || e.pointerId !== a.pointerId) return;
    if (a.mode === 'pending') {
      if (Math.hypot(e.clientX - a.startX, e.clientY - a.startY) < DRAG_THRESHOLD_PX) return;
      this.startMoving(a);
    }

    const now = performance.now();
    const dt = Math.max(1, now - a.lastT) / 1000;
    a.speed += (Math.hypot(e.clientX - a.lastX, e.clientY - a.lastY) / dt - a.speed) * 0.3;
    a.lastX = e.clientX;
    a.lastY = e.clientY;
    a.lastT = now;

    const overTray = inRect(this.hooks.trayRect(), e.clientX, e.clientY);
    if (a.fromTray && !overTray) a.leftTray = true;
    a.overBin =
      a.mode !== 'group' && (inRect(this.hooks.binRect(), e.clientX, e.clientY) || (overTray && (a.leftTray || !a.fromTray)));
    a.tile.targetScale = a.overBin ? 0.55 : 1;
    this.hooks.onDragState(true, a.overBin);

    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    const p = this.raycaster.ray.intersectPlane(a.plane, new THREE.Vector3());
    if (!p) return;
    clampToTable(p);

    if (a.mode === 'group') {
      this.physics.setGroupTarget(p.sub(a.grab).setY(p.y + LIFT));
    } else if (a.mode === 'point') {
      if (p.y < 0.02) p.y = 0.02;
      this.physics.setPointTarget(p);
    } else if (a.mode === 'free') {
      a.freePos.copy(p).sub(a.grab);
      // Never below the table.
      const rest = a.freePos.y - minY(a.tile.shape, { pos: a.freePos, quat: a.freeQuat });
      a.freePos.y = Math.max(a.freePos.y, rest + 0.005);
      this.updateSnap(a);
    }
  }

  /** Called every frame: a structure tile that was yanked off becomes a free drag. */
  update(): void {
    const a = this.active;
    if (!a || a.mode !== 'point' || !this.physics.tornOff) return;
    this.physics.tornOff = false;
    a.grab.set(0, 0, 0); // carry it by its centre from here on
    a.horizontal = false;
    this.enterFree(a, true);
  }

  private updateSnap(a: Active): void {
    const t = a.tile;
    const lifted = a.freePos.clone();
    if (a.horizontal && !this.puppets) lifted.y += LIFT;
    const snap =
      this.puppets || a.overBin || (a.fromTray && !a.leftTray) ? null : this.snapper.findBest(t, { pos: a.freePos, quat: a.freeQuat }, this.view);

    if (!snap) {
      if (a.snap) this.events.emit('attract', { tileId: t.id, active: false, position: lifted });
      a.snap = null;
      this.ghost.hide();
      this.physics.setFreeTarget(lifted, a.freeQuat);
      return;
    }
    if (!a.snap) this.events.emit('attract', { tileId: t.id, active: true, position: snap.pos.clone() });
    a.snap = snap;

    // Magnetic pull: drift toward the snap pose, then click fully into place.
    let pull: number;
    if (snap.distance <= SNAP.pullRadius) pull = 1;
    else {
      const k = 1 - (snap.distance - SNAP.pullRadius) / (SNAP.ghostRadius - SNAP.pullRadius);
      pull = 0.35 * k * k * (3 - 2 * k);
    }
    const pos = lifted.lerp(snap.pos, pull);
    const quat = a.freeQuat.clone().slerp(snap.quat, pull);
    this.physics.setFreeTarget(pos, quat);
    this.ghost.show(t.shape, snap.pos, snap.quat, snap.matches, pull >= 1 ? 0.25 : 1);
  }

  end(e: PointerEvent, cancelled: boolean): void {
    const a = this.active;
    if (!a || e.pointerId !== a.pointerId) return;
    this.active = null;
    window.clearTimeout(a.longPressTimer);
    this.ghost.hide();
    const t = a.tile;
    t.targetScale = 1;

    if (a.mode === 'pending') {
      if (!cancelled) this.handleTap(t);
      this.hooks.onDragState(false, false);
      return;
    }

    this.physics.release();
    if (a.mode === 'group') {
      this.hooks.onHighlight([]);
    } else if (a.fromTray && !a.leftTray) {
      // Tapped (or barely dragged) a tray piece: put it in front of the camera.
      const p = this.hooks.dropPointForTap();
      t.targetQuat.copy(a.freeQuat);
      t.targetPos.set(p.x, t.targetPos.y, p.z);
      this.tiles.settle(t);
      this.hooks.onSelect(t);
      this.events.emit('drop', { tileId: t.id, position: t.targetPos.clone(), tapped: true });
    } else if (a.overBin) {
      this.events.emit('trash', { position: t.targetPos.clone() });
      this.tiles.remove(t);
    } else if (a.mode === 'free' && a.snap && !cancelled) {
      this.tiles.teleport(t, a.snap.pos, a.snap.quat);
      this.connectCoincident(t, Math.min(1, Math.max(0.2, a.speed / 1500)));
      this.events.emit('placed', { tileId: t.id });
    } else {
      // A quick flick lets go before the tile has caught up: it still belongs where the finger was.
      if (a.mode === 'free' && !cancelled) {
        const to = a.freePos.clone();
        if (a.horizontal && !this.puppets) to.y += LIFT;
        if (to.distanceTo(t.targetPos) > 0.25 && (this.puppets || this.snapper.isValid(t, { pos: to, quat: a.freeQuat }))) this.tiles.teleport(t, to, a.freeQuat);
      }
      this.events.emit('drop', { tileId: t.id, position: t.targetPos.clone() });
    }
    // Otherwise the tile is simply let go and falls / settles under physics.
    this.hooks.onDragState(false, false);
    this.hooks.endChange();
  }

  /** Join every free edge that lines up with `t` at its current pose. */
  connectCoincident(t: Tile, strength: number, silent = false): number {
    const matches = this.snapper.coincident(t, { pos: t.targetPos, quat: t.targetQuat });
    let n = 0;
    for (const m of matches) {
      if (this.tiles.graph.connect({ a: t.id, segA: m.segSelf, b: m.other, segB: m.segOther })) n++;
    }
    if (n > 0 && !silent) this.events.emit('snap', { tileId: t.id, joints: n, strength, position: t.targetPos.clone() });
    return n;
  }

  private handleTap(tile: Tile): void {
    this.hooks.onSelect(tile);
    // Tapping a tile that is part of a build only selects it, so a stray tap
    // can't knock a wall out of a cube. The action buttons still work.
    if (this.tiles.isConnected(tile)) return;
    if (this.pendingTap && this.pendingTap.tile === tile) {
      this.cancelPendingTap();
      this.hooks.onTapAction(tile, 'flip');
      return;
    }
    this.cancelPendingTap();
    const timer = window.setTimeout(() => {
      this.pendingTap = null;
      if (!tile.removing) this.hooks.onTapAction(tile, 'rotate');
    }, DOUBLE_TAP_MS);
    this.pendingTap = { tile, timer };
  }

  private cancelPendingTap(): void {
    if (this.pendingTap) window.clearTimeout(this.pendingTap.timer);
    this.pendingTap = null;
  }
}

function clampToTable(p: THREE.Vector3): void {
  const r = Math.hypot(p.x, p.z);
  const max = WORLD.tableRadius - 1.2;
  if (r > max) {
    p.x *= max / r;
    p.z *= max / r;
  }
}
