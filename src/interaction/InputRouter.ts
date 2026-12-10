import { CAMERA } from '../config';
import type { CameraController } from './CameraController';

/**
 * Something in the world that can claim a pointer (e.g. a tile in Phase 2).
 * `tryBegin` is called on pointerdown; return true to own this gesture.
 */
export interface PointerClaimant {
  tryBegin(e: PointerEvent, ndc: { x: number; y: number }): boolean;
  move(e: PointerEvent, ndc: { x: number; y: number }): void;
  end(e: PointerEvent, cancelled: boolean): void;
}

type CameraMode = 'none' | 'pending' | 'orbit' | 'pan' | 'pinch' | 'locked';

interface TrackedPointer {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  button: number;
  pan: boolean;
}

/**
 * Routes pointer input. The rule: a gesture that *starts* on a tile belongs to
 * that tile for its whole lifetime; a gesture that starts on empty space
 * belongs to the camera. They can never conflict.
 */
export class InputRouter {
  private claimants: PointerClaimant[] = [];
  private owner: PointerClaimant | null = null;
  private ownerPointerId = -1;

  private pointers = new Map<number, TrackedPointer>();
  private mode: CameraMode = 'none';
  private pinchDist = 0;
  private pinchMid = { x: 0, y: 0 };

  // Release-velocity estimation for orbit inertia.
  private samples: { t: number; dTheta: number; dPhi: number }[] = [];

