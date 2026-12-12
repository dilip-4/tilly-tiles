import type { ColorId } from '../tiles/palette';

/**
 * Marble run pieces, as plain numbers (no meshes or physics). Every piece goes
 * downhill at the same slope, so any two joined end to end are smooth, and the
 * heights follow from the order alone: the last piece of a run lies on the
 * table and everything before it is lifted. A child only has to put pieces
 * next to each other.
 */
export type TrackKind = 'straight' | 'curve' | 'loop';
export const TRACK_ORDER: TrackKind[] = ['straight', 'curve', 'loop'];
export const isTrack = (k: string): k is TrackKind => (TRACK_ORDER as string[]).includes(k);

export const TRACK = {
  /** Drop per unit of length. */
  slope: 0.14,
  /** Inside radius of the half-pipe, wall thickness, and how far round it goes (radians from the bottom). */
  inner: 0.21,
  wall: 0.035,
  arc: 1.25,
  /** Height of the half-pipe's inside bottom at the very end of a run. */
  base: 0.04,
  straight: 1.5,
  radius: 1,
} as const;

export const MARBLE_RADIUS = 0.14;

/** A place and heading on the table: forward is (cos yaw, sin yaw) in (x, z). */
export interface TrackPose {
  x: number;
  z: number;
  yaw: number;
}

export interface TrackPiece {
  k: TrackKind;
  c: ColorId;
  /** Turns the other way. */
  f: boolean;
}

/** A run: where its first (highest) piece starts, and its pieces in rolling order. */
export interface RunRecord extends TrackPose {
  pieces: TrackPiece[];
}

export function trackLength(k: TrackKind): number {
  if (k === 'straight') return TRACK.straight;
  return (k === 'curve' ? Math.PI / 2 : Math.PI * 2) * TRACK.radius;
}

export const trackDrop = (k: TrackKind): number => trackLength(k) * TRACK.slope;

export function compose(a: TrackPose, b: TrackPose): TrackPose {
  const c = Math.cos(a.yaw);
  const s = Math.sin(a.yaw);
  return { x: a.x + b.x * c - b.z * s, z: a.z + b.x * s + b.z * c, yaw: a.yaw + b.yaw };
}

/** Where `b` starts if its point `at` (in its own frame) is to be at `world`. */
export function startFor(world: TrackPose, at: TrackPose): TrackPose {
  const yaw = world.yaw - at.yaw;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: world.x - (at.x * c - at.z * s), z: world.z - (at.x * s + at.z * c), yaw };
}

/** The middle line at distance `s` from the start, in the piece's own frame (starts at 0, heading +x). */
export function pathAt(k: TrackKind, flip: boolean, s: number): TrackPose {
  if (k === 'straight') return { x: s, z: 0, yaw: 0 };
  const a = s / TRACK.radius;
  const d = flip ? -1 : 1;
  return { x: Math.sin(a) * TRACK.radius, z: d * (1 - Math.cos(a)) * TRACK.radius, yaw: d * a };
}

/** The end of the piece in its own frame. */
export const exitOf = (k: TrackKind, flip: boolean): TrackPose => pathAt(k, flip, trackLength(k));

/** The middle of the piece's footprint in its own frame (where a finger holds it). */
export function middleOf(k: TrackKind, flip: boolean): TrackPose {
  if (k === 'loop') return { x: 0, z: (flip ? -1 : 1) * TRACK.radius, yaw: 0 };
  return pathAt(k, flip, trackLength(k) / 2);
}

/** Every piece's start pose and the height of its end. */
export function layoutRun(r: RunRecord): { pose: TrackPose; y: number }[] {
  const out: { pose: TrackPose; y: number }[] = [];
  let pose: TrackPose = { x: r.x, z: r.z, yaw: r.yaw };
  for (const p of r.pieces) {
    out.push({ pose, y: 0 });
    pose = compose(pose, exitOf(p.k, p.f));
  }
  let y: number = TRACK.base;
  for (let i = r.pieces.length - 1; i >= 0; i--) {
    const o = out[i];
    const p = r.pieces[i];
    if (!o || !p) continue;
    o.y = y;
    y += trackDrop(p.k);
  }
  return out;
}

/** Where the run ends (on the table). */
export function runExit(r: RunRecord): TrackPose {
  let pose: TrackPose = { x: r.x, z: r.z, yaw: r.yaw };
  for (const p of r.pieces) pose = compose(pose, exitOf(p.k, p.f));
  return pose;
}

