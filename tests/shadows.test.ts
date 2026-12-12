import { describe, expect, it } from 'vitest';
import { SHAPES } from '../src/tiles/shapes';
import { ALL_STAGES } from '../src/stages/stages';
import type { V3 } from '../src/stages/models';
import { SAME, TURNS, WALL, alike, bump, cast, casterAt, clear, makes, mixed, nearest, seeAll, shadowOf, sizeAt, standFor, waitingSpot, type Caster, type P2 } from '../src/stages/shadows';

const stages = ALL_STAGES.flatMap((s) => (s.goal.kind === 'shadow' ? [{ id: s.id, shapes: s.shapes ?? [], secret: !!s.goal.secret, picture: s.goal.picture }] : []));

/** The corners of a tile standing where `standFor` says. */
function corners(c: Caster): V3[] {
  const { pos, angle } = standFor(c);
  const k = Math.cos(angle);
  const s = Math.sin(angle);
  return SHAPES[c.shape].polygon.map((p): V3 => [pos[0] + p.x * k - p.y * s, pos[1] + p.x * s + p.y * k, pos[2]]);
}

describe('shadows on the wall', () => {
  it('grow as a tile comes nearer the lamp', () => {
    expect(sizeAt(1.5)).toBeGreaterThan(sizeAt(0.5));
    expect(sizeAt(-2)).toBeCloseTo(1, 6);
    expect(cast([0.5, 1, 0.6])).toEqual([expect.closeTo(1, 6), expect.closeTo(2, 6)]);
    expect(cast([0, 1, 3.2])).toBeNull();
  });

  it('a tile stood where a piece says makes exactly that shadow, standing on the table', () => {
    for (const { id, picture } of stages) {
      for (const p of picture) {
        const at = corners(p);
        expect(Math.min(...at.map((q) => q[1])), id).toBeCloseTo(0, 6);
        const want = shadowOf(p);
        at.forEach((q, i) => {
          const s = cast(q) as P2;
          expect(Math.hypot(s[0] - (want[i] as P2)[0], s[1] - (want[i] as P2)[1]), id).toBeLessThan(1e-6);
        });
      }
    }
  });

  it('reads a standing tile back, whichever way up it is', () => {
    for (const shape of ['square', 'triangle', 'rightTriangle', 'rectangle'] as const) {
      TURNS[shape].forEach((_, turn) => {
        const c: Caster = { shape, color: 'red', turn, size: 2, x: 0.4 };
        const { pos, angle } = standFor(c);
        for (const full of [0, 2 * Math.PI, -2 * Math.PI]) {
          const back = casterAt(shape, 'red', pos, angle + full);
          expect(back.turn, `${shape} ${turn}`).toBe(turn);
          expect(back.size).toBeCloseTo(2, 6);
          expect(back.x).toBeCloseTo(0.4, 6);
        }
      });
    }
    // A square turned a quarter looks the same.
    expect(casterAt('square', 'red', [0, 0.5, 0], Math.PI / 2).turn).toBe(0);
  });

  it('keeps tiles between the wall and the lamp', () => {
    expect(standFor(casterAt('square', 'red', [9, 0.5, 9], 0)).pos[2]).toBeLessThanOrEqual(1.6 + 1e-9);
    expect(standFor(casterAt('square', 'red', [-9, 0.5, -9], 0)).pos[2]).toBeGreaterThanOrEqual(-1.6 - 1e-9);
  });
});

