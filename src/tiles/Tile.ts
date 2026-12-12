import * as THREE from 'three';
import { LIGHTING } from '../config';
import { sunTwin } from '../toys/shadow';
import { SHAPES, TILE_THICKNESS, WHEEL, WHEEL_SPOTS, type ShapeId } from './shapes';
import type { ColorId } from './palette';
import type { TileMaterialLibrary } from './materials';

const tmpV = new THREE.Vector3();
const FOLLOW_RATE = 16;

/** One tile: a group with tint, gloss, rivet and (hidden) selection outline meshes. */
export class Tile {
  readonly object = new THREE.Group();
  /** Current pose (written by physics each step). */
  readonly targetPos = new THREE.Vector3();
  readonly targetQuat = new THREE.Quaternion();
  /** Pose at the previous physics step, for render interpolation. */
  readonly prevPos = new THREE.Vector3();
  readonly prevQuat = new THREE.Quaternion();
  targetScale = 1;
  removing = false;
  private scaleVel = 0;

  /** A happy little squash-and-bounce (e.g. when it snaps on). */
  bump(amount = 1.6): void {
    this.scaleVel += amount;
  }
  private readonly outline: THREE.Mesh;
  private selectedTime = -1;
  private readonly wheels: THREE.Mesh[] = [];
  private readonly rolledFrom = new THREE.Vector3(NaN, 0, 0);

  constructor(
    readonly id: number,
    readonly shape: ShapeId,
    readonly color: ColorId,
    lib: TileMaterialLibrary,
  ) {
    const parts = lib.get(shape, color);
    const tint = new THREE.Mesh(parts.geometries.body, parts.tint);
    tint.renderOrder = 1;
    // Also seen by the coloured-shadow camera.
    tint.layers.enable(LIGHTING.tintLayer);
    const gloss = new THREE.Mesh(parts.geometries.body, parts.gloss);
    gloss.renderOrder = 2;
    gloss.castShadow = true;
    gloss.receiveShadow = true;
    const rivets = new THREE.Mesh(parts.geometries.rivets, lib.rivet);
    rivets.castShadow = false;
    rivets.receiveShadow = true;
    this.outline = new THREE.Mesh(parts.geometries.outline, lib.outline);
    this.outline.renderOrder = 3;
    this.outline.visible = false;
    this.outline.raycast = () => {}; // never pickable
    this.object.add(tint, gloss, rivets, this.outline);
    // Colour symbols, one on each face (hidden unless switched on).
    const symMat = lib.symbol(color);
    for (const side of [1, -1]) {
      const sym = new THREE.Mesh(lib.symbolGeometry, symMat);
      sym.position.z = side * (TILE_THICKNESS / 2 + 0.004);
      if (side < 0) sym.rotation.y = Math.PI;
      sym.renderOrder = 4;
      sym.raycast = () => {};
      this.object.add(sym);
    }
    if (shape === 'wheels') {
      for (const w of WHEEL_SPOTS) {
        const m = new THREE.Mesh(lib.wheelGeometry, lib.wheelMaterial);
        m.position.set(w.x, w.y, WHEEL.axleZ);
        m.castShadow = true;
        m.receiveShadow = true;
        m.add(sunTwin(lib.wheelGeometry));
        this.wheels.push(m);
        this.object.add(m);
      }
    }
    this.object.userData.tileId = id;
    this.object.scale.setScalar(0.6);
  }

  /** Jump instantly (no easing). */
  place(pos: THREE.Vector3, quat: THREE.Quaternion): void {
    this.targetPos.copy(pos);
    this.targetQuat.copy(quat);
    this.prevPos.copy(pos);
    this.prevQuat.copy(quat);
    this.object.position.copy(pos);
    this.object.quaternion.copy(quat);
  }

  /** Physics wrote a new pose: remember the old one for interpolation. */
  setPhysicsPose(x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number): void {
    this.prevPos.copy(this.targetPos);
    this.prevQuat.copy(this.targetQuat);
    this.targetPos.set(x, y, z);
    this.targetQuat.set(qx, qy, qz, qw);
  }

  setSelected(on: boolean): void {
    this.outline.visible = on;
    this.selectedTime = on ? 0 : -1;
  }

  get selected(): boolean {
    return this.outline.visible;
  }

  /** Returns false once a removal animation has finished. */
  update(dt: number, alpha: number): boolean {
    if (this.removing) {
      // Body is gone; shrink in place.
      const k = 1 - Math.exp(-FOLLOW_RATE * dt);
      this.object.position.lerp(this.targetPos, k);
    } else {
      // Interpolate between the last two physics steps for smooth motion.
      this.object.position.lerpVectors(this.prevPos, this.targetPos, alpha);
      this.object.quaternion.slerpQuaternions(this.prevQuat, this.targetQuat, alpha);
    }
    if (this.wheels.length) this.roll();
    let s = this.object.scale.x;
    if (this.removing) {
      s += (0 - s) * (1 - Math.exp(-14 * dt));
    } else {
      // Springy scale: new tiles pop in with a little bounce, snaps make them "boing".
      const h = Math.min(dt, 1 / 30);
      this.scaleVel += ((this.targetScale - s) * 260 - this.scaleVel * 18) * h;
      s += this.scaleVel * h;
    }
    this.object.scale.setScalar(s);
    if (this.selectedTime >= 0) {
      this.selectedTime += dt;
      const m = this.outline.material as THREE.MeshBasicMaterial;
      m.opacity = 0.6 + 0.3 * Math.sin(this.selectedTime * 5);
    }
    return !(this.removing && s < 0.05);
  }

  /** Wheels turn by however far the tile moved along its length. */
  private roll(): void {
    const p = this.object.position;
    if (!Number.isNaN(this.rolledFrom.x)) {
      const along = tmpV.set(0, 1, 0).applyQuaternion(this.object.quaternion).dot(this.rolledFrom.negate().add(p));
      // A jump (undo, snapping into place) is not rolling.
      if (Math.abs(along) < 0.5) for (const w of this.wheels) w.rotation.x -= along / WHEEL.radius;
    }
    this.rolledFrom.copy(p);
  }

  /** World AABB of the tile if it were at the given pose. */
  boundsAt(pos: THREE.Vector3, quat: THREE.Quaternion, out: THREE.Box3): THREE.Box3 {
    out.makeEmpty();
    const half = TILE_THICKNESS / 2;
    for (const p of SHAPES[this.shape].polygon) {
      for (const z of [-half, half]) {
        tmpV.set(p.x, p.y, z).applyQuaternion(quat).add(pos);
        out.expandByPoint(tmpV);
      }
    }
    if (this.shape === 'wheels') {
      for (const w of WHEEL_SPOTS) {
        tmpV.set(w.x, w.y, WHEEL.axleZ).applyQuaternion(quat).add(pos);
        tmpV.y -= WHEEL.radius;
        out.expandByPoint(tmpV);
        tmpV.y += 2 * WHEEL.radius;
        out.expandByPoint(tmpV);
      }
    }
    return out;
  }

  /** Tile face normal in world space for the target orientation. */
  normalAt(quat: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0, 1).applyQuaternion(quat);
  }
}
