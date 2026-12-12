import * as THREE from 'three';
import { TILE_THICKNESS } from '../tiles/shapes';
import { figureGeometry } from '../toys/figures';
import { sunTwin } from '../toys/shadow';
import { RIVER } from './bridges';
import { withHops, type Crossing } from './crossing';
import type { V3 } from './models';

/** Half the length of the river and the path; they fade out at both ends. */
const REACH = 6;
/** Walking speed (units/s). */
const SPEED = 1.7;
const BOAT_FAR = -2.8;
const BOAT_NEAR = 3.4;

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** A flat strip along z that fades out at its ends. */
function strip(width: number, color: string, opacity: number, x: number, y: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const g = new THREE.PlaneGeometry(width, REACH * 2, 1, 24).rotateX(-Math.PI / 2);
  const p = g.getAttribute('position');
  const c = new THREE.Color(color);
  const a = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) a.set([c.r, c.g, c.b, smooth(Math.min(1, (1 - Math.abs(p.getZ(i)) / REACH) * 2.5))], i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(a, 4));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false }));
  m.position.set(x, y, 0);
  return m;
}

/** A little sailing boat, bow towards +z. */
function makeBoat(): THREE.Group {
  const g = new THREE.Group();
  const part = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number): THREE.Mesh => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.castShadow = true;
    m.add(sunTwin(geo));
    g.add(m);
    return m;
  };
  part(new THREE.SphereGeometry(0.22, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.9, 0.75, 1.7), '#e8483f', 0, 0.17, 0);
  part(new THREE.CircleGeometry(0.22, 24).rotateX(-Math.PI / 2).scale(0.9, 1, 1.7), '#f6d9a8', 0, 0.171, 0);
  part(new THREE.CylinderGeometry(0.014, 0.014, 0.48, 8), '#8a5a34', 0, 0.4, 0.03);
  const sail = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.28, 0), new THREE.Vector2(0, 0.38)]);
  part(new THREE.ShapeGeometry(sail).rotateY(Math.PI / 2), '#ffffff', 0, 0.24, 0.005);
  return g;
}

/**
 * What makes a bridge a bridge: the river (or the path under an arch), somebody
 * waiting to get across, and a boat. Once the bridge is done they set off.
 */
export class CrossingScene {
  readonly group = new THREE.Group();
  private readonly walker: THREE.Mesh;
  private readonly walkerMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  private readonly boat: THREE.Group | null;
  private readonly waves: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private time = 0;
  private path: V3[] | null = null;
  private walked = 0;
  private boatGoes = false;
  private onArrive: (() => void) | null = null;

  constructor(
    private readonly crossing: Crossing,
    /** How far from the middle the walker starts and ends. */
    readonly reach: number,
  ) {
    if (crossing.way === 'over') {
      this.group.add(strip(RIVER * 2 + 0.5, '#b5dd93', 0.9, 0, 0.0015), strip(RIVER * 2, '#b4e1fa', 0.95, 0, 0.0025));
      for (let i = 0; i < 10; i++) {
        const w = new THREE.Mesh(
          new THREE.RingGeometry(0.13, 0.16, 12, 1, Math.PI * 0.2, Math.PI * 0.6).rotateX(-Math.PI / 2).scale(1.5, 1, 0.8),
          new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false }),
        );
        // Scattered evenly, the same every time.
        w.position.set(((i * 0.618) % 1) * 1.5 - 0.75, 0.0035, 0);
        this.waves.push(w);
        this.group.add(w);
      }
    } else this.group.add(strip(0.8, '#ecd9ae', 1, 0, 0.0015));
    this.walker = new THREE.Mesh(figureGeometry(crossing.who), this.walkerMat);
    this.walker.castShadow = true;
    this.walker.add(sunTwin(this.walker.geometry));
    const s = this.start;
    this.walker.position.set(...s);
    this.group.add(this.walker);
    this.boat = crossing.boat ? makeBoat() : null;
    if (this.boat) {
      this.boat.position.z = BOAT_FAR;
      this.group.add(this.boat);
    }
    this.group.traverse((o) => {
      o.raycast = () => {};
    });
    this.update(0);
  }

  /** Where the walker waits. */
  private get start(): V3 {
    return this.crossing.way === 'over' ? [-this.reach, 0, 0] : [0, 0, -this.reach];
  }

  /** Off they go. `path` = footsteps over the bridge; under an arch it is a straight line. */
  go(path: V3[] | null, boat: boolean, onArrive: () => void): void {
    const way = path ?? Array.from({ length: 41 }, (_, i): V3 => [0, 0, -this.reach + (i / 40) * 2 * this.reach]);
    // Tiles are measured through their middle: feet go on top.
    this.path = withHops(way).map(([x, y, z]) => [x, y > 0.01 ? y + TILE_THICKNESS / 2 : 0, z]);
    this.walked = 0;
    this.boatGoes = boat;
    this.onArrive = onArrive;
  }

  update(dt: number): void {
    this.time += dt;
    const t = this.time;
    this.waves.forEach((w, i) => {
      const z = ((((i / this.waves.length) * 2 * REACH + t * 0.45) % (2 * REACH)) + 2 * REACH) % (2 * REACH) - REACH;
      w.position.z = z;
      w.material.opacity = 0.8 * smooth(Math.min(1, (1 - Math.abs(z) / REACH) * 2.5));
    });
    const p = this.path;
    const w = this.walker;
    let k = 0;
    if (!p) {
      // Waiting: a hop now and then, looking at the other side.
      const beat = t % 2.4;
      w.position.y = beat < 0.4 ? Math.sin((beat / 0.4) * Math.PI) * 0.16 : 0;
      w.rotation.y = this.crossing.way === 'over' ? Math.PI / 2 - 0.5 : 0;
    } else {
      const first = p[0] as V3;
      const last = p[p.length - 1] as V3;
      const length = Math.hypot(last[0] - first[0], last[2] - first[2]);
      this.walked = Math.min(length, this.walked + dt * SPEED);
      k = this.walked / length;
      const at = k * (p.length - 1);
      const a = p[Math.floor(at)] as V3;
      const b = p[Math.min(p.length - 1, Math.floor(at) + 1)] as V3;
      const f = at - Math.floor(at);
      w.position.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f + Math.abs(Math.sin(t * 11)) * 0.05, a[2] + (b[2] - a[2]) * f);
      w.rotation.set(0, this.crossing.way === 'over' ? Math.PI / 2 : 0, k < 1 ? Math.sin(t * 11) * 0.07 : 0);
      if (k >= 1) {
        // There: turn round and jump for joy.
        w.position.y = last[1] + Math.abs(Math.sin(t * 7)) * 0.2;
        w.rotation.y = 0.5;
        const done = this.onArrive;
        this.onArrive = null;
        done?.();
      }
    }
    if (this.boat) {
      const s = this.boatGoes ? smooth(k) : 0;
      this.boat.position.z = BOAT_FAR + (BOAT_NEAR - BOAT_FAR) * s;
      this.boat.position.y = Math.sin(t * 1.8) * 0.012;
      this.boat.rotation.z = Math.sin(t * 1.5) * 0.05;
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o === this.walker || o.parent === this.walker) return;
      (o.geometry as THREE.BufferGeometry).dispose();
      // Shadow twins share their material.
      if (!(o.parent instanceof THREE.Mesh)) (o.material as THREE.Material).dispose();
    });
    this.walkerMat.dispose();
    this.group.removeFromParent();
  }
}