describe('shadow pictures', () => {
  it('fit on the wall, in places tiles can stand, with the right shapes in the tray', () => {
    expect(stages).toHaveLength(7);
    for (const { id, picture, shapes } of stages) {
      for (const p of picture) {
        for (const [x, y] of shadowOf(p)) {
          expect(Math.abs(x), id).toBeLessThanOrEqual(WALL.half);
          expect(y, id).toBeLessThanOrEqual(WALL.height - 0.1);
        }
        const s = standFor(p);
        expect(makes(casterAt(p.shape, p.color, s.pos, s.angle), p), `${id} ${p.shape}`).toBe(true);
      }
      expect([...new Set(picture.map((p) => p.shape))].sort(), id).toEqual([...shapes].sort());
      picture.forEach((a, i) => picture.slice(i + 1).forEach((b) => expect(bump(a, b), id).toBe(false)));
    }
  });

  it('are only done when every piece is there, the right way up and the right size', () => {
    for (const { id, picture } of stages) {
      const want = picture.map(shadowOf);
      expect(alike(want, want), id).toBe(1);
      expect(alike([], want), id).toBe(0);
      picture.forEach((p, i) => {
        const others = want.filter((_, k) => k !== i);
        expect(alike(others, want), `${id} without ${p.shape} ${i}`).toBeLessThan(SAME - 0.02);
        TURNS[p.shape].forEach((_, turn) => {
          if (turn !== p.turn) expect(alike([...others, shadowOf({ ...p, turn })], want), `${id} ${p.shape} turned`).toBeLessThan(SAME);
        });
        expect(alike([...others, shadowOf({ ...p, size: p.size * 0.7 })], want), `${id} ${p.shape} too small`).toBeLessThan(SAME);
      });
    }
  });

  it('a tile that is nearly right clicks in; one that is far off, or the wrong way up, does not', () => {
    const want: Caster[] = [{ shape: 'triangle', color: 'red', turn: 0, size: 2, x: 0 }];
    const none = (): boolean => false;
    const near: Caster = { shape: 'triangle', color: 'blue', turn: 0, size: 2.3, x: 0.3 };
    expect(nearest(near, want, none)).toBe(0);
    expect(nearest(near, want, () => true)).toBe(-1);
    expect(nearest({ ...near, turn: 2 }, want, none)).toBe(-1);
    expect(nearest({ ...near, size: 1.2 }, want, none)).toBe(-1);
    expect(nearest({ ...near, x: 1.5 }, want, none)).toBe(-1);
    expect(nearest({ ...near, shape: 'square' }, want, none)).toBe(-1);
  });

  it('a tapped tile never starts in the right place, nor inside another', () => {
    for (const { id, picture, shapes } of stages) {
      const out: Caster[] = [];
      for (let i = 0; i < 9; i++) {
        const c = waitingSpot(shapes[i % shapes.length] ?? 'square', 'red', out);
        expect(out.some((o) => bump(c, o)), id).toBe(false);
        if (i < 2) expect(nearest(c, picture, () => false), id).toBe(-1);
        out.push(c);
      }
    }
  });

  it('two tiles put on the same spot end up one behind the other', () => {
    const a: Caster = { shape: 'square', color: 'red', turn: 0, size: 2, x: 0 };
    const b = clear(a, [a]);
    expect(bump(a, b)).toBe(false);
    expect(Math.abs(b.size - a.size)).toBeLessThan(0.2);
  });

  it('knows which colours mix', () => {
    const at = (color: Caster['color'], x: number): { color: Caster['color']; poly: P2[] } => ({ color, poly: shadowOf({ shape: 'square', color, turn: 0, size: 1.5, x }) });
    expect(mixed([at('yellow', 0), at('blue', 0.5)])).toEqual(['blue', 'yellow', 'green']);
    expect(mixed([at('yellow', -1.5), at('blue', 1.5)])).toBeNull();
    expect(mixed([at('yellow', 0), at('yellow', 0.5)])).toBeNull();
  });

  it('steps further back when bars cover more of the screen', () => {
    const fit = (aspect: number, top: number, bottom: number) => seeAll(aspect, Math.PI / 4, Math.PI * 0.34, 0.9, top, bottom);
    const phone = fit(375 / 812, 0.15, 0.17);
    const flat = fit(740 / 360, 0.18, 0.24);
    expect(phone.radius).toBeLessThan(16);
    expect(flat.radius).toBeLessThan(22);
    expect(fit(740 / 360, 0.3, 0.3).radius).toBeGreaterThan(flat.radius);
  });
});
