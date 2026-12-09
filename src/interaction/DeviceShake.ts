import { DEVICE_SHAKE } from '../config';

type PermissionFn = () => Promise<'granted' | 'denied' | 'default'>;

/** iOS asks before giving motion data; elsewhere it just flows. */
function permissionRequest(): PermissionFn | null {
  const D = (globalThis as { DeviceMotionEvent?: { requestPermission?: PermissionFn } }).DeviceMotionEvent;
  return typeof D?.requestPermission === 'function' ? D.requestPermission.bind(D) : null;
}

export const deviceShakeSupported = (): boolean => typeof window !== 'undefined' && 'DeviceMotionEvent' in window;

/**
 * Pure shake detector: a few hard jolts close together = one shake. Kept
 * apart from the DOM so it can be tested.
 */
export class ShakeDetector {
  private jolts: number[] = [];
  private lastJolt = -Infinity;
  private quietUntil = -Infinity;
  private readonly gravity = { x: 0, y: 0, z: 0, ready: false };

  /**
   * Feed one sample. `linear` = acceleration without gravity (m/s²) if the
   * device gives it, else `withGravity` is filtered. Returns true on a shake.
   */
  feed(now: number, linear: { x: number; y: number; z: number } | null, withGravity: { x: number; y: number; z: number } | null): boolean {
    let a = linear;
    if (!a && withGravity) {
      const g = this.gravity;
      const k = DEVICE_SHAKE.gravityAlpha;
      if (!g.ready) Object.assign(g, withGravity, { ready: true });
      g.x = k * g.x + (1 - k) * withGravity.x;
      g.y = k * g.y + (1 - k) * withGravity.y;
      g.z = k * g.z + (1 - k) * withGravity.z;
      a = { x: withGravity.x - g.x, y: withGravity.y - g.y, z: withGravity.z - g.z };
    }
    if (!a || now < this.quietUntil) return false;
    const m = Math.hypot(a.x, a.y, a.z);
    if (m < DEVICE_SHAKE.threshold || now - this.lastJolt < DEVICE_SHAKE.minGapMs) return false;
    this.lastJolt = now;
    this.jolts = this.jolts.filter((t) => now - t < DEVICE_SHAKE.windowMs);
    this.jolts.push(now);
    if (this.jolts.length < DEVICE_SHAKE.jolts) return false;
    this.jolts = [];
    this.quietUntil = now + DEVICE_SHAKE.cooldownMs;
    return true;
  }
}

/**
 * Shaking the phone/tablet starts a quake. Off unless a grown-up turns it
 * on; never fires while a tile is held (`blocked`).
 */
export class DeviceShake {
  private readonly detector = new ShakeDetector();
  private listening = false;
  private readonly onMotion = (e: DeviceMotionEvent): void => {
    if (this.blocked()) return;
    const l = e.acceleration;
    const g = e.accelerationIncludingGravity;
    const lin = l && l.x !== null && l.y !== null && l.z !== null ? { x: l.x, y: l.y, z: l.z } : null;
    const wg = g && g.x !== null && g.y !== null && g.z !== null ? { x: g.x, y: g.y, z: g.z } : null;
    if (this.detector.feed(performance.now(), lin, wg)) this.onShake();
  };

  constructor(
    private readonly onShake: () => void,
    private readonly blocked: () => boolean,
  ) {}

  /**
   * Turn listening on/off. Turning on must happen inside a tap (iOS asks for
   * permission then). Resolves to whether it is now listening.
   */
  async enable(on: boolean): Promise<boolean> {
    if (!on || !deviceShakeSupported()) {
      if (this.listening) window.removeEventListener('devicemotion', this.onMotion);
      this.listening = false;
      return false;
    }
    if (this.listening) return true;
    const ask = permissionRequest();
    if (ask) {
      try {
        if ((await ask()) !== 'granted') return false;
      } catch {
        return false;
      }
    }
    window.addEventListener('devicemotion', this.onMotion);
    this.listening = true;
    return true;
  }
}