/** Height of the run's first point. */
export const runHeight = (r: RunRecord): number => TRACK.base + r.pieces.reduce((h, p) => h + trackDrop(p.k), 0);

/** Furthest any part of the run is from the middle of the table. */
export function runReach(r: RunRecord): number {
  let m = 0;
  layoutRun(r).forEach(({ pose }, i) => {
    const p = r.pieces[i];
    if (!p) return;
    const len = trackLength(p.k);
    for (let j = 0; j <= 8; j++) {
      const q = compose(pose, pathAt(p.k, p.f, (len * j) / 8));
      m = Math.max(m, Math.hypot(q.x, q.z));
    }
  });
  return m;
}

/**
 * Bend piece `i` the other way. The longer side of the run stays exactly where
 * it is and the shorter side swings round, so a tap never moves everything.
 */
export function bendRun(r: RunRecord, i: number): RunRecord {
  const len = (from: number, to: number): number => r.pieces.slice(from, to).reduce((n, p) => n + trackLength(p.k), 0);
  const pieces = r.pieces.map((p, j) => (j === i ? { ...p, f: !p.f } : p));
  const own = r.pieces[i];
  if (!own || len(0, i) >= len(i + 1, r.pieces.length)) return { ...r, pieces };
  const exit = runExit({ ...r, pieces: r.pieces.slice(0, i + 1) });
  // Walk back from the end of the bent piece to the new start.
  let pose = exit;
  for (let j = i; j >= 0; j--) {
    const p = pieces[j];
    if (p) pose = startFor(pose, exitOf(p.k, p.f));
  }
  return { ...pose, pieces };
}

/** Does `b` start where `a` ends, heading the same way? */
export function meets(a: RunRecord, b: RunRecord, near = 0.3): boolean {
  const e = runExit(a);
  const turn = Math.abs(Math.atan2(Math.sin(e.yaw - b.yaw), Math.cos(e.yaw - b.yaw)));
  return turn < 0.3 && Math.hypot(e.x - b.x, e.z - b.z) < near;
}

/** The half-pipe as a closed triangle mesh in the piece's frame: the end's inside bottom is at y = 0. */
export function trackMesh(k: TrackKind, flip: boolean): { positions: Float32Array; indices: Uint32Array } {
  const len = trackLength(k);
  const rings = k === 'straight' ? 2 : Math.max(8, Math.ceil(len / 0.11));
  const arcSteps = 10;
  // Cross-section: along the inside, then back along the outside.
  const profile: [number, number][] = [];
  for (let i = 0; i <= arcSteps; i++) {
    const a = -TRACK.arc + (2 * TRACK.arc * i) / arcSteps;
    profile.push([TRACK.inner * Math.sin(a), TRACK.inner * (1 - Math.cos(a))]);
  }
  const outer = TRACK.inner + TRACK.wall;
  for (let i = arcSteps; i >= 0; i--) {
    const a = -TRACK.arc + (2 * TRACK.arc * i) / arcSteps;
    profile.push([outer * Math.sin(a), TRACK.inner - outer * Math.cos(a)]);
  }
  const m = profile.length;
  const positions = new Float32Array((rings + 1) * m * 3);
  for (let r = 0; r <= rings; r++) {
    const s = (len * r) / rings;
    const c = pathAt(k, flip, s);
    const h = (len - s) * TRACK.slope;
    profile.forEach(([lat, up], i) => {
      positions.set([c.x - Math.sin(c.yaw) * lat, h + up, c.z + Math.cos(c.yaw) * lat], (r * m + i) * 3);
    });
  }
  const idx: number[] = [];
  for (let r = 0; r < rings; r++) {
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const a = r * m + i;
      const b = r * m + j;
      idx.push(a, b, a + m, b, b + m, a + m);
    }
  }
  // Ends: strips between the inside and the outside.
  const cap = (base: number, flipIt: boolean): void => {
    for (let i = 0; i < arcSteps; i++) {
      const a = base + i;
      const b = base + i + 1;
      const oa = base + m - 1 - i;
      const ob = base + m - 2 - i;
      const tris = [a, ob, b, a, oa, ob];
      if (flipIt) tris.reverse();
      idx.push(...tris);
    }
  };
  cap(0, false);
  cap(rings * m, true);
  return { positions, indices: new Uint32Array(idx) };
}
