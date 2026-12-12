import * as THREE from 'three';
import { CAMERA, STAGE_PLAY } from '../config';
import { closedShapeName } from '../snap/closedShape';
import { segmentsOf } from '../snap/edges';
import { COLOR_BY_ID, type ColorId } from '../tiles/palette';
import { SHAPES, WHEEL, WHEEL_SPOTS, offsetPolygon, type Vec2 } from '../tiles/shapes';
import { FLAT, type TileManager } from '../tiles/TileManager';
import type { Tile } from '../tiles/Tile';
import { coversSlot, extent, fitPose, type Slot, type XZ } from './layout';
import type { StageDef } from './stages';
import { exact, stillNeeded, tally, tooMany, type RecipeRow } from './recipe';
import { dist, joints, onTable, pieceCorners, pieceNormal, touchesTable, type ModelPiece, type V3 } from './models';
import { RIVER, nextPlank } from './bridges';
import { boatFits, bothBanks, findCrossing, heightAt, missingLeg, type Crossing } from './crossing';
import { CrossingScene } from './CrossingScene';
import { ShadowScene } from './ShadowScene';
import { SAME, TURNS, alike, casterAt, clear, makes, mixed, nearest, seeAll, shadowOf, standFor, waitingSpot, type Caster } from './shadows';

const AX_X = new THREE.Vector3(1, 0, 0);
const AX_Y = new THREE.Vector3(0, 1, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);
const tmpV = new THREE.Vector3();

/** Orientation of a flat tile that covers `slot` (Three.js quaternion), and its centre. */
export function slotPose(slot: Slot): { pos: THREE.Vector3; quat: THREE.Quaternion } | null {
  const f = fitPose(slot);
  if (!f) return null;
  const quat = new THREE.Quaternion().setFromAxisAngle(AX_Y, f.yaw).multiply(FLAT);
  if (f.flip) quat.multiply(new THREE.Quaternion().setFromAxisAngle(AX_X, Math.PI));
  return { pos: new THREE.Vector3(f.x, 0, f.z), quat };
}

/** A tile's corners in the world, at its current (physics) pose. */
function corners3(t: Tile): THREE.Vector3[] {
  return SHAPES[t.shape].polygon.map((p) => new THREE.Vector3(p.x, p.y, 0).applyQuaternion(t.targetQuat).add(t.targetPos));
}

function lyingFlat(t: Tile): boolean {
  return Math.abs(t.normalAt(t.targetQuat, tmpV).y) > 0.85 && t.targetPos.y < 0.5;
}

export interface StageStatus {
  /** 0..1 how far along. */
  progress: number;
  /** Label for the goal pill, e.g. "3 / 5". */
  label: string;
  complete: boolean;
  bonus: boolean;
  /** Quake stages: the build meets the goal and is ready for the quake. */
  ready: boolean;
  /** The road reaches across, but only one end of it stands on something. */
  needsLeg?: boolean;
  /** Two shadow colours that overlap, and the colour they make together. */
  mix?: [ColorId, ColorId, ColorId] | null;
  /** Counting stages: each colour asked for, and how many are on the table. */
  recipe?: RecipeRow[];
}

/** Ghost outline of one slot: soft fill + border, lying on the table. */
class SlotGhost {
  readonly group = new THREE.Group();
  private readonly fill: THREE.MeshBasicMaterial;
  private readonly border: THREE.MeshBasicMaterial;
  private filled = 0;
  private pulse = 0;

  constructor(
    readonly slot: Slot,
    style: 'goal' | 'hint' | 'secret',
  ) {
    // A secret outline keeps its colour to itself until a hint.
    const color = new THREE.Color(style === 'secret' ? '#9aa5b8' : COLOR_BY_ID[slot.color].hex);
    // Picture (x, -z) in the XY plane, then laid onto the table (y up).
    let pts: Vec2[] = slot.pts.map(([x, z]) => ({ x, y: -z }));
    let area = 0;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length] as Vec2;
      area += p.x * q.y - q.x * p.y;
    });
    if (area < 0) pts = [...pts].reverse();
    const shape = (poly: Vec2[]): THREE.Shape => new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, p.y)));
    const inner = offsetPolygon(pts, -0.05);
    this.fill = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: style === 'hint' ? 0.16 : 0.3,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.border = new THREE.MeshBasicMaterial({
      color: style === 'hint' ? new THREE.Color('#8a94a6') : color.clone().multiplyScalar(0.75),
      transparent: true,
      opacity: style === 'hint' ? 0.6 : 0.95,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const ring = shape(offsetPolygon(pts, 0.02));
    ring.holes.push(new THREE.Path(inner.map((p) => new THREE.Vector2(p.x, p.y)).reverse()));
    const fillMesh = new THREE.Mesh(new THREE.ShapeGeometry(shape(inner)), this.fill);
    const borderMesh = new THREE.Mesh(new THREE.ShapeGeometry(ring), this.border);
    for (const m of [fillMesh, borderMesh]) {
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 1;
      m.raycast = () => {};
      this.group.add(m);
    }
    this.group.position.y = 0.004;
  }

  setFilled(on: boolean): void {
    this.filled = on ? 1 : 0;
  }

  flash(color: ColorId = this.slot.color): void {
    this.pulse = STAGE_PLAY.hintPulseSec;
    this.fill.color.set(COLOR_BY_ID[color].hex);
  }

  update(dt: number, time: number, goal: boolean): void {
    this.pulse = Math.max(0, this.pulse - dt);
    const glow = this.pulse > 0 ? 0.5 + 0.5 * Math.sin(time * 9) : 0;
    const baseFill = goal ? 0.3 : 0.16;
    const wantFill = this.filled ? 0 : baseFill + glow * 0.45;
    const wantBorder = this.filled ? 0.1 : (goal ? 0.95 : 0.6);
    const k = Math.min(1, dt * 8);
    this.fill.opacity += (wantFill - this.fill.opacity) * k;
    this.border.opacity += (wantBorder - this.border.opacity) * k;
    const s = 1 + glow * 0.06;
    this.group.scale.set(s, 1, s);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.fill.dispose();
    this.border.dispose();
  }
}

