/** Rolling fps meter (exponential moving average of frame time). */
export class FpsMeter {
  fps = 60;
  private avgDt = 1 / 60;

  update(dt: number): void {
    if (dt <= 0) return;
    this.avgDt += (dt - this.avgDt) * 0.05;
    this.fps = 1 / this.avgDt;
  }
}
