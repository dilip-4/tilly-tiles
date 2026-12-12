import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { WORLD } from '../config';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { COLOR_BY_ID, type ColorId } from '../tiles/palette';
import { addTrack } from './bodies';
import { sunTwin } from './shadow';
import {
  TRACK,
  bendRun,
  compose,
  exitOf,
  layoutRun,
  meets,
  middleOf,
  pathAt,
  runExit,
  runHeight,
  runReach,
  startFor,
  trackDrop,
  trackLength,
  trackMesh,
  type RunRecord,
  type TrackKind,
  type TrackPiece,
  type TrackPose,
} from './track';

/** One piece on the table (or in the hand). */
export interface TrackPart extends TrackPiece {
  object: THREE.Group;
  mesh: THREE.Mesh;
  legs: THREE.Mesh[];
  body: RAPIER.RigidBody | null;
  /** Height shown now and height wanted, so a run rises gently when it grows. */
  y: number;
  targetY: number;
  /** What the body was made for. */
  key: string;
}

export interface Run extends TrackPose {
  parts: TrackPart[];
}

/** Where a piece in the hand would join. */
export interface Join {
  run: Run;
  at: 'start' | 'end';
  flip: boolean;
  pose: TrackPose;
  y: number;
}

const LEG = 0.035;
const REACH = WORLD.tableRadius - 1;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const record = (r: Run): RunRecord => ({ x: r.x, z: r.z, yaw: r.yaw, pieces: r.parts });

/** The marble runs on the table: pieces, their heights, legs and physics. */
export class MarbleRuns {
  readonly root = new THREE.Group();
  runs: Run[] = [];
  private readonly geos = new Map<string, THREE.BufferGeometry>();
  private readonly mats = new Map<ColorId, THREE.Material>();
  private readonly legGeo = new THREE.CylinderGeometry(LEG, LEG, 1, 12).translate(0, 0.5, 0);
  private readonly legMat = new THREE.MeshStandardMaterial({ color: '#f5f1ea', roughness: 0.6 });
  private lifted: { run: Run; by: number } | null = null;

  constructor(
    scene: THREE.Scene,
    private readonly physics: PhysicsWorld,
  ) {
    this.root.name = 'marble-runs';
    scene.add(this.root);
  }

  get count(): number {
    return this.runs.reduce((n, r) => n + r.parts.length, 0);
  }

  // ---------- Pieces ----------

  make(k: TrackKind, c: ColorId, f = false): TrackPart {
    const object = new THREE.Group();
    const mesh = new THREE.Mesh(this.geometry(k, f), this.material(c));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    object.add(mesh);
    mesh.add(sunTwin(mesh.geometry, '#b9b4ad'));
    const part: TrackPart = { k, c, f, object, mesh, legs: [], body: null, y: 0, targetY: 0, key: '' };
    mesh.userData.part = part;
    this.placeLegs(part);
    this.root.add(object);
    return part;
  }

  flip(part: TrackPart, f = !part.f): void {
    if (part.f === f) return;
    part.f = f;
    part.mesh.geometry = this.geometry(part.k, f);
    for (const twin of part.mesh.children) (twin as THREE.Mesh).geometry = part.mesh.geometry;
    this.placeLegs(part);
  }

  /** Take a piece off the table for good. */
  discard(part: TrackPart): void {
    this.dropBody(part);
    this.root.remove(part.object);
  }

  private dropBody(part: TrackPart): void {
    if (part.body) this.physics.world.removeRigidBody(part.body);
    part.body = null;
    part.key = '';
  }