/** The mirror half of a picture: a pale panel with a dashed line where the picture turns over. */
class MirrorPanel {
  readonly group = new THREE.Group();
  private readonly mats: THREE.MeshBasicMaterial[] = [];

  constructor(slots: Slot[], across: 'side' | 'water') {
    const e = extent(slots);
    const along = (across === 'side' ? e.d : e.w) + 0.9;
    const out = (across === 'side' ? e.w : e.d) / 2 + 0.45;
    // Pictures aren't always centred along the line.
    const mid = slots.flatMap((s) => s.pts.map((p) => p[across === 'side' ? 1 : 0]));
    const c = (Math.min(...mid) + Math.max(...mid)) / 2;
    const add = (w: number, d: number, off: number, at: number, color: string, opacity: number, y: number): void => {
      const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
      this.mats.push(m);
      const mesh = new THREE.Mesh(across === 'side' ? new THREE.PlaneGeometry(w, d) : new THREE.PlaneGeometry(d, w), m);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(across === 'side' ? off : at, y, across === 'side' ? at : off);
      mesh.raycast = () => {};
      this.group.add(mesh);
    };
    add(out, along, out / 2, c, across === 'side' ? '#8fd8ec' : '#5fb4f0', 0.26, 0.002);
    const n = Math.round(along / 0.3);
    for (let i = 0; i < n; i++) add(0.05, (along / n) * 0.6, 0, c - along / 2 + ((i + 0.5) * along) / n, '#2a9fc0', 0.9, 0.003);
  }

  dispose(): void {
    for (const o of this.group.children) if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
    for (const m of this.mats) m.dispose();
  }
}

/** How close (units) a tile's corners must be to a model piece's to fill it (a little sag is fine). */
const MODEL_TOLERANCE = 0.3;

/** Pose of a tile that fills a model piece. */
export function piecePose(p: ModelPiece): { pos: THREE.Vector3; quat: THREE.Quaternion } {
  const u = new THREE.Vector3(...p.u);
  const v = new THREE.Vector3(...p.v);
  const n = new THREE.Vector3(...pieceNormal(p));
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, v, n));
  return { pos: new THREE.Vector3(...p.pos), quat };
}

/** Every corner of the piece has a tile corner close by. */
function matchesPiece(p: ModelPiece, corners: V3[], tol: number): boolean {
  return pieceCorners(p).every((c) => corners.some((k) => dist(c, k) < tol));
}

/** See-through tile of a 3D model: soft fill and a border, at the piece's exact pose. */
class PieceGhost {
  readonly group = new THREE.Group();
  private readonly fill: THREE.MeshBasicMaterial;
  private readonly border: THREE.MeshBasicMaterial;
  private filled = 0;
  private pulse = 0;

  constructor(readonly piece: ModelPiece) {
    const color = new THREE.Color(COLOR_BY_ID[piece.color].hex);
    const pts = SHAPES[piece.shape].polygon;
    const shape = (poly: Vec2[]): THREE.Shape => new THREE.Shape(poly.map((q) => new THREE.Vector2(q.x, q.y)));
    const inner = offsetPolygon(pts, -0.05);
    this.fill = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
    this.border = new THREE.MeshBasicMaterial({
      color: color.clone().multiplyScalar(0.7),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = shape(offsetPolygon(pts, 0.02));
    ring.holes.push(new THREE.Path(inner.map((q) => new THREE.Vector2(q.x, q.y)).reverse()));
    for (const [geo, mat] of [
      [new THREE.ShapeGeometry(shape(inner)), this.fill],
      [new THREE.ShapeGeometry(ring), this.border],
    ] as const) {
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 2;
      m.raycast = () => {};
      this.group.add(m);
    }
    if (piece.shape === 'wheels') {
      const geo = new THREE.RingGeometry(WHEEL.radius * 0.55, WHEEL.radius, 24).rotateY(Math.PI / 2);
      for (const w of WHEEL_SPOTS) {
        const m = new THREE.Mesh(geo, this.border);
        m.position.set(w.x, w.y, WHEEL.axleZ);
        m.renderOrder = 2;
        m.raycast = () => {};
        this.group.add(m);
      }
    }
    const pose = piecePose(piece);
    this.group.position.copy(pose.pos);
    this.group.quaternion.copy(pose.quat);
    // Flat pieces sit just above the table so they don't flicker into it.
    if (onTable(piece) && piece.shape !== 'wheels') this.group.position.y = 0.006;
  }

  setFilled(on: boolean): void {
    this.filled = on ? 1 : 0;
  }

  flash(): void {
    this.pulse = STAGE_PLAY.hintPulseSec;
  }

  update(dt: number, time: number): void {
    this.pulse = Math.max(0, this.pulse - dt);
    const glow = this.pulse > 0 ? 0.5 + 0.5 * Math.sin(time * 9) : 0;
    const wantFill = this.filled ? 0 : 0.28 + glow * 0.45;
    const wantBorder = this.filled ? 0 : 0.95;
    const k = Math.min(1, dt * 8);
    this.fill.opacity += (wantFill - this.fill.opacity) * k;
    this.border.opacity += (wantBorder - this.border.opacity) * k;
    this.group.visible = this.border.opacity > 0.02;
    const s = 1 + glow * 0.06;
    this.group.scale.set(s, s, s);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.fill.dispose();
    this.border.dispose();
  }
}

function starSprite(emoji: string, size: number): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.font = '96px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(emoji, 64, 70);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(size, size, size);
  return s;
}

/** Height marker: a slowly turning ring with a star on it. */
class HeightRing {
  readonly group = new THREE.Group();
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly baseColor: THREE.Color;
  private reached = 0;

