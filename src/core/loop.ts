import { LOOP } from '../config';

export type FixedUpdate = (dt: number) => void;
export type FrameUpdate = (dt: number, alpha: number) => void;

/**
 * Fixed-timestep simulation decoupled from rendering. Pauses automatically
 * while the tab is hidden.
 */
export class Loop {
  private fixed: FixedUpdate[] = [];
  private frame: FrameUpdate[] = [];
  private acc = 0;
  private last = 0;
  private rafId = 0;
  private running = false;

  onFixed(fn: FixedUpdate): void {
    this.fixed.push(fn);
  }

  onFrame(fn: FrameUpdate): void {
    this.frame.push(fn);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.acc = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  bindVisibility(): void {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.stop();
      else this.start();
    });
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);
    const dt = Math.min((now - this.last) / 1000, LOOP.maxFrameDt);
    this.last = now;

    this.acc += dt;
    let steps = 0;
    const started = performance.now();
    while (this.acc >= LOOP.fixedDt && steps < LOOP.maxSubSteps) {
      for (const f of this.fixed) f(LOOP.fixedDt);
      this.acc -= LOOP.fixedDt;
      steps++;
      // Always one step per frame; more only while there is time for them.
      if (performance.now() - started > LOOP.physicsBudgetMs) break;
    }
    // Drop any backlog rather than spiral.
    if (steps === LOOP.maxSubSteps || this.acc >= LOOP.fixedDt) this.acc = Math.min(this.acc, LOOP.fixedDt * 0.99);
    const alpha = this.acc / LOOP.fixedDt;
    for (const f of this.frame) f(dt, alpha);
  };
}
