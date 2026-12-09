import * as THREE from 'three';
import { LIGHTING } from '../config';
import type { Stage } from '../core/stage';
import type { PointerClaimant } from './InputRouter';

/**
 * A little sun floating over the table. Drag it and the real light moves with
 * it, so shadows, coloured light patches and reflections all follow.
 */
export class SunHandle implements PointerClaimant {
  readonly group = new THREE.Group();
  private readonly core: THREE.Mesh;
  private readonly halo: THREE.Sprite;
  private readonly hit: THREE.Mesh;
  private readonly ray = new THREE.Raycaster();
  private readonly dome = new THREE.Sphere(new THREE.Vector3(), LIGHTING.sunDomeRadius);
  private readonly tmp = new THREE.Vector3();
  private dragging = false;
  private shown = false;
  private time = 0;

  onDragState: ((dragging: boolean) => void) | null = null;

  /**
   * @param focus where the player is looking and how far away the camera is;
   *              the sun floats on a dome around that point so it stays in view.
   */
  constructor(
    private readonly stage: Stage,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly focus: () => { center: THREE.Vector3; distance: number },
  ) {
    const coreMat = new THREE.MeshBasicMaterial({ color: '#ffd23f', toneMapped: false, fog: false });
    this.core = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), coreMat);
    const haloTex = this.makeHaloTexture();
    this.halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: haloTex, color: '#ffe18a', transparent: true, depthWrite: false, toneMapped: false, fog: false }),
    );
    this.halo.scale.setScalar(0.95);
    // Generous invisible hit target for small fingers.
    this.hit = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    this.group.add(this.halo, this.core, this.hit);
    this.group.renderOrder = 10;
    this.group.visible = false;
    this.group.name = 'sunHandle';
    stage.scene.add(this.group);
  }

  private makeHaloTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    if (g) {
      const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,240,180,0.9)');
      grad.addColorStop(0.35, 'rgba(255,220,120,0.35)');
      grad.addColorStop(1, 'rgba(255,210,100,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      // Rays.
      g.strokeStyle = 'rgba(255,214,90,0.8)';
      g.lineWidth = 5;
      g.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.beginPath();
        g.moveTo(64 + Math.cos(a) * 30, 64 + Math.sin(a) * 30);
        g.lineTo(64 + Math.cos(a) * 44, 64 + Math.sin(a) * 44);
        g.stroke();
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  get visible(): boolean {
    return this.shown && this.stage.mode.movableSun;
  }

  setShown(on: boolean): void {
    this.shown = on;
    if (on) this.ensureVisible();
  }

  private updateDome(): void {
    const f = this.focus();
    this.dome.center.copy(f.center);
    this.dome.radius = Math.max(2.5, Math.min(LIGHTING.sunDomeRadius, f.distance * 0.45));
  }

  /** If the sun is behind the camera or off-screen, swing it round to where it can be seen. */
  private ensureVisible(): void {
    this.updateDome();
    const p = this.tmp.copy(this.stage.sunDirection).multiplyScalar(this.dome.radius).add(this.dome.center);
    p.project(this.camera);
    if (p.z < 1 && Math.abs(p.x) < 0.8 && Math.abs(p.y) < 0.8) return;
    const viewAz = Math.atan2(this.dome.center.z - this.camera.position.z, this.dome.center.x - this.camera.position.x);
    this.stage.setSunAngles(viewAz + 0.7, 0.55);
  }

  get isShown(): boolean {
    return this.shown;
  }

  update(dt: number): void {
    this.group.visible = this.visible;
    if (!this.group.visible) return;
    this.time += dt;
    this.updateDome();
    this.group.position.copy(this.stage.sunDirection).multiplyScalar(this.dome.radius).add(this.dome.center);
    const pulse = this.dragging ? 1.25 : 1 + Math.sin(this.time * 2.5) * 0.06;
    this.group.scale.setScalar(pulse);
    this.halo.material.rotation += dt * 0.3;
  }

  tryBegin(_e: PointerEvent, ndc: { x: number; y: number }): boolean {
    if (!this.visible) return false;
    this.ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    if (this.ray.intersectObject(this.hit, false).length === 0) return false;
    this.dragging = true;
    this.onDragState?.(true);
    return true;
  }

  move(_e: PointerEvent, ndc: { x: number; y: number }): void {
    if (!this.dragging) return;
    this.ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    const r = this.ray.ray;
    let p = r.intersectSphere(this.dome, this.tmp);
    if (!p) {
      // Pointer beside the dome: use the closest point on the ray instead.
      r.closestPointToPoint(this.dome.center, this.tmp);
      p = this.tmp;
    }
    const dir = p.sub(this.dome.center);
    if (dir.lengthSq() < 1e-6) return;
    if (dir.y < 0.05) dir.y = 0.05;
    this.stage.setSunDirection(dir);
  }

  end(): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.onDragState?.(false);
  }
}
