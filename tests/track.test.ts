import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { PHYSICS } from '../src/config';
import { initRapier } from '../src/physics/PhysicsWorld';
import { addMarble, addTrack } from '../src/toys/bodies';
import { MARBLE_RADIUS, TRACK, bendRun, compose, exitOf, layoutRun, meets, middleOf, pathAt, runExit, runHeight, startFor, trackLength, trackMesh, type RunRecord, type TrackKind } from '../src/toys/track';

const run = (s: string, x = 0, z = 0, yaw = 0): RunRecord => ({
  x,
  z,
  yaw,
  pieces: [...s].map((c) => ({ k: ({ s: 'straight', c: 'curve', C: 'curve', o: 'loop', O: 'loop' } as Record<string, TrackKind>)[c] as TrackKind, c: 'red', f: c === 'C' || c === 'O' })),
});

describe('track shapes', () => {
  it('is a closed mesh with every face pointing outwards', () => {
    for (const k of ['straight', 'curve', 'loop'] as const) {
      for (const f of [false, true]) {
        const { positions: p, indices } = trackMesh(k, f);
        const edges = new Map<string, number>();
        let volume = 0;
        for (let i = 0; i < indices.length; i += 3) {
          const t = [indices[i], indices[i + 1], indices[i + 2]] as [number, number, number];
          const [a, b, c] = t.map((n) => [p[n * 3], p[n * 3 + 1], p[n * 3 + 2]] as [number, number, number]) as [[number, number, number], [number, number, number], [number, number, number]];
          volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
          for (const [u, v] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as [number, number][]) edges.set(`${u},${v}`, (edges.get(`${u},${v}`) ?? 0) + 1);
        }
        expect(volume, `${k} ${f}`).toBeGreaterThan(0);
        for (const [e, n] of edges) {
          expect(n).toBe(1);
          expect(edges.has(e.split(',').reverse().join(',')), `${k} ${f} edge ${e}`).toBe(true);
        }
      }
    }
  });

  it('pieces join end to end and only ever go down', () => {
    const r = run('scCosO', 2, -1, 0.7);
    const l = layoutRun(r);
    l.forEach((o, i) => {
      const p = r.pieces[i];
      const next = l[i + 1];
      if (!p || !next) return;
      const e = compose(o.pose, exitOf(p.k, p.f));
      expect(Math.hypot(e.x - next.pose.x, e.z - next.pose.z)).toBeLessThan(1e-9);
      expect(o.y).toBeCloseTo(next.y + trackLength((r.pieces[i + 1] as { k: TrackKind }).k) * TRACK.slope, 9);
    });
    expect(l.at(-1)?.y).toBeCloseTo(TRACK.base);
  });

  it('startFor puts any point of a piece where it is asked to', () => {
    const at = middleOf('curve', true);
    const s = startFor({ x: 3, z: 4, yaw: 1 }, at);
    const back = compose(s, at);
    expect([back.x, back.z, back.yaw].map((v) => +v.toFixed(9))).toEqual([3, 4, 1]);
  });
});

describe('changing a run', () => {
  const near = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

  it('bending keeps the longer side where it is', () => {
    const r = run('csso', 1, 2, 0.3);
    const early = bendRun(r, 0);
    expect(near(runExit(early), runExit(r))).toBeLessThan(1e-9);
    expect(near(early, r)).toBeGreaterThan(0.5);
    const late = run('ssoc', 1, 2, 0.3);
    expect(near(bendRun(late, 3), late)).toBe(0);
    expect(bendRun(bendRun(r, 0), 0).pieces).toEqual(r.pieces);
    expect(near(bendRun(bendRun(r, 0), 0), r)).toBeLessThan(1e-9);
  });

  it('knows when two runs meet end to end', () => {
    const a = run('sc', 1, 2, 0.3);
    const e = runExit(a);
    expect(meets(a, run('s', e.x + 0.1, e.z, e.yaw + Math.PI * 2))).toBe(true);
    expect(meets(a, run('s', e.x, e.z, e.yaw + 1))).toBe(false);
    expect(meets(a, run('s', e.x + 1, e.z, e.yaw))).toBe(false);
  });
});

describe('a marble in the real physics', () => {
  beforeAll(() => initRapier());

  it.each(['s', 'c', 'C', 'o', 'O', 'ss', 'scs', 'cC', 'oo', 'sosCcOs', 'cccc', 'ssssssss', 'ooOO'])('rolls all the way through %s', (name) => {
    const r = run(name, -1, 2, 0.4);
    const world = new RAPIER.World({ x: 0, y: -PHYSICS.gravity, z: 0 });
    world.timestep = 1 / 120;
    const floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    world.createCollider(RAPIER.ColliderDesc.cylinder(0.5, 40), floor);
    layoutRun(r).forEach(({ pose, y }, i) => {
      const p = r.pieces[i];
      if (p) addTrack(world, p.k, p.f, pose, y);
    });
    const start = compose(r, pathAt(r.pieces[0]?.k ?? 'straight', r.pieces[0]?.f ?? false, 0.2));
    const ball = addMarble(world, { x: start.x, y: runHeight(r) + MARBLE_RADIUS + 0.25, z: start.z });
    const exit = runExit(r);
    let t = 0;
    let best = Infinity;
    for (; t < 30 * 120 && best > 0.25; t++) {
      world.step();
      const p = ball.translation();
      if (p.y < MARBLE_RADIUS + 0.12) best = Math.min(best, Math.hypot(p.x - exit.x, p.z - exit.z));
    }
    const len = r.pieces.reduce((n, p) => n + trackLength(p.k), 0);
    const speed = len / (t / 120);
    expect(best).toBeLessThan(0.25);
    expect(speed, 'average speed').toBeGreaterThan(1.2);
    expect(speed, 'average speed').toBeLessThan(6);
    // …and it stops on the table by itself.
    for (let i = 0; i < 6 * 120; i++) world.step();
    const p = ball.translation();
    expect(Math.hypot(p.x - exit.x, p.z - exit.z)).toBeLessThan(5);
    expect(Math.hypot(ball.linvel().x, ball.linvel().z)).toBeLessThan(0.1);
    world.free();
  });
});