  /** Legs: one under the middle (a loop stands on a post in its centre, with arms). */
  private placeLegs(part: TrackPart): void {
    for (const l of part.legs) part.object.remove(l);
    const leg = (): THREE.Mesh => {
      const m = new THREE.Mesh(this.legGeo, this.legMat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.raycast = () => {};
      part.object.add(m);
      part.legs.push(m);
      return m;
    };
    part.legs = [];
    const len = trackLength(part.k);
    const main = leg();
    if (part.k === 'loop') {
      const c = middleOf('loop', part.f);
      main.position.set(c.x, 0, c.z);
      main.userData.top = trackDrop('loop') * 0.95;
      for (const s of [0.12, 0.37, 0.62, 0.87]) {
        const p = pathAt('loop', part.f, s * len);
        const arm = leg();
        const y = (1 - s) * len * TRACK.slope - TRACK.wall;
        const to = new THREE.Vector3(p.x - c.x, 0, p.z - c.z);
        arm.position.set(c.x, y, c.z);
        arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().normalize());
        arm.scale.set(0.7, to.length(), 0.7);
        arm.userData.fixed = true;
      }
    } else {
      const m = pathAt(part.k, part.f, len / 2);
      main.position.set(m.x, 0, m.z);
      main.userData.top = (len / 2) * TRACK.slope - TRACK.wall * 0.5;
    }
  }

  /** Show a piece at a pose and height. */
  pose(part: TrackPart, pose: TrackPose, y: number, now = false): void {
    part.object.position.x = pose.x;
    part.object.position.z = pose.z;
    part.object.rotation.y = -pose.yaw;
    part.targetY = y;
    if (now) part.y = y;
  }

  // ---------- Runs ----------

  /** The run and place of a piece. */
  find(part: TrackPart): { run: Run; index: number } | null {
    for (const run of this.runs) {
      const index = run.parts.indexOf(part);
      if (index >= 0) return { run, index };
    }
    return null;
  }

  addRun(part: TrackPart, pose: TrackPose): Run {
    const run: Run = { x: pose.x, z: pose.z, yaw: pose.yaw, parts: [part] };
    this.keepOnTable(run);
    this.runs.push(run);
    this.sync(run);
    return run;
  }

  /** Pull a piece out: what was before and after it become their own runs. */
  detach(part: TrackPart): TrackPose | null {
    const at = this.find(part);
    if (!at) return null;
    const { run, index } = at;
    const poses = layoutRun(record(run));
    const own = poses[index]?.pose ?? run;
    const after = run.parts.slice(index + 1);
    const before = run.parts.slice(0, index);
    this.runs = this.runs.filter((r) => r !== run);
    if (before.length) this.runs.push({ x: run.x, z: run.z, yaw: run.yaw, parts: before });
    const next = poses[index + 1]?.pose;
    if (after.length && next) this.runs.push({ ...next, parts: after });
    for (const r of this.runs) this.sync(r);
    this.dropBody(part);
    return own;
  }

  /** Every way this piece could join a run, with the place it would take. */
  joins(part: TrackPart): Join[] {
    const out: Join[] = [];
    const flips = part.k === 'straight' ? [false] : [false, true];
    for (const run of this.runs) {
      if (run.parts.includes(part)) continue;
      const rec = record(run);
      for (const flip of flips) {
        const extra: TrackPiece = { k: part.k, c: part.c, f: flip };
        const end = { run, at: 'end' as const, flip, pose: runExit(rec), y: TRACK.base };
        if (runReach({ ...rec, pieces: [...rec.pieces, extra] }) < REACH) out.push(end);
        const pose = startFor(rec, exitOf(part.k, flip));
        if (runReach({ ...pose, pieces: [extra, ...rec.pieces] }) < REACH) out.push({ run, at: 'start', flip, pose, y: runHeight(rec) });
      }
    }
    return out;
  }

  join(part: TrackPart, j: Join): void {
    this.flip(part, j.flip);
    if (j.at === 'end') j.run.parts.push(part);
    else {
      j.run.parts.unshift(part);
      Object.assign(j.run, j.pose);
    }
    this.preview(null, 0);
    this.connect(j.run);
    this.sync(j.run);
  }