  constructor(height: number, radius: number, color: string, emoji: string) {
    this.baseColor = new THREE.Color(color);
    this.mat = new THREE.MeshBasicMaterial({ color: this.baseColor.clone(), transparent: true, opacity: 0.85, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.035, 8, 96), this.mat);
    ring.rotation.x = Math.PI / 2;
    ring.raycast = () => {};
    const star = starSprite(emoji, 0.75);
    star.position.set(radius, 0, 0);
    star.raycast = () => {};
    this.group.add(ring, star);
    this.group.position.y = height;
  }

  setReached(on: boolean): void {
    this.reached = on ? 1 : 0;
  }

  update(dt: number): void {
    this.group.rotation.y += dt * 0.5;
    const want = this.reached ? new THREE.Color('#2fd35a') : this.baseColor;
    this.mat.color.lerp(want, Math.min(1, dt * 6));
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.Sprite) {
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    this.mat.dispose();
  }
}

/**
 * Runs one stage in the 3D world: puts out its tiles and outlines, checks the
 * goal, and works out the stars.
 */
export class StageRunner {
  readonly group = new THREE.Group();
  private ghosts: SlotGhost[] = [];
  private pieceGhosts: PieceGhost[] = [];
  private hintGhosts: SlotGhost[] = [];
  private rings: HeightRing[] = [];
  private mirror: MirrorPanel | null = null;
  private crossing: CrossingScene | null = null;
  private theatre: ShadowScene | null = null;
  private time = 0;
  /** A tile came apart during the stage (fold bonus is for careful folding). */
  unsnapped = false;
  hintUsed = false;
  private recipe: RecipeRow[] | null = null;
  /** Counting stages: there was one too many of a colour at some point. */
  private overCounted = false;
  private goodFor = 0;
  private lastStatus: StageStatus = { progress: 0, label: '', complete: false, bonus: false, ready: false };

  constructor(
    scene: THREE.Scene,
    readonly stage: StageDef,
    private readonly tiles: TileManager,
  ) {
    this.group.name = 'stage';
    scene.add(this.group);
    const g = stage.goal;
    if (g.kind === 'pattern') {
      this.ghosts = g.slots.map((s, i) => new SlotGhost(s, (g.mirror || g.count) && i >= (g.given ?? 0) ? 'secret' : 'goal'));
      if (g.mirror) {
        this.mirror = new MirrorPanel(g.slots, g.mirror);
        this.group.add(this.mirror.group);
      }
      for (const gh of this.ghosts) this.group.add(gh.group);
    } else if (g.kind === 'model') {
      this.pieceGhosts = g.pieces.map((p) => new PieceGhost(p));
      for (const gh of this.pieceGhosts) this.group.add(gh.group);
    } else if (g.kind === 'shadow') {
      this.theatre = new ShadowScene(g.picture, !!g.secret);
      this.group.add(this.theatre.group);
    } else if (g.kind === 'tower') {
      this.rings = [new HeightRing(g.height, 1.7, '#ffb21c', '⭐'), new HeightRing(g.bonus, 1.35, '#9fb3c8', '🌟')];
      for (const r of this.rings) this.group.add(r.group);
    } else if (g.kind === 'quake' && g.height) {
      this.rings = [new HeightRing(g.height, 1.7, '#ff6a3d', '⭐')];
      for (const r of this.rings) this.group.add(r.group);
    }
    const c = this.crossingGoal;
    if (c) {
      // Wait clear of whatever gets built.
      const along = c.way === 'over' ? 0 : 2;
      const out = Math.max(0, ...this.modelPieces().flatMap(pieceCorners).map((p) => Math.abs(p[along])));
      this.crossing = new CrossingScene(c, Math.max(out, RIVER + 0.4) + (c.way === 'over' ? 0.5 : 0.9));
      this.group.add(this.crossing.group);
    }
  }

  /** Somebody is waiting to get across. */
  get crossingGoal(): Crossing | null {
    const g = this.stage.goal;
    return g.kind === 'bridge' ? g.crossing : g.kind === 'model' ? (g.crossing ?? null) : null;
  }

