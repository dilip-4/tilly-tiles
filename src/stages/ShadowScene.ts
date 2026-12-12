import * as THREE from 'three';
import { FRAME_WIDTH, SHAPES, offsetPolygon, type Vec2 } from '../tiles/shapes';
import { COLOR_BY_ID } from '../tiles/palette';
import type { Tile } from '../tiles/Tile';
import { LAMP_Z, WALL, WALL_Z, cast, shadowOf, standFor, type Caster, type P2 } from './shadows';

/** Seconds a finished picture dances for. */
const DANCE = 4;

/** Light through plastic: whatever is behind gets multiplied by the tile's colour. */
function lightMaterial(color: THREE.Color): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
}

/** One tile's shadow on the wall: its window, and a darker frame. */
class Shadow {
  readonly group = new THREE.Group();
  private readonly geo = new THREE.BufferGeometry();
  private readonly at: THREE.BufferAttribute;
  private readonly local: Vec2[];
  private readonly mats: THREE.MeshBasicMaterial[];

  constructor(readonly tile: Tile) {
    const outer = SHAPES[tile.shape].polygon;
    this.local = [...outer, ...offsetPolygon(outer, -FRAME_WIDTH)];
    const n = outer.length;
    this.at = new THREE.BufferAttribute(new Float32Array(this.local.length * 3), 3);
    this.geo.setAttribute('position', this.at);
    const index: number[] = [];
    for (let i = 1; i < n - 1; i++) index.push(0, i, i + 1);
    const whole = index.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      index.push(i, j, n + j, i, n + j, n + i);
    }
    this.geo.setIndex(index);
    this.geo.addGroup(0, whole, 0);
    this.geo.addGroup(whole, index.length - whole, 1);
    const f = COLOR_BY_ID[tile.color].filter;
    const tint = new THREE.Color().setRGB(f[0], f[1], f[2], THREE.SRGBColorSpace);
    this.mats = [lightMaterial(tint), lightMaterial(new THREE.Color('#ddd6dd'))];
    const m = new THREE.Mesh(this.geo, this.mats);
    m.frustumCulled = false;
    m.renderOrder = -2;
    m.raycast = () => {};
    this.group.add(m);
  }

  update(sway: number, v: THREE.Vector3): void {
    const o = this.tile.object;
    let ok = true;
    this.local.forEach((p, i) => {
      v.set(p.x, p.y, 0).multiplyScalar(o.scale.x).applyQuaternion(o.quaternion).add(o.position);
      const s = cast([v.x, Math.max(0, v.y), v.z]);
      if (!s) ok = false;
      else {
        const x = s[0] + sway * s[1];
        // The wall ends somewhere.
        this.at.setXYZ(i, Math.max(-WALL.half - 0.1, Math.min(WALL.half + 0.1, x)), Math.min(WALL.height, s[1]), 0);
      }
    });
    this.at.needsUpdate = true;
    this.group.visible = ok;
  }

  dispose(): void {
    this.geo.dispose();
    for (const m of this.mats) m.dispose();
    this.group.removeFromParent();
  }
}

const flatShape = (pts: P2[]): THREE.ShapeGeometry => new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))));

/** One piece of the picture to make, drawn on the wall. */
class Wanted {
  readonly group = new THREE.Group();
  private readonly fill: THREE.MeshBasicMaterial;
  private readonly border: THREE.MeshBasicMaterial;
  private pulse = 0;
  filled = false;