  /** Runs that now meet end to end become one (a piece put back into a gap). */
  private connect(run: Run): void {
    for (const other of [...this.runs]) {
      if (other === run) continue;
      if (meets(record(run), record(other))) run.parts.push(...other.parts);
      else if (meets(record(other), record(run))) {
        run.parts.unshift(...other.parts);
        Object.assign(run, { x: other.x, z: other.z, yaw: other.yaw });
      } else continue;
      this.runs = this.runs.filter((r) => r !== other);
    }
  }

  /** Lift a run a little ahead of time, while a piece hovers at its end. */
  preview(run: Run | null, by: number): void {
    if (this.lifted?.run === run && this.lifted?.by === by) return;
    const old = this.lifted;
    this.lifted = run ? { run, by } : null;
    for (const r of [old?.run, run]) if (r && this.runs.includes(r)) this.sync(r);
  }

  /** Bend a curve or loop the other way; the longer side of the run stays put. False if it would leave the table. */
  bend(part: TrackPart): boolean {
    const at = this.find(part);
    if (!at || part.k === 'straight') return false;
    const bent = bendRun(record(at.run), at.index);
    if (runReach(bent) > REACH) return false;
    this.flip(part);
    Object.assign(at.run, { x: bent.x, z: bent.z, yaw: bent.yaw });
    this.connect(at.run);
    this.sync(at.run);
    return true;
  }

  /** Turn a whole run about its middle. */
  turn(run: Run, angle: number): void {
    const c = this.middle(run);
    const rel = compose({ x: 0, z: 0, yaw: angle }, { x: run.x - c.x, z: run.z - c.z, yaw: run.yaw });
    run.x = c.x + rel.x;
    run.z = c.z + rel.z;
    run.yaw = rel.yaw;
    this.keepOnTable(run);
    this.sync(run);
  }

  move(run: Run, x: number, z: number): void {
    run.x = x;
    run.z = z;
    this.keepOnTable(run);
    this.sync(run);
  }

  middle(run: Run): { x: number; z: number } {
    const l = layoutRun(record(run));
    let x = 0;
    let z = 0;
    l.forEach(({ pose }, i) => {
      const p = run.parts[i];
      if (!p) return;
      const m = compose(pose, middleOf(p.k, p.f));
      x += m.x / l.length;
      z += m.z / l.length;
    });
    return { x, z };
  }

  middleOfPart(part: TrackPart): THREE.Vector3 {
    const at = this.find(part);
    const pose = at && layoutRun(record(at.run))[at.index]?.pose;
    const m = compose(pose ?? { x: 0, z: 0, yaw: 0 }, middleOf(part.k, part.f));
    return new THREE.Vector3(m.x, part.targetY, m.z);
  }

  private keepOnTable(run: Run): void {
    for (let i = 0; i < 20 && runReach(record(run)) > REACH; i++) {
      const m = this.middle(run);
      const d = Math.hypot(m.x, m.z) || 1;
      const by = Math.min(d, runReach(record(run)) - REACH + 0.05);
      run.x -= (m.x / d) * by;
      run.z -= (m.z / d) * by;
    }
  }

  /** Put every piece of a run in place, and give it a body there. */
  private sync(run: Run): void {
    const lift = this.lifted?.run === run ? this.lifted.by : 0;
    layoutRun(record(run)).forEach(({ pose, y }, i) => {
      const p = run.parts[i];
      if (!p) return;
      this.pose(p, pose, y + lift);
      const key = [p.f, pose.x, pose.z, pose.yaw, y].join();
      if (p.key === key) return;
      this.dropBody(p);
      p.body = addTrack(this.physics.world, p.k, p.f, pose, y);
      p.key = key;
    });
  }

  /** The longest run: where a tapped marble or piece goes. */
  longest(): Run | null {
    return this.runs.reduce<Run | null>((a, r) => (!a || r.parts.length >= a.parts.length ? r : a), null);
  }

