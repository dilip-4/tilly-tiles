import * as THREE from 'three';
import type { TileMaterialLibrary } from '../tiles/materials';
import type { ShapeId } from '../tiles/shapes';
import type { SegmentMatch } from '../snap/Snapper';

const Y = new THREE.Vector3(0, 1, 0);

/**
 * Faint preview of where the held tile will snap, plus glowing bars on the
 * edges that will join.
 */
export class SnapGhost {
  private readonly group = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly halo: THREE.Mesh;
  private readonly bars: THREE.Mesh[] = [];
  private readonly barGeo = new THREE.CylinderGeometry(0.028, 0.028, 1, 10, 1);
  private readonly bodyMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false });
  private readonly haloMat = new THREE.MeshBasicMaterial({ color: '#fff6b0', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  private readonly barMat = new THREE.MeshBasicMaterial({ color: '#fff3a0', transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  private shape: ShapeId | null = null;
  private t = 0;

  constructor(
    scene: THREE.Scene,
    private readonly lib: TileMaterialLibrary,
  ) {
    this.body = new THREE.Mesh(undefined, this.bodyMat);
    this.halo = new THREE.Mesh(undefined, this.haloMat);
    this.body.renderOrder = 5;
    this.halo.renderOrder = 5;
    this.group.add(this.body, this.halo);
    this.group.visible = false;
    scene.add(this.group);
  }

  show(shape: ShapeId, pos: THREE.Vector3, quat: THREE.Quaternion, matches: SegmentMatch[], bodyOpacity: number): void {
    if (this.shape !== shape) {
      const g = this.lib.geometry(shape);
      this.body.geometry = g.body;
      this.halo.geometry = g.outline;
      this.shape = shape;
    }
    this.body.position.copy(pos);
    this.body.quaternion.copy(quat);
    this.halo.position.copy(pos);
    this.halo.quaternion.copy(quat);
    this.bodyMat.opacity = 0.22 * bodyOpacity;
    this.haloMat.opacity = 0.55 * bodyOpacity;

    while (this.bars.length < matches.length) {
      const m = new THREE.Mesh(this.barGeo, this.barMat);
      m.renderOrder = 6;
      this.bars.push(m);
      this.group.add(m);
    }
    this.bars.forEach((bar, i) => {
      const m = matches[i];
      bar.visible = !!m;
      if (!m) return;
      const dir = m.b.clone().sub(m.a);
      const len = dir.length();
      bar.position.copy(m.a).addScaledVector(dir, 0.5);
      bar.quaternion.setFromUnitVectors(Y, dir.normalize());
      bar.scale.set(1, len * 0.92, 1);
    });
    this.group.visible = true;
  }

  hide(): void {
    this.group.visible = false;
  }

  get visible(): boolean {
    return this.group.visible;
  }

  update(dt: number): void {
    if (!this.group.visible) return;
    this.t += dt;
    this.barMat.opacity = 0.65 + 0.35 * Math.sin(this.t * 9);
  }
}