  constructor(
    readonly piece: Caster,
    private readonly secret: boolean,
  ) {
    const pts = shadowOf(piece);
    const inner = offsetPolygon(
      pts.map(([x, y]) => ({ x, y })),
      -0.06,
    ).map((p): P2 => [p.x, p.y]);
    const color = new THREE.Color(COLOR_BY_ID[piece.color].hex);
    const mat = (c: THREE.Color): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: false });
    this.fill = mat(color);
    this.border = mat(color.clone().multiplyScalar(0.75));
    const ring = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    ring.holes.push(new THREE.Path(inner.map(([x, y]) => new THREE.Vector2(x, y)).reverse()));
    for (const [g, m, order] of [
      [flatShape(pts), this.fill, -4],
      [new THREE.ShapeGeometry(ring), this.border, -3],
    ] as const) {
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = order;
      this.group.add(mesh);
    }
  }

  flash(seconds: number): void {
    this.pulse = seconds;
  }

  update(dt: number, time: number): void {
    this.pulse = Math.max(0, this.pulse - dt);
    const glow = this.pulse > 0 ? 0.5 + 0.5 * Math.sin(time * 9) : 0;
    const k = Math.min(1, dt * 8);
    // A secret picture only shows its pieces after a hint.
    const show = !this.filled && (!this.secret || this.pulse > 0);
    this.fill.opacity += ((show ? (this.secret ? 0 : 0.28) + glow * 0.4 : 0) - this.fill.opacity) * k;
    this.border.opacity += ((show ? 0.95 : 0) - this.border.opacity) * k;
  }
}

