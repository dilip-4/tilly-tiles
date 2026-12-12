import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { PHYSICS } from '../config';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { GROUPS_MARBLE, GROUPS_NONE, GROUPS_PERSON } from '../physics/groups';
import { COLOR_BY_ID, type ColorId } from '../tiles/palette';
import { addMarble, addPerson } from './bodies';
import { FIGURES, type FigureKind } from './figureKinds';
import { figureGeometry } from './figures';
import { sunTwin } from './shadow';
import { MARBLE_RADIUS } from './track';

export type ToyKind = FigureKind | 'marble';

/** A saved character (marbles are never saved). `p` is where its feet are. */
export interface ToyRecord {
  id: number;
  k: FigureKind;
  p: [number, number, number];
  yaw: number;
}

export interface Toy {
  id: number;
  kind: ToyKind;
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  prevPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  /** Where the finger wants it, while it is being carried. */
  held: THREE.Vector3 | null;
  /** A marble that has not reached the end of a run yet. */
  rolling: boolean;
  /** Little bounce after a tap or landing (time left). */
  bounce: number;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const Y = new THREE.Vector3(0, 1, 0);

/** Little characters and marbles: things that stand, roll and ride, but are not magnetic. */
export class Toys {
  readonly root = new THREE.Group();
  private readonly toys = new Map<number, Toy>();
  private nextId = 1;
  private readonly figureMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  private readonly marbleGeo = new THREE.SphereGeometry(MARBLE_RADIUS, 28, 20);
  private readonly marbleMats = new Map<ColorId, THREE.Material>();

  constructor(
    scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
  ) {
    this.root.name = 'toys';
    scene.add(this.root);
  }

  all(): Toy[] {
    return [...this.toys.values()];
  }

  figures(): Toy[] {
    return this.all().filter((t) => t.kind !== 'marble');
  }

  marbles(): Toy[] {
    return this.all().filter((t) => t.kind === 'marble');
  }

  /** `feet`: the point it stands (or lies) on. */
  add(kind: ToyKind, color: ColorId, feet: THREE.Vector3, yaw: number, id?: number): Toy {
    const marble = kind === 'marble';
    const p = marble ? feet.clone().setY(feet.y + MARBLE_RADIUS) : feet.clone();
    const body = marble ? addMarble(this.physics.world, p) : addPerson(this.physics.world, p, yaw, FIGURES[kind].radius, FIGURES[kind].height);
    const mesh = marble ? new THREE.Mesh(this.marbleGeo, this.marbleMat(color)) : new THREE.Mesh(figureGeometry(kind), this.figureMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.add(sunTwin(mesh.geometry));
    const quat = new THREE.Quaternion().setFromAxisAngle(Y, yaw);
    mesh.position.copy(p);
    mesh.quaternion.copy(quat);
    this.root.add(mesh);
    const t: Toy = { id: id ?? this.nextId, kind, mesh, body, pos: p.clone(), quat: quat.clone(), prevPos: p.clone(), prevQuat: quat.clone(), held: null, rolling: false, bounce: 0 };
    this.nextId = Math.max(this.nextId, t.id) + 1;
    this.toys.set(t.id, t);
    this.physics.extras.add(body);
    return t;
  }

  remove(t: Toy): void {
    if (!this.toys.delete(t.id)) return;
    this.physics.extras.delete(t.body);
    this.physics.world.removeRigidBody(t.body);
    this.root.remove(t.mesh);
  }

  clearMarbles(): void {
    for (const t of this.marbles()) this.remove(t);
  }

  /** Put it somewhere at rest. */
  place(t: Toy, feet: THREE.Vector3): void {
    const y = t.kind === 'marble' ? feet.y + MARBLE_RADIUS : feet.y;
    t.pos.set(feet.x, y, feet.z);
    t.body.setTranslation(t.pos, true);
    t.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    t.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Carried by a finger: touches nothing until it is let go. */
  hold(t: Toy): void {
    t.held = t.pos.clone();
    t.body.setGravityScale(0, true);
    for (let i = 0; i < t.body.numColliders(); i++) t.body.collider(i).setCollisionGroups(GROUPS_NONE);
  }

  letGo(t: Toy): void {
    t.held = null;
    t.body.setGravityScale(1, true);
    for (let i = 0; i < t.body.numColliders(); i++) t.body.collider(i).setCollisionGroups(t.kind === 'marble' ? GROUPS_MARBLE : GROUPS_PERSON);
  }

  /** A happy hop, turning to face `yaw`. */
  hop(t: Toy, yaw: number): void {
    if (t.kind !== 'marble') t.body.setRotation(new THREE.Quaternion().setFromAxisAngle(Y, yaw), true);
    const v = t.body.linvel();
    t.body.setLinvel({ x: v.x, y: 7, z: v.z }, true);
    t.bounce = 0.4;
  }

  /** After every physics tick. Returns toys that fell off the table. */
  step(): Toy[] {
    const fallen: Toy[] = [];
    for (const t of this.toys.values()) {
      t.prevPos.copy(t.pos);
      t.prevQuat.copy(t.quat);
      if (t.held) {
        t.pos.lerp(t.held, 0.5);
        t.body.setTranslation(t.pos, true);
        t.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      } else {
        const p = t.body.translation();
        t.pos.set(p.x, p.y, p.z);
        const q = t.body.rotation();
        t.quat.set(q.x, q.y, q.z, q.w);
        if (p.y < PHYSICS.fallLimitY) fallen.push(t);
      }
    }
    return fallen;
  }

  update(dt: number, alpha: number): void {
    for (const t of this.toys.values()) {
      t.mesh.position.lerpVectors(t.prevPos, t.pos, alpha);
      t.mesh.quaternion.slerpQuaternions(t.prevQuat, t.quat, alpha);
      t.bounce = Math.max(0, t.bounce - dt);
      const s = 1 + Math.sin(t.bounce * 22) * 0.35 * t.bounce;
      const grow = t.held ? 1.12 : 1;
      t.mesh.scale.set(grow / Math.sqrt(s), grow * s, grow / Math.sqrt(s));
    }
  }

  snapshot(): ToyRecord[] {
    return this.figures().map((t) => ({
      id: t.id,
      k: t.kind as FigureKind,
      p: [r3(t.pos.x), r3(t.pos.y), r3(t.pos.z)],
      yaw: r3(2 * Math.atan2(t.quat.y, t.quat.w)),
    }));
  }

  /** Characters only: marbles keep rolling through an undo. */
  restore(list: ToyRecord[]): void {
    const want = new Map(list.map((r) => [r.id, r]));
    for (const t of this.all()) {
      const r = want.get(t.id);
      if (t.kind === 'marble' ? !!r : !r || r.k !== t.kind) this.remove(t);
    }
    for (const r of list) {
      const t = this.toys.get(r.id);
      const p = new THREE.Vector3(...r.p);
      if (!t) this.add(r.k, 'red', p, r.yaw, r.id);
      else {
        this.place(t, p);
        t.body.setRotation(new THREE.Quaternion().setFromAxisAngle(Y, r.yaw), true);
      }
    }
  }

  private marbleMat(c: ColorId): THREE.Material {
    let m = this.marbleMats.get(c);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: c === 'clear' ? '#dfe9f2' : COLOR_BY_ID[c].hex, roughness: 0.12, metalness: 0.15 });
      this.marbleMats.set(c, m);
    }
    return m;
  }
}
