import { describe, expect, it } from 'vitest';
import { lengthsCompatible, segmentsOf } from '../src/snap/edges';

describe('edge segments', () => {
  it('square has 4 unit segments', () => {
    const s = segmentsOf('square');
    expect(s).toHaveLength(4);
    s.forEach((g) => expect(g.length).toBeCloseTo(1));
  });

  it('rectangle long edges split into two unit segments', () => {
    const s = segmentsOf('rectangle');
    expect(s).toHaveLength(6);
    s.forEach((g) => expect(g.length).toBeCloseTo(1));
  });

  it('right triangle hypotenuse stays one √2 segment', () => {
    const lens = segmentsOf('rightTriangle').map((g) => g.length).sort();
    expect(lens[0]).toBeCloseTo(1);
    expect(lens[1]).toBeCloseTo(1);
    expect(lens[2]).toBeCloseTo(Math.SQRT2);
  });

  it('inward vectors point toward the centroid', () => {
    for (const shape of ['square', 'triangle', 'rightTriangle', 'rectangle'] as const) {
      for (const g of segmentsOf(shape)) {
        const mx = (g.a.x + g.b.x) / 2;
        const my = (g.a.y + g.b.y) / 2;
        expect(-mx * g.inward.x - my * g.inward.y).toBeGreaterThan(0);
      }
    }
  });

  it('length compatibility', () => {
    expect(lengthsCompatible(1, 1.001)).toBe(true);
    expect(lengthsCompatible(1, Math.SQRT2)).toBe(false);
  });
});