  /** Fired when empty space is tapped without dragging. */
  onEmptyTap: ((ndc: { x: number; y: number }) => void) | null = null;
  /** Fired whenever the user starts any interaction (used to stop showcase etc.). */
  onUserActivity: (() => void) | null = null;
  /** One-finger (or one-button) drags never turn or move the view; pinch still zooms. */
  viewLocked = false;
  /** Fired when a drag on empty space was ignored because the view is locked. */
  onLockedDrag: (() => void) | null = null;
  /** While this returns true the lock is ignored (the tutorial asks the child to turn the view). */
  lockPaused: (() => boolean) | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly cam: CameraController,
  ) {
    el.addEventListener('pointerdown', this.onDown);
    // Moves/ups are tracked on window so gestures that start on UI (the tray) work too.
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onCancel);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS Safari: block page pinch-zoom gestures.
    for (const t of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
    }
    window.addEventListener('keydown', this.onKey);
  }

  private capture(id: number): void {
    try {
      this.el.setPointerCapture(id);
    } catch {
      /* pointer already gone (e.g. synthetic or cancelled) */
    }
  }

  addClaimant(c: PointerClaimant): void {
    this.claimants.push(c);
  }

  /** Hand a gesture that started elsewhere (e.g. the tray) to a claimant. */
  beginExternal(c: PointerClaimant, pointerId: number): boolean {
    if (this.owner || this.pointers.size > 0) return false;
    this.owner = c;
    this.ownerPointerId = pointerId;
    return true;
  }

  /** True while a tile (or other claimant) owns the active gesture. */
  get claimed(): boolean {
    return this.owner !== null;
  }

  private ndc(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * 2 - 1,
      y: -((e.clientY - r.top) / r.height) * 2 + 1,
    };
  }

  private onDown = (e: PointerEvent): void => {
    this.onUserActivity?.();
    // A tile already owns the active gesture: ignore extra fingers for now.
    if (this.owner) return;

    // Only a fresh gesture (no camera pointers down) may be claimed by a tile.
    if (this.pointers.size === 0 && e.button === 0) {
      const ndc = this.ndc(e);
      for (const c of this.claimants) {
        if (c.tryBegin(e, ndc)) {
          this.owner = c;
          this.ownerPointerId = e.pointerId;
          this.capture(e.pointerId);
          return;
        }
      }
    }

    // Camera gesture.
    this.capture(e.pointerId);
    const pan = e.button === 1 || e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey;
    this.pointers.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, button: e.button, pan });

    if (this.pointers.size === 1) {
      this.mode = 'pending';
      this.cam.beginInteraction();
      this.samples = [];
    } else if (this.pointers.size === 2) {
      this.startPinch();
    }
  };

  private startPinch(): void {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return;
    this.mode = 'pinch';
    this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    this.pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this.samples = [];
  }

  private onMove = (e: PointerEvent): void => {
    if (this.owner) {
      if (e.pointerId === this.ownerPointerId) this.owner.move(e, this.ndc(e));
      return;
    }
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;

    if (this.mode === 'pending') {
      const moved = Math.hypot(p.x - p.startX, p.y - p.startY);
      if (moved < CAMERA.dragThresholdPx) return;
      if (this.viewLocked && !this.lockPaused?.()) {
        this.mode = 'locked';
        this.onLockedDrag?.();
        return;
      }
      this.mode = p.pan ? 'pan' : 'orbit';
    }

    if (this.mode === 'orbit') {
      const d = this.cam.orbitByPixels(dx, dy);
      const t = performance.now();
      this.samples.push({ t, ...d });
      while (this.samples.length > 0 && t - (this.samples[0]?.t ?? t) > 100) this.samples.shift();
    } else if (this.mode === 'pan') {
      this.cam.panByPixels(dx, dy);
    } else if (this.mode === 'pinch') {
      const [a, b] = [...this.pointers.values()];
      if (!a || !b) return;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (this.pinchDist > 0 && dist > 0) this.cam.zoom(this.pinchDist / dist, this.ndc({ clientX: mid.x, clientY: mid.y }));
      this.cam.panByPixels(mid.x - this.pinchMid.x, mid.y - this.pinchMid.y);
      this.pinchDist = dist;
      this.pinchMid = mid;
    }
  };

  private finishPointer(e: PointerEvent, cancelled: boolean): void {
    if (this.owner) {
      if (e.pointerId === this.ownerPointerId) {
        const o = this.owner;
        this.owner = null;
        this.ownerPointerId = -1;
        o.end(e, cancelled);
      }
      return;
    }
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);

    if (this.pointers.size === 0) {
      if (this.mode === 'pending' && !cancelled) this.onEmptyTap?.(this.ndc(e));
      let vT = 0;
      let vP = 0;
      if (this.mode === 'orbit' && this.samples.length > 1) {
        const first = this.samples[0];
        const last = this.samples[this.samples.length - 1];
        const span = first && last ? (last.t - first.t) / 1000 : 0;
        // Only fling if the finger was still moving at release.
        if (span > 0.01 && last && performance.now() - last.t < 60) {
          for (const s of this.samples) {
            vT += s.dTheta;
            vP += s.dPhi;
          }
          vT /= span;
          vP /= span;
        }
      }
      this.mode = 'none';
      this.cam.endInteraction(vT, vP);
    } else if (this.pointers.size === 1) {
      // Pinch -> one finger left: continue as orbit without a jump.
      const rest = [...this.pointers.values()][0];
      if (rest) {
        rest.startX = rest.x;
        rest.startY = rest.y;
      }
      this.mode = 'pending';
      this.samples = [];
    } else if (this.pointers.size >= 2) {
      this.startPinch();
    }
  }

  private onUp = (e: PointerEvent): void => this.finishPointer(e, false);
  private onCancel = (e: PointerEvent): void => this.finishPointer(e, true);

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.onUserActivity?.();
    // Normalise line/page deltas to pixels.
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dy = Math.max(-200, Math.min(200, e.deltaY * scale));
    // Trackpad pinch on desktop arrives as ctrl+wheel with small deltas.
    const speed = e.ctrlKey ? CAMERA.wheelZoomSpeed * 8 : CAMERA.wheelZoomSpeed;
    this.cam.zoom(Math.exp(dy * speed), this.ndc(e));
  };

  private onKey = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const step = 40;
    switch (e.key) {
      case 'ArrowLeft':
        this.cam.orbitByPixels(-step, 0);
        break;
      case 'ArrowRight':
        this.cam.orbitByPixels(step, 0);
        break;
      case 'ArrowUp':
        this.cam.orbitByPixels(0, -step);
        break;
      case 'ArrowDown':
        this.cam.orbitByPixels(0, step);
        break;
      case '+':
      case '=':
        this.cam.zoom(0.85);
        break;
      case '-':
      case '_':
        this.cam.zoom(1 / 0.85);
        break;
      default:
        return;
    }
    this.onUserActivity?.();
    e.preventDefault();
  };
}
