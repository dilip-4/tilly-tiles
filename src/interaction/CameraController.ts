import * as THREE from 'three';
import { CAMERA, WORLD } from '../config';

export type ViewName = 'reset' | 'top' | 'front';

const TAU = Math.PI * 2;
const wrapAngle = (a: number): number => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Damped orbit camera around a target point. It knows nothing about pointer
 * events; the input router feeds it high-level gestures (orbit/pan/zoom).
 *
 * theta = azimuth around +Y, phi = polar angle from +Y (0 = top-down).
 */
export class CameraController {
  readonly target = new THREE.Vector3(0, CAMERA.defaultTargetY, 0);
  private theta: number = CAMERA.defaultTheta;
  private phi: number = CAMERA.defaultPhi;
  private radius: number = CAMERA.defaultRadius;

  private readonly goalTarget = this.target.clone();
  private goalTheta: number = this.theta;
  private goalPhi: number = this.phi;
  private goalRadius: number = this.radius;

  private velTheta = 0;
  private velPhi = 0;
  private interacting = false;

  autoRotate = false;

  private readonly tmpV = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly viewport: () => { width: number; height: number },
  ) {
    this.applyToCamera();
  }

  /** Called when a camera gesture starts: kill inertia. */
  beginInteraction(): void {
    this.interacting = true;
    this.velTheta = 0;
    this.velPhi = 0;
  }

  /** Called when the gesture ends; optional release velocity (rad/s). */
  endInteraction(velTheta = 0, velPhi = 0): void {
    this.interacting = false;
    const max = 3;
    this.velTheta = clamp(velTheta, -max, max);
    this.velPhi = clamp(velPhi, -max, max);
  }

  /** Convert a pixel drag into orbit angles. Returns the angle delta applied. */
  orbitByPixels(dx: number, dy: number): { dTheta: number; dPhi: number } {
    const h = Math.max(1, this.viewport().height);
    const dTheta = (-dx / h) * CAMERA.orbitSpeed;
    const dPhi = (-dy / h) * CAMERA.orbitSpeed;
    this.goalTheta += dTheta;
    this.goalPhi = clamp(this.goalPhi + dPhi, CAMERA.minPhi, CAMERA.maxPhi);
    return { dTheta, dPhi };
  }

  /** Turn the table smoothly by an angle (radians); positive turns it to the left. */
  turnBy(dTheta: number): void {
    this.velTheta = this.velPhi = 0;
    this.goalTheta += dTheta;
  }

  /** Pan so content under the finger follows it (screen-plane pan). */
  panByPixels(dx: number, dy: number): void {
    const h = Math.max(1, this.viewport().height);
    const worldPerPx = (2 * this.radius * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / h;
    this.camera.updateMatrixWorld();
    this.tmpRight.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.tmpUp.setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.goalTarget.addScaledVector(this.tmpRight, -dx * worldPerPx);
    this.goalTarget.addScaledVector(this.tmpUp, dy * worldPerPx);
    this.clampTarget(this.goalTarget);
  }

  /**
   * Zoom by a factor (<1 zooms in). If a screen point (NDC) is given, the zoom
   * moves toward what is under it, which feels natural for pinch and wheel.
   */
  zoom(factor: number, ndc?: { x: number; y: number }): void {
    const newR = clamp(this.goalRadius * factor, CAMERA.minRadius, CAMERA.maxRadius);
    const actual = newR / this.goalRadius;
    if (ndc && actual < 1) {
      this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
      this.plane.set(new THREE.Vector3(0, 1, 0), -this.goalTarget.y);
      const hit = this.raycaster.ray.intersectPlane(this.plane, this.tmpV);
      if (hit && hit.distanceTo(this.goalTarget) < this.goalRadius * 2) {
        this.goalTarget.lerp(hit, 1 - actual);
        this.clampTarget(this.goalTarget);
      }
    }
    this.goalRadius = newR;
  }

  setView(view: ViewName, focus?: THREE.Vector3): void {
    this.velTheta = this.velPhi = 0;
    const f = focus ?? new THREE.Vector3(this.goalTarget.x, CAMERA.defaultTargetY, this.goalTarget.z);
    switch (view) {
      case 'reset':
        this.goalTarget.set(0, CAMERA.defaultTargetY, 0);
        if (focus) this.goalTarget.copy(focus);
        this.setGoalAngles(CAMERA.defaultTheta, CAMERA.defaultPhi);
        this.goalRadius = CAMERA.defaultRadius;
        break;
      case 'top':
        this.goalTarget.copy(f);
        this.setGoalAngles(0, CAMERA.minPhi);
        this.goalRadius = Math.max(this.goalRadius, 12);
        break;
      case 'front':
        this.goalTarget.copy(f);
        this.setGoalAngles(0, Math.PI * 0.44);
        break;
    }
    this.clampTarget(this.goalTarget);
  }

  /** Animate to a framing: angles, distance and what to look at. */
  /** Glide sideways just enough that `p` is no further than `leash` from the middle of the view. */
  follow(p: THREE.Vector3, leash: number): void {
    const dx = p.x - this.goalTarget.x;
    const dz = p.z - this.goalTarget.z;
    const d = Math.hypot(dx, dz);
    if (d <= leash) return;
    this.goalTarget.x += dx * (1 - leash / d);
    this.goalTarget.z += dz * (1 - leash / d);
    this.clampTarget(this.goalTarget);
  }

  look(theta: number, phi: number, radius: number, target: THREE.Vector3): void {
    this.velTheta = this.velPhi = 0;
    this.goalTarget.copy(target);
    this.clampTarget(this.goalTarget);
    this.setGoalAngles(theta, phi);
    this.goalRadius = THREE.MathUtils.clamp(radius, CAMERA.minRadius, CAMERA.maxRadius);
  }

  /** Animate to absolute angles along the shortest path. */
  private setGoalAngles(theta: number, phi: number): void {
    this.goalTheta = this.theta + wrapAngle(theta - this.theta);
    this.goalPhi = clamp(phi, CAMERA.minPhi, CAMERA.maxPhi);
  }

  private clampTarget(t: THREE.Vector3): void {
    const b = WORLD.targetBounds;
    const len = Math.hypot(t.x, t.z);
    if (len > b) {
      t.x *= b / len;
      t.z *= b / len;
    }
    t.y = clamp(t.y, 0, 14);
  }

  update(dt: number): void {
    // Inertia after release.
    if (!this.interacting) {
      if (this.velTheta !== 0 || this.velPhi !== 0) {
        this.goalTheta += this.velTheta * dt;
        this.goalPhi = clamp(this.goalPhi + this.velPhi * dt, CAMERA.minPhi, CAMERA.maxPhi);
        const decay = Math.exp(-CAMERA.inertiaDecay * dt);
        this.velTheta *= decay;
        this.velPhi *= decay;
        if (Math.abs(this.velTheta) < 1e-3) this.velTheta = 0;
        if (Math.abs(this.velPhi) < 1e-3) this.velPhi = 0;
      }
      if (this.autoRotate) this.goalTheta += CAMERA.autoRotateSpeed * dt;
    }

    // Keep goal angles bounded to avoid float drift over long sessions.
    if (Math.abs(this.goalTheta) > 1000) {
      const shift = this.goalTheta - wrapAngle(this.goalTheta);
      this.goalTheta -= shift;
      this.theta -= shift;
    }

    const k = 1 - Math.exp(-CAMERA.damping * dt);
    this.theta += (this.goalTheta - this.theta) * k;
    this.phi += (this.goalPhi - this.phi) * k;
    this.radius += (this.goalRadius - this.radius) * k;
    this.target.lerp(this.goalTarget, k);

    this.applyToCamera();
  }

  private applyToCamera(): void {
    // Never below the floor: limit phi so camera height >= minCameraHeight.
    const minCos = (CAMERA.minCameraHeight - this.target.y) / this.radius;
    const maxPhiHere = Math.acos(clamp(minCos, -1, 1));
    const phi = clamp(this.phi, CAMERA.minPhi, Math.min(CAMERA.maxPhi, maxPhiHere));

    const sinPhi = Math.sin(phi);
    this.camera.position.set(
      this.target.x + this.radius * sinPhi * Math.sin(this.theta),
      this.target.y + this.radius * Math.cos(phi),
      this.target.z + this.radius * sinPhi * Math.cos(this.theta),
    );
    this.camera.lookAt(this.target);
  }

  /** For debug/UI. */
  get state(): { theta: number; phi: number; radius: number } {
    return { theta: this.theta, phi: this.phi, radius: this.radius };
  }
}
