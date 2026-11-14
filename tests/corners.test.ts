import { describe, expect, it } from 'vitest';
import {
  coerceShape,
  cornerAt,
  cornersMixed,
  insertVert,
  makeSection,
  removeVert,
  sectionOutline,
  setCornerAt,
  type Vec,
} from '../src/core/shape/shape';

const square: Vec[] = [
  [-20, -20],
  [20, -20],
  [20, 20],
  [-20, 20],
];

describe('per-point corner radius', () => {
  it('rounds only the point that has a radius', () => {
    const s = setCornerAt(makeSection(0, square, 0), 2, 10);
    expect(cornersMixed(s)).toBe(true);
    const out = sectionOutline(s);
    // the other three corners stay sharp
    for (const c of [square[0], square[1], square[3]])
      expect(out.some(([x, y]) => x === c[0] && y === c[1])).toBe(true);
    // corner 2 is cut: no point at (20, 20) and the arc passes 10 * (1 - 1/sqrt2) inside it
    expect(out.some(([x, y]) => x === 20 && y === 20)).toBe(false);
    const nearest = Math.min(...out.map(([x, y]) => Math.hypot(x - 20, y - 20)));
    // (nearest arc vertex: the arc is a polyline)
    expect(nearest).toBeGreaterThan(10 * Math.SQRT2 - 10 - 0.01);
    expect(nearest).toBeLessThan(10 * Math.SQRT2 - 10 + 0.3);
  });

  it('keeps the radii with their points when points are added or removed', () => {
    let s = setCornerAt(makeSection(0, square, 3), 2, 10);
    s = insertVert(s, 0, [0, -25]);
    expect(s.verts.length).toBe(5);
    expect(cornerAt(s, 3)).toBe(10);
    expect(cornerAt(s, 1)).toBe(3);
    s = removeVert(s, 1);
    expect(cornerAt(s, 2)).toBe(10);
    expect(s.corners?.length).toBe(4);
  });

  it('is not mixed when all points share one radius, and survives saving', () => {
    const s = { ...makeSection(0, square, 4), corners: [4, 4, 4, 4] };
    expect(cornersMixed(s)).toBe(false);
    const saved = JSON.parse(
      JSON.stringify({ sections: [setCornerAt(s, 1, 9), makeSection(50, square, 4)], twist: 0 }),
    );
    const back = coerceShape(saved);
    expect(cornerAt(back.sections[0], 1)).toBe(9);
    expect(cornerAt(back.sections[0], 0)).toBe(4);
  });
});