  private modelPieces(): ModelPiece[] {
    const g = this.stage.goal;
    return g.kind === 'model' ? g.pieces : g.kind === 'bridge' ? g.given : [];
  }

  private tilePolys(): V3[][] {
    return this.tiles.all().map((t) => corners3(t).map((c): V3 => [c.x, c.y, c.z]));
  }

  /** The bridge is done: off they go. False if there is no way across after all. */
  startCrossing(onArrive: () => void): boolean {
    const c = this.crossingGoal;
    if (!c || !this.crossing) return false;
    const polys = this.tilePolys();
    const path = c.way === 'over' ? findCrossing(polys, this.crossing.reach).path : null;
    if (c.way === 'over' && !path) return false;
    this.crossing.go(path, !!c.boat && boatFits(polys), onArrive);
    return true;
  }

  /**
   * Tiles to keep exactly where they are: pieces of a bridge that isn't finished
   * (half an arch can't stand), and the part of a broken bridge that was there.
   * The child's own bridge is held while it grows, then has to stand by itself.
   */
  pins(): number[] {
    const g = this.stage.goal;
    // Shadow puppets stand still however thin or pointy they are.
    if (g.kind === 'shadow') {
      return this.tiles.all().filter((t) => this.isUp(t)).map((t) => t.id);
    }
    if (!this.crossingGoal) return [];
    const f = this.pieceFills();
    const there = f.flatMap((t) => (t ? [t.id] : []));
    if (g.kind === 'model') return there.length === f.length ? [] : there;
    const polys = this.tilePolys();
    if (bothBanks(polys) && findCrossing(polys, this.crossing?.reach).path) return there;
    const keep = new Set(there);
    const seen = new Set<number>();
    for (const t of this.tiles.all()) {
      if (seen.has(t.id)) continue;
      const build = [...this.tiles.graph.component(t.id)];
      for (const id of build) seen.add(id);
      // Only what is joined and stands on the table: nothing is caught in mid-air.
      const low = Math.min(...build.flatMap((id) => { const m = this.tiles.get(id); return m ? corners3(m).map((c) => c.y) : []; }));
      if (build.length > 1 && low < 0.06) for (const id of build) keep.add(id);
    }
    return [...keep];
  }

  // ---------- Shadow stages ----------

  /** How a tile stands (or would stand) between the lamp and the wall. */
  private casterOf(t: Tile): Caster {
    const x = tmpV.set(1, 0, 0).applyQuaternion(t.targetQuat);
    return casterAt(t.shape, t.color, [t.targetPos.x, t.targetPos.y, t.targetPos.z], Math.atan2(x.y, x.x));
  }

  private standing(c: Caster): { pos: THREE.Vector3; quat: THREE.Quaternion } {
    const s = standFor(c);
    return { pos: new THREE.Vector3(...s.pos), quat: new THREE.Quaternion().setFromAxisAngle(AX_Z, s.angle) };
  }

  /** Which tile makes each piece of the shadow picture. */
  private shadowFills(except?: Tile): (Tile | null)[] {
    const g = this.stage.goal;
    if (g.kind !== 'shadow') return [];
    const used = new Set<number>();
    const all = this.tiles.all().filter((t) => t !== except).map((t) => ({ t, c: this.casterOf(t) }));
    return g.picture.map((p) => {
      const m = all.find(({ t, c }) => !used.has(t.id) && makes(c, p));
      if (m) used.add(m.t.id);
      return m?.t ?? null;
    });
  }

  /**
   * Where a tile let go of (or tapped in the tray) should stand. `made` = it
   * clicked into a piece of the picture.
   */
  standUp(t: Tile, tapped: boolean): { pos: THREE.Vector3; quat: THREE.Quaternion; made: boolean; turnIt?: boolean } | null {
    const g = this.stage.goal;
    if (g.kind !== 'shadow') return null;
    const others = this.tiles.all().filter((o) => o !== t).map((o) => this.casterOf(o));
    if (tapped) return { ...this.standing(waitingSpot(t.shape, t.color, others)), made: false };
    const now = this.casterOf(t);
    const fills = this.shadowFills(t);
    const p = g.picture[nearest(now, g.picture, (k) => !!fills[k])];
    if (p) return { ...this.standing({ ...p, color: t.color }), made: true };
    // In the right place, only the wrong way up?
    const turnIt = TURNS[t.shape].some((_, turn) => nearest({ ...now, turn }, g.picture, (k) => !!fills[k]) >= 0);
    return { ...this.standing(clear(now, others)), made: false, turnIt };
  }

  /** Turn a standing tile to its next way up, keeping it where it is. */
  turn(t: Tile): { pos: THREE.Vector3; quat: THREE.Quaternion } {
    const c = this.casterOf(t);
    return this.standing({ ...c, turn: (c.turn + 1) % TURNS[c.shape].length });
  }

  /** Tiles that have come to rest lying down or crooked (after a crash or undo), to be stood up again. */
  fallen(): Tile[] {
    if (!this.theatre) return [];
    return this.tiles.all().filter((t) => t.targetPos.distanceTo(t.prevPos) < 0.002 && !this.isUp(t));
  }