/** A round glow painted on a canvas: the lit paper of the wall, and the lamp's halo. */
function radial(size: number, at: [number, number, number], stops: [number, string][]): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  if (g) {
    const r = g.createRadialGradient(at[0] * size, at[1] * size, 0, at[0] * size, at[1] * size, at[2] * size);
    for (const [k, c] of stops) r.addColorStop(k, c);
    g.fillStyle = r;
    g.fillRect(0, 0, size, size);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The shadow theatre: a wall, a lamp on the table, the picture to make, and
 * the live shadow of every tile between them.
 */
export class ShadowScene {
  readonly group = new THREE.Group();
  private readonly wall = new THREE.Group();
  private readonly wanted: Wanted[];
  private readonly shadows = new Map<number, Shadow>();
  /** A secret picture as one plain shape. */
  private readonly secret: THREE.MeshBasicMaterial | null = null;
  /** Where a hinted tile should stand. */
  private readonly spot: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private spotFor = 0;
  private readonly glow: THREE.Sprite;
  private time = 0;
  private dancing = 0;
  private done = false;
  private readonly v = new THREE.Vector3();

  constructor(picture: Caster[], secret: boolean) {
    const basic = (p: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ toneMapped: false, fog: false, ...p });
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    this.wall.position.z = WALL_Z;
    this.group.add(this.wall);
    // Lit paper, brightest low down in the middle where the lamp points.
    const map = radial(256, [0.5, 0.72, 0.85], [[0, '#fffdf2'], [0.6, '#fff2cf'], [1, '#eccf9c']]);
    add(this.wall, new THREE.PlaneGeometry(WALL.half * 2 + 0.2, WALL.height), basic({ map }), 0, WALL.height / 2, -0.006);
    const wood = new THREE.MeshStandardMaterial({ color: '#b5743c', roughness: 0.7 });
    const w = WALL.half + 0.18;
    for (const x of [-w, w]) add(this.wall, new THREE.BoxGeometry(0.16, WALL.height + 0.16, 0.16), wood, x, WALL.height / 2 + 0.08, -0.03);
    add(this.wall, new THREE.BoxGeometry(w * 2 + 0.16, 0.16, 0.16), wood, 0, WALL.height + 0.08, -0.03);
    add(this.wall, new THREE.PlaneGeometry(WALL.half * 2 + 0.2, WALL.height).rotateY(Math.PI), wood, 0, WALL.height / 2, -0.03);

    if (secret) {
      // One grey for all, so pieces on top of each other don't give themselves away.
      this.secret = basic({ color: '#bdb4c6', transparent: true, depthWrite: false });
      for (const p of picture) add(this.wall, flatShape(shadowOf(p)), this.secret).renderOrder = -5;
    }
    this.wanted = picture.map((p) => new Wanted(p, secret));
    for (const t of this.wanted) {
      t.group.position.z = 0.002;
      this.wall.add(t.group);
    }

    // The light on the table: a fan from the lamp to the wall.
    const fan = new THREE.BufferGeometry();
    fan.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.004, LAMP_Z, WALL.half, 0.004, WALL_Z, -WALL.half, 0.004, WALL_Z], 3));
    fan.setAttribute('color', new THREE.Float32BufferAttribute([1, 0.9, 0.6, 0.5, 1, 0.9, 0.65, 0.16, 1, 0.9, 0.65, 0.16], 4));
    add(this.group, fan, basic({ vertexColors: true, transparent: true, depthWrite: false })).renderOrder = -6;

    this.spot = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.3).rotateX(-Math.PI / 2), basic({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }));
    this.spot.renderOrder = -1;
    this.group.add(this.spot);

    // A little torch lying on the table, shining at the wall.
    const lamp = new THREE.Group();
    lamp.position.set(0, 0.2, LAMP_Z + 0.12);
    const body = new THREE.MeshStandardMaterial({ color: '#e8483f', roughness: 0.45 });
    const head = new THREE.MeshStandardMaterial({ color: '#ffd21c', roughness: 0.4 });
    add(lamp, new THREE.CylinderGeometry(0.13, 0.13, 0.62, 24).rotateX(Math.PI / 2), body, 0, 0, 0.5);
    add(lamp, new THREE.CylinderGeometry(0.13, 0.2, 0.24, 24).rotateX(Math.PI / 2).rotateY(Math.PI), head, 0, 0, 0.1);
    add(lamp, new THREE.CircleGeometry(0.18, 24).rotateY(Math.PI), basic({ color: '#fffbe0' }), 0, 0, -0.03);
    const halo = radial(64, [0.5, 0.5, 0.5], [[0, 'rgba(255,245,190,0.95)'], [0.4, 'rgba(255,225,130,0.4)'], [1, 'rgba(255,210,100,0)']]);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, transparent: true, depthWrite: false, toneMapped: false, fog: false }));
    this.glow.position.set(0, 0.04, -0.12);
    lamp.add(this.glow);
    this.group.add(lamp);
    this.group.traverse((o) => {
      o.raycast = () => {};
    });
  }

  setFilled(i: number, on: boolean): void {
    const t = this.wanted[i];
    if (t) t.filled = on;
  }

  /** Show a piece of the picture, and where its tile should stand. */
  flash(i: number, seconds: number): void {
    const t = this.wanted[i];
    if (!t) return;
    t.flash(seconds);
    const { pos } = standFor(t.piece);
    const xs = shadowOf(t.piece).map((p) => p[0] / t.piece.size);
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    this.spot.position.set((lo + hi) / 2, 0.008, pos[2]);
    this.spot.scale.x = hi - lo + 0.1;
    this.spot.material.color.set(COLOR_BY_ID[t.piece.color].hex);
    this.spotFor = seconds * 2;
  }

  /** The picture is done: it comes alive for a moment. */
  dance(): void {
    this.done = true;
    this.dancing = DANCE;
  }

  update(dt: number, tiles: Tile[]): void {
    this.time += dt;
    this.dancing = Math.max(0, this.dancing - dt);
    const sway = Math.sin(this.time * 7) * 0.09 * Math.min(1, this.dancing);
    const here = new Set(tiles);
    for (const [id, s] of this.shadows) {
      if (here.has(s.tile)) continue;
      s.dispose();
      this.shadows.delete(id);
    }
    for (const t of tiles) {
      let s = this.shadows.get(t.id);
      if (!s) {
        s = new Shadow(t);
        s.group.position.z = 0.004;
        this.shadows.set(t.id, s);
        this.wall.add(s.group);
      }
      s.update(sway, this.v);
    }
    for (const t of this.wanted) t.update(dt, this.time);
    if (this.secret) this.secret.opacity += ((this.done ? 0 : 1) - this.secret.opacity) * Math.min(1, dt * 5);
    this.spotFor = Math.max(0, this.spotFor - dt);
    this.spot.material.opacity = Math.min(1, this.spotFor) * (0.55 + 0.35 * Math.sin(this.time * 7));
    this.glow.scale.setScalar(1.15 + Math.sin(this.time * 3) * 0.06);
  }

  dispose(): void {
    for (const s of this.shadows.values()) s.dispose();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      (o.geometry as THREE.BufferGeometry).dispose();
      const m = o.material as THREE.MeshBasicMaterial;
      m.map?.dispose();
      m.dispose();
    });
    this.glow.material.map?.dispose();
    this.glow.material.dispose();
    this.group.removeFromParent();
  }
}
