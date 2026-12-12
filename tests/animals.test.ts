import { describe, expect, it } from 'vitest';
import { ALL_STAGES } from '../src/stages/stages';
import { cross, dist, joints, onTable, pieceCorners, pieceNormal, touchesTable, type ModelPiece, type V3 } from '../src/stages/models';
import { SHAPES, TILE_THICKNESS, restHeight } from '../src/tiles/shapes';

const models = ALL_STAGES.flatMap((s) => (s.goal.kind === 'model' ? [{ id: s.id, shapes: s.shapes, bridge: !!s.goal.crossing, pieces: s.goal.pieces }] : []));
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const animals = models.filter((m) => m.id.startsWith('animal'));

describe('animal and vehicle models', () => {
  it('there are six animals and seven vehicles', () => {
    expect(animals).toHaveLength(6);
    expect(models.filter((m) => m.id.startsWith('vehicle'))).toHaveLength(7);
  });

  it('every piece is a real tile pose (no stretching or skew)', () => {
    for (const m of models) {
      for (const p of m.pieces) {
        expect(Math.hypot(...p.u), m.id).toBeCloseTo(1, 6);
        expect(Math.hypot(...p.v), m.id).toBeCloseTo(1, 6);
        expect(dot(p.u, p.v), m.id).toBeCloseTo(0, 6);
        expect(Math.hypot(...cross(p.u, p.v))).toBeCloseTo(1, 6);
      }
    }
  });

  it('nothing goes under the table and flat pieces lie on it', () => {
    for (const m of models) {
      for (const p of m.pieces) {
        for (const c of pieceCorners(p)) expect(c[1], m.id).toBeGreaterThan((m.bridge ? 0 : TILE_THICKNESS / 2) - 1e-6);
        if (onTable(p)) expect(p.pos[1], m.id).toBeCloseTo(restHeight(p.shape), 6);
      }
    }
  });

  it('no two pieces sit in the same place', () => {
    for (const m of models) {
      for (let i = 0; i < m.pieces.length; i++) {
        for (let j = i + 1; j < m.pieces.length; j++) {
          const a = m.pieces[i] as ModelPiece;
          const b = m.pieces[j] as ModelPiece;
          // Same place = close together and facing the same way.
          const parallel = Math.abs(dot(pieceNormal(a), pieceNormal(b))) > 0.9;
          expect(parallel && dist(a.pos, b.pos) < 0.2, `${m.id}: ${i} and ${j}`).toBe(false);
        }
      }
    }
  });

  it('every raised piece is held by a whole shared edge, and can be built in order', () => {
    for (const m of models) {
      m.pieces.forEach((p, i) => {
        // Bridge pieces are kept in place until the last one is in.
        if (onTable(p) || (m.bridge && touchesTable(p))) return;
        const holders = m.pieces.slice(0, i).filter((q) => joints(p, q) > 0);
        expect(holders.length, `${m.id} piece ${i} (${p.shape})`).toBeGreaterThan(0);
      });
    }
  });

  it('raised pieces meet their neighbours edge to edge (closed bodies)', () => {
    for (const m of animals) {
      for (const p of m.pieces.filter((x) => !onTable(x))) {
        const edges = SHAPES[p.shape].polygon.length;
        const joined = m.pieces.filter((q) => q !== p && joints(p, q) > 0).length;
        // A wall or roof of a closed body touches something on every side
        // (a rectangle's long side may meet one neighbour).
        expect(joined, `${m.id} ${p.shape}`).toBeGreaterThanOrEqual(edges - (p.shape === 'rectangle' ? 1 : 0));
      }
    }
  });

  it('separate parts never touch (they would press on each other and slide or sink)', () => {
    for (const m of models) {
      // Parts = pieces joined by whole shared edges.
      const part = m.pieces.map((_, i) => i);
      const find = (i: number): number => (part[i] === i ? i : (part[i] = find(part[i] as number)));
      m.pieces.forEach((a, i) => m.pieces.forEach((b, j) => {
        if (i < j && joints(a, b) > 0) part[find(i)] = find(j);
      }));
      m.pieces.forEach((a, i) => m.pieces.forEach((b, j) => {
        if (i >= j || find(i) === find(j)) return;
        for (const c of pieceCorners(a)) for (const k of pieceCorners(b)) expect(dist(c, k), `${m.id}: ${i} vs ${j}`).toBeGreaterThan(0.09);
      }));
    }
  });

  it('the tray offers every shape the animal needs', () => {
    for (const m of models) {
      if (!m.shapes) continue;
      for (const p of m.pieces) expect(m.shapes, m.id).toContain(p.shape);
    }
  });
});