  /** Standing properly, facing the lamp. */
  private isUp(t: Tile): boolean {
    return t.normalAt(t.targetQuat, tmpV).z > 0.999 && this.standing(this.casterOf(t)).pos.distanceTo(t.targetPos) < 0.02;
  }

  /** The next piece of the shadow picture to make: shown on the wall, with where to stand its tile. */
  flashShadow(): Caster | null {
    const g = this.stage.goal;
    if (g.kind !== 'shadow') return null;
    const i = this.shadowFills().findIndex((t) => !t);
    this.theatre?.flash(i, STAGE_PLAY.hintPulseSec);
    return g.picture[i] ?? null;
  }

  dance(): void {
    this.theatre?.dance();
  }

  /** Where the camera should look for this stage. */
  /** `bars`: how much of the screen's height the bars at the top and bottom cover. */
  framing(bars = { top: 0.14, bottom: 0.16 }): { radius: number; target: THREE.Vector3; phi: number; theta?: number } {
    const g = this.stage.goal;
    if (g.kind === 'tower') return { radius: 8 + g.bonus * 1.1, target: new THREE.Vector3(0, g.bonus * 0.45, 0), phi: Math.PI * 0.4 };
    if (g.kind === 'quake') {
      const h = g.height ?? 1;
      return { radius: 9 + h * 1.2, target: new THREE.Vector3(0, h * 0.4, 0), phi: Math.PI * 0.38 };
    }
    if (g.kind === 'shadow') {
      // Straight on, the whole wall across; high enough to see near from far on the table.
      const aspect = typeof window === 'undefined' ? 1 : window.innerWidth / Math.max(1, window.innerHeight);
      const phi = Math.PI * 0.34;
      const s = seeAll(aspect, THREE.MathUtils.degToRad(CAMERA.fov), phi, 0.9, bars.top, bars.bottom);
      return { radius: s.radius, target: new THREE.Vector3(0, 0.9, s.z), phi };
    }
    if (this.crossing) {
      // From the side, so a hill looks like a hill. On a tall phone a long bridge only fits at a slant.
      const aspect = typeof window === 'undefined' ? 1 : window.innerWidth / Math.max(1, window.innerHeight);
      const over = this.crossingGoal?.way === 'over';
      const slant = aspect < 0.8 && over && this.crossing.reach > 3;
      const theta = slant ? 0.85 : 0.45;
      const long = 2 * this.crossing.reach + 0.5;
      const across = over ? long * Math.cos(theta) + Math.sin(theta) : 2 * Math.cos(theta) + long * Math.sin(theta);
      const radius = Math.min(20, Math.max(7.5, across / (0.7 * Math.min(aspect, 1.1))));
      // Higher up at a slant, or the far ramp is seen edge-on.
      return { radius, target: new THREE.Vector3(0, 0.4, 0), phi: Math.PI * (slant ? 0.26 : this.crossing.reach > 3 ? 0.29 : 0.34), theta };
    }
    if (g.kind === 'model') {
      const cs = g.pieces.flatMap(pieceCorners);
      const lo = [0, 1, 2].map((i) => Math.min(...cs.map((c) => c[i] as number)));
      const hi = [0, 1, 2].map((i) => Math.max(...cs.map((c) => c[i] as number)));
      const size = Math.max((hi[0] ?? 0) - (lo[0] ?? 0), (hi[2] ?? 0) - (lo[2] ?? 0), (hi[1] ?? 0) * 1.5);
      const mid = new THREE.Vector3(((lo[0] ?? 0) + (hi[0] ?? 0)) / 2, (hi[1] ?? 0) * 0.35, ((lo[2] ?? 0) + (hi[2] ?? 0)) / 2);
      // Narrow portrait phones see less from side to side: step back a little more.
      const aspect = typeof window === 'undefined' ? 1 : window.innerWidth / Math.max(1, window.innerHeight);
      const narrow = aspect < 0.8 ? Math.min(1.4, Math.sqrt(0.8 / aspect)) : 1;
      // A three-quarter view so the animal reads as 3D.
      const theta = 0.6;
      const radius = Math.min(20, Math.max(6.5, 4.5 + size * 1.6) * narrow);
      if (narrow > 1) {
        // The button column covers the right edge of a phone: aim a little to the right so the
        // animal sits in the open space on the left.
        mid.addScaledVector(new THREE.Vector3(Math.cos(theta), 0, -Math.sin(theta)), radius * 0.05);
      }
      return { radius, target: mid, phi: Math.PI * 0.3, theta };
    }
    const slots = g.kind === 'pattern' ? g.slots : g.kind === 'fold' ? g.start : g.kind === 'shape' ? g.net : [];
    const e = extent(slots);
    const size = Math.max(e.w, e.d * 1.3);
    // On a phone held upright the width is what runs out: keep wide pictures off the edges.
    const aspect = typeof window === 'undefined' ? 1 : window.innerWidth / Math.max(1, window.innerHeight);
    const fit = g.kind === 'pattern' ? e.w / (0.67 * aspect) : 0;
    return { radius: Math.min(15, Math.max(6.5, 4.5 + size * 1.5, fit)), target: new THREE.Vector3(0, 0.3, 0), phi: g.kind === 'pattern' ? Math.PI * 0.2 : Math.PI * 0.3 };
  }