  /** For a tapped piece: the end of the longest run, the way that keeps clear of the rest. */
  bestJoin(part: TrackPart): Join | null {
    const run = this.longest();
    if (!run) return null;
    const rec = record(run);
    const taken: TrackPose[] = [];
    layoutRun(rec).forEach(({ pose }, i) => {
      const p = rec.pieces[i];
      if (p) for (let s = 0.15; s < 0.9; s += 0.17) taken.push(compose(pose, pathAt(p.k, p.f, s * trackLength(p.k))));
    });
    const room = (j: Join): number => {
      let d = 2;
      for (const s of [0.5, 0.75, 1, 1.4]) {
        const q = compose(j.pose, j.flip || part.k !== 'straight' ? pathAt(part.k, j.flip, Math.min(1, s) * trackLength(part.k)) : pathAt('straight', false, s * trackLength('straight')));
        for (const o of taken) d = Math.min(d, Math.hypot(o.x - q.x, o.z - q.z));
      }
      return d;
    };
    // At the end if it fits; else at the top.
    const scored = this.joins(part)
      .filter((j) => j.run === run)
      .map((j) => ({ j, d: room(j) + (j.at === 'end' ? 0.5 : 0) }));
    return scored.reduce<{ j: Join; d: number } | null>((a, b) => (!a || b.d > a.d + 0.01 ? b : a), null)?.j ?? null;
  }

  /** Just above the top of a run. */
  top(run: Run): THREE.Vector3 {
    const first = run.parts[0];
    const p = first ? compose(run, pathAt(first.k, first.f, 0.2)) : run;
    return new THREE.Vector3(p.x, runHeight(record(run)) + 0.2, p.z);
  }

  /** Points along the inside of every slide, for dropping a marble in. */
  groove(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const run of this.runs) {
      layoutRun(record(run)).forEach(({ pose, y }, i) => {
        const p = run.parts[i];
        if (!p) return;
        const len = trackLength(p.k);
        for (let s = 0.12; s < len; s += 0.15) {
          const q = compose(pose, pathAt(p.k, p.f, s));
          out.push(new THREE.Vector3(q.x, y + (len - s) * TRACK.slope, q.z));
        }
      });
    }
    return out;
  }

  exits(): TrackPose[] {
    return this.runs.map((r) => runExit(record(r)));
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt / 0.07);
    for (const part of this.root.children) {
      const p = part.children[0]?.userData.part as TrackPart | undefined;
      if (!p) continue;
      p.y += (p.targetY - p.y) * k;
      p.object.position.y = p.y;
      for (const l of p.legs) {
        if (l.userData.fixed) continue;
        l.position.y = -p.y;
        l.scale.y = Math.max(0.01, p.y + (l.userData.top as number));
      }
    }
  }

  // ---------- Save ----------

  snapshot(): RunRecord[] {
    return this.runs.map((r) => ({ x: r3(r.x), z: r3(r.z), yaw: r3(r.yaw), pieces: r.parts.map(({ k, c, f }) => ({ k, c, f })) }));
  }

  restore(list: RunRecord[]): void {
    if (JSON.stringify(list) === JSON.stringify(this.snapshot())) return;
    this.lifted = null;
    for (const r of this.runs) for (const p of r.parts) this.discard(p);
    this.runs = list.map((r) => ({ x: r.x, z: r.z, yaw: r.yaw, parts: r.pieces.map((p) => this.make(p.k, p.c, p.f)) }));
    for (const r of this.runs) {
      this.sync(r);
      for (const p of r.parts) p.y = p.targetY;
    }
  }

  private geometry(k: TrackKind, f: boolean): THREE.BufferGeometry {
    const key = `${k}${f}`;
    let g = this.geos.get(key);
    if (!g) {
      const { positions, indices } = trackMesh(k, f);
      g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      g.setIndex(new THREE.BufferAttribute(indices, 1));
      g.computeVertexNormals();
      this.geos.set(key, g);
    }
    return g;
  }

  private material(c: ColorId): THREE.Material {
    let m = this.mats.get(c);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: c === 'clear' ? '#dbe6ef' : COLOR_BY_ID[c].hex, roughness: 0.35, transparent: true, opacity: 0.82 });
      this.mats.set(c, m);
    }
    return m;
  }
}
