import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { AUDIO, DRIVE, LOOP, PHYSICS, QUAKE, WORLD } from '../config';
import type { AppEvents, Emitter } from '../core/events';
import { ConnectionGraph, type Connection } from '../snap/ConnectionGraph';
import { segmentsOf } from '../snap/edges';
import type { Snapper } from '../snap/Snapper';
import { GROUPS_FLOOR, GROUPS_HELD, GROUPS_PERSON, GROUPS_TILE } from './groups';
import { minY } from '../snap/plates';
import type { Tile } from '../tiles/Tile';
import type { TileManager } from '../tiles/TileManager';
import { SHAPES, TILE_THICKNESS, WHEEL, WHEEL_SPOTS, offsetPolygon } from '../tiles/shapes';

let rapierReady: Promise<void> | null = null;
export function initRapier(): Promise<void> {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

interface Body {
  tile: Tile;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  /** Wheel colliders under a wheel base. */
  wheels: RAPIER.Collider[];
  mass: number;
  /** Velocity at the end of the previous tick, for detecting knocks. */
  prevVel: THREE.Vector3;
  /** Tick before which this tile may not knock again. */
  knockUntil: number;
  /** Pose at the last settle check, to spot slow solver creep. */
  settlePos: THREE.Vector3;
  settleQuat: THREE.Quaternion;
}

function setGroups(b: Body, g: number): void {
  b.collider.setCollisionGroups(g);
  for (const w of b.wheels) w.setCollisionGroups(g);
}

interface Hinge {
  conn: Connection;
  joint: RAPIER.RevoluteImpulseJoint;
  a: RAPIER.RigidBody;
  b: RAPIER.RigidBody;
  anchorA: THREE.Vector3; // local
  anchorB: THREE.Vector3; // local
  /** Hinge axis in A's local frame. */
  axisA: THREE.Vector3;
  /** Friction torque limit and effective inertia about the hinge. */
  axisB: THREE.Vector3;
  /** Angle the friction detent holds (Rapier's joint angle); slides when forced past the slip angle. */
  target: number;
  stiffness: number;
  damping: number;
  /** Was forced past the detent recently; re-anchors (no pre-load) once it stops turning. */
  slipping: boolean;
}

/** Rapier's joint frame for a hinge axis: shortest rotation taking +X onto the axis. */
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
function jointFrame(axis: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  if (axis.dot(X_AXIS) < -0.999999) return out.setFromAxisAngle(Y_AXIS, Math.PI);
  return out.setFromUnitVectors(X_AXIS, axis);
}

function wrapAngle(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}

/** A free tile held by the finger: velocity-driven to a target pose. */
interface HoldFree {
  kind: 'free';
  id: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

/** A tile of a structure held at a point: a spring pulls that point to the finger. */
interface HoldPoint {
  kind: 'point';
  id: number;
  localPoint: THREE.Vector3;
  target: THREE.Vector3;
  stretchTime: number;
  /** Invisible kinematic "hand" at the finger, joined to the grab point by a spring. */
  hand: RAPIER.RigidBody;
  spring: RAPIER.ImpulseJoint;
  /** The build's base, pinned to the table while one of its tiles is pulled. */
  anchor: number | null;
}

/** A whole structure lifted rigidly (kinematic). */
interface HoldGroup {
  kind: 'group';
  ids: number[];
  offsets: { pos: THREE.Vector3; quat: THREE.Quaternion }[]; // relative to `pos`
  pos: THREE.Vector3;
  minOffsetY: number;
}

type Hold = HoldFree | HoldPoint | HoldGroup;

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();
const q4 = new THREE.Quaternion();
const q5 = new THREE.Quaternion();
const toV = (r: RAPIER.Vector): THREE.Vector3 => new THREE.Vector3(r.x, r.y, r.z);
const toQ = (r: RAPIER.Rotation): THREE.Quaternion => new THREE.Quaternion(r.x, r.y, r.z, r.w);

/**
 * Rapier world mirroring the tiles. Each magnetic connection becomes a revolute
 * hinge along the shared edge with a friction motor (stiff but foldable). Hinges
 * break when their anchors are torn apart; free tiles whose edges meet snap
 * together on their own.
 */
export class PhysicsWorld {
  readonly world: RAPIER.World;
  /** Other loose things (characters, marbles): shaken and thrown about with the tiles. */
  readonly extras = new Set<RAPIER.RigidBody>();
  private bodies = new Map<number, Body>();
  private hinges = new Map<string, Hinge>();
  private hold: Hold | null = null;
  private tick = 0;
  /** Off in shadow stages: tiles stand near each other without joining. */
  magnets = true;
  /** No magnetic re-attraction until this tick (lets Crash actually scatter). */
  private attractPausedUntil = 0;
  /** Running quake: time so far, length (s), peak table acceleration (units/s²). */
  private quakeState: { t: number; duration: number; accel: number; phase: number } | null = null;
  private quakeQuietUntil = 0;
  /** Where the table is pushed right now by a quake (x, z), for the camera shake. */
  readonly quakeOffset = new THREE.Vector2();
  private readonly subDt = LOOP.fixedDt / PHYSICS.substeps;

  constructor(
    private readonly tiles: TileManager,
    private readonly snapper: Snapper,
    private readonly events: Emitter<AppEvents>,
  ) {
    this.world = new RAPIER.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
    this.world.timestep = this.subDt;
    this.world.integrationParameters.numSolverIterations = PHYSICS.solverIterations;

    // Table top: a fixed cylinder whose top face is y = 0.
    const floor = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.5, WORLD.tableRadius).setFriction(PHYSICS.friction).setCollisionGroups(GROUPS_FLOOR),
      floor,
    );

    tiles.onAdded = (t) => this.addTile(t);
    tiles.onRemoved = (t) => this.removeTile(t.id);
    tiles.onMoved = (t) => this.teleport(t);
    for (const t of tiles.all()) this.addTile(t);
  }

  get bodyCount(): number {
    return this.bodies.size;
  }

  /** How long the last physics step took (smoothed, ms), for the debug panel. */
  stepMs = 0;

  get sleepingCount(): number {
    let n = 0;
    for (const b of this.bodies.values()) if (b.body.isSleeping()) n++;
    return n;
  }

  get hingeCount(): number {
    return this.hinges.size;
  }

  // ---------- Bodies ----------

  private addTile(t: Tile): void {
    if (this.bodies.has(t.id)) return;
    const r = PHYSICS.borderRadius;
    const poly = offsetPolygon(SHAPES[t.shape].polygon, -(r + PHYSICS.colliderInset));
    const h = TILE_THICKNESS / 2 - r;
    const pts = new Float32Array(poly.length * 6);
    poly.forEach((p, i) => {
      pts.set([p.x, p.y, -h, p.x, p.y, h], i * 6);
    });
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(t.targetPos.x, t.targetPos.y, t.targetPos.z)
        .setRotation(t.targetQuat)
        .setLinearDamping(PHYSICS.linearDamping)
        .setAngularDamping(PHYSICS.angularDamping)
        .setCcdEnabled(true),
    );
    const desc = RAPIER.ColliderDesc.roundConvexHull(pts, r);
    if (!desc) throw new Error('tile collider failed');
    const collider = this.world.createCollider(
      desc
        .setDensity(PHYSICS.density)
        .setFriction(PHYSICS.friction)
        .setRestitution(PHYSICS.restitution)
        .setCollisionGroups(GROUPS_TILE)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS),
      body,
    );
    // Wheels are slippery balls; `rollWheels` supplies the grip and the rolling.
    const wheels =
      t.shape === 'wheels'
        ? WHEEL_SPOTS.map((w) =>
            this.world.createCollider(
              RAPIER.ColliderDesc.ball(WHEEL.radius)
                .setTranslation(w.x, w.y, WHEEL.axleZ)
                .setDensity(PHYSICS.density)
                .setFriction(0)
                .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
                .setRestitution(0)
                .setCollisionGroups(GROUPS_TILE),
              body,
            ),
          )
        : [];
    this.bodies.set(t.id, { tile: t, body, collider, wheels, mass: body.mass(), prevVel: new THREE.Vector3(), knockUntil: this.tick + 6, settlePos: new THREE.Vector3(1e9, 0, 0), settleQuat: new THREE.Quaternion() });
  }

  private removeTile(id: number): void {
    const b = this.bodies.get(id);
    if (!b) return;
    for (const [k, h] of this.hinges) {
      if (h.conn.a === id || h.conn.b === id) {
        this.world.removeImpulseJoint(h.joint, true);
        this.hinges.delete(k);
      }
    }
    if (this.hold && this.holdIds().includes(id)) this.release();
    this.world.removeRigidBody(b.body);
    this.bodies.delete(id);
    this.pinned.delete(id);
  }

  /** The tile's pose was set directly (undo, actions, snapping): move the body there at rest. */
  teleport(t: Tile): void {
    const b = this.bodies.get(t.id);
    if (!b) return;
    b.body.setTranslation(t.targetPos, true);
    b.body.setRotation(t.targetQuat, true);
    b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Tiles held exactly where they are (a half-built arch), until they are taken hold of. */
  private readonly pinned = new Set<number>();

  /** Pin just these tiles in place and let go of any others. A Crash or a quake lets go of all of them for a while. */
  pin(ids: Iterable<number>): void {
    const want = new Set(this.tick < this.attractPausedUntil ? [] : ids);
    for (const id of this.holdIds()) want.delete(id);
    for (const id of [...this.pinned]) if (!want.has(id)) this.unpin(id);
    for (const id of want) {
      const b = this.bodies.get(id);
      if (!b || this.pinned.has(id)) continue;
      b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      b.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
      this.pinned.add(id);
    }
  }

  private unpin(id: number): void {
    if (this.pinned.delete(id)) this.bodies.get(id)?.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
  }

  wakeAll(): void {
    for (const b of this.bodies.values()) b.body.wakeUp();
  }

  // ---------- Hinges ----------

  private createHinge(c: Connection): Hinge | null {
    const A = this.bodies.get(c.a);
    const B = this.bodies.get(c.b);
    if (!A || !B) return null;
    const seg = segmentsOf(A.tile.shape).find((s) => s.key === c.segA);
    const segB = segmentsOf(B.tile.shape).find((s) => s.key === c.segB);
    if (!seg || !segB) return null;
    const qa = toQ(A.body.rotation());
    const qb = toQ(B.body.rotation());

    // Each side is anchored on its *own* edge midpoint and direction, so the
    // hinge pulls the two edges into exact alignment (the magnetic "click"),
    // instead of freezing whatever misalignment they had when they met.
    const anchorA = new THREE.Vector3((seg.a.x + seg.b.x) / 2, (seg.a.y + seg.b.y) / 2, 0);
    const axisA = new THREE.Vector3(seg.b.x - seg.a.x, seg.b.y - seg.a.y, 0).normalize();
    const anchorB = new THREE.Vector3((segB.a.x + segB.b.x) / 2, (segB.a.y + segB.b.y) / 2, 0);
    const axisB = new THREE.Vector3(segB.b.x - segB.a.x, segB.b.y - segB.a.y, 0).normalize();
    // Edges of joined tiles usually run opposite ways; match B's axis to A's in world space.
    if (axisA.clone().applyQuaternion(qa).dot(axisB.clone().applyQuaternion(qb)) < 0) axisB.negate();

    const data = RAPIER.JointData.revoluteWithAxes(anchorA, anchorB, axisA, axisB);
    const joint = this.world.createImpulseJoint(data, A.body, B.body, true) as RAPIER.RevoluteImpulseJoint;
    joint.setContactsEnabled(false);
    // Friction "detent": a zero-speed motor with limited torque. Holds a wall up,
    // lets an overhang droop slowly, and lets a child fold it deliberately.
    // Friction "detent" (applied in applyHingeFriction): holds a wall or a
    // folded flap where it was left, lets an overhang droop, and lets a child
    // fold it deliberately.
    const hold = PHYSICS.hingeHold * Math.min(A.mass, B.mass) * PHYSICS.gravity * 0.5 * seg.length;
    // Tile turning about an edge: m·L²/3 (the lighter side; conservative so it never overshoots).
    const inertia = (Math.min(A.mass, B.mass) * seg.length * seg.length) / 3;
    const k = (hold / ((PHYSICS.hingeSlipDeg * Math.PI) / 180)) * PHYSICS.hingeStiffnessScale;
    const h: Hinge = { conn: c, joint, a: A.body, b: B.body, anchorA, anchorB, axisA, axisB, target: 0, stiffness: k, damping: PHYSICS.hingeDamping * 2 * Math.sqrt(k * inertia), slipping: false };
    h.target = this.hingeAngle(h);
    joint.configureMotorModel(RAPIER.MotorModel.ForceBased);
    joint.configureMotorPosition(h.target, h.stiffness, h.damping);
    joint.setMotorMaxForce(hold);
    return h;
  }

  /**
   * The hinge angle exactly as Rapier measures it for its motor: each body's
   * joint frame turns local +X onto its hinge axis (shortest rotation), and the
   * angle is the twist about X between the two frames. (Verified against
   * Rapier: a position target set to this angle holds a flap still.)
   */
  private hingeAngle(h: Hinge): number {
    const ra = h.a.rotation();
    const rb = h.b.rotation();
    const fa = q2.set(ra.x, ra.y, ra.z, ra.w).multiply(jointFrame(h.axisA, q4));
    const fb = q3.set(rb.x, rb.y, rb.z, rb.w).multiply(jointFrame(h.axisB, q5));
    const f = fa.invert().multiply(fb);
    return 2 * Math.atan2(f.x, f.w);
  }

  /**
   * Dry friction in every hinge, using Rapier's (implicit, stable) position
   * motor: it holds the hinge at a remembered angle with at most the hold
   * torque. Pushed further than the slip angle — a child folding it, or too
   * much weight hanging off it — the remembered angle slides along. So a flap
   * stays where it was left, walls stand, and heavy overhangs still droop.
   * (Rapier's velocity motor alone only acted like syrup.)
   */
  /** Tile lying flat on the table (face up or down, touching it). */
  private lyingFlat(body: RAPIER.RigidBody): boolean {
    if (!body.isDynamic()) return false;
    const r = body.rotation();
    // y component of the tile's local +Z (its face normal).
    const ny = 2 * (r.y * r.z - r.w * r.x);
    return Math.abs(ny) > 0.985 && body.translation().y < PHYSICS.flatRestHeight;
  }

  private updateHingeDetents(): void {
    const slip = (PHYSICS.hingeSlipDeg * Math.PI) / 180;
    for (const h of this.hinges.values()) {
      if (h.a.isSleeping() && h.b.isSleeping()) continue;
      const angle = this.hingeAngle(h);
      if (this.lyingFlat(h.a) && this.lyingFlat(h.b)) {
        // Both tiles rest flat on the table, which carries them: hold with no
        // pre-load, or the detent keeps pressing them into the table (creep).
        if (Math.abs(wrapAngle(angle - h.target)) > 1e-3) {
          h.target = angle;
          h.slipping = false;
          h.joint.configureMotorPosition(h.target, h.stiffness, h.damping);
        }
        continue;
      }
      const d = wrapAngle(angle - h.target);
      if (Math.abs(d) > slip) {
        // Forced past the detent: the hold point slides along (kinetic friction).
        h.target = wrapAngle(h.target + d - Math.sign(d) * slip);
        h.slipping = true;
        h.joint.configureMotorPosition(h.target, h.stiffness, h.damping);
        continue;
      }
      if (h.slipping) {
        // Stopped turning: static friction holds it right here, with no pre-load
        // (otherwise it would keep pressing, e.g. a flap into the table → jitter).
        const ra = h.a.rotation();
        const axis = v1.copy(h.axisA).applyQuaternion(q1.set(ra.x, ra.y, ra.z, ra.w));
        const wa = h.a.angvel();
        const wb = h.b.angvel();
        const rel = (wb.x - wa.x) * axis.x + (wb.y - wa.y) * axis.y + (wb.z - wa.z) * axis.z;
        if (Math.abs(rel) < PHYSICS.hingeSettleSpeed) {
          h.slipping = false;
          h.target = angle;
          h.joint.configureMotorPosition(h.target, h.stiffness, h.damping);
        }
      }
    }
  }

  /** Make the hinge set match the connection graph. */
  private syncHinges(): void {
    const want = new Set<string>();
    this.tiles.graph.forEach((c) => {
      const k = ConnectionGraph.key(c);
      want.add(k);
      if (!this.hinges.has(k)) {
        const h = this.createHinge(c);
        if (h) this.hinges.set(k, h);
      }
    });
    for (const [k, h] of this.hinges) {
      if (!want.has(k)) {
        this.world.removeImpulseJoint(h.joint, true);
        this.hinges.delete(k);
      }
    }
  }

  /** Remove hinges whose anchors were pulled apart (too much force). */
  private checkBreaks(): void {
    for (const h of this.hinges.values()) {
      v1.copy(h.anchorA).applyQuaternion(toQ(h.a.rotation())).add(toV(h.a.translation()));
      v2.copy(h.anchorB).applyQuaternion(toQ(h.b.rotation())).add(toV(h.b.translation()));
      if (v1.distanceTo(v2) > PHYSICS.breakSeparation) this.breakConnection(h.conn, v1);
    }
  }

  private breakConnection(c: Connection, at: THREE.Vector3): void {
    if (this.tiles.graph.remove(c)) this.events.emit('unsnap', { tileId: c.b, joints: 1, position: at.clone() });
  }

  /** Free tiles drifting edge-to-edge pull together and join (real magnets do). */
  private attractFreeTiles(): void {
    if (!this.magnets) return;
    const held = new Set(this.holdIds());
    for (const b of this.bodies.values()) {
      if (held.has(b.tile.id) || b.body.isSleeping()) continue;
      const lv = b.body.linvel();
      if (Math.hypot(lv.x, lv.y, lv.z) > PHYSICS.attractMaxSpeed) continue;
      const matches = this.snapper.coincident(
        b.tile,
        { pos: b.tile.targetPos, quat: b.tile.targetQuat },
        PHYSICS.attractEps,
        PHYSICS.attractFarEps,
      );
      let n = 0;
      for (const m of matches) {
        if (held.has(m.other)) continue;
        if (this.tiles.graph.connect({ a: b.tile.id, segA: m.segSelf, b: m.other, segB: m.segOther })) n++;
      }
      if (n) this.events.emit('snap', { tileId: b.tile.id, joints: n, strength: 0.3, position: b.tile.targetPos.clone() });
    }
  }

  // ---------- Holding ----------

  private holdIds(): number[] {
    const h = this.hold;
    if (!h) return [];
    return h.kind === 'group' ? h.ids : [h.id];
  }

  get heldIds(): number[] {
    return this.holdIds();
  }

  /** Start holding a free tile; it follows `setFreeTarget`. */
  holdFree(t: Tile): void {
    this.release();
    const b = this.bodies.get(t.id);
    if (!b) return;
    this.unpin(t.id);
    setGroups(b, GROUPS_HELD);
    b.body.wakeUp();
    this.hold = { kind: 'free', id: t.id, pos: t.targetPos.clone(), quat: t.targetQuat.clone() };
  }

  setFreeTarget(pos: THREE.Vector3, quat: THREE.Quaternion): void {
    if (this.hold?.kind !== 'free') return;
    this.hold.pos.copy(pos);
    this.hold.quat.copy(quat);
  }

  /** Start holding a structure tile at a world point. */
  holdPoint(t: Tile, worldPoint: THREE.Vector3): void {
    this.release();
    const b = this.bodies.get(t.id);
    if (!b) return;
    this.unpin(t.id);
    const local = worldPoint.clone().sub(t.targetPos).applyQuaternion(t.targetQuat.clone().invert());
    b.body.wakeUp();
    // The finger is a spring solved inside Rapier (implicit, so it is strong
    // and stable even when it has to lift a flap with more tiles hanging off
    // it). Stiffness scales with the build's mass; a build too heavy to lift by
    // one tile stretches the spring until that tile tears off.
    const M = this.structureMass(t.id);
    const w = PHYSICS.grabOmega;
    const hand = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(worldPoint.x, worldPoint.y, worldPoint.z));
    const spring = this.world.createImpulseJoint(
      RAPIER.JointData.spring(0, M * w * w, 2 * PHYSICS.grabDamping * M * w, { x: 0, y: 0, z: 0 }, { x: local.x, y: local.y, z: local.z }),
      hand,
      b.body,
      true,
    );
    const anchor = this.pickAnchor(t.id);
    if (anchor !== null) this.bodies.get(anchor)?.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
    this.hold = { kind: 'point', id: t.id, localPoint: local, target: worldPoint.clone(), stretchTime: 0, hand, spring, anchor };
  }

  /**
   * The tile that keeps a build in place while one of its tiles is pulled: the
   * lowest tile lying on the table, with the most joins. Pinning it means a pull
   * folds the tile on its hinge or pops it off, instead of dragging the whole
   * build across the table (long-press moves the whole build).
   */
  private pickAnchor(heldId: number): number | null {
    let best: number | null = null;
    let bestScore = -Infinity;
    for (const id of this.tiles.graph.component(heldId)) {
      if (id === heldId) continue;
      const b = this.bodies.get(id);
      if (!b) continue;
      const low = minY(b.tile.shape, { pos: b.tile.targetPos, quat: b.tile.targetQuat });
      if (low > 0.15) continue; // not resting on the table
      const flat = Math.abs(new THREE.Vector3(0, 0, 1).applyQuaternion(b.tile.targetQuat).y) > 0.9;
      const score = (flat ? 10 : 0) + this.tiles.graph.connectionsOf(id).length - b.tile.targetPos.y;
      if (score > bestScore) {
        bestScore = score;
        best = id;
      }
    }
    return best;
  }

  setPointTarget(p: THREE.Vector3): void {
    if (this.hold?.kind === 'point') {
      this.hold.target.copy(p);
      this.hold.hand.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z });
    }
  }

  /** Lift a whole structure rigidly, following `setGroupTarget` (position of the grabbed tile). */
  holdGroup(grabbed: Tile, ids: number[]): void {
    this.release();
    const base = grabbed.targetPos.clone();
    const offsets: HoldGroup['offsets'] = [];
    let minOffsetY = 0;
    const live: number[] = [];
    for (const id of ids) {
      const b = this.bodies.get(id);
      if (!b) continue;
      this.unpin(id);
      live.push(id);
      offsets.push({ pos: b.tile.targetPos.clone().sub(base), quat: b.tile.targetQuat.clone() });
      minOffsetY = Math.min(minOffsetY, minY(b.tile.shape, { pos: b.tile.targetPos, quat: b.tile.targetQuat }) - base.y);
      b.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
      setGroups(b, GROUPS_HELD);
    }
    this.hold = { kind: 'group', ids: live, offsets, pos: base, minOffsetY };
  }

  setGroupTarget(p: THREE.Vector3): void {
    if (this.hold?.kind !== 'group') return;
    this.hold.pos.copy(p);
    this.hold.pos.y = Math.max(this.hold.pos.y, -this.hold.minOffsetY + 0.02);
  }

  /** True if the held structure tile was just pulled off (its hinges broke). */
  tornOff = false;

  release(): void {
    const h = this.hold;
    if (!h) return;
    this.hold = null;
    if (h.kind === 'point') {
      this.world.removeImpulseJoint(h.spring, true);
      this.world.removeRigidBody(h.hand);
      const a = h.anchor === null || this.pinned.has(h.anchor) ? undefined : this.bodies.get(h.anchor);
      if (a) {
        a.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
        a.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        a.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        a.prevVel.set(0, 0, 0);
      }
    }
    const ids = h.kind === 'group' ? h.ids : [h.id];
    for (const id of ids) {
      const b = this.bodies.get(id);
      if (!b) continue;
      b.body.resetForces(true);
      if (h.kind === 'group') b.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      setGroups(b, GROUPS_TILE);
      // Don't fling: cap release speed.
      const lv = b.body.linvel();
      const s = Math.hypot(lv.x, lv.y, lv.z);
      if (s > 3) b.body.setLinvel({ x: (lv.x / s) * 3, y: (lv.y / s) * 3, z: (lv.z / s) * 3 }, true);
      b.body.wakeUp();
      // Letting go changes velocity abruptly; that is not a knock.
      const v = b.body.linvel();
      b.prevVel.set(v.x, v.y, v.z);
    }
  }

  private applyHold(dt: number): void {
    const h = this.hold;
    if (!h) return;
    if (h.kind === 'free') {
      const b = this.bodies.get(h.id);
      if (!b) return;
      const p = b.body.translation();
      v1.set(h.pos.x - p.x, h.pos.y - p.y, h.pos.z - p.z).divideScalar(PHYSICS.holdTau);
      if (v1.length() > PHYSICS.holdMaxSpeed) v1.setLength(PHYSICS.holdMaxSpeed);
      b.body.setLinvel(v1, true);
      // Orientation: angular velocity along the shortest rotation to the target.
      q1.copy(h.quat).multiply(q2.copy(toQ(b.body.rotation())).invert());
      if (q1.w < 0) q1.set(-q1.x, -q1.y, -q1.z, -q1.w);
      const angle = 2 * Math.acos(Math.min(1, q1.w));
      const s = Math.sqrt(Math.max(1e-9, 1 - q1.w * q1.w));
      v2.set(q1.x / s, q1.y / s, q1.z / s).multiplyScalar(angle < 1e-4 ? 0 : angle / (PHYSICS.holdTau * 1.5));
      b.body.setAngvel(v2, true);
    } else if (h.kind === 'point') {
      const b = this.bodies.get(h.id);
      if (!b) return;
      const pos = toV(b.body.translation());
      const rot = toQ(b.body.rotation());
      const point = v1.copy(h.localPoint).applyQuaternion(rot).add(pos);
      // The spring joint does the pulling. Pulled hard: pop off its neighbours.
      const dist = h.target.distanceTo(point);
      h.stretchTime = dist > PHYSICS.tearStretch ? h.stretchTime + dt : 0;
      if (h.stretchTime > PHYSICS.tearTime && this.tiles.graph.connectionsOf(h.id).length) {
        const removed = this.tiles.graph.disconnectTile(h.id);
        this.events.emit('unsnap', { tileId: h.id, joints: removed.length, position: point.clone() });
        this.tornOff = true;
      }
    } else {
      h.ids.forEach((id, i) => {
        const b = this.bodies.get(id);
        const o = h.offsets[i];
        if (!b || !o) return;
        const cur = b.body.translation();
        // Ease toward the target to keep motion smooth.
        const k = 1 - Math.exp(-dt / 0.05);
        b.body.setNextKinematicTranslation({
          x: cur.x + (h.pos.x + o.pos.x - cur.x) * k,
          y: cur.y + (h.pos.y + o.pos.y - cur.y) * k,
          z: cur.z + (h.pos.z + o.pos.z - cur.z) * k,
        });
        b.body.setNextKinematicRotation(o.quat);
      });
    }
  }

  /**
   * Builds that have barely moved since the last check are put to sleep. The
   * solver leaves a tiny buzz in loaded joints that would otherwise make a
   * resting build creep across the table; real tiles just sit still.
   */
  /**
   * Shake the table for `duration` seconds. `strength` 0..1 sets how hard.
   * Worked in the table's own frame: a shaking table is the same as every
   * tile feeling a sideways push that swings back and forth (−m·a of the
   * table). Friction does the rest, so wide, joined builds ride it out and
   * tall, loose ones topple. (A moving kinematic table let resting tiles drop
   * through it now and then; this way the table never moves.)
   */
  quake(strength: number, duration: number = QUAKE.duration): void {
    const s = Math.min(1, Math.max(0, strength));
    this.quakeState = { t: 0, duration, accel: QUAKE.minAccel + (QUAKE.maxAccel - QUAKE.minAccel) * s, phase: Math.random() * Math.PI * 2 };
    this.release();
    for (const b of this.bodies.values()) b.body.wakeUp();
    const ticks = Math.round((duration + QUAKE.calmAfter) * 60);
    this.attractPausedUntil = Math.max(this.attractPausedUntil, this.tick + ticks);
    this.quakeQuietUntil = this.tick + ticks;
    this.pin([]);
  }

  get quaking(): boolean {
    return this.quakeState !== null;
  }

  private moveTable(dt: number): void {
    const q = this.quakeState;
    if (!q) return;
    q.t += dt;
    if (q.t >= q.duration) {
      this.quakeState = null;
      this.quakeOffset.set(0, 0);
      return;
    }
    // Smooth start and stop.
    const ramp = Math.min(1, q.t / QUAKE.rampTime, (q.duration - q.t) / QUAKE.rampTime);
    const w = 2 * Math.PI * QUAKE.frequency;
    const sx = Math.sin(w * q.t + q.phase);
    const sz = 0.65 * Math.sin(w * 1.37 * q.t + q.phase * 0.7 + 1);
    // Table acceleration a = −A·sin(ωt) ⇒ its travel is (A/ω²)·sin(ωt): for the camera shake.
    const ax = -q.accel * ramp * sx;
    const az = -q.accel * ramp * sz;
    this.quakeOffset.set((-ax / (w * w)), (-az / (w * w)));
    for (const b of this.extras) b.applyImpulse({ x: -b.mass() * ax * dt, y: 0, z: -b.mass() * az * dt }, true);
    for (const b of this.bodies.values()) {
      if (!b.body.isDynamic()) continue;
      b.body.applyImpulse({ x: -b.mass * ax * dt, y: 0, z: -b.mass * az * dt }, true);
    }
  }

  private settle(): void {
    const held = new Set<number>();
    if (this.hold) for (const id of this.hold.kind === 'group' ? this.hold.ids : [this.hold.id]) held.add(id);
    const quiet = new Set<number>();
    for (const [id, b] of this.bodies) {
      const p = b.body.translation();
      const r = b.body.rotation();
      q1.set(r.x, r.y, r.z, r.w);
      const moved = b.settlePos.distanceTo(v1.set(p.x, p.y, p.z));
      const turned = b.settleQuat.angleTo(q1);
      b.settlePos.copy(v1);
      b.settleQuat.copy(q1);
      if (b.body.isSleeping() || (moved < PHYSICS.settleDistance && turned < PHYSICS.settleAngle && !held.has(id))) quiet.add(id);
    }
    const done = new Set<number>();
    for (const id of quiet) {
      if (done.has(id)) continue;
      const group = this.tiles.graph.component(id);
      let still = true;
      for (const t of group) {
        done.add(t);
        if (!quiet.has(t)) still = false;
      }
      if (!still) continue;
      for (const t of group) {
        const b = this.bodies.get(t);
        if (b && !b.body.isSleeping()) b.body.sleep();
      }
    }
  }

  /**
   * A build sleeps and wakes as one: if anything woke one of its tiles, wake the
   * rest too, or a hinge to a sleeping (frozen) tile gets torn apart.
   */
  private wakeWholeBuilds(): void {
    for (let pass = 0, changed = true; changed && pass < 8; pass++) {
      changed = false;
      for (const h of this.hinges.values()) {
        const sa = h.a.isSleeping();
        const sb = h.b.isSleeping();
        if (sa === sb) continue;
        if (sa && h.a.isDynamic()) h.a.wakeUp();
        if (sb && h.b.isDynamic()) h.b.wakeUp();
        changed = true;
      }
    }
  }

  private structureMass(id: number): number {
    let m = 0;
    for (const t of this.tiles.graph.component(id)) m += this.bodies.get(t)?.mass ?? 0;
    return m;
  }

  /** Is there room for a character to stand with its feet here? */
  isClear(feet: THREE.Vector3, radius: number, height: number, except: RAPIER.RigidBody): boolean {
    const shape = new RAPIER.Capsule(height / 2 - radius, radius);
    const at = { x: feet.x, y: feet.y + height / 2 + 0.03, z: feet.z };
    return this.world.intersectionWithShape(at, { x: 0, y: 0, z: 0, w: 1 }, shape, undefined, GROUPS_PERSON, undefined, except) === null;
  }

  // ---------- Wheels ----------

  /** Wheel bases driving right now: which way along their length, and how much longer. */
  private readonly driving = new Map<number, { dir: 1 | -1; left: number }>();

  /** Wheel bases in the same build as this tile. */
  wheelsOf(id: number): number[] {
    return [...this.tiles.graph.component(id)].filter((i) => this.tiles.get(i)?.shape === 'wheels');
  }

  /** Drive the build this tile belongs to. Turns back if the table's edge is close. */
  drive(id: number): boolean {
    const bases = this.convoy(this.wheelsOf(id).filter((i) => this.rolling(this.bodies.get(i))));
    const first = this.bodies.get(bases[0] ?? -1);
    if (!first) return false;
    const f = this.forward(first);
    const p = first.body.translation();
    // Which way has more table left?
    const ahead = p.x * f.x + p.z * f.z;
    const room = Math.sqrt(Math.max(0, (WORLD.tableRadius - DRIVE.edgeGap) ** 2 - (p.x * p.x + p.z * p.z) + ahead * ahead));
    const dir = room - ahead < 3 ? -1 : 1;
    for (const i of bases) {
      const b = this.bodies.get(i);
      if (!b) continue;
      const same = this.forward(b).dot(f) >= 0 ? 1 : -1;
      this.driving.set(i, { dir: (dir * same) as 1 | -1, left: DRIVE.seconds });
    }
    for (const b of bases) for (const i of this.tiles.graph.component(b)) this.bodies.get(i)?.body.wakeUp();
    return true;
  }

  /** The tile at the front of whatever is driving right now. */
  get leader(): Tile | null {
    const id = this.driving.keys().next().value;
    return id === undefined ? null : (this.bodies.get(id)?.tile ?? null);
  }

  /** These wheel bases and any others lined up bumper to bumper with them (a train and its wagons). */
  private convoy(bases: number[]): number[] {
    const out = [...bases];
    for (const id of out) {
      const b = this.bodies.get(id);
      if (!b) continue;
      const f = this.forward(b);
      const p = b.body.translation();
      for (const [k, o] of this.bodies) {
        if (out.includes(k) || !this.rolling(o) || Math.abs(this.forward(o).dot(f)) < 0.95) continue;
        const q = o.body.translation();
        const dx = q.x - p.x;
        const dz = q.z - p.z;
        // Two units from middle to middle is touching.
        if (Math.abs(dx * f.x + dz * f.z) < 2.5 && Math.abs(dz * f.x - dx * f.z) < 0.35) out.push(k);
      }
    }
    return out;
  }

  /** The way a wheel base rolls, level with the table. */
  private forward(b: Body): THREE.Vector3 {
    return new THREE.Vector3(0, 1, 0).applyQuaternion(toQ(b.body.rotation())).setY(0).normalize();
  }

  /** On its wheels, on (or just above) something, and free to move. */
  private rolling(b: Body | undefined): b is Body {
    if (!b || !b.body.isDynamic() || b.wheels.length === 0) return false;
    const up = v1.set(0, 0, 1).applyQuaternion(toQ(b.body.rotation())).y;
    return up > 0.8 && b.body.translation().y < 0.5;
  }

  /**
   * Wheels: roll freely along the base, never sideways. Worked out as one speed
   * change for the whole build, so joined walls are carried along instead of
   * being dragged by their hinges.
   */
  private rollWheels(dt: number): void {
    for (const [id, b] of this.bodies) {
      if (b.wheels.length === 0) continue;
      const d = this.driving.get(id);
      if (d && (d.left -= dt) <= 0) this.driving.delete(id);
      if (b.body.isSleeping() || !this.rolling(b)) continue;
      const group = [...this.tiles.graph.component(id)].map((i) => this.bodies.get(i)).filter((g): g is Body => !!g && g.body.isDynamic());
      const bases = group.filter((g) => this.rolling(g)).length;
      const f = this.forward(b);
      const lv = b.body.linvel();
      const along = lv.x * f.x + lv.z * f.z;
      const side = -lv.x * f.z + lv.z * f.x;
      let want = 0;
      let rate: number = DRIVE.rollDrag;
      if (d) {
        const p = b.body.translation();
        const outward = (p.x * f.x + p.z * f.z) * d.dir > 0;
        const edge = outward && Math.hypot(p.x, p.z) > WORLD.tableRadius - DRIVE.edgeGap;
        want = edge ? 0 : d.dir * DRIVE.speed;
        rate = edge ? DRIVE.brake : DRIVE.accel;
      }
      const dAlong = Math.max(-rate * dt, Math.min(rate * dt, want - along)) / bases;
      const dSide = (-side * Math.min(1, DRIVE.sideGrip * dt)) / bases;
      const dx = f.x * dAlong - f.z * dSide;
      const dz = f.z * dAlong + f.x * dSide;
      for (const g of group) {
        const v = g.body.linvel();
        g.body.setLinvel({ x: v.x + dx, y: v.y, z: v.z + dz }, false);
      }
      // Two axles keep it pointing the same way.
      const w = b.body.angvel();
      b.body.setAngvel({ x: w.x, y: w.y * (1 - Math.min(1, 6 * dt)), z: w.z }, false);
    }
  }

  // ---------- Actions ----------

  /** Knock everything down: outward + upward kicks and most hinges popped. */
  crash(): void {
    const all = [...this.bodies.values()];
    for (const b of this.extras) {
      const p = b.translation();
      const a = Math.random() * Math.PI * 2;
      const out = Math.hypot(p.x, p.z) > WORLD.tableRadius * 0.7 ? -0.2 : 1;
      b.setLinvel({ x: Math.cos(a) * 4 * out, y: 12 + Math.random() * 6, z: Math.sin(a) * 4 * out }, true);
    }
    if (!all.length) return;
    this.release();
    this.attractPausedUntil = this.tick + Math.round(PHYSICS.crashAttractPause * 60);
    this.pin([]);
    const c = new THREE.Vector3();
    for (const b of all) c.add(b.tile.targetPos);
    c.divideScalar(all.length);
    const breaks: Connection[] = [];
    this.tiles.graph.forEach((conn) => {
      if (Math.random() < PHYSICS.crashBreakChance) breaks.push(conn);
    });
    for (const conn of breaks) this.breakConnection(conn, this.bodies.get(conn.a)?.tile.targetPos ?? c);
    for (const b of all) {
      const p = b.tile.targetPos;
      v1.set(p.x - c.x, 0, p.z - c.z);
      if (v1.lengthSq() < 1e-4) v1.set(Math.random() - 0.5, 0, Math.random() - 0.5);
      v1.normalize().multiplyScalar(PHYSICS.crashSpread * (0.6 + Math.random() * 0.8));
      v1.y = PHYSICS.crashLift * (0.7 + Math.random() * 0.6);
      v1.multiplyScalar(b.mass);
      b.body.applyImpulse(v1, true);
      v2.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(b.mass * 0.15);
      b.body.applyTorqueImpulse(v2, true);
    }
  }

  // ---------- Step ----------

  /** Sound cues, refreshed every tick: loudest sliding, and hinge folding while dragging. */
  readonly cues = {
    slide: 0,
    slidePos: new THREE.Vector3(),
    fold: 0,
    foldPos: new THREE.Vector3(),
  };

  /** Detect knocks (sudden velocity changes beyond gravity) and sliding, for sound. */
  private listen(): void {
    const dt = 1 / 60;
    const held = new Set(this.holdIds());
    let slide = 0;
    let knocks = 0;
    const maxKnocks = Math.max(1, Math.round(AUDIO.knockGlobalPerSecond / 60 + Math.random()));
    for (const b of this.bodies.values()) {
      const v = b.body.linvel();
      if (held.has(b.tile.id) || b.body.isSleeping() || b.body.isKinematic()) {
        b.prevVel.set(v.x, v.y, v.z);
        continue;
      }
      // Velocity change not explained by gravity = something hit it.
      const dv = Math.hypot(v.x - b.prevVel.x, v.y - (b.prevVel.y - PHYSICS.gravity * dt), v.z - b.prevVel.z);
      if (dv > AUDIO.knockMinDv && this.tick >= b.knockUntil && knocks < maxKnocks) {
        knocks++;
        b.knockUntil = this.tick + Math.round(AUDIO.knockTileCooldown * 60);
        const strength = Math.min(1, (dv - AUDIO.knockMinDv) / (AUDIO.knockFullDv - AUDIO.knockMinDv));
        this.events.emit('impact', { tileId: b.tile.id, strength, position: b.tile.targetPos.clone() });
      }
      b.prevVel.set(v.x, v.y, v.z);
      // Sliding on the table: low, nearly flat, moving sideways.
      const p = b.body.translation();
      const h = Math.hypot(v.x, v.z);
      if (p.y < 0.2 && Math.abs(v.y) < 1 && h > slide) {
        slide = h;
        this.cues.slidePos.set(p.x, p.y, p.z);
      }
    }
    this.cues.slide = slide;

    // Folding a hinge by hand: how fast the held tile is turning.
    let fold = 0;
    const h = this.hold;
    if (h?.kind === 'point' && this.tiles.graph.connectionsOf(h.id).length > 0) {
      const b = this.bodies.get(h.id);
      if (b) {
        const w = b.body.angvel();
        fold = Math.hypot(w.x, w.y, w.z);
        this.cues.foldPos.copy(b.tile.targetPos);
      }
    }
    this.cues.fold = fold;
  }

  step(): void {
    const t0 = performance.now();
    this.stepInner();
    this.stepMs += (performance.now() - t0 - this.stepMs) * 0.1;
  }

  private stepInner(): void {
    this.syncHinges();
    for (let i = 0; i < PHYSICS.substeps; i++) {
      this.moveTable(this.subDt);
      this.applyHold(this.subDt);
      this.wakeWholeBuilds();
      this.rollWheels(this.subDt);
      this.world.step();
    }
    this.checkBreaks();
    this.updateHingeDetents();
    this.listen();
    if (++this.tick % 4 === 0 && this.tick > this.attractPausedUntil) this.attractFreeTiles();
    if (this.tick % PHYSICS.settleTicks === 0 && this.tick > this.quakeQuietUntil) this.settle();

    const fallen: Tile[] = [];
    for (const b of this.bodies.values()) {
      let p = b.body.translation();
      // Squeezed through the table top (a hard push into a tile on it): put it back on top.
      if (p.y < PHYSICS.sunkY && p.y > -WORLD.tableThickness * 3 && Math.hypot(p.x, p.z) < WORLD.tableRadius - 0.5) {
        b.body.setTranslation({ x: p.x, y: 0.3, z: p.z }, true);
        b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        p = b.body.translation();
      }
      const r = b.body.rotation();
      b.tile.setPhysicsPose(p.x, p.y, p.z, r.x, r.y, r.z, r.w);
      if (p.y < PHYSICS.fallLimitY) fallen.push(b.tile);
    }
    for (const t of fallen) this.tiles.remove(t);
  }
}