  /** Tiles the stage starts with (fold nets, half of a mirror picture), placed flat. */
  startTiles(): { slot: Pick<Slot, 'shape' | 'color'>; pos: THREE.Vector3; quat: THREE.Quaternion; exact?: boolean }[] {
    const g = this.stage.goal;
    if (g.kind === 'bridge') return g.given.map((p) => ({ slot: p, ...piecePose(p), exact: true }));
    const start = g.kind === 'fold' ? g.start : g.kind === 'pattern' ? g.slots.slice(0, g.given ?? 0) : [];
    const out: { slot: Slot; pos: THREE.Vector3; quat: THREE.Quaternion }[] = [];
    for (const s of start) {
      const p = slotPose(s);
      if (p) out.push({ slot: s, ...p });
    }
    return out;
  }

  get firstColor(): ColorId | null {
    const g = this.stage.goal;
    if (g.kind === 'model') return g.pieces[0]?.color ?? null;
    if (g.kind === 'shadow') return g.secret ? null : (g.picture[0]?.color ?? null);
    // A mirror picture leaves finding the colour to the child.
    return g.kind === 'pattern' && !g.mirror ? (g.slots[0]?.color ?? null) : null;
  }

  /** Which model pieces are filled, by which tile. */
  private pieceFills(): (Tile | null)[] {
    const pieces = this.modelPieces();
    if (!pieces.length) return [];
    const used = new Set<number>();
    const all = this.tiles.all();
    const cornersOf = new Map<number, V3[]>(all.map((t) => [t.id, corners3(t).map((c) => [c.x, c.y, c.z] as V3)]));
    return pieces.map((p) => {
      const t = all.find((c) => !used.has(c.id) && c.shape === p.shape && matchesPiece(p, cornersOf.get(c.id) ?? [], MODEL_TOLERANCE));
      if (!t) return null;
      used.add(t.id);
      return t;
    });
  }

  /** Resting on the table, or joined to a piece that is already in place. */
  private isHeld(i: number, filled: (Tile | null)[]): boolean {
    const g = this.stage.goal;
    const p = g.kind === 'model' ? g.pieces[i] : undefined;
    if (g.kind !== 'model' || !p) return false;
    return onTable(p) || (!!g.crossing && touchesTable(p)) || g.pieces.some((q, j) => filled[j] && joints(p, q) > 0);
  }

  /**
   * The empty model piece a tile of this shape should go to: one resting on the
   * table or held by a filled neighbour first (so it can't fall), its own colour
   * first, else the earliest in build order.
   */
  private nextPieceFor(shape: string | null, color: ColorId | null, filled: (Tile | null)[]): number {
    const g = this.stage.goal;
    if (g.kind !== 'model') return -1;
    const open = g.pieces.map((p, i) => ({ p, i })).filter(({ p, i }) => !filled[i] && (shape === null || p.shape === shape));
    const held = open.filter(({ i }) => this.isHeld(i, filled));
    const pool = held.length ? held : open;
    return (pool.find(({ p }) => p.color === color) ?? pool[0])?.i ?? -1;
  }

  nextEmptyPiece(): { index: number; piece: ModelPiece } | null {
    const g = this.stage.goal;
    if (g.kind !== 'model') return null;
    const i = this.nextPieceFor(null, null, this.pieceFills());
    const piece = g.pieces[i];
    return piece ? { index: i, piece } : null;
  }

  flashPiece(index: number): void {
    this.pieceGhosts[index]?.flash();
  }

  /** Which outlines are covered, by which tile. */
  private fills(): (Tile | null)[] {
    const g = this.stage.goal;
    if (g.kind !== 'pattern') return [];
    const used = new Set<number>();
    const flat = this.tiles.all().filter(lyingFlat);
    const cornersOf = new Map<number, XZ[]>(flat.map((t) => [t.id, corners3(t).map((v) => [v.x, v.z] as XZ)]));
    return g.slots.map((s) => {
      const t = flat.find((c) => !used.has(c.id) && coversSlot(s, c.shape, cornersOf.get(c.id) ?? [], STAGE_PLAY.slotTolerance));
      if (!t) return null;
      used.add(t.id);
      return t;
    });
  }

  /**
   * An empty outline near this tile that it should click into, if any. A
   * tapped tray piece goes to the first empty outline of its shape, preferring
   * one of its colour.
   */
  fitTarget(t: Tile, anywhere = false): { pos: THREE.Vector3; quat: THREE.Quaternion; exact?: boolean } | null {
    const g = this.stage.goal;
    if (g.kind === 'model') {
      const filled = this.pieceFills();
      if (filled.some((f) => f === t)) return null;
      let i = -1;
      if (anywhere) {
        i = this.nextPieceFor(t.shape, t.color, filled);
      } else {
        // Dropped: the nearest empty piece of its shape, measured across the table.
        // Only where something holds it up (a roof with no walls would fall in).
        let bestD: number = STAGE_PLAY.modelFitRadius;
        g.pieces.forEach((p, k) => {
          if (filled[k] || p.shape !== t.shape || !this.isHeld(k, filled)) return;
          const d = Math.hypot(p.pos[0] - t.targetPos.x, p.pos[2] - t.targetPos.z);
          if (d < bestD) {
            bestD = d;
            i = k;
          }
        });
      }
      const p = g.pieces[i];
      if (!p) return null;
      return { ...piecePose(p), exact: !onTable(p) };
    }
    if (g.kind === 'bridge') {
      const others = this.tiles.all().filter((o) => o !== t).map((o) => corners3(o).map((c): V3 => [c.x, c.y, c.z]));
      // A road with a loose end: a square put near it becomes the leg it needs.
      const leg = t.shape === 'square' ? missingLeg(others, this.crossing?.reach) : null;
      if (leg && (anywhere || Math.hypot(leg.pos[0] - t.targetPos.x, leg.pos[2] - t.targetPos.z) < 1.1)) return { ...piecePose(leg), exact: true };
      if (!anywhere) return null;
      const p = nextPlank(t.shape, g.given.length > 0, (x, y, z) =>
        others.some((poly) => {
          const h = heightAt(poly, x, z);
          return h !== null && Math.abs(h - y) < 0.3;
        }),
      );
      return p && { ...piecePose(p), exact: !onTable(p) };
    }
    if (g.kind !== 'pattern' || !lyingFlat(t)) return null;
    const filled = this.fills();
    if (filled.some((f) => f === t)) return null;
    if (anywhere) {
      const open = g.slots.filter((s, i) => !filled[i] && s.shape === t.shape);
      const pick = open.find((s) => s.color === t.color) ?? open[0];
      return pick ? slotPose(pick) : null;
    }
    let best: Slot | null = null;
    let bestD: number = STAGE_PLAY.autoFitRadius;
    g.slots.forEach((s, i) => {
      if (filled[i] || s.shape !== t.shape) return;
      const c = s.pts.reduce((a, p) => [a[0] + p[0] / s.pts.length, a[1] + p[1] / s.pts.length], [0, 0]);
      const d = Math.hypot(c[0] - t.targetPos.x, c[1] - t.targetPos.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    });
    return best ? slotPose(best) : null;
  }

  /** Check the goal (call a few times a second). `busy` = a tile is held. */
  evaluate(dt: number, busy: boolean): StageStatus {
    const g = this.stage.goal;
    let ok = false;
    let progress = 0;
    let label = '';
    let bonus = false;
    let needsLeg = false;
    let mix: StageStatus['mix'] = null;
    if (g.kind === 'pattern') {
      const f = this.fills();
      f.forEach((t, i) => this.ghosts[i]?.setFilled(!!t));
      const n = f.filter(Boolean).length;
      progress = n / g.slots.length;
      label = `${n} / ${g.slots.length}`;
      ok = n === g.slots.length;
      if (g.count) {
        // A tile in the hand isn't on the table yet: count again when it's put down.
        if (!busy || !this.recipe) this.recipe = tally(g.slots, this.tiles.all());
        if (tooMany(this.recipe)) this.overCounted = true;
        ok &&= exact(this.recipe);
        bonus = ok && !this.overCounted;
      } else bonus = ok && f.every((t, i) => t?.color === g.slots[i]?.color);
    } else if (g.kind === 'model') {
      const f = this.pieceFills();
      f.forEach((t, i) => this.pieceGhosts[i]?.setFilled(!!t));
      const n = f.filter(Boolean).length;
      progress = n / g.pieces.length;
      label = `${n} / ${g.pieces.length}`;
      ok = n === g.pieces.length;
      bonus = ok && f.every((t, i) => t?.color === g.pieces[i]?.color);
    } else if (g.kind === 'bridge') {
      const polys = this.tilePolys();
      const c = findCrossing(polys, this.crossing?.reach);
      ok = !!c.path && bothBanks(polys);
      needsLeg = !!c.path && !ok;
      progress = needsLeg ? 0.8 : c.progress;
      bonus = ok && boatFits(polys);
    } else if (g.kind === 'shadow') {
      const on = this.tiles.all().map((t) => ({ color: t.color, poly: shadowOf(this.casterOf(t)) }));
      const f = this.shadowFills();
      f.forEach((t, i) => this.theatre?.setFilled(i, !!t));
      progress = alike(on.map((s) => s.poly), g.picture.map(shadowOf));
      // Any tiles that make the same picture will do.
      ok = progress >= SAME;
      // One big piece can cover most of the wall: the pieces made count for half.
      progress = ok ? 1 : progress / 2 + f.filter(Boolean).length / g.picture.length / 2;
      bonus = ok && (g.secret ? this.tiles.count <= g.picture.length : f.every((t, i) => t?.color === g.picture[i]?.color));
      mix = busy ? null : mixed(on);
    } else if (g.kind === 'fold' || g.kind === 'shape') {
      const best = this.bestBuild(g.target);
      progress = best.progress;
      label = '';
      ok = best.closed;
      if (g.kind === 'fold') bonus = ok && !this.unsnapped;
      else bonus = ok && best.colors >= Math.min(best.size, STAGE_PLAY.colorfulMin);
    } else if (g.kind === 'quake') {
      // Ready when tall enough and/or the shape is closed; the quake decides the rest.
      const parts: number[] = [];
      let ready = this.tiles.count > 0;
      if (g.height) {
        const h = this.towerHeight();
        parts.push(Math.min(1, h / g.height));
        ready &&= h >= g.height;
        this.rings[0]?.setReached(h >= g.height);
      }
      if (g.shape) {
        const best = this.bestBuild(g.shape);
        parts.push(best.progress);
        ready &&= best.closed;
      }
      progress = parts.length ? parts.reduce((s, v) => s + v, 0) / parts.length : 0;
      this.lastStatus = { progress, label: '', complete: false, bonus: false, ready: ready && !busy };
      return this.lastStatus;
    } else {
      const h = this.towerHeight();
      progress = Math.min(1, h / g.height);
      label = '';
      ok = h >= g.height;
      bonus = h >= g.bonus;
      this.rings[0]?.setReached(ok);
      this.rings[1]?.setReached(bonus);
    }
    const need = g.kind === 'pattern' ? STAGE_PLAY.settlePattern : STAGE_PLAY.settleBuild;
    this.goodFor = ok && !busy ? this.goodFor + dt : 0;
    this.lastStatus = { progress, label, complete: this.goodFor >= need, bonus, ready: ok, needsLeg, mix, ...(this.recipe ? { recipe: this.recipe } : {}) };
    return this.lastStatus;
  }

  /** The most finished build: share of its edges joined, whether it is the target shape, colours. */
  private bestBuild(target: string): { progress: number; closed: boolean; colors: number; size: number } {
    const seen = new Set<number>();
    let best = { progress: 0, closed: false, colors: 0, size: 0 };
    for (const t of this.tiles.all()) {
      if (seen.has(t.id)) continue;
      const ids = [...this.tiles.graph.component(t.id)];
      for (const id of ids) seen.add(id);
      let total = 0;
      let joined = 0;
      const colors = new Set<string>();
      for (const id of ids) {
        const m = this.tiles.get(id);
        if (!m) continue;
        colors.add(m.color);
        for (const s of segmentsOf(m.shape)) {
          total++;
          if (!this.tiles.graph.isFree(id, s.key)) joined++;
        }
      }
      const name = closedShapeName(ids, this.tiles.graph, (id) => this.tiles.get(id)?.shape);
      const closed = name === target;
      const progress = closed ? 1 : total ? (joined / total) * 0.95 : 0;
      if (closed || progress > best.progress) best = { progress, closed, colors: colors.size, size: ids.length };
      if (closed) break;
    }
    return best;
  }

  private towerHeight(): number {
    let h = 0;
    for (const t of this.tiles.all()) for (const c of corners3(t)) h = Math.max(h, c.y);
    return h;
  }

  /** The first empty outline (for hints). */
  nextEmptySlot(): { index: number; slot: Slot } | null {
    const g = this.stage.goal;
    if (g.kind !== 'pattern') return null;
    const f = this.fills();
    const i = f.findIndex((t) => !t);
    const slot = g.slots[i];
    return slot ? { index: i, slot } : null;
  }

  flashSlot(index: number, color?: ColorId): void {
    this.ghosts[index]?.flash(color);
  }

  /** Counting stages: what to do next, a tile to take away or one to add. */
  nextCount(): { extra: RecipeRow; ids: number[] } | { index: number; slot: Slot; color: ColorId } | null {
    const g = this.stage.goal;
    if (g.kind !== 'pattern' || !g.count) return null;
    const rows = tally(g.slots, this.tiles.all());
    const extra = tooMany(rows);
    if (extra) return { extra, ids: this.tiles.all().filter((t) => t.color === extra.color).map((t) => t.id) };
    const need = stillNeeded(rows);
    const open = this.fills().flatMap((t, i) => (t ? [] : [i]));
    const index = open.find((i) => g.slots[i]?.color === need?.color) ?? open[0] ?? -1;
    const slot = g.slots[index];
    return need && slot ? { index, slot, color: need.color } : null;
  }

  /** Show a shape's net as faint outlines (hint for "make a shape"). */
  showNet(): void {
    const g = this.stage.goal;
    const net = g.kind === 'shape' ? g.net : g.kind === 'quake' ? g.net : undefined;
    if (!net || this.hintGhosts.length) return;
    const e = extent(net);
    const dx = -(e.w / 2 + 1.5);
    this.hintGhosts = net.map((s) => new SlotGhost({ ...s, pts: s.pts.map(([x, z]) => [x + dx, z] as XZ) }, 'hint'));
    for (const gh of this.hintGhosts) {
      this.group.add(gh.group);
      gh.flash();
    }
  }

  /** Tiles that still have open edges (for the fold hint). */
  openTiles(): number[] {
    return this.tiles
      .all()
      .filter((t) => segmentsOf(t.shape).some((s) => this.tiles.graph.isFree(t.id, s.key)))
      .map((t) => t.id);
  }

  update(dt: number): void {
    this.time += dt;
    for (const gh of this.ghosts) gh.update(dt, this.time, true);
    for (const gh of this.hintGhosts) gh.update(dt, this.time, false);
    for (const gh of this.pieceGhosts) gh.update(dt, this.time);
    for (const r of this.rings) r.update(dt);
    this.crossing?.update(dt);
    this.theatre?.update(dt, this.tiles.all());
  }

  dispose(): void {
    for (const gh of [...this.ghosts, ...this.hintGhosts]) gh.dispose();
    for (const gh of this.pieceGhosts) gh.dispose();
    for (const r of this.rings) r.dispose();
    this.mirror?.dispose();
    this.crossing?.dispose();
    this.theatre?.dispose();
    this.group.removeFromParent();
  }
}
